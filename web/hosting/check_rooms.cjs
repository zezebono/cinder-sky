// Local custom-room protocol checks. Same Miniflare and ws setup as check_teams.cjs.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { once } = require('node:events');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { Miniflare, convertV4MiniflareOptions = options => options } = require('miniflare');
const WebSocket = require('ws');

const root = resolve(__dirname, '../..');
const config = JSON.parse(execFileSync('python3', ['-B', 'web/hosting/worker_config.py'], { cwd: root }));
const binding = config.durable_objects.bindings[0];
const source = readFileSync(resolve(root, config.main), 'utf8');
const emulator = new Miniflare(convertV4MiniflareOptions({
  workers: [{
    name: config.name, modules: true, compatibilityDate: config.compatibility_date,
    bindings: config.vars,
    durableObjects: { [binding.name]: { className: binding.class_name,
      useSQLite: config.migrations[0].new_sqlite_classes.includes(binding.class_name) } },
    // Keep the real protocol and accelerate only the timers.
    script: source.replace('45_000', '4_000').replace('12_000', '2_500')
      .replace('10_000;', '650;').replace('2_000;', '75;')
  }],
  cf: false, host: '127.0.0.1', port: 0
}));
let base;
const clients = new Set();
const defaults = { name: 'Mountain Lake', map: 'lake', mode: 'teams', capacity: 2, visibility: 'public' };
const closed = 'The room is closed or the invitation has expired.';
const inUse = 'This room is already in use.';
const timeout = 'The room closed due to inactivity.';

async function list(...games) {
  const response = await fetch(new URL('/api/rooms', base));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const rooms = games.map(({ id, settings: { name, map, mode, capacity }, players }) =>
    ({ id, name, map, mode, capacity, count: players.length }));
  const actual = await response.json();
  const byId = (a, b) => a.id.localeCompare(b.id);
  actual.rooms.sort(byId);
  assert.deepEqual(actual, { rooms: rooms.sort(byId) });
}

function connect(id, jet = 'f22') {
  const path = '/api/rooms' + (id ? '/' + id : '') + '?jet=' + jet;
  const ws = new WebSocket('ws://' + base.host + path, { origin: base.origin, closeTimeout: 600 });
  clients.add(ws);
  const packets = [];
  ws.on('message', raw => packets.push(JSON.parse(raw)));
  const opened = once(ws, 'open');
  const ended = once(ws, 'close').then(([code]) => { clients.delete(ws); return code; });
  const next = async () => {
    if (!packets.length) await once(ws, 'message', { signal: AbortSignal.timeout(8000) });
    return packets.shift();
  };
  const expect = async packet => assert.deepEqual(await next(), packet);
  return {
    jet, ready: false, host: !id, opened, next, expect, ended,
    close: () => ws.close(),
    send: packet => ws.send(JSON.stringify(packet)),
    async reject(message) {
      await expect({ type: 'error', message });
      assert.equal(await ended, 1008);
    }
  };
}

