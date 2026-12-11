import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from auxiox_split_engine import runtime as runtime_mod
from auxiox_split_engine.api import create_app, openapi_document
from auxiox_split_engine.devices import Probe
from auxiox_split_engine.models import ModelStore
from auxiox_split_engine.runtime import Runtime

from .conftest import FakeBackend

TOKEN = "t0k3n"
AUTH = {"Authorization": f"Bearer {TOKEN}"}
MAC = Probe(cuda=False, cuda_name=None, cuda_memory=None, mps=True, apple_silicon=True, mlx_installed=False)


@pytest.fixture
def rt(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, all_installed):
    monkeypatch.setattr(runtime_mod, "probe", lambda: MAC)
    r = Runtime(tmp_path / "data", backend=FakeBackend(chunks=5, delay=0.02), resolve_device=lambda d: "cpu")
    r.start()
    yield r
    r.stop()


@pytest.fixture
def client(rt: Runtime):
    with TestClient(create_app(rt, TOKEN)) as c:
        yield c


def wait_for(client: TestClient, job_id: str, statuses: set[str], timeout: float = 15.0) -> dict:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        job = client.get(f"/jobs/{job_id}", headers=AUTH).json()
        if job["status"] in statuses:
            return job
        time.sleep(0.05)
    raise AssertionError(f"job stayed {job['status']}")


def body(clip: Path, out: Path, preset: str = "vocals", **kw) -> dict:
    return {
        "input_path": str(clip),
        "preset_id": preset,
        "output_dir": str(out),
        "format": "wav24",
        "overlap": 4,
        "device": "auto",
        "tta": False,
        **kw,
    }


def test_every_route_rejects_a_missing_or_wrong_token(client):
    routes = [
        ("get", "/health"),
        ("get", "/system"),
        ("get", "/presets"),
        ("get", "/models"),
        ("post", "/models/htdemucs-ft/download"),
        ("delete", "/models/htdemucs-ft"),
        ("post", "/jobs"),
        ("get", "/jobs"),
        ("get", "/jobs/x"),
        ("post", "/jobs/x/cancel"),
        ("delete", "/jobs/x"),
        ("post", "/jobs/x/export"),
        ("get", "/settings"),
        ("put", "/settings"),
    ]
    for method, path in routes:
        assert getattr(client, method)(path).status_code == 401, path
        assert getattr(client, method)(path, headers={"Authorization": "Bearer nope"}).status_code == 401, (
            path
        )


def test_websocket_rejects_a_wrong_token(client):
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/events?token=nope") as ws:
            ws.receive_json()


def test_read_routes(client):
    assert client.get("/health", headers=AUTH).json()["status"] == "ok"
    system = client.get("/system", headers=AUTH).json()
    assert system["chosen_device"] == "mps" and {d["id"] for d in system["devices"]} >= {
        "mps",
        "cpu",
        "cuda:0",
        "mlx",
    }
    presets = client.get("/presets", headers=AUTH).json()
    assert [p["id"] for p in presets if p["is_default"]] == ["ultimate"]
    models = client.get("/models", headers=AUTH).json()
    assert {m["id"] for m in models} >= {"bs-roformer-sw", "htdemucs-ft"}
    assert client.get("/jobs", headers=AUTH).json() == []
    assert client.get("/jobs/missing", headers=AUTH).status_code == 404


def test_settings_round_trip(client, tmp_path):
    s = client.get("/settings", headers=AUTH).json()
    assert s["default_preset"] == "ultimate" and s["format"] == "wav24" and s["overlap"] == 4
    updated = client.put(
        "/settings", headers=AUTH, json={"overlap": 8, "output_dir": str(tmp_path / "x")}
    ).json()
    assert updated["overlap"] == 8 and updated["format"] == "wav24"
    assert client.get("/settings", headers=AUTH).json()["overlap"] == 8
    assert client.put("/settings", headers=AUTH, json={"default_preset": "nope"}).status_code == 400
    assert client.put("/settings", headers=AUTH, json={"overlap": 5}).status_code == 422


def test_job_lifecycle_with_events(client, clip, tmp_path):
    with client.websocket_connect(f"/events?token={TOKEN}") as ws:
        res = client.post("/jobs", headers=AUTH, json=body(clip, tmp_path / "out"))
        assert res.status_code == 201
        job_id = res.json()["job_id"]
        statuses, progress = [], 0
        while "done" not in statuses:
            ev = ws.receive_json()
            if ev["type"] == "job.status":
                statuses.append(ev["job"]["status"])
            elif ev["type"] == "job.progress":
                progress += 1
                assert ev["job_id"] == job_id
    assert statuses[0] == "queued" and "running" in statuses and progress > 0
    job = client.get(f"/jobs/{job_id}", headers=AUTH).json()
    assert job["status"] == "done" and job["track_name"] == "Test Song"
    assert [o["stem"] for o in job["outputs"]] == ["vocals", "instrumental"]
    assert job["output_folder"] == str(tmp_path / "out" / "Test Song")
    assert job["sample_rate"] == 48000 and job["finished_at"]
    assert all(Path(o["path"]).is_file() for o in job["outputs"])


def test_cancel_a_running_job_within_two_seconds(rt, client, clip, tmp_path):
    rt.pipeline.backend.chunks, rt.pipeline.backend.delay = 400, 0.05
    job_id = client.post("/jobs", headers=AUTH, json=body(clip, tmp_path / "out")).json()["job_id"]
    wait_for(client, job_id, {"running"})
    time.sleep(0.3)
    t0 = time.monotonic()
    assert client.post(f"/jobs/{job_id}/cancel", headers=AUTH).status_code == 204
    job = wait_for(client, job_id, {"cancelled"}, timeout=5)
    assert time.monotonic() - t0 < 2.0 and job["finished_at"]


