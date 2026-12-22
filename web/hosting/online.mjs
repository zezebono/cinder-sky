// One Durable Object per invitation or public queue size. Match state lives
// on hibernatable sockets only. No account, player or match history.
const IDLE_MS = 45_000;
const LIVE_MS = 12_000;
const COUNTDOWN_GUARD_MS = 2_000;
const MAX_BYTES = 4096;
const RATE = 36, BURST = 48;
const causes = new Set(['gun', 'missile', 'ground', 'water', 'debris', 'quit']);
const encoder = new TextEncoder();
const send = (socket, packet) => socket.send(JSON.stringify(packet));
const upgrade = socket => new Response(null, { status: 101, webSocket: socket });

function reject(socket, message) {
  send(socket, { type: 'error', message });
  socket.close(1008);
}

// Public peers need not know or trust each other. Mirror the flight client's
// bounds and forward only its flight and visual fields, never an asserted identity.
const limits = {
  east: 4000000, altitude: 11000, south: 4000000, heading: 4, pitch: 4, bank: 4,
  pathAngle: 4, slip: 4, speed: 1600, power: 2, normalG: 200, bankRate: 50,
  aoa: 10, separation: 2, damage: 1, lock: 1
};
const poseKeys = Object.keys(limits);
const bounded = (n, bound) => Number.isFinite(n) && Math.abs(n) <= bound;
const engineKeys = ['engineL', 'engineR'];
const validEngine = n => bounded(n, 1) && n > 0;
const vector = (a, bound) => Array.isArray(a) && a.length === 3 && a.every(n => bounded(n, bound));
const unit = a => vector(a, 1.01) && Math.abs(Math.hypot(...a) - 1) < .01;
const panel = /^(body|bow|(wing|tip|tail|fin|flap|rear)[LR])$/;

function publicFrame(data, state) {
  const { type, n, target, missile, guns, pose } = data;
  if (!Number.isSafeInteger(n) || n <= state.seq) return;
  const enemy = i => Number.isInteger(i) && i >= 0 && i < state.size * 2 && i % 2 !== state.slot % 2;
  const validTarget = i => i == null || i === -1 || enemy(i);
  const projectile = r => {
    if (!vector(r?.p, 4000000) || !vector(r.v, 900)) return false;
    const speed = Math.hypot(...r.v);
    return speed >= 550 && speed <= 910;
  };
  if (!validTarget(target)) return;
  const packet = { type, n, target };
  if (type === 'pose' || type === 'launch') {
    if (missile != null) {
      if (!projectile(missile) || !validTarget(missile.target)) return;
      packet.missile = { p: missile.p, v: missile.v, seeking: missile.seeking === true, target: missile.target };
    } else if (type === 'launch') return;
    else packet.missile = null;
    if (type === 'pose') {
      if (!pose || !poseKeys.every(k => bounded(pose[k], limits[k])) ||
          pose.speed < 0 || pose.lock < 0 || pose.damage < 0 ||
          !Array.isArray(guns) || guns.length > 5 || !guns.every(projectile)) return;
      packet.pose = {};
      for (const k of poseKeys) packet.pose[k] = pose[k];
      for (const k of engineKeys) if (validEngine(pose[k])) packet.pose[k] = pose[k];
      packet.guns = guns.map(({ p, v }) => ({ p, v }));
    }
    return packet;
  }
  if (type === 'flare' && vector(data.offset, 15)) return { ...packet, offset: data.offset };
  if (type === 'intercept' && vector(data.p, 4000000) &&
      ['terrain', 'passed', 'flare'].includes(data.status) &&
      Number.isInteger(data.index) && data.index >= -1 && data.index <= 5) {
    return { ...packet, p: data.p, status: data.status, index: data.index };
  }
  if (type === 'hit' && enemy(target) && ['gun', 'missile'].includes(data.weapon) &&
      typeof data.panel === 'string' && panel.test(data.panel) && vector(data.at, 15) &&
      unit(data.normal) && unit(data.direction)) {
    return { ...packet, weapon: data.weapon, panel: data.panel, at: data.at,
      normal: data.normal, direction: data.direction };
  }
}

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (request.method !== 'GET') return new Response(null, { status: 405 });
    if (url.pathname === '/api/health') {
      return new Response(env.DUEL_VERSION, { headers: { 'Cache-Control': 'no-store' } });
    }
    const room = /^\/api\/duel\/([a-f0-9]{32})$/.exec(url.pathname);
    const queue = /^\/api\/queue\/([123])$/.exec(url.pathname);
    if (!room && !queue) return new Response(null, { status: 404 });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response(null, { status: 426 });
    }
    if (request.headers.get('Origin') !== url.origin) return new Response(null, { status: 403 });
    const seat = url.searchParams.get('seat'), jet = url.searchParams.get('jet');
    if (queue) {
      if (url.searchParams.size !== 1 || (jet !== 'su57' && jet !== 'f22')) {
        return new Response(null, { status: 400 });
      }
      const id = env.ROOMS.idFromName('queue-' + queue[1]);
      return env.ROOMS.get(id).fetch(request);
    }
    if (!(seat === 'guest' && url.searchParams.size === 1) &&
        !(seat === 'host' && url.searchParams.size === 2 && (jet === 'su57' || jet === 'f22'))) {
      return new Response(null, { status: 400 });
    }
    return env.ROOMS.get(env.ROOMS.idFromName(room[1])).fetch(request);
  }
};

