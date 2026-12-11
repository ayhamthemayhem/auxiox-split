"""Preset runner: turns a preset's steps into stems.

Ensembling happens here, not in the library: each model runs on the same 44.1 kHz stereo
float32 buffer, outputs are aligned to the input length, then averaged per stem (`mean`).
Every model output is saved to the job's work folder, so a crash resumes where it stopped.
"""

from __future__ import annotations

import hashlib
import logging
import shutil
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol

import numpy as np

from . import audio_io
from .audio_io import MODEL_RATE, AudioError
from .models import Cancelled, DownloadError, ModelStore
from .presets import AddStep, EnsembleStep, ModelSpec, PresetSpec, SeparateStep, SubtractStep
from .schemas import JobProgress

log = logging.getLogger(__name__)

MODEL_INPUT_PEAK = 0.9  # what audio-separator would normalise the mix to anyway


class Backend(Protocol):
    def load(self, model: ModelSpec, device: str, overlap: int, small_chunks: bool = False) -> None: ...
    def passes_per_run(self, model: ModelSpec) -> int: ...
    def separate(self, audio: np.ndarray, reporter=None) -> dict[str, np.ndarray]: ...  # noqa: ANN001
    def release(self) -> None: ...


class Runner(Protocol):
    """What the job queue needs: the in-process Pipeline or the per-job ProcessRunner."""

    on_log: Callable[[str, str], None]

    def run(self, **kwargs: Any) -> RunResult: ...
    def cleanup(self, job_id: str) -> None: ...
    def release(self) -> None: ...


class PipelineError(Exception):
    def __init__(self, code: str, message: str, hint: str):
        super().__init__(message)
        self.code, self.message, self.hint = code, message, hint


def is_oom(e: BaseException) -> bool:
    if isinstance(e, MemoryError):
        return True
    try:
        import torch

        oom = getattr(torch, "OutOfMemoryError", None)
        if oom is not None and isinstance(e, oom):
            return True
    except ImportError:
        pass
    text = str(e).lower()
    return isinstance(e, RuntimeError) and ("out of memory" in text or "insufficient memory" in text)


# ---- ensembling maths (unit-tested) -----------------------------------------------------


def ensemble_mean(estimates: list[np.ndarray]) -> np.ndarray:
    """Average aligned waveforms. Inputs: (frames, channels); lengths follow the first."""
    if not estimates:
        raise ValueError("nothing to average")
    aligned = audio_io.align([np.asarray(e, dtype=np.float32) for e in estimates])
    return np.mean(np.stack(aligned), axis=0).astype(np.float32)


def tta_combine(plain: dict[str, np.ndarray], inverted: dict[str, np.ndarray]) -> dict[str, np.ndarray]:
    """Average a run on x with a run on -x (whose outputs are negated back)."""
    return {
        k: ((plain[k] - inverted[k][: plain[k].shape[0]]) * 0.5).astype(np.float32)
        for k in plain
        if k in inverted
    }


# ---- progress ----------------------------------------------------------------------------


@dataclass
class Stage:
    label: str
    kind: str  # read | model | average | write | download
    weight: float  # rough relative cost, for the ETA before anything is measured


