import hashlib
import threading
from pathlib import Path

import httpx
import pytest

from auxiox_split_engine.models import Cancelled, DownloadError, ModelStore
from auxiox_split_engine.presets import Catalog

PAYLOAD = bytes(range(256)) * 4096  # 1 MiB
SHA = hashlib.sha256(PAYLOAD).hexdigest()


def catalog(sha: str = SHA) -> Catalog:
    return Catalog.model_validate(
        {
            "catalog_files": [{"name": "download_checks.json", "urls": ["https://example.test/checks.json"]}],
            "models": {
                "tiny": {
                    "id": "tiny",
                    "name": "Tiny",
                    "architecture": "Test",
                    "arch": "mdxc",
                    "role": "Vocals",
                    "load": "tiny.ckpt",
                    "license": "MIT",
                    "source": "test",
                    "source_url": "https://example.test",
                    "notes": "",
                    "files": [
                        {
                            "name": "tiny.ckpt",
                            "size": len(PAYLOAD),
                            "sha256": sha,
                            "urls": ["https://mirror.test/tiny.ckpt", "https://origin.test/tiny.ckpt"],
                        }
                    ],
                }
            },
            "presets": {
                "p": {
                    "id": "p",
                    "name": "P",
                    "default": True,
                    "speed": "fast",
                    "description": "",
                    "pipeline": [],
                    "steps": [
                        {"op": "separate", "model": "tiny", "input": "mix", "map": {"vocals": "vocals"}}
                    ],
                    "outputs": ["vocals"],
                }
            },
        }
    )


class Server:
    """Serves PAYLOAD with Range support; the mirror can be told to fail."""

    def __init__(self, mirror_fails: bool = False):
        self.mirror_fails = mirror_fails
        self.ranges: list[str | None] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("checks.json"):
            return httpx.Response(200, content=b"{}")
        if self.mirror_fails and request.url.host == "mirror.test":
            return httpx.Response(503)
        rng = request.headers.get("range")
        self.ranges.append(rng)
        if rng:
            start = int(rng.split("=")[1].rstrip("-"))
            return httpx.Response(206, content=PAYLOAD[start:])
        return httpx.Response(200, content=PAYLOAD)


def store(tmp_path: Path, server: Server, sha: str = SHA) -> ModelStore:
    return ModelStore(catalog(sha), tmp_path, transport=httpx.MockTransport(server))


def test_download_verifies_and_installs(tmp_path):
    s = store(tmp_path, Server())
    seen = []
    s.ensure("tiny", progress=lambda r, t: seen.append((r, t)))
    assert s.is_installed("tiny") and (tmp_path / "download_checks.json").is_file()
    assert seen[-1] == (len(PAYLOAD), len(PAYLOAD))
    assert s.info("tiny").installed and s.info("tiny").used_by == ["p"]


def test_download_resumes_from_a_partial_file(tmp_path):
    (tmp_path / "tiny.ckpt.partial").write_bytes(PAYLOAD[:300_000])
    server = Server()
    s = store(tmp_path, server)
    s.ensure("tiny")
    assert server.ranges == ["bytes=300000-"]
    assert (tmp_path / "tiny.ckpt").read_bytes() == PAYLOAD


def test_falls_back_to_the_next_url(tmp_path):
    s = store(tmp_path, Server(mirror_fails=True))
    s.ensure("tiny")
    assert s.is_installed("tiny")


def test_checksum_mismatch_is_rejected(tmp_path):
    s = store(tmp_path, Server(), sha="0" * 64)
    with pytest.raises(DownloadError, match="SHA-256"):
        s.ensure("tiny")
    assert not (tmp_path / "tiny.ckpt").exists()


def test_cancel_keeps_the_partial_for_later(tmp_path):
    cancel = threading.Event()
    cancel.set()
    s = store(tmp_path, Server())
    with pytest.raises(Cancelled):
        s.ensure("tiny", cancel=cancel)
    assert not s.is_installed("tiny")


def test_delete_removes_files(tmp_path):
    s = store(tmp_path, Server())
    s.ensure("tiny")
    s.delete("tiny")
    assert not s.is_installed("tiny") and not (tmp_path / "tiny.ckpt").exists()
