// node --test web/alpine/check_soil37.mjs
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(spec,ctx,next){
  return spec==='three'?{shortCircuit:true,url:three}:next(spec,ctx)
}})
const T=await import('three')
const {createSoil}=await import('../public/src/soil.js')
const v=(...xyz)=>new T.Vector3(...xyz)
const uphill=v(-.54,1,.3).normalize(),flat=v(0,1,0)
const source=v(48172,1910,-12344)
const player={east:source.x,altitude:source.y+530,south:source.z}

function setup(n=flat){
  const ground=(x,z)=>source.y-((x-source.x)*n.x+(z-source.z)*n.z)/n.y
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(50,16/9,.05,5000)
  camera.position.set(0,-490,66)
  camera.lookAt(0,-530,0)
  const soil=createSoil(scene,camera,ground)
  const mesh=scene.children.find(m=>m.isMesh)
  function inspect(){
    const g=mesh.geometry,count=g.drawRange.count,vertices=count/6*4
    assert.ok(count>0&&count%6===0&&count<=g.index.count)
    assert.ok(g.index.array.subarray(0,count).every(i=>i<vertices))
    for(const attr of Object.values(g.attributes)){
      assert.ok(attr.count>=vertices)
      assert.ok(attr.array.subarray(0,vertices*attr.itemSize).every(Number.isFinite))
    }
    const {position:p,color,uv}=g.attributes
    let mean=0,apex=0,opacity=0,stones=0
    for(let i=0;i<vertices;i++){
      const h=p.getY(i)+player.altitude-ground(p.getX(i)+player.east,p.getZ(i)+player.south)
      assert.ok(h>=-.001)
      mean+=p.getX(i)
      apex=Math.max(apex,h)
      opacity+=color.getW(i)
      if(i%4===0&&uv.getY(i)>=.75)stones++
    }
    return {mean:mean/vertices,apex,opacity,stones,vertices}
  }
  return {mesh,soil,inspect}
}

test('Slope clipping, drag and skipping stones agree across different frame rates',()=>{
  const samples=[30,60,120].map(hz=>{
    const {soil,inspect}=setup(uphill)
    soil.impact(source,v(146,-79,-65),uphill,1)
    const frames=[]
    for(let i=1;i<=hz*3;i++){
      soil.step(1/hz,player)
      if(i%(hz/2)===0)frames.push(inspect())
    }
    return frames
  })
  for(const path of samples){
    for(let i=0;i<path.length;i++){
      for(const key in path[i])assert.ok(Math.abs(path[i][key]-samples[0][i][key])<.002,key)
    }
    assert.ok(path[0].stones>100&&path[0].opacity>path[4].opacity*3)
  }
})
test('The spray follows the direction of the impact and gains height on steeper hits',()=>{
  function sample(speed){
    const {soil,inspect}=setup()
    soil.impact(source,speed,flat)
    soil.step(.65,player)
    return inspect()
  }
  assert.ok(sample(v(155,-60,0)).mean>4&&sample(v(-155,-60,0)).mean< -4)
  assert.ok(sample(v(0,-170,0)).apex>sample(v(0,-16,0)).apex)
})
test('Overlapping hits stay within a single reusable draw, then retire cleanly',()=>{
  const {mesh,soil,inspect}=setup()
  const speed=v(120,-50,17)
  soil.impact(source,speed,flat,1)
  for(let i=0;i<40;i++)soil.impact(source,speed,flat,.28)
  soil.step(.34,player)
  assert.ok(mesh.visible&&inspect().stones>200)
  const g=mesh.geometry
  soil.step(6,player)
  assert.ok(!mesh.visible&&g.drawRange.count===0)
  soil.impact(source,speed,flat,1)
  soil.step(.17,player)
  assert.ok(mesh.visible&&g===mesh.geometry)
  soil.clear()
  assert.ok(!mesh.visible&&g.drawRange.count===0)
})
