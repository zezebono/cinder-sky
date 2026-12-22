# Credits and third-party notices

Cinder Sky's original code and assets are released under the [MIT license](LICENSE). The following projects retain their own copyright notices and license terms. Keep these notices when redistributing the corresponding files.

| Project | Use | License and copyright |
| --- | --- | --- |
| [Three.js](https://github.com/mrdoob/three.js/tree/r188) 0.188.0 | WebGPU and WebGL 2 rendering, materials and glTF loading | [MIT](web/public/vendor/LICENSE) © 2010–2026 three.js authors |
| [JoltPhysics.js](https://github.com/jrouwe/JoltPhysics.js) 1.1.2 | WebAssembly rigid bodies for crash debris | [MIT](web/public/vendor/jolt-LICENSE.txt) © 2022–2024 Jorrit Rouwe |
| [FireyJS](https://github.com/maxliebscher/FireyJS/tree/93a4c301167d8f60d8373032b76059d18e4183ad) 0.2.0 | Exhaust and fire effects with a [local patch](web/qa/firey-exhaust.patch) | [MIT](web/public/vendor/firey/LICENSE.txt) © 2026 Max Liebscher and FireyJS contributors |
| [Tailfin](https://github.com/felixpy/tailfin) | Sky and terrain rendering reference | [MIT](web/public/jeju/TAILFIN-LICENSE.txt) © 2026 Felix Yang |

[Library versions and checksums](web/qa/libraries.json) describe the vendored browser modules. Development packages are listed in [package-lock.json](package-lock.json) and keep their respective licenses.

The mountains and lake are procedurally generated. [Sierra Water](https://patch.gg/rehan/sierra-water) inspired the look of the water and forests. [Blender](https://www.blender.org/) and [Physika](https://github.com/voyager-so/physika) are optional external tools for editing aircraft and generating canopy fragments.

The 38 radio calls are AI-generated with [Supertonic 3](https://huggingface.co/Supertone/supertonic-3) using the M2 and F4 voice styles. The [audio generator](tools/radio.py) renders the English and Korean recordings offline. The model weights and voice styles are external build inputs and are not included in the game.

Cinder Sky is an independent project inspired by the Ace Combat series. Names and marks belong to their respective owners. No affiliation or endorsement is implied.
