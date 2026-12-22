import {test} from 'node:test'
import {registerHooks} from 'node:module'
import assert from 'node:assert/strict'
import {createFlight,advanceFlight} from '../public/src/flight.js'
import {createMatch} from '../public/src/match.js'
import {DuelRoom} from '../hosting/online.mjs'

const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(s,c,next){
  if(s==='three')return {shortCircuit:true,url:three}
  return next(s,c)
}})
const T=await import('three')
const {createNetFlight,decodeHit}=await import('../public/src/netFlight.js')
const {createRehearsal}=await import('../public/src/rehearsal.js')
const ground=()=>0,dt=1/60
const vec=(...xs)=>new T.Vector3(...xs)
const world=s=>vec(s.east,s.altitude,s.south)
function pair(plane=0){
  const seats=['host','guest'].map((seat,i)=>({
    seat,inbox:[],sent:[],deaths:[],pilot:createFlight(i?1-plane:plane),
    send(data){
      const json=JSON.stringify(data)
      assert(json.length<=4000)
      this.sent.push(data)
      seats[1-i].inbox.push(JSON.parse(json))
    },
    down(cause){this.deaths.push(cause);return true}
  }))
  return seats
}
test('both aircraft choices spawn in the same world and track the actual other pilot',()=>{
  for(const plane of [0,1]){
    const [a,b]=pair(plane)
    const own=createNetFlight(a,a.pilot,ground),peer=createNetFlight(b,b.pilot,ground)
    assert.deepEqual(own.rival,b.pilot)
    assert.deepEqual(peer.rival,a.pilot)
    const cue={}
    for(let i=0;i<240;i++){
      advanceFlight(a.pilot,{roll:1,pitch:.5,boost:true},dt,ground)
      own.transmit(dt,a.pilot,i>200?1:0)
      peer.poll()
      peer.advance(dt,cue)
      assert(world(a.pilot).distanceTo(world(peer.rival))<6)
    }
    assert.equal(a.sent.length,80)
    assert.equal(peer.lock,1)
    assert(Math.abs(peer.rival.bank)>1)
    assert(Math.abs(cue.vx)>10)
    for(let i=0;i<60;i++)peer.advance(dt,cue)
    assert.equal(peer.lock,0)
    assert(peer.stale)
    const stopped=world(peer.rival)
    peer.advance(.5,cue)
    assert(stopped.distanceTo(world(peer.rival))<.01)
  }
})
test('engine visuals are optional, stable across poses and independent of remote flight damage',()=>{
  const [a,b]=pair()
  const own=createNetFlight(a,a.pilot,ground),peer=createNetFlight(b,b.pilot,ground)
  const {rival}=peer
  a.pilot.damage=.37
  function exchange(extra){
    own.transmit(.05,a.pilot,.5)
    Object.assign(b.inbox[0].pose,extra)
    assert.equal(peer.poll().length,1)
    peer.advance(.05,{},true)
    assert.equal(rival.integrity,null)
    assert.equal(rival.damage,.37)
    return a.sent.at(-1).pose
  }
  const legacy=exchange()
  assert.ok(!('engineL' in legacy)&&!('engineR' in legacy))
  assert.equal(rival.engineVisual,null)
  a.pilot.integrity={regions:{engineL:.526,engineR:0}}
  const first=exchange()
  assert.equal(first.engineL,.53)
  assert.ok(!('engineR' in first))
  const visual=rival.engineVisual
  assert.deepEqual(visual,{engineL:.53,engineR:0})
  a.pilot.integrity.regions.engineR=.684
  exchange()
  assert.equal(rival.engineVisual,visual)
  assert.deepEqual(visual,{engineL:.53,engineR:.68})
  a.pilot.integrity=null
  exchange({engineL:'0.5',engineR:1})
  assert.equal(rival.engineVisual,visual)
  assert.deepEqual(visual,{engineL:0,engineR:1})
  exchange()
  assert.equal(rival.engineVisual,null)
  for(const invalid of [0,-.1,1.01,NaN,Infinity,true,{},null]){
    exchange({engineL:invalid,engineR:invalid})
    assert.equal(rival.engineVisual,null)
  }
})
test('invitation relay drops bad engine values without dropping the rest of the pose',()=>{
  const state={round:1,live:true,budget:48,last:Date.now(),session:'match'}
  const socket={readyState:WebSocket.OPEN,deserializeAttachment:()=>state,serializeAttachment(){}}
  const received=[]
  const guest={...socket,send:raw=>received.push(JSON.parse(raw))}
  const room=new DuelRoom({getWebSockets:()=>[socket,guest]})
  const data={type:'pose',n:1,pose:{speed:240,engineL:.64,engineR:'0.2'}}
  room.webSocketMessage(socket,JSON.stringify({type:'play',round:1,data}))
  assert.deepEqual(received[0].data.pose,{speed:240,engineL:.64})
})
test('body roll and pitch use the maneuver pose and interpolate through the angle wrap',()=>{
  const [a,b]=pair()
  const own=createNetFlight(a,a.pilot,ground),peer=createNetFlight(b,b.pilot,ground)
  const cue={}
  a.pilot.maneuver={alpha:1.4,roll:3.13}
  own.transmit(.05,a.pilot,.8)
  peer.poll()
  peer.advance(.05,cue,true)
  assert.equal(peer.rival.pitch,1.4)
  assert.equal(peer.lock,.8)
  a.pilot.maneuver.roll=3.18
  own.transmit(.05,a.pilot,1)
  peer.poll()
  peer.advance(dt,cue)
  assert(Math.abs(peer.rival.bank)>3.1)
})
test('discard out-of-order poses and malformed inputs and preserve local marks after a turn',()=>{
  const [a,b]=pair()
  const own=createNetFlight(a,a.pilot,ground),peer=createNetFlight(b,b.pilot,ground)
  const point=Object.assign(vec(3,.1,2),{
    weapon:'gun',panel:'wingR',direction:vec(0,0,-1),normal:vec(0,0,1)
  })
  own.hit(point)
  const m=b.inbox[0]
  b.inbox.push(m,null,{...m,n:2,panel:'untrusted'},{...m,n:3,normal:[0,0,0]},
    {...m,n:4,at:[0,90,1]},{...m,n:5,weapon:'other'},{n:6,type:'pose',pose:{east:NaN}},
    {n:7,type:'intercept',p:[0,1,2],index:7,status:'flare'},{n:8,type:'launch',missile:{v:[1,1,1]}})
  const events=peer.poll()
  assert.equal(events.length,1)
  const shell=new T.Group()
  shell.rotation.set(.7,2.8,-.53,'YXZ')
  const hit=decodeHit(events[0],shell)
  assert(hit.applyQuaternion(shell.quaternion.clone().invert()).distanceTo(point)<1e-10)
  assert(hit.direction.equals(point.direction)&&hit.normal.equals(point.normal))
  assert.equal(hit.panel,'wingR')
  assert.equal(peer.poll().length,0)
})

