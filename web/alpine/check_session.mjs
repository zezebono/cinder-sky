import {test} from 'node:test'
import assert from 'node:assert/strict'
import {openSession} from '../public/src/session.js'

const id='87bc715dd0b60cc4c0f30c1683cf7b72'
function setup(t,seat='host',origin='https://test.example',token=id){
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
  const session=openSession({id:token,seat,jet:'su57',onEvent:msg=>events.push(msg)})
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