function snapshot(game, p) {
  const players = game.players.map(({ slot, jet, ready, host }) => ({ slot, jet, ready, host }))
    .sort((a, b) => a.slot - b.slot);
  return { type: 'room', id: game.id, ...game.settings, slot: p.slot, players };
}
async function check(game) {
  await Promise.all(game.players.map(p => p.expect(snapshot(game, p))));
}
async function create(options = {}) {
  const settings = { ...defaults, ...options };
  const host = connect();
  await host.opened;
  host.send({ type: 'create', ...settings, id: '0'.repeat(32), slot: 5 });
  host.slot = 0;
  const packet = await host.next();
  assert.match(packet.id, /^[a-f0-9]{32}$/);
  assert.notEqual(packet.id, '0'.repeat(32));
  settings.name = settings.name.trim().replace(/\s+/g, ' ');
  const game = { id: packet.id, players: [host], settings };
  assert.deepEqual(packet, snapshot(game, host));
  return game;
}
async function join(game, slot, jet = 'su57') {
  const p = connect(game.id, jet);
  p.slot = slot;
  game.players.push(p);
  await check(game);
  return p;
}
async function ready(game, p, value) {
  p.ready = value;
  p.send({ type: 'ready', ready: value });
  await check(game);
}
async function launch(game) {
  const group = game.players;
  for (const p of group.slice(0, -1)) await ready(game, p, true);
  group.at(-1).send({ type: 'ready', ready: true });
  const roster = group.map(({ slot, jet }) => ({ slot, jet })).sort((a, b) => a.slot - b.slot);
  const start = await Promise.all(group.map(p => p.next()));
  const { round } = start[0];
  assert.ok(Number.isSafeInteger(round) && round > 0 && round !== game.round);
  for (const [i, p] of group.entries()) {
    assert.deepEqual(start[i], { type: 'start', size: group.length / 2, round, slot: p.slot, roster });
    p.ready = false;
  }
  game.round = round;
}
async function finish(game, slot, cause) {
  const { round, players } = game;
  players.find(p => p.slot === slot).send({ type: 'down', round, cause });
  for (const p of players) {
    await p.expect({ type: 'eliminated', round, slot, cause });
    await p.expect({ type: 'result', round, cause, won: p.slot % 2 !== slot % 2 });
  }
  await check(game);
}

async function validation() {
  await list();
  const crossOrigin = await fetch(new URL('/api/rooms', base), { headers: { Origin: 'https://example.org' } });
  assert.equal(crossOrigin.status, 403);
  for (const [suffix, origin, status] of [
    ['?jet=f22', 'https://example.org', 403], ['?jet=unknown', base.origin, 400],
    ['?jet=f22&slot=2', base.origin, 400], ['?jet=su57&jet=f22', base.origin, 400],
    ['/invalid?jet=f22', base.origin, 404], ['/' + 'A'.repeat(32) + '?jet=f22', base.origin, 404]
  ]) {
    const ws = new WebSocket('ws://' + base.host + '/api/rooms' + suffix, { origin });
    await assert.rejects(once(ws, 'open'), new RegExp(String(status)));
  }
  await connect('a'.repeat(32)).reject(closed);
  for (const invalid of [
    { name: '  ' }, { name: '<img>' }, { name: 'x\u202e' }, { name: 'a'.repeat(33) },
    { name: 'one\ntwo' }, { name: 3 }, { map: 'x' }, { mode: 'x' }, { visibility: 'x' },
    { capacity: 3 }, { capacity: '2' }, { mode: 'survival', capacity: 2 },
    { mode: 'survival', capacity: 5 }
  ]) {
    const host = connect();
    await host.opened;
    host.send({ type: 'create', ...defaults, ...invalid });
    await host.reject('Invalid room settings.');
  }
  await list();
}

