# Auxiox Split — Local Stem Separator: Build Spec for Claude Code

Dec 9, 2026 · @Ayham

## Overview

Auxiox Split is a desktop app that splits a song into stems (vocals, drums, bass, guitar, piano, other) entirely on the user's machine, using state-of-the-art RoFormer models. It ships as a native installer for Windows, macOS and Linux, with a React UI in a Tauri shell and a bundled Python engine.

**How to use this spec with Claude Code:** save this doc as `SPEC.md` in an empty repo, then tell Claude Code: *"Read SPEC.md and implement it milestone by milestone. After each milestone, run the acceptance checks for it and commit."* Each milestone below is sized to be one working session.

### Goals

1. Best-available open-model separation quality, matching or beating the UVR desktop app with the same models.
2. 100% local: no account, no upload, works offline after models are downloaded.
3. One codebase producing signed installers: `.dmg` (macOS, Apple Silicon), `.msi`/`.exe` (Windows x64), `.AppImage` + `.deb` (Linux x64).
4. Uses the GPU when present: Apple Silicon (MPS, optionally MLX), NVIDIA (CUDA), else CPU.
5. A clean UI: drop files, pick a preset, watch progress, preview and export stems.

### Non-goals (v1)

- Training or fine-tuning models.
- Real-time / live separation.
- A DAW plugin (VST/AU).
- Mobile apps or a hosted web version.

## Tech stack

The app is a Tauri v2 shell around a React UI and a bundled Python separation engine. Python is non-negotiable because every top separation model is a PyTorch checkpoint; Tauri keeps the app shell small compared with Electron.

| Layer | Choice | Why |
| --- | --- | --- |
| Desktop shell | Tauri v2 (Rust) | Small installers, native file dialogs, built-in bundlers for all 3 OSes, auto-updater plugin |
| Frontend | React 18 + TypeScript + Vite | Large ecosystem; swap for Vue 3 + Pinia if preferred, the API contract is unchanged |
| UI kit | Tailwind CSS + shadcn/ui | Fast, consistent components |
| UI state | Zustand + TanStack Query | Simple global state; polling/caching for jobs |
| Waveforms | wavesurfer.js v7 | Per-stem waveform, solo/mute preview |
| Engine runtime | Python 3.11, FastAPI + Uvicorn | Local HTTP + WebSocket API on 127.0.0.1 |
| Separation library | `audio-separator` (python-audio-separator) | Loads BS-/Mel-RoFormer, MDX23C, MDX-Net, VR, Demucs checkpoints; auto-downloads models |
| Apple fast path (optional) | `mlx-audio-separator` | MLX-native port, \~1.4–2.5x faster on M-series; alpha, behind a setting |
| Tensor backend | PyTorch 2.x | MPS on Apple Silicon, CUDA 12.x on NVIDIA, CPU fallback |
| Audio I/O | FFmpeg (bundled static binary) + soundfile | Decode MP3/M4A/FLAC/WAV, encode WAV/FLAC/MP3 |
| Engine packaging | PyInstaller (`--onedir`) | Frozen Python runtime shipped inside the app bundle |
| Package management | pnpm (JS), uv (Python) | Fast, lockfile-reproducible builds |

**Rule for Claude Code:** pin every version in lockfiles (`pnpm-lock.yaml`, `uv.lock`). Before using any `audio-separator` API, read the installed package's source to confirm signatures; do not rely on memory.

## Architecture

&#91;embedded content: Auxiox Split architecture · UI, shell, engine, disk\]

On launch the Tauri shell starts the engine with a fresh port and token and hands the token to the UI. From then on, the UI submits jobs over HTTP and receives progress over the WebSocket; only the engine touches models and audio.

## Separation engine

The engine runs presets, which are small pipelines of one or more models. The best preset pulls vocals with a dedicated vocal model first, then splits the rest with a 6-stem model. Users pick a preset, not a checkpoint; an Advanced panel exposes the raw model list.

### Presets

