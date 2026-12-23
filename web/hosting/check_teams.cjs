// Local Worker only. Run with miniflare and ws, as for check_duel.cjs.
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
    // Only the three timers are shortened, never the routing or match code.
    script: source.replace('45_000', '6_000').replace('12_000', '4_000').replace('2_000;', '500;'),
  }],
  cf: false, host: '127.0.0.1', port: 0,
}));
const clients = new Set();
const completed = [];
let base;
function join(size, jet = 'f22') {
  const ws = new WebSocket('ws://' + base.host + '/api/queue/' + size + '?jet=' + jet,
    { origin: base.origin, closeTimeout: 1000 });
  clients.add(ws);
  const packets = [];
  ws.on('message', data => packets.push(JSON.parse(data)));
  const closed = once(ws, 'close').then(([code]) => {
    clients.delete(ws);
    return code;
  });
  async function next(type) {
    if (!packets.length) {
      const timeout = AbortSignal.timeout(12000);
      await once(ws, 'message', { signal: timeout }).catch(() => assert.fail('Missing ' + type + ' in ' + size + 'v' + size));
    }
    const msg = packets.shift();
    assert.equal(msg.type, type, JSON.stringify(msg));
    return msg;
  }
  const expect = async packet => assert.deepEqual(await next(packet.type), packet);
  return {
    jet, next, expect, closed, send: data => ws.send(JSON.stringify(data)), close: () => ws.close(),
    async pong() { this.send({ type: 'ping' }); await expect({ type: 'pong' }); },
    async rejected() { assert.ok((await next('error')).message); completed.push([closed, 1008]); }
  };
}
async function counts(players, size) {
  await Promise.all(players.map(p => p.expect({ type: 'queue', size, count: players.length })));
}
async function fill(size, players = []) {
  while (players.length < size * 2) {
    // Both teams can choose the same model.
    players.push(join(size, players.length < 2 ? 'f22' : 'su57'));
    if (players.length < size * 2) await counts(players, size);
  }
  const roster = players.map(({ jet }, slot) => ({ slot, jet }));
  const start = await Promise.all(players.map(p => p.next('start')));
  const round = start[0].round;
  assert.ok(Number.isSafeInteger(round) && round > 0);
  for (const [slot, msg] of start.entries()) {
    assert.deepEqual(msg, { type: 'start', size, slot, roster, round });
  }
  const here = new Set(players);
  const expect = packet => Promise.all([...here].map(p => p.expect({ round, ...packet })));
  const play = (slot, data) => players[slot].send({ type: 'play', round, data });
  async function down(slot, cause, leave = false) {
    if (leave) {
      here.delete(players[slot]);
      players[slot].close();
    } else players[slot].send({ type: 'down', round, cause });
    await expect({ type: 'eliminated', slot, cause });
  }
  async function result(winningTeam, cause) {
    for (const [slot, p] of players.entries()) {
      if (!here.has(p)) continue;
      await p.expect({ type: 'result', round, won: slot % 2 === winningTeam, cause });
      completed.push([p.closed, 1000]);
    }
  }
  return { players, round, play, down, result };
}
const pose = {
  east: 10, altitude: 1700, south: -200, heading: 3, pitch: 0, bank: 0, pathAngle: 0, slip: 0,
  speed: 220, power: .8, normalG: 2, bankRate: .3, aoa: .1, separation: .01, damage: 0, lock: 1
};
const hit = { type: 'hit', weapon: 'gun', panel: 'wingL', at: [1, 0, 2],
  normal: [0, 1, 0], direction: [0, 0, -1] };
