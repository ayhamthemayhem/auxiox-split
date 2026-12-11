# The frozen engine ships packaging/stubs/onnxruntime instead of the real runtime. This empty hook
# replaces the contrib one, which would otherwise copy the real libonnxruntime (~35 MB) in anyway.