| Preset | Pipeline | Output stems | Use |
| --- | --- | --- | --- |
| Ultimate (default) | 1) Vocal RoFormer ensemble on mix → vocals. 2) Instrumental = mix − vocals. 3) BS-RoFormer SW on instrumental | vocals, drums, bass, guitar, piano, other | Best quality, slowest |
| 6-stem fast | BS-RoFormer SW on mix | vocals, drums, bass, guitar, piano, other | One pass |
| Vocals / Instrumental | Vocal RoFormer (single model) | vocals, instrumental | Karaoke, acapellas |
| Vocals / Instrumental – max | Average of 2–3 vocal RoFormers | vocals, instrumental | Best 2-stem |
| Classic 4-stem | `htdemucs_ft` | vocals, drums, bass, other | Low-memory fallback, CPU-friendly |

Starting model candidates (confirm exact filenames with `audio-separator --list_models` at build time and store them in `engine/presets.yaml`, never hard-coded in Python):

- Vocals: `model_bs_roformer_ep_317_sdr_12.9755.ckpt` (BS-RoFormer viperx), `melband_roformer_big_beta4.ckpt`, `vocals_mel_band_roformer.ckpt`.
- Instrumental: `mel_band_roformer_instrumental_instv7n_gabox.ckpt`.
- 6-stem: BS-RoFormer SW. If it is not in the `audio-separator` catalog, download its checkpoint + YAML config from Hugging Face into the model cache and load it as a custom MDXC/RoFormer model.
- 4-stem: `htdemucs_ft.yaml`.

### Device selection

1. `auto` (default): CUDA if `torch.cuda.is_available()`, else MPS if `torch.backends.mps.is_available()`, else CPU.
2. User can force `cpu`, `cuda:N`, `mps`, or `mlx` (macOS arm64 only, uses `mlx-audio-separator`).
3. On MPS, set `PYTORCH_ENABLE_MPS_FALLBACK=1` so unsupported ops fall back to CPU instead of crashing.
4. Report the chosen device and its memory in `/system`.

### Quality controls

- **Overlap**: 2 (fast), 4 (default), 8 (max). Higher overlap = fewer chunk-edge artifacts, roughly linear extra time.
- **Chunk / segment size**: model default; reduce automatically and retry once on out-of-memory.
- **Batch size**: 1 by default; raise only on GPUs with ≥ 16 GB free.
- **Test-time augmentation** (optional): also process the polarity-inverted input and average; doubles time.

### Ensembling

Implement it in Auxiox Split, not in the library: run each model, resample to 44.1 kHz stereo float32, align lengths, then average waveforms per stem (`mean`; also support `max_spec`/`min_spec` modes later). Write intermediates to the job temp dir so a crash can resume.

### Model cache

- Location: `~/Library/Application Support/Auxiox Split/models` (macOS), `%LOCALAPPDATA%\Auxiox Split\models` (Windows), `~/.local/share/Auxiox Split/models` (Linux).
- Download on first use with progress, SHA-256 check, resume on interrupt.
- Settings screen shows each model's size and lets users delete it.

### Jobs

- One job = one input file + one preset. Jobs run in a single worker queue (one GPU job at a time); the queue survives UI reloads.
- Progress is reported as `{stage, stage_index, stage_count, percent, eta_s}`. Capture `audio-separator`'s tqdm output or wrap its chunk loop to get per-chunk percent.
- Cancellation must stop work within \~2 s (check a cancel flag between chunks).
- Output: `<output_dir>/<track name>/<track name> - <stem>.<ext>`; WAV 24-bit by default, FLAC and MP3 320 optional; keep the input sample rate.

## Local API contract

