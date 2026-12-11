import pytest

from auxiox_split_engine.devices import DeviceUnavailable, Probe, auto_device, list_devices, resolve

MAC = Probe(cuda=False, cuda_name=None, cuda_memory=None, mps=True, apple_silicon=True, mlx_installed=False)
NVIDIA = Probe(
    cuda=True, cuda_name="RTX 4070", cuda_memory=12 << 30, mps=False, apple_silicon=False, mlx_installed=False
)
CPU_ONLY = Probe(
    cuda=False, cuda_name=None, cuda_memory=None, mps=False, apple_silicon=False, mlx_installed=False
)


def test_auto_prefers_cuda_then_mps_then_cpu():
    assert auto_device(NVIDIA) == "cuda:0"
    assert auto_device(MAC) == "mps"
    assert auto_device(CPU_ONLY) == "cpu"


def test_resolve_rejects_devices_that_are_not_here():
    assert resolve("auto", MAC) == "mps"
    assert resolve("cpu", NVIDIA) == "cpu"
    with pytest.raises(DeviceUnavailable):
        resolve("cuda:0", MAC)
    with pytest.raises(DeviceUnavailable):
        resolve("mps", NVIDIA)
    with pytest.raises(DeviceUnavailable):
        resolve("mlx", MAC)  # mlx-audio-separator not installed


def test_device_list_marks_unavailable_with_reasons():
    devices = {d.id: d for d in list_devices(MAC)}
    assert devices["mps"].available and devices["cpu"].available
    assert not devices["cuda:0"].available and devices["cuda:0"].reason
    assert not devices["mlx"].available and "mlx-audio-separator" in (devices["mlx"].reason or "")
    nvidia = {d.id: d for d in list_devices(NVIDIA)}
    assert nvidia["cuda:0"].available and nvidia["cuda:0"].memory_bytes == 12 << 30
    assert nvidia["mps"].reason == "Apple Silicon only"
