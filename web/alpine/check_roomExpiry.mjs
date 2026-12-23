// Hold back the Durable Object alarm while a new seat or ready message arrives.
// Use only in-memory socket attachments and the Worker’s own room methods.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DuelRoom} from '../hosting/online.mjs'

const now=100_000,expired=now-45_000
const timeout='The room closed due to inactivity.'
const observerTimeout='You were disconnected after 45 seconds of inactivity.'
const flightTimeout='No flight updates for 12 seconds. You were disconnected.'
const closed='The host closed the room.'
const send=(room,p,msg)=>room.webSocketMessage(p,JSON.stringify(msg))
const ready=(room,p)=>send(room,p,{type:'ready',ready:true})
const error=(p,message)=>assert.deepEqual(p.packets.at(-1),{type:'error',message})

function setup(t){
  t.mock.method(Date,'now',()=>now)
  const sockets=[],Pair=globalThis.WebSocketPair,Response=globalThis.Response
  let server
  globalThis.WebSocketPair=class{
    constructor(){
      this.client={}
      this.server=server={
        readyState:1,packets:[],accept(){},
        serializeAttachment(p){this.state=structuredClone(p)},
        deserializeAttachment(){return structuredClone(this.state)},
        send(data){this.packets.push(JSON.parse(data))},
        close(){this.readyState=3}
      }
    }
  }
  // Node's native Response only accepts status 200–599.
  globalThis.Response=class extends Response{
    constructor(body,init){super(body,init?.status===101?{}:init)}
  }
  t.after(()=>{
    if(Pair)globalThis.WebSocketPair=Pair
    else delete globalThis.WebSocketPair
    globalThis.Response=Response
  })
  const room=new DuelRoom({
    storage:{getAlarm(){return null},setAlarm(){}},
    acceptWebSocket(ws){sockets.push(ws)},
    getWebSockets(id){return sockets.filter(ws=>!id||ws.state.session===id)}
  })
  async function join(id){await room.enterRoom(id,'f22');return server}
  async function queue(size){await room.join(size,'su57');return server}
  async function invite(seat){
    const url=new URL('/api/duel/'+'cd'.repeat(16),'http://localhost')
    url.searchParams.set('seat',seat)
    if(seat==='host')url.searchParams.set('jet','f22')
    await room.fetch({url:url.href})
    return server
  }
  async function custom(mode='survival'){
    const host=await join()
    send(room,host,{type:'create',name:'Lake',map:'lake',visibility:'public',capacity:4,mode})
    const all=[host]
    while(all.length<4)all.push(await join(host.state.session))
    for(const p of all)p.packets=[]
    return all
  }
  return {room,join,queue,custom,invite}
}

test('a delayed alarm cannot pair a new guest with an expired invitation',async t=>{
  const {invite}=setup(t)
  const host=await invite('host')
  host.state.last=expired
  const guest=await invite('guest')
  error(host,timeout)
  error(guest,'The room is closed or the invitation has expired.')
  assert.ok(!host.packets.some(p=>p.type==='paired'))
})

for(const rematch of [false,true]){
  test('an inactive friend cannot be launched into '+(rematch?'a rematch':'the first duel'),async t=>{
    const {room,invite}=setup(t)
    const host=await invite('host'),guest=await invite('guest')
    if(rematch){
      ready(room,host)
      await ready(room,guest)
      send(room,guest,{type:'down',cause:'quit',round:1})
      assert.equal(host.packets.at(-1).type,'result')
    }
    ready(room,guest)
    guest.state.last=expired
    await ready(room,host)
    error(guest,timeout)
    assert.deepEqual(host.packets.at(-1),{type:'left'})
    assert.equal(host.packets.filter(p=>p.type==='start').length,Number(rematch))
  })
}

test('simultaneous lobby exits never send a roster without a host',async t=>{
  const {room,custom}=setup(t)
  for(const first of [0,1]){
    const seats=await custom()
    seats[0].readyState=seats[1].readyState=3
    room.leave(seats[first])
    if(first===1)ready(room,seats[2])
    room.leave(seats[1-first])
    for(const p of seats.slice(2))assert.deepEqual(p.packets,[{type:'error',message:closed}])
  }
})

for(const mode of ['teams','survival']){
  test(mode+' replaces an expired guest before launch and protects the new occupant',async t=>{
    const {room,join,custom}=setup(t)
    const [host,old,a,b]=await custom(mode)
    for(const p of [host,old,a])ready(room,p)
    old.state.last=expired
    const {rooms}=await room.directory().json()
    assert.equal(rooms[0].count,3)
    if(mode==='survival'){
      await ready(room,b)
      await room.alarm()
      assert.ok(!host.state.round)
      assert.equal(host.packets.at(-1).players.length,3)
    }
    const guest=await join(host.state.session)
    error(old,timeout)
    assert.equal(guest.state.slot,old.state.slot)
    if(!b.state.ready)ready(room,b)
    await ready(room,guest)
    assert.ok(host.state.live&&guest.state.live)
    const before=host.packets.length
    room.leave(old)
    assert.equal(host.packets.length,before)
    // Admission checks must leave both active pilots and observers alone.
    room.eliminate(host,host.deserializeAttachment(),'gun')
    host.state.last=guest.state.last=expired
    error(await join(host.state.session),'This room is already in use.')
    assert.equal(host.readyState,1)
    assert.ok(guest.state.live)
  })
}