async function rig(seat){
  const pilot=seat.pilot,scene=new T.Scene(),camera=new T.PerspectiveCamera(72,1.6,.1,9000)
  const craft=new T.Group(),anchor=new T.Group(),hud={dataset:{}},sounds=[]
  anchor.position.set(-1,-.55,0)
  craft.add(anchor)
  scene.add(craft)
  const app={scene,craft,camera,plane:pilot.plane,ground,lightPanel:{anchor,set(){}},
    companion(){
      const body=new T.Group()
      body.add(new T.Mesh(new T.BoxGeometry(2,1,4)))
      scene.add(body)
      return body
    },
    bay:{cutToLight(point,q){point.set(0,0,-2);q.copy(craft.quaternion);return true}}
  }
  const practice=createRehearsal(app,new URLSearchParams(),{pilot,hud,
    practice:{getAttribute(){},setAttribute(){}},flare:{dataset:{}}},name=>sounds.push(name),()=>{})
  const round=createMatch(seat)
  assert(await practice.toggle(true,false,false,false,round))
  if(seat.size)practice.deployTeam()
  Object.assign(pilot,{flight:true,view:0,stepCount:1,elapsed:0,burst:{traces:[]}})
  function step(moving=false){
    const before=world(pilot)
    if(moving)advanceFlight(pilot,{},dt,ground)
    const motion=world(pilot).sub(before)
    pilot.elapsed+=dt
    craft.rotation.set(pilot.pitch,pilot.heading,pilot.bank,'YXZ')
    camera.quaternion.copy(craft.quaternion)
    pilot.steps=[{...pilot,steps:null,motion}]
    practice.step(pilot,dt,motion,'medium')
  }
  return {seat,pilot,scene,sounds,hud:hud.dataset,round,practice,step}
}

