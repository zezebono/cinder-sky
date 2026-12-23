import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
const files={three:'three.webgpu.js','three/tsl':'three.tsl.js','three/webgpu':'three.webgpu.js'}
registerHooks({resolve(spec,ctx,next){
  return files[spec]?{shortCircuit:true,url:new URL('../public/vendor/'+files[spec],import.meta.url).href}:next(spec,ctx)
}})
const {airframeField}=await import('../public/src/airframeField.js')
test('only the active airframe can publish its field, hidden while damaged',async()=>{
  const pending=[]
  const f=airframeField(i=>new Promise(resolve=>pending.push({i,resolve})))
  f.select(0)
  assert.equal(f.ready.value,0)
  const a=f.refine()
  assert.equal(a,f.refine())
  f.select(1)
  const b=f.refine()
  const texture=f.map
  assert.deepEqual(pending.map(p=>p.i),[0,1])
  pending[1].resolve(Uint8Array.of(143))
  assert.equal(await b,true)
  pending[0].resolve(Uint8Array.of(90))
  assert.equal(await a,false)
  assert.equal(f.ready.value,1)
  assert.equal(texture.image.data[0],143)
  f.setIntact(false)
  assert.equal(f.ready.value,0)
  f.setIntact(true)
  assert.equal(f.ready.value,1)
  f.select(0)
  assert.equal(f.ready.value,0)
  assert.equal(f.map,texture)
})
test('a missing field leaves the standard materials enabled and can be retried',async()=>{
  let attempt=0
  const f=airframeField(async()=>{if(!attempt++)throw Error('offline');return Uint8Array.of(128)})
  f.select(0)
  assert.equal(await f.refine(),false)
  assert.equal(f.ready.value,0)
  assert.equal(await f.refine(),true)
  assert.equal(f.ready.value,1)
})
