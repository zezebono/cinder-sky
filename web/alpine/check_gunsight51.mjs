import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(spec,ctx,next){return spec==='three'?{shortCircuit:true,url:three}:next(spec,ctx)}})
const T=await import('three')
const {createGunSight}=await import('../public/src/gunSight.js')
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} ≠ ${b}`)

function scene(){
  const state={flight:true,view:0,burst:{remaining:50,firing:false,glow:0},
    focus:{rival:'su57',dx:0,dy:0,dz:-300,vx:0,vy:0,vz:0,phase:'outside',locked:false,off:false,covered:false}}
  const camera=new T.PerspectiveCamera(65,16/9,.1,10000)
  const origin=new T.Vector3(),rotation=new T.Quaternion(),update=createGunSight(860,.83)
  function read(){
    camera.updateMatrixWorld()
    return {...update(state,origin,rotation,camera)}
  }
  return {state,camera,origin,rotation,read}
}

test('a close target gives a cue before firing, independently of missile lock',()=>{
  const {state,read}=scene()
  state.focus.dx=25
  const aim=read()
  assert.equal(aim.visible,true)
  assert.equal(aim.mode,'tracking')
  near(aim.x,.5)
  near(aim.y,.5)
  Object.assign(state.focus,{locked:true,phase:'locked'})
  assert.deepEqual(read(),aim)
  state.focus.dx=0
  const centered=read()
  assert.equal(centered.mode,'aligned')
  near(centered.error,0)
  assert.equal(state.burst.remaining,50)
  assert.equal(state.burst.firing,false)
})

test('crossing motion moves the circle away from the nose without steering the aircraft',()=>{
  const {state,origin,rotation,read}=scene()
  state.focus.vx=50
  state.focus.vy=20
  const before=structuredClone(state)
  const a=read()
  assert.equal(a.mode,'tracking')
  assert.ok(a.x<.5&&a.y>.5)
  assert.deepEqual(state,before)
  assert.deepEqual(rotation,new T.Quaternion())
  assert.deepEqual(origin,new T.Vector3())
  state.focus.vx*=-1
  state.focus.vy*=-1
  const b=read()
  near(a.x+b.x,1)
  near(a.y+b.y,1)
})

test('chase view projects the actual offset muzzle and follows a turn and bank',()=>{
  const {state,camera,origin,rotation,read}=scene()
  rotation.setFromEuler(new T.Euler(.12,-.19,.78,'YXZ'))
  origin.set(1.3,.34,-3.5).applyQuaternion(rotation)
  camera.position.set(0,6,26)
  camera.quaternion.copy(rotation)
  camera.updateMatrixWorld()
  const target=new T.Vector3(0,0,-250).applyQuaternion(rotation).add(origin)
  Object.assign(state.focus,{dx:target.x,dy:target.y,dz:target.z})
  const projected=target.project(camera),aim=read()
  assert.equal(aim.mode,'aligned')
  near(aim.x,.5+.5*projected.x)
  near(aim.y,.5-.5*projected.y)
})

test('the range arc changes with travel time and drops out beyond tracer lifetime',()=>{
  const {state,read}=scene()
  const a=read()
  state.focus.dz=-520
  state.focus.vz=-200
  const b=read()
  assert.ok(a.arc>0&&a.arc<b.arc&&b.arc<=1)
  state.focus.dz=-640
  assert.equal(read().mode,'off')
  state.focus.vz=0
  assert.equal(read().mode,'aligned')
  state.focus.dz=-900
  assert.equal(read().mode,'off')
})

test('the HUD drops stale estimates for terrain, offscreen, missing or destroyed rivals',()=>{
  for(const patch of [{covered:true},{off:true},{rival:''},{phase:'destroyed'},{dz:150}]){
    const {state,read}=scene()
    assert.equal(read().mode,'aligned')
    Object.assign(state.focus,patch)
    const stale=read()
    assert.equal(stale.mode,'off',JSON.stringify(patch))
    assert.equal(stale.visible,false)
  }
})

test('only active forward-facing flight views show the cue',()=>{
  const {state,read}=scene()
  for(const view of [0,2,4,1,3]){
    state.view=view
    assert.equal(read().visible,[0,2,4].includes(view))
  }
  state.view=0
  state.integrity={down:true}
  assert.equal(read().mode,'off')
  state.integrity.down=false
  state.burst.remaining=0
  assert.equal(read().mode,'off')
})

test('free flight keeps a manual mark only while the gun is active',()=>{
  const {state,read}=scene()
  state.focus=null
  assert.equal(read().mode,'off')
  state.burst.firing=true
  const manual=read()
  assert.equal(manual.mode,'manual')
  assert.equal(manual.visible,true)
  near(manual.x,.5)
  near(manual.y,.5)
  state.burst.firing=false
  assert.equal(read().mode,'off')
})

test('a crossing target lines up only if it reaches the unsteered tracer path in time',()=>{
  const {state,camera,read}=scene()
  // At half a second the pulse is 430 units ahead. The rival crosses
  // that point from the left, climbing and moving away from the player.
  Object.assign(state.focus,{dx:-25,dy:-10,dz:-330,vx:50,vy:20,vz:-200})
  const aim=read(),box=new T.Vector3(-25,-10,-330).project(camera)
  assert.equal(aim.mode,'aligned')
  near(aim.x,.5+.5*box.x)
  near(aim.y,.5-.5*box.y)
  state.focus.vx=0
  assert.equal(read().mode,'tracking')
})

test('firing cannot reveal a covered target, and the cockpit panel hides the manual sight',()=>{
  const {state,read}=scene()
  state.focus.covered=true
  state.focus.vx=60
  state.burst.firing=true
  const aim=read()
  assert.equal(aim.mode,'manual')
  near(aim.x,.5)
  near(aim.arc,0)
  state.view=4
  state.panelView=1
  assert.equal(read().mode,'off')
})
