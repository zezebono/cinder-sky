#!/bin/sh
# Rebuild the WebGPU cloud atlas. Optional --preview writes a diagnostic image.
set -eu
cd "$(dirname "$0")/../.."
mkdir -p .tools/skyweb web/public/sky
tmp=.tools/skyweb/volume
clang++ -Wall -Wextra -Werror -O3 -ffast-math -std=c++17 web/atmos/volume.cpp -o "$tmp"
if [ "${1:-}" = --preview ]; then
  "$tmp" "$tmp.ppm" "$tmp-check.ppm"
  ffmpeg -loglevel error -y -i "$tmp-check.ppm" -frames:v 1 -update 1 "$tmp-check.png"
else
  "$tmp" "$tmp.ppm"
fi
ffmpeg -loglevel error -y -i "$tmp.ppm" -pix_fmt rgb24 -frames:v 1 -update 1 "$tmp.png"
mv "$tmp.png" web/public/sky/volume.png