The UI talks to the engine over HTTP + one WebSocket on `127.0.0.1`, on a random free port chosen by the Tauri shell. Every request carries a per-launch bearer token so other local processes cannot drive the engine. Define the schemas once with Pydantic and generate TypeScript types from the OpenAPI spec (`openapi-typescript`).

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Liveness; returns engine version |
| GET | `/system` | OS, device list, chosen device, VRAM/RAM, MLX availability |
| GET | `/presets` | Presets with description, stems and estimated speed |
| GET | `/models` | Catalog + local install status and size |
| POST | `/models/{id}/download` | Start a model download (progress via WebSocket) |
| DELETE | `/models/{id}` | Remove a cached model |
| POST | `/jobs` | Body: `{input_path, preset_id, output_dir, format, overlap, device, tta}` → `{job_id}` |
| GET | `/jobs` | All jobs with status |
| GET | `/jobs/{id}` | One job, including output file paths when done |
| POST | `/jobs/{id}/cancel` | Cancel a queued or running job |
| DELETE | `/jobs/{id}` | Remove from the list (optionally delete outputs) |
| GET | `/settings` / PUT `/settings` | Output dir, default preset, format, device, overlap |
| WS | `/events` | Push events: `job.progress`, `job.status`, `model.download`, `log` |

Job status values: `queued`, `downloading_models`, `running`, `done`, `failed`, `cancelled`. Failed jobs carry `{error_code, message, hint}` (e.g. `OOM` with hint "Lower overlap or switch to CPU").

The UI passes file paths, not uploads: the engine reads the user's files directly from disk. Stem previews are served by Tauri's asset protocol (`convertFileSrc`), not by the engine.

## Frontend

The UI has four screens and opens straight to the drop zone; separating a song takes one drag and one click. It must stay responsive while the engine is busy, and show a clear state when the engine is starting or has crashed.

### Screens

1. **Separate (home)**: full-window drop zone + "Choose files" button (multi-select; audio types only). Preset picker as cards (name, stems, speed badge). Output folder chip. Big "Separate" button. Queue list underneath with per-job progress bar, stage text ("Model 2/3: BS-RoFormer SW, 64%"), ETA and cancel.
2. **Results**: per job, one row per stem: waveform (wavesurfer.js), solo/mute, volume, "Reveal in Finder/Explorer", drag-out of the file. A synced mixer plays all stems together to check the separation. "Export" re-encodes to another format.
3. **Models**: catalog table with installed state, size, quality notes, download/delete, total disk used.
4. **Settings**: output folder, default preset, format (WAV 16/24-bit, FLAC, MP3 320), device (Auto / CPU / CUDA / MPS / MLX, with unavailable ones disabled), overlap, TTA toggle, theme (system/light/dark), "Open logs folder".

### Behaviour

- Engine status pill in the header: Starting → Ready (device name) → Busy → Error (with "Restart engine").
- First-run onboarding: detect hardware, recommend a preset, offer to download its models (show total size).
- Desktop notification when a job finishes while the window is unfocused.
- Keyboard: Cmd/Ctrl+O open files, Space play/pause in Results, Esc cancel dialog.
- All strings in one `en.json` (i18n-ready); accessible labels on every control.

### Code organisation

- `src/api/` generated types + a thin typed client; `src/stores/` Zustand stores (`jobs`, `settings`, `engine`); `src/features/<screen>/` per screen; `src/components/ui/` shadcn components.
- One `useEvents()` hook owns the WebSocket, reconnects with backoff, and writes into the stores.
- Tauri commands used: `get_engine_info` (port + token), `restart_engine`, `pick_files`, `pick_folder`, `reveal_in_file_manager`.

## Packaging and cross-platform builds

Each OS is built on its own CI runner because PyInstaller cannot cross-compile. The frozen engine folder is copied into Tauri's `bundle.resources`, and Tauri's bundler produces the native installers.

### Build matrix (GitHub Actions)

