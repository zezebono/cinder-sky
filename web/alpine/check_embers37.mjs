// Run with node --test web/alpine/check_embers37.mjs
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(spec,ctx,next){
  return spec==='three'?{shortCircuit:true,url:three}:next(spec,ctx)
}})
const T=await import('three')
const {createAsh}=await import('../public/src/ash.js')
const v=(...xyz)=>new T.Vector3(...xyz)
const player={east:5189,altitude:876,south:-9828}
const anchor=()=>v(player.east,player.altitude+.5,player.south)
function setup(lighting){
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(50,16/9,.1,5000)
  camera.position.set(0,19,67)
  camera.lookAt(0,16,0)
  const ash=createAsh(scene,camera,()=>player.altitude,lighting)
  const [smoke,glow,lamp]=scene.children
  return {ash,lamp,smoke,glow,scene}
}
function inspect(mesh){
  const g=mesh.geometry
  const n=g.drawRange.count
  assert.ok(n>0&&n<=g.index.count&&n%6===0)
  for(const attr of Object.values(g.attributes)){
    const used=n/6*4*attr.itemSize
    assert.ok(used<=attr.array.length&&attr.array.subarray(0,used).every(Number.isFinite))
  }
  const p=g.attributes.position
  let top=-Infinity,base=Infinity,x=0
  for(let i=0;i<n/6*4;i++){
    top=Math.max(top,p.getY(i))
    base=Math.min(base,p.getY(i))
    x+=p.getX(i)
  }
  return {top,base,x:x/(n/6*4)}
}
test('Burning debris maintains flames, drifts downwind and eventually dissipates when quenched',()=>{
  const {ash,lamp,smoke,glow}=setup()
  for(const hz of [30,60,120]){
    const point=anchor()
    for(let i=0;i<hz*12;i++){
      ash.fire(point,1/hz,.95,'body')
      ash.step(1/hz,player)
      assert.ok(lamp.intensity>0&&glow.visible)
      if(i%hz===hz-1){
        const plume=inspect(smoke)
        const flame=inspect(glow)
        assert.ok(flame.base<2&&flame.top<25)
        if(i>=hz*5)assert.ok(plume.top>24&&plume.x>1)
      }
    }
    for(let i=0;i<hz*10;i++){
      ash.step(1/hz,player)
      if(i===hz*2)assert.ok(smoke.visible&&!glow.visible&&!lamp.intensity)
    }
    assert.ok(!smoke.visible&&!glow.visible&&!lamp.intensity)
  }
})
test('Smouldering parts retain soot but no incandescence, strong sources track moving wreckage',()=>{
  const {ash,lamp,smoke,glow}=setup()
  const body=anchor(),wing=anchor().add(v(9,0,-5))
  for(let i=0;i<180;i++){
    ash.fire(wing,1/60,.21,'wing')
    ash.step(1/60,player)
  }
  assert.ok(smoke.visible&&!glow.visible&&!lamp.intensity)
  for(let i=0;i<120;i++){
    body.x+=.03
    ash.fire(body,1/60,1,'body')
    ash.fire(wing,1/60,.56,'wing')
    ash.step(1/60,player)
    assert.ok(Math.abs(lamp.position.x-body.x+player.east)<1e-6)
    assert.ok(lamp.intensity>0)
  }
  ash.clear()
  ash.step(1/60,player)
  assert.ok(!smoke.visible&&!glow.visible&&!lamp.intensity)
})
test('Four fires and repeated overlapping ground bursts keep finite bounded draw counts',()=>{
  const {ash,smoke,glow}=setup()
  const sites=[anchor(),anchor().add(v(6,0,-5)),anchor().add(v(3,0,9)),anchor().add(v(-12,0,13))]
  for(let i=0;i<720;i++){
    if(i%90===0)ash.burst(sites[0],11,'ground',v(23,0,-5))
    for(const site of sites)ash.fire(site,1/60,site===sites[0]?1:.61,site)
    ash.step(1/60,player)
    if(i%20===0){inspect(glow);inspect(smoke)}
  }
  ash.clear()
  assert.equal(smoke.geometry.drawRange.count,0)
  assert.equal(glow.geometry.drawRange.count,0)
})

test('G3 lifts a hot flash above the impact and carries its cooling glow with the ejecta',()=>{
  const position=anchor().add(v(3,0,-7)),drift=v(12,0,-5)
  const original=setup(),low=setup(2),enhanced=setup(3)
  for(const {ash} of [original,low,enhanced]){
    ash.burst(position,6,'ground',drift)
    ash.step(1/60,player)
  }
  for(const {lamp} of [original,low]){
    assert.equal(lamp.intensity,8*6*6)
    assert.ok(lamp.position.distanceTo(v(3,.5,-7))<1e-6)
    assert.equal(lamp.color.getHex(),0xff7830)
  }
  const {ash,lamp}=enhanced
  const start=lamp.position.clone(),initial=lamp.intensity,green=lamp.color.g
  assert.ok(initial>original.lamp.intensity&&lamp.distance>original.lamp.distance)
  assert.ok(start.x>3&&start.y>.5&&start.z< -7)
  // Moving the aircraft rebases the lamp. Its absolute motion still
  // follows the drift vector and rising hot gas, not the player.
  ash.step(.14,{...player,east:player.east+20})
  const displacement=lamp.position.clone().sub(start).add(v(20,0,0))
  assert.ok(displacement.x>0&&displacement.y>0&&displacement.z<0)
  assert.ok(lamp.intensity>0&&lamp.intensity<initial)
  assert.ok(lamp.color.g<green&&lamp.color.r>lamp.color.g)
  ash.step(.24,player)
  assert.equal(lamp.intensity,0)
})

test('G3 limits overlapping flashes to one lamp and clears both sustained and transient spill',()=>{
  const {scene,ash,lamp,smoke,glow}=setup(5)
  const body=anchor()
  for(const r of [4,8,24,7])ash.burst(body,r,'air')
  ash.step(1/60,player)
  assert.ok(lamp.intensity>0&&lamp.intensity<=4100&&lamp.distance<=84)
  ash.clear()
  assert.equal(lamp.intensity,0)
  for(const kind of ['fire','trail']){
    ash[kind](body,1/60,1,kind)
    ash.step(1/60,player)
    assert.ok(lamp.position.y>.5&&lamp.intensity>0)
    ash.clear()
    ash.step(1/60,player)
    assert.ok(!lamp.intensity&&!glow.visible&&!smoke.visible)
  }
  assert.deepEqual(scene.children.filter(o=>o.isPointLight),[lamp])
})

test('G3 responds immediately to a change in reduced-motion preference',t=>{
  const saved=Object.getOwnPropertyDescriptor(globalThis,'matchMedia')
  t.after(()=>{
    if(saved)Object.defineProperty(globalThis,'matchMedia',saved)
    else delete globalThis.matchMedia
  })
  const preference={matches:false}
  globalThis.matchMedia=query=>query==='(prefers-reduced-motion: reduce)'?preference:null
  const {ash,lamp}=setup(3)
  function flash(){
    ash.clear()
    ash.burst(anchor(),6,'air')
    ash.step(1/60,player)
    return lamp.intensity
  }
  const bright=flash(),hot=lamp.color.g
  preference.matches=true
  const dim=flash()
  assert.ok(dim>0&&dim<bright*.25&&lamp.color.g<hot)
  preference.matches=false
  assert.equal(flash(),bright)
})
