#!/bin/sh
# Bake only the high-altitude ocean panorama. Scene 5 in panorama.cpp.
set -eu
cd "$(dirname "$0")/../.."
mkdir -p .tools/skyweb web/public/sky
tmp=.tools/skyweb/marine
clang++ -Wall -Wextra -Werror -O3 -ffast-math -std=c++17 web/atmos/panorama.cpp -o "$tmp"
"$tmp" 5 8192 "$tmp.ppm"
ffmpeg -loglevel error -y -i "$tmp.ppm" -q:v 1 -pix_fmt yuvj444p -frames:v 1 -update 1 "$tmp.jpg"
mv "$tmp.jpg" web/public/sky/marine.jpg
ffmpeg -loglevel error -y -i web/public/sky/marine.jpg -vf 'crop=1760:1120:1168:1750,scale=224:142' -q:v 2 -frames:v 1 -update 1 web/public/sky/thumb-5.jpg