| Target | Runner | Torch build | Installers |
| --- | --- | --- | --- |
| macOS arm64 | `macos-14` or newer | default wheel (MPS) + optional MLX | `.dmg`, `.app.tar.gz` (updater) |
| Windows x64 – standard | `windows-latest` | CPU wheel | `.msi`, NSIS `.exe` |
| Windows x64 – NVIDIA | `windows-latest` | CUDA 12.x wheel | NSIS `.exe` |
| Linux x64 – standard | `ubuntu-22.04` (older glibc for compatibility) | CPU wheel | `.AppImage`, `.deb` |
| Linux x64 – NVIDIA | `ubuntu-22.04` | CUDA 12.x wheel | `.AppImage`, `.deb` |

Intel Macs are out of scope: PyTorch no longer ships macOS x86\_64 wheels for current versions.

### Build steps per target

1. `uv sync --frozen` in `engine/`, selecting the torch index for the flavor (CPU or CUDA).
2. `pyinstaller engine.spec --onedir` → `dist/auxiox-split-engine/`. Use `--collect-all` for `audio_separator`, `torch`, `onnxruntime`, `mlx*` as needed; exclude test suites to save size.
3. Smoke test the frozen engine: start it, hit `/health`, separate a 10 s fixture with the 4-stem preset on CPU.
4. Download a static FFmpeg for the target into `src-tauri/binaries/` (use an LGPL build).
5. `pnpm tauri build` with the engine folder listed in `bundle.resources`.
6. Sign and notarize (below), then upload to a draft GitHub Release with the updater manifest.

### Engine lifecycle (Rust side)

- On launch: pick a free port, generate a 32-byte token, spawn `<resources>/auxiox-split-engine/auxiox-split-engine --port P --token T --data-dir D`.
- Wait for the line `AUXIOX_SPLIT_READY` on stdout (timeout 60 s; the first launch is slow while Python unpacks).
- Pipe engine stdout/stderr to a rotating log file in the app's log dir.
- On quit, crash or window close: terminate the engine. On Windows, attach it to a Job Object so it dies with the parent; on macOS/Linux, kill the process group.
- If the engine exits unexpectedly, show the Error state and offer a restart.

### Signing

- **macOS**: sign every Mach-O inside the bundle (including all `.dylib`/`.so` files in the engine) with a Developer ID certificate and hardened runtime, then notarize and staple. The engine needs the entitlements `com.apple.security.cs.allow-unsigned-executable-memory` and `com.apple.security.cs.disable-library-validation`.
- **Windows**: Authenticode signing (an OV/EV certificate or Azure Trusted Signing) on the `.exe`, `.msi` and engine binaries, to avoid SmartScreen warnings.
- **Linux**: no signing required; publish SHA-256 checksums.
- Tauri updater: signed update manifests (`tauri signer generate`), with the private key stored in CI secrets.

### Size budget

- macOS and CPU builds: target < 700 MB installed, models excluded.
- CUDA builds are \~2.5–3.5 GB because of the CUDA libraries. GitHub Releases limits each file to 2 GiB, so host the CUDA installers on object storage (S3/R2) if they exceed it.
- Models are never bundled; they download on first use.

## Repository layout

A single monorepo holds the UI, the Tauri shell and the engine, so one CI workflow builds everything.

```
auxiox-split/
├─ SPEC.md                    # this document
├─ CLAUDE.md                  # conventions + commands for Claude Code
├─ package.json, pnpm-lock.yaml
├─ src/                       # React app
│  ├─ api/                    # generated OpenAPI types + client
│  ├─ stores/                 # zustand: engine, jobs, settings
│  ├─ features/
│  │  ├─ separate/
│  │  ├─ results/
│  │  ├─ models/
│  │  └─ settings/
│  ├─ components/ui/          # shadcn
│  └─ i18n/en.json
├─ src-tauri/
│  ├─ tauri.conf.json
│  ├─ capabilities/           # Tauri v2 permission files
│  ├─ binaries/               # ffmpeg per target (gitignored, fetched in CI)
│  └─ src/
│     ├─ main.rs
│     ├─ engine.rs            # spawn / health / kill sidecar
│     └─ commands.rs
├─ engine/                    # Python
│  ├─ pyproject.toml, uv.lock
│  ├─ engine.spec             # PyInstaller
│  ├─ presets.yaml
│  ├─ auxiox_split_engine/
│  │  ├─ __main__.py          # CLI: --port --token --data-dir
│  │  ├─ api.py               # FastAPI routes + WS
│  │  ├─ jobs.py              # queue, cancel, progress
│  │  ├─ pipeline.py          # preset runner, ensembling
│  │  ├─ backends/
│  │  │  ├─ torch_backend.py  # audio-separator
│  │  │  └─ mlx_backend.py    # mlx-audio-separator (macOS)
│  │  ├─ models.py            # catalog, download, cache
│  │  ├─ devices.py
│  │  └─ audio_io.py          # ffmpeg decode/encode
│  └─ tests/
├─ fixtures/                  # short CC0/self-made test clips with stems
└─ .github/workflows/
   ├─ ci.yml                  # lint + tests on every push
   └─ release.yml             # matrix build, sign, publish
```

