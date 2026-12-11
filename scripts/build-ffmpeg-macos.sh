#!/usr/bin/env bash
# Build the FFmpeg that ships inside Auxiox Split for Apple Silicon: LGPL (no --enable-gpl,
# no nonfree), static, audio-only, with exactly what the engine needs.
#   decode: MP3, M4A (AAC/ALAC), FLAC, WAV, AIFF, OGG (Vorbis/Opus/FLAC), CAF, Matroska audio
#   encode: pcm_f32le WAV (decode output) and MP3 via LAME (LGPL)
# Output: src-tauri/binaries/ffmpeg-aarch64-apple-darwin and licenses/FFmpeg.md
# Needs Xcode Command Line Tools only (no pkg-config, nasm or Homebrew).
set -euo pipefail

FFMPEG_VERSION=9.1
FFMPEG_SHA256=1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433
LAME_VERSION=3.100
LAME_SHA256=ddfe36cab873794038ae2c1210557ad34857a4b6bdc515785d1da9e175b1da1e
MIN_MACOS=14.0 # matches the PyTorch wheels and tauri.conf.json minimumSystemVersion

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/src-tauri/binaries"
WORK="$OUT/.build"
PREFIX="$WORK/prefix"
JOBS="$(sysctl -n hw.ncpu)"

[[ "$(uname -m)" == arm64 ]] || { echo "Build this on an Apple Silicon Mac." >&2; exit 1; }

fetch() { # url sha256 file
  local url=$1 sum=$2 file=$3
  curl -fsSL --retry 3 -o "$file" "$url"
  local got
  got="$(shasum -a 256 "$file" | cut -d' ' -f1)"
  if [[ "$got" != "$sum" ]]; then
    echo "Checksum mismatch for $file: expected $sum, got $got" >&2
    rm -f "$file"
    exit 1
  fi
}

rm -rf "$WORK"
mkdir -p "$WORK/src" "$PREFIX"
cd "$WORK/src"
fetch "https://downloads.sourceforge.net/project/lame/lame/$LAME_VERSION/lame-$LAME_VERSION.tar.gz" "$LAME_SHA256" lame.tar.gz
fetch "https://ffmpeg.org/releases/ffmpeg-$FFMPEG_VERSION.tar.xz" "$FFMPEG_SHA256" ffmpeg.tar.xz
tar xzf lame.tar.gz
tar xJf ffmpeg.tar.xz

export CFLAGS="-arch arm64 -mmacosx-version-min=$MIN_MACOS -O2"
export LDFLAGS="-arch arm64 -mmacosx-version-min=$MIN_MACOS"

echo "== LAME $LAME_VERSION"
(
  cd "lame-$LAME_VERSION"
  # lame 3.100 exports a symbol it no longer defines; harmless for a static build, required for shared.
  sed -i '' '/lame_init_old/d' include/libmp3lame.sym
  # NDEBUG: a release build; LAME's debug asserts abort the whole process on odd input (e.g. NaN).
  CFLAGS="$CFLAGS -DNDEBUG" ./configure --prefix="$PREFIX" --host=aarch64-apple-darwin --build=aarch64-apple-darwin \
    --disable-shared --enable-static --disable-frontend --disable-dependency-tracking >/dev/null
  make -j"$JOBS" >/dev/null
  make install >/dev/null
)

echo "== FFmpeg $FFMPEG_VERSION"
CONFIGURE=(
  --prefix="$WORK/ffmpeg-prefix"
  --arch=arm64 --target-os=darwin --cc=clang
  --extra-cflags="-mmacosx-version-min=$MIN_MACOS -I$PREFIX/include"
  --extra-ldflags="-mmacosx-version-min=$MIN_MACOS -L$PREFIX/lib"
  --pkg-config=false
  --enable-static --disable-shared
  --disable-everything --disable-autodetect --disable-network
  --disable-doc --disable-ffplay --disable-ffprobe --disable-debug --disable-avdevice
  --enable-zlib
  --enable-libmp3lame
  --enable-protocol=file,pipe
  --enable-demuxer=mp3,mov,flac,wav,w64,aiff,ogg,aac,caf,matroska,pcm_f32le
  --enable-decoder=mp3float,mp3,aac,alac,flac,vorbis,opus
  --enable-decoder=pcm_s16le,pcm_s16be,pcm_s24le,pcm_s24be,pcm_s32le,pcm_s32be,pcm_f32le,pcm_f32be
  --enable-decoder=pcm_f64le,pcm_f64be,pcm_u8,pcm_s8,pcm_alaw,pcm_mulaw,adpcm_ima_wav,adpcm_ms
  --enable-parser=mpegaudio,aac,flac,vorbis,opus
  --enable-encoder=pcm_f32le,libmp3lame
  --enable-muxer=wav,mp3
  --enable-filter=aresample,aformat,anull,atrim
)
(
  cd "ffmpeg-$FFMPEG_VERSION"
  ./configure "${CONFIGURE[@]}" >"$WORK/configure.log"
  make -j"$JOBS" ffmpeg >/dev/null
  strip -x ffmpeg
  install -m 755 ffmpeg "$OUT/ffmpeg-aarch64-apple-darwin"
)

BIN="$OUT/ffmpeg-aarch64-apple-darwin"
if "$BIN" -hide_banner -buildconf | grep -qE -- '--enable-(gpl|nonfree)'; then
  echo "Refusing: the build is not LGPL." >&2
  exit 1
fi
if otool -L "$BIN" | tail -n +2 | grep -vqE '^\s+/(usr/lib|System/Library)/'; then
  echo "Refusing: links a non-system library:" >&2
  otool -L "$BIN" >&2
  exit 1
fi

mkdir -p "$ROOT/licenses"
cat >"$ROOT/licenses/FFmpeg.md" <<EOF
# FFmpeg and LAME in Auxiox Split

Auxiox Split runs a separate \`ffmpeg\` program (Contents/MacOS/ffmpeg) to decode audio and encode MP3.
It is FFmpeg $FFMPEG_VERSION (https://ffmpeg.org), licensed under the GNU Lesser General Public
License version 2.1 or later, statically linked with LAME $LAME_VERSION (https://lame.sourceforge.io),
also LGPL. It was built without GPL or non-free components.

Source code:
- FFmpeg $FFMPEG_VERSION: https://ffmpeg.org/releases/ffmpeg-$FFMPEG_VERSION.tar.xz (SHA-256 $FFMPEG_SHA256)
- LAME $LAME_VERSION: https://downloads.sourceforge.net/project/lame/lame/$LAME_VERSION/lame-$LAME_VERSION.tar.gz (SHA-256 $LAME_SHA256)

Rebuild it, or a modified version, with \`scripts/build-ffmpeg-macos.sh\` from the Auxiox Split source,
then replace Contents/MacOS/ffmpeg. FFmpeg configure flags:

\`\`\`
$(printf '%s\n' "${CONFIGURE[@]}" | sed "s|$WORK|<build>|g")
\`\`\`

LGPL v2.1 text: https://www.gnu.org/licenses/old-licenses/lgpl-2.1.html
EOF

rm -rf "$WORK"
echo "Built $BIN ($(du -h "$BIN" | cut -f1)), LGPL:"
"$BIN" -hide_banner -L | sed -n '2,3p'