const flight = n => ({ type: 'pose', pose, n, guns: [], target: 1, missile: null });
async function protocol() {
  assert.equal((await fetch(new URL('/api/queue/4', base))).status, 404);
  assert.equal((await fetch(new URL('/api/queue/2', base))).status, 426);
  for (const [query, origin, status] of [
    ['?jet=f22', 'https://example.org', 403], ['?jet=x', base.origin, 400],
    ['?jet=f22&slot=0', base.origin, 400], ['?jet=su57&jet=f22', base.origin, 400],
  ]) {
    const ws = new WebSocket('ws://' + base.host + '/api/queue/2' + query, { origin });
    await assert.rejects(once(ws, 'open'), new RegExp(String(status)));
  }
  // Concurrent modes and removal from the middle of a half-filled cohort.
  const a = join(2);
  await counts([a], 2);
  const b = join(2);
  await counts([a, b], 2);
  const c = join(2, 'su57');
  await counts([a, b, c], 2);
  const duel = await fill(1);
  b.close();
  await counts([a, c], 2);
  const pair = await fill(2, [a, c]);
  await duel.down(0, 'missile');
  await duel.result(1, 'missile');
  // A disconnected pilot is a single loss even in the countdown.
  await pair.down(1, 'quit', true);
  await pair.down(0, 'water');
  await pair.down(2, 'ground');
  await pair.result(1, 'ground');
  // Losing one pilot outside the arena only ends the match for the last survivor.
  for (const size of [1, 2, 3]) {
    const match = await fill(size);
    for (let slot = 1; slot < 2 * size; slot += 2) await match.down(slot, 'boundary');
    await match.result(0, 'boundary');
  }
}
async function traffic() {
  const game = await fill(3);
  const { players, play, round } = game;
  const [a, b, c, d, e, f] = players;
  play(0, flight(1)); // too early
  const other = await fill(3);
  await delay(550);
  a.send({ type: 'down', cause: 'quit', round: round + 1 });
  a.send({ type: 'play', round: round + 1, data: flight(2) });
  play(0, { ...flight(3), pose: { ...pose, speed: 300000 } });
  play(0, { ...flight(4), guns: Array(6).fill({ p: [0, 0, 0], v: [0, 0, 860] }) });
  const missile = { p: [0, 1, 2], v: [0, 0, 640], seeking: true, target: 3 };
  for (const data of [
    { ...flight(5), missile, guns: [{ p: [0, 1, 2], v: [0, 0, 860] }] },
    { n: 6, type: 'launch', missile, target: 3 },
    { n: 7, type: 'intercept', p: [0, 1, 2], index: 3, status: 'flare', target: 3 },
    { n: 8, type: 'flare', offset: [1, 0, -3], target: 3 }
  ]) {
    a.send({ type: 'play', round, from: 4, data: { ...data, from: 4, extra: 'discard' } });
    await Promise.all([b, c, d, e, f].map(p => p.expect({ type: 'play', round, from: 0, data })));
  }
  play(0, flight(8)); // duplicate
  play(0, { ...hit, n: 9, target: 2 }); // friendly
  play(0, { ...hit, n: 10, target: 7 });
  play(0, { ...hit, n: 11, target: 1, at: [1, 2] });
  const shot = { ...hit, n: 12, target: 5 };
  play(0, shot);
  await f.expect({ type: 'play', round, from: 0, data: shot });
  await game.down(5, 'gun');
  f.send({ type: 'down', round, cause: 'gun' });
  play(5, { ...hit, n: 1, target: 0 });
  play(0, flight(13));
  await Promise.all([b, c, d, e].map(p => p.expect({ type: 'play', round, from: 0, data: flight(13) })));
  for (const [n, sent, expected] of [
    [14, { engineL: .42, engineR: 1 }, { engineL: .42, engineR: 1 }],
    [15, { engineL: '0.6', engineR: .71 }, { engineR: .71 }],
    [16, { engineL: -1, engineR: 1.01 }, {}],
    [17, { engineL: true, engineR: 0 }, {}]
  ]) {
    play(0, { ...flight(n), pose: { ...pose, ...sent } });
    const data = { ...flight(n), pose: { ...pose, ...expected } };
    await Promise.all([b, c, d, e].map(p => p.expect({ type: 'play', round, from: 0, data })));
  }
  await f.pong(); // no play for eliminated players, only team results
  await game.down(3, 'quit', true);
  await game.down(1, 'missile');
  await game.result(0, 'missile');
  await other.down(0, 'ground');
  await other.down(2, 'debris');
  await other.down(4, 'quit');
  await other.result(1, 'quit');
}
async function faults() {
  for (const bad of [{ type: 'result', won: true }, { type: 'play', data: [] },
    { type: 'play', data: { huge: '\u20ac'.repeat(1500) } }, { type: 'down', cause: 'bad' }]) {
    const { players: [a, b], round } = await fill(1);
    b.send({ ...bad, round });
    await b.rejected();
    await a.expect({ type: 'eliminated', round, slot: 1, cause: 'quit' });
    await a.expect({ type: 'result', round, won: true, cause: 'quit' });
    completed.push([a.closed, 1000]);
  }
  const saturated = join(2);
  await counts([saturated], 2);
  for (let i = 0; i < 100; i++) saturated.send({ type: 'ready' });
  await saturated.rejected();
  const { players: [a, b], round, play } = await fill(1);
  const queued = join(1);
  await counts([queued], 1);
  let seq = 0;
  const timer = setInterval(() => play(0, flight(++seq)), 120);
  try {
    await a.expect({ type: 'eliminated', round, slot: 1, cause: 'quit' });
  } finally {
    clearInterval(timer);
  }
  await a.expect({ type: 'result', round, won: true, cause: 'quit' });
  completed.push([b.closed, 1008]);
  await queued.rejected();
}
async function main() {
  try {
    base = await emulator.ready;
    await protocol();
    await traffic();
    await faults();
    // Miniflare may hold the underlying TCP connection after sending the
    // WebSocket close frame. Check codes without delaying unrelated rounds.
    for (const [socket, code] of completed) assert.equal(await socket, code);
    console.log('Public Worker passed 1v1/2v2/3v3, FIFO, isolated matches, team routing, elimination, boundary, rate and idle tests.');
  } finally {
    for (const client of clients) client.terminate();
    await emulator.dispose();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
