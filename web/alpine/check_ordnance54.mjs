import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createOrdnanceAudio,motorPerspective} from '../public/src/ordnanceAudio.js'
import {passMotion} from '../public/src/passAudio.js'

test('exhaust follows the listener, darkens with distance, and is filtered in the cockpit',()=>{
  const left={x:-4,y:-3,z:-15}
  const near=motorPerspective(left,-2,.1,false,false)
  const far=motorPerspective({x:5,y:0,z:-155},-2,1,false,false)
  const inside=motorPerspective(left,-2,.1,true,false)
  const small=motorPerspective(left,-2,.1,false,true)
  assert(near.pan<0&&far.pan>0)
  assert(near.pitch>far.pitch&&near.gain>far.gain&&near.hz>far.hz)
  assert(inside.hz<near.hz&&inside.gain<near.gain)
  assert(small.pitch>near.pitch)
})

test('incoming pitch bend follows the pass, with an approach before closest point',()=>{
  const close=passMotion(false,-7,7,{speed:270,height:3})
  const far=passMotion(false,7,66,{speed:270,height:3})
  const quick=passMotion(false,7,7,{speed:570,height:3})
  assert.equal(close.bearing,-far.bearing)
  assert(close.gain>far.gain)
  assert(quick.pitch>close.pitch&&quick.endPitch/quick.pitch<close.endPitch/close.pitch)
  assert.equal(passMotion(true,0,7,{lead:.16}).duration,.16)
  assert(passMotion(false,-7,7,{speed:270,height:-3}).pitch<close.pitch)
})

test('door, ejection, ignition, return fire and near miss have separate envelopes and stop on pause',()=>{
  const voices=[]
  const param=()=>({value:1,setTargetAtTime(v){this.target=v},cancelScheduledValues(){},linearRampToValueAtTime(){}})
  const node=()=>({connect(n){this.to=n;return n},disconnect(){}})
  const ctx={currentTime:0,
    createGain:()=>({...node(),gain:param()}),
    createStereoPanner:()=>({...node(),pan:param()}),
    createBiquadFilter:()=>({...node(),frequency:param(),Q:param()}),
    createBufferSource:()=>({...node(),playbackRate:param(),start(){voices.push(this)},stop(t){this.stopAt=t}}),
    createBuffer(c,n){const wave=new Float32Array(n);return {getChannelData:()=>wave}}
  }
  const bus=node(),audio=createOrdnanceAudio(ctx,bus)
  for(const name of ['unfold','eject','whoosh','shut','latch','cover','skin','strike','graze','hostileGun','hostileLaunch']){
    audio.play(name,-2,'medium',false,25)
    const v=voices.at(-1),a=v.buffer.getChannelData(0)
    assert.equal(v.to.to.to.to,bus)
    assert(a.every(x=>Number.isFinite(x)&&Math.abs(x)<=1))
    assert(a.some(x=>Math.abs(x)>.3)&&a[0]===0&&a.at(-1)===0)
  }
  assert.equal(voices.length,11)
  assert.notEqual(voices[0].buffer,voices[1].buffer)
  assert.notEqual(voices[1].buffer,voices[2].buffer)
  audio.follow({x:45,y:0,z:-90},false)
  assert(voices[2].to.to.pan.target>0)
  assert.equal(voices.at(-1).to.to.pan.target,undefined)
  audio.hush()
  assert(voices.every(v=>v.stopAt<.02))
  audio.play('whoosh',2,'short')
  assert.notEqual(voices.at(-1).buffer,voices[2].buffer)
})