async function matches() {
  const game = await create({ name: '  산악  호수   22 ', capacity: 4 });
  const hidden = await create({ visibility: 'private' });
  assert.notEqual(game.id, hidden.id);
  await list(game);
  const host = game.players[0];
  const first = await join(game, 1, 'f22');
  host.send({ type: 'select', jet: 'su57', team: 1, slot: 0 });
  host.slot = 3;
  host.jet = 'su57';
  await check(game);
  const second = await join(game, 0);
  second.send({ type: 'select', jet: 'f22', team: 2 });
  await second.expect({ type: 'notice', message: 'Invalid room settings.' });
  await second.expect(snapshot(game, second));
  second.send({ type: 'select', jet: 'f22', team: 1 });
  await second.expect({ type: 'notice', message: 'This team is full.' });
  await second.expect(snapshot(game, second));
  await ready(game, second, true);
  second.send({ type: 'select', jet: 'f22', team: 0 });
  await second.expect({ type: 'notice', message: 'Unready before changing your selection.' });
  await second.expect(snapshot(game, second));
  await ready(game, second, false);
  first.close();
  game.players.splice(1, 1);
  await check(game);
  await list(game);
  await join(game, 1);
  await join(game, 2, 'f22');
  await list();
  await connect(game.id).reject(inUse);
  await join(hidden, 1);
  await launch(hidden);
  await launch(game);
  await connect(game.id).reject(inUse);
  await list();

  // A sender can neither forge another pilot's slot nor leak into a parallel room.
  const { round } = game;
  const data = { type: 'flare', n: 1, offset: [1, 0, 0], target: 1 };
  await delay(110);
  second.send({ type: 'play', round, from: 3, data });
  for (const p of game.players) if (p !== second) await p.expect({ type: 'play', round, from: 0, data });
  await finish(hidden, 0, 'boundary');
  await list();
  hidden.players[0].close();
  await hidden.players[1].reject('The host closed the room.');
  await connect(hidden.id).reject(closed);

  // An active host leaving counts as one loss. Rematch leadership changes at the result.
  host.close();
  game.players.shift();
  for (const p of game.players) await p.expect({ type: 'eliminated', round, slot: 3, cause: 'quit' });
  second.host = true;
  await finish(game, 1, 'missile');
  await list(game);
  await join(game, 3);
  second.send({ type: 'down', round, cause: 'gun' });
  await launch(game);
  second.send({ type: 'down', round, cause: 'gun' });
  await delay(110);
  second.send({ type: 'play', round, data });
  second.send({ type: 'play', round: game.round, data });
  for (const p of game.players) {
    if (p !== second) await p.expect({ type: 'play', round: game.round, from: 0, data });
  }
  second.send({ type: 'down', round: game.round, cause: 'debris' });
  for (const p of game.players) await p.expect({ type: 'eliminated', round: game.round, slot: 0, cause: 'debris' });
  await finish(game, 2, 'ground');
  second.close();
  await Promise.all(game.players.slice(1).map(p => p.reject('The host closed the room.')));
  await list();
}

async function capacity() {
  const game = await create({ capacity: 6 });
  for (let slot = 1; slot < 5; slot++) await join(game, slot);
  await list(game);
  const candidates = [connect(game.id), connect(game.id)];
  const packets = await Promise.all(candidates.map(p => p.next()));
  const winner = packets.findIndex(p => p.type === 'room');
  assert.ok(winner >= 0);
  assert.deepEqual(packets[1 - winner], { type: 'error', message: inUse });
  const last = candidates[winner];
  last.slot = 5;
  game.players.push(last);
  for (const p of game.players.slice(0, -1)) await p.expect(snapshot(game, p));
  assert.deepEqual(packets[winner], snapshot(game, last));
  await launch(game);
  for (const p of game.players) p.close();
  await Promise.all(game.players.map(p => p.ended));
  await list();
}

