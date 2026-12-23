import {test} from 'node:test'
import {registerHooks} from 'node:module'
import assert from 'node:assert/strict'
import {createFlight} from '../public/src/flight.js'
import {createMatch} from '../public/src/match.js'
import {openSession} from '../public/src/session.js'
import {DuelRoom} from '../hosting/online.mjs'

const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(s,c,next){
  if(s==='three')return {shortCircuit:true,url:three}
  return next(s,c)
}})
const T=await import('three')
const {createRehearsal}=await import('../public/src/rehearsal.js')
const {createBurst}=await import('../public/src/burst.js')
const ground=()=>0,dt=1/60

// Run one real flight loop through the room relay and browser session. The
// transport is in memory so multiple notices can land before the same tick.
async function fourPilots(t,mode){
  const original={WebSocket:globalThis.WebSocket,location:globalThis.location}
  let ws,game
  const out=[]
  globalThis.location={origin:'https://test.example'}
  globalThis.WebSocket=class{
    static OPEN=1
    readyState=1
    constructor(){ws=this}
    send(data){out.push(JSON.parse(data))}
    close(){this.readyState=3}
  }
  const id='0'.repeat(32),room={mode,name:'Flight',capacity:4,visibility:'private',map:'lake'}
  const seat=openSession({jet:'f22',custom:{id},onEvent(event){
    if(event.type==='eliminated')game.practice.eliminated(event)
    if(event.type==='result')game.round.confirm(event.won,event.cause,game.pilot,event)
  }})
  t.after(()=>{seat.close();Object.assign(globalThis,original)})
  const peers=Array.from({length:4},(_,slot)=>({
    state:{room,session:id,slot,size:2,jet:'f22',host:slot===0,ready:false,round:0},
    readyState:1,
    deserializeAttachment(){return structuredClone(this.state)},
    serializeAttachment(state){this.state=structuredClone(state)},
    send(data){if(slot===0)ws.onmessage({data})}
  }))
  const worker=new DuelRoom({getWebSockets:()=>peers,storage:{getAlarm(){return null},setAlarm(){}}})
  worker.showRoom(peers)
  assert.ok(seat.ready())
  worker.startRound(peers,2,0)
  const round=peers[0].state.round
  const pilot=createFlight(0),roundState=createMatch(seat),scene=new T.Scene()
  const craft=new T.Group(),anchor=new T.Group(),camera=new T.PerspectiveCamera(72,1.6,.1,9000)
  scene.add(craft)
  craft.add(anchor)
  const app={scene,craft,camera,plane:0,ground,lightPanel:{anchor,set(){}},companion(){
    const body=new T.Group()
    body.add(new T.Mesh(new T.BoxGeometry(2,1,4)))
    scene.add(body)
    return body
  }}
  const hud={dataset:{}},flare={dataset:{}}
  const practice=createRehearsal(app,new URLSearchParams(),{pilot,hud,flare,
    practice:{getAttribute(){},setAttribute(){}}},()=>{},()=>{})
  assert.ok(await practice.toggle(true,false,false,false,roundState))
  practice.deployTeam()
  Object.assign(pilot,{flight:true,view:0,stepCount:1,elapsed:0,burst:{traces:[]}})
  const motion=new T.Vector3()
  function step(gun){
    pilot.elapsed+=dt
    pilot.steps=[{...pilot,steps:null,motion}]
    gun?.advance(pilot,dt,motion)
    practice.step(pilot,dt,motion,'medium')
    gun?.step(pilot,dt,pilot.plane)
    assert.equal(hud.dataset.physics,'jolt')
  }
  game={seat,pilot,practice,round:roundState,step,app,flare}
  const relay=(slot,msg,now=10_000)=>worker.publicMessage(peers[slot],peers[slot].deserializeAttachment(),{round,...msg},now)
  const hit=(n,x,weapon='gun')=>({type:'hit',n,weapon,target:0,panel:'body',at:[x,0,-2],
    normal:[0,0,-1],direction:weapon==='gun'?[1,0,0]:[0,0,1]})
  const deliver=(from,data)=>peers[0].send(JSON.stringify({type:'play',round,from,data}))
  return {...game,out,hit,deliver,relay,retire:slot=>relay(slot,{type:'down',cause:'quit'})}
}