test('same-model 3v3 isolates targeting, missile warnings and losses between slots',async()=>{
  const roster=Array.from({length:6},(_,slot)=>({slot,jet:'f22'}))
  const me={roster,slot:0,size:3,dead:new Set(),pilot:createFlight(0),inbox:[],sent:[],
    send(data){this.sent.push(structuredClone(data))},down(){return true}}
  const {pilot,practice,step,hud}=await rig(me)
  const sample=slot=>createFlight(0,{east:pilot.east+slot*4,altitude:pilot.altitude,south:-1250,heading:Math.PI,speed:0})
  const pose=(from,n,target)=>me.inbox.push({type:'pose',n,from,target,
    pose:{...sample(from),lock:1},missile:null,guns:[]})
  for(let n=1;n<=42;n++){
    for(let from=1;from<6;from++)pose(from,n,from%2?2:1)
    step()
  }
  const info=pilot.focus.squad
  assert.equal(info.contacts.length,5)
  assert.equal(info.target,1)
  assert.equal(hud.enemyLock,'search')
  assert.ok(practice.canPlay('medium'))
  practice.cycleTarget()
  assert.equal(info.target,3)
  assert.equal(practice.canPlay('medium'),false)
  for(let n=43;n<=80;n++){
    for(let from=1;from<6;from++)pose(from,n,from===5?0:from%2?2:1)
    step()
  }
  // A different enemy can lock and attack while our own lock stays on 3.
  assert.equal(hud.enemyLock,'locked')
  assert.equal(me.sent.at(-1).target,3)
  const launch=(from,target,z)=>me.inbox.push({type:'launch',n:81,from,target,
    missile:{p:[pilot.east,pilot.altitude,z],v:[0,0,640],seeking:true,target}})
  launch(3,2,-500)
  step()
  assert.equal(hud.missileActive,false)
  launch(1,0,-730)
  launch(5,0,-450)
  step()
  assert.equal(hud.missileActive,true)
  assert.equal(info.threats.filter(m=>m.active).length,2)
  assert.ok(pilot.focus.missile.gap<500)
  assert.ok(pilot.light.ready)
  practice.beginRound()
  step()
  assert.equal(me.sent.find(m=>m.type==='launch').missile.target,3)
  me.dead.add(3)
  practice.eliminated({slot:3,cause:'quit'})
  assert.equal(info.contacts.length,4)
  assert.ok([1,5].includes(info.target))
  assert.equal(practice.canPlay('medium'),false)
  assert.equal(practice.busy,false)
  await practice.toggle(false)
  step()
  assert.equal(pilot.focus,null)
})
async function match(distance){
  const [a,b]=await Promise.all(pair().map(rig))
  Object.assign(b.pilot,{east:0,south:-distance,altitude:1800})
  // Fixed fixtures are held stationary while testing a head-on pass.
  a.pilot.speed=b.pilot.speed=0
  const tick=(count=1)=>{for(let i=0;i<count;i++){a.step();b.step()}}
  tick(90)
  return {a,b,tick}
}
test('the first head-on pass with 50 ms delay each way retains real relative motion and gun lead',async()=>{
  const [a,b]=await Promise.all(pair(1).map(rig))
  const packets=[]
  function tick(){
    for(const player of [a,b]){
      player.step(true)
      if(!player.pilot.integrity?.down)assert(Number.isFinite(player.practice.traffic?.vz))
    }
    packets.push([a.seat.inbox.splice(0),b.seat.inbox.splice(0)])
    if(packets.length>=3){
      const [toA,toB]=packets.shift()
      a.seat.inbox.push(...toA);b.seat.inbox.push(...toB)
    }
  }
  for(let i=0;i<170;i++)tick()
  const d=world(a.pilot).distanceTo(world(b.pilot))
  assert(Math.abs(a.pilot.focus.distance-d)<20)
  assert(Math.abs(b.pilot.focus.distance-d)<20)
  assert(a.practice.canPlay('medium')&&b.practice.canPlay('medium'))
  assert(a.pilot.focus.vz>180&&b.pilot.focus.vz< -180)
  assert.equal(a.hud.enemyLock,'locked')
  a.practice.beginRound()
  for(let i=0;i<200&&!b.pilot.integrity?.down;i++)tick()
  assert(b.sounds.includes('hostileLaunch'))
  assert.equal(b.pilot.integrity?.hits[0].weapon,'missile')
})
test('two actual rehearsal loops share locks, missile flight and a single victim-reported loss',async()=>{
  const {a,b,tick}=await match(1400)
  assert.equal(a.hud.physics,'jolt')
  assert.equal(b.hud.physics,'jolt')
  assert.equal(a.hud.action,'online')
  assert(a.practice.canPlay('medium')&&b.practice.canPlay('medium'))
  assert.equal(a.hud.enemyLock,'locked')
  assert.equal(b.hud.enemyLock,'locked')
  assert.equal(a.hud.missileActive,false)
  assert(!a.sounds.includes('hostileGun'))
  a.practice.beginRound()
  tick(20)
  assert.equal(b.hud.missileActive,true)
  assert.equal(b.pilot.light.ready,false)
  tick(65)
  assert.equal(b.pilot.light.ready,true)
  assert(b.pilot.focus.missile.gap<600)
  tick(80)
  assert.deepEqual(a.seat.deaths,[])
  assert.deepEqual(b.seat.deaths,['missile'])
  assert.equal(a.seat.sent.filter(p=>p.type==='hit').length,1)
  assert.equal(b.pilot.integrity.down,true)
  assert.equal(a.round.result,null)
  a.round.confirm(true,'missile',a.pilot)
  b.round.confirm(false,'missile',b.pilot)
  tick()
  assert.equal(a.hud.focus,'destroyed')
  assert.equal(a.round.result.missile,1)
  assert.equal(b.round.result.won,false)
})
test('a timely flare changes the actual swept missile path and reports the same intercept on both screens',async()=>{
  const {a,b,tick}=await match(500)
  b.practice.beginRound()
  a.practice.play()
  tick(65)
  assert(a.seat.sent.some(p=>p.type==='flare'))
  assert.equal(a.pilot.light.count,5)
  assert.equal(b.hud.contact,'spark')
  assert.equal(a.hud.missileStatus,'flare')
  assert.equal(a.pilot.damage,0)
  assert.equal(b.seat.sent.some(p=>p.type==='hit'),false)
  tick(145)
  assert.equal(a.hud.missileStatus,'idle')
  assert.equal(b.hud.stars,false)
})
test('gun traces damage the receiver exactly once and never fire an AI return burst',async()=>{
  const {a,b,tick}=await match(140)
  a.pilot.burst.traces=[{age:dt,last:vec(0,0,-135),point:vec(0,0,-148),swept:true,dir:vec(0,0,-1)}]
  tick(10)
  assert.equal(b.pilot.integrity.hits.length,1)
  assert.equal(b.pilot.integrity.hits[0].weapon,'gun')
  assert(b.pilot.damage>0&&!b.pilot.integrity.down)
  assert.equal(b.hud.damage,a.hud.loss)
  assert.equal(a.pilot.damage,0)
  assert(b.sounds.includes('hostileGun'))
  assert.equal(a.hud.returnShots,0)
  b.pilot.impact={water:true}
  tick(3)
  assert.deepEqual(b.seat.deaths,['water'])
  a.round.confirm(true,'water',a.pilot)
  tick()
  assert.equal(a.hud.focus,'destroyed')
})