async function survival() {
  const game = await create({ mode: 'survival', capacity: 4 });
  const bigger = await create({ mode: 'survival', capacity: 6, visibility: 'private' });
  await list(game);
  const host = game.players[0];
  host.send({ type: 'select', jet: 'su57', team: 1 }); // team must not change the slot
  host.jet = 'su57';
  await check(game);
  host.send({ type: 'select', jet: 'f22' });
  host.jet = 'f22';
  await check(game);
  for (const room of [game, bigger]) {
    for (let i = 1; i < room.settings.capacity; i++) await join(room, i);
    await launch(room);
  }
  await delay(110);
  const { round } = game;
  const hit = { type: 'hit', n: 2, weapon: 'gun', target: 2, panel: 'wingL',
    at: [1, 0, 0], normal: [0, 1, 0], direction: [0, 0, -1] };
  const flare = { type: 'flare', n: 1, target: 0, offset: [0, 0, 1] };
  host.send({ type: 'play', round, data: flare }); // self targeting is invalid
  host.send({ type: 'play', round, data: hit }); // same parity is an opponent
  await game.players[2].expect({ type: 'play', round, from: 0, data: hit });

  async function lose(room, slot, cause, disconnect = false) {
    const pilot = room.players.find(p => p.slot === slot);
    if (disconnect) {
      room.players.splice(room.players.indexOf(pilot), 1);
      pilot.close();
    } else pilot.send({ type: 'down', round: room.round, cause });
    for (const p of room.players) await p.expect({ type: 'eliminated', round: room.round, slot, cause });
  }
  async function result(room, winnerSlot, causes) {
    for (const p of room.players) {
      await p.expect({ type: 'result', round: room.round, won: p.slot === winnerSlot, cause: causes[p.slot],
        winnerSlot, draw: winnerSlot === null });
    }
    await check(room);
  }

  await lose(game, 1, 'gun');
  game.players[1].send({ type: 'down', round, cause: 'quit' }); // no second loss
  game.players[1].send({ type: 'play', round, data: hit }); // no posthumous hits
  await lose(game, 3, 'boundary'); // neither team parity nor a single remaining parity ends play
  await lose(bigger, 0, 'quit', true);
  await lose(bigger, 2, 'ground');
  await lose(bigger, 4, 'debris');
  await lose(bigger, 1, 'water');
  await lose(game, 0, 'missile');
  await lose(bigger, 3, 'gun');
  await lose(bigger, 5, 'quit', true); // both finalists out within 250 ms
  bigger.players[0].host = true;
  await result(bigger, null, { 1: 'water', 2: 'ground', 3: 'gun', 4: 'debris' });
  // No further traffic is needed to deliver a sole survivor's win.
  await result(game, 2, ['missile', 'gun', 'missile', 'boundary']);
  await list();
  bigger.players[0].close();
  await Promise.all(bigger.players.slice(1).map(p => p.reject('The host closed the room.')));

  await launch(game);
  host.send({ type: 'down', round, cause: 'missile' }); // stale previous round
  await lose(game, 2, 'ground');
  await lose(game, 3, 'gun');
  await lose(game, 1, 'water');
  await lose(game, 0, 'debris');
  await result(game, null, ['debris', 'water', 'ground', 'gun']);

  // Both remaining sockets close together. Early casualties still need
  // both notices in identical order, a draw and a valid rematch owner.
  await launch(game);
  await lose(game, 1, 'boundary');
  await lose(game, 2, 'missile');
  game.players.pop().close();
  game.players.shift().close();
  const exits = await Promise.all(game.players.map(async p => [await p.next(), await p.next()]));
  assert.deepEqual(exits[0], exits[1]);
  assert.deepEqual(exits[0].sort((a, b) => a.slot - b.slot),
    [0, 3].map(slot => ({ type: 'eliminated', round: game.round, slot, cause: 'quit' })));
  game.players[0].host = true;
  await result(game, null, { 1: 'boundary', 2: 'missile' });
  await list(game);
  game.players[0].close();
  await game.players[1].reject('The host closed the room.');
  await list();
}

