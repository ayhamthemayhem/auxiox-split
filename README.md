# Auxiox Split

Local stem separation for macOS. Drop in a song, get vocals, drums, bass, guitar, piano and other as separate files. Separation runs on your Mac, with RoFormer and Demucs models.

**[Download](https://github.com/ayhamthemayhem/auxiox-split/releases/latest)** · Apple Silicon, macOS 14+

## Install

Open the DMG and drag the app to Applications. Builds aren't notarized yet, so on first launch go to **System Settings → Privacy & Security → Open Anyway**.

Models download on first use (0.3–3 GB per preset) into `~/Library/Application Support/Auxiox Split`. Stems are saved to `~/Music/Auxiox Split`.

## Architecture

```mermaid
flowchart TB
  subgraph app["Auxiox Split.app"]
    direction TB
    ui["UI · src/<br/>React in a Tauri webview"]
    shell["Shell · src-tauri/<br/>Tauri v2 · Rust"]
    engine["Engine · engine/<br/>Python · FastAPI<br/>localhost only"]
    worker["Job worker<br/>PyTorch on MPS or CPU"]
    ffmpeg["FFmpeg<br/>decode · encode"]
  end

  ui <-->|"files, Finder,<br/>drag-out"| shell
  shell -->|"starts, with a token"| engine
  ui <-->|"HTTP + WebSocket"| engine
  engine -->|"one job at a time"| worker
  worker <--> ffmpeg
  models[("Models")] --> worker
  worker --> stems[("Stems")]
  hosts["Model hosts"] -.->|"first use only"| models
  releases["GitHub Releases"] -.->|"update check"| shell
```

- The shell starts the engine on a free port with a per-launch token and stops it on quit. The engine also exits if the shell dies.
- The UI sends a job with `POST /jobs` and follows its progress on the `/events` WebSocket. It reaches the engine only through `EngineClient`.
- Each job runs in its own child process, so cancelling kills it within about 2 s and a crash stays contained.
- The only network calls are model downloads and the update check.
- The API contract is `engine/auxiox_split_engine/schemas.py`. Regenerate the TypeScript types with `pnpm gen:api`.

## Presets

You pick a stem count and a quality level, and the app maps them to a preset in `engine/presets.yaml`:

| Preset | Stems | Speed | Models |
|---|---|---|---|
| Vocals / Instrumental | 2 | fastest | BS-RoFormer |
| Vocals / Instrumental max | 2 | slow | 3 vocal RoFormers, averaged |
| Classic 4-stem | 4 | fast | Demucs htdemucs_ft (low memory) |
| 6-stem fast | 6 | fast | BS-RoFormer SW |
| Ultimate (default) | 6 | slowest | Vocal ensemble, then BS-RoFormer SW on the instrumental |

## Develop

Requirements: Node 24, Rust (stable), [uv](https://docs.astral.sh/uv/) (it installs Python 3.11 for you), and the Xcode Command Line Tools.

```sh
corepack enable     # provides pnpm, pinned in package.json
pnpm install
pnpm dev            # UI only, with a mock engine: http://localhost:1420/?demo=1
pnpm tauri dev      # full app with the real engine
```

Tests:

```sh
pnpm lint && pnpm test && pnpm test:e2e
(cd engine && uv run pytest -q && uv run ruff check .)
(cd src-tauri && cargo clippy --all-targets -- -D warnings)
```

## Release

1. Set the version and commit: `scripts/bump-version.sh X.Y.Z`
2. Tag it: `git tag -a vX.Y.Z -m "<notes>"`. The tag message becomes the release notes and the in-app "What's new".
3. Build: `scripts/build-macos.sh`. It builds FFmpeg and the frozen engine, smoke-tests them, then signs the app, the DMG and the update into `release/`.
4. Publish: `git push --follow-tags`, then `gh release create vX.Y.Z --verify-tag --notes-from-tag` with the files from `release/`.

Installed apps pick up the update on their next launch. Signing the update needs `~/.tauri/auxiox-split-updater.key`, which exists only on the release Mac. Back it up: if it's lost, installed apps can never update again. More detail is in [CLAUDE.md](CLAUDE.md#releasing).

## License

FFmpeg is bundled under the LGPL; see [licenses/FFmpeg.md](licenses/FFmpeg.md).
