# Cinder Sky

[Play in your browser](https://playcindersky.com/) · [Watch a 16-second flight](https://playcindersky.com/flight.mp4) · [Open the replay studio](https://playcindersky.com/?studio&replay=R05&t=4.25) · [MIT license](LICENSE)

Fly an F-22 or a Su-57 through mountain passes, challenge an AI pilot, or join a 1v1, 2v2 or 3v3 online match. Cinder Sky is an independent arcade air combat game inspired by the Ace Combat series. It runs in a desktop browser using Three.js with WebGPU and a WebGL 2 fallback.

![Cinder Sky over the mountain lake](web/public/alpine/lake.jpg)

## Your first flight

The [hosted game](https://playcindersky.com/) opens on the **AI Duel** screen. Press **Enter** to fly the F-22 against a Su-57 or **G** to swap aircraft. Choose **Public Match** or **Invite Friend** to play online.

For [free flight](https://playcindersky.com/?fly), select **Hangar** and press **Space**. Press **S** to raise the nose, **W** to lower it and **A** or **D** to bank. Press **9** to return to the duel menu.

### Gamepad

Connect a USB or Bluetooth controller that the browser recognizes with a standard layout. Focus the game, press a button and release it. Center both sticks and release both triggers. Select the gamepad icon or click the left stick (**L3**) to see the button map. **Controls → Gamepad** shows connection status, dead zone, sensitivity and pitch inversion.

**Switch Pro** uses the letters printed on the controller. Press **X** for flares, **Y** for maneuvers, **A** to confirm and **B** to go back or change missiles. **L / R** fire the cannon and missiles. **ZL / ZR** brake and boost. Use **−** to change views and **+** for Start. To pull a Cobra, hold **ZL** and double-tap **Y**.

Auto mode checks the controller model locally when it connects. If the browser hides the model or translates the buttons differently, choose **Switch Pro** or **Standard** under **Button layout**. Use **Test buttons** to check inputs without activating game commands. Click **End test** to resume menu navigation or press **L3** to close the guide. Online matches continue while the guide is open.

| Control | Action |
| --- | --- |
| Left stick | Pull to raise the nose, push to lower it, move sideways to bank |
| Right stick | Look around, then release to center. Look directly behind in chase view or up to 135° to either side in the cockpit |
| L2 (LT) / R2 (RT) | Brake / boost |
| L1 (LB) / R1 (RB) | Hold to fire the cannon / launch a locked missile |
| X / B in flight | Deploy flares / change missile type |
| Left stick left or right + Y | Roll in that direction |
| Hold L2 and double-tap Y | Cobra. Hold the second Y press to continue into a loop |
| Left stick click (L3) / right stick click (R3) | Toggle the button map / select the next target |
| View / Start | Change camera / start or pause a solo duel |
| D-pad, A, B, Y in menus | Navigate, confirm, go back, switch aircraft |

Press **B** from the briefing to enter the hangar. Use the D-pad to highlight **Free Flight** or **Controls**, then press **A**. In flight, press the D-pad to focus the flight menu and **A** to open it. Use **B** to go back while navigating. After a free flight crash, **A** flies again. In an online match, pressing **Start** twice within two seconds surrenders.

### Touch and tilt

Use the on-screen arrows or tap **Tilt** on a supported phone over HTTPS. Hold the phone in your preferred flying position as you grant access. **Center** sets a new neutral position. The power icon returns to the arrows. If access is denied or readings stop, the arrows return automatically. **Controls → Tilt controls** adjusts sensitivity and pitch inversion.

When you switch between portrait and landscape, hold the phone steady briefly in its new position. The arrows stay available until the game sets the new neutral position.

Use the roll buttons for a full roll. Tap **COBRA** for a short pull or hold it for a loop. You can steer and fire while holding boost or brake. These maneuvers use the same speed, damage and clearance limits as keyboard inputs.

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
| Look around and release to center | **Shift + arrow keys** |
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

Choose **Public Match → Browse Rooms** to find a waiting room or host a team match or survival round. Public rooms appear while they have open seats. A private room requires its invite link. Anyone with the link can join while space remains. Choose your aircraft, then select **Ready**. The countdown starts when every seat is occupied and ready. After the match, choose **Return to Room** to play again. If the host leaves before launch, the room closes.

To host with a gamepad, highlight **Suggest** next to the empty room name and press **A**. Choose the match type, capacity and privacy, then select **Create Room**. You can also type or edit the name before creating the room.

* **Teams** supports 1v1, 2v2 and 3v3. Choose a team with an open seat. Friendly fire is off.
* **Survival** puts four or six pilots on a circle with 3 km between neighbors. Every other jet is hostile. Eliminated pilots can stay for the result or leave. The last pilot flying wins. If the server receives both final eliminations within 250 ms, the last two pilots draw.

Press **Tab**, click the right stick (**R3**) or tap **NEXT** to cycle between surviving enemies. Once a missile is away, wait for its flight to end before switching. You can acquire a new lock while the launcher recovers. Flares become available when any visible enemy or incoming missile is within 600 m, regardless of which jet you selected.

The Mountain Lake combat area spans 16 km on each side. A warning appears 1.4 km from the edge. Crossing the edge starts a 12-second return timer. Running out of time eliminates your aircraft. Each client reports its own exit to the room server. Free flight has no horizontal timer.

Ridges interrupt radar locks. A dashed amber contact marks the last sighting for two seconds. Missiles already in flight check visibility from their own position and can strike a ridge.

Online matches keep running when you switch tabs. After half a second away, reacquire your target before firing. Damage received while away still counts. A pilot who stops sending flight updates for 12 seconds loses the connection to the match.

## Build and test

```sh
npm run verify:vendor
npm test
npm run test:online
npm run build
```

The vendor check works offline. The test suite uses Chrome for browser capture. The online tests use Miniflare and local WebSockets. The build writes a static site to `dist/`. Serve that directory at the root of an HTTPS site for WebGPU.

With `npm run dev:online` running, use `node web/hosting/check_room_players.cjs` in another terminal to exercise room discovery, joining, preparation, rematches and private links in two local Chrome sessions. It also checks that opening a second invitation in the same tab works from the hangar and leaves an active match intact.

Run `node web/hosting/check_survival_players.cjs` for four pilots or `node web/hosting/check_survival_players.cjs http://127.0.0.1:8787/ 6` for six. Both runs cover keyboard, controller and touch targeting, a draw, held inputs during a rematch and a disconnected pilot.

Run `node web/hosting/check_room_inputs.cjs` for a touch host and a gamepad guest. It checks the focus ring, ready and cancel actions, and touch controls across the launch countdown. Run `node web/hosting/check_room_delays.cjs` to test slow aircraft and weather loads, radar recovery after a gap in flight updates or a tab change, and returning to a room before the new roster arrives.

Use `node web/hosting/check_gamepad_player.cjs`, `node web/hosting/check_switch_player.cjs` and `node web/hosting/check_tilt_player.cjs` for local browser input tests. They simulate the controller and sensor feeds. Validate physical hardware separately.

### Measure startup

Run `npm ci` before building the hosted version. The build uses the pinned esbuild
dependency to bundle the duel entry point. A Python-only build still works using
the original modules. The optimized menu uses stills captured from the game,
accepts a launch while WebGPU initializes, then switches to the live scene.
Aircraft geometry and elevation data are packed losslessly. Cloud detail, full
paint maps and the debris simulator can finish loading after solo flight begins.
Online sessions still wait for the shared match setup.

With `npm run dev:online` serving the local Worker, run these in another terminal
with Chrome installed.

```sh
node web/hosting/check_briefing.cjs http://127.0.0.1:8787/
node web/hosting/check_startup.cjs http://127.0.0.1:8787/ 3 40 0
node web/hosting/check_startup.cjs 'http://127.0.0.1:8787/?match&jet=su57' 3 40 0
```

The arguments are the URL, cold/warm pairs, latency in milliseconds (nonzero
enables 100 Mbit/s emulation), and time spent in the menu before clicking.
Compare `menu` (interactive briefing), `launch` (click to a rendered flight with
the HUD), and `total` (navigation to that frame). A loaded preview alone never
counts as a playable frame.

### Deployment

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

The [hosted soundtrack](THIRD_PARTY.md#hosted-soundtrack) is excluded from the MIT license. Forks use the music bundled in this repository.
