"""FastAPI routes + the /events WebSocket.

Every HTTP request needs `Authorization: Bearer <token>`; the WebSocket takes `?token=`.
The token is generated per launch by the shell, so other local processes can't drive the engine.
"""

from __future__ import annotations

import asyncio
import contextlib
import secrets
from typing import TYPE_CHECKING, Any

from fastapi import Depends, FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.openapi.utils import get_openapi
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import TypeAdapter

from . import __version__
from .audio_io import AudioError
from .jobs import InvalidJob, JobNotFound
from .schemas import (
    ApiError,
    CreateJobRequest,
    CreateJobResponse,
    EngineEvent,
    EngineSettings,
    ExportRequest,
    ExportResponse,
    Health,
    Job,
    ModelInfo,
    Preset,
    SettingsUpdate,
    SystemInfo,
)
from .settings import InvalidSettings

if TYPE_CHECKING:
    from .runtime import Runtime

# The webview's origin: tauri://localhost (macOS), http(s)://tauri.localhost (Windows/Linux),
# plus the Vite dev server.
ALLOWED_ORIGINS = [
    "tauri://localhost",
    "http://tauri.localhost",
    "https://tauri.localhost",
    "http://localhost:1420",
    "http://127.0.0.1:1420",
]

ERRORS: dict[int | str, dict[str, Any]] = {
    401: {"model": ApiError, "description": "Missing or wrong token"},
    404: {"model": ApiError},
}


