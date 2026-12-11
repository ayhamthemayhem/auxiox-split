"""Stand-in for numba inside the frozen engine only (engine.spec puts it ahead of the real one).

librosa imports numba when its modules load (filters, util, core.audio, ...) and decorates helpers
with it, but the separation path calls no compiled helper: Mel-Band RoFormer only needs
librosa.filters.mel, which is plain numpy. Real numba drags in llvmlite, ~130 MB of the 700 MB size
budget. Dev and the test suite use the real package.

What each decorator becomes here:
  jit / njit      the plain Python function; same results, slower. Only nopython code is ever
                  decorated, so Python runs it unchanged.
  vectorize       numpy.vectorize over the function; same elementwise results.
  stencil,        a function that raises when called, since running them as plain Python would
  guvectorize     silently compute something else (relative indexing, output arguments).
So a librosa feature that needs real numba fails loudly instead of returning wrong numbers. If a
preset ever needs one, remove the stub from engine.spec and accept the size.
"""

from __future__ import annotations

import functools
from collections.abc import Callable
from typing import Any

import numpy as np

__version__ = "0+auxioxsplit.stub"

# Type names some callers use as dtypes at run time (e.g. np.empty(n, dtype=numba.uint32)).
uint8, uint16, uint32, uint64 = np.uint8, np.uint16, np.uint32, np.uint64
int8, int16, int32, int64 = np.int8, np.int16, np.int32, np.int64
float32, float64 = np.float32, np.float64
complex64, complex128 = np.complex64, np.complex128
boolean = bool_ = np.bool_


def _decorator(wrap: Callable[[Callable[..., Any]], Callable[..., Any]]):
    """Support both @deco and @deco(signatures, ..., nopython=True, cache=True)."""

    def deco(*args: Any, **_kwargs: Any):
        if len(args) == 1 and callable(args[0]) and not _kwargs:
            return wrap(args[0])
        return wrap

    return deco


def _unavailable(fn: Callable[..., Any]) -> Callable[..., Any]:
    @functools.wraps(fn)
    def missing(*_args: Any, **_kwargs: Any) -> Any:
        raise RuntimeError(
            f"{fn.__module__}.{fn.__qualname__} needs numba, which this build of Auxiox Split leaves out."
        )

    return missing


jit = njit = generated_jit = _decorator(lambda fn: fn)
vectorize = _decorator(lambda fn: functools.wraps(fn)(np.vectorize(fn)))
stencil = guvectorize = _decorator(_unavailable)


def prange(*args: int) -> range:
    return range(*args)
