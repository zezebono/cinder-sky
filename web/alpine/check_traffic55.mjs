import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createTrafficSound,trafficControls} from '../public/src/trafficAudio.js'
import {flightTextures} from '../public/src/flightSound.js'

const pilot={view:0,heading:0,slip:0,speed:205,pathAngle:0}
const target={plane:1,dx:0,dy:0,dz:-240,vx:0,vy:0,vz:-205,
  x:0,y:0,z:-240,speed:205,power:.2,damage:0,
  normalG:1,bankRate:0,aoa:0,separation:0}
const at=(jet={},s={})=>trafficControls({...pilot,...s},{...target,...jet})

test('Doppler tracks relative velocity, independent of the orbit camera',()=>{
  assert.equal(at().doppler,1)
  const front=at({vz:205}),rear=at({vz:205,dz:240})
  assert(front.closing>0&&front.doppler>1&&front.front===1)
  assert(rear.closing<0&&rear.doppler<1&&rear.front===0)
  assert.equal(front.doppler,at({vz:205,x:240,z:0}).doppler)
  assert.equal(at({x:-120}).pan,-at({x:120}).pan)
  assert(at({dx:14,dz:0,vz:205}).sweep>.9)
})

test('distant, terrain-masked and cockpit sounds lose brightness and direction',()=>{
  const near=at({x:72}),far=at({x:72,dz:-900})
  assert(near.level>far.level&&near.hz>far.hz)
  assert.equal(at({dz:-1700}).level,0)
  for(const muted of [at({x:72,covered:true}),at({x:72},{view:4})]){
    assert(muted.hz<near.hz&&muted.pan<near.pan&&muted.level<near.level)
  }
  assert(at({normalG:8}).load>at().load)
  assert(at({power:1,damage:.6}).power<at({power:1}).power)
  assert(Object.values(at({dz:0,z:0,speed:0})).every(Number.isFinite))
})

test('rival and falling wreck reuse flight beds and retire on landing or reset',()=>{
  const gains=[],loops=[]
  const param=()=>({value:0,setValueAtTime(v){assert(Number.isFinite(v));this.value=v},
    setTargetAtTime(v){assert(Number.isFinite(v));this.value=v}})
  const node=()=>({connect(out){this.output=out;return out}})
  const ctx={currentTime:0,createBuffer(c,n){const a=new Float32Array(n);return {getChannelData:()=>a}},
    createGain(){const gain=param();gains.push(gain);return {...node(),gain}},
    createStereoPanner(){return {...node(),pan:param()}},
    createDelay(){return {...node(),delayTime:param()}},
    createBiquadFilter(){return {...node(),frequency:param(),Q:param()}},
    createBufferSource(){return {...node(),playbackRate:param(),start(){loops.push(this)}}}}
  const beds=flightTextures(ctx)
  const run=createTrafficSound(ctx,node())
  assert(loops.length>0&&loops.every(source=>beds.includes(source.buffer)))
  const count=loops.length
  run(pilot,target)
  assert(gains[0].value>0)
  ctx.currentTime=.2
  run(pilot,null)
  assert.equal(gains[0].value,0)
  const ruin={age:.43,speed:180,spin:.8,jet:1,distance:29}
  run({...pilot,watching:true,ruin},null)
  assert(gains[0].value>0)
  ctx.currentTime=.8
  run({...pilot,watching:true,ruin:{...ruin,landed:true}},null)
  assert.equal(gains[0].value,0)
  run(pilot,target)
  run()
  assert.equal(gains[0].value,0)
  assert.equal(loops.length,count)
})
