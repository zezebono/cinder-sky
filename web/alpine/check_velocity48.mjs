import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {createFlight} from '../public/src/flight.js'

// Exercise the real flight camera without starting the browser renderer.
const three=new URL('../public/vendor/three.core.js',import.meta.url).href
const vectors='data:text/javascript,'+encodeURIComponent(
  "import {Vector3} from 'three'; export const vec=(...args)=>new Vector3(...args)")
registerHooks({resolve(spec,ctx,next){
  if(spec==='three')return {url:three,shortCircuit:true}
  if(spec==='./render.js')return {url:vectors,shortCircuit:true}
  return next(spec,ctx)
}})
const T=await import('three')
const {flightFX}=await import('../public/src/flightFX.js')
globalThis.window={innerHeight:1080}
globalThis.matchMedia=()=>({matches:false})
const normal=await import('../public/src/camera.js')
globalThis.matchMedia=()=>({matches:true})
const reduced=await import('../public/src/camera.js?reduce')

function sample({plane=0,view=0,speed=205,height=160,aspect=16/9,mode=normal,boost=false}={}){
  const camera=new T.PerspectiveCamera(26,aspect,.045,4500)
  const sim=mode.rig({camera,plane,craft:new T.Group(),fx:flightFX(),ground:()=>0,sky:0})
  sim.travel(true)
  sim.home(view)
  const s=sim.state
  // Settle lens filters in level flight at the requested speed.
  for(let i=0;i<180;i++){
    Object.assign(s,createFlight(plane,{speed,altitude:height,flight:true}))
    sim.advance(1/60)
  }
  const initial=camera.fov
  if(boost)mode.keys.add('ShiftLeft')
  for(let i=0;i<60;i++)sim.advance(1/60)
  mode.keys.clear()
  return {initial,fov:camera.fov,position:[s.east,s.altitude,s.south],speed:s.speed}
}

for(const plane of [0,1]){
  const jet=plane?'Su-57':'F-22'
  test(jet+' has more peripheral coverage in high-speed low passes',()=>{
    const low=speed=>sample({plane,speed}).initial
    assert.ok(low(340)>low(205)+10)
    assert.ok(low(205)>low(95)+5)
    assert.ok(low(340)>sample({plane,height:925,speed:340}).initial)
  })
  test(jet+' preserves the flight path when the camera responds to thrust',()=>{
    for(const aspect of [16/9,9/16])for(const view of [0,2,4]){
      const options={plane,aspect,view}
      const coast=sample(options)
      const fast=sample({...options,boost:true})
      const calm=sample({...options,boost:true,mode:reduced})
      assert.deepEqual(fast.position,calm.position)
      assert.equal(fast.speed,calm.speed)
      assert.equal(calm.fov,calm.initial)
      if(view===4)assert.equal(fast.fov,coast.fov)
      else assert.ok(fast.fov>coast.fov+1 && fast.fov<=103)
    }
  })
}
