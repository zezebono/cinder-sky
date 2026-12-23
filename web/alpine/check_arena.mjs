import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {advanceFlight,createFlight,createBoundary,updateBoundary,lakeArena} from '../public/src/flight.js'
import {createDuelPilot,spawnDuelRival} from '../public/src/duelPilot.js'
import {createMatch,describeResult} from '../public/src/match.js'

const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(s,c,next){return s==='three'?{shortCircuit:true,url:three}:next(s,c)}})
const {formationFlight}=await import('../public/src/squad.js')
const T=await import('three')
const {createRehearsal}=await import('../public/src/rehearsal.js')
const {createBurst}=await import('../public/src/burst.js')
const flat=()=>0
const close=(value,target)=>assert.ok(Math.abs(value-target)<1e-8,`${value} vs ${target}`)
const {east,west,north,south,warning,grace,ceiling}=lakeArena
const mid=(north+south)/2
const at=(east,south,heading=0)=>({east,south,heading,altitude:1800})

test('both aircraft, the AI and all team slots start clear of the lake perimeter',()=>{
  assert.ok(east-west<18432&&south-north<18432)
  for(const plane of [0,1]){
    const pilot=createFlight(plane,{altitude:1800})
    const actors=[pilot,spawnDuelRival(1-plane,pilot,flat)]
    for(const size of [1,2,3])for(let slot=0;slot<size*2;slot++)
      actors.push(formationFlight({slot,jet:plane?'su57':'f22'},size,flat))
    for(const state of actors){
      const b=createBoundary(state)
      assert.ok(!b.outside&&!b.warning&&!b.nearCeiling)
      assert.equal(b.margin,6500)
      assert.equal(b.remaining,grace)
    }
  }
})

test('warning band, boundary line and relative return vector on all four sides',()=>{
  for(const [x,z,ux,uz] of [[west,mid,1,0],[east,mid,-1,0],[0,north,0,1],[0,south,0,-1]]){
    const heading=9*Math.PI+.16
    const point=d=>at(x+d*ux,z+d*uz,heading)
    const b=createBoundary(point(warning+1))
    assert.equal(b.warning,false)
    for(const d of [warning,500,1,0,-1,-800]){
      assert.equal(updateBoundary(b,point(d),.01),b)
      assert.equal(b.warning,true)
      assert.equal(b.outside,d<0)
      assert.equal(b.margin,d)
      close(-Math.sin(b.bearing),ux)
      close(-Math.cos(b.bearing),uz)
      assert.ok(Math.abs(b.turn)<=Math.PI)
      close(-Math.sin(heading+b.turn),ux)
      close(-Math.cos(heading+b.turn),uz)
    }
  }
})

test('corner warnings point diagonally inwards and grazing a corner cannot reset the timer',()=>{
  for(const x of [west,east])for(const z of [north,south]){
    const u=Math.sign(x),v=Math.sign(z-mid)
    const b=createBoundary(at(x+30*u,z+30*v))
    close(b.margin,-Math.hypot(30,30))
    close(-Math.sin(b.bearing),-u*Math.SQRT1_2)
    close(-Math.cos(b.bearing),-v*Math.SQRT1_2)
    updateBoundary(b,at(x+20*u,z-20*v),3)
    updateBoundary(b,at(x-20*u,z+20*v),.2)
    close(b.remaining,grace-3.2)
    updateBoundary(b,at(x-20*u,z-20*v),.2)
    assert.equal(b.remaining,grace)
  }
})

test('touching a corner between frames or exactly on a paused frame costs the same exit time',()=>{
  for(const x of [west,east])for(const z of [north,south]){
    const u=Math.sign(x),v=Math.sign(z-mid)
    const tangent=d=>at(x+d*u,z-d*v)
    for(const hz of [30,60,120]){
      const b=createBoundary(tangent(2))
      updateBoundary(b,tangent(2),grace-.025)
      // All three paths span 1/30 s. Only the slower one skips the vertex.
      for(let i=1;i<=hz/30;i++){
        const d=2-120*i/hz
        updateBoundary(b,tangent(d),1/hz)
        if(d===0)updateBoundary(b,tangent(0),0)
        close(b.remaining,Math.max(0,.025-i/hz))
      }
      assert.ok(b.expired)
    }
  }
})

test('a pilot returning along the edge must cross into the arena to renew grace',()=>{
  const b=createBoundary(at(east+2,north))
  updateBoundary(b,at(east+2,north),grace-1)
  updateBoundary(b,at(east-2,north),.02)
  updateBoundary(b,at(east-22,north),.1)
  close(b.remaining,.88)
  updateBoundary(b,at(east-24,north+1),.02)
  assert.ok(!b.outside&&!b.expired)
  close(b.remaining,grace)
})

