#!/usr/bin/env bash
# Set one version everywhere it lives: the app (package.json, tauri.conf.json, Cargo.toml + lock)
# and the engine (pyproject.toml, __version__, uv.lock). The updater compares this version.
#
#   scripts/bump-version.sh 0.1.1
#
# Then commit, tag and push; the tag starts the release workflow:
#   git commit -am "Auxiox Split 0.1.1"
#   git tag -a v0.1.1 -m "What changed, one line per item (shown in the update prompt)"
#   git push --follow-tags
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NEW="${1:-}"
[[ "$NEW" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]] || { echo "usage: $0 X.Y.Z[-pre]" >&2; exit 2; }
export PATH="$HOME/.cargo/bin:$HOME/.local/bin:$PATH"

# First "version" key / line only, so dependency versions are never touched.
sed -i '' -E "1,/\"version\": *\"[^\"]*\"/ s/(\"version\": *\")[^\"]*\"/\1$NEW\"/" "$ROOT/package.json"
sed -i '' -E "1,/\"version\": *\"[^\"]*\"/ s/(\"version\": *\")[^\"]*\"/\1$NEW\"/" "$ROOT/src-tauri/tauri.conf.json"
sed -i '' -E "1,/^version *= *\"[^\"]*\"/ s/^(version *= *\")[^\"]*\"/\1$NEW\"/" "$ROOT/src-tauri/Cargo.toml"
sed -i '' -E "1,/^version *= *\"[^\"]*\"/ s/^(version *= *\")[^\"]*\"/\1$NEW\"/" "$ROOT/engine/pyproject.toml"
sed -i '' -E "s/^__version__ = \"[^\"]*\"/__version__ = \"$NEW\"/" "$ROOT/engine/auxiox_split_engine/__init__.py"

(cd "$ROOT/src-tauri" && cargo update --workspace --offline --quiet)
(cd "$ROOT/engine" && uv lock --offline --quiet)

check() { grep -q "$2" "$ROOT/$1" || { echo "error: $1 doesn't show $NEW" >&2; exit 1; }; }
check package.json "\"version\": \"$NEW\""
check src-tauri/tauri.conf.json "\"version\": \"$NEW\""
check src-tauri/Cargo.toml "^version = \"$NEW\""
check engine/pyproject.toml "^version = \"$NEW\""
check engine/auxiox_split_engine/__init__.py "__version__ = \"$NEW\""
echo "Auxiox Split is now $NEW. Commit, then: git tag -a v$NEW -m \"<release notes>\" && git push --follow-tags"