`CLAUDE.md` should list the dev commands: `pnpm tauri dev` (UI + shell), `uv run python -m auxiox_split_engine --port 8765 --token dev` (engine alone), `uv run pytest`, `pnpm test`, `pnpm lint`. In dev, the shell connects to an already-running engine when `AUXIOX_SPLIT_ENGINE_URL` is set.

## Milestones for Claude Code

Build the engine first and prove separation quality from the command line, then add the UI, then packaging. Each milestone ends with its checks passing and a commit.

1. **M0 – Scaffold.** Monorepo, `CLAUDE.md`, Vite + React + TS + Tailwind + shadcn, Tauri v2 init, `engine/` with uv, lint/format (ESLint, Prettier, Ruff, clippy), `ci.yml`. *Check:* `pnpm tauri dev` opens an empty window; CI is green.
2. **M1 – Engine CLI.** `devices.py`, `audio_io.py`, `models.py` (download + cache + checksum), `torch_backend.py` wrapping `audio-separator`, and `pipeline.py` with the 4-stem and vocals/instrumental presets. Add the CLI `python -m auxiox_split_engine separate in.wav --preset vocals`. *Check:* separates a fixture on CPU and on the local GPU; stems sum back to approximately the mix.
3. **M2 – Full presets.** BS-RoFormer SW 6-stem, ensembling, the Ultimate pipeline, overlap/TTA options, OOM retry. *Check:* SDR on the fixture set is at least the single-model baseline (see Testing).
4. **M3 – Engine API.** FastAPI routes, WebSocket events, job queue with cancel, token auth, `AUXIOX_SPLIT_READY` handshake, OpenAPI → TS types. *Check:* pytest covers job lifecycle incl. cancel; `curl` flow works end to end.
5. **M4 – Shell + engine lifecycle.** `engine.rs` spawn/health/kill, Tauri commands, log files, restart. *Check:* killing the engine process shows Error and restart recovers; quitting the app leaves no orphan process.
6. **M5 – UI: Separate + queue.** Drop zone, preset cards, queue with live progress and cancel, engine status pill. *Check:* separate 3 files in a row from the UI.
7. **M6 – UI: Results, Models, Settings.** Waveforms, solo/mute mixer, reveal in file manager, model manager, settings persistence, first-run onboarding. *Check:* Playwright or WebdriverIO smoke test of the main flow.
8. **M7 – Packaging.** `engine.spec`, frozen-engine smoke test, ffmpeg fetch, `release.yml` matrix, unsigned builds for all targets. *Check:* each installer installs and separates a fixture on a clean VM/runner.
9. **M8 – Signing, updater, polish.** macOS notarization, Windows signing, updater manifests, MLX backend behind a setting, crash reporting to a local log only. *Check:* a notarized `.dmg` opens with no Gatekeeper warning; an update from v0.1.0 to v0.1.1 applies.

Working rules for Claude Code:

