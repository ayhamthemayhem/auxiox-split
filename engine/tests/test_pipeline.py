import threading
import time
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf

from auxiox_split_engine.audio_io import align
from auxiox_split_engine.models import Cancelled, ModelStore
from auxiox_split_engine.paths import expose_ffmpeg, find_ffmpeg, presets_file
from auxiox_split_engine.pipeline import (
    Pipeline,
    PipelineError,
    RunOptions,
    Tracker,
    ensemble_mean,
    is_oom,
    stages_for,
    tta_combine,
)
from auxiox_split_engine.presets import load_catalog

from .conftest import FakeBackend


@pytest.fixture(autouse=True)
def _ffmpeg(tmp_path_factory: pytest.TempPathFactory) -> None:
    ff = find_ffmpeg()
    if ff is None:
        pytest.skip("ffmpeg not available")
    expose_ffmpeg(ff, tmp_path_factory.mktemp("bin"))


def make(tmp_path: Path, backend: FakeBackend) -> tuple[Pipeline, object]:
    cat = load_catalog(presets_file())
    store = ModelStore(cat, tmp_path / "models")
    return Pipeline(backend, store, tmp_path / "work"), cat


def run(pipe: Pipeline, cat, clip: Path, out: Path, preset: str, *, tta=False, cancel=None, progress=None):  # noqa: ANN001
    p = cat.presets[preset]
    return pipe.run(
        job_id="j1",
        input_path=clip,
        preset=p,
        opts=RunOptions(device="cpu", overlap=4, tta=tta, fmt="wav24"),
        output_folder=out,
        track_name=clip.stem,
        cancel=cancel or threading.Event(),
        tracker=Tracker(stages_for(p, cat.models, tta), progress or (lambda _p: None)),
    )


# ---- maths ------------------------------------------------------------------------------


def test_ensemble_mean_averages_aligned_arrays():
    a = np.ones((100, 2), np.float32)
    b = np.full((90, 2), 3.0, np.float32)  # shorter: zero-padded to a's length
    out = ensemble_mean([a, b])
    assert out.shape == (100, 2)
    assert np.allclose(out[:90], 2.0) and np.allclose(out[90:], 0.5)


def test_align_trims_and_pads_to_the_first():
    ref = np.zeros((10, 2))
    long, short = np.ones((14, 2)), np.ones((6, 2))
    _, l2, s2 = align([ref, long, short])
    assert l2.shape == (10, 2) and s2.shape == (10, 2) and s2[6:].sum() == 0


def test_tta_combine_cancels_polarity():
    s = np.linspace(-1, 1, 20, dtype=np.float32).reshape(10, 2)
    combined = tta_combine({"vocals": s + 0.1}, {"vocals": -s + 0.1})  # a bias that flips cancels out
    assert np.allclose(combined["vocals"], s)


def test_is_oom_recognises_gpu_out_of_memory():
    assert is_oom(RuntimeError("CUDA out of memory. Tried to allocate"))
    assert is_oom(RuntimeError("MPS backend out of memory"))
    assert is_oom(MemoryError())
    assert not is_oom(RuntimeError("shape mismatch"))


# ---- runs -------------------------------------------------------------------------------


def test_vocals_preset_writes_stems_that_sum_to_the_mix(tmp_path, clip, all_installed):
    pipe, cat = make(tmp_path, FakeBackend())
    res = run(pipe, cat, clip, tmp_path / "out", "vocals")
    assert [s for s, *_ in res.outputs] == ["vocals", "instrumental"]
    assert res.sample_rate == 48000 and abs(res.duration_s - 2.0) < 1e-3
    for _stem, path, size in res.outputs:
        assert path.name.startswith("Test Song - ") and path.suffix == ".wav" and size > 0
        assert sf.info(path).samplerate == 48000 and sf.info(path).subtype == "PCM_24"
    mix, _ = sf.read(clip)
    total = sum(sf.read(p)[0] for _, p, _ in res.outputs)
    assert np.max(np.abs(total - mix)) < 1e-5  # nulls against the 48 kHz original (24-bit rounding only)
    assert not (tmp_path / "work" / "j1").exists()  # intermediates cleaned up


def test_ultimate_runs_three_models_and_reports_staged_progress(tmp_path, clip, all_installed):
    backend = FakeBackend()
    pipe, cat = make(tmp_path, backend)
    seen = []
    run(pipe, cat, clip, tmp_path / "out", "ultimate", progress=seen.append)
    assert [m for m, *_ in backend.loads] == [
        "bs-roformer-viperx",
        "melband-roformer-big-beta4",
        "bs-roformer-sw",
    ]
    labels = [p.stage for p in seen]
    assert labels[0] == "Reading audio" and labels[-1] == "Writing stems"
    assert "Model 3/3: BS-RoFormer SW" in labels and "Averaging vocals" in labels
    assert {p.stage_count for p in seen} == {6}
    assert all(0 <= p.percent <= 100 for p in seen)