export class DuelRoom {
  constructor(ctx) {
    this.ctx = ctx;
  }

  players(session) {
    return this.ctx.getWebSockets(session).filter(ws => ws.readyState === WebSocket.OPEN);
  }

  peer(socket, state) {
    // A late close from a previous pair must never terminate a reused room.
    return this.players().find(ws => ws !== socket &&
      ws.deserializeAttachment().session === state.session);
  }

  async fetch(request) {
    const url = new URL(request.url);
    const params = url.searchParams;
    if (url.pathname.startsWith('/api/queue/')) {
      return this.join(Number(url.pathname.at(-1)), params.get('jet'));
    }
    const seat = params.get('seat');
    const players = this.players();
    const host = players.find(ws => ws.deserializeAttachment().seat === 'host');
    const owner = host?.deserializeAttachment();
    const [client, server] = Object.values(new WebSocketPair());
    if ((seat === 'host' && players.length) ||
        (seat === 'guest' && (!owner || owner.paired || players.length !== 1))) {
      server.accept();
      reject(server, players.length ? 'This room is already in use.' : 'The room is closed or the invitation has expired.');
      return upgrade(client);
    }
    const jet = owner ? (owner.jet === 'f22' ? 'su57' : 'f22') : params.get('jet');
    const now = Date.now();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      session: owner?.session ?? crypto.randomUUID(), seat, jet,
      ready: false, live: false, round: 0, last: now, budget: BURST
    });
    send(server, { type: 'welcome', seat, jet });
    if (host) {
      // Never admit a replacement while the old guest's close event is pending.
      host.serializeAttachment({ ...owner, paired: true });
      send(host, { type: 'paired' });
      send(server, { type: 'paired' });
    } else {
      // One alarm per room, not one storage write per flight update.
      await this.ctx.storage.setAlarm(now + IDLE_MS);
    }
    return upgrade(client);
  }

  async join(size, jet) {
    // A ticket orders arrivals even if a socket in the middle leaves or the
    // object hibernates. At most one incomplete cohort exists in this queue.
    const group = this.players().filter(ws => {
      const p = ws.deserializeAttachment();
      return !p.round && !p.finished;
    }).sort((a, b) => a.deserializeAttachment().ticket - b.deserializeAttachment().ticket);
    const tail = group.at(-1)?.deserializeAttachment();
    const session = tail?.session ?? crypto.randomUUID();
    const [client, server] = Object.values(new WebSocketPair());
    const now = Date.now();
    this.ctx.acceptWebSocket(server, [session]);
    server.serializeAttachment({ size, jet, session, ticket: (tail?.ticket ?? 0) + 1,
      last: now, budget: BURST, seq: 0, round: 0, live: false });
    group.push(server);
    if (group.length === size * 2) {
      const round = 1 + crypto.getRandomValues(new Uint32Array(1))[0];
      const roster = group.map((ws, slot) => ({ slot, jet: ws.deserializeAttachment().jet }));
      for (const [slot, ws] of group.entries()) {
        ws.serializeAttachment({ ...ws.deserializeAttachment(), slot, round, live: true,
          lastPlay: now, playAt: now + COUNTDOWN_GUARD_MS });
        send(ws, { type: 'start', size, round, slot, roster });
      }
    } else {
      for (const ws of group) send(ws, { type: 'queue', size, count: group.length });
    }
    // New arrivals must never push back another match's inactivity alarm.
    const deadline = now + (group.length === size * 2 ? LIVE_MS : IDLE_MS);
    const alarm = await this.ctx.storage.getAlarm();
    if (alarm === null || alarm > deadline) await this.ctx.storage.setAlarm(deadline);
    return upgrade(client);
  }

  publicMessage(socket, state, msg, now) {
    if (!state.live || msg.round !== state.round) return;
    if (msg.type === 'down') {
      if (!causes.has(msg.cause)) return this.fail(socket, 'Invalid match result.');
      return this.eliminate(socket, state, msg.cause);
    }
    if (msg.type !== 'play' || !msg.data || typeof msg.data !== 'object' || Array.isArray(msg.data)) {
      return this.fail(socket, 'Invalid flight data.');
    }
    if (now < state.playAt) return;
    const data = publicFrame(msg.data, state);
    if (!data) return;
    socket.serializeAttachment({ ...state, seq: data.n, lastPlay: now });
    const frame = JSON.stringify({ type: 'play', round: state.round, from: state.slot, data });
    // The immutable tag addresses at most six seats, regardless of how many
    // other matches have formed in this queue. A hit has only one recipient.
    for (const ws of this.players(state.session)) {
      if (ws === socket) continue;
      const seat = ws.deserializeAttachment();
      if (seat.live && (data.type !== 'hit' || data.target === seat.slot)) ws.send(frame);
    }
  }

  eliminate(socket, state, cause, leaving = false) {
    socket.serializeAttachment({ ...state, live: false, finished: leaving });
    const group = this.players(state.session).filter(ws => !ws.deserializeAttachment().finished);
    const team = state.slot % 2;
    const survives = group.some(ws => {
      const p = ws.deserializeAttachment();
      return p.live && p.slot % 2 === team;
    });
    for (const ws of group) {
      send(ws, { type: 'eliminated', round: state.round, slot: state.slot, cause });
      if (survives) continue;
      const p = ws.deserializeAttachment();
      ws.serializeAttachment({ ...p, live: false, finished: true });
      send(ws, { type: 'result', round: state.round, won: p.slot % 2 !== team, cause });
      ws.close(1000);
    }
  }

  webSocketMessage(socket, raw) {
    if (socket.readyState !== WebSocket.OPEN) return;
    const state = socket.deserializeAttachment();
    if (state.finished) return;
    const now = Date.now();
    state.budget = Math.min(BURST, state.budget + Math.max(0, now - state.last) * RATE / 1000) - 1;
    state.last = now;
    if (state.budget < 0) return this.fail(socket, 'Messages are arriving too quickly.');
    if (typeof raw !== 'string' || raw.length > MAX_BYTES || encoder.encode(raw).length > MAX_BYTES) {
      return this.fail(socket, 'Unsupported match message.');
    }
    let msg;
    try { msg = JSON.parse(raw); } catch { /* rejected below */ }
    if (!msg || typeof msg.type !== 'string') return this.fail(socket, 'Invalid match message.');
    socket.serializeAttachment(state);
    if (msg.type === 'ping') return send(socket, { type: 'pong' });
    if (state.size) return this.publicMessage(socket, state, msg, now);
    const other = this.peer(socket, state);
    if (msg.type === 'ready') {
      if (state.live) return;
      state.ready = true;
      socket.serializeAttachment(state);
      if (other?.deserializeAttachment().ready) {
        const round = state.round + 1;
        for (const ws of [socket, other]) {
          ws.serializeAttachment({ ...ws.deserializeAttachment(), live: true, lastPlay: now, ready: false, round });
          send(ws, { type: 'start', round });
        }
        return this.ctx.storage.setAlarm(now + LIVE_MS);
      }
      return;
    }
    if (msg.type !== 'play' && msg.type !== 'down') return this.fail(socket, 'Match message not allowed.');
    // Frames can still be in flight just after a result or a rematch.
    if (!other || !state.live || msg.round !== state.round) return;
    if (msg.type === 'play') {
      if (!msg.data || typeof msg.data !== 'object' || Array.isArray(msg.data) || Object.keys(msg).length !== 3) {
        return this.fail(socket, 'Invalid flight data.');
      }
      socket.serializeAttachment({ ...state, lastPlay: now });
      // Invitation rooms normally relay the original frame unchanged.
      // Strip malformed optional engine fields without dropping its pose.
      const pose = msg.data.pose;
      if (msg.data.type === 'pose' && pose) {
        let changed = false;
        for (const k of engineKeys) {
          if (!Object.hasOwn(pose, k) || validEngine(pose[k])) continue;
          delete pose[k];
          changed = true;
        }
        if (changed) return send(other, msg);
      }
      return other.send(raw);
    }
    if (!causes.has(msg.cause)) return this.fail(socket, 'Invalid match result.');
    // A player can only report their own loss. First report settles both seats.
    for (const ws of [socket, other]) {
      ws.serializeAttachment({ ...ws.deserializeAttachment(), live: false });
      send(ws, { type: 'result', round: state.round, won: ws === other, cause: msg.cause });
    }
  }

  leave(socket) {
    const state = socket.deserializeAttachment();
    if (state.size) {
      if (state.finished) return;
      if (state.live) return this.eliminate(socket, state, 'quit', true);
      socket.serializeAttachment({ ...state, finished: true });
      if (!state.round) {
        const waiting = this.players(state.session).filter(ws => {
          const p = ws.deserializeAttachment();
          return !p.round && !p.finished;
        });
        for (const ws of waiting) send(ws, { type: 'queue', size: state.size, count: waiting.length });
      }
      return;
    }
    const other = this.peer(socket, state);
    if (other) {
      send(other, { type: 'left' });
      other.close(1000);
    }
  }

  fail(socket, message) {
    this.leave(socket);
    reject(socket, message);
  }

  webSocketClose(socket, code) {
    this.leave(socket);
    if (code !== 1006) socket.close();
  }

  webSocketError(socket) {
    this.leave(socket);
  }

  async alarm() {
    const players = this.players();
    if (!players.length) return;
    const now = Date.now();
    const deadline = ws => {
      const state = ws.deserializeAttachment();
      return state.live ? state.lastPlay + LIVE_MS : state.last + IDLE_MS;
    };
    for (const ws of players) {
      if (ws.readyState === WebSocket.OPEN && !ws.deserializeAttachment().finished && deadline(ws) <= now) {
        this.fail(ws, 'The room closed due to inactivity.');
      }
    }
    const remaining = this.players().filter(ws => !ws.deserializeAttachment().finished);
    if (remaining.length) await this.ctx.storage.setAlarm(Math.min(...remaining.map(deadline)));
  }
}
