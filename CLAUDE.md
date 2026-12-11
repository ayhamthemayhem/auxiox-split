# Auxiox Split — conventions for Claude Code

Spec: `SPEC.md`.
Product context: `PRODUCT.md`. Visual system: `DESIGN.md` (Tempered Steel). Surface direction: `.impeccable/surfaces/src-app-tsx.md`.

## Where things are

- `engine/` — the Python engine (FastAPI on 127.0.0.1, Python 3.11, deps pinned in `uv.lock`).
  - `auxiox_split_engine/schemas.py` is the single source of the API contract.
  - `presets.yaml` is the model catalog (URLs, sizes, SHA-256) and the preset pipelines.
  - `pipeline.py` runs a preset; `worker.py` runs each job in a spawned child (`ProcessRunner`) so cancel can kill it and a crash stays isolated.
  - `jobs.py` is the single-worker queue, persisted in `jobs.json`; `models.py` handles resumable, verified downloads.
  - `backends/torch_backend.py` wraps audio-separator. `scripts/eval.py` is the quality gate; `scripts/make_fixture.py` builds `fixtures/synth-10s`.
- `src-tauri/` — the Tauri v2 shell.
  - `engine.rs` spawns the engine sidecar: a free port, and a token passed in the `AUXIOX_SPLIT_ENGINE_TOKEN` env var (never argv). Engine logs go to the rotating `engine.log` in the app log dir. The engine runs in its own process group and is stopped on quit; it also exits by itself when the shell dies (`--exit-with-parent`).
  - `commands.rs` holds the platform commands; `drag.rs` does native drag-out of stems (macOS, AppKit via objc2).
- `src/api/`
  - `openapi.json` and `schema.d.ts` are generated (`pnpm gen:api`); `types.ts` aliases them. Never hand-edit the generated files.
  - Also here: the HTTP/WebSocket client, TanStack queries, and `mock/` (in-browser engine + synthesized demo stems).
- `src/stores/` — Zustand: `engine`, `jobs`, `settings` (UI-side, incl. update preferences), `update`, plus `staging`, `downloads`, `drag`, `toast`.
- `src/hooks/useEvents.ts` — the one hook that owns the engine event stream. It reconnects, listens for `engine://exited`, and writes into stores.
- `src/features/<screen>/` — separate, results (Web Audio `Mixer` + wavesurfer lanes), models, settings, onboarding, update (the launch check and prompt).
  - The preset picker asks stems × quality. `separate/presetTiers.ts` derives both from the engine's catalogue (grouped by stem count; the quickest is Fast, the slowest is Best). It also measures "Last run here" from job history; the UI never shows a time it didn't measure.
- `src/components/ui/` — shadcn-style primitives on Radix. `src/components/SplitBar.tsx` is the signature split bar.
- `src/platform/` — the only door to the OS: Tauri commands with browser fallbacks (pickers, reveal, native file drop, drag-out, per-file asset scope for previews). `updater.ts` wraps `tauri-plugin-updater`/`-process`; in the browser, `?update=1` fakes a release.
- `src/i18n/en.json` — every UI string.
- Packaging (Apple Silicon macOS only for now):
  - `scripts/build-macos.sh` builds the app, the DMG and the signed update (`.app.tar.gz`, `.sig`, `latest.json`) into `release/`.
  - `scripts/bump-version.sh X.Y.Z` sets one version in `package.json`, `tauri.conf.json`, `Cargo.toml`/lock, `pyproject.toml`, `__version__` and `uv.lock`.
  - `.github/workflows/release.yml` runs on a `v*` tag (macos-15, arm64): it builds, smoke-tests, signs the update and publishes the GitHub release.
  - `scripts/build-ffmpeg-macos.sh` builds the LGPL FFmpeg from pinned sources into `src-tauri/binaries/` and writes `licenses/FFmpeg.md`.
  - `engine/engine.spec` is the PyInstaller recipe. `engine/packaging/` holds its entry point, entitlements, and the onnxruntime stand-in plus its hook.
  - `engine/scripts/smoke_frozen.py` tests the frozen engine (spec M7 step 3).
  - `src-tauri/tauri.macos.conf.json` is the macOS-only bundle config: `.app` target, FFmpeg as `externalBin`, minimum macOS 14.
- `tools/openapi-gen/` — `openapi-typescript` pinned with TypeScript 5. It crashes under the root's TypeScript 7, so it lives here; run `corepack pnpm install --frozen-lockfile` in this folder once.

Engine data lives in `~/Library/Application Support/Auxiox Split/`: models, `jobs.json`, `settings.json`, and `work/` (per-job intermediates, used to resume after a crash). Stems go to `~/Music/Auxiox Split/<track>/` by default.

