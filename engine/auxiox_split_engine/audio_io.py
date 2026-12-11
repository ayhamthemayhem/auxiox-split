"""Audio in and out.

Decoding goes through FFmpeg (MP3, M4A, FLAC, WAV, AIFF, OGG…) to float32 stereo at the
file's own sample rate. Models work at 44.1 kHz; stems are written back at the input rate.
WAV and FLAC are written with soundfile, MP3 320 through FFmpeg's LAME encoder.
"""

from __future__ import annotations

import logging
import os
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import soundfile as sf

log = logging.getLogger(__name__)

MODEL_RATE = 44100

EXTENSIONS = {"wav16": "wav", "wav24": "wav", "flac": "flac", "mp3_320": "mp3"}
SUBTYPES = {"wav16": "PCM_16", "wav24": "PCM_24", "flac": "PCM_24"}


class AudioError(Exception):
    pass


@dataclass
class Audio:
    samples: np.ndarray  # (frames, 2) float32
    rate: int

    @property
    def duration_s(self) -> float:
        return self.samples.shape[0] / self.rate


def _ffmpeg() -> str:
    return "ffmpeg"  # paths.expose_ffmpeg() puts the right binary first on PATH


def decode(path: Path, work_dir: Path) -> Audio:
    """Decode any FFmpeg-readable file to float32 stereo at its native sample rate."""
    if not path.is_file():
        raise AudioError(f"Can't find {path}")
    work_dir.mkdir(parents=True, exist_ok=True)
    out = work_dir / "input.wav"
    cmd = [
        _ffmpeg(),
        "-nostdin",
        "-v",
        "error",
        "-y",
        "-i",
        str(path),
        "-vn",
        "-map",
        "0:a:0",
        "-ac",
        "2",
        "-c:a",
        "pcm_f32le",
        str(out),
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True)
    except FileNotFoundError as e:
        raise AudioError("FFmpeg is missing, so audio can't be decoded. Reinstall Auxiox Split.") from e
    if proc.returncode != 0 or not out.is_file():
        reason = (proc.stderr or "").strip().splitlines()[-1:] or ["unknown error"]
        raise AudioError(f"Couldn't read {path.name}: {reason[0]}")
    data, rate = sf.read(out, dtype="float32", always_2d=True)
    if data.shape[0] == 0:
        raise AudioError(f"{path.name} has no audio")
    if data.shape[1] == 1:
        data = np.repeat(data, 2, axis=1)
    return Audio(np.ascontiguousarray(data[:, :2]), int(rate))


def resample(x: np.ndarray, src: int, dst: int) -> np.ndarray:
    if src == dst:
        return x
    import soxr

    return soxr.resample(x, src, dst, quality="HQ").astype(np.float32, copy=False)


def align(arrays: list[np.ndarray]) -> list[np.ndarray]:
    """Trim or zero-pad every array to the first one's length (frames, channels)."""
    n = arrays[0].shape[0]
    out = []
    for a in arrays:
        if a.shape[0] > n:
            a = a[:n]
        elif a.shape[0] < n:
            a = np.pad(a, ((0, n - a.shape[0]), (0, 0)))
        out.append(a)
    return out


def _umask() -> int:
    mask = os.umask(0)
    os.umask(mask)
    return mask


# mkstemp creates 0600; stems are ordinary user files, so they get the umask like any other app's.
# Read once at import: os.umask is process-wide, so probing it later would race other threads.
FILE_MODE = 0o666 & ~_umask()


def write(path: Path, samples: np.ndarray, rate: int, fmt: str) -> int:
    """Write one stem atomically; returns its size in bytes."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=".auxiox-split-", suffix="." + EXTENSIONS[fmt], dir=path.parent)
    os.close(fd)
    tmp = Path(tmp_name)
    tmp.chmod(FILE_MODE)
    if not np.isfinite(samples).all():
        # A model glitch must not turn into a corrupt file (or an encoder abort): silence it, say so.
        log.warning(
            "%s: %d non-finite samples written as silence", path.name, int((~np.isfinite(samples)).sum())
        )
        samples = np.nan_to_num(samples, nan=0.0, posinf=0.0, neginf=0.0)
    try:
        if fmt == "mp3_320":
            _encode_mp3(tmp, samples, rate)
        else:
            sf.write(
                tmp, np.clip(samples, -1.0, 1.0), rate, subtype=SUBTYPES[fmt], format=EXTENSIONS[fmt].upper()
            )
        tmp.replace(path)
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise
    return path.stat().st_size


def _encode_mp3(path: Path, samples: np.ndarray, rate: int) -> None:
    # LAME supports up to 48 kHz; higher input rates are resampled by FFmpeg.
    cmd = [
        _ffmpeg(),
        "-nostdin",
        "-v",
        "error",
        "-y",
        "-f",
        "f32le",
        "-ar",
        str(rate),
        "-ac",
        "2",
        "-i",
        "pipe:0",
        "-c:a",
        "libmp3lame",
        "-b:a",
        "320k",
    ]
    if rate > 48000:
        cmd += ["-ar", "48000"]
    cmd += ["-f", "mp3", str(path)]
    data = np.ascontiguousarray(np.clip(samples, -1.0, 1.0), dtype="<f4").tobytes()
    try:
        proc = subprocess.run(cmd, input=data, capture_output=True)
    except FileNotFoundError as e:
        raise AudioError("FFmpeg is missing, so MP3 can't be encoded.") from e
    if proc.returncode != 0:
        raise AudioError(f"MP3 encoding failed: {proc.stderr.decode(errors='replace').strip()[-200:]}")


def read(path: Path) -> Audio:
    """Read a stem we wrote (WAV/FLAC via soundfile, anything else via FFmpeg)."""
    if path.suffix.lower() in (".wav", ".flac"):
        data, rate = sf.read(path, dtype="float32", always_2d=True)
        if data.shape[1] == 1:
            data = np.repeat(data, 2, axis=1)
        return Audio(np.ascontiguousarray(data[:, :2]), int(rate))
    with tempfile.TemporaryDirectory(prefix="auxiox-split-read-") as d:
        return decode(path, Path(d))
