# Cinder Sky

[Play in your browser](https://rainline-jeju.rainline-lab.workers.dev/) · [Watch a 16-second flight](https://rainline-jeju.rainline-lab.workers.dev/flight.mp4) · [Open the replay studio](https://rainline-jeju.rainline-lab.workers.dev/?studio&replay=R05&t=4.25) · [MIT license](LICENSE)

Fly an F-22 or a Su-57 through mountain passes, challenge an AI pilot, or join a 1v1, 2v2 or 3v3 online match. Cinder Sky is an independent arcade air combat game inspired by the Ace Combat series. It runs in a desktop browser using Three.js with WebGPU and a WebGL 2 fallback.

![Cinder Sky over the mountain lake](web/public/alpine/lake.jpg)

## 처음 비행하기

[게임을 열면](https://rainline-jeju.rainline-lab.workers.dev/) 자유 비행으로 시작합니다. **S**로 기수를 올리고 **W**로 내리세요. **A**나 **D**로 기체를 기울이세요. **9**를 누르면 AI 교전, 친구 초대, 공개 매칭을 선택할 수 있습니다. 조작법은 **H**, 소리는 **M**으로 켤 수 있습니다.

내 컴퓨터에서 실행하려면 아래 명령을 사용하세요. 로컬에서는 격납고에서 시작합니다. **G**로 기종을 고르고 **Space**로 출발하세요. 온라인 대전을 로컬에서 시험하려면 아래의 [서버 실행 방법](#local-multiplayer)을 참고하세요.

## Run locally

Python 3.9 or newer is enough for free flight, AI combat and replays. The game ships with its aircraft, terrain, audio and browser libraries.

```sh
git clone https://github.com/zezebono/cinder-sky.git
cd cinder-sky
python3 web/serve.py --port 8080
```

Open the [hangar](http://127.0.0.1:8080/) or [prepare an AI duel](http://127.0.0.1:8080/?match&jet=f22). The interface is in Korean. The hosted game starts in flight. The local server starts in the hangar.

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

Open [the local game](http://127.0.0.1:8787/?match) in two browser windows. Choose **친구 초대** in the first window and open its invitation link in the second. Both pilots must confirm. Public matchmaking and team rooms also run locally, isolated from the hosted game.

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
- [Aircraft editing guide · 기체 편집](web/model/README.md) explains how to recreate both Blender scenes from the included meshes and textures.
- [Mountain terrain](web/alpine/bake.py) and [atmosphere tools](web/atmos/) generate the landscape and clouds.
- [Replay and graphics testing · 장면별 검증](web/qa/README.md) covers reproducible camera positions, appearance checks and performance measurements.

## License

The original project code and assets are available under the [MIT license](LICENSE). See [third-party notices and credits](THIRD_PARTY.md) for library licenses and acknowledgements.
