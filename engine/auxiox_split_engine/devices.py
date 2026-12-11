"""Device discovery and selection.

`auto` resolves to CUDA when available, else MPS, else CPU (the spec's order). MLX is listed
for Apple Silicon but only offered when `mlx-audio-separator` is installed (M8, experimental).
"""

from __future__ import annotations

import functools
import importlib.util
import os
import platform
import subprocess
import sys
from dataclasses import dataclass

import psutil

from .schemas import Device


@dataclass(frozen=True)
class Probe:
    cuda: bool
    cuda_name: str | None
    cuda_memory: int | None
    mps: bool
    apple_silicon: bool
    mlx_installed: bool


def _cpu_brand() -> str:
    if sys.platform == "darwin":
        try:
            return subprocess.check_output(["sysctl", "-n", "machdep.cpu.brand_string"], text=True).strip()
        except (OSError, subprocess.CalledProcessError):
            pass
    if sys.platform.startswith("linux"):
        try:
            with open("/proc/cpuinfo", encoding="utf-8") as f:
                for line in f:
                    if line.startswith("model name"):
                        return line.split(":", 1)[1].strip()
        except OSError:
            pass
    return platform.processor() or platform.machine()


def os_label() -> str:
    if sys.platform == "darwin":
        return f"macOS {platform.mac_ver()[0]}"
    if sys.platform == "win32":
        return f"Windows {platform.release()}"
    try:
        info = platform.freedesktop_os_release()
        return info.get("PRETTY_NAME") or "Linux"
    except OSError:
        return "Linux"


def arch_label() -> str:
    m = platform.machine().lower()
    return {"x86_64": "x64", "amd64": "x64", "aarch64": "arm64"}.get(m, m)


@functools.cache
def probe() -> Probe:
    import torch

    apple_silicon = sys.platform == "darwin" and platform.machine() == "arm64"
    cuda = bool(torch.cuda.is_available())
    cuda_name = cuda_memory = None
    if cuda:
        cuda_name = torch.cuda.get_device_name(0)
        cuda_memory = int(torch.cuda.get_device_properties(0).total_memory)
    mps = bool(apple_silicon and hasattr(torch.backends, "mps") and torch.backends.mps.is_available())
    mlx_installed = apple_silicon and importlib.util.find_spec("mlx_audio_separator") is not None
    return Probe(cuda, cuda_name, cuda_memory, mps, apple_silicon, mlx_installed)


def ram_bytes() -> int:
    return int(psutil.virtual_memory().total)


def list_devices(p: Probe | None = None) -> list[Device]:
    p = p or probe()
    brand = _cpu_brand()
    cores = os.cpu_count() or 1
    ram = ram_bytes()
    devices: list[Device] = []
    if p.cuda:
        devices.append(
            Device(
                id="cuda:0",
                name=p.cuda_name or "NVIDIA GPU",
                memory_bytes=p.cuda_memory,
                available=True,
                reason=None,
            )
        )
    if p.apple_silicon:
        devices.append(
            Device(
                id="mps",
                name=f"{brand} GPU",
                memory_bytes=ram,
                available=p.mps,
                reason=None if p.mps else "Metal (MPS) isn't available in this PyTorch build",
            )
        )
        devices.append(
            Device(
                id="mlx",
                name=f"{brand} (MLX)",
                memory_bytes=ram,
                available=p.mlx_installed,
                reason=None
                if p.mlx_installed
                else "Needs mlx-audio-separator, which this build doesn't include",
            )
        )
    devices.append(
        Device(id="cpu", name=f"{brand}, {cores} cores", memory_bytes=ram, available=True, reason=None)
    )
    if not p.cuda:
        devices.append(
            Device(
                id="cuda:0",
                name="NVIDIA GPU",
                memory_bytes=None,
                available=False,
                reason="No NVIDIA GPU in this Mac" if sys.platform == "darwin" else "No NVIDIA GPU found",
            )
        )
    if not p.apple_silicon:
        devices.append(
            Device(
                id="mps",
                name="Apple GPU (MPS)",
                memory_bytes=None,
                available=False,
                reason="Apple Silicon only",
            )
        )
        devices.append(
            Device(id="mlx", name="MLX", memory_bytes=None, available=False, reason="Apple Silicon only")
        )
    return devices


def auto_device(p: Probe | None = None) -> str:
    p = p or probe()
    if p.cuda:
        return "cuda:0"
    if p.mps:
        return "mps"
    return "cpu"


class DeviceUnavailable(Exception):
    pass


def resolve(requested: str, p: Probe | None = None) -> str:
    """Map a requested device id to one that exists here, or raise DeviceUnavailable."""
    p = p or probe()
    if requested == "auto":
        return auto_device(p)
    if requested == "cpu":
        return "cpu"
    if requested.startswith("cuda"):
        if not p.cuda:
            raise DeviceUnavailable("No NVIDIA GPU is available on this machine.")
        return requested
    if requested == "mps":
        if not p.mps:
            raise DeviceUnavailable("Metal (MPS) isn't available on this machine.")
        return "mps"
    if requested == "mlx":
        if not p.mlx_installed:
            raise DeviceUnavailable("MLX needs mlx-audio-separator, which this build doesn't include.")
        return "mlx"
    raise DeviceUnavailable(f"Unknown device {requested}")
