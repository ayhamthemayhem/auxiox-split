# FFmpeg and LAME in Auxiox Split

Auxiox Split runs a separate `ffmpeg` program (Contents/MacOS/ffmpeg) to decode audio and encode MP3.
It is FFmpeg 9.1 (https://ffmpeg.org), licensed under the GNU Lesser General Public
License version 2.1 or later, statically linked with LAME 3.100 (https://lame.sourceforge.io),
also LGPL. It was built without GPL or non-free components.

Source code:
- FFmpeg 9.1: https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz (SHA-256 1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433)
- LAME 3.100: https://downloads.sourceforge.net/project/lame/lame/3.100/lame-3.100.tar.gz (SHA-256 ddfe36cab873794038ae2c1210557ad34857a4b6bdc515785d1da9e175b1da1e)

Rebuild it, or a modified version, with `scripts/build-ffmpeg-macos.sh` from the Auxiox Split source,
then replace Contents/MacOS/ffmpeg. FFmpeg configure flags:

```
--prefix=<build>/ffmpeg-prefix
--arch=arm64
--target-os=darwin
--cc=clang
--extra-cflags=-mmacosx-version-min=14.0 -I<build>/prefix/include
--extra-ldflags=-mmacosx-version-min=14.0 -L<build>/prefix/lib
--pkg-config=false
--enable-static
--disable-shared
--disable-everything
--disable-autodetect
--disable-network
--disable-doc
--disable-ffplay
--disable-ffprobe
--disable-debug
--disable-avdevice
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
```

LGPL v2.1 text: https://www.gnu.org/licenses/old-licenses/lgpl-2.1.html