- Keep the engine importable and testable without the UI; the UI must never import model logic.
- No network calls except model downloads and update checks; no telemetry.
- When a library API is uncertain, read the installed source instead of guessing.
- Ask before adding a dependency over 50 MB or changing the API contract.

## Testing and acceptance

Quality is measured, not eyeballed. A small evaluation script scores every preset against reference stems, so model or pipeline changes can't quietly make results worse.

### Test layers

- **Engine unit tests (pytest):** device selection, preset parsing, ensembling maths (averaging aligned arrays), length/sample-rate alignment, cancel flag, OOM retry path (simulated).
- **Engine integration:** a 10 s clip through each preset on CPU in CI (use the smallest models in CI; run the full models locally).
- **API tests:** FastAPI `TestClient` for every route, plus the auth-token rejection case.
- **UI tests:** Vitest + Testing Library for stores and components; one end-to-end test of drop → separate → results against a mocked engine.
- **Packaged smoke test:** in `release.yml`, launch the frozen engine and separate a fixture before uploading artifacts.

### Quality evaluation

- `engine/scripts/eval.py` runs a preset over a folder of tracks with reference stems and reports per-stem SDR (via `museval`) plus runtime.
- Use MUSDB18-HQ test tracks locally. Do not commit them: the dataset is licensed for research use only.
- Commit a `eval_baseline.json`; CI (or a manual pre-release run) fails if any stem's median SDR drops > 0.2 dB or runtime rises > 20%.

### v1 acceptance criteria

- [ ] Fresh install on macOS (Apple Silicon), Windows 11 and Ubuntu 22.04/24.04 separates a 4-minute MP3 with the default preset, with no terminal or manual setup.
- [ ] Uses MPS on Apple Silicon and CUDA on an NVIDIA machine (NVIDIA build) automatically; CPU works everywhere.
- [ ] Ultimate preset SDR on the eval set is ≥ the best single model in the same pipeline, for every stem.
- [ ] Cancelling stops GPU work within 2 s; quitting leaves no engine process.
- [ ] Works fully offline once the preset's models are cached.
- [ ] Running out of memory shows a readable error with a fix, never a crash.
- [ ] macOS build is notarized; Windows build is signed.

## Risks, licensing and open questions

The biggest risk is model licensing, not code. The app's own code and core libraries are permissively licensed, but many community RoFormer checkpoints have unclear or non-commercial terms.

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Model weight licenses unclear or non-commercial | Can't sell or redistribute the app with those models | Never bundle weights; record each model's license and source URL in `presets.yaml` and show it in the Models screen; for a commercial release, keep only models with explicit permissive licenses |
| CUDA builds are huge (\~3 GB) | Slow downloads; GitHub's 2 GiB per-file limit | Separate NVIDIA flavor on object storage; later, a downloadable "GPU engine pack" |
| MPS op gaps / numerical differences | Crashes or slightly different output on Mac | `PYTORCH_ENABLE_MPS_FALLBACK=1`; compare MPS vs CPU SDR in eval |
| `mlx-audio-separator` is alpha | Bugs on the fast path | Off by default; fall back to torch on any error |
| macOS signing of a frozen Python bundle | Notarization rejects unsigned dylibs | Sign every Mach-O in a CI script before notarizing |
| Antivirus false positives on Windows (PyInstaller) | Install blocked | Code-sign everything; use `--onedir`, not `--onefile` |
| Upstream model catalog changes | Preset points to a removed file | Pin model URLs + SHA-256 in `presets.yaml` |

Licenses of the main components: `audio-separator` MIT, Demucs MIT, PyTorch BSD-3, Tauri MIT/Apache-2.0, FFmpeg LGPL (use an LGPL build and ship it as a separate binary).

### Open questions

- Personal tool or commercial product? This decides which models can ship in presets.
- React (as specified) or Vue 3? Only `src/` changes.
- Support AMD GPUs (ROCm on Linux, DirectML on Windows) in v1, or later?
- Ship NVIDIA as a separate installer (as specified) or as an in-app download?