def test_cancel_a_queued_job_and_delete(rt, client, clip, tmp_path):
    rt.pipeline.backend.chunks, rt.pipeline.backend.delay = 200, 0.05
    first = client.post("/jobs", headers=AUTH, json=body(clip, tmp_path / "out")).json()["job_id"]
    second = client.post("/jobs", headers=AUTH, json=body(clip, tmp_path / "out")).json()["job_id"]
    assert client.get(f"/jobs/{second}", headers=AUTH).json()["status"] == "queued"
    client.post(f"/jobs/{second}/cancel", headers=AUTH)
    assert client.get(f"/jobs/{second}", headers=AUTH).json()["status"] == "cancelled"
    assert client.delete(f"/jobs/{second}", headers=AUTH).status_code == 204
    assert (
        client.delete(f"/jobs/{first}", headers=AUTH).status_code == 204
    )  # deleting a running job cancels it
    assert client.get("/jobs", headers=AUTH).json() == []


def test_create_job_validates_input(client, tmp_path):
    assert (
        client.post("/jobs", headers=AUTH, json=body(tmp_path / "missing.wav", tmp_path)).status_code == 400
    )
    assert client.post("/jobs", headers=AUTH, json=body(tmp_path, tmp_path, preset="nope")).status_code == 400
    assert client.post("/jobs", headers=AUTH, json=body(tmp_path, tmp_path, format="ogg")).status_code == 422


def test_export_reencodes_next_to_the_originals(client, clip, tmp_path):
    job_id = client.post("/jobs", headers=AUTH, json=body(clip, tmp_path / "out")).json()["job_id"]
    wait_for(client, job_id, {"done"})
    res = client.post(f"/jobs/{job_id}/export", headers=AUTH, json={"format": "flac"})
    assert res.status_code == 200
    out = res.json()
    assert [Path(o["path"]).name for o in out["outputs"]] == [
        "Test Song - vocals.flac",
        "Test Song - instrumental.flac",
    ]
    assert all(Path(o["path"]).is_file() for o in out["outputs"])
    # Same extension: re-encoded in place, and the job now records the new format.
    client.post(f"/jobs/{job_id}/export", headers=AUTH, json={"format": "wav16"})
    assert client.get(f"/jobs/{job_id}", headers=AUTH).json()["format"] == "wav16"


def test_delete_outputs_removes_files(client, clip, tmp_path):
    job_id = client.post("/jobs", headers=AUTH, json=body(clip, tmp_path / "out")).json()["job_id"]
    job = wait_for(client, job_id, {"done"})
    client.delete(f"/jobs/{job_id}?delete_outputs=true", headers=AUTH)
    assert not any(Path(o["path"]).exists() for o in job["outputs"])
    assert not Path(job["output_folder"]).exists()


def test_failed_job_carries_an_error(rt, client, clip, tmp_path, monkeypatch):
    rt.pipeline.backend.oom_runs = 2
    job_id = client.post("/jobs", headers=AUTH, json=body(clip, tmp_path / "out")).json()["job_id"]
    job = wait_for(client, job_id, {"failed"})
    assert job["error"]["error_code"] == "OOM" and job["error"]["hint"]


def test_queue_survives_a_restart(tmp_path, clip, monkeypatch, all_installed):
    monkeypatch.setattr(runtime_mod, "probe", lambda: MAC)
    data = tmp_path / "data"
    r1 = Runtime(
        data, backend=FakeBackend(), resolve_device=lambda d: "cpu"
    )  # never started: job stays queued
    from auxiox_split_engine.schemas import CreateJobRequest

    job = r1.jobs.create(CreateJobRequest(**body(clip, tmp_path / "out")))
    r2 = Runtime(data, backend=FakeBackend(), resolve_device=lambda d: "cpu")
    assert r2.jobs.get(job.id).status == "queued"
    r2.start()
    with TestClient(create_app(r2, TOKEN)) as c:
        assert wait_for(c, job.id, {"done"})["status"] == "done"
    r2.stop()


def test_model_download_and_delete_routes(client, monkeypatch):
    calls = []
    monkeypatch.setattr(ModelStore, "start_download", lambda self, mid: calls.append(("dl", mid)))
    monkeypatch.setattr(ModelStore, "delete", lambda self, mid: calls.append(("rm", mid)))
    assert client.post("/models/htdemucs-ft/download", headers=AUTH).status_code == 204
    assert client.delete("/models/htdemucs-ft", headers=AUTH).status_code == 204
    assert calls == [("dl", "htdemucs-ft"), ("rm", "htdemucs-ft")]
    monkeypatch.undo()
    assert client.post("/models/nope/download", headers=AUTH).status_code == 404


def test_cors_allows_the_webview(client):
    res = client.options(
        "/health",
        headers={
            "Origin": "tauri://localhost",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization",
        },
    )
    assert res.status_code == 200 and res.headers["access-control-allow-origin"] == "tauri://localhost"


def test_openapi_includes_event_schemas():
    doc = openapi_document()
    schemas = doc["components"]["schemas"]
    assert {"Job", "EngineEvent", "JobProgressEvent", "ModelDownloadEvent", "ExportResponse"} <= set(schemas)
    assert "/jobs/{job_id}/export" in doc["paths"]
