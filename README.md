# Auxiox Split

Split any song into stems (vocals, drums, bass, guitar, piano, other) **on your own Mac**. No upload, no account, no terminal: drop a song, pick how many stems and how good, and drag the results into your DAW.

**[Download the latest release →](https://github.com/ayhamthemayhem/auxiox-split/releases/latest)**

## What you need

| | |
|---|---|
| Mac | Apple Silicon (M1 or later), macOS 14+ |
| Disk | ~700 MB for the app, plus 0.3–3 GB of models per preset (downloaded on first use, then it works offline) |
| First launch | Builds aren't notarized yet: open **System Settings → Privacy & Security** and click **Open Anyway** |

## How it fits together

```mermaid
flowchart TB
  subgraph app["Auxiox Split.app"]
    direction TB
    ui["UI<br/>React in a Tauri webview"]
    shell["Shell<br/>Tauri v2 · Rust"]
    engine["Engine<br/>Python · FastAPI<br/>localhost only"]
    worker["Job worker<br/>PyTorch on MPS or CPU"]
    ffmpeg["FFmpeg<br/>decode · encode"]
  end

  you(("You")) --> ui
  ui <-->|"files, Finder,<br/>drag-out"| shell
  shell -->|"starts, with a token"| engine
  ui <-->|"HTTP + WebSocket"| engine
  engine -->|"one job at a time"| worker
  worker <--> ffmpeg
  models[("Models<br/>Application Support")] --> worker
  worker --> stems[("Stems<br/>~/Music/Auxiox Split")]
  hosts["Model hosts"] -.->|"first use only"| models
  releases["GitHub Releases"] -.->|"update check"| shell
```

The only network traffic is model downloads and the update check. The engine listens on localhost only, needs the token for every call, and exits when the app does.

## What happens when you split a song

```mermaid
sequenceDiagram
  actor You
  participant UI
  participant Engine
  participant Worker as Job worker

  You->>UI: Drop a song, pick stems × quality
  UI->>Engine: POST /jobs
  Engine-->>UI: queued
  opt Models not on disk yet
    Engine-->>UI: downloading_models (progress)
  end
  Engine->>Worker: Run the preset in its own process
  Engine-->>UI: running (progress)
  Note over Worker: FFmpeg decode<br/>→ models<br/>→ write stems
  Engine-->>UI: done
  UI-->>You: Mixer: solo, mute, audition
  You->>UI: Drag stems into your DAW or reveal them in Finder
```

Jobs run one at a time, survive an app restart, and cancel within about 2 seconds.

## Presets

The app asks two questions, **how many stems** and **how good**, and picks one of these:

| Preset | Stems | Speed | Models |
|---|---|---|---|
| Vocals / Instrumental | 2 | fastest | BS-RoFormer |
| Vocals / Instrumental max | 2 | slow | three vocal RoFormers, averaged |
| Classic 4-stem | 4 | fast | Demucs (htdemucs_ft), low memory |
| 6-stem fast | 6 | fast | BS-RoFormer SW |
| **Ultimate** (default) | 6 | slowest | vocal ensemble, then BS-RoFormer SW |

Ultimate takes the vocals out first, then splits what's left:

```mermaid
flowchart LR
  mix(["Song"]) --> ens["Vocal ensemble<br/>BS-RoFormer + Mel-Band RoFormer"]
  ens --> vocals(["vocals"])
  mix --> minus{{"song − vocals"}}
  vocals --> minus
  minus --> sw["BS-RoFormer SW"]
  sw --> drums(["drums"]) & bass(["bass"]) & guitar(["guitar"]) & piano(["piano"]) & other(["other"])
```

## Getting going (development)

You need **Node 24**, **Rust** (stable, via rustup), **[uv](https://docs.astral.sh/uv/)** (it fetches Python 3.11 itself) and the **Xcode Command Line Tools**.

```sh
corepack enable            # pnpm, pinned in package.json
pnpm install
(cd engine && uv sync)

pnpm dev                   # UI in the browser with a mock engine: http://localhost:1420/?demo=1
pnpm tauri dev             # the real app: shell + UI + engine
```

```mermaid
flowchart LR
  dev["pnpm dev"] --> browser["Browser<br/>localhost:1420"] --> mock["Mock engine<br/>synthesized demo stems"]
  tauri["pnpm tauri dev"] --> window["App window"] --> real["Real engine<br/>uv run, from engine/"]
```

Checks:

```sh
pnpm lint && pnpm test && pnpm test:e2e
(cd engine && uv run pytest -q && uv run ruff check .)
(cd src-tauri && cargo clippy --all-targets -- -D warnings)
```

| Folder | What's in it |
|---|---|
| `src/` | The React UI; `src/api/mock/` is the in-browser engine |
| `src-tauri/` | The Tauri shell: starts the engine, talks to macOS |
| `engine/` | The Python engine; `presets.yaml` lists models and presets |
| `scripts/` | macOS build, FFmpeg build, version bump |

## Releasing

```mermaid
flowchart LR
  bump["scripts/bump-version.sh<br/>X.Y.Z, then commit"] --> tag["git tag -a vX.Y.Z<br/>notes = what's new"]
  tag --> build["scripts/build-macos.sh<br/>FFmpeg + frozen engine<br/>smoke test<br/>signed app, DMG, update"]
  build --> publish["git push --follow-tags<br/>gh release create"]
  publish --> users["Installed apps update<br/>on their next launch"]
```

The build signs the update with the key in `~/.tauri/auxiox-split-updater.key`. It lives only on the release Mac: back it up, because without it installed apps can never update again. Exact commands are in [CLAUDE.md](CLAUDE.md#releasing); the full spec is [SPEC.md](SPEC.md).

FFmpeg ships under the LGPL; see [licenses/FFmpeg.md](licenses/FFmpeg.md).
