import threading
import time
from pathlib import Path

import pytest

from auxiox_split_engine.models import Cancelled, ModelStore
from auxiox_split_engine.paths import expose_ffmpeg, find_ffmpeg, presets_file
from auxiox_split_engine.pipeline import PipelineError, RunOptions, Tracker, stages_for
from auxiox_split_engine.presets import load_catalog
from auxiox_split_engine.worker import ProcessRunner


@pytest.fixture(autouse=True)
def _ffmpeg(tmp_path_factory: pytest.TempPathFactory) -> None:
    ff = find_ffmpeg()
    if ff is None:
        pytest.skip("ffmpeg not available")
    expose_ffmpeg(ff, tmp_path_factory.mktemp("bin"))


def runner(tmp_path: Path, **fake) -> tuple[ProcessRunner, object]:  # noqa: ANN003
    cat = load_catalog(presets_file())
    store = ModelStore(cat, tmp_path / "models")
    for f in cat.models["bs-roformer-viperx"].files:  # sparse placeholders: "installed", no disk used
        with open(store.dir / f.name, "wb") as fh:
            fh.truncate(f.size)
    spec = {"factory": "tests.conftest:FakeBackend", "kwargs": fake}
    return ProcessRunner(store, tmp_path / "work", presets_file(), backend=spec), cat


def run(r: ProcessRunner, cat, clip: Path, out: Path, cancel=None, seen=None):  # noqa: ANN001
    p = cat.presets["vocals"]
    return r.run(
        job_id="w1",
        input_path=clip,
        preset=p,
        opts=RunOptions("cpu", 4, False, "wav24"),
        output_folder=out,
        track_name="t",
        cancel=cancel or threading.Event(),
        tracker=Tracker(
            stages_for(p, cat.models, False), (seen.append if seen is not None else lambda _p: None)
        ),
    )


def test_runs_a_job_in_a_child_process(tmp_path, clip):
    r, cat = runner(tmp_path)
    seen = []
    res = run(r, cat, clip, tmp_path / "out", seen=seen)
    assert [s for s, *_ in res.outputs] == ["vocals", "instrumental"]
    assert all(p.is_file() for _, p, _ in res.outputs)
    assert any(p.stage.startswith("Model 1/1") for p in seen)


def test_a_finished_child_exits_on_its_own(tmp_path, clip, monkeypatch):
    from auxiox_split_engine import worker

    reaped = []
    real = worker._reap
    monkeypatch.setattr(
        worker, "_reap", lambda proc, out, grace=0.0: (reaped.append(proc), real(proc, out, grace))
    )
    r, cat = runner(tmp_path)
    run(r, cat, clip, tmp_path / "out")
    deadline = time.monotonic() + 10
    while not reaped and time.monotonic() < deadline:
        time.sleep(0.05)
    reaped[0].join(timeout=10)
    assert reaped[0].exitcode == 0  # not -9: done means it was allowed to exit cleanly


def test_cancel_is_honoured_between_chunks(tmp_path, clip):
    r, cat = runner(tmp_path, chunks=400, delay=0.05)
    cancel = threading.Event()
    seen = []

    def watch():  # noqa: ANN202
        while not any(p.stage.startswith("Model") and p.percent > 0 for p in list(seen)):
            time.sleep(0.02)
        cancel.set()

    threading.Thread(target=watch, daemon=True).start()
    with pytest.raises(Cancelled):
        run(r, cat, clip, tmp_path / "out", cancel=cancel, seen=seen)


def test_a_stuck_child_is_killed_within_two_seconds(tmp_path, clip):
    r, cat = runner(tmp_path, chunks=1, delay=30)  # one 30 s "chunk": never reaches a cancel check
    cancel = threading.Event()
    seen = []
    threading.Thread(target=lambda: (time.sleep(3), cancel.set()), daemon=True).start()
    t0 = time.monotonic()
    with pytest.raises(Cancelled):
        run(r, cat, clip, tmp_path / "out", cancel=cancel, seen=seen)
    assert time.monotonic() - t0 - 3 < 2.0


def test_a_crashing_child_becomes_a_readable_failure(tmp_path, clip):
    r, cat = runner(tmp_path, abort=True)
    with pytest.raises(PipelineError) as err:
        run(r, cat, clip, tmp_path / "out")
    assert err.value.code == "WORKER_CRASHED" and "switch to CPU" in err.value.hint


def test_an_unexpected_error_reaches_the_log_with_its_traceback(tmp_path, clip):
    r, cat = runner(tmp_path, raise_bug=True)
    logged: list[tuple[str, str]] = []
    r.on_log = lambda level, msg: logged.append((level, msg))
    with pytest.raises(PipelineError) as err:
        run(r, cat, clip, tmp_path / "out")
    assert err.value.code == "INTERNAL"
    assert any(level == "error" and "Traceback" in msg and "AttributeError" in msg for level, msg in logged)
