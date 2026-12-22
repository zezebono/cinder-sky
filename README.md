# Cinder Sky

[Play in your browser](https://playcindersky.com/) · [Watch a 16-second flight](https://playcindersky.com/flight.mp4) · [Open the replay studio](https://playcindersky.com/?studio&replay=R05&t=4.25) · [MIT license](LICENSE)

Fly an F-22 or a Su-57 through mountain passes, challenge an AI pilot, or join a 1v1, 2v2 or 3v3 online match. Cinder Sky is an independent arcade air combat game inspired by the Ace Combat series. It runs in a desktop browser using Three.js with WebGPU and a WebGL 2 fallback.

![Cinder Sky over the mountain lake](web/public/alpine/lake.jpg)

## Your first flight

The [hosted game](https://playcindersky.com/) opens on the **AI Duel** screen. Press **Enter** to fly the F-22 against a Su-57 or **G** to swap aircraft. Choose **Public Match** or **Invite Friend** to play online.

For [free flight](https://playcindersky.com/?fly), select **Hangar** and press **Space**. Press **S** to raise the nose, **W** to lower it and **A** or **D** to bank. Press **9** to return to the duel menu.

### Language and sound

Start in [English](https://playcindersky.com/?lang=en) or [Korean](https://playcindersky.com/?lang=ko). On a first visit without a language link, Korean browsers open the game in Korean and all other browsers use English. Switch languages from the toolbar or press **H** to open **Controls**. Your browser remembers your settings.

Press **M** to toggle game audio. Radio voices follow the interface language by default. In **Controls**, choose **Radio voice** to listen in either language or turn voices off. **Radio subtitles** follow the interface language, so you can fly with English voices and Korean captions. **Test radio** plays a short exchange between the tower and pilot. The game downloads only the selected voice recording when you enable audio or run the test.

## Run locally

Python 3.9 or newer is enough for free flight, AI combat and replays. The game ships with its aircraft, terrain, audio and browser libraries.

```sh
git clone https://github.com/zezebono/cinder-sky.git
cd cinder-sky
python3 web/serve.py --port 8080
```

The local server starts in the [hangar](http://127.0.0.1:8080/). Press **G** to choose your aircraft and **Space** to fly. You can also [prepare an AI duel](http://127.0.0.1:8080/?match&jet=f22) or [run a local multiplayer server](#local-multiplayer).

## Controls

| Action | Keys |
| --- | --- |
| Switch aircraft in the hangar · Start or end free flight | **G** · **Space** |
| Open combat menu · Confirm | **9** · **Enter** |
| Pitch up or down · Bank left or right | **S / W** · **A / D** |
| Accelerate · Brake | **Shift** · **E** |
| Change view · Cockpit | **V** · **I** |
| Switch missile type · Fire missile · Fire cannon | **Q** · **J** · **X** |
| Release flares · Change radar range | **Z** · **T** |
| Toggle lock-on practice · Restart | **Y** · **L** |
| Controls · Sound · Screenshot | **H** · **M** · **P** |

## Local multiplayer

Install Node.js 24.15 or newer and npm alongside Python. From the repository root, run

```sh
npm ci
npm run dev:online
```

Open [the local game](http://127.0.0.1:8787/?match) in one browser window. Choose the option to invite a friend, then open the invitation link in a second window. Both pilots must confirm. Public matchmaking and team rooms also run locally, isolated from the hosted game.

## Build and test

```sh
npm run verify:vendor
npm test
npm run test:online
npm run build
```

The vendor check works offline. The test suite uses Chrome for browser capture. The online tests use Miniflare and local WebSockets. The build writes a static site to `dist/`. Serve that directory at the root of an HTTPS site for WebGPU.

For multiplayer on your own Cloudflare account, build the site and generate a Wrangler configuration with a unique Worker name.

```sh
python3 web/hosting/worker_config.py --name cinder-sky > wrangler.jsonc
```

Deploy from the project root with your authenticated Wrangler CLI. Regenerate the configuration after changing [the room server](web/hosting/online.mjs) so the health endpoint reports the correct version.

## Explore the project

- [Flight, rendering, cockpit instruments and combat](web/public/src/) run in the browser.
- The [aircraft editing guide](web/model/README.md) explains how to recreate both Blender scenes from the included meshes and textures.
- [Mountain terrain](web/alpine/bake.py) and [atmosphere tools](web/atmos/) generate the landscape and clouds.
- The [replay and graphics testing guide](web/qa/README.md) covers reproducible camera positions, appearance checks and performance measurements.

## License

The original project code and assets are available under the [MIT license](LICENSE). See [third-party notices and credits](THIRD_PARTY.md) for library licenses and acknowledgements.
