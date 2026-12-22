// Exercise both real airframes in the Jolt world, including time after
// the camera has released the wreck and returned to the player.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import {createFlight} from '../public/src/flight.js'
const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(spec,ctx,next){return spec==='three'?{shortCircuit:true,url:three}:next(spec,ctx)}})
const T=await import('three')
const {GLTFLoader}=await import('../public/vendor/loaders/GLTFLoader.js')
const {createWreck}=await import('../public/src/wreck.js')
const {splitAirframe}=await import('../public/src/panels.js')
const {structure}=await import('../public/src/truss.js')
const {bodyAnchor}=await import('../public/src/buckle.js')
const {createCrash}=await import('../public/src/crash.js')
const v=(...args)=>new T.Vector3(...args)

function frame(h,jet=0){
  const inbound=v(0,-20,0),local=v(0,-1,1)
  const contact={normal:v(0,1,0),local,point:local.clone().applyQuaternion(h.quaternion).add(h.position),
    panel:'body',velocity:inbound}
  const links=new Map([['body',{}]])
  return structure({h,inbound,links,contact,jet},()=>0).sections.get('body')
}

test('fuel anchors follow only the remaining deforming fuselage ribs',()=>{
  const h={position:v(350,18,-1200),quaternion:new T.Quaternion().setFromEuler(new T.Euler(.3,-.4,.9)),spin:v()}
  for(const jet of [0,1]){
    const body=frame(h,jet),leak=v(.53,0,1.84),vent=v(-1.19,.14,-2.43)
    const locate=p=>{
      const out=v()
      assert.ok(bodyAnchor(body,p,out))
      return out
    }
    const a=locate(leak),b=locate(vent)
    assert.ok(a.distanceTo(leak.clone().applyQuaternion(h.quaternion).add(h.position))<1e-8)
    const rib=body.ribs[3]
    for(const node of rib)node.p.y+=1
    assert.ok(Math.abs(locate(leak).y-a.y-leak.z/body.spec.rows[3][0])<1e-8)
    assert.deepEqual(locate(vent),b)
    rib[3].gone=true
    const retained=locate(leak)
    rib[3].p.setScalar(10000)
    assert.deepEqual(locate(leak),retained)
    body.liveRibs=body.ribs.slice(0,3)
    const end=locate(leak)
    assert.ok(end.distanceTo(v(.53,0,0).applyQuaternion(h.quaternion).add(h.position))<1e-8)
  }
})

test('reflected light follows the fuel pulse and weakens as a piece bounces',()=>{
  const h={position:v(0,6,0),quaternion:new T.Quaternion(),spin:v()}
  const item={h,field:{},sleeping:true,rest:3,burn:1,index:2,offset:v()}
  const lights=[]
  const app={ground:()=>6,scene:new T.Scene(),camera:new T.PerspectiveCamera(),
    site:{glow(field,i,p,power){lights.push(power)}}}
  let radiance=.63
  const crash=createCrash(app,{fire:()=>radiance})
  crash.settle(item,1/60,v())
  h.position.y+=7
  crash.settle(item,1/60,v())
  radiance=0
  crash.settle(item,1/60,v())
  assert.equal(lights[0],.63)
  assert.ok(lights[1]>0&&lights[1]<lights[0])
  assert.equal(lights[2],0)
})

test('only leaks over dry ground ignite when the wreck spans the shore',()=>{
  const h={position:v(0,3,0),quaternion:new T.Quaternion(),spin:v()}
  const item={body:frame(h),h,core:true,field:{},sleeping:true,rest:3,burn:1,index:0,
    offset:v(.53,0,1.84),vent:v(-1.19,.14,-2.43),ventId:{}}
  const fires=[],lights=[]
  let shore=1
  const ground=(x,z)=>1-shore*z
  const app={ground,scene:new T.Scene(),camera:new T.PerspectiveCamera(),
    site:{glow(field,i,p){lights.push(i);assert.ok(ground(p.x,p.z)>0)}}}
  const crash=createCrash(app,{fire(p,dt,k,id){fires.push(id);assert.ok(p.y>ground(p.x,p.z))}})
  assert.equal(crash.settle(item,1/60,v()),1)
  assert.equal(fires[0],item.ventId)
  shore=-1
  assert.equal(crash.settle(item,1/60,v()),1)
  assert.equal(fires[1],item)
  assert.deepEqual(lights,[1,0])
})

