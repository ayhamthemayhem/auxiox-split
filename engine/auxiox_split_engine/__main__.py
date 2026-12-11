"""Auxiox Split engine CLI.

python -m auxiox_split_engine --port 8765 --token dev [--data-dir D]      serve the local API
    (or set AUXIOX_SPLIT_ENGINE_TOKEN instead of --token: the shell does, so the token stays out of `ps`)
python -m auxiox_split_engine separate in.wav --preset vocals [--out D]   one-off separation
python -m auxiox_split_engine download htdemucs-ft | --preset ultimate | --all
python -m auxiox_split_engine models                                       list the catalog
python -m auxiox_split_engine openapi                                      print the API schema
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

# Must be set before torch is imported anywhere: unsupported MPS ops fall back to CPU.
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

from . import __version__  # noqa: E402
from .paths import default_data_dir, presets_file  # noqa: E402


def _common(p: argparse.ArgumentParser) -> None:
    p.add_argument("--data-dir", type=Path, default=None, help="Engine data folder (models, jobs, settings)")
    p.add_argument("--ffmpeg", default=None, help="Path to the ffmpeg binary")


def main(argv: list[str] | None = None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    commands = {"separate", "download", "models", "openapi", "serve"}
    if not argv or argv[0] not in commands | {"-h", "--help", "--version"}:
        argv.insert(0, "serve")

    parser = argparse.ArgumentParser(prog="auxiox_split_engine")
    parser.add_argument("--version", action="version", version=__version__)
    sub = parser.add_subparsers(dest="command", required=True)

    serve = sub.add_parser("serve", help="Run the local HTTP + WebSocket API")
    serve.add_argument("--port", type=int, required=True)
    serve.add_argument(
        "--token",
        default=None,
        help="Bearer token clients must send (default: $AUXIOX_SPLIT_ENGINE_TOKEN, kept out of the process list)",
    )
    serve.add_argument("--host", default="127.0.0.1")
    serve.add_argument(
        "--exit-with-parent",
        action="store_true",
        help="Exit when stdin closes (the shell keeps it open for the engine's lifetime)",
    )
    _common(serve)

    sep = sub.add_parser("separate", help="Separate one file from the command line")
    sep.add_argument("input", type=Path)
    sep.add_argument("--preset", default=None)
    sep.add_argument("--out", type=Path, default=None, help="Output folder (default: settings output_dir)")
    sep.add_argument("--format", default="wav24", choices=["wav16", "wav24", "flac", "mp3_320"])
    sep.add_argument("--overlap", type=int, default=4, choices=[2, 4, 8])
    sep.add_argument("--device", default="auto", choices=["auto", "cpu", "cuda:0", "mps", "mlx"])
    sep.add_argument("--tta", action="store_true")
    _common(sep)

    dl = sub.add_parser("download", help="Download models into the cache")
    dl.add_argument("models", nargs="*")
    dl.add_argument("--preset", action="append", default=[])
    dl.add_argument("--all", action="store_true", help="Every model a preset uses")
    _common(dl)

    lst = sub.add_parser("models", help="List the model catalog and install state")
    _common(lst)

    sub.add_parser("openapi", help="Print the OpenAPI document")

    args = parser.parse_args(argv)
    data_dir: Path = (getattr(args, "data_dir", None) or default_data_dir()).expanduser().resolve()

    if args.command == "openapi":
        from .api import openapi_document

        print(json.dumps(openapi_document(), indent=2))
        return 0

    if args.command in ("download", "models"):
        from .models import ModelStore
        from .presets import load_catalog

        catalog = load_catalog(presets_file())
        store = ModelStore(catalog, data_dir / "models")
        if args.command == "models":
            for m in store.all_info():
                state = "installed" if m.installed else "missing"
                print(
                    f"{m.id:32} {m.size_bytes / 1e6:8.0f} MB  {state:9}  used by {', '.join(m.used_by) or '-'}"
                )
            return 0
        ids: list[str] = list(args.models)
        for pid in args.preset:
            ids += catalog.presets[pid].model_ids
        if args.all:
            for p in catalog.presets.values():
                ids += p.model_ids
        ids = list(dict.fromkeys(ids))
        if not ids:
            parser.error("name models, --preset or --all")
        for mid in ids:

            def show(received: int, total: int, mid: str = mid) -> None:
                print(f"\r{mid}: {received / 1e6:8.1f} / {total / 1e6:.1f} MB", end="", flush=True)

            store.ensure(mid, progress=show)
            print(f"\r{mid}: installed ({store.spec(mid).size_bytes / 1e6:.0f} MB)          ")
        return 0

    token = ""
    if args.command == "serve":
        # Popped so separation workers don't inherit it.
        token = args.token or os.environ.pop("AUXIOX_SPLIT_ENGINE_TOKEN", "")
        if not token:
            parser.error("serve needs --token or AUXIOX_SPLIT_ENGINE_TOKEN")

    from .runtime import Runtime

    runtime = Runtime(data_dir=data_dir, ffmpeg=args.ffmpeg)

    if args.command == "separate":
        return runtime.separate_cli(
            input_path=args.input,
            preset_id=args.preset,
            output_dir=args.out,
            fmt=args.format,
            overlap=args.overlap,
            device=args.device,
            tta=args.tta,
        )

    from .server import serve as serve_api

    return serve_api(
        runtime, host=args.host, port=args.port, token=token, exit_with_parent=args.exit_with_parent
    )


if __name__ == "__main__":
    import multiprocessing

    multiprocessing.freeze_support()  # the frozen (PyInstaller) engine spawns job processes
    raise SystemExit(main())
