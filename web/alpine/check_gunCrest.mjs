import {test} from 'node:test'
import {registerHooks} from 'node:module'
import assert from 'node:assert/strict'

const paths={three:'three.webgpu.js','three/tsl':'three.tsl.js','three/webgpu':'three.webgpu.js'}
registerHooks({resolve(spec,ctx,next){
  return paths[spec]?{shortCircuit:true,url:new URL('../public/vendor/'+paths[spec],import.meta.url).href}:next(spec,ctx)
}})
const T=await import('three')
const {terrainGround}=await import('../public/src/alpine.js')
const {createReturnFire}=await import('../public/src/returnFire.js')
const {createContacts}=await import('../public/src/contacts.js')
const {createBurst}=await import('../public/src/burst.js')
const {createNetArt}=await import('../public/src/netFlight.js')
const field=new Float32Array(2048*2048)
field.fill(100.125,1408*2048+1014,1408*2048+1034)
const ground=terrainGround(field,100.125)
const v=(...args)=>new T.Vector3(...args)
const camera=new T.PerspectiveCamera()

test('a clear sightline over a crest does not carry low AI rounds through the rock',()=>{
  for(const hz of [30,60,120])for(const altitude of [100.2,102]){
    const gun=createReturnFire(new T.Scene(),ground,()=>{})
    const partner=new T.Group(),player=new T.Mesh(new T.BoxGeometry(10,10,10))
    const contacts=createContacts(player)
    partner.position.z=210
    const state={east:4.5,south:-95,altitude,heading:0,motion:v()}
    assert.equal(ground.screened(state,0,0,210),false)
    for(let i=0;i<hz*2;i++)gun.step(1/hz,state,{plane:0},partner,player,contacts,()=>false)
    assert.equal(gun.fired,3)
    assert.equal(gun.hits,altitude===102?3:1)
  }
})

test('the outgoing impact stays at the first crest crossing as the pilot moves',()=>{
  globalThis.matchMedia=()=>({matches:false})
  const gun=createBurst({scene:new T.Scene(),craft:new T.Group(),camera,ground},()=>{})
  for(const hz of [10,30,60,120]){
    const state={flight:true,view:0,east:4.5,altitude:100,south:82}
    const dt=1/hz,motion=v(3,1,-12)
    gun.press('test')
    gun.step(state,dt,0,v())
    gun.release('test')
    const shot=state.burst.traces.find(p=>p.age===0&&!p.hit)
    shot.point.set(0,0,0)
    shot.dir.set(0,0,-1)
    for(let i=0;i<hz/2&&!shot.hit;i++){
      state.east+=motion.x
      state.altitude+=motion.y
      state.south+=motion.z
      gun.advance(state,dt,motion)
    }
    assert.ok(shot.hit&&!shot.water)
    assert.ok(Math.abs(state.south+shot.point.z-(4.5+9*.125/100.125))<.001)
    assert.ok(Math.abs(state.altitude+shot.point.y-100)<.001)
    gun.reset()
  }
})

test('remote tracers stop at the same crest on their first moving frame',()=>{
  for(const altitude of [100,101]){
    const scene=new T.Scene(),remote=createNetArt(scene,camera,()=>{},ground)
    const state={east:4.5,south:0,altitude,motion:v(0,0,12)}
    const ui={hold:0}
    const events=[{type:'pose',guns:[{p:[4.5,altitude,12],v:[0,0,-860]}]}]
    remote.update(1/60,state,new T.Group(),events,ui,()=>{})
    const tracer=scene.getObjectByName('Remote gunfire')
    assert.equal(tracer.count,altitude===100?0:1)
    if(tracer.count){
      const m=new T.Matrix4()
      tracer.getMatrixAt(0,m)
      assert.ok(Math.abs(m.elements[14]-(12-860/60))<.001)
    }
  }
})
