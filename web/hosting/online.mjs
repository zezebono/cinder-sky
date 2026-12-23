// One Durable Object per invitation or queue size, plus one for custom rooms.
// Only live sockets hold state, so neither a directory nor a match outlives its players.
const IDLE_MS = 45_000;
const IDLE_MESSAGE = 'The room closed due to inactivity.';
const OBSERVER_TIMEOUT = 'You were disconnected after 45 seconds of inactivity.';
const LIVE_MS = 12_000;
const FLIGHT_TIMEOUT = 'No flight updates for 12 seconds. You were disconnected.';
const COUNTDOWN_GUARD_MS = 2_000;
const CREATE_MS = 10_000;
const DRAW_MS = 250;
const MAX_ROOMS = 64, MAX_PENDING = 16;
const MAX_BYTES = 4096;
const RATE = 36, BURST = 48;
const causes = new Set(['gun', 'missile', 'ground', 'water', 'debris', 'boundary', 'quit']);
const encoder = new TextEncoder();
const send = (socket, packet) => socket.send(JSON.stringify(packet));
const upgrade = socket => new Response(null, { status: 101, webSocket: socket });
const customPath = /^\/api\/rooms(?:\/([a-f0-9]{32}))?$/;
const validJet = jet => jet === 'su57' || jet === 'f22';
const newRound = () => 1 + crypto.getRandomValues(new Uint32Array(1))[0];
const idleDeadline = state => state.createBy ?? state.last + IDLE_MS;
const seatDeadline = state => state.live ? state.lastPlay + LIVE_MS : idleDeadline(state);
const timeoutMessage = state => state.live ? FLIGHT_TIMEOUT :
  state.round && state.size ? OBSERVER_TIMEOUT : IDLE_MESSAGE;

function roomSettings({ name, map, mode, capacity, visibility }) {
  if (typeof name !== 'string' || /[<>\p{C}\p{Zl}\p{Zp}]/u.test(name) ||
      map !== 'lake' || !['teams', 'survival'].includes(mode) ||
      !(mode === 'survival' ? [4, 6] : [2, 4, 6]).includes(capacity) ||
      !['public', 'private'].includes(visibility)) return;
  name = name.normalize('NFC').trim().replace(/\s+/gu, ' ');
  if (!name || [...name].length > 32) return;
  return { name, map, mode, capacity, visibility };
}

