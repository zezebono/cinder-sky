import {test} from 'node:test'
import assert from 'node:assert/strict'
import {openSession} from '../public/src/session.js'

const id='87bc715dd0b60cc4c0f30c1683cf7b72'
function setup(t,seat='host',origin='https://test.example',token=id,size=0,custom=null){
  const events=[],sent=[]
  let ws
  const {WebSocket,location}=globalThis
  globalThis.location={origin}
  globalThis.WebSocket=class{
    static OPEN=1
    readyState=1
    bufferedAmount=0
    constructor(url){this.url=url;ws=this}
    send(text){sent.push(JSON.parse(text))}
    emit(type,fields={}){this.onmessage({data:JSON.stringify({type,...fields})})}
    close(){this.readyState=3;this.onclose()}
  }
  const session=openSession({id:token,seat,jet:'su57',size,custom,onEvent:msg=>events.push(msg)})
  if(size)session.connect()
  t.after(()=>{session.close();Object.assign(globalThis,{WebSocket,location})})
  function pair(){
    ws.emit('welcome',{seat,jet:seat==='host'?'su57':'f22'})
    ws.emit('paired')
  }
  function start(){
    pair()
    session.ready()
    ws.emit('start',{round:1})
  }
  return {ws,session,events,sent,pair,start}
}

const settings={name:'Cloud Nine',visibility:'private',map:'lake',mode:'teams',capacity:2}
const players=[{slot:0,jet:'su57',ready:false,host:true},{slot:1,jet:'f22',ready:false,host:false}]
const state={...settings,id,slot:0,players}
const startRoom={slot:0,size:1,roster:players,round:88}

function survival(t,capacity,slot=0){
  const {ws,session,events}=setup(t,'guest',undefined,undefined,0,{id})
  const members=Array.from({length:capacity},(_,i)=>({slot:i,jet:i%2?'f22':'su57',ready:false,host:i===0}))
  const room={...state,capacity,slot,mode:'survival',players:members}
  const start={slot,round:81,size:capacity/2,roster:members}
  ws.emit('room',room)
  return {ws,session,events,room,start}
}

for(const count of [4,6]){
  test(count+'-pilot survival accepts hits from every rival and bars re-entry until rematch',t=>{
    const {ws,session,events,room,start}=survival(t,count)
    assert.equal(session.mode,'survival')
    assert.ok(session.ready())
    ws.emit('start',start)
    for(let from=0;from<count;from++){
      ws.emit('play',{round:81,from,data:{type:'hit',target:0,from:0}})
      ws.emit('play',{round:81,from,data:{type:'hit',target:1}})
    }
    assert.deepEqual(session.inbox.splice(0).map(m=>m.from),Array.from({length:count-1},(_,i)=>i+1))
    for(let i=0;i<count-1;i++){
      ws.emit('eliminated',{slot:i,round:81,cause:'ground'})
      assert.equal(session.send({type:'pose'}),false)
      assert.equal(session.ready(),false)
      assert.equal(session.down('missile'),false)
      ws.emit('play',{round:81,from:count-1,data:{type:'hit',target:0}})
      assert.equal(session.inbox.length,0)
    }
    ws.emit('result',{round:81,won:false,winnerSlot:count-1,cause:'ground',draw:false})
    assert.equal(events.at(-1).winnerSlot,count-1)
    ws.emit('room',room)
    assert.ok(session.ready())
    ws.emit('start',{...start,round:82})
    assert.equal(session.dead.size,0)
    ws.emit('eliminated',{slot:1,round:81,cause:'gun'})
    assert.equal(session.dead.size,0)
    assert.equal(session.send({type:'pose'}),true)
  })
}

test('a survival draw requires no survivor and a winning result must identify the survivor',t=>{
  const {ws,session,events,start}=survival(t,4)
  session.ready()
  ws.emit('start',start)
  for(const slot of [1,2,3,0])ws.emit('eliminated',{slot,round:81,cause:'missile'})
  ws.emit('result',{round:81,won:false,winnerSlot:null,draw:true,cause:'missile'})
  assert.equal(events.at(-1).draw,true)
})

for(const [label,packet] of [
  ['unexpected pilot',{winnerSlot:2,draw:false,won:false}],
  ['conflicting personal result',{winnerSlot:0,draw:false,won:false}],
  ['premature draw',{winnerSlot:null,draw:true,won:false}]
])test('rejects a survival result with '+label,t=>{
  const {ws,session,events,start}=survival(t,4)
  session.ready()
  ws.emit('start',start)
  for(const slot of [1,2,3])ws.emit('eliminated',{slot,round:81,cause:'gun'})
  ws.emit('result',{round:81,cause:'gun',...packet})
  assert.equal(events.at(-1).type,'error')
})

test('custom room mode and capacity stay fixed and survival requires four or six pilots',t=>{
  const {events}=survival(t,2)
  assert.equal(events.at(-1).type,'error')
})
for(const change of [{mode:'teams'},{capacity:6}])test('rejects a room changing its '+Object.keys(change)[0],t=>{
  const {ws,events,room}=survival(t,4)
  ws.emit('room',{...room,...change})
  assert.equal(events.at(-1).type,'error')
})

