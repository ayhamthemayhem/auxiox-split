"""audio-separator (PyTorch) backend.

Signatures confirmed against the installed audio-separator 0.49.1 source:
  Separator(model_file_dir, output_dir, normalization_threshold, amplification_threshold,
            sample_rate, mdxc_params, demucs_params, log_level, ...)
  Separator.load_model(model_filename, force_reload=False)
  Separator.separate_numpy(audio (frames, ch) float, sample_rate) -> {stem name: (frames, 2)}
Device: the Separator auto-picks CUDA/MPS/CPU in its constructor; `torch_device` is read when a
model loads, so we override it there. Progress: both MDXC (RoFormer) and Demucs iterate their
chunks through `tqdm`; we swap in a stand-in that reports each chunk and raises on cancel.
"""

from __future__ import annotations

import gc
import logging
import threading
import types
from collections.abc import Callable, Iterable, Iterator
from pathlib import Path
from typing import Any

import numpy as np

from ..audio_io import MODEL_RATE
from ..presets import ModelSpec

log = logging.getLogger(__name__)

# Spec overlap levels 2/4/8 → Demucs window overlap ratio (its default is 0.25).
DEMUCS_OVERLAP = {2: 0.25, 4: 0.5, 8: 0.75}
DEMUCS_SMALL_SEGMENT = 4  # seconds; used on the out-of-memory retry


class ChunkReporter:
    """Receives chunk progress from inside the model's loop. May raise to cancel."""

    def chunk(self, done: int, total: int) -> None:  # pragma: no cover - interface
        raise NotImplementedError


_local = threading.local()


class _ProgressTqdm:
    """Drop-in for the slice of tqdm audio-separator uses in its chunk loops."""

    def __init__(
        self, iterable: Iterable[Any] | None = None, total: int | None = None, *args: Any, **kwargs: Any
    ):
        self.iterable = iterable
        if total is None and iterable is not None and hasattr(iterable, "__len__"):
            total = len(iterable)  # type: ignore[arg-type]
        self.total = total or 0
        self.n = 0

    def __len__(self) -> int:
        return len(self.iterable) if self.iterable is not None else self.total  # type: ignore[arg-type]

    def __iter__(self) -> Iterator[Any]:
        reporter: ChunkReporter | None = getattr(_local, "reporter", None)
        assert self.iterable is not None
        for item in self.iterable:
            if reporter is not None:
                reporter.chunk(self.n, self.total)  # raises Cancelled between chunks
            yield item
            self.n += 1
        if reporter is not None:
            reporter.chunk(self.n, self.total)

    def update(self, n: int = 1) -> None:
        self.n += n

    def close(self) -> None:
        pass

    def set_description(self, *a: Any, **k: Any) -> None:
        pass

    def set_postfix(self, *a: Any, **k: Any) -> None:
        pass

    def __enter__(self) -> _ProgressTqdm:
        return self

    def __exit__(self, *exc: Any) -> None:
        pass


_patched = False


def _patch_progress() -> None:
    global _patched
    if _patched:
        return
    from audio_separator.separator.architectures import mdxc_separator
    from audio_separator.separator.uvr_lib_v5.demucs import apply as demucs_apply

    mdxc_separator.tqdm = _ProgressTqdm  # `from tqdm import tqdm` in that module
    demucs_apply.tqdm = types.SimpleNamespace(tqdm=_ProgressTqdm)  # `tqdm.tqdm(futures)` there
    _patched = True


def is_oom(e: BaseException) -> bool:
    import torch

    if isinstance(e, getattr(torch, "OutOfMemoryError", ())):
        return True
    text = str(e).lower()
    return (
        isinstance(e, RuntimeError | MemoryError)
        and ("out of memory" in text or "mps backend out of memory" in text or "insufficient memory" in text)
        or isinstance(e, MemoryError)
    )


