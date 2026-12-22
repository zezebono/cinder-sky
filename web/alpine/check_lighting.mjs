import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {test} from 'node:test'

registerHooks({resolve(spec,ctx,next){
  if(spec!=='three'&&spec!=='three/tsl')return next(spec,ctx)
  const file=spec==='three'?'three.webgpu.js':'three.tsl.js'
  return {url:new URL('../public/vendor/'+file,import.meta.url).href,shortCircuit:true}
}})
const T=await import('three')
const {terrainProbe}=await import('../public/src/terrainProbe.js')

function setup(temporal){
  const calls=[],location=new T.Vector3(0,1800,0)
  const renderer={backend:{isWebGPUBackend:true},compute:pass=>calls.push(pass)}
  return {calls,location,...terrainProbe(renderer,{location},temporal)}
}

test('WebGL skips storage textures and compute entirely',()=>{
  assert.equal(terrainProbe({backend:{}},null,true),null)
})

test('G4 traces one pass and skips unchanged views',()=>{
  const {calls,location,update}=setup(false)
  update(true,0,2,false)
  update(true,0,2,false)
  assert.deepEqual(calls.map(p=>p.dispatchSize),[[24,12,1]])
  location.z+=3
  update(true,0,2,false)
  assert.equal(calls[0],calls[1])
})

test('G5 resolves from 128×64 to 256×128 with alternating histories',()=>{
  const {calls,location,update}=setup(true)
  for(let i=0;i<3;i++){
    location.z+=3
    update(true,0,2,false)
    update(true,0,2,false)
  }
  assert.equal(calls.length,6)
  assert.deepEqual(calls[0].dispatchSize,[16,8,1])
  assert.deepEqual(calls[1].dispatchSize,[32,16,1])
  assert.equal(calls[0],calls[2])
  assert.notEqual(calls[1],calls[3])
  assert.equal(calls[1],calls[5])
})

test('seeks, weather and returning from cockpit refresh a stationary probe',()=>{
  const {calls,update}=setup(true)
  update(true,0,2,false)
  update(true,0,2,true)
  update(true,0,3,false)
  update(true,.4,3,false)
  assert.equal(calls.length,8)
  update(false,.4,3,true)
  assert.equal(calls.length,8)
  update(true,.4,3,false)
  assert.equal(calls.length,10)
})
