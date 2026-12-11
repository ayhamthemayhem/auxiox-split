# The frozen engine ships packaging/stubs/numba instead of the real compiler. This empty hook
# replaces the contrib one, which would pull in llvmlite (~130 MB) and numba's own submodules.
