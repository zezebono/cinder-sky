import test from 'node:test'
import assert from 'node:assert/strict'
import {createBurstAudio} from '../public/src/burstAudio.js'

function rig(){
  const fired=[]
  const clock={
    state:'running',currentTime:0,
    createBuffer(count,size,rate){
      const channels=Array.from({length:count},()=>new Float32Array(size))
      return {rate,channels,getChannelData:i=>channels[i]}
    },
    createGain(){
      return {connect(){},gain:{
        setValueAtTime(){},cancelScheduledValues(){},
        setTargetAtTime(){},linearRampToValueAtTime(){}
      }}
    },
    createBufferSource(){
      return {connect(){},start(at){this.at=at;fired.push(this)},stop(end){this.end=end}}
    }
  }
  const gun=createBurstAudio()
  gun.unlock(clock,{})
  return {gun,clock,fired}
}

test('each 18 Hz trigger gets one report, with a single complete decay on release',()=>{
  const {gun,clock,fired}=rig()
  for(let i=0;i<18;i++){
    clock.currentTime=Math.floor(i*60/18)/60
    gun.shot(false,0)
  }
  assert.equal(fired.length,18)
  for(let i=1;i<fired.length;i++){
    assert(Math.abs(fired[i].at-i/18)<1e-6)
    assert(fired[i-1].end>fired[i].at&&fired[i-1].end<fired[i].at+.1)
    assert.notEqual(fired[i].buffer,fired[i-1].buffer)
  }
  assert.equal(fired.at(-1).end,undefined)
  gun.hush()
  assert(fired.at(-1).end<=clock.currentTime+.01)
  clock.state='suspended'
  gun.shot(true,1)
  assert.equal(fired.length,18)
})

test('stereo cannon has right-sided attack, cabin filtering and distinct aircraft voices',()=>{
  const {gun,clock,fired}=rig()
  const energy=a=>a.reduce((sum,x)=>sum+x*x,0)
  for(const plane of [0,1])for(const inside of [false,true]){
    clock.currentTime+=1
    gun.shot(inside,plane)
  }
  const texture=fired.map(({buffer:{channels,rate}})=>{
    const [l,r]=channels
    assert(energy(r)>energy(l)&&energy(l)>0)
    assert(l.at(-1)===0)
    assert(r.at(-1)===0)
    assert(energy(r.slice(rate*.317,rate*.35))>0)
    return energy(r.map((x,i)=>i?x-r[i-1]:0))/energy(r)
  })
  assert(texture[0]>texture[1]*2)
  assert(texture[2]>texture[3]*2)
  assert(texture[0]>texture[2])
})
