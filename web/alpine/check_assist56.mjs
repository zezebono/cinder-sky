import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {createOrdnanceAudio} from '../public/src/ordnanceAudio.js'

const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(s,c,next){return s==='three'?{url:three,shortCircuit:true}:next(s,c)}})
globalThis.matchMedia=()=>({matches:false})
const T=await import('three')
const {createGunSight}=await import('../public/src/gunSight.js')
const {createBurst}=await import('../public/src/burst.js')
const {advanceFlight,createFlight}=await import('../public/src/flight.js')
const v=(...a)=>new T.Vector3(...a)
function scene(){
  const camera=new T.PerspectiveCamera(48,16/9,.1,5000)
  camera.position.set(0,6,26)
  camera.lookAt(0,0,0)
  camera.updateMatrixWorld()
  const craft=new T.Group(),origin=v(1.46,.34,-3.45)
  const state=createFlight(0,{flight:true,view:0,burst:{remaining:80},
    focus:{rival:'su57',phase:'outside',dx:1.46,dy:3.8,dz:-210,vx:0,vy:0,vz:-205}})
  return {camera,craft,origin,state}
}

for(const [plane,name] of ['F-22','Su-57'].entries()){
  test(name+' short pitch taps move the circle less, independently of frame rate',()=>{
    for(const pitch of [-1,1]){
      const values=[]
      for(const fps of [30,60,120]){
        const {camera,craft,origin,state}=scene()
        state.plane=plane
        const raw=createGunSight(860,.83),stabilized=createGunSight(860,.83)
        let y0,y1,max=0,full=0
        for(let i=0;i<fps;i++){
          const dt=1/fps
          advanceFlight(state,{pitch:i>=fps*.2&&i<fps/3?pitch:0},dt,()=>0)
          craft.rotation.set(state.pitch+.013,state.heading,state.bank,'YXZ')
          const a=raw(state,origin,craft.quaternion,camera)
          const b=stabilized(state,origin,craft.quaternion,camera,dt)
          assert(a.visible&&b.visible)
          y0??=a.y;y1??=b.y
          max=Math.max(max,Math.abs(b.y-y1))
          full=Math.max(full,Math.abs(a.y-y0))
        }
        assert(max<.6*full)
        values.push(max)
      }
      assert(Math.max(...values)-Math.min(...values)<.01)
    }
  })
}

test('the point on the HUD predicts the same direction used to emit the burst',()=>{
  const {camera,craft,state}=scene()
  const burst=createBurst({scene:new T.Scene(),ground:()=>0,plane:0,camera,craft},()=>{})
  const target=state.focus
  Object.assign(target,{dx:8,dy:8,vx:-3})
  burst.press(1)
  burst.advance(state,1/60,v())
  burst.step(state,1/60,0)
  burst.release(1)
  const {cue,traces}=state.burst
  const pulse=traces.find(t=>t.age===0)
  assert.equal(cue.mode,'aligned')
  const t=cue.arc*.83
  const expected=pulse.point.clone().addScaledVector(pulse.dir,860*t)
    .addScaledVector(v(target.vx,target.vy,target.vz),-t).project(camera)
  assert(Math.hypot(cue.x-(.5+.5*expected.x),cue.y-(.5-.5*expected.y))<.004)
  const dir=pulse.dir.clone()
  target.dx=-60
  craft.rotation.x=.22
  burst.advance(state,1/60,v())
  burst.step(state,1/60,0)
  assert(pulse.dir.equals(dir))
  assert.equal(state.burst.remaining,899)
})

test('assistance releases on terrain, view changes, destruction and reset',()=>{
  const {camera,craft,origin,state}=scene(),read=createGunSight(860,.83)
  const dir=v(),step=()=>read(state,origin,craft.quaternion,camera,1/60,dir)
  state.view=4;state.focus.dx=11
  for(let i=0;i<20;i++)step()
  assert(dir.x>.01)
  for(const patch of [{covered:true},{off:true},{phase:'destroyed'},{behind:true},{dz:-1300}]){
    const prev=state.focus
    state.focus={...prev,...patch}
    assert(!step().visible)
    assert(dir.equals(v(0,0,-1)))
    state.focus=prev
  }
  state.view=1
  assert(!step().visible)
  state.view=4
  read.reset()
  state.focus.dx=origin.x
  step()
  assert(Math.abs(dir.x)<1e-6)
})

test('own launch has stereo width and low end, incoming launch stays separate',()=>{
  const buffers=[]
  const param=()=>({value:0})
  const node=()=>({connect:x=>x,frequency:param(),Q:param(),gain:param(),pan:param(),playbackRate:param()})
  const ctx={currentTime:0,createGain:node,createBiquadFilter:node,createStereoPanner:node,
    createBufferSource:()=>({...node(),start(){buffers.push(this.buffer)}}),
    createBuffer(n,len){
      const data=Array.from({length:n},()=>new Float32Array(len))
      return {data,getChannelData:i=>data[i]}
    }}
  const a=createOrdnanceAudio(ctx,node())
  for(const kind of ['medium','short']){
    a.play('hostileLaunch',1,kind)
    a.play('whoosh',1,kind)
    a.play('whoosh',-1,kind,true)
    const [hostile,local,again]=buffers.splice(0)
    assert.equal(hostile.data.length,1)
    assert.equal(local,again)
    const [l,r]=local.data
    assert(l.every((s,i)=>Number.isFinite(s+r[i])&&Math.max(Math.abs(s),Math.abs(r[i]))<=1))
    assert(l.at(-1)===0&&r.at(-1)===0)
    assert(l.some((s,i)=>Math.abs(s-r[i])>.1))
    function bass(x){
      let low=0,sum=0
      for(let i=0;i<9600;i++){low+=.03*(x[i]-low);sum+=low*low}
      return sum
    }
    assert((bass(l)+bass(r))/2>1.1*bass(hostile.data[0]))
  }
})
