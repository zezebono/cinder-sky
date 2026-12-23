# Cinder Sky Studio

[High-speed turn](https://playcindersky.com/?studio&replay=R05&t=4.25) · [Cockpit combat](https://playcindersky.com/?studio&replay=R09) · [Su-57 materials](https://playcindersky.com/?studio&replay=R05&jet=su57&pass=material)

## Airframe distance fields

Run `node tools/bake_airframe_sdf.mjs` after editing either exterior mesh.
The two gzip streams store a narrow signed distance band in jet-local metres
at 10 cm intervals. WebGPU refines one R8 volume for the active aircraft.
The surface is a rest-pose approximation. Turn vapor and the transonic
collar use it for clearance, and lighting levels 3–5 use it for local
occlusion. The renderer falls back to analytic vapor and the original
lighting while the field is unavailable or the airframe is damaged.
Use `&sdf=0` to isolate these effects. This switch leaves the separate
cut-edge shader and the dynamic wreck capsules in place.

For a local release served on port 8787, measure both aircraft in four
scenes with the following command.

```sh
node web/qa/check_sdf_perf.cjs http://127.0.0.1:8787/ /tmp/cinder-frames.json 3
```

Use a fresh page per scene. Compare releases on the same machine without
capturing video concurrently. The test waits for each WebGPU submission
to finish. Its FPS includes simulation and queue synchronization and can
exceed the display refresh rate. The resource counter measures requested
texture and non-staging buffer bytes up to explicit destruction. The
driver, swapchain, pipelines and garbage collection affect physical usage.

## Reproduce a scene

Choose a scene and aircraft, then play and pause at the point you want to inspect. Focus the timeline and press an arrow key to move one simulation tick (1/60 s). Seeking backward may take a few seconds because the game resets the renderer and physics, then simulates from the start. Share the paused URL to reproduce the aircraft, time, seed, lighting, render pass and HUD on the same build.

| Scene | What to inspect |
| --- | --- |
| R01 · Sunset cruise | Aircraft silhouette and canopy reflections |
| R02 · Cloud crossing | Visibility at 2, 4.65 and 7 seconds |
| R03 · Lake flyby | Low-altitude parallax and terrain edges |
| R04 · Afterburner | Thrust changes and exhaust flames |
| R05 · High-speed turn | Flaps, aircraft surfaces and camera inertia |
| R06 · Cobra and loop | Double tap, sustained pull and loop entry |
| R07 · Missile and flares | Missile path, decoys and airburst |
| R08 · Gun hit and crash | Gun damage, structural failure, debris and frame stalls |
| R09 · Cockpit combat | Instruments, HUD, target position and flares |
| R10 · Online merge | Remote aircraft interpolation and missile paths |

Use **Wire** to inspect mesh topology, **Clay** for shape and **Material** for surfaces under neutral light. **Final** shows the environment, effects and selected HUD. The HUD defaults to on for R09 and R10 only. When there is no aircraft or wreckage left to inspect, the studio shows the final scene. **Full size** opens a new window with the controls hidden.

**Save take** exports JSON with the initial state, inputs, camera path through the current tick, events, sound cues and simulated network traffic. Replay uses the input schedule in [scenarios.js](../public/src/scenarios.js). Studio does not record live matches or audio. R10 simulates another pilot locally with three ticks (50 ms) of one-way network latency. Test real invitations and disconnects separately using [local multiplayer](../../README.md#local-multiplayer).

## Compare browser lighting

Compare [sunset at G0](https://playcindersky.com/?studio&replay=R01&lighting=0) with [sunset at G5](https://playcindersky.com/?studio&replay=R01&lighting=5), or change the lighting stage in the toolbar. Switching stages reloads the scene at the same time in the final pass. In the game URL, use `lighting=0` through `lighting=5`. Each stage includes all earlier effects.

| Stage | Effect | Where to look |
| --- | --- | --- |
| G0 | Base lighting | Reference for the same scene |
| G1 | Ground-truth ambient occlusion and sun contact shadows from nearby depth samples | R05 wing roots and R09 instrument bezels |
| G2 | Canopy and airframe reflections from terrain color and depth | R03 low over the lake |
| G3 | Single-bounce indirect light and explosion lighting | R09 instruments and R08 just after impact |
| G4 | Rays from the aircraft toward off-screen terrain and water | R01 sunset and R03 low turn |
| G5 | Temporal reconstruction of terrain reflections from 128×64 to 256×128 using previous positions | R03 reflection shimmer and bright trails in motion |

WebGPU defaults to G5. WebGL 2 supports up to G3. Test the fallback with `?gpu=gl&studio&replay=R05`. G4 and G5 trace terrain reflections only when rendering the aircraft exterior. G5 preserves the original resolution of the main view and HUD. Pausing or seeking resets the accumulated history. Inspect changes over time during playback and the five-second benchmark.

To compare stages on one build, add `--lighting 0` and `--lighting 5` to separate capture runs. Choose **Overlay** in the report to see the baseline on the left of the slider and the current image on the right.

## Compare builds

Run all commands from the repository root with Node.js 24.15 or newer, Chrome and `playwright-core`. Use `npm ci` to install the project dependencies. The tools can also find Playwright in the project's local Python environment. Start the candidate build on port 8787 with [the multiplayer server](../../README.md#local-multiplayer). These examples compare it with the hosted version. Use a fresh output directory for each run.

```sh
node --test web/alpine/check_*.mjs web/qa/check.cjs
node web/qa/check_studio.cjs http://127.0.0.1:8787/
node web/qa/check_language.cjs http://127.0.0.1:8787/
node web/qa/capture.cjs --url https://playcindersky.com/ --scenes all --size 1280x720 --repeat 2 --bench 5 --out results/base
node web/qa/capture.cjs --url http://127.0.0.1:8787/ --scenes all --size 1280x720 --bench 5 --baseline results/base --out results/change
node web/qa/capture.cjs --url http://127.0.0.1:8787/ --scenes R05,R08,R09 --jet su57 --passes all --repeat 2 --out results/finish
node web/qa/capture.cjs --help
```

1. Start with the scenes affected by the change. For clouds, try `--scenes R02 --times 2,4.65,7`. The default selection covers six scenes. Use `--bench-only --bench 5` to measure performance without capturing stills.
2. Review images and measurements in the output folder's `index.html`. Check inputs, camera, impacts and cue timing in `results.json`. The default check fails if more than 1% of pixels differ by over 12/255 in any color channel, or if events, flight state or camera change. Review intentional visual changes before updating the baseline.
3. Benchmark the final pass from time zero after warm-up. A check fails if the p50, p95 or p99 browser frame interval rises by more than 15% and by more than 1 ms. Inspect frames over 50 ms separately. Use the same machine, resolution, renderer and display refresh rate. Pause other intensive work.
4. Record the scene, time, aircraft and evidence for each issue. Listen to the sound and check the controls in the game. Repeat the same checks after a fix. Keep reports and raw recordings out of the deployed site.

## Check first-hit rendering

With the local server running, use `node web/qa/check_damage.cjs http://127.0.0.1:8787/`. It steps across the first cannon hit and ground contact for both jets in R08 and the missile hit in R09. It checks that the contacts still occur and counts new WebGPU render pipelines or WebGL 2 program links on those frames. Use the regular benchmark to measure frame intervals and startup costs separately.

## Check projectiles behind terrain

Run `node web/qa/check_tracers.cjs http://127.0.0.1:8787/` against the local server. Chrome renders two remote tracers against known terrain distances in WebGPU and WebGL 2. Check that the nearer tracer stays visible when the ridge blocks only the distant one, and both return when the sightline clears. Run `node --test web/alpine/check_gunCrest.mjs` separately to check physical impacts.

The same browser test covers an incoming missile, the outgoing glint, both smoke trails after the missiles disappear, two types of flares and an airburst. It changes the foreground distance on half the screen, then the entire screen, and finally restores the original view. Only covered pixels should disappear. The missile warning and live decoys must stay active under cover. The airburst smoke should expire even when hidden.

## Update browser libraries

Run `python3 web/qa/libraries.py` to verify the installed Three.js and Jolt Physics files and compare them with the latest stable npm releases. Add `--offline` for local checks only. When adding a library, update the file list in [libraries.py](libraries.py) and the versions and checksums in [libraries.json](libraries.json).

1. Run `python3 web/qa/libraries.py --stage "${TMPDIR:-/tmp}/cinder-sky-$(date +%s)"`. The tool checks the package archive's SHA-512 digest, name and version, then reads only the required files. It creates a directory only if there is an npm update. Investigate local checksum differences before proceeding.
2. In a separate working copy, merge the staged `vendor/` files into `web/public/vendor/` and copy the staged `libraries.json` to `web/qa/`. Keep the Three.js loaders, utilities, WebGPU, TSL and node modules at the same revision. Review the deployment allowlist if the module structure changes. Use the single-threaded Jolt build with embedded WebAssembly and update the version comment in [fall.js](../public/src/fall.js).
3. Run the offline checks, [compare builds](#compare-builds), test both jets with WebGPU and WebGL 2, and run the [local multiplayer tests](../../README.md#build-and-test). If measurements vary widely, alternate builds under identical conditions. Keep the test thresholds fixed while investigating.
4. Apply only verified changes. Compare the tested build with the release candidate. If you find unrelated changes or a regression, keep the last working deployment and report the differences. Verify the live version and gameplay after deployment.

### FireyJS and afterburners

The checker reads the [FireyJS](https://github.com/maxliebscher/FireyJS) upstream version and verifies the installed modules and patch. For FireyJS, `--stage` reports available updates only. To update, check out a stable upstream commit in a separate copy and apply the [F-22 nozzle patch](firey-exhaust.patch) with `git apply`. Copy `src/fire.js` and its dependencies into `web/public/vendor/firey/` and preserve the original `LICENSE` as `LICENSE.txt`. Record the source, version, pre- and post-patch `digest()` values using the installed paths, and the patch SHA-256 in `libraries.json`.

FireyJS 0.2.0 declares Three.js support for `>=0.185.1 <0.188`. For r188 and later, check R04 on both jets with WebGPU and WebGL 2. The patch gives the F-22 a flat exhaust profile and adjusts the sampling budget and bounds for both jets. Run `node --test web/alpine/check_afterburner.mjs` to check each profile and throttle release.

In R04, acceleration starts at 0.27 s and ends at 8 s. Watch for a stall on the first throttle input and check the afterglow at 10 s. Measure 1080p close-ups separately because the flame covers more pixels than in chase view.

### Airborne fire

Airborne flames share FireyJS's `acquireFlow` and `palettes.flame`. Check explosion decay, individual engine fires, aircraft recovery and multiplayer relaying with

```sh
node --test web/alpine/check_airfire.mjs web/alpine/check_afterburner.mjs web/alpine/check_netFlight.mjs
```

The [airborne impact tool](airfire.cjs) replays simulated packets in a local R10 session. Two cannon rounds strike the aircraft surface at 0.50 and 0.65 s. A missile strikes the fuselage at 3.00 s. The tool modifies the local browser session only. For these examples and the ground checks below, run `python3 web/serve.py --port 8080` in a separate terminal.

```sh
node web/qa/airfire.cjs http://127.0.0.1:8080/ "${TMPDIR:-/tmp}/f3-stills" stills
node web/qa/airfire.cjs http://127.0.0.1:8080/ "${TMPDIR:-/tmp}/f3-gl" stills both gl
node web/qa/airfire.cjs http://127.0.0.1:8080/ "${TMPDIR:-/tmp}/f3-bench" bench
```

Use `film` for six seconds at 30 frames per second or `slow` for all 48 simulation frames around the direct hit. Check that `samples` match across both builds' JSON files. Use separate output directories for each mode and benchmark independently of capture.

### Ground fire

The [ground impact tool](groundfire.cjs) uses R08's flight inputs, collision and wreck camera. The examples below cover both aircraft from 2.1 to 11.1 seconds, with the first ground impact around 2.6 seconds. Use separate ports and output directories when comparing builds.

```sh
node web/qa/groundfire.cjs http://127.0.0.1:8080/ "${TMPDIR:-/tmp}/f4-film" film both auto 126 540 2
node web/qa/groundfire.cjs http://127.0.0.1:8080/ "${TMPDIR:-/tmp}/f4-bench" bench both auto 126 540
node web/qa/groundfire.cjs http://127.0.0.1:8080/ "${TMPDIR:-/tmp}/f4-gl" stills both gl 180 480 60
```

Compare `groundHit`, `samples` and `fires` across builds for consistent impact position, timing and wreck motion. Run `bench` on its own. It records browser frame intervals in `frameMs` without saving frames. Review both the full run, including the long frames immediately after impact, and the steady fire from four seconds into the measurement.