test('an expired waiting host cannot be revived by readiness or a new arrival',async t=>{
  const {room,join,custom}=setup(t)
  for(const action of ['ready','join','ping']){
    const [host,a,b,last]=await custom()
    for(const p of [host,a,b])ready(room,p)
    host.state.last=expired
    assert.deepEqual((await room.directory().json()).rooms,[])
    if(action==='ready')await ready(room,last)
    if(action==='join')error(await join(host.state.session),'The room is closed or the invitation has expired.')
    if(action==='ping')send(room,host,{type:'ping'})
    error(host,timeout)
    for(const p of [a,b,last])error(p,closed)
  }
})

test('a new public ticket cannot revive an expired opponent or join a running cohort',async t=>{
  const {room,queue}=setup(t)
  const expiredTicket=await queue(1)
  expiredTicket.state.last=expired-1
  const fresh=await queue(1)
  await room.alarm()
  error(expiredTicket,timeout)
  assert.notEqual(fresh.state.session,expiredTicket.state.session)
  assert.deepEqual(fresh.packets,[{type:'queue',size:1,count:1}])
  const second=await queue(1)
  assert.ok(second.state.live&&fresh.state.live)
  fresh.state.last=expired
  const next=await queue(1)
  assert.equal(next.packets[0].count,1)
  assert.ok(fresh.state.live)
})

test('expiry in the middle of a queue preserves FIFO and the exact idle cutoff',async t=>{
  const {queue}=setup(t)
  const first=await queue(2),old=await queue(2),second=await queue(2)
  old.state.last=expired
  first.state.last=expired+1
  const third=await queue(2)
  error(old,timeout)
  assert.equal(third.packets.at(-1).count,3)
  const fourth=await queue(2)
  const group=[first,second,third,fourth]
  assert.deepEqual(group.map(p=>p.state.slot),[0,1,2,3])
  assert.ok(group.every(p=>p.state.live&&p.state.round===first.state.round))
})

async function launch(t,mode){
  const {room,invite,queue,custom,join}=setup(t)
  const seats=mode==='invite'?[await invite('host'),await invite('guest')]:
    mode==='queue'?[await queue(1),await queue(1)]:await custom(mode)
  if(mode!=='queue')for(const p of seats)await ready(room,p)
  const round=seats[0].state.round
  for(const p of seats){
    assert.ok(p.state.live&&p.state.round===round)
    p.state.playAt=now-10_000
    p.packets=[]
  }
  const play=(p,n)=>send(room,p,{type:'play',round,data:{type:'flare',target:1,n,offset:[0,0,0]}})
  const down=p=>send(room,p,{type:'down',round,cause:'ground'})
  return {room,seats,play,down,join}
}

for(const mode of ['invite','queue','teams','survival']){
  test(mode+' accepts flight at 11,999 ms but cannot revive a silent pilot at 12,000 ms',async t=>{
    const {room,seats:[a,b],play}=await launch(t,mode)
    a.state.lastPlay=now-11_999
    await play(a,1)
    assert.equal(a.state.lastPlay,now)
    assert.equal(b.packets[0].type,'play')
    // A recent ping does not extend the deadline for flight updates.
    a.state.lastPlay=now-12_000
    await play(a,2)
    await room.alarm()
    error(a,flightTimeout)
    assert.equal(b.packets.filter(m=>m.type==='play').length,1)
    if(mode==='invite')assert.equal(b.packets.at(-1).type,'left')
    else assert.deepEqual(b.packets.filter(m=>m.type==='eliminated').map(m=>m.slot),[0])
  })
}

for(const mode of ['invite','queue','teams']){
  test(mode+' settles a silent opponent before a fresh loss can award them a win',async t=>{
    const {seats:[a,b,wing],down}=await launch(t,mode)
    if(wing)await down(wing)
    a.state.lastPlay=now-13_000
    await down(b)
    error(a,flightTimeout)
    if(mode==='invite')assert.deepEqual(b.packets,[{type:'left'}])
    else{
      const results=b.packets.filter(m=>m.type==='result')
      assert.equal(results.length,1)
      assert.ok(results[0].won)
      assert.equal(results[0].cause,'quit')
      assert.ok(!b.packets.some(m=>m.type==='eliminated'&&m.slot===1))
      if(wing)assert.ok(!b.state.round&&b.state.host)
    }
  })
}

