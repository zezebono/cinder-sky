#!/bin/sh
# Bake the periodic 96-cubed cloud-detail data as a lossless 8x12 atlas.
set -eu
cd "$(dirname "$0")/../.."
mkdir -p .tools/skyweb web/public/sky
tmp=.tools/skyweb/erosion
clang++ -std=c++17 -Wall -Wextra -Werror -O3 web/atmos/erosion.cpp -o "$tmp"
"$tmp" "$tmp.ppm"
ffmpeg -loglevel error -y -i "$tmp.ppm" -pix_fmt rgb24 -frames:v 1 -update 1 "$tmp.png"
mv "$tmp.png" web/public/sky/erosion.png
