"""Smoke test for the frozen engine (spec M7, step 3).

Starts dist/auxiox-split-engine the way the shell does, checks /health, separates the 10 s fixture
with the 4-stem (Demucs) and Ultimate (BS-RoFormer, Mel-Band RoFormer, BS-RoFormer SW) presets on
CPU through the HTTP API (so job processes are spawned by the frozen executable), checks the stems
add back up to the mix, then confirms the engine exits with its parent.

    cd engine && uv run python scripts/smoke_frozen.py [--engine dist/auxiox-split-engine/auxiox-split-engine]
        [--ffmpeg ../src-tauri/binaries/ffmpeg-aarch64-apple-darwin] [--models <model cache dir>]

Models come from --models (default: the app's model cache); a missing model is downloaded.
"""

from __future__ import annotations

import argparse
import os
import secrets
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

import httpx
import numpy as np
import soundfile as sf

ENGINE_DIR = Path(__file__).resolve().parent.parent
FIXTURE = ENGINE_DIR.parent / "fixtures" / "synth-10s" / "mix.flac"
# Between them, every architecture a preset uses: Demucs (classic-4); BS-RoFormer, Mel-Band
# RoFormer (librosa.filters, so the numba stand-in) and BS-RoFormer SW (ultimate).
PRESETS = ("classic-4", "ultimate")
MIN_RECON_SNR_DB = 15.0


def snr(ref: np.ndarray, est: np.ndarray) -> float:
    return float(10 * np.log10(np.sum(ref**2) / max(np.sum((ref - est) ** 2), 1e-12)))


def fail(msg: str) -> None:
    print(f"FAIL: {msg}", file=sys.stderr)
    raise SystemExit(1)


def separate_and_check(client: httpx.Client, preset: str, out: Path, lines: list[str]) -> None:
    job = {
        "input_path": str(FIXTURE),
        "preset_id": preset,
        "output_dir": str(out),
        "format": "wav24",
        "overlap": 2,
        "device": "cpu",
        "tta": False,
    }
    job_id = client.post("/jobs", json=job).raise_for_status().json()["job_id"]
    t0 = time.monotonic()
    while True:
        j = client.get(f"/jobs/{job_id}").raise_for_status().json()
        if j["status"] in ("done", "failed", "cancelled"):
            break
        if time.monotonic() - t0 > 900:
            fail(f"{preset}: job took longer than 15 minutes")
        time.sleep(1)
    if j["status"] != "done":
        fail(f"{preset}: job {j['status']}: {j.get('error')}\n" + "\n".join(lines[-40:]))
    print(f"{preset}: separated in {time.monotonic() - t0:.1f}s: {[o['stem'] for o in j['outputs']]}")

    mix, rate = sf.read(FIXTURE, dtype="float64", always_2d=True)
    total = np.zeros_like(mix)
    for o in j["outputs"]:
        stem, stem_rate = sf.read(o["path"], dtype="float64", always_2d=True)
        if stem_rate != rate or stem.shape != mix.shape:
            fail(f"{preset}/{o['stem']}: {stem.shape}@{stem_rate}, mix is {mix.shape}@{rate}")
        total += stem
        ref_path = FIXTURE.with_name(f"{o['stem']}.flac")
        if ref_path.is_file():
            ref, _ = sf.read(ref_path, dtype="float64", always_2d=True)
            print(f"  {o['stem']:12} SDR {snr(ref, stem):6.2f} dB")
    # Demucs' stems come from four specialist models, so they only roughly add up to the mix;
    # a broken engine (silence, wrong rate, garbage) fails this by a wide margin.
    recon = snr(mix, total)
    print(f"  mix reconstruction SNR: {recon:.1f} dB")
    if recon < MIN_RECON_SNR_DB:
        fail(f"{preset}: stems don't add back up to the mix (SNR {recon:.1f} dB < {MIN_RECON_SNR_DB} dB)")


def main() -> int:
    from auxiox_split_engine.paths import default_data_dir

    ap = argparse.ArgumentParser()
    ap.add_argument(
        "--engine", type=Path, default=ENGINE_DIR / "dist" / "auxiox-split-engine" / "auxiox-split-engine"
    )
    ap.add_argument(
        "--ffmpeg",
        type=Path,
        default=ENGINE_DIR.parent / "src-tauri" / "binaries" / "ffmpeg-aarch64-apple-darwin",
    )
    ap.add_argument("--models", type=Path, default=default_data_dir() / "models")
    ap.add_argument("--port", type=int, default=8799)
    args = ap.parse_args()
    # The engine runs from another working directory, so hand it absolute paths.
    args.engine, args.ffmpeg, args.models = (
        args.engine.resolve(),
        args.ffmpeg.resolve(),
        args.models.resolve(),
    )
    for p in (args.engine, args.ffmpeg, FIXTURE):
        if not p.is_file():
            fail(f"missing {p}")

    with tempfile.TemporaryDirectory(prefix="auxiox-split-smoke-") as tmp:
        data, out = Path(tmp) / "data", Path(tmp) / "out"
        data.mkdir()
        args.models.mkdir(parents=True, exist_ok=True)
        (data / "models").symlink_to(args.models.resolve())
        token = secrets.token_hex(16)
        env = {**os.environ, "AUXIOX_SPLIT_ENGINE_TOKEN": token}
        cmd = [
            str(args.engine),
            "--port",
            str(args.port),
            "--data-dir",
            str(data),
            "--ffmpeg",
            str(args.ffmpeg),
        ]
        cmd.append("--exit-with-parent")
        started = time.monotonic()
        proc = subprocess.Popen(
            cmd, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True
        )
        lines: list[str] = []
        ready = threading.Event()

        def pump() -> None:
            assert proc.stdout
            for line in proc.stdout:
                lines.append(line.rstrip())
                if line.strip() == "AUXIOX_SPLIT_READY":
                    ready.set()

        threading.Thread(target=pump, daemon=True).start()
        try:
            if not ready.wait(60):
                fail("no AUXIOX_SPLIT_READY within 60 s:\n" + "\n".join(lines[-30:]))
            print(f"ready in {time.monotonic() - started:.1f}s")
            client = httpx.Client(
                base_url=f"http://127.0.0.1:{args.port}",
                headers={"Authorization": f"Bearer {token}"},
                timeout=30,
            )
            health = client.get("/health").raise_for_status().json()
            print(f"health: {health}")
            for preset in PRESETS:
                separate_and_check(client, preset, out / preset, lines)
        finally:
            assert proc.stdin
            proc.stdin.close()  # what the shell's death looks like to --exit-with-parent
            try:
                proc.wait(timeout=10)
                print(f"engine exited with its parent (code {proc.returncode})")
            except subprocess.TimeoutExpired:
                proc.kill()
                fail("engine didn't exit when its parent went away")
    print("PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