// Deliberately withhold the alarm and control only server receipt times.
// This tests the exact inclusive cutoff without depending on a 1 ms sleep.
async function delayedAlarm() {
  const { DuelRoom } = await import('./online.mjs');
  for (const elapsed of [250, 251]) {
    const room = new DuelRoom();
    const players = [0, 1, 2, 3].map(slot => ({
      packets: [],
      state: { slot, host: slot === 0, room: { mode: 'survival' }, round: 1, live: true, alive: [0, 1, 2, 3] },
      deserializeAttachment() { return structuredClone(this.state); },
      serializeAttachment(p) { this.state = structuredClone(p); },
      send(raw) { this.packets.push(JSON.parse(raw)); }
    }));
    room.members = () => players;
    let alarm;
    room.schedule = deadline => { alarm = deadline; };
    for (const [slot, at] of [10, 40, 100, 100 + elapsed].entries()) {
      const p = players[slot];
      await room.eliminate(p, p.deserializeAttachment(), slot === 3 ? 'gun' : 'missile', false, at);
    }
    assert.equal(alarm, 351);
    const draw = elapsed === 250;
    for (const [slot, p] of players.entries()) {
      assert.deepEqual(p.packets.filter(m => m.type === 'eliminated').map(m => m.slot),
        draw ? [0, 1, 2, 3] : [0, 1, 2]);
      assert.deepEqual(p.packets.at(-2), { type: 'result', round: 1, won: !draw && slot === 3,
        cause: draw && slot === 3 ? 'gun' : 'missile', winnerSlot: draw ? null : 3, draw });
      assert.equal(p.packets.at(-1).type, 'room');
    }
  }
}

// Both final pilots have gone offline before either close callback runs.
// The first loss settles the team match. The other close may arrive much later.
async function simultaneousTeamDepartures() {
  const { DuelRoom } = await import('./online.mjs');
  for (const first of [0, 1]) for (const rematch of [false, true]) {
    const room = new DuelRoom();
    const pilot = slot => ({
      packets: [],
      state: { slot, jet: 'f22', host: slot === 0, session: 'team-room', size: 2,
        room: { mode: 'teams', capacity: 4 }, round: 7, live: slot < 2 },
      deserializeAttachment() { return structuredClone(this.state); },
      serializeAttachment(p) { this.state = structuredClone(p); },
      send(raw) { this.packets.push(JSON.parse(raw)); }
    });
    const departing = [pilot(0), pilot(1)];
    const group = [pilot(2), pilot(3)];
    room.players = () => group;
    await room.leave(departing[first]);
    for (const p of group) {
      assert.deepEqual(p.packets.map(m => m.type), ['eliminated', 'result', 'room']);
      assert.deepEqual(p.packets[1], { type: 'result', round: 7, won: p.state.slot % 2 !== first, cause: 'quit' });
      assert.equal(p.state.lastRound, 7);
      assert.equal(p.state.round, 0);
      assert.equal(p.state.host, p.state.slot === 2);
    }
    if (rematch) {
      for (const slot of [0, 1]) {
        const replacement = pilot(slot);
        replacement.state = { ...group[0].deserializeAttachment(), slot, host: false };
        group.push(replacement);
      }
      room.startRound(group, 2, 1000);
      assert.ok(group.every(p => p.state.round === 8 && p.state.live));
    }
    const snapshot = () => group.map(p => [p.deserializeAttachment(), p.packets.length]);
    const before = snapshot();
    await room.leave(departing[1 - first]);
    assert.deepEqual(snapshot(), before);
  }
}

async function cleanup() {
  const busy = await create();
  const flood = busy.players[0];
  for (let i = 0; i < 100; i++) flood.send({ type: 'ping' });
  let response;
  do { response = await flood.next(); } while (response.type === 'pong');
  assert.deepEqual(response, { type: 'error', message: 'Messages are arriving too quickly.' });
  assert.equal(await flood.ended, 1008);
  await list();
  const pending = connect();
  await pending.opened;
  await delay(230);
  pending.send({ type: 'ping' });
  await pending.expect({ type: 'pong' });
  await pending.reject(timeout);
  const game = await create();
  await game.players[0].reject(timeout);
  await connect(game.id).reject(closed);
  await list();
}

async function main() {
  try {
    base = await emulator.ready;
    await validation();
    await matches();
    await capacity();
    await survival();
    await delayedAlarm();
    await simultaneousTeamDepartures();
    await cleanup();
    console.log('Room Worker passed discovery, private links, concurrent joins, team selection, survival, draw cutoff, isolation, rematches and cleanup.');
  } finally {
    for (const client of clients) client.terminate();
    await emulator.dispose();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
