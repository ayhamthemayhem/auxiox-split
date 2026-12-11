"""Runs each job's separation in a child process.

Why a process and not a thread:
- Cancel within ~2 s. A RoFormer chunk can take several seconds on a laptop GPU and the
  library only yields between chunks. The child checks the cancel flag between chunks; if
  it hasn't exited a second after the flag is set, the parent kills it, which stops GPU work.
- Crash isolation. Some GPU out-of-memory failures (notably on MPS) abort the process
  instead of raising. The API server survives and reports a readable error.
- Memory. Model weights and the GPU cache are fully returned to the OS after every job.
"""

from __future__ import annotations

import contextlib
import importlib
import logging
import multiprocessing as mp
import os
import queue
import signal
import sys
import threading
import time
import traceback
import warnings
from collections.abc import Callable
from pathlib import Path
from typing import Any

from .models import Cancelled, ModelStore
from .pipeline import Pipeline, PipelineError, RunOptions, RunResult, Tracker, stages_for
from .presets import PresetSpec, load_catalog
from .schemas import JobProgress

log = logging.getLogger(__name__)

KILL_AFTER_S = 1.0


def _make_backend(spec: dict[str, Any], models_dir: Path, scratch: Path) -> Any:
    if spec.get("factory"):
        module, _, attr = spec["factory"].partition(":")
        return getattr(importlib.import_module(module), attr)(**spec.get("kwargs", {}))
    from .backends.torch_backend import TorchBackend

    return TorchBackend(models_dir, scratch)


def quiet_known_noise() -> None:
    """Drop two harmless messages that otherwise land in engine.log on every job."""
    # rotary-embedding-torch (used by the RoFormers) still spells torch.cuda.amp.autocast the old
    # way, and torch warns about it each time a job process imports it. CUDA isn't used on a Mac.
    warnings.filterwarnings("ignore", message=r"`torch\.cuda\.amp\.autocast", category=FutureWarning)
    # audio-separator looks for ONNX Runtime's CoreML provider, which only ONNX models would use; no
    # preset does, and PyTorch runs on the GPU through MPS regardless.
    logging.getLogger("audio_separator.separator.separator").addFilter(
        lambda record: "CoreMLExecutionProvider" not in record.getMessage()
    )


def child_main(out: Any, cancel: Any, params: dict[str, Any]) -> None:
    """Entry point of the child process. Talks to the parent only through `out`."""
    os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
    os.environ["PATH"] = params["path"]
    with contextlib.suppress(ValueError, AttributeError):
        signal.signal(signal.SIGINT, signal.SIG_IGN)  # the parent decides when we stop
    logging.basicConfig(level=logging.WARNING)
    quiet_known_noise()
    try:
        catalog = load_catalog(Path(params["presets_path"]))
        store = ModelStore(catalog, Path(params["models_dir"]))
        backend = _make_backend(params["backend"], store.dir, Path(params["work_root"]) / "_scratch")
        pipeline = Pipeline(backend, store, Path(params["work_root"]))
        pipeline.on_log = lambda level, msg: out.put(("log", level, msg))
        preset = catalog.presets[params["preset_id"]]
        tracker = Tracker(
            stages_for(preset, catalog.models, params["opts"]["tta"]),
            lambda p: out.put(("progress", p.model_dump(mode="json"))),
        )
        result = pipeline.run(
            job_id=params["job_id"],
            input_path=Path(params["input_path"]),
            preset=preset,
            opts=RunOptions(**params["opts"]),
            output_folder=Path(params["output_folder"]),
            track_name=params["track_name"],
            cancel=cancel,
            tracker=tracker,
            on_decoded=lambda d, r: out.put(("decoded", d, r)),
        )
        out.put(
            ("done", [(s, str(p), n) for s, p, n in result.outputs], result.duration_s, result.sample_rate)
        )
    except Cancelled:
        out.put(("cancelled",))
    except PipelineError as e:
        out.put(("error", e.code, e.message, e.hint))
    except BaseException as e:  # noqa: BLE001 - everything else is reported, then the child exits
        # Traceback first: the parent stops reading at "error". stderr lands in the shell's engine.log.
        tb = traceback.format_exc()
        print(tb, file=sys.stderr, flush=True)
        out.put(("log", "error", tb))
        out.put(
            ("error", "INTERNAL", f"Separation failed: {e}", "See the engine log for details, then retry.")
        )
    finally:
        with contextlib.suppress(Exception):
            out.close()
            out.join_thread()


# A child that reported "done" is already on its way out; let it exit on its own before forcing it.
FINISHED_GRACE_S = 3.0


