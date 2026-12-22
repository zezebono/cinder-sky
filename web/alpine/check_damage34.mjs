// A small scene exercises flight, real WASM contacts, and rendering state.
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {test} from 'node:test'
import {createFlight,advanceFlight} from '../public/src/flight.js'
const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(spec,context,next){
  return spec==='three'?{shortCircuit:true,url:three}:next(spec,context)
}})
const T=await import('three')
const {createWreck}=await import('../public/src/wreck.js')
const {createContacts}=await import('../public/src/contacts.js')
const v=(...xyz)=>new T.Vector3(...xyz)
const sea=()=>-20

for(const plane of [0,1]){
  test('Plane '+plane+' damage affects speed, pitch, roll, asymmetric drift and recovery',()=>{
    const run=(damage,side,input)=>{
      const s=createFlight(plane,{damage,damageSide:side})
      for(let i=0;i<90;i++)advanceFlight(s,input,1/60,sea)
      return s
    }
    const stick={pitch:1,roll:1,boost:true}
    const intact=run(0,0,stick),hurt=run(.68,1,stick)
    assert.ok(hurt.speed<intact.speed && hurt.pitch<intact.pitch && hurt.bank<intact.bank)
    const l=run(.34,-1,{}),r=run(.34,1,{})
    assert.ok(l.bank>0 && r.bank<0 && Math.abs(l.bank+r.bank)<.00001)
    assert.ok(run(.34,-1,{roll:-1}).bank<0)
    assert.equal(run(0,1,{}).bank,0)
  })
}

test('Short trace contacts neither consume the saved moving pose nor hit a missing panel',()=>{
  const root=new T.Group(),part=new T.Group()
  part.add(new T.Mesh(new T.BoxGeometry(2,2,2),new T.MeshBasicMaterial()))
  root.add(part)
  const contacts=createContacts(root)
  const old=root.matrixWorld.clone().invert()
  root.position.x=20
  assert.ok(contacts.probe(v(0,0,5),v(20,0,-5),old))
  part.visible=false
  assert.equal(contacts.probe(v(0,0,5),v(20,0,-5),old),null)
  part.visible=true
  assert.ok(contacts.cross(v(0,0,5),v(20,0,-5)))
  assert.ok(Math.abs(contacts.fraction-.4)<1e-6)
})

test('Shed surfaces leave the shell. Only passing through flying debris damages the player. Clearing resets all bodies.',async()=>{
  const app={scene:new T.Scene(),camera:new T.PerspectiveCamera(),craft:new T.Group(),ground:sea}
  const engine=await createWreck(app,()=>{})
  const shell=new T.Group(),tip=new T.Group()
  tip.position.set(-4,0,0)
  tip.name='tipL';tip.half=v(.5,.1,.4)
  tip.box=new T.Box3().setFromCenterAndSize(tip.position,tip.half)
  shell.add(tip)
  const s=createFlight(1,{altitude:540})
  const state=createFlight(0,{altitude:540,east:40,stepCount:1,steps:[{motion:v()}]})
  engine.shed(shell,s,tip.position,v(-4,540,0))
  assert.equal(engine.size,1)
  assert.equal(tip.visible,false)
  engine.step(1/120,state,s,shell,false)
  assert.equal(state.damage,0)
  state.east=-4;state.south=-3
  engine.step(1/120,state,s,shell,false)
  const first=state.damage
  assert.ok(first>0&&first<1)
  assert.equal(state.integrity.hits[0].weapon,'debris')
  engine.step(1/120,state,s,shell,false)
  assert.equal(state.damage,first)
  assert.equal(state.integrity.hits.length,1)
  engine.clear()
  assert.equal(engine.size,0)
  assert.equal(engine.stats.bumps,0)
})

test('Successive wrecks retain independent trajectories and stop tracking after impact',async()=>{
  const app={scene:new T.Scene(),camera:new T.PerspectiveCamera(),craft:new T.Group(),ground:sea}
  const engine=await createWreck(app,()=>{})
  const shell=new T.Group()
  const state=createFlight(0,{altitude:80,east:60,stepCount:1,steps:[{motion:v()}]})
  for(let i=0;i<6;i++){
    const s=createFlight(i%2,{altitude:80+i*4,east:i*90})
    engine.destroy(shell,s,v(),v(s.east,s.altitude,0))
    engine.step(1/60,state,null,null,true)
    assert.ok(engine.tracking && state.watching && engine.size<=60)
  }
  // Falling from rest with reduced vertical impulse takes longer. Check
  // cleanup against actual contact then the short post-impact camera hold.
  for(let i=0;i<360&&engine.stats.surface==='air';i++)engine.step(1/60,state,null,null,true)
  assert.equal(engine.stats.surface,'water')
  assert.ok(engine.tracking)
  for(let i=0;i<160;i++)engine.step(1/60,state,null,null,true)
  assert.equal(engine.size,0)
  assert.ok(engine.tracking) // falling water is still visible
  for(let i=0;i<145;i++)engine.step(1/60,state,null,null,true)
  assert.ok(engine.stats.landings>0)
  assert.equal(engine.stats.surface,'water')
  assert.equal(engine.tracking,false)
  assert.equal(engine.size,0)
  engine.clear()
})
