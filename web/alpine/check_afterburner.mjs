import {registerHooks} from 'node:module'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createFlight} from '../public/src/flight.js'
import {repairFlight,takeHit} from '../public/src/integrity.js'

const three=new URL('../public/vendor/three.webgpu.js',import.meta.url).href
const tsl=new URL('../public/vendor/three.tsl.js',import.meta.url).href
registerHooks({resolve(spec,ctx,next){
  if(spec==='three'||spec==='three/webgpu')return {shortCircuit:true,url:three}
  if(spec==='three/tsl')return {shortCircuit:true,url:tsl}
  return next(spec,ctx)
}})
const {plume}=await import('../public/src/plume.js')
const {engineTrails,outlets}=await import('../public/src/engines.js')
const {Quaternion,Vector3}=await import('three')
const {flightFX}=await import('../public/src/flightFX.js')

// Exercise the same module aliases, instancing and throttle envelope as a flight.
// Browser R04 additionally checks compilation, drawing and actual frame time.
for(const [id,jet] of ['F-22','Su-57'].entries()){
  for(const gpu of [true,false]){
    test(jet+' '+(gpu?'WebGPU':'WebGL 2')+' exhaust fits the lip and cuts out at speed',async()=>{
      const renderer={isWebGPURenderer:true,backend:{isWebGPUBackend:gpu}}
      const {root,update}=await plume(renderer,!!id)
      const mesh=root.getObjectByName('Afterburner ports')
      assert.equal(root.children.length,1)
      assert.equal(mesh.geometry.instanceCount,2)
      assert.ok(mesh.renderOrder<4 && !mesh.material.depthWrite)
      const {fyPort:port,fyExtent:size}=mesh.geometry.attributes
      assert.equal(port.getX(0),-port.getX(1))
      assert.notEqual(port.getW(0),port.getW(1))
      assert.equal(size.getX(0)>size.getZ(0),!id)
      assert.equal(port.getW(0)<0,!id)
      assert.ok(Math.abs(root.position.z-(id?7.61:6.82))<.10)
      const fx=flightFX(),state=createFlight(id,{speed:380,altitude:4000})
      function step(drive,external=true){
        state.power=drive
        fx.step(state,1/60,drive,0,0)
        update(state,1/60,fx,external)
      }
      step(0,false)
      assert.ok(!root.visible)
      step(0)
      assert.ok(root.visible&&mesh.visible)
      mesh.onAfterRender()
      step(0)
      assert.ok(fx.boost>0&&!root.visible)
      for(let n=0;n<80;n++)step(1)
      assert.ok(root.visible&&mesh.visible)
      step(1,false)
      assert.ok(!root.visible)
      step(1)
      assert.ok(root.visible)
      const phase=port.getW(1)
      state.integrity={regions:{engineR:.34,engineL:0}}
      step(1)
      assert.equal(size.getW(0),1)
      assert.ok(size.getW(1)>0&&size.getW(1)<1)
      state.integrity.regions.engineR=.82
      step(1)
      assert.equal(size.getW(1),0)
      assert.equal(size.getW(0),1)
      assert.equal(port.getW(1),phase)
      repairFlight(state)
      step(1)
      assert.equal(size.getW(1),1)
      for(let n=0;n<80;n++)step(0)
      assert.ok(fx.boost>0&&!root.visible)
    })
  }
  test(jet+' keeps engine fires at their own outlets through turns, other hits and repair',()=>{
    const state=createFlight(id,{speed:290,altitude:1300})
    const q=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),1.4)
    const calls=[]
    const trails=engineTrails({trail(p,dt,k,source,engine){
      assert.ok(engine&&k>0)
      const local=p.clone().sub(new Vector3(state.east,state.altitude,state.south)).applyQuaternion(q.clone().invert())
      calls.push({local,source})
    }})
    function hit(panel,x,z){
      takeHit(state,{panel,x,z,weapon:'gun'})
      return trails(state,q,1/60)
    }
    const {x,z}=outlets[id]
    assert.equal(hit('rearR',x,5),true)
    assert.equal(hit('tipL',-5,2),false)
    assert.equal(hit('rearL',-x,5),true)
    assert.equal(calls.length,4)
    assert.equal(calls[0].source,calls[1].source)
    assert.equal(calls[0].source,calls[3].source)
    assert.notEqual(calls[0].source,calls[2].source)
    for(const [i,{local}] of calls.entries()){
      assert.ok(Math.abs(local.x-(i===2?-x:x))<.001&&Math.abs(local.z-z)<.3)
    }
    repairFlight(state)
    assert.equal(hit('tipL',-5,2),false)
    assert.equal(calls.length,4)
    hit('rearR',x,5)
    assert.notEqual(calls[0].source,calls[4].source)
  })
}
