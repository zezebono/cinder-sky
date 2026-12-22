import {registerHooks} from 'node:module'
import {test} from 'node:test'
import assert from 'node:assert/strict'

// Use the browser node materials, not the CPU-only three.core fallback.
const three=new URL('../public/vendor/three.webgpu.js',import.meta.url).href
registerHooks({resolve(spec,ctx,next){
  return spec==='three'?{shortCircuit:true,url:three}:next(spec,ctx)
}})
const T=await import('three')
const {createAsh}=await import('../public/src/ash.js')
const v=(...args)=>new T.Vector3(...args)
const player={east:290,altitude:1400,south:-675}
const origin=v(player.east,player.altitude,player.south)
const dt=1/60

function setup(lighting=0){
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(45,1.6,.05,5000)
  camera.position.z=80
  const ash=createAsh(scene,camera,()=>0,lighting)
  const air=scene.getObjectByName('Ash • air fire')
  const {geometry:g}=air,{position,fuelState}=g.attributes
  function step(frames=1){
    for(let i=0;i<frames;i++)ash.step(dt,player)
  }
  function bounds(){
    assert.ok(air.visible&&g.drawRange.count>0&&g.drawRange.count<=g.index.count)
    // Only the current draw range is live. The rest can contain old blasts.
    const box=new T.Box3(),p=v()
    for(let i=0;i<g.drawRange.count;i++){
      box.expandByPoint(p.fromBufferAttribute(position,g.index.getX(i)))
    }
    return {center:box.getCenter(v()),size:box.getSize(v())}
  }
  function inactive(){
    assert.equal(air.visible,false)
    assert.equal(g.drawRange.count,0)
  }
  return {scene,ash,air,g,fuelState,step,bounds,inactive}
}

for(const lighting of [0,5]){
  test('air burst follows ejecta, expands and expires under lighting '+lighting,()=>{
    const {ash,air,fuelState,step,bounds,inactive}=setup(lighting)
    assert.ok(air.material.fragmentNode&&air.material.transparent&&!air.material.depthWrite)
    ash.burst(origin,6,'air',v(85,0,0))
    step()
    const first=bounds(),age=fuelState.getY(0)
    assert.equal(fuelState.getW(0),0)
    step(6)
    const later=bounds()
    assert.ok(later.center.x>first.center.x&&later.center.y>first.center.y)
    assert.ok(later.size.x>first.size.x&&fuelState.getY(0)>age)
    step(120)
    inactive()
  })
}

test('ground impacts and distant flashes keep their sprites without airborne volumes',()=>{
  const {scene,ash,step,inactive}=setup()
  for(const [kind,z] of [['ground',0],['air',-1600]]){
    ash.burst(origin.clone().add(v(0,0,z)),4,kind)
    step()
    inactive()
    assert.ok(scene.getObjectByName('Ash • radiance and cinders').visible)
    ash.clear()
  }
})

test('a moving engine carries its own fire downwind and releases it when emission stops',()=>{
  const {scene,ash,fuelState,step,bounds,inactive}=setup()
  const engine={},p=origin.clone()
  function move(){
    p.x+=3
    ash.trail(p,dt,.85,engine,true)
    step()
  }
  move()
  move()
  const first=bounds(),seed=fuelState.getX(0),age=fuelState.getY(0)
  assert.equal(fuelState.getW(0),1)
  assert.ok(first.center.x<p.x-origin.x&&first.size.x>first.size.z)
  move()
  assert.ok(bounds().center.x>first.center.x)
  assert.equal(fuelState.getX(0),seed)
  assert.ok(fuelState.getY(0)>age)
  step()
  inactive()
  // Untagged burning fragments still use the existing combustion batch.
  for(let i=0;i<3;i++){
    p.x+=2
    ash.trail(p,dt,.85,'fragment')
    step()
    inactive()
  }
  assert.ok(scene.getObjectByName('Ash • turbulent combustion').visible)
})

test('overlapping bursts stay within a single batch and reset leaves no lingering effects',()=>{
  const {scene,ash,g,step,inactive}=setup()
  const index=g.index
  ash.trail(origin,dt,.8,'engine',true)
  step()
  ash.trail(origin.clone().add(v(3,0,0)),dt,.8,'engine',true)
  for(let i=0;i<20;i++)ash.burst(origin,2,'air')
  step()
  assert.equal(g.index,index)
  assert.equal(g.drawRange.count,index.count)
  for(const a of Object.values(g.attributes))assert.ok(a.array.every(Number.isFinite))
  ash.clear()
  function empty(){
    inactive()
    for(const obj of scene.children){
      if(obj.isMesh)assert.equal(obj.visible,false,obj.name)
      if(obj.isLight)assert.equal(obj.intensity,0,obj.name)
    }
  }
  empty()
  step()
  empty()
})
