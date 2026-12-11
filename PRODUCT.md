# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

A desktop app: the React UI renders inside a Tauri v2 webview on macOS (Apple Silicon), Windows x64 and Linux x64. Its design language is the web's, sized for a desktop window, not a native iOS/Android one.

## Stack

Fixed by the build spec (`Auxiox Split — Local Stem Separator Build Spec for Claude Code.md`): React 18 + TypeScript + Vite, Tailwind CSS + shadcn/ui, Zustand + TanStack Query, wavesurfer.js v7, inside a Tauri v2 shell, with a bundled Python 3.11 engine (FastAPI, `audio-separator`, PyTorch). Package managers: pnpm and uv.

Current build scope (confirmed 2026-12-09): the full UI (Separate, Results, Models, Settings, first-run onboarding) against a typed mock engine that simulates jobs, progress and WebSocket events, runnable in a browser. The Tauri shell and the Python engine replace the mock in later milestones; the API contract in the spec does not change.

## Users

- **Producers and remixers** pulling vocals, drums or bass out of finished tracks to sample, remix or re-produce, working session-style beside a DAW. They care about separation quality and getting clean files into their project.
- **DJs** making acapellas, instrumentals and edits for sets, often several tracks in a batch.

Both are technically fluent with audio (sample rates, bit depth, formats) but should not need to know model names to get a good result.

## Product Purpose

Auxiox Split splits a song into stems (vocals, drums, bass, guitar, piano, other) entirely on the user's machine using state-of-the-art RoFormer models. Separating a song takes one drag and one click. Success: quality that matches or beats the UVR desktop app with the same models, with no account, no upload, and no terminal.

## Positioning

100% local separation with the best open models, packaged as a one-install desktop app. Users pick a preset (a small pipeline of one or more models, e.g. a vocal-RoFormer ensemble followed by a 6-stem BS-RoFormer pass), not a checkpoint. Neighbours are either cloud services that need uploads and accounts, or power tools that expose raw model lists.

## Operating Context

- Files arrive by drag-and-drop or a native file picker; the engine reads them from disk by path (no upload).
- Jobs queue one at a time on the GPU and can take minutes (Ultimate preset is slowest); users leave the window and come back. Desktop notification when a job finishes unfocused.
- Results go to `<output_dir>/<track>/<track> - <stem>.<ext>`; users audition stems (solo/mute, synced mixer), reveal them in Finder/Explorer, or drag them straight into a DAW.
- Models download on first use (hundreds of MB to GBs); after that it works offline.
- Hardware varies: Apple Silicon (MPS/MLX), NVIDIA (CUDA), or CPU.

## Capabilities and Constraints

- Presets: Ultimate (default, 6 stems, best and slowest), 6-stem fast, Vocals / Instrumental, Vocals / Instrumental – max, Classic 4-stem (low memory, CPU-friendly).
- Job states: `queued`, `downloading_models`, `running`, `done`, `failed`, `cancelled`. Progress is `{stage, stage_index, stage_count, percent, eta_s}`; failures carry `{error_code, message, hint}` (e.g. OOM → "Lower overlap or switch to CPU").
- Engine states shown in the header: Starting → Ready (device) → Busy → Error (with Restart engine).
- Settings: output folder, default preset, format (WAV 16/24-bit, FLAC, MP3 320), device (Auto / CPU / CUDA / MPS / MLX, unavailable ones disabled), overlap (2/4/8), TTA, theme (system/light/dark), open logs folder.
- Keyboard: Cmd/Ctrl+O open files, Space play/pause in Results, Esc cancel dialog. All strings in one `en.json`; accessible labels on every control.
- No network calls except model downloads and update checks; no telemetry.
- Undecided (from the spec): AMD GPU support in v1; NVIDIA as a separate installer vs in-app download.

## Brand Commitments

- Name: Auxiox Split.
- Free public release: others download it, nothing is sold. Each model's license and source are shown in the Models screen; non-commercial model terms are acceptable but must be visible.
- Must never feel like (user-confirmed, 2026-12-09):
  - **An intimidating pro tool:** knobs and jargon everywhere, the one-click path lost among settings.
  - **A generic SaaS dashboard:** cards, gradients and stat tiles with nothing that says audio.
  - **A consumer toy:** cute and oversimplified, hiding what these users want to see (format, sample rate, device).

## Evidence on Hand

- The build spec is the only source material. No logo, screenshots, testimonials, benchmarks or SDR results exist yet. Do not invent SDR scores, speed claims, user counts or comparisons; model names and file sizes in the UI are illustrative until `audio-separator --list_models` confirms them.

## Product Principles

1. **One drag, one click.** The default path never asks for a model name, a device or a number.
2. **Local is the promise.** Never imply upload, accounts or cloud; make "on this machine" visible where it reassures.
3. **Honest progress.** Long jobs show the real stage, model, percent and ETA, and failures say what to do next.
4. **Ears decide.** Results exist to be auditioned and moved into a session quickly; listening and dragging out are first-class. Auditioning results is the moment that must feel best; typical sessions are 1–3 tracks, listened to closely.
5. **Depth on request.** Overlap, TTA, devices and the raw model list are there for those who look, never in the way.

## Accessibility & Inclusion

Every control has an accessible label (spec requirement); full keyboard operation including the listed shortcuts; respect reduced motion; system/light/dark themes.
