import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFlightInput} from '../public/src/flightInput.js'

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
const {rig,keys}=await import('../public/src/camera.js')
const {flightFX}=await import('../public/src/flightFX.js')

test('Shift and arrows look around while manual and analog controls remain independent',()=>{
  const pad={roll:-.3,pitch:.4,boost:.67},look={}
  for(const shift of ['ShiftLeft','ShiftRight']){
    const input=new Set([shift,'ArrowLeft','ArrowDown'])
    assert.deepEqual(readFlightInput({},input,{pad},look),{...pad,brake:0})
    assert.deepEqual(look,{x:-1,y:1})
    input.add('KeyD');input.add('KeyS')
    assert.deepEqual(readFlightInput({},input,{},look),{roll:-1,pitch:1,boost:0,brake:0})
    // Touch and scripted flights use the same boost + pitch key codes.
    const touch=new Set([shift,'ArrowUp'])
    assert.deepEqual(readFlightInput({},touch,{keyboard:new Set()},look),{roll:0,pitch:1,boost:1,brake:0})
    assert.deepEqual(look,{x:0,y:0})
  }
})

function flight(plane,view,pad={}){
  const camera=new T.PerspectiveCamera(40,16/9,.05,8000),craft=new T.Group()
  const sim=rig({plane,camera,craft,ground:()=>0,sky:2,fx:flightFX()},{pad})
  sim.travel(true)
  sim.home(view)
  function run(frames=60){
    for(let i=0;i<frames;i++)sim.advance(1/60)
    return camera.getWorldDirection(new T.Vector3()).applyQuaternion(craft.quaternion.clone().invert())
  }
  return {sim,camera,run}
}

for(const [plane,name] of ['F-22','Su-57'].entries()){
  test(name+' looks through either shoulder to the rear, with a 270 degree cockpit arc',()=>{
    for(const view of [0,1,2,4])for(const sign of [1,-1]){
      const pad={lookX:sign}
      const {sim,run}=flight(plane,view,pad)
      run(1)
      assert.ok(-sign*sim.state.lookYaw>0&&Math.abs(sim.state.lookYaw)<.2)
      const dir=run()
      if(view===4){
        const yaw=Math.atan2(dir.x,-dir.z)
        assert.ok(Math.abs(yaw-sign*Math.PI*.75)<.001)
      }else assert.ok(dir.z>.93,'Rear view '+view+' '+dir.z)
      pad.lookX=0
      run()
      assert.equal(sim.state.lookYaw,0)
    }
  })
  test(name+' can turn and look independently and release back to the previous mouse pose',()=>{
    for(const view of [0,2,4]){
      const pad={pitch:.29,roll:.42,boost:.56}
      const normal=flight(plane,view,{...pad})
      const look=flight(plane,view,pad)
      for(const mode of [normal,look])mode.sim.adjust(48,21)
      pad.lookX=.42
      pad.lookY=-.46
      const left=normal.run(),right=look.run()
      assert.ok(left.angleTo(right)>.5)
      for(const field of ['pitch','heading','bank','speed','altitude','east','south'])
        assert.equal(normal.sim.state[field],look.sim.state[field])
      pad.lookX=pad.lookY=0
      assert.ok(normal.run().angleTo(look.run())<1e-6)
      keys.add('ShiftRight');keys.add('ArrowRight');keys.add('ArrowUp')
      look.run(24)
      assert.ok(look.sim.state.lookYaw<-.5&&look.sim.state.lookPitch>.5)
      look.sim.travel(false)
      assert.equal(look.sim.state.lookYaw,0)
      assert.equal(look.sim.state.lookPitch,0)
    }
  })
}
