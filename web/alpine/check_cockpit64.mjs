import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

// Real pilot camera and control geometry, without the browser renderer.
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
const {crew}=await import('../public/src/crew.js')
const {cockpitCull,shadowLayer}=await import('../public/src/cockpitCull.js')
const {rig}=await import('../public/src/camera.js')
const {flightFX}=await import('../public/src/flightFX.js')

for(const [plane,jet] of ['F-22','Su-57'].entries()){
  test(jet+' skips hidden crew, restoring controls at the first visible frame',()=>{
    const camera=new T.PerspectiveCamera(26,16/9,.045,4500)
    const sun=new T.DirectionalLight(),craft=new T.Group(),root=new T.Group()
    sun.position.set(.159,.178,-.958)
    const sim=rig({camera,plane,craft,fx:flightFX(),ground:()=>0,sky:2})
    const drive=crew(root,!!plane),cull=cockpitCull(root)
    const seen=m=>m.visible&&m.layers.test(camera.layers)
    const part=name=>seen(root.getObjectByName(name))
    const meshes=[]
    root.traverse(m=>{if(m.isMesh)meshes.push(m)})
    const clip=new T.Matrix4(),frustum=new T.Frustum(),point=new T.Vector3()
    function check(input={}){
      sim.advance(1/60)
      root.quaternion.copy(craft.quaternion)
      drive({...sim.state,...input},1/60)
      cull(camera,sun)
      clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
      frustum.setFromProjectionMatrix(clip,camera.coordinateSystem)
      // Check independently against every actual vertex on rejected parts.
      for(const m of meshes)if(!seen(m)){
        const p=m.geometry.attributes.position
        for(let i=0;i<p.count;i++){
          point.fromBufferAttribute(p,i).applyMatrix4(m.matrixWorld)
          if(frustum.containsPoint(point))assert.fail('Dropped visible '+m.name)
        }
      }
    }
    sim.travel(true)
    sim.home(4)
    check()
    assert.ok(!part('Crew • textile and engraving')&&!part('Crew • seams and harness'))
    if(plane){
      assert.ok(part('Grip • satin graphite')&&part('Levers • satin graphite'))
      assert.ok(!part('Pilot • right hand and sleeve'))
    }else assert.ok(!meshes.some(seen))
    sim.focusControl('stick',true)
    check({stickPitch:1,stickRoll:-1})
    assert.ok(part('Grip • satin graphite'))
    sim.focusControl('throttle',true)
    check({power:1})
    assert.ok(part('Levers • satin graphite'))
    sim.home(4)
    sim.adjust(0,-250)
    for(let i=0;i<22;i++)check({brake:1,stickRoll:1})
    assert.ok(part('Crew • textile and engraving'))
    camera.coordinateSystem=T.WebGPUCoordinateSystem
    camera.aspect=9/16
    sim.state.bank=1.42
    sim.adjust(-360,434)
    sim.zoom(2.6)
    for(let i=0;i<18;i++)check({stickPitch:-1})
  })
}

test('Only retain offscreen shadows that can reach the picture',()=>{
  const root=new T.Group(),sun=new T.DirectionalLight()
  const camera=new T.PerspectiveCamera(60,1,.045,4500)
  const m=new T.Mesh(new T.BoxGeometry(.1,.1,.1))
  root.add(m)
  m.position.set(0,-1,-1)
  m.castShadow=true
  const cull=cockpitCull(root)
  sun.position.set(0,1,0)
  cull(camera,sun)
  assert.equal(m.visible,false)
  sun.position.set(0,-1,0)
  cull(camera,sun)
  assert.ok(m.visible&&m.layers.isEnabled(shadowLayer)&&!m.layers.test(camera.layers))
  m.position.y=0
  cull(camera,sun)
  assert.ok(m.visible&&m.layers.test(camera.layers))
})

test('A triangle across the view survives even when every vertex is offscreen',()=>{
  const root=new T.Group(),camera=new T.PerspectiveCamera(60,1,.045,4500)
  const m=new T.Mesh(new T.PlaneGeometry(4000,4000,2,1))
  m.position.z=-1
  m.scale.setScalar(.001)
  root.add(m)
  cockpitCull(root)(camera,new T.DirectionalLight())
  assert.ok(m.visible&&m.layers.test(camera.layers))
})
