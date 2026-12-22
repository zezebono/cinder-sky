#!/bin/sh
# Recreate the browser's sky textures from this project's volumetric data.
# Run web/atmos/bake.sh [0..4] from any working directory.
set -eu
cd "$(dirname "$0")/../.."
mkdir -p web/public/sky .tools/skyweb
tmp=.tools/skyweb
clang++ -Wall -Wextra -Werror -O3 -ffast-math -std=c++17 web/atmos/panorama.cpp -o "$tmp/panorama"
if [ "$#" = 0 ]; then set -- 0 1 2 3 4; fi
for n do
   printf "Rendering sky %s\n" "$n"
   "$tmp/panorama" "$n" 4096 "$tmp/sky.ppm"
   ffmpeg -loglevel error -y -i "$tmp/sky.ppm" -q:v 1 -pix_fmt yuvj444p -frames:v 1 -update 1 "$tmp/bake.jpg"
   mv "$tmp/bake.jpg" "web/public/sky/$n.jpg"
done
"$tmp/panorama" "$tmp/veil.rgba"
ffmpeg -loglevel error -y -f rawvideo -video_size 1024x1024 -pixel_format rgba -i "$tmp/veil.rgba" -frames:v 1 -update 1 "$tmp/veil.png"
mv "$tmp/veil.png" web/public/sky/veil.png