test('room settings go in the opening message and rematches reuse the socket, clearing losses',t=>{
  const {ws,session,sent,events}=setup(t,'host',undefined,undefined,0,{settings})
  assert.equal(ws.url,'wss://test.example/api/rooms?jet=su57')
  ws.onopen()
  assert.deepEqual(sent.shift(),{type:'create',...settings})
  assert.equal(session.ready(),false)
  ws.emit('room',state)
  assert.equal(session.select('su57',0),true)
  assert.equal(session.ready(),false)
  ws.emit('room',state)
  assert.equal(session.select('su57',3),false)
  assert.equal(session.ready(),true)
  assert.equal(session.select('f22',0),false)
  ws.emit('start',startRoom)
  assert.equal(session.down('boundary'),true)
  ws.emit('eliminated',{round:88,slot:0,cause:'boundary'})
  ws.emit('result',{round:88,won:false,cause:'boundary'})
  assert.equal(events.at(-1).type,'result')
  assert.equal(ws.readyState,1)
  ws.emit('room',state)
  assert.equal(session.send({type:'pose'}),false)
  assert.equal(session.ready(),true)
  ws.emit('start',startRoom)
  assert.equal(events.at(-1).type,'room')
  ws.emit('start',{...startRoom,round:89})
  assert.equal(session.dead.size,0)
  assert.equal(session.send({type:'pose'}),true)
  assert.equal(sent.at(-1).round,89)
})

test('the server assigns slots and rejects forged room or aircraft switches',t=>{
  const {ws,session,events}=setup(t,'guest',undefined,undefined,0,{id})
  assert.equal(ws.url,'wss://test.example/api/rooms/'+id+'?jet=su57')
  ws.emit('room',{...state,slot:1})
  assert.equal(session.jet,'f22')
  assert.equal(session.slot,1)
  ws.emit('room',{...state,players:[players[0],players[0]]})
  assert.equal(events.at(-1).type,'error')
  assert.equal(ws.readyState,3)
})

test('a launch already confirmed by the server survives a simultaneous unready click',t=>{
  const {ws,session,events}=setup(t,'host',undefined,undefined,0,{settings})
  ws.emit('room',state)
  session.ready()
  session.ready(false)
  ws.emit('start',startRoom)
  assert.equal(events.at(-1).type,'start')
})

test('same-origin host, two ready rounds, no stale packets or extra terminal reports',t=>{
  const {ws,session,events,sent,pair}=setup(t)
  assert.equal(ws.url,'wss://test.example/api/duel/'+id+'?seat=host&jet=su57')
  assert.equal(session.ready(),false)
  pair()
  assert.equal(session.ready(),true)
  assert.equal(session.ready(),false)
  assert.equal(session.send({}),false)
  ws.emit('start',{round:1})
  const pose={type:'pose',east:42}
  assert.ok(session.send(pose))
  ws.emit('play',{round:1,data:pose})
  assert.deepEqual(session.inbox,[pose])
  assert.equal(session.down('bad'),false)
  assert.ok(session.down('ground'))
  assert.equal(session.down('debris'),false)
  assert.deepEqual(sent,[{type:'ready'},{type:'play',round:1,data:pose},{type:'down',round:1,cause:'ground'}])
  const loss={round:1,cause:'ground',won:false}
  ws.emit('result',loss)
  ws.emit('result',loss)
  assert.ok(session.ready())
  ws.emit('start',{round:2})
  ws.emit('result',loss)
  ws.emit('play',{round:1,data:pose})
  assert.deepEqual(session.inbox,[])
  assert.ok(session.down('quit'))
  assert.deepEqual(sent.at(-1),{type:'down',round:2,cause:'quit'})
  assert.deepEqual(events.map(msg=>msg.type),['welcome','paired','start','result','start'])
})

test('a boundary loss is reported once, then a private rematch can start',t=>{
  const {ws,session,events,sent,start}=setup(t)
  start()
  assert.ok(session.down('boundary'))
  assert.equal(session.down('boundary'),false)
  assert.deepEqual(sent.at(-1),{type:'down',round:1,cause:'boundary'})
  const loss={round:1,cause:'boundary',won:false}
  ws.emit('result',loss)
  assert.deepEqual(events.at(-1),{type:'result',...loss})
  assert.ok(session.ready())
  ws.emit('start',{round:2})
  ws.emit('result',loss)
  ws.emit('result',{round:2,cause:'boundary',won:true})
  assert.deepEqual(events.at(-1),{type:'result',round:2,cause:'boundary',won:true})
})

