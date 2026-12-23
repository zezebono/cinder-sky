// Run with miniflare and ws installed locally or supplied through NODE_PATH.
// Pass --serve /path/to/public [port] for browser testing on localhost.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { once } = require('node:events');
const { Miniflare, convertV4MiniflareOptions = options => options } = require('miniflare');
const WebSocket = require('ws');

const serve = process.argv[2] === '--serve';
const root = resolve(__dirname, '../..');
const config = JSON.parse(execFileSync('python3', ['-B', 'web/hosting/worker_config.py'], { cwd: root }));
const binding = config.durable_objects.bindings[0];
const source = readFileSync(resolve(root, config.main), 'utf8');
const worker = {
  name: config.name,
  modules: true,
  // In tests, accelerate only the idle timers, leaving the protocol untouched.
  script: serve ? source : source.replace('45_000', '2_000').replace('12_000', '600'),
  compatibilityDate: config.compatibility_date,
  bindings: config.vars,
  durableObjects: { [binding.name]: { className: binding.class_name,
    useSQLite: config.migrations[0].new_sqlite_classes.includes(binding.class_name) } },
  ...(serve && { assets: { ...config.assets, directory: resolve(process.argv[3]),
    routerConfig: { has_user_worker: true } } }),
};
const emulator = new Miniflare(convertV4MiniflareOptions({
  workers: [worker],
  cf: false,
  host: '127.0.0.1',
  port: serve ? Number(process.argv[4] || 8787) : 0,
}));

const room = () => '/api/duel/' + randomBytes(16).toString('hex');
const clients = [];
function connect(base, path, origin = base.origin) {
  const ws = new WebSocket('ws://' + base.host + path, { origin });
  clients.push(ws);
  const queue = [];
  let notify;
  ws.on('message', data => { queue.push(JSON.parse(data)); notify?.(); });
  const closed = once(ws, 'close');
  return {
    send(packet) { ws.send(JSON.stringify(packet)); },
    async receive(expected) {
      if (!queue.length) await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('No ' + expected.type + ' for ' + path)), 5000);
        notify = () => { clearTimeout(timer); notify = null; resolve(); };
      });
      const packet = queue.shift();
      if (expected.type === 'error') {
        assert.equal(packet.type, 'error');
        assert.ok(packet.message);
      } else assert.deepEqual(packet, expected);
    },
    close: () => ws.close(),
    closed,
  };
}

async function tests(base) {
  assert.equal((await fetch(new URL('/api/duel/nope', base))).status, 404);
  assert.equal((await fetch(new URL(room(), base))).status, 426);
  const id = room();
  for (const [params, origin, status] of [
    ['?seat=host&jet=f22', 'https://example.org', 403],
    ['?seat=host&jet=other', base.origin, 400],
    ['?seat=guest&jet=su57', base.origin, 400],
  ]) {
    const ws = new WebSocket('ws://' + base.host + id + params, { origin });
    await assert.rejects(once(ws, 'open'), new RegExp(String(status)));
  }

  const guest = () => connect(base, id + '?seat=guest');
  const host = jet => connect(base, id + '?seat=host&jet=' + jet);
  async function rejected(client) {
    await client.receive({ type: 'error' });
    assert.equal((await client.closed)[0], 1008);
  }
  async function pair(jet) {
    const a = host(jet);
    await a.receive({ type: 'welcome', seat: 'host', jet });
    const b = guest();
    await b.receive({ type: 'welcome', seat: 'guest', jet: jet === 'f22' ? 'su57' : 'f22' });
    await Promise.all([a, b].map(c => c.receive({ type: 'paired' })));
    return [a, b];
  }
  async function start(a, b, round) {
    a.send({ type: 'ready' });
    a.send({ type: 'ready' });
    a.send({ type: 'ping' });
    await a.receive({ type: 'pong' });
    b.send({ type: 'ready' });
    await Promise.all([a, b].map(c => c.receive({ type: 'start', round })));
  }

  await rejected(guest());
  const [a, b] = await pair('f22');
  await rejected(host('su57'));
  await rejected(guest());
  await rejected(connect(base, room() + '?seat=guest'));
  const play = { type: 'play', round: 1, data: { p: [1, 2, 3], fire: true } };
  a.send(play); // premature, must not be relayed
  await start(a, b, 1);
  a.send(play);
  await b.receive(play);
  b.send(play);
  await a.receive(play);
  for (let i = 0; i < 20; i++) {
    const p1 = { ...play, data: { seq: i, jet: 'f22' } };
    const p2 = { ...play, data: { seq: i, jet: 'su57' } };
    a.send(p1);
    b.send(p2);
    await Promise.all([a.receive(p2), b.receive(p1), new Promise(r => setTimeout(r, 50))]);
  }
  b.send({ type: 'down', round: 1, cause: 'missile' });
  await a.receive({ type: 'result', round: 1, won: true, cause: 'missile' });
  await b.receive({ type: 'result', round: 1, won: false, cause: 'missile' });
  await start(a, b, 2);
  a.send(play); // stale frame and duplicate loss from the first round
  a.send({ type: 'down', round: 1, cause: 'gun' });
  a.send({ type: 'down', round: 2, cause: 'quit' });
  await a.receive({ type: 'result', round: 2, won: false, cause: 'quit' });
  await b.receive({ type: 'result', round: 2, won: true, cause: 'quit' });
  await start(a, b, 3);
  b.send({ type: 'down', round: 3, cause: 'boundary' });
  await a.receive({ type: 'result', round: 3, won: true, cause: 'boundary' });
  await b.receive({ type: 'result', round: 3, won: false, cause: 'boundary' });
  a.close();
  await b.receive({ type: 'left' });
  await Promise.all([a.closed, b.closed]);

  for (const bad of [{ type: 'result', won: true }, { ...play, data: [] },
    { ...play, data: { huge: '\u20ac'.repeat(1500) } }, { type: 'down', round: 1, cause: 'invalid' }]) {
    const [c, d] = await pair('su57');
    await start(c, d, 1);
    d.send(bad);
    await rejected(d);
    await c.receive({ type: 'left' });
    await c.closed;
  }
  const [e, f] = await pair('f22');
  await start(e, f, 1);
  const heartbeat = setInterval(() => e.send(play), 100);
  try {
    await e.receive({ type: 'left' });
  } finally {
    clearInterval(heartbeat);
  }
  await Promise.all([e.closed, f.closed]);
  const saturated = host('f22');
  await saturated.receive({ type: 'welcome', seat: 'host', jet: 'f22' });
  for (let i = 0; i < 100; i++) saturated.send({ type: 'ready' });
  await rejected(saturated);
  const waiting = host('su57');
  await waiting.receive({ type: 'welcome', seat: 'host', jet: 'su57' });
  await rejected(waiting);
  console.log('Duel WebSocket checks passed including rematch, boundary loss, rejection, disconnect and idle cleanup.');
}

async function main() {
  try {
    const base = await emulator.ready;
    const health = await fetch(new URL('/api/health', base));
    assert.equal(await health.text(), config.vars.DUEL_VERSION);
    assert.equal(health.headers.get('cache-control'), 'no-store');
    if (serve) {
      assert.equal((await fetch(base, { method: 'HEAD' })).status, 200);
      console.log(base.href);
      await Promise.race([once(process, 'SIGINT'), once(process, 'SIGTERM')]);
    } else {
      await tests(base);
    }
  } finally {
    for (const ws of clients) ws.terminate();
    await emulator.dispose();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