def _reap(proc: Any, out: Any, grace: float = 0.0) -> None:
    """Wait for a job's process to go. `grace` > 0: the job finished and the process may exit by
    itself; 0: the job failed or was cancelled and the process has already been killed."""
    started = time.monotonic()
    killed = False
    if grace:
        proc.join(timeout=grace)
        if proc.is_alive():
            proc.kill()
            killed = True
    proc.join(timeout=30)
    with contextlib.suppress(Exception):
        out.close()
    if not grace:
        log.info(
            "separation process stopped after its job failed or was cancelled (exit code %s)", proc.exitcode
        )
    elif killed:
        log.warning(
            "separation process was still running %.0f s after its job finished, so it was killed", grace
        )
    else:
        log.info(
            "separation process exited %.2f s after its job finished (exit code %s)",
            time.monotonic() - started,
            proc.exitcode,
        )


class ProcessRunner:
    """Same interface as Pipeline (run / cleanup / release / on_log), one child per job."""

    def __init__(
        self,
        store: ModelStore,
        work_root: Path,
        presets_path: Path,
        backend: dict[str, Any] | None = None,
    ):
        self.store = store
        self.work_root = work_root
        self.presets_path = presets_path
        self.backend_spec = backend or {}
        self.on_log: Callable[[str, str], None] = lambda _level, _msg: None
        self._ctx = mp.get_context("spawn")

    def cleanup(self, job_id: str) -> None:
        import shutil

        shutil.rmtree(self.work_root / job_id, ignore_errors=True)

    def release(self) -> None:
        pass  # the child took everything with it

    def run(
        self,
        *,
        job_id: str,
        input_path: Path,
        preset: PresetSpec,
        opts: RunOptions,
        output_folder: Path,
        track_name: str,
        cancel: Any,
        tracker: Tracker,
        on_decoded: Callable[[float, int], None] | None = None,
    ) -> RunResult:
        out = self._ctx.Queue()
        child_cancel = self._ctx.Event()
        params = {
            "job_id": job_id,
            "input_path": str(input_path),
            "preset_id": preset.id,
            "opts": {"device": opts.device, "overlap": opts.overlap, "tta": opts.tta, "fmt": opts.fmt},
            "output_folder": str(output_folder),
            "track_name": track_name,
            "presets_path": str(self.presets_path),
            "models_dir": str(self.store.dir),
            "work_root": str(self.work_root),
            "backend": self.backend_spec,
            "path": os.environ.get("PATH", ""),
        }
        proc = self._ctx.Process(
            target=child_main, args=(out, child_cancel, params), name=f"separate-{job_id}", daemon=True
        )
        # Hold the models so they can't be deleted from under the child.
        with contextlib.ExitStack() as held:
            for mid in sorted(preset.model_ids):
                held.enter_context(self.store.hold(mid))
            proc.start()
            finished = False
            try:
                result = self._supervise(proc, out, child_cancel, cancel, tracker, on_decoded)
                finished = True
                return result
            finally:
                if not finished and proc.is_alive():
                    proc.kill()
                # Reap off the status path: macOS can take a moment to tear down a child's GPU
                # memory, and the UI shouldn't wait on that to see "done" or "cancelled".
                grace = FINISHED_GRACE_S if finished else 0.0
                threading.Thread(
                    target=_reap, args=(proc, out, grace), name=f"reap-{job_id}", daemon=True
                ).start()

    def _supervise(
        self,
        proc: Any,
        out: Any,
        child_cancel: Any,
        cancel: Any,
        tracker: Tracker,
        on_decoded: Callable[[float, int], None] | None,
    ) -> RunResult:
        cancelled_at: float | None = None
        exited_at: float | None = None
        while True:
            if cancel.is_set() and cancelled_at is None:
                child_cancel.set()
                cancelled_at = time.monotonic()
                log.debug("cancel: flag seen by supervisor")
            if (
                cancelled_at is not None
                and time.monotonic() - cancelled_at > KILL_AFTER_S
                and proc.is_alive()
            ):
                proc.kill()
                raise Cancelled()
            try:
                msg = out.get(timeout=0.05)
            except queue.Empty:
                if not proc.is_alive():
                    # Give the feeder thread a moment to flush the last messages.
                    exited_at = exited_at or time.monotonic()
                    if time.monotonic() - exited_at < 0.5:
                        continue
                    if cancelled_at is not None:
                        raise Cancelled() from None
                    code = proc.exitcode
                    raise PipelineError(
                        "WORKER_CRASHED",
                        f"The separation process stopped unexpectedly (exit code {code}).",
                        "This usually means the GPU ran out of memory. Lower overlap or switch to CPU, then retry.",
                    ) from None
                continue
            kind = msg[0]
            if kind == "progress":
                tracker.emit(JobProgress.model_validate(msg[1]))
            elif kind == "log":
                self.on_log(msg[1], msg[2])
            elif kind == "decoded" and on_decoded:
                on_decoded(msg[1], msg[2])
            elif kind == "done":
                return RunResult([(s, Path(p), n) for s, p, n in msg[1]], msg[2], msg[3])
            elif kind == "cancelled":
                raise Cancelled()
            elif kind == "error":
                raise PipelineError(msg[1], msg[2], msg[3])