class TorchBackend:
    def __init__(self, models_dir: Path, scratch_dir: Path):
        self.models_dir = models_dir
        self.scratch_dir = scratch_dir
        self._sep: Any = None
        self._device: str | None = None
        self._loaded: tuple[Any, ...] | None = None
        self._dim_t: dict[str, int] = {}

    def _separator(self, device: str) -> Any:
        if self._sep is not None and self._device == device:
            return self._sep
        _patch_progress()
        import torch
        from audio_separator.separator import Separator

        self.release()
        self.scratch_dir.mkdir(parents=True, exist_ok=True)
        sep = Separator(
            log_level=logging.WARNING,
            model_file_dir=str(self.models_dir),
            output_dir=str(self.scratch_dir),
            # Stems come back at the level we feed in: no per-stem peak normalisation.
            normalization_threshold=1.0,
            amplification_threshold=0.0,
            sample_rate=MODEL_RATE,
        )
        sep.torch_device = torch.device(device)
        sep.torch_device_cpu = torch.device("cpu")
        sep.torch_device_mps = torch.device("mps") if device == "mps" else None
        if device == "cpu":
            sep.onnx_execution_provider = ["CPUExecutionProvider"]
        self._sep, self._device, self._loaded = sep, device, None
        return sep

    def load(self, model: ModelSpec, device: str, overlap: int, small_chunks: bool = False) -> None:
        sep = self._separator(device)
        key = (model.load, device, overlap, small_chunks)
        if key == self._loaded:
            return
        if model.arch == "mdxc":
            seg = self._dim_t.get(model.load, 256)
            sep.arch_specific_params["MDXC"] = {
                "segment_size": max(32, seg // 2) if small_chunks else seg,
                "override_model_segment_size": small_chunks,
                "batch_size": 1,
                "overlap": overlap,
                "pitch_shift": 0,
                "process_all_stems": True,
            }
        else:
            sep.arch_specific_params["Demucs"] = {
                "segment_size": DEMUCS_SMALL_SEGMENT if small_chunks else "Default",
                "shifts": 1,
                "overlap": DEMUCS_OVERLAP.get(overlap, 0.5),
                "segments_enabled": True,
            }
        sep.load_model(model.load, force_reload=True)
        inst = sep.model_instance
        cfg = getattr(inst, "model_data_cfgdict", None)
        if cfg is not None and model.load not in self._dim_t:
            try:
                self._dim_t[model.load] = int(cfg.inference.dim_t)
            except AttributeError:
                pass
        self._loaded = key

    def passes_per_run(self, model: ModelSpec) -> int:
        """How many tqdm chunk loops one separation runs (Demucs bags run one per sub-model)."""
        if model.arch != "demucs":
            return 1
        inst = self._sep.model_instance if self._sep is not None else None
        bag = getattr(inst, "demucs_model_instance", None)
        if bag is None and inst is not None and hasattr(inst, "_ensure_model_loaded"):
            inst._ensure_model_loaded()
            bag = getattr(inst, "demucs_model_instance", None)
        sub = getattr(bag, "models", None)
        return len(sub) if sub else 1

    def separate(self, audio: np.ndarray, reporter: ChunkReporter | None = None) -> dict[str, np.ndarray]:
        """audio: (frames, 2) float32 at 44.1 kHz. Returns lower-cased stem name → (frames, 2)."""
        assert self._sep is not None, "load() first"
        _local.reporter = reporter
        try:
            out = self._sep.separate_numpy(audio, MODEL_RATE)
        finally:
            _local.reporter = None
        return {str(k).lower(): np.asarray(v, dtype=np.float32) for k, v in out.items()}

    def release(self) -> None:
        """Free the loaded model and the GPU cache."""
        if self._sep is None:
            return
        self._sep.model_instance = None
        self._sep = None
        self._loaded = None
        gc.collect()
        try:
            import torch

            if torch.backends.mps.is_available():
                torch.mps.empty_cache()
            if torch.cuda.is_available():
                torch.cuda.empty_cache()
        except Exception:  # noqa: BLE001 - best effort
            pass


BackendFactory = Callable[[Path, Path], TorchBackend]
