// Real camera substeps, rendered inbound model, moving GLB hulls and damage.
// Only the renderer, textures, sound output and DOM controls are stubbed.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {beginManeuver} from '../public/src/maneuvers.js'

const three=new URL('../public/vendor/three.core.js',import.meta.url).href
const vectors='data:text/javascript,'+encodeURIComponent(
  "import {Vector3} from 'three'; export const vec=(...args)=>new Vector3(...args)")
registerHooks({resolve(spec,ctx,next){
  if(spec==='three')return {url:three,shortCircuit:true}
  if(spec==='./render.js')return {url:vectors,shortCircuit:true}
  return next(spec,ctx)
}})
globalThis.matchMedia=()=>({matches:false})
const T=await import('three')
const {GLTFLoader}=await import('../public/vendor/loaders/GLTFLoader.js')
const {rig}=await import('../public/src/camera.js')
const {flightFX}=await import('../public/src/flightFX.js')
const {createRehearsal}=await import('../public/src/rehearsal.js')
const models=['f22','su57']
const loader=new GLTFLoader().register(()=>({name:'NoImages',loadTexture:()=>Promise.resolve(new T.Texture())}))
const jets=await Promise.all(models.map(async name=>{
  const bytes=readFileSync(new URL('../public/models/'+name+'.glb',import.meta.url))
  return (await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'')).scene
}))

async function setup(plane,mode,t){
  const roots=jets.map(jet=>jet.clone())
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(45,16/9,.05,8000),craft=new T.Group()
  scene.add(...roots,craft)
  craft.add(jets[plane].clone())
  const app={plane,scene,craft,camera,ground:()=>0,sky:0,fx:flightFX(),
    companion:async i=>roots[i],lightPanel:{set(){},anchor:craft}}
  const sim=rig(app),pilot=sim.state
  const data=new Proxy({},{set(o,k,v){o[k]=String(v);return true}})
  const controls={pilot,hud:{dataset:data},practice:{getAttribute(){},setAttribute(){}},flare:{dataset:{}}}
  // The formation pilot captures its random source at construction. Make
  // the outgoing test choose flares without predetermining the collision.
  const random=t?.mock.method(Math,'random',()=>.2)
  const game=createRehearsal(app,new URLSearchParams(mode),controls,()=>{},()=>{})
  random?.mock.restore()
  sim.travel(true)
  await game.toggle(true)
  const clouds=scene.children.filter(o=>o.name==='Cinder Sky • fire and cinders')
  return {app,scene,camera,sim,pilot,data,game,clouds}
}

async function practice(plane){
  const {app,scene,camera,sim,pilot,data,game,clouds}=await setup(plane,'evade')
  const body=scene.getObjectByName('Cinder Sky • inbound')
  const smoke=scene.children.filter(mesh=>mesh.name==='Cinder Sky • wisps')
  function run(move,lead=1.1,hz=60){
    game.reset()
    sim.travel(true)
    assert.equal(data.missileStatus,'idle')
    assert.equal(body.visible,false)
    assert.ok(smoke.every(mesh=>!mesh.visible))
    assert.equal(pilot.damage,0)
    let started=false,visible=0,result,previous=null
    const dt=1/hz
    for(let i=0;i<7*hz;i++){
      if(move&&!started&&data.missileTime&&+data.missileTime<=lead){
        if(move==='flare')game.play()
        else assert.equal(beginManeuver(pilot,move,app.ground),undefined)
        started=true
      }
      const motion=sim.advance(dt)
      game.step(pilot,dt,motion,'medium')
      if(body.visible){
        // Rendering and collision must follow the same object, including
        // after passing. Undo the moving origin to check continuity.
        const point=body.position.clone().add(new T.Vector3(pilot.east,pilot.altitude,pilot.south))
        if(previous)assert.ok(previous.distanceTo(point)<dt*600,'projectile jumped')
        previous=point
        assert.ok(Math.abs(body.position.length()-Number(data.missileGap))<.1)
        if(data.missileStatus==='passed'&&body.position.length()<100){
          const p=body.position.clone().project(camera)
          if(Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z))<1&&smoke.some(mesh=>mesh.visible))visible+=dt
        }
      }
      if(!result&&['passed','hit','flare','terrain'].includes(data.missileStatus)){
        result={outcome:data.missileStatus,closest:+data.missileClosest,time:pilot.elapsed}
      }
      if(result?.outcome==='flare'){
        const age=pilot.elapsed-result.time
        if(age<2)assert.ok(clouds.some(o=>o.visible))
        if(age<3.15)continue
        assert.ok(clouds.every(o=>!o.visible))
        break
      }
      // Allow enough time for the moving jet's tail to clear the shot.
      if(result&&(result.outcome==='hit'||pilot.elapsed-result.time>.35))break
    }
    assert.ok(result,'inbound shot did not resolve')
    assert.ok(!move||started,'warning did not provide a maneuver window')
    assert.equal(data.physics,'jolt')
    if(result.outcome==='hit'){
      assert.ok(pilot.damage>0)
      assert.equal(pilot.integrity.hits[0].weapon,'missile')
    }else{
      assert.equal(pilot.damage,0)
      assert.equal(data.airHits,'')
    }
    return {...result,visible}
  }
  return run
}

for(const [plane,name] of models.entries()){
  test(name+' flare smoke stays at the intercept and fades even during another launch',async t=>{
    const {app,sim,pilot,data,game,clouds}=await setup(plane,'',t)
    app.bay={cutToLight(origin,rotation){origin.set(0,-1,0);rotation.identity();return true}}
    const dt=1/60
    function tick(){
      const motion=sim.advance(dt)
      game.step(pilot,dt,motion,'medium')
    }
    let locked=0
    for(let i=0;i<240&&data.contact!=='spark';i++){
      if(game.canPlay('medium')&&++locked===54)game.beginRound()
      tick()
    }
    assert.equal(data.contact,'spark')
    const cloud=clouds.find(o=>o.visible)
    assert.ok(cloud)
    const location=()=>cloud.position.clone().add(new T.Vector3(pilot.east,pilot.altitude,pilot.south))
    const at=location()
    const paint=cloud.children[0].geometry
    let version
    for(let n=1;n<=192;n++){
      tick()
      if(n<168){
        assert.ok(cloud.visible)
        assert.ok(location().distanceTo(at)<.001)
      }
      if(n===84){
        assert.ok(game.canPlay('medium'))
        version=paint.attributes.color.version
        game.beginRound()
      }
      if(n===120)assert.ok(paint.attributes.color.version>version)
    }
    assert.ok(clouds.every(o=>!o.visible))
  })

  test(name+' can dodge a live shot in either roll direction and in the cobra',async()=>{
    const run=await practice(plane)
    assert.equal(run().outcome,'hit')
    for(const move of ['left','right','cobra']){
      const passes=[30,60,120].map(hz=>run(move,1.1,hz))
      for(const pass of passes){
        assert.equal(pass.outcome,'passed',move)
        assert.ok(pass.visible>.15,move+' flyby missing from the chase view')
        assert.ok(pass.closest>0&&pass.closest<100)
      }
      if(move!=='cobra')assert.equal(run(move,2.25).outcome,'hit','rolling too early leaves time to reacquire')
      assert.equal(run(move,.09).outcome,'hit',move+' must not grant instant invulnerability')
    }
    assert.equal(run('flare',1).outcome,'flare')
    assert.equal(run('flare',.09).outcome,'hit')
  })
}