def create_app(runtime: Runtime | None, token: str) -> FastAPI:
    app = FastAPI(title="Auxiox Split engine", version=__version__, docs_url=None, redoc_url=None)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=ALLOWED_ORIGINS,
        allow_methods=["GET", "POST", "PUT", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
    )
    bearer = HTTPBearer(auto_error=False)

    def auth(creds: HTTPAuthorizationCredentials | None = Depends(bearer)) -> None:
        if creds is None or not secrets.compare_digest(creds.credentials, token):
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Missing or wrong token")

    def rt() -> Runtime:
        assert runtime is not None
        return runtime

    deps = [Depends(auth)]

    @app.get("/health", response_model=Health, dependencies=deps, responses=ERRORS)
    def health() -> Health:
        return Health(status="ok", version=__version__)

    @app.get("/system", response_model=SystemInfo, dependencies=deps, responses=ERRORS)
    def system() -> SystemInfo:
        return rt().system_info()

    @app.get("/presets", response_model=list[Preset], dependencies=deps, responses=ERRORS)
    def presets() -> list[Preset]:
        return rt().presets()

    @app.get("/models", response_model=list[ModelInfo], dependencies=deps, responses=ERRORS)
    def models() -> list[ModelInfo]:
        return rt().store.all_info()

    @app.post("/models/{model_id}/download", status_code=204, dependencies=deps, responses=ERRORS)
    def download_model(model_id: str) -> None:
        try:
            rt().store.start_download(model_id)
        except KeyError as e:
            raise HTTPException(404, f"Unknown model {model_id}") from e

    @app.delete(
        "/models/{model_id}",
        status_code=204,
        dependencies=deps,
        responses={**ERRORS, 409: {"model": ApiError}},
    )
    def delete_model(model_id: str) -> None:
        try:
            rt().store.delete(model_id)
        except KeyError as e:
            raise HTTPException(404, f"Unknown model {model_id}") from e
        except RuntimeError as e:
            raise HTTPException(409, str(e)) from e

    @app.post(
        "/jobs",
        response_model=CreateJobResponse,
        status_code=201,
        dependencies=deps,
        responses={**ERRORS, 400: {"model": ApiError}},
    )
    def create_job(body: CreateJobRequest) -> CreateJobResponse:
        try:
            job = rt().jobs.create(body)
        except InvalidJob as e:
            raise HTTPException(400, str(e)) from e
        return CreateJobResponse(job_id=job.id)

    @app.get("/jobs", response_model=list[Job], dependencies=deps, responses=ERRORS)
    def list_jobs() -> list[Job]:
        return rt().jobs.list()

    @app.get("/jobs/{job_id}", response_model=Job, dependencies=deps, responses=ERRORS)
    def get_job(job_id: str) -> Job:
        try:
            return rt().jobs.get(job_id)
        except JobNotFound as e:
            raise HTTPException(404, f"No job {job_id}") from e

    @app.post("/jobs/{job_id}/cancel", status_code=204, dependencies=deps, responses=ERRORS)
    def cancel_job(job_id: str) -> None:
        try:
            rt().jobs.cancel(job_id)
        except JobNotFound as e:
            raise HTTPException(404, f"No job {job_id}") from e

    @app.delete("/jobs/{job_id}", status_code=204, dependencies=deps, responses=ERRORS)
    def delete_job(job_id: str, delete_outputs: bool = Query(False)) -> None:
        try:
            rt().jobs.delete(job_id, delete_outputs)
        except JobNotFound as e:
            raise HTTPException(404, f"No job {job_id}") from e

    @app.post(
        "/jobs/{job_id}/export",
        response_model=ExportResponse,
        dependencies=deps,
        responses={**ERRORS, 400: {"model": ApiError}},
        summary="Re-encode a finished job's stems into another format, next to the originals",
    )
    def export_job(job_id: str, body: ExportRequest) -> ExportResponse:
        try:
            return rt().jobs.export(job_id, body.format)
        except JobNotFound as e:
            raise HTTPException(404, f"No job {job_id}") from e
        except (InvalidJob, AudioError, OSError) as e:
            raise HTTPException(400, str(e)) from e

    @app.get("/settings", response_model=EngineSettings, dependencies=deps, responses=ERRORS)
    def get_settings() -> EngineSettings:
        return rt().settings.get()

    @app.put(
        "/settings",
        response_model=EngineSettings,
        dependencies=deps,
        responses={**ERRORS, 400: {"model": ApiError}},
    )
    def put_settings(body: SettingsUpdate) -> EngineSettings:
        try:
            return rt().settings.update(body)
        except InvalidSettings as e:
            raise HTTPException(400, str(e)) from e

    @app.websocket("/events")
    async def events(ws: WebSocket, token_param: str = Query("", alias="token")) -> None:
        if not secrets.compare_digest(token_param, token):
            await ws.close(code=status.WS_1008_POLICY_VIOLATION)
            return
        await ws.accept()
        hub = rt().events
        queue = hub.subscribe()

        async def pump() -> None:
            while True:
                await ws.send_json(await queue.get())

        async def drain() -> None:
            # Reads until the client goes away; incoming frames are ignored.
            while True:
                await ws.receive_text()

        tasks = [asyncio.create_task(pump()), asyncio.create_task(drain())]
        try:
            await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        except WebSocketDisconnect:
            pass
        finally:
            for t in tasks:
                t.cancel()
            for t in tasks:
                with contextlib.suppress(asyncio.CancelledError, WebSocketDisconnect, Exception):
                    await t
            hub.unsubscribe(queue)

    def custom_openapi() -> dict[str, Any]:
        if app.openapi_schema:
            return app.openapi_schema
        schema = get_openapi(title=app.title, version=app.version, routes=app.routes)
        # The WebSocket's messages aren't routes; publish their schema so the UI types include them.
        ev = TypeAdapter(EngineEvent).json_schema(ref_template="#/components/schemas/{model}")
        components = schema.setdefault("components", {}).setdefault("schemas", {})
        for name, definition in ev.pop("$defs", {}).items():
            components.setdefault(name, definition)
        components["EngineEvent"] = ev
        app.openapi_schema = schema
        return schema

    app.openapi = custom_openapi  # type: ignore[method-assign]
    return app


def openapi_document() -> dict[str, Any]:
    return create_app(None, "schema").openapi()