for(const mode of ['teams','survival'])for(const idle of [44_999,45_000]){
  test(mode+' rematch after an eliminated host is idle for '+idle+' ms',async t=>{
    const {room,seats:[host,b,c,d],down,join}=await launch(t,mode)
    const round=host.state.round,expiredHost=idle===45_000
    await down(host)
    if(mode==='survival')await down(d)
    host.state.last=now-idle
    // The final loss (a draw in survival) arrives before the idle alarm.
    await down(c)
    if(mode==='survival')await down(b)
    await room.alarm()
    for(const p of [b,c,d]){
      const roster=p.packets.at(-1)
      assert.equal(roster.type,'room')
      assert.equal(roster.players.length,expiredHost?3:4)
      assert.deepEqual(roster.players.filter(s=>s.host).map(s=>s.slot),[expiredHost?1:0])
      assert.equal(p.packets.filter(m=>m.type==='result').length,1)
    }
    if(expiredHost){
      error(host,observerTimeout)
      assert.ok(!host.packets.some(p=>p.type==='room'||p.type==='result'))
    }
    const first=expiredHost?await join(b.state.session):host
    assert.equal(first.state.slot,0)
    const seats=[first,b,c,d]
    for(const p of seats)await ready(room,p)
    if(expiredHost)room.leave(host) // delayed close cannot evict the replacement
    assert.ok(seats.every(p=>p.state.live&&p.state.round===round+1))
  })
}

test('an idle observer leaves only their own seat on an alarm or a late ping',async t=>{
  const {room,seats:[host,b,c,d],down}=await launch(t,'survival')
  await down(host)
  await down(b)
  host.state.last=b.state.last=expired
  await send(room,b,{type:'ping'})
  await room.alarm()
  for(const p of [host,b])error(p,observerTimeout)
  for(const p of [c,d]){
    assert.ok(p.state.live)
    assert.deepEqual(p.state.alive,[2,3])
    assert.equal(p.packets.length,2)
  }
})

test('a backdated final disconnect does not revive observers at rematch time',async t=>{
  const {room,seats:[host,b,c,d],down}=await launch(t,'teams')
  await down(host)
  await down(b)
  host.state.last=b.state.last=expired
  c.state.lastPlay=now-13_000
  c.readyState=3
  await room.leave(c)
  error(host,observerTimeout)
  error(b,observerTimeout)
  assert.equal(d.packets.at(-2).won,true)
  assert.deepEqual(d.packets.at(-1).players.map(p=>[p.slot,p.host]),[[3,true]])
})

test('a host expiring during the survival draw window cannot close the winner’s lobby',async t=>{
  const {room,seats:[host,b,c,d],down}=await launch(t,'survival')
  await down(host)
  await down(c)
  host.state.last=expired+251
  await down(d)
  Date.now.mock.mockImplementation(()=>now+251)
  await room.alarm()
  error(host,observerTimeout)
  for(const p of [b,c,d]){
    assert.equal(p.packets.at(-2).winnerSlot,1)
    assert.deepEqual(p.packets.at(-1).players.map(s=>[s.slot,s.host]),[[1,true],[2,false],[3,false]])
  }
})

for(const delay of [250,251])for(const event of ['loss','disconnect']){
  test('survival uses the expiry instant for a '+event+' '+delay+' ms after a silent opponent',async t=>{
    const {room,seats:[a,b,c,d],down}=await launch(t,'survival')
    await down(c)
    await down(d)
    a.state.lastPlay=now-12_000-delay
    const remaining=event==='loss'?[b,c,d]:[c,d]
    if(event==='loss')await down(b)
    else{
      b.readyState=3 // getWebSockets may no longer include the closing seat.
      await room.leave(b)
    }
    await room.alarm()
    error(a,flightTimeout)
    for(const p of remaining){
      const results=p.packets.filter(m=>m.type==='result')
      assert.equal(results.length,1)
      assert.equal(results[0].draw,delay===250)
      assert.equal(results[0].winnerSlot,delay===250?null:1)
      assert.equal(p.state.round,0)
      assert.equal(p.packets.at(-1).players.length,remaining.length)
    }
  })
}

test('one delayed alarm processes silent pilots in expiry order and leaves their replacements alone',async t=>{
  const {room,seats:[a,b,c,d],join,down}=await launch(t,'survival')
  await down(c)
  await down(d)
  const round=a.state.round
  // Slot 1 timed out first. Slot 0 remained connected past the draw window.
  a.state.lastPlay=now-12_000
  b.state.lastPlay=now-12_251
  await room.alarm()
  error(b,flightTimeout)
  for(const p of [a,c,d]){
    assert.deepEqual(p.packets.filter(m=>m.type==='eliminated').map(m=>m.slot),[2,3,1])
    assert.equal(p.packets.at(-2).winnerSlot,0)
    assert.equal(p.packets.at(-1).type,'room')
  }
  const replacement=await join(a.state.session)
  assert.equal(replacement.state.slot,1)
  for(const p of [a,replacement,c,d])await ready(room,p)
  assert.equal(a.state.round,round+1)
  room.leave(b)
  await down(a) // delayed packet from the old round
  await room.alarm()
  assert.ok([a,replacement,c,d].every(p=>p.state.live&&p.packets.at(-1).type==='start'))
})
