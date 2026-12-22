import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {pursuit,screened} from '../public/src/pursuit.js'
import {advanceFlight,createFlight} from '../public/src/flight.js'
import {beginManeuver} from '../public/src/maneuvers.js'
import {createRival,spawnRival} from '../public/src/rounds.js'

const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(spec,ctx,next){return spec==='three'?{shortCircuit:true,url:three}:next(spec,ctx)}})
const T=await import('three')
const {inbound}=await import('../public/src/inbound.js')
const flat=()=>0

function run(plane,hz){
  const h=1/hz,s=createFlight(plane,{flight:true}),self=spawnRival(1-plane,s,-620,flat)
  const cue={},events=[],rival=createRival(()=>.5)
  const sight=pursuit(cue,name=>events.push(name))
  function advance(seconds,controls={},ground=flat){
    for(let n=0;n<Math.round(seconds*hz);n++){
      const action=rival.step(h,false,false,false,sight.target??s,self,-620)
      advanceFlight(self,action,h)
      advanceFlight(s,controls,h)
      const x=self.east-s.east,y=self.altitude-s.altitude,z=self.south-s.south
      s.maneuverKind=s.maneuver?.kind
      s.maneuverRate=s.maneuver?.rate??0
      s.nose=s.pitch+(s.maneuver?.alpha??0)
      sight.observe(h,s,self,screened(ground,s,x,y,z),Math.hypot(x,y,z),true)
      sight.warn(h,true)
    }
  }
  advance(.75)
  assert.equal(cue.enemyLock,'acquiring')
  assert.equal(events.length,0)
  advance(.45)
  assert.equal(cue.enemyLock,'locked')
  assert.deepEqual(events,['painted'])
  assert.equal(sight.armed,false)
  return {advance,cue,events,self,s,sight}
}

for(const [plane,name] of ['F-22','Su-57'].entries()){
  test(name+' loses a hostile lock on a burst of acceleration, and has to be found again',()=>{
    for(const hz of [30,60,120]){
      const {advance,cue,events,sight}=run(plane,hz)
      advance(.12,{boost:true})
      assert.equal(cue.enemyLock,'locked')
      advance(.7,{boost:true})
      assert.equal(cue.enemyReason,'accel')
      assert.equal(cue.enemyLock,'lost')
      assert.ok(sight.blind&&!sight.armed)
      advance(1.55)
      assert.equal(events.length,1)
      assert.equal(sight.armed,false)
      advance(.75)
      assert.equal(cue.enemyLock,'acquiring')
      assert.ok(cue.enemyProgress>0&&cue.enemyProgress<1)
      advance(.95)
      assert.equal(cue.enemyLock,'locked')
      assert.equal(events.length,2)
      assert.equal(sight.armed,false)
      advance(1.6)
      assert.equal(sight.armed,true)
      sight.reset()
      assert.equal(cue.enemyLock,'off')
      assert.equal(sight.target,null)
    }
  })
  test(name+' loses the lock before launch on rapid roll, cobra or loaded turn',()=>{
    for(const move of ['left','right','cobra','turn']){
      const {advance,s,cue,sight}=run(plane,60)
      if(move==='turn')advance(1.05,{roll:1})
      else{
        assert.equal(beginManeuver(s,move,flat),undefined)
        advance(.65)
      }
      assert.equal(cue.enemyLock,'lost',move)
      assert.equal(cue.enemyReason,move==='turn'?'turn':'evade',move)
      assert.ok(!sight.armed&&sight.blind)
    }
  })
}

test('a ridge blocks tracking, and hidden turns cannot steer the searching rival',()=>{
  // Same ridge and same sighting, opposite control inputs behind it.
  const a=run(0,60),b=run(0,60)
  const ridge=(_,z)=>z>10&&z<55?1200:0
  for(const trial of [a,b]){
    trial.advance(.05,{},ridge)
    assert.equal(trial.cue.enemyReason,'terrain')
    assert.ok(trial.sight.blind)
    trial.advance(.93,{roll:trial===a?1:-1},ridge)
    assert.equal(trial.sight.armed,false)
    assert.equal(trial.events.length,1)
  }
  assert.notEqual(a.s.heading,b.s.heading)
  assert.deepEqual(a.sight.target,b.sight.target)
  assert.deepEqual(a.self,b.self)
})

test('range and aspect can each independently interrupt a confirmed lock',()=>{
  for(const reason of ['range','angle']){
    const {advance,cue,self}=run(1,60)
    if(reason==='range')self.south+=750
    else self.heading+=.58
    advance(.05)
    assert.equal(cue.enemyLock,'lost')
    assert.equal(cue.enemyReason,reason)
  }
})

test('missile map follows the live mesh after losing sight, then clears on terrain impact',()=>{
  const scene=new T.Scene(),camera=new T.PerspectiveCamera()
  const s={east:0,south:0,altitude:620,heading:0,motion:new T.Vector3()}
  const events=[],partner=new T.Group(),contacts={reset(){},cross(){return null}}
  partner.position.set(0,0,620)
  let ridge=0
  const shot=inbound(scene,camera,(_,z)=>z>250&&z<290?ridge:0,name=>events.push(name))
  const step=allow=>shot.update(1/60,s,partner,contacts,[],assert.fail,assert.fail,allow)
  step(true)
  assert.ok(shot.ui.active&&shot.ui.seeking)
  const body=scene.getObjectByName('Cinder Sky • inbound')
  ridge=720
  step(false)
  assert.equal(shot.ui.seeking,false)
  assert.ok(shot.ui.active)
  for(let i=0;i<80&&shot.ui.active;i++){
    assert.equal(shot.ui.dx,body.position.x)
    assert.equal(shot.ui.dz,body.position.z)
    assert.ok(shot.ui.vz<0)
    step(false)
  }
  assert.equal(shot.ui.status,'terrain')
  assert.ok(!shot.ui.active&&!body.visible)
  assert.ok(!events.includes('pass'))
})
