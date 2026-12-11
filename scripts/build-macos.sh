#!/usr/bin/env bash
# Build Auxiox Split for Apple Silicon Macs: frozen engine + LGPL FFmpeg + Tauri app, signed, in a DMG.
#
#   scripts/build-macos.sh [--skip-smoke] [--reuse-engine]
#
# Output, in release/:
#   Auxiox Split.app, Auxiox-Split_<version>_aarch64.dmg                 the app and its installer
#   Auxiox-Split_<version>_aarch64.app.tar.gz (+ .sig), latest.json   the update, when a signing key is found
#
# --reuse-engine keeps engine/dist from the last build instead of freezing it again (local iteration).
#
# Signing (all optional; the default is an ad-hoc signature, fine for this Mac and for testers who
# use "Open Anyway" in System Settings > Privacy & Security):
#   AUXIOX_SPLIT_SIGN_IDENTITY  "Developer ID Application: Name (TEAMID)" from `security find-identity`
#   AUXIOX_SPLIT_NOTARY_PROFILE a notarytool keychain profile, made once with
#                            `xcrun notarytool store-credentials <profile> --apple-id … --team-id …`
#                            The DMG is then notarized and stapled (needs the identity above).
#
# Updates (tauri-plugin-updater):
#   The app looks for latest.json at https://github.com/<owner>/<repo>/releases/latest/download/,
#   with <owner>/<repo> from AUXIOX_SPLIT_UPDATE_REPO, else GITHUB_REPOSITORY (CI), else the `origin`
#   remote. No GitHub repo, no update checks in this build. AUXIOX_SPLIT_UPDATE_ENDPOINT overrides the
#   whole URL (tests; plain http is then allowed, so never ship such a build).
#   The update is signed with the minisign key whose public half is in tauri.conf.json:
#   TAURI_SIGNING_PRIVATE_KEY (its contents; CI) or TAURI_SIGNING_PRIVATE_KEY_PATH, plus
#   TAURI_SIGNING_PRIVATE_KEY_PASSWORD. Locally they default to ~/.tauri/auxiox-split-updater.key and
#   ~/.tauri/auxiox-split-updater.password. Release notes for latest.json: AUXIOX_SPLIT_RELEASE_NOTES_FILE.
#
# Why not Tauri's own resources/dmg/signing: PyInstaller's output has symlinks (libtorch_cpu among
# them) that Tauri's resource copy would duplicate (+400 MB), and every Mach-O in the engine must be
# signed with hardened runtime before the app itself is. So Tauri builds the bare .app and this script
# assembles, signs and packages it.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TRIPLE=aarch64-apple-darwin
IDENTITY="${AUXIOX_SPLIT_SIGN_IDENTITY:--}"
NOTARY_PROFILE="${AUXIOX_SPLIT_NOTARY_PROFILE:-}"
SKIP_SMOKE=0
REUSE_ENGINE=0
for arg in "$@"; do
  case "$arg" in
    --skip-smoke) SKIP_SMOKE=1 ;;
    --reuse-engine) REUSE_ENGINE=1 ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done

step() { printf '\n== %s\n' "$*"; }
die() { echo "error: $*" >&2; exit 1; }

[[ "$(uname -s)/$(uname -m)" == Darwin/arm64 ]] || die "build this on an Apple Silicon Mac"
export PATH="$HOME/.cargo/bin:$HOME/.local/bin:$PATH"
for tool in uv cargo corepack codesign hdiutil ditto tar python3; do
  command -v "$tool" >/dev/null || die "$tool is not installed"
done
if [[ -n "$NOTARY_PROFILE" && "$IDENTITY" == - ]]; then
  die "notarization needs AUXIOX_SPLIT_SIGN_IDENTITY (a Developer ID Application certificate)"