test('fractional crossing, pause, last-moment return and late re-entry',()=>{
  const inside=at(east-15,mid),outside=at(east+45,mid)
  const b=createBoundary(inside)
  updateBoundary(b,outside,.2)
  close(b.remaining,grace-.15)
  updateBoundary(b,outside,0)
  close(b.remaining,grace-.15)
  updateBoundary(b,outside,grace-.31)
  updateBoundary(b,inside,.2)
  assert.ok(!b.expired&&!b.outside)
  assert.equal(b.remaining,grace)
  updateBoundary(b,outside,.2)
  updateBoundary(b,outside,grace-.29)
  updateBoundary(b,inside,.2)
  assert.ok(b.expired)
  updateBoundary(b,inside,1)
  assert.ok(b.expired)
  assert.equal(b.remaining,0)
  assert.equal(createBoundary(inside).remaining,grace)
})

test('one continuous high-speed exit expires at the same simulation time at 30, 60 and 120 Hz',()=>{
  for(const fps of [30,60,120]){
    const b=createBoundary(at(0,north+400))
    for(let i=1;i<=(grace+1)*fps;i++){
      const pilot=Object.freeze(at(0,north+400-400*i/fps))
      updateBoundary(b,pilot,1/fps)
      assert.equal(b.expired,i===(grace+1)*fps)
      close(b.remaining,Math.min(grace,Math.max(0,grace+1-i/fps)))
    }
  }
})

test('no automatic turns or lower clamp, and free flight never inherits an exit timer',()=>{
  for(const plane of [0,1]){
    const state=createFlight(plane,{south:north+5,altitude:60})
    const free={...state},b=createBoundary(state)
    advanceFlight(state,{},.1,flat)
    advanceFlight(free,{},.1,flat)
    updateBoundary(b,state,.1)
    assert.ok(b.outside&&state.south<north&&!state.impact)
    assert.deepEqual(state,free)
    advanceFlight(state,{},.5,()=>61)
    assert.equal(state.impact.water,false)
    const water=createFlight(plane,{altitude:1,pathAngle:-.3,pitch:-.3})
    advanceFlight(water,{pitch:-1},.1,flat)
    assert.equal(water.impact.water,true)
    const high=createFlight(plane,{altitude:ceiling-1,speed:330,pathAngle:.4,pitch:.4})
    advanceFlight(high,{pitch:1,boost:true},.8,flat)
    assert.ok(high.altitude<=ceiling&&createBoundary(high).nearCeiling)
  }
})

test('the arena result is distinct from impact or surrender, online loss is reported once',()=>{
  const pilot=createFlight(0,{elapsed:61})
  for(const won of [true,false]){
    const round=createMatch()
    round.finish(won,'boundary',pilot)
    round.finish(!won,'missile',pilot)
    assert.equal(describeResult(round.result).reason,(won?'Enemy':'You')+' left the combat area')
  }
  const reports=[],round=createMatch({down:cause=>reports.push(cause)})
  round.finish(false,'boundary',pilot)
  round.finish(false,'ground',pilot)
  assert.deepEqual(reports,['boundary'])
  assert.equal(round.result,null)
  round.confirm(false,'boundary',pilot)
  assert.equal(round.result.cause,'boundary')
})

// The opponent baits the rival past the arena edge. Only flight inputs
// can return it, so no writes to either aircraft are allowed in pilot.step.
function exitRun(plane,speed,start,hz){
  const s=createFlight(plane,{...start,speed})
  const target=Object.freeze(createFlight(1-plane,{...start,
    east:s.east-4600*Math.sin(s.heading),south:s.south-4600*Math.cos(s.heading)}))
  const area=createBoundary(s),ai=createDuelPilot(()=>.5)
  let firstTurn=null,minMargin=Infinity,reentered=null
  for(let i=1;i<=35*hz;i++){
    const controls=ai.step(1/hz,false,false,false,target,Object.freeze({...s}),flat,Infinity,null,area)
    if(controls.move==='return')firstTurn??=area.margin
    assert.ok(Math.abs(controls.pitch)<=1&&Math.abs(controls.roll)<=1)
    assert.ok(!(controls.boost&&controls.brake))
    advanceFlight(s,controls,1/hz)
    updateBoundary(area,s,1/hz)
    minMargin=Math.min(minMargin,area.margin)
    if(minMargin<0&&!area.outside)reentered??=i/hz
    assert.ok(!s.stalled&&!s.impact&&!area.expired)
    if(firstTurn!==null&&controls.move!=='return'&&!area.outside)return {firstTurn,minMargin,reentered}
  }
  assert.fail('rival never resumed the engagement after turning back')
}

for(const [plane,name] of ['F-22','Su-57'].entries()){
  test(name+' anticipates a high-speed exit and returns from the edge under normal flight controls',()=>{
    for(const hz of [30,60,120]){
      const approach=exitRun(plane,390,at(0,north+2400),hz)
      assert.ok(approach.firstTurn>warning&&approach.minMargin>0)
      const edge=exitRun(plane,205,at(east,mid,-Math.PI/2),hz)
      assert.ok(edge.minMargin< -200&&edge.reentered>0&&edge.reentered<grace)
      const corner=exitRun(plane,335,at(west+2400,south-2400,Math.PI*.75),hz)
      assert.ok(corner.firstTurn>warning)
    }
  })
}

