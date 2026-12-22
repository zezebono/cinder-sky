# Editing Cinder Sky aircraft

The game loads the [browser models](../public/models/) directly. To edit the aircraft in Blender, rebuild the scenes from the mesh data and 4K textures in this repository. You can do this without Godot or any additional model downloads.

| Aircraft | Input mesh | Blender scene | Mesh objects | Exported triangles |
| --- | --- | --- | ---: | ---: |
| F-22 | [f22.dat](base/f22.dat) | `F22.blend` | 43 | 251,522 |
| Su-57 | [su.dat](base/su.dat) | `Su57.blend` | 46 | 245,154 |

## Rebuild and verify

Run the commands from the repository root. The workflow has been tested with Blender 4.5.9 LTS, Python 3.12 and Pillow 12.3.0. If `blender` is missing from your `PATH`, use its absolute path.

**The build overwrites the Blender scenes and GLBs listed here.** Save any manual edits under a different name first.

```sh
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python web/model/build.py
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python web/model/check.py
```

- [build.py](build.py) saves both editable scenes in `web/model/` and exports `f22.glb` and `su57.glb` to `web/public/models/`. To rebuild a single aircraft, append `-- f22` or `-- su57` to the first command.
- [check.py](check.py) opens both scenes, compares fuselage and canopy vertices against the GLBs, and checks UVs, contact shading and embedded textures. Build both scenes before running it for the first time.
- Generated `.blend` files may contain local paths. Share your changes through the generation scripts, input meshes and browser assets.

### Update the compact models

After editing a GLB, run

```sh
uv run web/model/pack.py
```

Alternatively, use `python3 web/model/pack.py` in a Python 3.10 or newer environment with Pillow installed.

[pack.py](pack.py) extracts the original 4K textures from both GLBs, reduces the texture resolution in a copy of each model, and compresses those copies with gzip to create `f22.bin` and `su57.bin`. It verifies that vertex and index data remain unchanged. The browser loads the compact models first and switches to the 4K textures once flight is available. Update the GLBs, compact models and textures together.

## Where to make changes

- **Airframe and control surfaces.** Start with [build.py](build.py) and [base/](base/). The fuselage uses a quad mesh. The eight control surfaces across both sides are separate objects in their neutral positions. The game animates them in flight. The nose points along +Y in Blender and −Z in the browser.
- **Canopy and interior.** [build.py](build.py) and [sculpt.py](sculpt.py) create the canopy. The latter also builds the externally visible seat and pilot, aft metal details and contact shading.
- **Paint and materials.** [finish.py](finish.py) reads `web/public/models/` and gives priority to matching files in `web/model/maps/`. The `*-paint.jpg` maps hold color, `*-finish.png` packs roughness into green and metalness into blue, and `*-slope.png` holds tangent-space normals.
- **Manual export.** Use glTF 2.0 in GLB format. Enable +Y Up, Normals, UVs and Materials, and set Vertex Colors to Active. Keep mesh and material names intact so damage and control surfaces work in the game.

### Optional asset generation

To regenerate the liveries, install NumPy, OpenCV and Pillow, then run `python3 web/model/livery.py`. The script writes to `web/model/maps/`. Run `python3 web/model/livery.py f22` to rebuild only the F-22 livery, including the CINDER SKY tail marking.

The original stencils use DIN Alternate Bold on macOS. To use another bold TrueType font, set `CINDER_SKY_FONT` to its file path. If this variable is empty, the script checks the legacy `RAINLINE_FONT` setting. Fonts are not bundled.

After changing the canopy, follow the commands in [fragments.py](fragments.py) to regenerate the glass fragments. Only this step requires [Physika 0.2.0](https://github.com/voyager-so/physika). The generated [fragments.js](../public/src/fragments.js) contains triangle coordinates for ten pieces cut from each aircraft's canopy.

## Input mesh format

The [base/](base/) files each contain 13 surfaces extracted from an early version of the aircraft. Read the following little-endian records in sequence until the end of each file.

1. Name length in bytes (`uint32`), followed by the UTF-8 name.
2. Vertex, index and color counts (three `uint32` values).
3. Vertex positions followed by normals (three `float32` values per vertex in each array).
4. Triangle indices (`int32`), then optional vertex colors (four `float32` values per color).
