import {registerHooks} from 'node:module'
import assert from 'node:assert/strict'
const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(spec,ctx,next){return spec==='three'?{shortCircuit:true,url:three}:next(spec,ctx)}})
globalThis.matchMedia=()=>({matches:false})
const {createBurst}=await import('../public/src/burst.js')
const T=await import('three')
const scene=new T.Scene(),craft=new T.Group(),camera=new T.PerspectiveCamera()
const state={flight:true,altitude:82,east:0,south:0,view:0}
let fired=0
const burst=createBurst({scene,craft,camera,ground:()=>0},()=>fired++)
const move=new T.Vector3()
for(const hz of [20,30,60,90,120]){
 burst.reset()
 fired=0
 burst.press(1)
 for(let i=0;i<hz*5;i++)burst.step(state,1/hz,0,move)
 console.log(hz,fired)
 assert.equal(fired,90)
 burst.stop()
 for(let i=0;i<hz;i++)burst.step(state,1/hz,0,move)
 assert(!scene.children[0].visible)
}
burst.press(1)
for(let i=0;i<3100;i++)burst.step(state,1/60,0,move)
assert.equal(fired,900)
assert.equal(state.burst.remaining,0)
assert.equal(state.burst.firing,false)
burst.stop()
burst.step(state,1/60,1,move)
assert.equal(state.burst.remaining,900)
console.log('empty, release and per-plane state passed')