fi
VERSION="$(sed -nE 's/^ *"version": *"([^"]+)".*/\1/p' "$ROOT/src-tauri/tauri.conf.json" | head -1)"

# Where this build looks for updates, and where the update archive will be downloaded from.
UPDATE_ENDPOINT="${AUXIOX_SPLIT_UPDATE_ENDPOINT:-}"
ASSET_BASE=""
if [[ -n "$UPDATE_ENDPOINT" ]]; then
  ASSET_BASE="${UPDATE_ENDPOINT%/*}"
else
  REPO="${AUXIOX_SPLIT_UPDATE_REPO:-${GITHUB_REPOSITORY:-}}"
  if [[ -z "$REPO" ]]; then
    REMOTE="$(git -C "$ROOT" remote get-url origin 2>/dev/null || true)"
    [[ "$REMOTE" =~ github\.com[:/]([^/]+/[^/]+)$ ]] && REPO="${BASH_REMATCH[1]%.git}"
  fi
  if [[ -n "$REPO" ]]; then
    UPDATE_ENDPOINT="https://github.com/$REPO/releases/latest/download/latest.json"
    ASSET_BASE="https://github.com/$REPO/releases/download/v$VERSION"
  fi
fi
UPDATER_CONFIG='{"plugins":{"updater":{"endpoints":[]}}}'
if [[ -n "$UPDATE_ENDPOINT" ]]; then
  INSECURE=false
  if [[ "$UPDATE_ENDPOINT" == http://* ]]; then
    INSECURE=true
    echo "warning: plain-http update endpoint $UPDATE_ENDPOINT; this build is for testing only" >&2
  fi
  UPDATER_CONFIG="$(python3 -c 'import json,sys; print(json.dumps({"plugins":{"updater":{"endpoints":[sys.argv[1]],"dangerousInsecureTransportProtocol":sys.argv[2]=="true"}}}))' "$UPDATE_ENDPOINT" "$INSECURE")"
fi

# The update signing key: CI passes its contents, locally it's a file outside the repo.
if [[ -z "${TAURI_SIGNING_PRIVATE_KEY:-}" && -z "${TAURI_SIGNING_PRIVATE_KEY_PATH:-}" && -f "$HOME/.tauri/auxiox-split-updater.key" ]]; then
  export TAURI_SIGNING_PRIVATE_KEY_PATH="$HOME/.tauri/auxiox-split-updater.key"
  if [[ -z "${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}" && -f "$HOME/.tauri/auxiox-split-updater.password" ]]; then
    TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$(cat "$HOME/.tauri/auxiox-split-updater.password")"
    export TAURI_SIGNING_PRIVATE_KEY_PASSWORD
  fi
fi
CAN_SIGN_UPDATE=0
[[ -n "${TAURI_SIGNING_PRIVATE_KEY:-}${TAURI_SIGNING_PRIVATE_KEY_PATH:-}" ]] && CAN_SIGN_UPDATE=1
echo "Auxiox Split $VERSION · updates: ${UPDATE_ENDPOINT:-off (no GitHub remote)} · update signing: $([[ $CAN_SIGN_UPDATE == 1 ]] && echo yes || echo 'no key')"

step "FFmpeg (LGPL)"
FFMPEG="$ROOT/src-tauri/binaries/ffmpeg-$TRIPLE"
if [[ ! -x "$FFMPEG" ]] || "$FFMPEG" -hide_banner -buildconf | grep -qE -- '--enable-(gpl|nonfree)'; then
  "$ROOT/scripts/build-ffmpeg-macos.sh"
fi
"$FFMPEG" -hide_banner -version | head -1

ENGINE="$ROOT/engine/dist/auxiox-split-engine"
if [[ $REUSE_ENGINE == 1 && -x "$ENGINE/auxiox-split-engine" ]]; then
  step "Frozen engine: reusing $ENGINE"
else
  step "Frozen engine (PyInstaller)"
  (
    cd "$ROOT/engine"
    uv sync --frozen --group package
    uv run --frozen --group package pyinstaller engine.spec --noconfirm --clean \
      --distpath dist --workpath build/pyinstaller --log-level WARN
  )
fi
[[ -x "$ENGINE/auxiox-split-engine" ]] || die "PyInstaller didn't produce $ENGINE/auxiox-split-engine"

if [[ $SKIP_SMOKE == 0 ]]; then
  step "Smoke test (frozen engine, CPU)"
  (cd "$ROOT/engine" && uv run --frozen python scripts/smoke_frozen.py --ffmpeg "$FFMPEG")
fi

step "Tauri app"
(
  cd "$ROOT"
  # Signing and notarization happen below, after the engine is in place; keep Tauri out of it.
  env -u APPLE_SIGNING_IDENTITY -u APPLE_CERTIFICATE -u APPLE_ID -u APPLE_PASSWORD -u APPLE_TEAM_ID \
    -u APPLE_API_KEY -u APPLE_API_ISSUER -u APPLE_API_KEY_PATH \
    corepack pnpm tauri build --bundles app --target "$TRIPLE" --config "$UPDATER_CONFIG"
)
BUILT_APP="$ROOT/src-tauri/target/$TRIPLE/release/bundle/macos/Auxiox Split.app"
[[ -d "$BUILT_APP" ]] || die "Tauri didn't produce $BUILT_APP"

step "Assemble"
OUT="$ROOT/release"
APP="$OUT/Auxiox Split.app"
# Only this script's own outputs: Finder may be writing .DS_Store into an open release/ window.
mkdir -p "$OUT"
rm -rf "$APP" "$OUT"/Auxiox-Split_*_aarch64.* "$OUT/latest.json"
ditto "$BUILT_APP" "$APP"
ditto "$ENGINE" "$APP/Contents/Resources/auxiox-split-engine" # ditto keeps PyInstaller's symlinks
ditto "$ROOT/licenses" "$APP/Contents/Resources/licenses"
[[ -x "$APP/Contents/MacOS/ffmpeg" ]] || die "ffmpeg is missing from Contents/MacOS"

step "Sign ($([[ $IDENTITY == - ]] && echo ad-hoc || echo "$IDENTITY"))"
SIGN=(codesign --force --sign "$IDENTITY" --options runtime)
[[ "$IDENTITY" != - ]] && SIGN+=(--timestamp)
ENTITLEMENTS="$ROOT/engine/packaging/entitlements.plist"
# Inside out: every engine library, then the engine executable, then the shell's binaries, then the app.
find "$APP/Contents/Resources/auxiox-split-engine" -type f \( -name '*.so' -o -name '*.dylib' \) -print0 |
  xargs -0 -n 16 -P "$(sysctl -n hw.ncpu)" "${SIGN[@]}" >/dev/null 2>&1 ||
  die "signing engine libraries failed"
# Any other Mach-O in the engine (helper executables without an extension).
while IFS= read -r -d '' f; do
  if file -b "$f" | grep -q '^Mach-O' && [[ "$f" != */auxiox-split-engine/auxiox-split-engine ]]; then
    "${SIGN[@]}" "$f" >/dev/null 2>&1 || die "signing $f failed"
  fi
done < <(find "$APP/Contents/Resources/auxiox-split-engine" -type f ! -name '*.so' ! -name '*.dylib' -perm -u+x -print0)
"${SIGN[@]}" --entitlements "$ENTITLEMENTS" "$APP/Contents/Resources/auxiox-split-engine/auxiox-split-engine"
"${SIGN[@]}" "$APP/Contents/MacOS/ffmpeg"
"${SIGN[@]}" "$APP"
codesign --verify --strict --deep "$APP"
echo "signature verified"

step "DMG"
DMG="$OUT/Auxiox-Split_${VERSION}_aarch64.dmg"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
ditto "$APP" "$STAGE/Auxiox Split.app"
ln -s /Applications "$STAGE/Applications"
hdiutil create -quiet -volname "Auxiox Split" -srcfolder "$STAGE" -fs APFS -format ULMO -ov "$DMG"
[[ "$IDENTITY" != - ]] && codesign --force --sign "$IDENTITY" --timestamp "$DMG"

if [[ -n "$NOTARY_PROFILE" ]]; then
  step "Notarize"
  xcrun notarytool submit "$DMG" --keychain-profile "$NOTARY_PROFILE" --wait
  xcrun stapler staple "$DMG"
  spctl --assess --type open --context context:primary-signature -v "$DMG"
  # The DMG's ticket covers the app inside it; staple the app too, since updates ship it bare.
  xcrun stapler staple "$APP"
fi

if [[ $CAN_SIGN_UPDATE == 1 ]]; then
  step "Update archive"
  # The updater unpacks this over the installed app: one top-level Auxiox Split.app, symlinks kept,
  # no AppleDouble or extended-attribute entries.
  TARBALL="$OUT/Auxiox-Split_${VERSION}_aarch64.app.tar.gz"
  COPYFILE_DISABLE=1 tar --no-mac-metadata --no-xattrs -C "$OUT" -czf "$TARBALL" "Auxiox Split.app"
  # --app-version puts the version in the signed comment; the app requires it (requireSignedVersion).
  (cd "$ROOT" && corepack pnpm --silent tauri signer sign --app-version "$VERSION" "$TARBALL" >/dev/null)
  [[ -s "$TARBALL.sig" ]] || die "signing the update archive failed"
  if [[ -n "$ASSET_BASE" ]]; then
    NOTES=""
    [[ -n "${AUXIOX_SPLIT_RELEASE_NOTES_FILE:-}" ]] && NOTES="$(cat "$AUXIOX_SPLIT_RELEASE_NOTES_FILE")"
    python3 - "$OUT/latest.json" "$VERSION" "$ASSET_BASE/$(basename "$TARBALL")" "$TARBALL.sig" "$NOTES" <<'PY'
import datetime, json, sys
out, version, url, sig, notes = sys.argv[1:]
manifest = {
    "version": version,
    "notes": notes.strip() or f"Auxiox Split {version}",
    "pub_date": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "platforms": {"darwin-aarch64": {"signature": open(sig).read().strip(), "url": url}},
}
json.dump(manifest, open(out, "w"), indent=2)
PY
  else
    echo "no GitHub repo known: skipped latest.json (the archive and its signature are in $OUT)"
  fi
fi

step "Done"
echo "app: $APP ($(du -sh "$APP" | cut -f1) installed)"
echo "dmg: $DMG ($(du -sh "$DMG" | cut -f1))"
[[ -n "${TARBALL:-}" ]] && echo "update: $TARBALL ($(du -sh "$TARBALL" | cut -f1))${ASSET_BASE:+ + latest.json}"
[[ "$IDENTITY" == - ]] && echo "Ad-hoc signed: other Macs need System Settings > Privacy & Security > Open Anyway."
exit 0