for(const mode of ['teams','survival'])test(mode+' stops local fire while surrender is in transit',async t=>{
  const {pilot,practice,round,step,app,flare,deliver,out,relay,retire,seat}=await fourPilots(t,mode)
  const saved=Object.getOwnPropertyDescriptor(globalThis,'matchMedia')
  globalThis.matchMedia=()=>({matches:false})
  t.after(()=>{if(saved)Object.defineProperty(globalThis,'matchMedia',saved);else delete globalThis.matchMedia})
  const gun=createBurst(app,()=>{})
  const target=mode==='teams'?1:2
  const pose=createFlight(0,{east:pilot.east,altitude:pilot.altitude,south:pilot.south-75,speed:0,lock:0})
  for(let i=0;i<60;i++){
    if(i%3===0)deliver(target,{type:'pose',target:0,n:i+1,pose,missile:null,guns:[]})
    if(i===40){gun.press('KeyX');gun.release('KeyX')}
    step(gun)
  }
  assert.equal(pilot.burst.remaining,899)
  assert.ok(practice.canPlay('medium'))
  assert.equal(flare.dataset.ready,'true')
  assert.equal(out.filter(p=>p.type==='play'&&p.data.type==='hit').length,1)
  // Hold the loss packet for 250 ms. The session already rejects packets
  // during this window, but local ammo and the result tally must also stop.
  round.finish(false,'quit',pilot)
  const loss=out.at(-1)
  assert.equal(loss.type,'down')
  assert.equal(loss.cause,'quit')
  const immediate=practice.canPlay('medium')
  practice.play()
  gun.press('KeyX')
  for(let i=0;i<15;i++)step(gun)
  assert.equal(out.at(-1),loss)
  assert.equal(seat.dead.size,0)
  assert.equal(round.result,null)
  const pending={ammo:pilot.burst.remaining,ready:practice.canPlay('medium'),flares:flare.dataset.count}
  relay(0,loss)
  retire(2)
  if(mode==='survival'){
    await retire(3)
    // A last report received after the draw window settles the prior win.
    relay(1,{type:'down',cause:'quit'},12_000)
    assert.equal(round.result.winnerSlot,1)
  }
  assert.equal(round.result.won,false)
  assert.equal(round.result.cause,'quit')
  assert.deepEqual({...pending,hits:round.result.gun},{ammo:899,ready:false,flares:'6',hits:1})
  assert.equal(immediate,false)
})

for(const mode of ['teams','survival'])test(mode+' applies pre-retirement hits once in wire order',async t=>{
  const {hit,deliver,relay,retire,step,pilot,seat}=await fourPilots(t,mode)
  relay(3,{type:'play',data:hit(1,.1)})
  step()
  assert.equal(pilot.integrity.hits.length,1)
  relay(3,{type:'play',data:hit(2,.2)})
  relay(1,{type:'play',data:hit(1,.3)})
  deliver(3,hit(2,.2)) // duplicate in the same batch
  deliver(3,hit(1,.4)) // older than the previously validated hit
  deliver(3,{...hit(3,.5),normal:[0,0,0]})
  deliver(3,{...hit(4,.6),target:1})
  if(mode==='teams')deliver(2,hit(1,.7))
  retire(3)
  assert.ok(seat.dead.has(3))
  deliver(3,hit(5,.8)) // too late, even if the sequence is fresh
  step()
  step()
  assert.deepEqual(pilot.integrity.hits.map(h=>+h.x.toFixed(2)),[.1,.2,.3])
  assert.equal(pilot.integrity.down,false)
  relay(1,{type:'play',data:hit(2,.9)})
  retire(0)
  assert.equal(seat.inbox.length,0)
})

test('a confirmed team result closes damage processing before a rematch',async t=>{
  const {hit,relay,retire,step,round,seat,pilot}=await fourPilots(t,'teams')
  retire(3)
  relay(1,{type:'play',data:hit(1,0,'missile')})
  assert.equal(seat.inbox.length,1)
  retire(1)
  assert.equal(round.result.won,true)
  assert.equal(seat.inbox.length,0)
  step()
  assert.equal(pilot.damage,0)
})

test('the last survival opponents can trade lethal hits before the next simulation step',async t=>{
  const {hit,relay,retire,step,seat,pilot,round,out}=await fourPilots(t,'survival')
  retire(1)
  retire(3)
  relay(2,{type:'play',data:hit(1,0,'missile')})
  await relay(2,{type:'down',cause:'gun'})
  assert.deepEqual([...seat.dead],[1,3,2])
  assert.equal(round.result,null)
  step()
  step()
  assert.equal(pilot.integrity?.down,true)
  const losses=out.filter(p=>p.type==='down')
  assert.equal(losses.length,1)
  assert.equal(losses[0].cause,'missile')
  relay(0,losses[0],10_017)
  assert.ok(round.result.draw&&round.result.finalPair)
  assert.equal(round.result.winnerSlot,null)
})
