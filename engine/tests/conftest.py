"""Shared fixtures: a fake backend (no torch, no weights) and a short generated clip."""

from __future__ import annotations

import threading
import time
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf

from auxiox_split_engine.models import ModelStore
from auxiox_split_engine.presets import ModelSpec


class FakeBackend:
    """Splits audio into fixed fractions per stem, chunk by chunk, like a real model loop."""

    def __init__(
        self,
        chunks: int = 8,
        delay: float = 0.0,
        oom_runs: int = 0,
        abort: bool = False,
        raise_bug: bool = False,
    ):
        self.abort = abort
        self.raise_bug = raise_bug
        self.chunks = chunks
        self.delay = delay
        self.oom_runs = oom_runs
        self.loads: list[tuple[str, str, int, bool]] = []
        self.runs = 0
        self.released = 0
        self.model: ModelSpec | None = None
        self.started = threading.Event()

    def load(self, model: ModelSpec, device: str, overlap: int, small_chunks: bool = False) -> None:
        self.model = model
        self.loads.append((model.id, device, overlap, small_chunks))

    def passes_per_run(self, model: ModelSpec) -> int:
        return 1

    def separate(self, audio: np.ndarray, reporter=None) -> dict[str, np.ndarray]:  # noqa: ANN001
        assert self.model is not None
        self.started.set()
        if self.abort:
            import os

            os.abort()  # what a hard GPU failure looks like from outside
        if self.raise_bug:
            raise AttributeError("'NoneType' object has no attribute 'version'")
        for i in range(self.chunks):
            if reporter is not None:
                reporter.chunk(i, self.chunks)
            if self.delay:
                time.sleep(self.delay)
        if reporter is not None:
            reporter.chunk(self.chunks, self.chunks)
        self.runs += 1
        if self.oom_runs > 0:
            self.oom_runs -= 1
            raise RuntimeError("MPS backend out of memory (MPS allocated: 17 GB)")
        role = self.model.role
        if role == "Vocals":
            return {"vocals": audio * 0.3, "other": audio * 0.7}
        if role == "6 stems":
            return {s: audio / 6 for s in ("vocals", "drums", "bass", "guitar", "piano", "other")}
        return {s: audio / 4 for s in ("vocals", "drums", "bass", "other")}

    def release(self) -> None:
        self.released += 1


@pytest.fixture
def fake_backend() -> FakeBackend:
    return FakeBackend()


@pytest.fixture
def clip(tmp_path: Path) -> Path:
    """Two seconds of stereo noise-and-tone at 48 kHz (exercises resampling back to the input rate)."""
    rate = 48000
    t = np.arange(rate * 2) / rate
    rng = np.random.default_rng(1)
    x = np.stack([0.3 * np.sin(2 * np.pi * 220 * t), 0.2 * rng.standard_normal(t.size)], axis=1).astype(
        np.float32
    )
    path = tmp_path / "Test Song.wav"
    sf.write(path, x, rate, subtype="PCM_24")
    return path


@pytest.fixture
def all_installed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(ModelStore, "is_installed", lambda self, model_id: True)
