import {test} from 'node:test'
import assert from 'node:assert/strict'
import {shots,hz,toTick,edges,shotOptions,timings,randomStream} from '../public/src/scenarios.js'
import {advanceFlight,createFlight} from '../public/src/flight.js'
import {beginManeuver,flightTaps,pitchCommand} from '../public/src/maneuvers.js'

const parse=s=>shotOptions(new URLSearchParams(s))

test('replay links select a bounded tick, light, jet, HUD, seed and pass',()=>{
  assert.equal(hz,60)
  assert.deepEqual(parse('replay=R05&jet=su57&sky=2&seed=0&pass=wireframe'),{
    scene:'R05',jet:'su57',sky:2,seed:0,pass:'wire',tick:255,hud:false
  })
  assert.equal(parse('replay=R10').hud,true)
  assert.equal(parse('replay=R09&hud=0').hud,false)
  assert.equal(parse('t=20').tick,1200)
  assert.equal(parse('t=.009').tick,1)
  for(const s of ['t=20.001','t=NaN','t=-1','replay=toString','replay=R11',
    'sky=6','sky=1.5','seed=-1','seed=4294967296'])assert.throws(()=>parse(s),RangeError)
})

test('all ten scenes have ordered and balanced, integer key edges',()=>{
  assert.equal(Object.keys(shots).length,10)
  for(const shot of Object.values(shots)){
    const keys=new Set()
    let last=0
    assert.ok(toTick(shot.t)>0)
    for(const [tick,key,pressed] of edges(shot)){
      assert.ok(Number.isInteger(tick)&&tick>0&&tick>=last&&tick<=toTick(20))
      assert.notEqual(keys.has(key),pressed)
      if(pressed)keys.add(key)
      else keys.delete(key)
      last=tick
    }
    assert.equal(keys.size,0)
  }
})

test('restarting a stream repeats its sequence regardless of other consumers',()=>{
  const read=(name,seed=1328)=>{
    const rand=randomStream(seed,name)
    return Array.from({length:32},()=>rand())
  }
  const a=read('formation')
  assert.notDeepEqual(a,read('crash'))
  assert.notDeepEqual(a,read('formation',0))
  assert.deepEqual(a,read('formation'))
})

test('R06 taps request a cobra and the sustained pull turns it into a pitch loop',()=>{
  for(const plane of [0,1]){
    const taps=flightTaps(),keys=new Set(),queue=edges(shots.R06)
    const s=createFlight(plane,{flight:true,altitude:shots.R06.altitude})
    const ground=()=>0
    let cobra,loop
    for(let i=1;i<=toTick(3);i++){
      while(queue[0]?.[0]===i){
        const [,code,pressed]=queue.shift()
        if(pressed){
          keys.add(code)
          const move=taps.press(code,keys.has('KeyE'),1000*i/hz)
          if(move)beginManeuver(s,move,ground)
        }else{
          keys.delete(code)
          taps.release(code,1000*i/hz)
        }
      }
      advanceFlight(s,{pitch:pitchCommand(keys),brake:keys.has('KeyE'),boost:keys.has('ShiftLeft')},1/hz,ground)
      if(s.maneuver?.kind==='cobra')cobra??=i
      if(s.maneuver?.loop)loop??=i
    }
    assert.deepEqual([cobra,loop],[36,65])
  }
})

test('frame stats weight FPS by elapsed time, with a strict 50 ms threshold',()=>{
  const sample=Array(98).fill(10).concat(60,50)
  assert.deepEqual(timings(sample),{frames:100,seconds:1.09,fps:91.7,
    p50Ms:10,p95Ms:10,p99Ms:50,hitches:1})
  assert.equal(sample.at(-1),50)
  for(const bad of [[],[1,NaN],[0],[-1]])assert.throws(()=>timings(bad))
})
