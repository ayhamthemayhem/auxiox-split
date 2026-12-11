"""Score presets against reference stems: per-stem SDR, sum-to-mix error, runtime.

    uv run python scripts/eval.py --preset classic-4 --tracks ../fixtures [--device mps] [--baseline eval_baseline.json]

A track folder holds mix.<ext> plus <stem>.<ext> references (vocals, drums, bass, other, …).
"instrumental" is scored against mix − vocals when there is no instrumental reference.
SDR here is the plain signal-to-distortion ratio, 10·log10(‖s‖² / ‖s − ŝ‖²), over the whole
track; swap in museval's BSSEval SDR when running MUSDB18-HQ (not committed: research licence).
With --baseline, exits 1 if any stem's median SDR drops > 0.2 dB or runtime rises > 20%.
"""

from __future__ import annotations

import argparse
import json
import os
import statistics
import sys
import tempfile
import threading
import time
from pathlib import Path

os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

import numpy as np  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from auxiox_split_engine import audio_io  # noqa: E402
from auxiox_split_engine.devices import resolve  # noqa: E402
from auxiox_split_engine.paths import default_data_dir  # noqa: E402
from auxiox_split_engine.pipeline import RunOptions, Tracker, stages_for  # noqa: E402
from auxiox_split_engine.runtime import Runtime  # noqa: E402

AUDIO = (".wav", ".flac", ".mp3", ".m4a")


def sdr(ref: np.ndarray, est: np.ndarray) -> float:
    ref, est = audio_io.align([ref, est])
    noise = np.sum((ref - est) ** 2)
    return float(10 * np.log10(np.sum(ref**2) / max(noise, 1e-12)))


def find(folder: Path, name: str) -> Path | None:
    for ext in AUDIO:
        p = folder / f"{name}{ext}"
        if p.is_file():
            return p
    return None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--preset", action="append", required=True)
    ap.add_argument("--tracks", type=Path, required=True)
    ap.add_argument("--device", default="auto")
    ap.add_argument("--overlap", type=int, default=4)
    ap.add_argument("--baseline", type=Path)
    ap.add_argument("--write-baseline", type=Path)
    args = ap.parse_args()

    rt = Runtime(default_data_dir())
    device = resolve(args.device)
    tracks = sorted(p for p in args.tracks.iterdir() if p.is_dir() and find(p, "mix"))
    report: dict[str, dict] = {}
    for pid in args.preset:
        preset = rt.catalog.presets[pid]
        per_stem: dict[str, list[float]] = {s: [] for s in preset.outputs}
        sum_err: list[float] = []
        seconds = 0.0
        for track in tracks:
            mix_path = find(track, "mix")
            assert mix_path
            mix = audio_io.read(mix_path)
            with tempfile.TemporaryDirectory(prefix="auxiox-split-eval-") as out:
                t0 = time.monotonic()
                result = rt.pipeline.run(
                    job_id=f"eval-{pid}-{track.name}",
                    input_path=mix_path,
                    preset=preset,
                    opts=RunOptions(device=device, overlap=args.overlap, tta=False, fmt="flac"),
                    output_folder=Path(out),
                    track_name=track.name,
                    cancel=threading.Event(),
                    tracker=Tracker(stages_for(preset, rt.catalog.models, False), lambda p: None),
                )
                seconds += time.monotonic() - t0
                est = {stem: audio_io.read(path).samples for stem, path, _ in result.outputs}
            total = sum(audio_io.align([mix.samples, e])[1] for e in est.values())
            sum_err.append(sdr(mix.samples, total))
            for stem, e in est.items():
                ref_path = find(track, stem)
                if ref_path:
                    ref = audio_io.read(ref_path).samples
                elif stem == "instrumental" and find(track, "vocals"):
                    ref = (
                        mix.samples
                        - audio_io.align([mix.samples, audio_io.read(find(track, "vocals")).samples])[1]
                    )
                else:
                    continue
                per_stem[stem].append(sdr(ref, e))
        report[pid] = {
            "median_sdr_db": {s: round(statistics.median(v), 2) for s, v in per_stem.items() if v},
            "sum_to_mix_sdr_db": round(statistics.median(sum_err), 1),
            "runtime_s": round(seconds, 1),
            "device": device,
            "tracks": len(tracks),
        }
        print(pid, json.dumps(report[pid]))

    if args.write_baseline:
        args.write_baseline.write_text(json.dumps(report, indent=2) + "\n")
    if args.baseline and args.baseline.is_file():
        base = json.loads(args.baseline.read_text())
        failed = False
        for pid, r in report.items():
            b = base.get(pid)
            if not b:
                continue
            for stem, v in r["median_sdr_db"].items():
                if stem in b["median_sdr_db"] and v < b["median_sdr_db"][stem] - 0.2:
                    print(f"REGRESSION {pid}/{stem}: {v} dB < baseline {b['median_sdr_db'][stem]} dB")
                    failed = True
            if r["runtime_s"] > b["runtime_s"] * 1.2:
                print(f"REGRESSION {pid}: runtime {r['runtime_s']}s > baseline {b['runtime_s']}s +20%")
                failed = True
        return 1 if failed else 0
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