## Commands

- `pnpm dev` — UI on http://localhost:1420 against the mock engine.
  Mock flags: `?demo=1` (populated session), `?hw=mac|nvidia|cpu`, `?speed=0.25`, `?boot=0`, `?crash=1`, `?update=1` (a fake 0.1.1 release for the update prompt).
- `pnpm tauri dev` — the real app: shell + UI + engine (dev runs `uv run --frozen python -m auxiox_split_engine` from `engine/`). Needs `cargo` and `uv` on PATH. Stop any other server on port 1420 first.
- UI against an engine you started yourself:
  1. `cd engine && uv run python -m auxiox_split_engine --port 8765 --token dev`
  2. `AUXIOX_SPLIT_ENGINE_URL=http://127.0.0.1:8765 pnpm dev` (`AUXIOX_SPLIT_ENGINE_TOKEN` defaults to `dev`)
- Engine CLI, from `engine/`, with `uv run python -m auxiox_split_engine …`:
  - `separate song.flac --preset vocals [--out D --format flac --device cpu --tta]`
  - `download --preset ultimate | --all | <model-id>…`
  - `models`
  - `openapi`
- `pnpm gen:api` — regenerate `src/api/openapi.json` + `schema.d.ts` after any change to `schemas.py` or `api.py`.
- `pnpm test` — Vitest (mock engine lifecycle incl. cancel < 2 s, stores, formatting).
- `pnpm test:e2e` — Playwright against the mock: drop → separate → results, and engine crash → restart.
- `pnpm lint` — TypeScript.
- `cd engine && uv run pytest -q && uv run ruff check . && uv run ruff format --check .` — engine tests use a fake backend, no models needed.
- `cd src-tauri && cargo clippy --all-targets -- -D warnings`
- `scripts/build-macos.sh [--skip-smoke] [--reuse-engine]` — the release build:
  1. build FFmpeg if needed;
  2. freeze the engine (PyInstaller; `--reuse-engine` keeps `engine/dist`) and smoke-test it;
  3. build the Tauri `.app` with the update endpoint;
  4. copy in the engine with `ditto`, sign inside-out with hardened runtime, and make the DMG;
  5. tar the signed app, sign it with the updater key (`--app-version`), and write `latest.json`.
  - Ad-hoc signed by default. Set `AUXIOX_SPLIT_SIGN_IDENTITY` (Developer ID Application) and `AUXIOX_SPLIT_NOTARY_PROFILE` (a `notarytool store-credentials` profile) to sign, notarize and staple.
  - The update endpoint is `https://github.com/<owner>/<repo>/releases/latest/download/latest.json`. `<owner>/<repo>` comes from `AUXIOX_SPLIT_UPDATE_REPO`, else `GITHUB_REPOSITORY`, else the `origin` remote. With no GitHub repo, the build doesn't check for updates. `AUXIOX_SPLIT_UPDATE_ENDPOINT` overrides it for tests and allows plain http, so never ship such a build.
  - The update key is `~/.tauri/auxiox-split-updater.key` plus `.password`, outside the repo; CI gets it from secrets. Its public half is `plugins.updater.pubkey` in `tauri.conf.json`. Losing the private key means installed apps can never update again: keep a backup.
- `cd engine && uv run python scripts/smoke_frozen.py` — frozen engine only: `/health`, then classic-4 (Demucs) and Ultimate (BS-RoFormer, Mel-Band RoFormer, BS-RoFormer SW) on CPU through the API. It needs htdemucs-ft, bs-roformer-viperx, melband-roformer-big-beta4 and bs-roformer-sw in the model cache, and downloads any that are missing.
- `cd engine && uv run python scripts/eval.py --preset vocals --tracks <dir> [--baseline eval_baseline.json]` — median SDR, sum-to-mix, runtime. It fails on a > 0.2 dB SDR drop or > 20 % slowdown.

## Releasing

1. `scripts/bump-version.sh 0.1.1`, then commit.
2. `git tag -a v0.1.1 -m "<what changed, one line per item>"`. The tag message becomes the release notes and the update prompt's "What's new".
3. `git push --follow-tags`. The workflow publishes `Auxiox-Split_<v>_aarch64.dmg`, `.app.tar.gz`, `.sig` and `latest.json`.
4. Installed apps check about 2.5 s after launch (Settings → Updates can turn this off), prompt, download, verify against the built-in key, swap the bundle and relaunch. Queued and running jobs pick up again after the relaunch.

