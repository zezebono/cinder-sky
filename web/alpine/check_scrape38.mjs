// node --test web/alpine/check_scrape38.mjs
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {registerHooks} from 'node:module'
const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(spec,ctx,next){
  return spec==='three'?{shortCircuit:true,url:three}:next(spec,ctx)
}})
const T=await import('three')
const {createScrape}=await import('../public/src/scrape.js')
const v=(...args)=>new T.Vector3(...args)
const player={east:16379,south:-3276,altitude:907}
const ground=(x,z)=>309+.43*(x-player.east)+.14*(z-player.south)
const normal=v(-.43,1,-.14).normalize()
const track=x=>v(x+player.east,ground(x+player.east,player.south),player.south)
const velocity=v(24,24*.43,0)
function setup(terrain=ground){
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(40,16/9,.05,4500)
  camera.position.set(0,347-player.altitude,50)
  camera.lookAt(0,309-player.altitude,0)
  const fx=createScrape(scene,camera,terrain)
  const mesh=scene.children[0],g=mesh.geometry
  function sample(){
    const vertices=g.drawRange.count/6*4
    assert.ok(mesh.visible&&vertices>0&&vertices<=g.attributes.position.count)
    for(const a of Object.values(g.attributes)){
      assert.ok(a.array.subarray(0,vertices*a.itemSize).every(Number.isFinite))
    }
    let x=0,top=0,heat=0
    const {position:p,color}=g.attributes
    for(let i=0;i<vertices;i++){
      const h=p.getY(i)+player.altitude-ground(p.getX(i)+player.east,p.getZ(i)+player.south)
      assert.ok(h>=-.001)
      x+=p.getX(i)
      top=Math.max(top,h)
      heat+=color.getX(i)*color.getW(i)
    }
    return {x:x/vertices,top,heat,vertices}
  }
  return {scene,fx,mesh,g,sample}
}

test('Short scrape stays on the hillside, lags behind the moving panel and cools',()=>{
  const recordings=[30,60,120].map(hz=>{
    const {fx,sample}=setup()
    for(let i=1;i<=hz;i++){
      fx.drag(track(-12+24*i/hz),velocity,normal,1,1/hz)
      fx.step(1/hz,player)
    }
    const hot=sample()
    assert.ok(hot.x<11&&hot.x>1&&hot.top<1.4&&hot.heat>4)
    for(let i=0;i<hz/2;i++)fx.step(1/hz,player)
    const cold=sample()
    assert.ok(cold.heat<hot.heat*.2)
    return hot
  })
  for(const s of recordings){
    assert.equal(s.vertices,recordings[0].vertices)
    assert.ok(Math.abs(s.x-recordings[0].x)<.025)
  }
})

test('A vertical hit, resting wreck or water does not shed sparks',()=>{
  for(const terrain of [ground,()=>-1]){
    const {mesh,fx}=setup(terrain)
    for(let i=0;i<60;i++){
      fx.drag(track(0),terrain===ground?normal.clone().multiplyScalar(-80):velocity,normal,1,1/60)
      fx.drag(track(0),v(0,0,0),normal,1,1/60)
      fx.step(1/60,player)
      assert.ok(!mesh.visible)
    }
  }
})

test('Overlapping sliding panels share one bounded buffer and leave no residual draw',()=>{
  const {scene,fx,mesh,g,sample}=setup()
  for(let i=0;i<90;i++){
    for(let j=0;j<8;j++)fx.drag(track(0),velocity,normal,1,1/30)
    fx.step(1/30,player)
  }
  sample()
  assert.equal(scene.children.length,1)
  fx.step(1.2,player)
  assert.ok(!mesh.visible&&g.drawRange.count===0)
  fx.drag(track(0),velocity,normal,1,.06)
  fx.step(.06,player)
  assert.ok(mesh.visible&&mesh.geometry===g)
  fx.clear()
  assert.ok(!mesh.visible&&g.drawRange.count===0)
})
