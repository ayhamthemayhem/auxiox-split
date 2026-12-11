"""Wires the engine together: catalog, model store, backend, pipeline, jobs, settings, events."""

from __future__ import annotations

import logging
import sys
import threading
import time
import uuid
from collections.abc import Callable
from pathlib import Path

from . import __version__
from .devices import arch_label, auto_device, list_devices, os_label, probe, ram_bytes, resolve
from .events import EventHub
from .jobs import JobManager, track_name_from
from .models import Cancelled, ModelStore
from .paths import expose_ffmpeg, find_ffmpeg, presets_file
from .pipeline import Backend, Pipeline, PipelineError, Runner, RunOptions, Tracker, stages_for
from .presets import load_catalog
from .schemas import Preset, SystemInfo
from .settings import SettingsStore
from .worker import ProcessRunner, quiet_known_noise

log = logging.getLogger("auxiox_split_engine")


def configure_logging() -> None:
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s", stream=sys.stderr
    )
    for noisy in ("audio_separator", "httpx", "httpcore", "uvicorn.access"):
        logging.getLogger(noisy).setLevel(logging.WARNING)
    quiet_known_noise()


class Runtime:
    def __init__(
        self,
        data_dir: Path,
        ffmpeg: str | None = None,
        backend: Backend | None = None,
        resolve_device: Callable[[str], str] | None = None,
        presets_path: Path | None = None,
    ):
        configure_logging()
        self.data_dir = data_dir
        data_dir.mkdir(parents=True, exist_ok=True)
        found = find_ffmpeg(ffmpeg)
        self.ffmpeg = found
        if found:
            expose_ffmpeg(found, data_dir / "bin")
        else:
            log.error(
                "FFmpeg not found: jobs will fail to read audio. Pass --ffmpeg or set AUXIOX_SPLIT_FFMPEG."
            )

        self.presets_path = presets_path or presets_file()
        self.catalog = load_catalog(self.presets_path)
        self.events = EventHub()
        self.store = ModelStore(self.catalog, data_dir / "models", publish=self.events.publish)
        self.work_root = data_dir / "work"
        # With an injected backend (tests) jobs run in-process; otherwise each job gets a child
        # process (see worker.py) so cancel is prompt and a GPU crash can't take the API down.
        self._inproc: Pipeline | None = Pipeline(backend, self.store, self.work_root) if backend else None
        self.runner: Runner = self._inproc or ProcessRunner(self.store, self.work_root, self.presets_path)
        self.settings = SettingsStore(data_dir, self.catalog)
        self.jobs = JobManager(
            data_dir, self.catalog, self.store, self.runner, self.events.publish, resolve_device or resolve
        )
        self._system: SystemInfo | None = None
        self._system_lock = threading.Lock()

    @property
    def pipeline(self) -> Pipeline:
        """An in-process pipeline (CLI, eval). Built on first use; jobs don't need it."""
        if self._inproc is None:
            from .backends.torch_backend import TorchBackend

            self._inproc = Pipeline(
                TorchBackend(self.store.dir, self.work_root / "_scratch"), self.store, self.work_root
            )
        return self._inproc

    def start(self) -> None:
        self.jobs.start()
        # Warm the device probe (imports torch) off the request path.
        threading.Thread(target=self.system_info, name="probe", daemon=True).start()

    def stop(self) -> None:
        self.jobs.stop()

    # ---- read models --------------------------------------------------------------------

    def system_info(self) -> SystemInfo:
        with self._system_lock:
            if self._system is None:
                p = probe()
                self._system = SystemInfo(
                    os=os_label(),
                    arch=arch_label(),
                    engine_version=__version__,
                    devices=list_devices(p),
                    chosen_device=auto_device(p),  # type: ignore[arg-type]
                    ram_bytes=ram_bytes(),
                    mlx_available=p.mlx_installed,
                )
            return self._system

    def presets(self) -> list[Preset]:
        return [
            Preset(
                id=p.id,
                name=p.name,
                description=p.description,
                stems=list(p.outputs),
                speed=p.speed,
                pipeline=list(p.pipeline),
                model_ids=p.model_ids,
                is_default=p.default,
            )
            for p in self.catalog.presets.values()
        ]

    # ---- CLI ----------------------------------------------------------------------------

    def separate_cli(
        self,
        *,
        input_path: Path,
        preset_id: str | None,
        output_dir: Path | None,
        fmt: str,
        overlap: int,
        device: str,
        tta: bool,
    ) -> int:
        preset = self.catalog.presets[preset_id] if preset_id else self.catalog.default_preset
        input_path = input_path.expanduser().resolve()
        out_root = (output_dir or Path(self.settings.get().output_dir)).expanduser().resolve()
        track = track_name_from(str(input_path))
        for mid in preset.model_ids:
            if not self.store.is_installed(mid):
                print(f"Downloading {self.store.spec(mid).name}…", file=sys.stderr)
                self.store.ensure(mid)
        resolved = resolve(device)
        print(f"{preset.name} on {resolved}: {input_path.name}", file=sys.stderr)

        last = [""]

        def show(p) -> None:  # noqa: ANN001
            line = f"[{p.stage_index + 1}/{p.stage_count}] {p.stage} {p.percent:5.1f}%"
            if p.eta_s is not None:
                line += f"  ETA {p.eta_s:5.0f}s"
            if line != last[0]:
                print("\r" + line.ljust(78), end="", file=sys.stderr, flush=True)
                last[0] = line

        cancel = threading.Event()
        started = time.monotonic()
        try:
            result = self.pipeline.run(
                job_id=f"cli-{uuid.uuid4().hex[:8]}",
                input_path=input_path,
                preset=preset,
                opts=RunOptions(device=resolved, overlap=overlap, tta=tta, fmt=fmt),
                output_folder=out_root / track,
                track_name=track,
                cancel=cancel,
                tracker=Tracker(stages_for(preset, self.catalog.models, tta), show),
            )
        except PipelineError as e:
            print(f"\n{e.code}: {e.message}\n{e.hint}", file=sys.stderr)
            return 1
        except (KeyboardInterrupt, Cancelled):
            print("\nCancelled.", file=sys.stderr)
            return 130
        elapsed = time.monotonic() - started
        print(
            f"\nDone in {elapsed:.1f}s ({result.duration_s:.1f}s of audio, {result.sample_rate} Hz)",
            file=sys.stderr,
        )
        for stem, path, size in result.outputs:
            print(f"{stem:13} {size / 1e6:7.1f} MB  {path}")
        return 0
