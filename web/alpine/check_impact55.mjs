import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createImpactAudio} from '../public/src/impactAudio.js'

function rig(){
  const voices=[],output={}
  function node(){
    return {
      connect(dest){this.output=dest;return dest},
      disconnect(){this.output=null}
    }
  }
  const ctx={
    currentTime:0,
    createBuffer(channels,n,rate){
      const data=Array.from({length:channels},()=>new Float32Array(n))
      return {data,rate,getChannelData:i=>data[i]}
    },
    createBufferSource(){return {...node(),playbackRate:{},start(t){
      voices.push({start:t,source:this,filter:this.output,pan:this.output.output,
        level:this.output.output.output})
    },stop(t){this.stopped=t}}},
    createGain(){return {...node(),gain:{setTargetAtTime(value){this.target=value}}}},
    createStereoPanner(){return {...node(),pan:{}}},
    createBiquadFilter(){return {...node(),frequency:{},Q:{}}}
  }
  return {voices,ctx,output,...createImpactAudio(ctx,output)}
}
function power(a,start=0,end=a.length){
  let sum=0
  for(let i=start;i<end;i++)sum+=a[i]*a[i]
  return sum/(end-start)
}

test('airframe impact and explosion voices have independent, finite stereo tails',()=>{
  const {ctx,play,output,voices}=rig()
  for(const [name,weapon,zone] of [
    ['hit','gun','wingL'],['hit','gun','body'],['hit','missile','body'],
    ['breakup','missile','body'],['decoy','missile','body']
  ]){
    ctx.currentTime+=1
    play(name,2,18,false,{weapon,zone})
  }
  assert.equal(voices.length,5)
  assert.equal(new Set(voices.map(v=>v.source.buffer)).size,5)
  for(const v of voices){
    assert.equal(v.level.output,output)
    const [l,r]=v.source.buffer.data
    assert.equal(l.length,r.length)
    assert(l.some((x,i)=>Math.abs(x-r[i])>.03))
    for(const a of [l,r]){
      assert(a.every(x=>Number.isFinite(x)&&Math.abs(x)<=1))
      assert(a[0]===0&&a.at(-1)===0)
      assert(power(a,0,1200)>.01)
      assert(power(a,a.length-1200)<power(a,0,1200)*.15)
    }
  }
  const death=voices[3].source.buffer
  assert(death.data[0].length>death.rate*2)
  assert(power(death.data[0],death.rate,death.rate*1.2)>.0001)
})

test('close flight deck strikes bypass distance delay and remain distinct from target hits',()=>{
  const {play,voices,ctx,hush}=rig()
  play('hit',-2,4,true,{own:true})
  play('hit',-2,4,true,{own:true})
  play('hit',45,90,false)
  ctx.currentTime=.06
  play('hit',45,90,false)
  ctx.currentTime=.5
  play('hit',45,720,false)
  play('hit',45,90,true,{own:true})
  assert.equal(voices.length,5)
  const [self,close,repeated,far]=voices
  assert.equal(self.start,0)
  assert(self.pan.pan.value<0&&close.pan.pan.value>0)
  assert(far.start-.5>close.start&&close.start>0)
  assert(close.filter.frequency.value>far.filter.frequency.value)
  assert(close.level.gain.value>far.level.gain.value)
  assert(close.level.gain.value>repeated.level.gain.value)
  assert.equal(close.source.buffer,repeated.source.buffer)
  assert.notEqual(close.source.playbackRate.value,repeated.source.playbackRate.value)
  hush()
  assert(voices.every(v=>v.level.gain.target===0&&v.source.stopped<=ctx.currentTime+.02))
  play('hit',0,0,true,{own:true})
  assert.equal(voices.length,6)
})

test('missile pressure and debris survive a gun hit in the same frame',()=>{
  const {play,voices}=rig()
  for(const weapon of ['gun','missile','debris','gun']){
    play('hit',-3,80,false,{own:false,weapon})
  }
  assert.equal(voices.length,3)
  assert.notEqual(voices[1].source.buffer,voices[0].source.buffer)
  assert(voices[1].level.gain.value>voices[0].level.gain.value)
})