- Repository secrets: `TAURI_SIGNING_PRIVATE_KEY` (the key file's contents) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. They aren't set yet: the key lives only on this Mac.
- Releasing from this Mac (how v0.1.0 shipped): steps 1–2, then `AUXIOX_SPLIT_RELEASE_NOTES_FILE=<notes> scripts/build-macos.sh`, `git push --follow-tags`, and `gh release create vX.Y.Z --verify-tag --notes-from-tag --title "Auxiox Split X.Y.Z"` with the DMG, `.app.tar.gz`, `.sig` and `latest.json` from `release/`. `release.yml`'s gate job skips the CI build when the key secret is missing or the release already exists.
- The releases must be public (`releases/latest/download` needs no auth), or updates fail.
- A version with a hyphen (`0.2.0-beta.1`) publishes as a pre-release, which `latest` skips.
- `requireSignedVersion` is on: the signed comment must carry the version `latest.json` announces, which blocks downgrade swaps.

## Rules

- The UI never imports model logic; it talks to the engine through `EngineClient` only.
- The contract changes only in `engine/auxiox_split_engine/schemas.py`, then `pnpm gen:api`. Ask before changing it.
- No network calls except model downloads and update checks. Fonts are bundled (`@fontsource-variable/archivo`).
- Colours come from tokens in `src/styles/index.css`; stems use `stemColor()`; straw is the only action/selection colour; `--heat` is progress.
- Cancel must land within ~2 s: the job's child process gets 1 s to stop cleanly, then it is killed.
- Frozen-engine rules (`engine.spec`), each verified by the smoke test. Re-run it after changing any of them:
  - The real onnxruntime is replaced by `packaging/stubs/onnxruntime`. No preset uses an ONNX model; the runtime is ~80 MB.
  - The real numba is replaced by `packaging/stubs/numba`: `jit` runs plain Python, `vectorize` uses `numpy.vectorize`, and `stencil`/`guvectorize` raise when called. librosa imports numba at load time, and Mel-Band RoFormer (Ultimate, Vocals max) needs `librosa.filters.mel`, so numba can't simply be excluded; real numba needs llvmlite, ~130 MB. `tests/test_packaging_stubs.py` checks that the mel filterbank comes out identical.
  - `llvmlite` and `sklearn` are excluded.
  - The Demucs package ships as `.py` files because audio-separator imports it from disk to unpickle checkpoints.
  - torchvision's `*_stable.so` libraries are added by hand because the contrib hook expects `_C`.
  - Adding an ONNX preset, or a model that calls a librosa feature built on `stencil`/`guvectorize`, breaks this. The smoke test runs classic-4 and Ultimate, which between them cover every architecture the presets use; a new architecture needs a smoke preset that uses it.
- Size budget: < 700 MB installed (spec). `libtorch_cpu.dylib` alone is 424 MB, so watch what new dependencies pull in.
- Don't put the engine in Tauri `bundle.resources`: its copy follows PyInstaller's symlinks and duplicates libtorch.
- `tauri-plugin-drag` 2.1.1 can't be used with Tauri ≥ 2.12: its Linux dependency on gtk 0.18 clashes with Tauri's gtk 0.19 (Cargo's `links` rule). That's why `drag.rs` exists.

## Open items

- Windows and Linux packaging is deferred (decided 2026-12-09: Apple Silicon first). When it's picked up:
  - an engine build per OS: CPU and CUDA torch flavours, PyInstaller on that OS's runner;
  - FFmpeg builds for those targets;
  - `tauri.windows.conf.json` / `tauri.linux.conf.json` overlays (MSI/NSIS, AppImage/deb);
  - Authenticode signing;
  - a Windows Job Object (stop uses `taskkill /T` today);
  - drag-out on Windows/Linux (Reveal works there).
- macOS release isn't finished:
  - no Developer ID certificate on this Mac yet, so builds are ad-hoc and un-notarized;
  - no `ci.yml` (tests on push/PR); `release.yml` hasn't built a release on GitHub yet (no key secrets);
  - no MLX backend.
- Third-party notices: only `licenses/FFmpeg.md` ships so far. A full notice file for the bundled Python packages is still to do.
- Quality: no MUSDB18-HQ run yet, so no committed `eval_baseline.json`. On a synthetic test mix, Ultimate's bass (2 dB SDR) trailed 6-stem fast (18 dB): BS-RoFormer SW on the vocal-free instrumental routed the bass to piano. Verify on real music before changing the pipeline.
- Model licences in `presets.yaml` are "Unverified" except Demucs (MIT). Confirm them before distribution.
- `POST /jobs/{id}/export` was added beyond the spec, writing `<track> - <stem>.<ext>` next to the originals.