def test_tta_runs_each_model_twice(tmp_path, clip, all_installed):
    backend = FakeBackend()
    pipe, cat = make(tmp_path, backend)
    run(pipe, cat, clip, tmp_path / "out", "vocals", tta=True)
    assert backend.runs == 2


def test_cancel_stops_between_chunks_quickly(tmp_path, clip, all_installed):
    backend = FakeBackend(chunks=200, delay=0.05)  # 10 s of work if never cancelled
    pipe, cat = make(tmp_path, backend)
    cancel = threading.Event()
    threading.Thread(
        target=lambda: (backend.started.wait(5), time.sleep(0.2), cancel.set()), daemon=True
    ).start()
    t0 = time.monotonic()
    with pytest.raises(Cancelled):
        run(pipe, cat, clip, tmp_path / "out", "vocals", cancel=cancel)
    assert time.monotonic() - t0 < 2.0


def test_out_of_memory_retries_once_with_smaller_chunks(tmp_path, clip, all_installed):
    backend = FakeBackend(oom_runs=1)
    pipe, cat = make(tmp_path, backend)
    logs = []
    pipe.on_log = lambda level, msg: logs.append((level, msg))
    run(pipe, cat, clip, tmp_path / "out", "vocals")
    assert [small for *_, small in backend.loads] == [False, True]
    assert logs and logs[0][0] == "warning" and "smaller chunks" in logs[0][1]


def test_out_of_memory_twice_fails_with_a_readable_hint(tmp_path, clip, all_installed):
    pipe, cat = make(tmp_path, FakeBackend(oom_runs=2))
    with pytest.raises(PipelineError) as err:
        run(pipe, cat, clip, tmp_path / "out", "vocals")
    assert err.value.code == "OOM" and "switch to CPU" in err.value.hint


def test_saved_intermediates_resume_after_a_crash(tmp_path, clip, all_installed):
    backend = FakeBackend()
    pipe, cat = make(tmp_path, backend)
    cancel = threading.Event()
    p = cat.presets["ultimate"]

    def stop_at_sw(progress):  # noqa: ANN001
        if progress.stage.startswith("Model 3/3"):
            cancel.set()

    with pytest.raises(Cancelled):
        pipe.run(
            job_id="j1",
            input_path=clip,
            preset=p,
            opts=RunOptions("cpu", 4, False, "wav24"),
            output_folder=tmp_path / "out",
            track_name="t",
            cancel=cancel,
            tracker=Tracker(stages_for(p, cat.models, False), stop_at_sw),
        )
    assert backend.runs == 2  # both vocal models finished and were saved
    resumed = FakeBackend()
    pipe.backend = resumed
    run(pipe, cat, clip, tmp_path / "out", "ultimate")
    assert [m for m, *_ in resumed.loads] == ["bs-roformer-sw"]


def test_unreadable_input_fails_cleanly(tmp_path, all_installed):
    bad = tmp_path / "broken.mp3"
    bad.write_bytes(b"not audio at all")
    pipe, cat = make(tmp_path, FakeBackend())
    with pytest.raises(PipelineError) as err:
        run(pipe, cat, bad, tmp_path / "out", "vocals")
    assert err.value.code == "INPUT_UNREADABLE"


def test_stems_are_ordinary_files(tmp_path):
    from auxiox_split_engine import audio_io

    out = tmp_path / "x - vocals.wav"
    audio_io.write(out, np.zeros((441, 2), np.float32), 44100, "wav24")
    assert out.stat().st_mode & 0o777 == audio_io.FILE_MODE


def test_non_finite_samples_become_silence(tmp_path):
    from auxiox_split_engine import audio_io

    x = np.full((441, 2), 0.5, np.float32)
    x[10:20] = np.nan
    x[30] = np.inf
    out = tmp_path / "x - drums.wav"
    audio_io.write(out, x, 44100, "wav24")
    y, _ = sf.read(out, dtype="float32", always_2d=True)
    assert np.isfinite(y).all() and np.all(y[10:20] == 0) and np.all(y[30] == 0)
    assert abs(y[0, 0] - 0.5) < 1e-6


def test_mp3_output(tmp_path, clip, all_installed):
    pipe, cat = make(tmp_path, FakeBackend())
    p = cat.presets["classic-4"]
    res = pipe.run(
        job_id="j2",
        input_path=clip,
        preset=p,
        opts=RunOptions("cpu", 4, False, "mp3_320"),
        output_folder=tmp_path / "out",
        track_name="t",
        cancel=threading.Event(),
        tracker=Tracker(stages_for(p, cat.models, False), lambda _p: None),
    )
    assert [path.suffix for _, path, _ in res.outputs] == [".mp3"] * 4
