"""Where the engine keeps things, and how it finds FFmpeg."""

from __future__ import annotations

import os
import platform
import shutil
import sys
from pathlib import Path

ENGINE_ROOT = Path(__file__).resolve().parent.parent


def default_data_dir() -> Path:
    """Per-user data folder. Models live in `<data dir>/models`, as the spec lays out."""
    home = Path.home()
    if sys.platform == "darwin":
        return home / "Library" / "Application Support" / "Auxiox Split"
    if sys.platform == "win32":
        base = os.environ.get("LOCALAPPDATA") or str(home / "AppData" / "Local")
        return Path(base) / "Auxiox Split"
    base = os.environ.get("XDG_DATA_HOME") or str(home / ".local" / "share")
    return Path(base) / "Auxiox Split"


def default_output_dir() -> Path:
    return Path.home() / "Music" / "Auxiox Split"


def presets_file() -> Path:
    """presets.yaml ships beside the package (and inside the PyInstaller bundle)."""
    frozen = getattr(sys, "_MEIPASS", None)
    if frozen:
        return Path(frozen) / "presets.yaml"
    return ENGINE_ROOT / "presets.yaml"


def _target_triple() -> str:
    machine = platform.machine().lower()
    arch = {"arm64": "aarch64", "aarch64": "aarch64", "x86_64": "x86_64", "amd64": "x86_64"}.get(
        machine, machine
    )
    if sys.platform == "darwin":
        return f"{arch}-apple-darwin"
    if sys.platform == "win32":
        return f"{arch}-pc-windows-msvc"
    return f"{arch}-unknown-linux-gnu"


def find_ffmpeg(explicit: str | None = None) -> Path | None:
    """FFmpeg, in order: --ffmpeg, $AUXIOX_SPLIT_FFMPEG, PATH, then the dev copy in src-tauri/binaries."""
    exe = ".exe" if sys.platform == "win32" else ""
    candidates: list[str | None] = [explicit, os.environ.get("AUXIOX_SPLIT_FFMPEG"), shutil.which("ffmpeg")]
    dev = ENGINE_ROOT.parent / "src-tauri" / "binaries" / f"ffmpeg-{_target_triple()}{exe}"
    candidates.append(str(dev))
    for c in candidates:
        if c and Path(c).is_file():
            return Path(c)
    return None


def expose_ffmpeg(ffmpeg: Path, bin_dir: Path) -> None:
    """audio-separator runs `ffmpeg` by name, so make the one we found reachable on PATH."""
    exe = ".exe" if sys.platform == "win32" else ""
    if ffmpeg.name == f"ffmpeg{exe}":
        target_dir = ffmpeg.parent
    else:
        bin_dir.mkdir(parents=True, exist_ok=True)
        link = bin_dir / f"ffmpeg{exe}"
        if link.is_symlink() or link.exists():
            if link.resolve() != ffmpeg.resolve():
                link.unlink()
        if not link.exists():
            try:
                link.symlink_to(ffmpeg)
            except OSError:
                shutil.copy2(ffmpeg, link)
        target_dir = bin_dir
    os.environ["PATH"] = f"{target_dir}{os.pathsep}{os.environ.get('PATH', '')}"
