import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createMix} from '../public/src/mix.js'
import {createBurstAudio} from '../public/src/burstAudio.js'
import {passAudio} from '../public/src/passAudio.js'

// Minimal audio graph for deterministic routing and automation checks.
// Real browser tests exercise the renderer, codec and audio device together.
function session(){
  const nodes=[]
  function node(){
    const n={
      connect(target){this.output=target;return target},
      start(){this.started=true},stop(time){this.stopped=time}
    }
    nodes.push(n)
    return n
  }
  function param(){
    return {
      events:[],value:1,
      setTargetAtTime(target,start,rate){this.events.push({target,start,rate})},
      cancelScheduledValues(start){this.events=this.events.filter(e=>e.start<start)},
      setValueAtTime(value,start){this.events.push({value,start})},
      linearRampToValueAtTime(value,start){this.events.push({value,start})}
    }
  }
  const context={
    state:'running',currentTime:0,destination:node(),
    createGain(){return Object.assign(node(),{gain:param()})},
    createWaveShaper:node,
    createStereoPanner(){return Object.assign(node(),{pan:param()})},
    createBufferSource:node,
    createBuffer(_,n){const wave=new Float32Array(n);return {getChannelData:()=>wave}}
  }
  const mix=createMix(context)
  return {context,mix,nodes}
}

test('flight mix is transparent at normal levels and rolls off peaks symmetrically',()=>{
  const {mix,nodes,context}=session()
  const sum=mix.radio.output,limiter=sum.output
  assert.equal(mix.flight.gain.value,1)
  assert.equal(mix.flight.output,mix.music.output)
  assert.equal(mix.music.output.output,sum)
  for(const bus of [mix.effects,mix.alerts,mix.gun])assert.equal(bus.output,sum)
  assert.deepEqual(nodes.filter(x=>x.output===context.destination),[limiter.output])
  const curve=limiter.curve
  const peak=curve.at(-1)
  assert(peak>.8&&peak<.9)
  for(let i=0;i<curve.length;i++){
    const input=(i*2/(curve.length-1)-1)/sum.gain.value
    if(Math.abs(input)<=.5)assert(Math.abs(curve[i]-input)<1e-6)
    if(i>0)assert(curve[i]>=curve[i-1])
    assert.equal(curve[i]+curve.at(-1-i),0)
  }
})

test('a repeated incoming warning extends the hold without ducking or delaying the alert itself',()=>{
  const {context,mix,nodes}=session()
  mix.warn('painted')
  context.currentTime=.1
  mix.warn('warning')
  for(const bus of [mix.music,mix.flight]){
    const events=bus.gain.events
    assert.equal(events.filter(e=>e.target===1).length,1)
    assert(events.at(-1).start>.2)
    assert(events.at(-2).target<1)
  }
  for(const bus of [mix.alerts,mix.effects])assert.equal(bus.gain.events.length,0)
  const master=nodes.find(n=>n.output===context.destination)
  context.currentTime=.15
  mix.mute(true)
  assert.equal(master.gain.events.at(-1).target,0)
  assert.equal(mix.flight.gain.events.at(-1).target,1)
  mix.mute(false)
  assert.equal(master.gain.events.at(-1).target,1)
})

test('gun, lock and flyby voices use their assigned buses in the same audio context',()=>{
  const {context,mix,nodes}=session()
  const gun=createBurstAudio()
  gun.unlock(context,mix.gun)
  gun.shot(false)
  const cancel=passAudio(context,'lock',0,0,false,mix.alerts)
  passAudio(context,'pass',-7,10,true,mix.effects)
  const [shot,lock,pass]=nodes.filter(n=>n.started)
  assert.equal(shot.output.output,mix.gun)
  assert.equal(lock.output.output,mix.alerts)
  assert.equal(pass.output.output.output,mix.effects)
  assert(pass.output.pan.events[0].value<0)
  gun.hush()
  cancel()
  assert(shot.stopped<=.02&&lock.stopped<=.02)
})
