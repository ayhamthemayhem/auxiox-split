"""Model cache: install state, resumable SHA-256-checked downloads, and deletion.

Downloads are the engine's only network traffic. Files land in `<models dir>` under the
names audio-separator expects, so its loader finds them and never fetches anything itself.
"""

from __future__ import annotations

import hashlib
import logging
import threading
import time
from collections.abc import Callable
from pathlib import Path

import httpx

from .presets import Catalog, ModelFile, ModelSpec
from .schemas import ModelInfo

log = logging.getLogger(__name__)

CHUNK = 1 << 20
PROGRESS_INTERVAL_S = 0.25


class Cancelled(Exception):
    """Raised inside long work when the job or download was cancelled."""


class DownloadError(Exception):
    pass


ProgressFn = Callable[[int, int], None]


class ModelStore:
    def __init__(
        self,
        catalog: Catalog,
        models_dir: Path,
        publish: Callable[[dict], None] | None = None,
        transport: httpx.BaseTransport | None = None,
    ):
        self.catalog = catalog
        self._transport = transport
        self.dir = models_dir
        self.dir.mkdir(parents=True, exist_ok=True)
        self._publish = publish or (lambda _e: None)
        self._locks: dict[str, threading.Lock] = {m: threading.Lock() for m in catalog.models}
        self._catalog_lock = threading.Lock()
        self._active: dict[str, threading.Thread] = {}
        self._active_lock = threading.Lock()

    # ---- state --------------------------------------------------------------------------

    def spec(self, model_id: str) -> ModelSpec:
        try:
            return self.catalog.models[model_id]
        except KeyError:
            raise KeyError(f"Unknown model {model_id}") from None

    def _file_ok(self, f: ModelFile) -> bool:
        p = self.dir / f.name
        return p.is_file() and p.stat().st_size == f.size

    def is_installed(self, model_id: str) -> bool:
        return all(self._file_ok(f) for f in self.spec(model_id).files)

    def catalog_ready(self) -> bool:
        return all((self.dir / c.name).is_file() for c in self.catalog.catalog_files)

    def missing_bytes(self, model_id: str) -> int:
        return sum(f.size for f in self.spec(model_id).files if not self._file_ok(f))

    def info(self, model_id: str) -> ModelInfo:
        m = self.spec(model_id)
        return ModelInfo(
            id=m.id,
            name=m.name,
            filename=m.load,
            architecture=m.architecture,
            role=m.role,
            size_bytes=m.size_bytes,
            installed=self.is_installed(model_id),
            license=m.license,
            source=m.source,
            source_url=m.source_url,
            notes=m.notes,
            used_by=self.catalog.used_by(model_id),
        )

    def all_info(self) -> list[ModelInfo]:
        return [self.info(m) for m in self.catalog.models]

    def is_downloading(self, model_id: str) -> bool:
        with self._active_lock:
            t = self._active.get(model_id)
            return bool(t and t.is_alive())

    # ---- download -----------------------------------------------------------------------

    def ensure(
        self, model_id: str, cancel: threading.Event | None = None, progress: ProgressFn | None = None
    ) -> None:
        """Download whatever this model is missing. Blocks; raises Cancelled or DownloadError."""
        spec = self.spec(model_id)
        self._ensure_catalog_files(cancel)
        lock = self._locks[model_id]
        while not lock.acquire(timeout=0.1):
            if cancel is not None and cancel.is_set():
                raise Cancelled()
        try:
            total = spec.size_bytes
            done_before = sum(f.size for f in spec.files if self._file_ok(f))
            received = done_before
            last = 0.0

            def tick(n: int) -> None:
                nonlocal received, last
                received += n
                now = time.monotonic()
                if progress and now - last >= PROGRESS_INTERVAL_S:
                    last = now
                    progress(received, total)

            for f in spec.files:
                if self._file_ok(f):
                    continue
                self._download_file(f, cancel, tick)
            if progress:
                progress(total, total)
        finally:
            lock.release()

    def _ensure_catalog_files(self, cancel: threading.Event | None) -> None:
        with self._catalog_lock:
            for c in self.catalog.catalog_files:
                target = self.dir / c.name
                if target.is_file():
                    continue
                self._fetch(
                    c.urls, target, expected_size=None, sha256=None, cancel=cancel, tick=lambda _n: None
                )

    def _download_file(
        self, f: ModelFile, cancel: threading.Event | None, tick: Callable[[int], None]
    ) -> None:
        self._fetch(
            f.urls, self.dir / f.name, expected_size=f.size, sha256=f.sha256, cancel=cancel, tick=tick
        )

    def _fetch(
        self,
        urls: list[str],
        target: Path,
        *,
        expected_size: int | None,
        sha256: str | None,
        cancel: threading.Event | None,
        tick: Callable[[int], None],
    ) -> None:
        partial = target.with_name(target.name + ".partial")
        errors: list[str] = []
        for url in urls:
            try:
                self._fetch_one(url, partial, expected_size, cancel, tick)
            except Cancelled:
                raise
            except (httpx.HTTPError, DownloadError, OSError) as e:
                errors.append(f"{url}: {e}")
                log.warning("download failed from %s: %s", url, e)
                continue
            if sha256 is not None:
                digest = _sha256(partial)
                if digest != sha256:
                    partial.unlink(missing_ok=True)
                    errors.append(f"{url}: SHA-256 mismatch")
                    continue
            partial.replace(target)
            return
        raise DownloadError(f"Could not download {target.name}. " + "; ".join(errors))

    def _fetch_one(
        self,
        url: str,
        partial: Path,
        expected_size: int | None,
        cancel: threading.Event | None,
        tick: Callable[[int], None],
    ) -> None:
        have = partial.stat().st_size if partial.exists() else 0
        if expected_size is not None and have > expected_size:
            partial.unlink()
            have = 0
        if have:
            tick(have)  # already on disk from an interrupted download
        if expected_size is not None and have == expected_size:
            return
        headers = {"Range": f"bytes={have}-"} if have else {}
        timeout = httpx.Timeout(30.0, read=60.0)
        with httpx.Client(follow_redirects=True, timeout=timeout, transport=self._transport) as client:
            with client.stream("GET", url, headers=headers) as r:
                if r.status_code == 416 and have:
                    return
                if r.status_code not in (200, 206):
                    raise DownloadError(f"HTTP {r.status_code}")
                mode = "ab"
                if have and r.status_code == 200:
                    # The server ignored the range: start over.
                    tick(-have)
                    have = 0
                    mode = "wb"
                with open(partial, mode) as out:
                    for chunk in r.iter_bytes(CHUNK):
                        if cancel is not None and cancel.is_set():
                            raise Cancelled()
                        out.write(chunk)
                        tick(len(chunk))
        if expected_size is not None and partial.stat().st_size != expected_size:
            raise DownloadError(f"expected {expected_size} bytes, got {partial.stat().st_size}")

    def start_download(self, model_id: str) -> None:
        """Download in the background, reporting `model.download` events."""
        self.spec(model_id)
        with self._active_lock:
            t = self._active.get(model_id)
            if t and t.is_alive():
                return

            def run() -> None:
                total = self.spec(model_id).size_bytes

                def report(received: int, tot: int) -> None:
                    self._event(model_id, received, tot, done=False)

                try:
                    self.ensure(model_id, progress=report)
                    self._event(model_id, total, total, done=True)
                except Exception as e:  # noqa: BLE001 - reported to the UI, never raised
                    log.exception("model download failed: %s", model_id)
                    self._event(model_id, 0, total, done=True, error=str(e))

            t = threading.Thread(target=run, name=f"download-{model_id}", daemon=True)
            self._active[model_id] = t
            t.start()

    def _event(
        self, model_id: str, received: int, total: int, *, done: bool, error: str | None = None
    ) -> None:
        self._publish(
            {
                "type": "model.download",
                "model_id": model_id,
                "received_bytes": received,
                "total_bytes": total,
                "done": done,
                "error": error,
            }
        )

    def delete(self, model_id: str) -> None:
        spec = self.spec(model_id)
        lock = self._locks[model_id]
        if not lock.acquire(timeout=2):
            raise RuntimeError("This model is downloading or in use.")
        try:
            for f in spec.files:
                for p in (self.dir / f.name, self.dir / (f.name + ".partial")):
                    p.unlink(missing_ok=True)
        finally:
            lock.release()

    def hold(self, model_id: str) -> threading.Lock:
        """The per-model lock; held while a job reads the files so they can't be deleted."""
        return self._locks[model_id]


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(CHUNK * 4), b""):
            h.update(block)
    return h.hexdigest()
