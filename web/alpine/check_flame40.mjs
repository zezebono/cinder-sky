// Include the browser's node library so the volumetric path is exercised.
import {registerHooks} from 'node:module'
import {test} from 'node:test'
import assert from 'node:assert/strict'
const url=new URL('../public/vendor/three.webgpu.js',import.meta.url).href
registerHooks({resolve(s,c,next){return s==='three'?{shortCircuit:true,url}:next(s,c)}})
const T=await import('three')
const {createAsh}=await import('../public/src/ash.js')
const v=(...args)=>new T.Vector3(...args)
const player={east:-404,altitude:126,south:734}
const centre=v(player.east,player.altitude,player.south)
function setup(){
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(40,1.5,.045,4500)
  camera.position.set(0,5,50);camera.lookAt(0,0,0)
  const ash=createAsh(scene,camera,()=>115)
  const plume=scene.getObjectByName('Ash • turbulent combustion')
  const smoke=scene.getObjectByName('Ash • rolling smoke')
  const sprites=scene.getObjectByName('Ash • clouds and flame')
  const {position,gasEye,gasFlow}=plume.geometry.attributes
  const read=i=>v().fromBufferAttribute(position,i)
  const axis=()=>read(2).sub(read(0)).normalize()
  return {ash,plume,smoke,sprites,camera,position,gasEye,gasFlow,axis}
}
test('orbiting changes ray origins without turning the flame hull or stopping its flow',()=>{
  const {ash,plume,camera,position,gasEye,gasFlow}=setup()
  ash.fire(centre,1/60,1,1)
  ash.step(1/60,player)
  assert.ok(plume.visible&&plume.material.fragmentNode&&!plume.material.depthWrite)
  const original=position.array.slice(),eye=gasEye.array.slice(),phase=gasFlow.getX(0)
  camera.position.set(-43,8,9);camera.lookAt(0,0,0)
  ash.fire(centre,1/60,1,1)
  ash.step(1/60,player)
  assert.notDeepEqual(gasEye.array,eye)
  assert.ok(gasFlow.getX(0)>phase)
  assert.ok(position.array.every((x,i)=>Math.abs(x-original[i])<.021))
})
test('a burning fragment trails hot gas as it slips and the plume straightens as it stops',()=>{
  const {ash,axis}=setup()
  const p=centre.clone()
  for(let i=0;i<60;i++){
    p.x+=.4
    ash.fire(p,1/60,.93,'body')
    ash.step(1/60,player)
  }
  assert.ok(axis().x<-.42)
  for(let i=0;i<60;i++){
    ash.fire(p,1/60,.93,'body')
    ash.step(1/60,player)
  }
  assert.ok(axis().x>0&&axis().y>.95)
})
test('airborne cores stretch downwind, release on quench, and reuse a bounded batch',()=>{
  const {ash,plume,gasFlow,axis}=setup()
  const p=centre.clone()
  for(let i=0;i<12;i++){
    ash.trail(p,1/60,.9,0)
    ash.step(1/60,player)
    p.x+=2
  }
  assert.ok(gasFlow.getW(0)>1.5&&axis().x<-.97)
  ash.quench(p,p.clone().setY(120),v(1,0,0))
  ash.step(1/60,player)
  assert.ok(!plume.visible&&plume.geometry.drawRange.count===0)
  for(let i=0;i<15;i++)ash.fire(centre,1/60,1,i)
  ash.step(1/60,player)
  assert.equal(plume.geometry.drawRange.count,plume.geometry.index.count)
  for(const a of Object.values(plume.geometry.attributes))assert.ok(a.array.every(Number.isFinite))
  ash.clear()
  assert.ok(!plume.visible&&plume.geometry.drawRange.count===0)
})

test('released smoke rises and drifts in the world while the camera orbits',()=>{
  const {ash,plume,smoke,sprites,camera}=setup()
  const g=smoke.geometry,{sootBound,sootState}=g.attributes
  const read=()=>v().fromBufferAttribute(sootBound,0)
  const dt=1/60
  // One tick releases one parcel. Its motion must not depend on the source
  // continuing to burn or the camera staying at the same angle.
  ash.fire(centre,dt,1,'leak')
  for(let i=0;i<36;i++)ash.step(dt,player)
  assert.ok(!plume.visible&&smoke.visible&&smoke.material.fragmentNode&&!smoke.material.depthWrite)
  assert.equal(g.instanceCount,1)
  const first=read(),seed=sootState.getY(0),age=sootState.getX(0)
  assert.ok(first.y>0&&sootBound.getW(0)>0&&sootState.getZ(0)>0)
  camera.position.set(-48,12,7);camera.lookAt(0,8,0)
  ash.step(0,player)
  assert.equal(g.instanceCount,1)
  assert.ok(read().distanceTo(first)<1e-5)
  for(let i=0;i<90;i++)ash.step(dt,player)
  assert.equal(g.instanceCount,1)
  assert.equal(sootState.getY(0),seed)
  assert.ok(sootState.getX(0)>age&&read().y>first.y&&read().x>first.x)
  for(let i=0;i<600;i++)ash.step(dt,player)
  assert.ok(!smoke.visible&&!sprites.visible)
  assert.equal(g.instanceCount,0)
})

test('weak and distant ground smoke remain visible as wisps without volume draws',()=>{
  for(const [heat,distance] of [[.2,50],[1,750]]){
    const {ash,smoke,sprites,camera}=setup()
    camera.position.set(0,5,distance);camera.lookAt(0,0,0)
    ash.fire(centre,1/60,heat,'leak')
    // Wait for even the longest-lived sparks to clear.
    for(let i=0;i<120;i++){
      ash.step(1/60,player)
      assert.equal(smoke.geometry.instanceCount,0)
      assert.ok(!smoke.visible)
    }
    assert.ok(sprites.visible&&sprites.geometry.drawRange.count>0)
  }
})

test('overlapping fires share a bounded smoke batch that clears across restarts',()=>{
  const {ash,smoke}=setup()
  const g=smoke.geometry,{sootBound,sootState}=g.attributes
  const capacity=sootBound.count
  assert.equal(capacity,sootState.count)
  for(let frame=0;frame<60;frame++){
    for(let id=0;id<24;id++)ash.fire(centre,1/60,1,id)
    ash.step(1/60,player)
    assert.ok(g.instanceCount<=capacity)
  }
  assert.equal(g.instanceCount,capacity)
  assert.ok(sootBound.array.every(Number.isFinite)&&sootState.array.every(Number.isFinite))
  ash.clear()
  assert.ok(!smoke.visible)
  assert.equal(g.instanceCount,0)
  ash.step(1/60,player)
  assert.equal(g.instanceCount,0)
  ash.fire(centre,1/60,1,'new')
  for(let frame=0;frame<36;frame++)ash.step(1/60,player)
  assert.equal(g.attributes.sootBound,sootBound)
  assert.equal(g.instanceCount,1)
})

test('more burning pieces than terrain lights still illuminate the ground safely',async()=>{
  const tsl=new URL('../public/vendor/three.tsl.js',import.meta.url).href
  registerHooks({resolve(s,c,next){return s==='three/tsl'?{shortCircuit:true,url:tsl}:next(s,c)}})
  const {impactSite}=await import('../public/src/impactSite.js')
  const site=impactSite(new T.Texture()),key={}
  site.strike(key,centre,v(0,0,1),1)
  for(let round=0;round<4;round++){
    site.step(1/60)
    for(let j=0;j<24;j++)site.glow(key,j,centre,.05+.035*j,.48)
    site.finish()
  }
  site.clear()
})