@dataclass
class Tracker:
    """Turns stage/percent updates into throttled JobProgress with an ETA."""

    stages: list[Stage]
    emit: Callable[[JobProgress], None]
    min_interval: float = 0.2
    index: int = 0
    percent: float = 0.0
    _stage_started: float = field(default_factory=time.monotonic)
    _model_seconds: list[float] = field(default_factory=list)
    _last_emit: float = 0.0
    _model_weight_rate: float | None = None

    def start(self, index: int) -> None:
        now = time.monotonic()
        if self.stages[self.index].kind == "model" and index != self.index and self.percent >= 99.0:
            spent = now - self._stage_started
            self._model_seconds.append(spent)
            self._model_weight_rate = spent / max(self.stages[self.index].weight, 1e-6)
        self.index = index
        self.percent = 0.0
        self._stage_started = now
        self._send(force=True)

    def update(self, percent: float) -> None:
        self.percent = max(0.0, min(100.0, percent))
        self._send()

    def eta(self) -> float | None:
        now = time.monotonic()
        stage = self.stages[self.index]
        elapsed = now - self._stage_started
        rate = self._model_weight_rate
        if rate is None and stage.kind == "model" and self.percent >= 3.0:
            rate = (elapsed / (self.percent / 100.0)) / max(stage.weight, 1e-6)
        if rate is None:
            return None
        remaining_here = stage.weight * rate * (1 - self.percent / 100.0) if stage.kind == "model" else 0.0
        later = sum(s.weight * rate for s in self.stages[self.index + 1 :] if s.kind == "model")
        return max(0.0, remaining_here + later)

    def _send(self, force: bool = False) -> None:
        now = time.monotonic()
        if not force and now - self._last_emit < self.min_interval:
            return
        self._last_emit = now
        self.emit(
            JobProgress(
                stage=self.stages[self.index].label,
                stage_index=self.index,
                stage_count=len(self.stages),
                percent=round(self.percent, 1),
                eta_s=None if (e := self.eta()) is None else round(e, 1),
            )
        )


class _ModelReporter:
    """Chunk callbacks from the backend → stage percent; raises Cancelled between chunks."""

    def __init__(self, tracker: Tracker, cancel: threading.Event, expected_passes: int):
        self.tracker, self.cancel, self.expected = tracker, cancel, max(1, expected_passes)
        self.passes_done = 0

    def chunk(self, done: int, total: int) -> None:
        if self.cancel.is_set():
            raise Cancelled()
        frac = done / total if total else 1.0
        self.tracker.update(min(100.0, (self.passes_done + frac) / self.expected * 100.0))
        if total and done >= total:
            self.passes_done = min(self.expected, self.passes_done + 1)

    def reset(self) -> None:
        self.passes_done = 0
        self.tracker.update(0.0)


# ---- runner ------------------------------------------------------------------------------


@dataclass
class RunOptions:
    device: str  # resolved: cpu | mps | cuda:0
    overlap: int
    tta: bool
    fmt: str


@dataclass
class RunResult:
    outputs: list[tuple[str, Path, int]]
    duration_s: float
    sample_rate: int


def stages_for(preset: PresetSpec, models: dict[str, ModelSpec], tta: bool) -> list[Stage]:
    runs = preset.model_runs
    n = len(runs)
    stages = [Stage("Reading audio", "read", 0.02)]
    i = 0
    for step in preset.steps:
        if isinstance(step, SeparateStep):
            i += 1
            stages.append(
                Stage(f"Model {i}/{n}: {models[step.model].name}", "model", _weight(models[step.model], tta))
            )
        elif isinstance(step, EnsembleStep):
            for m in step.models:
                i += 1
                stages.append(Stage(f"Model {i}/{n}: {models[m].name}", "model", _weight(models[m], tta)))
            stages.append(Stage(f"Averaging {step.stem}", "average", 0.01))
    stages.append(Stage("Writing stems", "write", 0.05))
    return stages


def _weight(model: ModelSpec, tta: bool) -> float:
    # Relative cost by size: bigger checkpoints are slower. Measured rates replace this once known.
    base = max(0.3, model.size_bytes / 700e6)
    return base * (2.0 if tta else 1.0)