for(const [plane,jet] of ['f22','su57'].entries()){
  test(jet+' skids on solid ground, sheds metal, burns after chase ends and clears',async()=>{
    const loader=new GLTFLoader().register(()=>({name:'NoImages',loadTexture:()=>Promise.resolve(new T.Texture())}))
    const buffer=readFileSync(new URL('../public/models/'+jet+'.glb',import.meta.url))
    const {scene:root}=await loader.parseAsync(buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength),'')
    const shell=splitAirframe(root,plane)
    const camera=new T.PerspectiveCamera(40,16/9,.05,4500),scene=new T.Scene()
    const ground=(x,z)=>137+.09*x+5*Math.sin(z*.046)
    let strikes=0,clear=0,marks=0
    const lights=new Map(),sound=[]
    const site={
      strike(field,p,speed,k){
        assert.ok(k>0&&Math.abs(p.y-ground(p.x,p.z))<.0001)
        strikes++
      },
      project(item,y){assert.ok(Number.isFinite(y)&&item.h.landed);marks++},
      glow(field,index,p,k){
        assert.ok([p.x,p.y,p.z,k].every(Number.isFinite))
        assert.ok(p.y>ground(p.x,p.z))
        lights.set(index,p.clone())
      },
      step(){lights.clear()},clear(){clear++;lights.clear()},finish(){}
    }
    const world=await createWreck({scene,camera,ground,site,craft:new T.Group()},x=>sound.push(x))
    const target=createFlight(plane,{altitude:236,east:21,south:22})
    const player=createFlight(1-plane,{east:84,altitude:220,stepCount:1,steps:[{motion:v()}]})
    const hit=Object.assign(v(-3.6,.08,1.84),{panel:'wingL'})
    world.destroy(shell,target,hit,v(target.east,target.altitude,target.south).add(hit))
    const fps=plane?60:30
    function run(frames){
      for(let i=0;i<frames;i++){
        player.watching=false
        world.step(1/fps,player,null,null,true)
        assert.ok(camera.position.toArray().every(Number.isFinite))
        assert.ok(world.size<=60)
      }
    }
    for(let i=0;i<fps*9&&!strikes;i++)run(1)
    assert.equal(strikes,1)
    assert.deepEqual(sound,['impact','ground'])
    assert.equal(world.stats.surface,'ground')
    const strips=scene.children.filter(n=>n.name==='Ejected skin')
    assert.ok(strips.length>0&&strips.length<=6)
    assert.equal(scene.children.filter(n=>n.name.startsWith('Impact •')).length,1)
    const body=scene.getObjectByName('Impact • body')
    assert.ok(body&&body.getObjectByName('Torn edges'))
    assert.ok(shell.getObjectByName('body')&&!shell.getObjectByName('Torn edges'))
    const bow=body.getObjectByName('bow')
    assert.ok(bow&&body.getObjectByName('body'))
    const intact=shell.getObjectByName('Monocoque').geometry.attributes.position
    const original=intact.array.slice()
    const shellGeo=bow.getObjectByName('Monocoque').geometry
    const crushed=shellGeo.attributes.position
    const first=crushed.array.slice()
    assert.notEqual(intact,crushed)
    let releases=0,originalReleases=0
    crushed.addEventListener('dispose',()=>releases++)
    intact.addEventListener('dispose',()=>originalReleases++)
    const start=body.position.clone()
    run(Math.round(fps*.13))
    assert.ok(world.stats.structure.hits>0)
    run(fps)
    const {tears,plastic}=world.stats.structure
    assert.ok(plastic>0&&tears.length===new Set(tears).size)
    const sections=scene.children.filter(n=>n.name.startsWith('Impact •'))
    assert.equal(sections.length,1+tears.length)
    assert.equal(scene.getObjectByName('bow'),bow)
    assert.ok(crushed.array.every(Number.isFinite))
    assert.ok(crushed.array.some((x,i)=>Math.abs(x-first[i])>.01))
    assert.deepEqual(intact.array,original)
    run(3*fps)
    assert.ok(body.position.distanceTo(start)>1)
    assert.ok(marks>10&&lights.has(0)&&lights.size>1)
    assert.ok(world.tracking&&world.stats.fires>=2)
    run(4*fps)
    assert.ok(world.tracking&&player.watching)
    run(2*fps)
    assert.ok(!world.tracking&&!player.watching)
    assert.ok(body.parent&&lights.has(0)&&world.stats.fires>=2)
    run(12*fps)
    assert.equal(strikes,1)
    assert.deepEqual(sound,['impact','ground'])
    assert.ok(world.stats.fires>0&&body.parent)
    assert.equal(releases,0)
    world.clear()
    assert.equal(releases,1)
    assert.equal(originalReleases,0)
    assert.equal(clear,1)
    assert.equal(world.stats.fires,0)
    assert.equal(world.size,0)
    assert.equal(body.parent,null)
    assert.ok(!scene.children.some(m=>m.name.startsWith('Impact •')))
    assert.equal(scene.children.find(m=>m.isPointLight).intensity,0)
  })
}
