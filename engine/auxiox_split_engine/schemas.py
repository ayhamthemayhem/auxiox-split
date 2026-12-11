"""The engine's API contract, defined once here.

The UI's TypeScript types are generated from the OpenAPI document these models produce
(`pnpm gen:api`), so field names stay snake_case and response models carry no defaults:
every field is required, and "may be empty" is spelled `X | None`.
"""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

StemName = Literal["vocals", "drums", "bass", "guitar", "piano", "other", "instrumental"]
JobStatus = Literal["queued", "downloading_models", "running", "done", "failed", "cancelled"]
OutputFormat = Literal["wav16", "wav24", "flac", "mp3_320"]
DeviceId = Literal["auto", "cpu", "cuda:0", "mps", "mlx"]
ConcreteDeviceId = Literal["cpu", "cuda:0", "mps", "mlx"]
Overlap = Literal[2, 4, 8]
PresetSpeed = Literal["slowest", "slow", "fast", "fastest"]

TERMINAL_STATUSES: frozenset[str] = frozenset({"done", "failed", "cancelled"})


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Health(Strict):
    status: Literal["ok"]
    version: str


class Device(Strict):
    id: ConcreteDeviceId
    name: str
    memory_bytes: int | None = Field(
        description="Dedicated or unified memory available to this device, in bytes."
    )
    available: bool
    reason: str | None = Field(
        description="Why the device is unavailable, shown next to the disabled option."
    )


class SystemInfo(Strict):
    os: str
    arch: str
    engine_version: str
    devices: list[Device]
    chosen_device: ConcreteDeviceId = Field(description="The device `auto` resolves to on this machine.")
    ram_bytes: int
    mlx_available: bool


class Preset(Strict):
    id: str
    name: str
    description: str
    stems: list[StemName]
    speed: PresetSpeed
    pipeline: list[str] = Field(description="Human-readable pipeline steps, in order.")
    model_ids: list[str]
    is_default: bool


class ModelInfo(Strict):
    id: str
    name: str
    filename: str
    architecture: str
    role: str = Field(description='What the model produces, e.g. "Vocals" or "6 stems".')
    size_bytes: int
    installed: bool
    license: str
    source: str = Field(description="Where the weights come from.")
    source_url: str
    notes: str
    used_by: list[str] = Field(description="Preset ids that need this model.")


class JobProgress(Strict):
    stage: str
    stage_index: int = Field(description="Zero-based index of the current stage.")
    stage_count: int
    percent: float = Field(description="Percent of the current stage, 0–100.")
    eta_s: float | None


class JobError(Strict):
    error_code: str
    message: str
    hint: str


class JobOutput(Strict):
    stem: StemName
    path: str
    size_bytes: int


class Job(Strict):
    id: str
    input_path: str
    track_name: str
    preset_id: str
    output_dir: str
    format: OutputFormat
    overlap: Overlap
    device: DeviceId
    tta: bool
    status: JobStatus
    progress: JobProgress | None
    error: JobError | None
    outputs: list[JobOutput]
    output_folder: str | None = Field(
        description="Folder that holds this job's stems: `<output_dir>/<track name>/`."
    )
    duration_s: float | None
    sample_rate: int | None
    created_at: str
    finished_at: str | None


class CreateJobRequest(Strict):
    input_path: str
    preset_id: str
    output_dir: str
    format: OutputFormat
    overlap: Overlap
    device: DeviceId
    tta: bool


class CreateJobResponse(Strict):
    job_id: str


class ExportRequest(Strict):
    format: OutputFormat


class ExportResponse(Strict):
    job_id: str
    format: OutputFormat
    outputs: list[JobOutput] = Field(description="The re-encoded files, written next to the job's stems.")


class EngineSettings(Strict):
    output_dir: str
    default_preset: str
    format: OutputFormat
    device: DeviceId
    overlap: Overlap


class SettingsUpdate(Strict):
    output_dir: str | None = None
    default_preset: str | None = None
    format: OutputFormat | None = None
    device: DeviceId | None = None
    overlap: Overlap | None = None


class ApiError(Strict):
    detail: str


# ---- WebSocket events (pushed on /events) -------------------------------------------------


class JobProgressEvent(Strict):
    type: Literal["job.progress"]
    job_id: str
    progress: JobProgress


class JobStatusEvent(Strict):
    type: Literal["job.status"]
    job: Job


class ModelDownloadEvent(Strict):
    type: Literal["model.download"]
    model_id: str
    received_bytes: int
    total_bytes: int
    done: bool
    error: str | None


class LogEvent(Strict):
    type: Literal["log"]
    level: Literal["info", "warning", "error"]
    message: str


EngineEvent = Annotated[
    JobProgressEvent | JobStatusEvent | ModelDownloadEvent | LogEvent,
    Field(discriminator="type"),
]