test('public boundary eliminations leave teammates flying until the server result',t=>{
  const {ws,session,events,sent}=setup(t,'host','https://test.example',id,2)
  const roster=[0,1,2,3].map(slot=>({slot,jet:'su57'}))
  ws.emit('start',{round:7,size:2,slot:0,roster})
  const exit={round:7,slot:2,cause:'boundary'}
  ws.emit('eliminated',exit)
  ws.emit('eliminated',exit)
  assert.deepEqual(session.dead,new Set([2]))
  assert.ok(session.send({type:'pose'}))
  assert.ok(session.down('boundary'))
  assert.deepEqual(sent.at(-1),{type:'down',round:7,cause:'boundary'})
  ws.emit('eliminated',{...exit,slot:0})
  assert.equal(session.send({type:'pose'}),false)
  ws.emit('result',{round:7,cause:'boundary',won:false})
  assert.deepEqual(events.map(e=>e.type),['start','eliminated','eliminated','result'])
  assert.deepEqual(events.at(-1),{type:'result',round:7,cause:'boundary',won:false})
  assert.equal(ws.readyState,3)
})

test('guest does not select a jet and prioritizes hit events over replaceable poses',t=>{
  const {ws,session,sent,start}=setup(t,'guest','http://localhost:8787')
  assert.equal(ws.url,'ws://localhost:8787/api/duel/'+id+'?seat=guest')
  start()
  ws.bufferedAmount=9000
  assert.equal(session.send({type:'pose'}),false)
  assert.equal(session.send({type:'hit',large:'\u20ac'.repeat(1500)}),false)
  assert.ok(session.send({type:'hit'}))
  assert.equal(sent.length,2)
  ws.onmessage({data:'{'})
  for(const data of [null,1,[],{type:'hit'}])ws.emit('play',{round:1,data})
  for(let i=0;i<100;i++)ws.emit('play',{round:1,data:{type:'pose',i}})
  assert.equal(session.inbox.length,80)
  assert.equal(session.inbox[0].type,'hit')
  assert.equal(session.inbox[1].i,21)
  assert.equal(session.inbox.at(-1).i,99)
})

test('resuming a tab preserves hits and fresh events but drops obsolete cues',t=>{
  const {ws,session,start}=setup(t)
  let time=20000
  t.mock.method(Date,'now',()=>time)
  start()
  const emit=(type,n)=>ws.emit('play',{round:1,data:{type,n}})
  emit('pose',1);emit('hit',2);emit('launch',3);emit('flare',4)
  time+=1250
  emit('hit',5);emit('intercept',6);emit('pose',7);emit('flare',8)
  time+=100
  session.discardStale()
  assert.deepEqual(session.inbox.map(m=>m.n),[2,5,6,7,8])
  time+=100
  session.discardStale()
  assert.deepEqual(session.inbox.map(m=>m.n),[2,5])
})

test('heartbeats in lobby, match and results; silent network fails only once',t=>{
  t.mock.timers.enable({apis:['Date','setInterval']})
  const {ws,session,sent,events,pair}=setup(t)
  pair()
  t.mock.timers.tick(10000)
  assert.deepEqual(sent.at(-1),{type:'ping'})
  session.ready()
  ws.emit('start',{round:1})
  t.mock.timers.tick(10000)
  assert.deepEqual(sent.at(-1),{type:'ping'})
  ws.emit('result',{round:1,cause:'gun',won:true})
  t.mock.timers.tick(10000)
  assert.equal(sent.filter(m=>m.type==='ping').length,3)
  ws.emit('pong')
  t.mock.timers.tick(30000)
  assert.equal(events.at(-1).type,'result')
  t.mock.timers.tick(5000)
  ws.onerror()
  assert.equal(events.at(-1).type,'error')
  assert.equal(events.length,5)
})

test('left is final, including when the browser closes the socket immediately after',t=>{
  const {ws,events,start}=setup(t)
  start()
  ws.emit('left')
  ws.onclose()
  assert.deepEqual(events.map(m=>m.type),['welcome','paired','start','left'])
})

test('server rejection preserves its explanation through a subsequent disconnect',t=>{
  const {ws,events}=setup(t,'guest')
  const message='This room is already in use.'
  ws.emit('error',{message})
  ws.onclose()
  assert.deepEqual(events,[{type:'error',message}])
})

test('a handshake that hangs is timed out even before the first welcome',t=>{
  t.mock.timers.enable({apis:['Date','setInterval']})
  const {ws,events,sent}=setup(t)
  t.mock.timers.tick(15000)
  ws.emit('welcome',{seat:'host',jet:'su57'})
  assert.equal(events.length,1)
  assert.equal(events[0].type,'error')
  assert.deepEqual(sent,[])
})

test('leaving suppresses callbacks and pending timeouts',t=>{
  t.mock.timers.enable({apis:['Date','setInterval']})
  const {ws,session,events,sent}=setup(t)
  session.close()
  ws.emit('left')
  t.mock.timers.tick(60000)
  assert.deepEqual(events,[])
  assert.deepEqual(sent,[])
})

test('a broken invitation fails asynchronously without creating a socket',async t=>{
  const {ws,events}=setup(t,'guest','https://test.example','bad/id')
  assert.equal(ws,undefined)
  assert.equal(events.length,0)
  await Promise.resolve()
  assert.equal(events.at(-1).type,'error')
})
