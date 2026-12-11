"""The frozen engine's numba stand-in (packaging/stubs/numba): librosa must import and compute the
same results through it, and anything that truly needs numba must fail loudly, never quietly."""

from __future__ import annotations

import importlib.util
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest

STUBS = Path(__file__).resolve().parent.parent / "packaging" / "stubs"


def load_stub():
    spec = importlib.util.spec_from_file_location("numba_stub", STUBS / "numba" / "__init__.py")
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_decorators_match_numba_semantics_or_refuse():
    nb = load_stub()

    @nb.jit(nopython=True, cache=True)
    def add(a, b):
        return a + b

    @nb.jit
    def neg(a):
        return -a

    @nb.vectorize(["float32(complex64)"], nopython=True, cache=True, identity=0)
    def abs2(x):
        return x.real**2 + x.imag**2

    @nb.stencil
    def diff(a):
        return a[1] - a[-1]

    @nb.guvectorize(["void(float64[:], float64[:])"], "(n)->(n)")
    def copy(x, out):
        out[:] = x

    assert add(2, 3) == 5 and neg(4) == -4
    assert np.allclose(abs2(np.array([3 + 4j, 1j], dtype=np.complex64)), [25, 1])
    with pytest.raises(RuntimeError, match="needs numba"):
        diff(np.arange(3.0))
    with pytest.raises(RuntimeError, match="needs numba"):
        copy(np.arange(3.0), np.empty(3))
    assert np.empty(2, dtype=nb.uint32).dtype == np.uint32


def test_librosa_mel_filterbank_is_identical_through_the_stub():
    """What Mel-Band RoFormer needs from librosa, computed with real numba and with the stand-in."""
    code = (
        "import numpy as np, numba, librosa.filters as f, sys;"
        "m = f.mel(sr=44100, n_fft=2048, n_mels=60, fmin=0, fmax=None);"
        "sys.stdout.write(numba.__version__ + ' ' + repr(float(m.sum())) + ' ' + repr(m.shape))"
    )
    real = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True).stdout
    stub = subprocess.run(
        [sys.executable, "-c", code],
        capture_output=True,
        text=True,
        check=True,
        env={"PYTHONPATH": str(STUBS), "PATH": "/usr/bin:/bin"},
    ).stdout
    assert stub.startswith("0+auxioxsplit.stub") and not real.startswith("0+auxioxsplit.stub")
    assert real.split(" ", 1)[1] == stub.split(" ", 1)[1]
