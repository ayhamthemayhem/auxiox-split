"""The job queue: one worker, one job at a time, persisted so it survives restarts.

Jobs that were running when the engine stopped go back to `queued` on the next start and
pick up from their saved intermediates. Cancellation sets a flag the model loop checks
between chunks (and the downloader between blocks), so work stops within about two seconds.
"""

from __future__ import annotations

import json
import logging
import os
import threading
import uuid
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path

from . import audio_io
from .devices import DeviceUnavailable, resolve
from .models import Cancelled, DownloadError, ModelStore
from .pipeline import PipelineError, Runner, RunOptions, Stage, Tracker, stages_for
from .presets import Catalog
from .schemas import (
    TERMINAL_STATUSES,
    CreateJobRequest,
    ExportResponse,
    Job,
    JobError,
    JobOutput,
    JobProgress,
)

log = logging.getLogger(__name__)


class JobNotFound(KeyError):
    pass


class InvalidJob(ValueError):
    pass


def now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def track_name_from(path: str) -> str:
    return Path(path).stem


class JobManager:
    def __init__(
        self,
        data_dir: Path,
        catalog: Catalog,
        store: ModelStore,
        pipeline: Runner,
        publish: Callable[[dict], None],
        resolve_device: Callable[[str], str] = resolve,
    ):
        self.path = data_dir / "jobs.json"
        self.catalog = catalog
        self.store = store
        self.pipeline = pipeline
        self.pipeline.on_log = self._log
        self.publish = publish
        self.resolve_device = resolve_device
        self._lock = threading.RLock()
        self._wake = threading.Condition(self._lock)
        self._jobs: dict[str, Job] = {}
        self._cancel: dict[str, threading.Event] = {}
        self._current: str | None = None
        self._stopping = False
        self._load()
        self._worker = threading.Thread(target=self._loop, name="job-worker", daemon=True)

    # ---- lifecycle ----------------------------------------------------------------------

    def start(self) -> None:
        self._worker.start()

    def stop(self, timeout: float = 3.0) -> None:
        with self._lock:
            self._stopping = True
            for flag in self._cancel.values():
                flag.set()
            self._wake.notify_all()
        if self._worker.is_alive():
            self._worker.join(timeout)

    def _load(self) -> None:
        if not self.path.is_file():
            return
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            log.warning("jobs.json unreadable; starting with an empty queue")
            return
        for item in raw.get("jobs", []):
            try:
                job = Job.model_validate(item)
            except ValueError:
                continue
            if job.status in ("running", "downloading_models"):
                # The engine stopped mid-job: queue it again; saved intermediates are reused.
                job = job.model_copy(update={"status": "queued", "progress": None})
            self._jobs[job.id] = job

    def _save(self) -> None:
        data = {"version": 1, "jobs": [j.model_dump(mode="json") for j in self._jobs.values()]}
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, indent=1), encoding="utf-8")
        os.replace(tmp, self.path)

    # ---- queries ------------------------------------------------------------------------

    def list(self) -> list[Job]:
        with self._lock:
            return list(self._jobs.values())

    def get(self, job_id: str) -> Job:
        with self._lock:
            job = self._jobs.get(job_id)
            if job is None:
                raise JobNotFound(job_id)
            return job

    def busy(self) -> bool:
        with self._lock:
            return self._current is not None

    # ---- commands -----------------------------------------------------------------------

    def create(self, req: CreateJobRequest) -> Job:
        preset = self.catalog.presets.get(req.preset_id)
        if preset is None:
            raise InvalidJob(f"Unknown preset {req.preset_id}")
        input_path = Path(req.input_path).expanduser()
        if not input_path.is_absolute():
            raise InvalidJob("input_path must be an absolute path")
        if not input_path.is_file():
            raise InvalidJob(f"Can't find {input_path}")
        output_dir = Path(req.output_dir).expanduser()
        if not output_dir.is_absolute():
            raise InvalidJob("output_dir must be an absolute path")
        track = track_name_from(str(input_path))
        job = Job(
            id=uuid.uuid4().hex[:12],
            input_path=str(input_path),
            track_name=track,
            preset_id=req.preset_id,
            output_dir=str(output_dir),
            format=req.format,
            overlap=req.overlap,
            device=req.device,
            tta=req.tta,
            status="queued",
            progress=None,
            error=None,
            outputs=[],
            output_folder=str(output_dir / track),
            duration_s=None,
            sample_rate=None,
            created_at=now_iso(),
            finished_at=None,
        )
        with self._lock:
            self._jobs[job.id] = job
            self._save()
            self._wake.notify_all()
        self._emit_status(job)
        return job

    def cancel(self, job_id: str) -> Job:
        log.info("cancel: requested for %s", job_id)
        with self._lock:
            job = self.get(job_id)
            if job.status in TERMINAL_STATUSES:
                return job
            if job.status == "queued" and self._current != job_id:
                job = self._update(job_id, status="cancelled", progress=None, finished_at=now_iso())
                self._emit_status(job)
                self.pipeline.cleanup(job_id)
                return job
            self._cancel.setdefault(job_id, threading.Event()).set()
            return job

    def delete(self, job_id: str, delete_outputs: bool = False) -> None:
        with self._lock:
            job = self.get(job_id)
            if job.status not in TERMINAL_STATUSES:
                self._cancel.setdefault(job_id, threading.Event()).set()
            del self._jobs[job_id]
            self._save()
        if delete_outputs:
            for out in job.outputs:
                Path(out.path).unlink(missing_ok=True)
            if job.output_folder:
                try:
                    Path(job.output_folder).rmdir()  # only if now empty
                except OSError:
                    pass
        if job.status in TERMINAL_STATUSES:
            self.pipeline.cleanup(job_id)

    def export(self, job_id: str, fmt: str) -> ExportResponse:
        job = self.get(job_id)
        if job.status != "done":
            raise InvalidJob("Only finished jobs can be exported")
        ext = audio_io.EXTENSIONS[fmt]
        written: list[JobOutput] = []
        replaced: list[JobOutput] = []
        for out in job.outputs:
            src = Path(out.path)
            if not src.is_file():
                raise InvalidJob(f"{src.name} is missing; it may have been moved or deleted")
            audio = audio_io.read(src)
            dst = src.with_name(f"{job.track_name} - {out.stem}.{ext}")
            size = audio_io.write(dst, audio.samples, audio.rate, fmt)
            item = JobOutput(stem=out.stem, path=str(dst), size_bytes=size)
            written.append(item)
            replaced.append(item if dst == src else out)
        if any(r.path == w.path for r, w in zip(job.outputs, written, strict=True)):
            # Same extension (WAV 16 ↔ 24): the stems were re-encoded in place.
            with self._lock:
                job = self._update(job_id, format=fmt, outputs=replaced)
            self._emit_status(job)
        self._log("info", f"Exported {len(written)} stems as {fmt}")
        return ExportResponse(job_id=job_id, format=fmt, outputs=written)

    # ---- worker -------------------------------------------------------------------------

    def _next(self) -> Job | None:
        for job in self._jobs.values():
            if job.status == "queued":
                return job
        return None

    def _loop(self) -> None:
        while True:
            with self._lock:
                while not self._stopping and self._next() is None:
                    self._wake.wait(timeout=1.0)
                if self._stopping:
                    return
                job = self._next()
                assert job is not None
                self._current = job.id
                flag = self._cancel.setdefault(job.id, threading.Event())
            try:
                self._run(job, flag)
            except Exception:  # noqa: BLE001 - a job failure must never kill the worker
                log.exception("job %s crashed the runner", job.id)
                self._finish(
                    job.id,
                    "failed",
                    JobError(
                        error_code="INTERNAL",
                        message="Something went wrong inside the engine.",
                        hint="See the engine log for details, then retry.",
                    ),
                )
            finally:
                with self._lock:
                    self._current = None
                    self._cancel.pop(job.id, None)

    def _run(self, job: Job, cancel: threading.Event) -> None:
        preset = self.catalog.presets[job.preset_id]

        try:
            device = self.resolve_device(job.device)
        except DeviceUnavailable as e:
            self._finish(
                job.id,
                "failed",
                JobError(
                    error_code="DEVICE_UNAVAILABLE",
                    message=str(e),
                    hint="Pick Auto or CPU in Settings, then retry.",
                ),
            )
            return

        # Download whatever the preset still needs.
        missing = [m for m in preset.model_ids if not self.store.is_installed(m)]
        if missing:
            self._set_status(job.id, "downloading_models")
            try:
                for i, mid in enumerate(missing):
                    spec = self.store.spec(mid)
                    label = f"Downloading {spec.name}"

                    def report(
                        received: int, total: int, mid: str = mid, label: str = label, i: int = i
                    ) -> None:
                        self._progress(
                            job.id,
                            JobProgress(
                                stage=label,
                                stage_index=i,
                                stage_count=len(missing),
                                percent=round(received / max(total, 1) * 100, 1),
                                eta_s=None,
                            ),
                        )
                        self.publish(
                            {
                                "type": "model.download",
                                "model_id": mid,
                                "received_bytes": received,
                                "total_bytes": total,
                                "done": False,
                                "error": None,
                            }
                        )

                    self.store.ensure(mid, cancel=cancel, progress=report)
                    total = spec.size_bytes
                    self.publish(
                        {
                            "type": "model.download",
                            "model_id": mid,
                            "received_bytes": total,
                            "total_bytes": total,
                            "done": True,
                            "error": None,
                        }
                    )
            except Cancelled:
                self._finish(job.id, "cancelled")
                return
            except DownloadError as e:
                self._finish(
                    job.id,
                    "failed",
                    JobError(
                        error_code="MODEL_DOWNLOAD_FAILED",
                        message=str(e),
                        hint="Check your internet connection, then retry.",
                    ),
                )
                return

        if cancel.is_set():
            self._finish(job.id, "cancelled")
            return

        self._set_status(job.id, "running")
        stages: list[Stage] = stages_for(preset, self.catalog.models, job.tta)
        tracker = Tracker(stages, lambda p: self._progress(job.id, p))

        def on_decoded(duration: float, rate: int) -> None:
            with self._lock:
                if job.id in self._jobs:
                    self._update(job.id, duration_s=round(duration, 3), sample_rate=rate)

        try:
            result = self.pipeline.run(
                job_id=job.id,
                input_path=Path(job.input_path),
                preset=preset,
                opts=RunOptions(device=device, overlap=job.overlap, tta=job.tta, fmt=job.format),
                output_folder=Path(job.output_folder or Path(job.output_dir) / job.track_name),
                track_name=job.track_name,
                cancel=cancel,
                tracker=tracker,
                on_decoded=on_decoded,
            )
        except Cancelled:
            log.info("cancel: runner returned for %s", job.id)
            self.pipeline.release()
            self.pipeline.cleanup(job.id)
            self._finish(job.id, "cancelled")
            return
        except PipelineError as e:
            self.pipeline.release()
            self._finish(job.id, "failed", JobError(error_code=e.code, message=e.message, hint=e.hint))
            return

        outputs = [
            JobOutput(stem=stem, path=str(path), size_bytes=size) for stem, path, size in result.outputs
        ]  # type: ignore[arg-type]
        with self._lock:
            if job.id not in self._jobs:
                return
            self._update(
                job.id,
                outputs=outputs,
                duration_s=round(result.duration_s, 3),
                sample_rate=result.sample_rate,
            )
        self._finish(job.id, "done")

    # ---- state helpers ------------------------------------------------------------------

    def _update(self, job_id: str, **changes: object) -> Job:
        job = self._jobs[job_id].model_copy(update=changes)
        self._jobs[job_id] = job
        self._save()
        return job

    def _set_status(self, job_id: str, status: str) -> None:
        with self._lock:
            if job_id not in self._jobs:
                return
            job = self._update(job_id, status=status, progress=None, error=None)
        self._emit_status(job)

    def _finish(self, job_id: str, status: str, error: JobError | None = None) -> None:
        with self._lock:
            if job_id not in self._jobs:
                return
            job = self._update(job_id, status=status, progress=None, error=error, finished_at=now_iso())
        self._emit_status(job)

    def _progress(self, job_id: str, progress: JobProgress) -> None:
        with self._lock:
            job = self._jobs.get(job_id)
            if job is None:
                return
            # Progress is not persisted on every tick; the status save covers restarts.
            self._jobs[job_id] = job.model_copy(update={"progress": progress})
        self.publish({"type": "job.progress", "job_id": job_id, "progress": progress.model_dump(mode="json")})

    def _emit_status(self, job: Job) -> None:
        self.publish({"type": "job.status", "job": job.model_dump(mode="json")})

    def _log(self, level: str, message: str) -> None:
        self.publish({"type": "log", "level": level, "message": message})