class Pipeline:
    def __init__(self, backend: Backend, store: ModelStore, work_root: Path):
        self.backend = backend
        self.store = store
        self.work_root = work_root
        self.on_log: Callable[[str, str], None] = lambda _level, _msg: None

    def work_dir(self, job_id: str) -> Path:
        return self.work_root / job_id

    def cleanup(self, job_id: str) -> None:
        shutil.rmtree(self.work_dir(job_id), ignore_errors=True)

    def release(self) -> None:
        self.backend.release()

    def run(
        self,
        *,
        job_id: str,
        input_path: Path,
        preset: PresetSpec,
        opts: RunOptions,
        output_folder: Path,
        track_name: str,
        cancel: threading.Event,
        tracker: Tracker,
        on_decoded: Callable[[float, int], None] | None = None,
    ) -> RunResult:
        models = self.store.catalog.models
        work = self.work_dir(job_id)
        work.mkdir(parents=True, exist_ok=True)

        # 1. Read audio
        tracker.start(0)
        try:
            audio = audio_io.decode(input_path, work)
        except AudioError as e:
            raise PipelineError(
                "INPUT_UNREADABLE", str(e), "Check the file plays, or convert it to WAV and try again."
            ) from e
        if on_decoded:
            on_decoded(audio.duration_s, audio.rate)
        mix = audio_io.resample(audio.samples, audio.rate, MODEL_RATE)
        (work / "input.wav").unlink(missing_ok=True)
        tracker.update(100)
        if cancel.is_set():
            raise Cancelled()

        buffers: dict[str, np.ndarray] = {"mix": mix}
        stage = 1
        tag = f"o{opts.overlap}{'t' if opts.tta else ''}"

        for si, step in enumerate(preset.steps):
            if isinstance(step, SeparateStep):
                tracker.start(stage)
                stage += 1
                out = self._model_run(
                    work,
                    f"{si}-{step.model}-{tag}",
                    models[step.model],
                    buffers[step.input],
                    opts,
                    cancel,
                    tracker,
                    keep=list(step.map),
                )
                for src, dst in step.map.items():
                    if src not in out:
                        raise PipelineError(
                            "MODEL_OUTPUT",
                            f"{models[step.model].name} didn't produce a {src} stem (got {', '.join(sorted(out))}).",
                            "This preset doesn't match the installed model. Re-download it from Models.",
                        )
                    buffers[dst] = audio_io.align([buffers[step.input], out[src]])[1]
            elif isinstance(step, EnsembleStep):
                estimates = []
                for m in step.models:
                    tracker.start(stage)
                    stage += 1
                    out = self._model_run(
                        work,
                        f"{si}-{m}-{tag}",
                        models[m],
                        buffers[step.input],
                        opts,
                        cancel,
                        tracker,
                        keep=[step.stem],
                    )
                    if step.stem not in out:
                        raise PipelineError(
                            "MODEL_OUTPUT",
                            f"{models[m].name} didn't produce a {step.stem} stem.",
                            "This preset doesn't match the installed model. Re-download it from Models.",
                        )
                    estimates.append(audio_io.align([buffers[step.input], out[step.stem]])[1])
                tracker.start(stage)
                stage += 1
                buffers[step.into] = ensemble_mean(estimates)
                tracker.update(100)
            elif isinstance(step, SubtractStep):
                a, b = audio_io.align([buffers[step.a], buffers[step.b]])
                buffers[step.into] = (a - b).astype(np.float32)
            elif isinstance(step, AddStep):
                a, b = audio_io.align([buffers[step.a], buffers[step.b]])
                buffers[step.into] = (a + b).astype(np.float32)
            if cancel.is_set():
                raise Cancelled()

        # Last: write stems at the input's sample rate.
        tracker.start(stage)
        self.backend.release()
        outputs: list[tuple[str, Path, int]] = []
        ext = audio_io.EXTENSIONS[opts.fmt]
        # Models run at 44.1 kHz. For other input rates, whatever the round trip loses (e.g. the
        # band above 22.05 kHz of a 96 kHz file) goes into the residual stem, so stems still null
        # against the original mix.
        lost: np.ndarray | None = None
        residual_stem = next((s for s in ("instrumental", "other") if s in preset.outputs), None)
        if audio.rate != MODEL_RATE and residual_stem:
            round_trip = audio_io.align(
                [audio.samples, audio_io.resample(buffers["mix"], MODEL_RATE, audio.rate)]
            )[1]
            lost = audio.samples - round_trip
        for i, stem in enumerate(preset.outputs):
            if cancel.is_set():
                raise Cancelled()
            data = audio_io.resample(buffers[stem], MODEL_RATE, audio.rate)
            data = audio_io.align([audio.samples, data])[1]
            if lost is not None and stem == residual_stem:
                data = data + lost
            path = output_folder / f"{track_name} - {stem}.{ext}"
            try:
                size = audio_io.write(path, data, audio.rate, opts.fmt)
            except (OSError, AudioError) as e:
                raise PipelineError(
                    "OUTPUT_WRITE_FAILED",
                    f"Couldn't write {path.name}: {e}",
                    "Check the output folder exists and you can write to it, or pick another in Settings.",
                ) from e
            outputs.append((stem, path, size))
            tracker.update((i + 1) / len(preset.outputs) * 100)
        self.cleanup(job_id)
        return RunResult(outputs, audio.duration_s, audio.rate)

    def _model_run(
        self,
        work: Path,
        key: str,
        model: ModelSpec,
        x: np.ndarray,
        opts: RunOptions,
        cancel: threading.Event,
        tracker: Tracker,
        keep: list[str],
    ) -> dict[str, np.ndarray]:
        cache = work / f"{_safe(key)}.npz"
        if cache.is_file():
            try:
                with np.load(cache) as z:
                    out = {k: z[k] for k in z.files}
                tracker.update(100)
                return out
            except (OSError, ValueError):
                cache.unlink(missing_ok=True)

        with self.store.hold(model.id):
            if not self.store.is_installed(model.id):
                raise PipelineError(
                    "MODEL_MISSING",
                    f"{model.name} isn't downloaded.",
                    "Download it from the Models screen, then retry.",
                )
            out = self._separate_with_retry(model, x, opts, cancel, tracker)

        out = {k: v for k, v in out.items() if k in keep}
        tmp = cache.with_suffix(".tmp.npz")
        np.savez(tmp, **out)
        tmp.replace(cache)
        return out

    def _separate_with_retry(
        self, model: ModelSpec, x: np.ndarray, opts: RunOptions, cancel: threading.Event, tracker: Tracker
    ) -> dict[str, np.ndarray]:
        peak = float(np.max(np.abs(x))) if x.size else 0.0
        gain = MODEL_INPUT_PEAK / peak if peak > MODEL_INPUT_PEAK else 1.0
        fed = (x * gain).astype(np.float32) if gain != 1.0 else x

        for attempt, small in enumerate((False, True)):
            try:
                self.backend.load(model, opts.device, opts.overlap, small_chunks=small)
                runs = 2 if opts.tta else 1
                reporter = _ModelReporter(tracker, cancel, self.backend.passes_per_run(model) * runs)
                out = self.backend.separate(fed, reporter)
                if opts.tta:
                    inv = self.backend.separate(-fed, reporter)
                    out = tta_combine(out, inv)
                tracker.update(100)
                return {k: (v / gain).astype(np.float32) for k, v in out.items()}
            except Cancelled:
                raise
            except Exception as e:
                if not is_oom(e):
                    raise
                self.backend.release()
                if attempt == 0:
                    self.on_log("warning", f"{model.name} ran out of memory; retrying with smaller chunks.")
                    continue
                device = {"mps": "the GPU", "cpu": "the CPU"}.get(opts.device, "the GPU")
                raise PipelineError(
                    "OOM",
                    f"{device[0].upper()}{device[1:]} ran out of memory during {model.name}.",
                    "Lower overlap or switch to CPU, then retry.",
                ) from e
        raise AssertionError("unreachable")


def _safe(key: str) -> str:
    return (
        hashlib.sha1(key.encode()).hexdigest()[:10]
        + "-"
        + "".join(c if c.isalnum() or c in "-_" else "_" for c in key)
    )


__all__ = [
    "Cancelled",
    "DownloadError",
    "Pipeline",
    "PipelineError",
    "RunOptions",
    "RunResult",
    "Stage",
    "Tracker",
    "ensemble_mean",
    "is_oom",
    "stages_for",
    "tta_combine",
]