// Even and odd formation slots represent opposing teams. Never renumber
// other pilots when someone changes teams or frees a seat.
function freeSlot(group, capacity, team) {
  const occupied = new Set(group.map(ws => ws.deserializeAttachment().slot));
  for (let slot = team ?? 0; slot < capacity; slot += team == null ? 1 : 2) {
    if (!occupied.has(slot)) return slot;
  }
}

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
  const enemy = i => Number.isInteger(i) && i >= 0 && i < state.size * 2 &&
    (state.room?.mode === 'survival' ? i !== state.slot : i % 2 !== state.slot % 2);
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
    const custom = customPath.exec(url.pathname);
    if (!room && !queue && !custom) return new Response(null, { status: 404 });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      if (custom && !custom[1] && !url.search) {
        if (request.headers.has('Origin') && request.headers.get('Origin') !== url.origin) {
          return new Response(null, { status: 403 });
        }
        return env.ROOMS.get(env.ROOMS.idFromName('rooms')).fetch(request);
      }
      return new Response(null, { status: 426 });
    }
    if (request.headers.get('Origin') !== url.origin) return new Response(null, { status: 403 });
    const seat = url.searchParams.get('seat'), jet = url.searchParams.get('jet');
    if (queue || custom) {
      if (url.searchParams.size !== 1 || !validJet(jet)) {
        return new Response(null, { status: 400 });
      }
      const id = env.ROOMS.idFromName(custom ? 'rooms' : 'queue-' + queue[1]);
      return env.ROOMS.get(id).fetch(request);
    }
    if (!(seat === 'guest' && url.searchParams.size === 1) &&
        !(seat === 'host' && url.searchParams.size === 2 && validJet(jet))) {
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
    const custom = customPath.exec(url.pathname);
    if (custom) {
      if (!params.has('jet')) return this.directory();
      return this.enterRoom(custom[1], params.get('jet'));
    }
    if (url.pathname.startsWith('/api/queue/')) {
      return this.join(Number(url.pathname.at(-1)), params.get('jet'));
    }
    const seat = params.get('seat');
    const players = this.players();
    const host = players.find(ws => ws.deserializeAttachment().seat === 'host');
    const owner = host?.deserializeAttachment();
    const now = Date.now();
    const expired = owner && !owner.paired && now >= idleDeadline(owner);
    if (expired) this.fail(host, IDLE_MESSAGE);
    const [client, server] = Object.values(new WebSocketPair());
    if (expired || (seat === 'host' && players.length) ||
        (seat === 'guest' && (!owner || owner.paired || players.length !== 1))) {
      server.accept();
      reject(server, players.length && !expired ? 'This room is already in use.' : 'The room is closed or the invitation has expired.');
      return upgrade(client);
    }
    const jet = owner ? (owner.jet === 'f22' ? 'su57' : 'f22') : params.get('jet');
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

  members(session, round) {
    return this.players(session).filter(ws => {
      const p = ws.deserializeAttachment();
      return !p.finished && (round === undefined || p.round === round);
    });
  }

  // A delayed alarm must not give an expired seat a new live deadline.
  // Use the normal departure path so rematch ownership and FIFO stay intact.
  expireWaiting(group, now) {
    const expired = group.filter(ws => {
      const p = ws.deserializeAttachment();
      return !p.round && now >= idleDeadline(p);
    });
    if (!expired.length) return group;
    const host = expired.find(ws => ws.deserializeAttachment().host);
    if (host) {
      this.fail(host, IDLE_MESSAGE);
      return [];
    }
    for (const ws of expired) this.fail(ws, IDLE_MESSAGE);
    return group.filter(ws => !expired.includes(ws));
  }

  directory() {
    const rooms = [];
    const now = Date.now();
    for (const ws of this.players()) {
      const seat = ws.deserializeAttachment();
      const { room, host, session, round, finished } = seat;
      if (!host || !room || room.visibility !== 'public' || round || finished || now >= idleDeadline(seat)) continue;
      const count = this.members(session).filter(p => now < idleDeadline(p.deserializeAttachment())).length;
      const { name, map, mode, capacity } = room;
      if (count < capacity) rooms.push({ id: session, name, map, mode, capacity, count });
    }
    return Response.json({ rooms }, { headers: { 'Cache-Control': 'no-store' } });
  }

  async enterRoom(id, jet) {
    const [client, server] = Object.values(new WebSocketPair());
    const deny = message => {
      server.accept();
      reject(server, message);
      return upgrade(client);
    };
    const now = Date.now();
    const session = id ?? crypto.randomUUID().replaceAll('-', '');
    const state = { session, host: !id, room: null, jet, slot: 0, round: 0, live: false,
      ready: false, last: now, budget: BURST };
    if (id) {
      const group = this.expireWaiting(this.members(session), now);
      const owner = group.find(ws => ws.deserializeAttachment().host)?.deserializeAttachment();
      if (!owner?.room) return deny('The room is closed or the invitation has expired.');
      if (owner.round || group.length >= owner.room.capacity) return deny('This room is already in use.');
      state.room = owner.room;
      state.size = owner.size;
      state.lastRound = owner.lastRound;
      state.slot = freeSlot(group, owner.room.capacity);
    } else {
      const current = this.players().map(ws => ws.deserializeAttachment());
      if (new Set(current.map(p => p.session)).size >= MAX_ROOMS ||
          current.filter(p => !p.room).length >= MAX_PENDING) {
        return deny('The room browser is busy. Please try again.');
      }
      // No public ID or listing until valid settings arrive. A ping cannot
      // extend this short timeout for an unfinished handshake.
      state.createBy = now + CREATE_MS;
    }
    // Reserve the seat before any await, including simultaneous last-seat joins.
    this.ctx.acceptWebSocket(server, [session]);
    server.serializeAttachment(state);
    if (id) this.showRoom(this.members(session));
    await this.schedule(idleDeadline(state));
    return upgrade(client);
  }

  showRoom(group, recipient) {
    const players = group.map(ws => {
      const { slot, jet, ready, host } = ws.deserializeAttachment();
      return { slot, jet, ready, host };
    }).sort((a, b) => a.slot - b.slot);
    // Closing sockets can disappear together before either close callback.
    // Guests must receive the host's closure, never a hostless roster.
    if (!players.some(p => p.host)) return;
    for (const ws of recipient ? [recipient] : group) {
      const { session, slot, room } = ws.deserializeAttachment();
      send(ws, { type: 'room', id: session, ...room, slot, players });
    }
  }

  roomMessage(socket, state, msg, now) {
    if (!state.room) {
      const room = msg.type === 'create' && roomSettings(msg);
      if (!room) return this.fail(socket, 'Invalid room settings.');
      state.room = room;
      state.size = room.capacity / 2;
      delete state.createBy;
      socket.serializeAttachment(state);
      return this.showRoom([socket]);
    }
    // Drop late flight traffic during a rematch, and late lobby changes in flight.
    if (msg.type === 'play' || msg.type === 'down') return this.publicMessage(socket, state, msg, now);
    if (state.round) return;
    const group = this.expireWaiting(this.members(state.session, 0), now);
    if (!group.length) return;
    const notice = message => {
      send(socket, { type: 'notice', message });
      this.showRoom(group, socket);
    };
    if (msg.type === 'select') {
      if (state.ready) return notice('Unready before changing your selection.');
      if (!validJet(msg.jet)) return notice('Invalid room settings.');
      let slot = state.slot;
      if (state.room.mode === 'teams') {
        if (![0, 1].includes(msg.team)) return notice('Invalid room settings.');
        if (slot % 2 !== msg.team) slot = freeSlot(group, state.room.capacity, msg.team);
      }
      if (slot == null) return notice('This team is full.');
      if (slot === state.slot && msg.jet === state.jet) return this.showRoom(group, socket);
      state.jet = msg.jet;
      state.slot = slot;
    } else if (msg.type === 'ready' && typeof msg.ready === 'boolean') {
      if (state.ready === msg.ready) return this.showRoom(group, socket);
      state.ready = msg.ready;
    } else return this.fail(socket, 'Match message not allowed.');
    socket.serializeAttachment(state);
    if (group.length === state.room.capacity && group.every(ws => ws.deserializeAttachment().ready)) {
      this.startRound(group, state.size, now);
      return this.schedule(now + LIVE_MS);
    }
    this.showRoom(group);
  }

  resetRoom(group) {
    // Preserve seats across rematches. The active host can leave without
    // interrupting a surviving teammate's flight.
    const players = group.map(ws => ws.deserializeAttachment());
    const owner = players.find(p => p.host)?.slot ?? Math.min(...players.map(p => p.slot));
    for (const [i, ws] of group.entries()) {
      const p = players[i];
      delete p.alive;
      delete p.loss;
      delete p.final;
      ws.serializeAttachment({ ...p, host: p.slot === owner, lastRound: p.round, round: 0,
        ready: false, live: false, seq: 0 });
    }
    this.showRoom(group);
  }

  startRound(group, size, now) {
    const last = group[0].deserializeAttachment().lastRound;
    const round = last ? last + 1 : newRound();
    const roster = group.map((ws, i) => {
      const { slot, jet } = ws.deserializeAttachment();
      return { slot: slot ?? i, jet };
    }).sort((a, b) => a.slot - b.slot);
    for (const [i, ws] of group.entries()) {
      const p = ws.deserializeAttachment();
      const slot = p.slot ?? i;
      if (p.room?.mode === 'survival') p.alive = roster.map(pilot => pilot.slot);
      ws.serializeAttachment({ ...p, slot, round, live: true, ready: false, seq: 0,
        lastPlay: now, playAt: now + COUNTDOWN_GUARD_MS });
      send(ws, { type: 'start', size, round, slot, roster });
    }
  }

  async join(size, jet) {
    // A ticket orders arrivals even if a socket in the middle leaves or the
    // object hibernates. At most one incomplete cohort exists in this queue.
    const now = Date.now();
    const group = this.expireWaiting(this.members(undefined, 0), now)
      .sort((a, b) => a.deserializeAttachment().ticket - b.deserializeAttachment().ticket);
    const tail = group.at(-1)?.deserializeAttachment();
    const session = tail?.session ?? crypto.randomUUID();
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [session]);
    server.serializeAttachment({ size, jet, session, ticket: (tail?.ticket ?? 0) + 1,
      last: now, budget: BURST, seq: 0, round: 0, live: false });
    group.push(server);
    if (group.length === size * 2) this.startRound(group, size, now);
    else {
      for (const ws of group) send(ws, { type: 'queue', size, count: group.length });
    }
    await this.schedule(now + (group.length === size * 2 ? LIVE_MS : IDLE_MS));
    return upgrade(client);
  }

  // New arrivals must never push back another match's inactivity alarm.
  async schedule(deadline) {
    const alarm = await this.ctx.storage.getAlarm();
    if (alarm === null || alarm > deadline) await this.ctx.storage.setAlarm(deadline);
  }

  // A suspended tab can resume before a delayed alarm runs. Resolve silent
  // pilots in deadline order, using the expiry instant for the draw window.
  // Scan only this round and only on a timeout or a loss, never per pose.
  expirePilots(state, now) {
    const group = this.members(state.session, state.round);
    const due = [];
    // A late close can backdate a loss for scoring. Spectator inactivity
    // still uses wall time. Retire them in this round, before an expired
    // host can carry over and close everyone else's rematch lobby.
    const checkedAt = Date.now();
    for (const ws of group) {
      const p = ws.deserializeAttachment();
      if (!p.live && checkedAt >= idleDeadline(p)) this.fail(ws, OBSERVER_TIMEOUT);
      if (p.live && now >= seatDeadline(p)) due.push({ ws, at: seatDeadline(p) });
    }
    if (!due.length && !(state.final && now > state.final.until)) return;
    const pending = [];
    for (const { ws, at } of due.sort((a, b) => a.at - b.at)) {
      const p = ws.deserializeAttachment();
      if (!p.live || p.round !== state.round || (p.final && at > p.final.until)) break;
      pending.push(this.eliminate(ws, p, 'quit', true, at));
      reject(ws, FLIGHT_TIMEOUT);
    }
    const remaining = this.members(state.session, state.round);
    const final = remaining[0]?.deserializeAttachment().final;
    if (final && now > final.until) this.survivalResult(remaining, final);
    return Promise.all(pending);
  }

  reportLoss(socket, state, cause, leaving, now = Date.now()) {
    if (leaving) {
      // A closing socket can already be absent from the room. Exclude it
      // consistently, but apply its own loss after any earlier expirations.
      socket.serializeAttachment({ ...state, finished: true });
      if (seatDeadline(state) < now) now = seatDeadline(state);
    }
    const expired = this.expirePilots(state, now);
    if (!expired) return this.eliminate(socket, state, cause, leaving, now);
    // Expiration can finish the round or change the surviving roster.
    const current = socket.deserializeAttachment();
    if (!current.live || current.round !== state.round) return expired;
    return Promise.all([expired, this.eliminate(socket, current, cause, leaving, now)]);
  }

  publicMessage(socket, state, msg, now) {
    if (!state.live || msg.round !== state.round) return;
    if (msg.type === 'down') {
      if (!causes.has(msg.cause)) return this.fail(socket, 'Invalid match result.');
      return this.reportLoss(socket, state, msg.cause, false, now);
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

  // Keep an ordered record of remaining pilots on the room's sockets. A pair
  // of closing sockets can disappear from getWebSockets before either close
  // callback runs. Only processing the callback counts as an elimination.
  survivalLoss(group, state, cause, now) {
    if (!group.length) return;
    const current = group[0].deserializeAttachment();
    if (current.round !== state.round || !current.alive.includes(state.slot)) return;
    // A delayed alarm cannot turn a late loss into a draw. Receipt times
    // come from the Worker, never from an asserted client timestamp.
    if (current.final && now > current.final.until) return this.survivalResult(group, current.final);
    const alive = current.alive.filter(slot => slot !== state.slot);
    const final = alive.length === 1 ? { winnerSlot: alive[0], cause, until: now + DRAW_MS } : null;
    for (const ws of group) {
      const p = ws.deserializeAttachment();
      if (p.slot === state.slot) p.loss = cause;
      ws.serializeAttachment({ ...p, alive, final });
      // Even early casualties observe the same final two slots in order.
      send(ws, { type: 'eliminated', round: state.round, slot: state.slot, cause });
    }
    if (!alive.length) return this.survivalResult(group, { winnerSlot: null, cause });
    if (final) return this.schedule(final.until + 1);
  }

  survivalResult(group, { winnerSlot, cause }) {
    for (const ws of group) {
      const p = ws.deserializeAttachment();
      send(ws, { type: 'result', round: p.round, won: p.slot === winnerSlot,
        cause: p.loss ?? cause, winnerSlot, draw: winnerSlot === null });
    }
    this.resetRoom(group);
  }

  eliminate(socket, state, cause, leaving = false, now = Date.now()) {
    socket.serializeAttachment({ ...state, live: false, finished: leaving });
    // Two sockets may disappear together. A delayed close from the old
    // round must not settle the lobby or interrupt a rematch.
    const group = this.members(state.session, state.round);
    if (state.room?.mode === 'survival') return this.survivalLoss(group, state, cause, now);
    const team = state.slot % 2;
    const survives = group.some(ws => {
      const p = ws.deserializeAttachment();
      return p.live && p.slot % 2 === team;
    });
    for (const ws of group) {
      send(ws, { type: 'eliminated', round: state.round, slot: state.slot, cause });
      if (survives) continue;
      const p = ws.deserializeAttachment();
      send(ws, { type: 'result', round: state.round, won: p.slot % 2 !== team, cause });
      if (!state.room) {
        ws.serializeAttachment({ ...p, live: false, finished: true });
        ws.close(1000);
      }
    }
    if (state.room && !survives && group.length) this.resetRoom(group);
  }

  webSocketMessage(socket, raw) {
    if (socket.readyState !== WebSocket.OPEN) return;
    const state = socket.deserializeAttachment();
    if (state.finished) return;
    const now = Date.now();
    // Neither a ping nor a late flight update can renew an expired seat.
    if (now >= seatDeadline(state)) {
      if (state.live && state.size) return this.expirePilots(state, now);
      return this.fail(socket, timeoutMessage(state));
    }
    const elapsed = Math.max(0, now - state.last);
    state.budget = Math.min(BURST, state.budget + elapsed * RATE / 1000) - 1;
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
    if (state.room !== undefined) return this.roomMessage(socket, state, msg, now);
    if (state.size) return this.publicMessage(socket, state, msg, now);
    const other = this.peer(socket, state);
    if (msg.type === 'ready') {
      if (state.live) return;
      state.ready = true;
      socket.serializeAttachment(state);
      const peer = other?.deserializeAttachment();
      if (peer && now >= idleDeadline(peer)) return this.fail(other, IDLE_MESSAGE);
      if (peer?.ready) {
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
    if (now >= seatDeadline(other.deserializeAttachment())) return this.fail(other, FLIGHT_TIMEOUT);
    // A player can only report their own loss. First report settles both seats.
    for (const ws of [socket, other]) {
      ws.serializeAttachment({ ...ws.deserializeAttachment(), live: false });
      send(ws, { type: 'result', round: state.round, won: ws === other, cause: msg.cause });
    }
  }

  leave(socket) {
    const state = socket.deserializeAttachment();
    if (state.finished) return;
    if (state.room !== undefined && !state.round) {
      socket.serializeAttachment({ ...state, finished: true });
      const group = this.members(state.session, 0);
      if (!state.host) return this.showRoom(group);
      for (const ws of group) {
        ws.serializeAttachment({ ...ws.deserializeAttachment(), finished: true });
        reject(ws, 'The host closed the room.');
      }
      return;
    }
    if (state.size) {
      if (state.live) return this.reportLoss(socket, state, 'quit', true);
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
    const pending = this.leave(socket);
    reject(socket, message);
    return pending;
  }

  webSocketClose(socket, code) {
    const pending = this.leave(socket);
    if (code !== 1006) socket.close();
    return pending;
  }

  webSocketError(socket) {
    return this.leave(socket);
  }

  async alarm() {
    const players = this.players();
    if (!players.length) return;
    const now = Date.now();
    const deadline = ws => {
      const state = ws.deserializeAttachment();
      const idle = seatDeadline(state);
      return state.final ? Math.min(state.final.until + 1, idle) : idle;
    };
    for (const ws of players) {
      const p = ws.deserializeAttachment();
      if (ws.readyState !== WebSocket.OPEN || p.finished || deadline(ws) > now) continue;
      if (p.size && (p.live || (p.final && now > p.final.until))) await this.expirePilots(p, now);
      else await this.fail(ws, timeoutMessage(p));
    }
    const remaining = this.players().filter(ws => !ws.deserializeAttachment().finished);
    if (remaining.length) await this.ctx.storage.setAlarm(Math.min(...remaining.map(deadline)));
  }
}
