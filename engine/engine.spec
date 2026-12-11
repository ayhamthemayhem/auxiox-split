# PyInstaller spec for the frozen engine (Apple Silicon macOS for now).
#   cd engine && uv run --frozen --group package pyinstaller engine.spec --noconfirm
# Produces dist/auxiox-split-engine/{auxiox-split-engine,_internal/}; the Tauri bundle ships that folder
# as Contents/Resources/auxiox-split-engine/ (see src-tauri/tauri.macos.conf.json).
# ruff: noqa
from pathlib import Path

from PyInstaller.utils.hooks import collect_data_files, collect_submodules, copy_metadata, get_package_paths

datas = [("presets.yaml", ".")]
# Model metadata JSON and UVR data files that audio-separator reads at runtime.
datas += collect_data_files("audio_separator", excludes=["remote/**", "**/README.md"])
# audio-separator reads its own version through importlib.metadata.
datas += copy_metadata("audio-separator")

# torchvision's ops library is now `_C_stable.so`; the contrib hook still looks for `_C`, so ship it
# (and the image library) ourselves. torchvision finds them next to its __init__ at import time.
_, torchvision_dir = get_package_paths("torchvision")
binaries = [(str(lib), "torchvision") for lib in Path(torchvision_dir).glob("*_stable.so")]

hiddenimports = (
    collect_submodules("auxiox_split_engine")
    # load_model() imports the architecture module by name.
    + collect_submodules("audio_separator.separator.architectures")
    # uvicorn picks its loop / protocol implementations by name at startup.
    + collect_submodules("uvicorn")
    # Demucs checkpoints unpickle classes (e.g. demucs.htdemucs.HTDemucs) nothing imports statically.
    + collect_submodules("audio_separator.separator.uvr_lib_v5.demucs", filter=lambda m: not m.endswith("__main__"))
)

excludes = [
    # Never used by the engine; keeps the bundle inside the size budget.
    "tkinter",
    "matplotlib",
    "IPython",
    "jupyter_client",
    "notebook",
    "pytest",
    "audio_separator.remote",
    "torch.utils.tensorboard",
    # librosa imports numba when it loads (Mel-Band RoFormer uses librosa.filters), so numba is the
    # stand-in from packaging/stubs, not excluded; the real compiler needs llvmlite, ~130 MB.
    # sklearn is referenced by librosa but never loaded on the separation path.
    "llvmlite",
    "sklearn",
    # Not torchvision: separate_numpy() imports the MDX architecture, which needs onnx2torch -> torchvision.
]

a = Analysis(
    ["packaging/entry.py"],
    # packaging/stubs first: its onnxruntime and numba stand-ins shadow the real ones (see their docstrings).
    pathex=["packaging/stubs", "."],
    hookspath=["packaging/hooks"],
    datas=datas,
    binaries=binaries,
    hiddenimports=hiddenimports,
    excludes=excludes,
    noarchive=False,
    # The Demucs architecture puts uvr_lib_v5/ on sys.path so pickled checkpoints can import a
    # top-level `demucs` package; that only works if the sources exist as files in the bundle.
    module_collection_mode={"audio_separator.separator.uvr_lib_v5.demucs": "pyz+py"},
)
pyz = PYZ(a.pure)
exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="auxiox-split-engine",
    console=True,  # the shell reads AUXIOX_SPLIT_READY from stdout
    strip=False,
    upx=False,
    target_arch="arm64",
    codesign_identity=None,  # scripts/build-macos.sh signs every Mach-O after the build
    entitlements_file=None,
)
coll = COLLECT(exe, a.binaries, a.datas, strip=False, upx=False, name="auxiox-split-engine")
