"""Stand-in for onnxruntime inside the frozen engine only (engine.spec puts it ahead of the real one).

audio-separator imports onnxruntime when it loads and asks it for execution providers, but only ONNX
("MDX") models run on it, and no Auxiox Split preset uses one. The real runtime is ~80 MB of the 700 MB
size budget. Dev and the test suite use the real package. If a preset ever needs an ONNX model,
remove the stub from engine.spec and accept the size.
"""

__version__ = "0+auxioxsplit.stub"


def get_available_providers() -> list[str]:
    return ["CPUExecutionProvider"]


class SessionOptions:
    pass


class InferenceSession:
    def __init__(self, *_args: object, **_kwargs: object) -> None:
        raise RuntimeError("ONNX models aren't supported in this build of Auxiox Split.")