test('terrain and stall recovery still take precedence over AI boundary steering',()=>{
  const ai=createDuelPilot(()=>.5)
  const s=createFlight(0,{south:north+200,altitude:210})
  const a=createBoundary(s),target=createFlight(1,{south:north-600})
  const step=()=>ai.step(1/60,false,false,false,target,s,()=>510,Infinity,null,a)
  const climb=step()
  assert.equal(climb.move,'climb')
  assert.ok(climb.pitch>0)
  s.stalled=true
  const recover=step()
  assert.equal(recover.move,'recover')
  assert.ok(recover.boost&&!recover.brake&&recover.roll===0)
})

for(const [plane,jet] of ['F-22','Su-57'].entries()){
  test(jet+' stops new weapons at boundary expiry while the room result is pending',async t=>{
    const saved=Object.getOwnPropertyDescriptor(globalThis,'matchMedia')
    globalThis.matchMedia=()=>({matches:false})
    t.after(()=>{if(saved)Object.defineProperty(globalThis,'matchMedia',saved);else delete globalThis.matchMedia})
    const dt=1/60,scene=new T.Scene(),craft=new T.Group(),anchor=new T.Group()
    const camera=new T.PerspectiveCamera(72,1.6,.1,9000)
    scene.add(craft)
    craft.add(anchor)
    let cancelled=0
    const app={scene,craft,camera,plane,ground:flat,lightPanel:{anchor,set(){}},
      bay:{cancel(){cancelled++},cutToLight(){return false}},companion(){
        const body=new T.Group()
        body.add(new T.Mesh(new T.BoxGeometry(2,1,4)))
        scene.add(body)
        return body
      }}
    const deaths=[],sent=[],inbox=[],round=createMatch({seat:'host',inbox,
      send(packet){sent.push(packet)},down(cause){deaths.push(cause);return true}})
    const pilot=createFlight(plane),flare={dataset:{}},hud={dataset:{}}
    const gun=createBurst(app,()=>{})
    const game=createRehearsal(app,new URLSearchParams(),{pilot,hud,flare,
      practice:{getAttribute(){},setAttribute(){}}},()=>{},()=>{})
    assert.ok(await game.toggle(true,false,false,false,round))
    Object.assign(pilot,{flight:true,view:0,stepCount:1,elapsed:0,east:east+10})
    pilot.boundary=createBoundary(pilot)
    const motion=new T.Vector3()
    function tick(){
      motion.set(-pilot.east,-pilot.altitude,-pilot.south)
      advanceFlight(pilot,{},dt,flat)
      motion.add(new T.Vector3(pilot.east,pilot.altitude,pilot.south))
      pilot.elapsed+=dt
      pilot.steps=[{...pilot,steps:null,motion}]
      gun.advance(pilot,dt,motion)
      game.step(pilot,dt,motion,'medium')
      gun.step(pilot,dt,plane)
    }
    // The jets fly parallel on opposite sides of the eastern boundary.
    // The opponent stays in flare and lock range for the last second.
    for(let i=0;i<(grace-1)*60;i++){
      advanceFlight(pilot,{},dt,flat)
      updateBoundary(pilot.boundary,pilot,dt)
    }
    for(let i=0;i<59;i++){
      if(i%3===0)inbox.push({type:'pose',n:i+1,missile:null,guns:[],
        pose:createFlight(1-plane,{east:east-10,south:pilot.south-300,
          altitude:pilot.altitude,speed:pilot.speed,lock:0})})
      if(i===58)gun.press('KeyX')
      tick()
    }
    assert.equal(hud.dataset.boundary,'outside')
    assert.equal(flare.dataset.ready,'true')
    assert.ok(game.canPlay('medium'))
    assert.equal(pilot.burst.remaining,899)
    const shot=pilot.burst.traces.find(p=>p.age===0)
    const start=shot.point.clone()
    game.beginRound()
    tick()
    assert.equal(hud.dataset.boundary,'expired')
    game.play()
    gun.press('tap')
    gun.release('tap')
    for(let i=0;i<9;i++)tick()
    assert.equal(round.result,null)
    assert.deepEqual(deaths,['boundary'])
    assert.equal(flare.dataset.count,'6')
    assert.equal(flare.dataset.ready,'false')
    assert.equal(flare.dataset.phase,'idle')
    assert.equal(cancelled,1)
    assert.equal(game.busy,false)
    assert.equal(game.canPlay('medium'),false)
    assert.equal(pilot.burst.firing,false)
    assert.equal(pilot.burst.remaining,899)
    assert.ok(shot.swept&&shot.point.distanceTo(start)>50)
    assert.ok(!sent.some(m=>m.type==='launch'||m.type==='flare'))
    round.confirm(false,'boundary',pilot)
    tick()
    assert.equal(flare.dataset.ready,'false')
    await game.toggle(false)
    tick()
    assert.equal(hud.dataset.boundary,'off')
    assert.equal(pilot.burst.remaining,899,'a held input must not resume on its own')
    game.play()
    gun.press('KeyX')
    tick()
    assert.equal(flare.dataset.count,'5')
    assert.equal(pilot.burst.remaining,898)
  })
}
