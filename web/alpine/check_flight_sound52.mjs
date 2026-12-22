import test from 'node:test'
import assert from 'node:assert/strict'
import {createFlight,advanceFlight} from '../public/src/flight.js'
import {beginManeuver} from '../public/src/maneuvers.js'
import {flightControls} from '../public/src/flightSound.js'

for(const [plane,jet] of ['F-22','Su-57'].entries()){
  const make=extra=>createFlight(plane,{flight:true,...extra})
  const sample=(init,h)=>flightControls(make(init),plane,{},h)
  test(jet+' retains slipstream when thrust drops at speed',()=>{
    const full=sample({speed:307,power:1}),cut=sample({speed:307,power:0,brake:1})
    assert.equal(full.pressure,cut.pressure)
    assert(cut.spool<full.spool&&cut.burn===0&&full.burn===1)
    assert(cut.gust>0)
    assert(cut.pressure>sample({speed:150}).pressure)
  })
  test(jet+' spreads turbulent air with turn direction, not throttle',()=>{
    const left=sample({yawRate:.32,normalG:8}),right=sample({yawRate:-.32,normalG:8})
    assert.equal(left.sweep,-right.sweep)
    assert.equal(left.spool,right.spool)
    assert(left.gust>sample({}).gust)
    assert.equal(left.gust,right.gust)
    assert(sample({altitude:820},40).ground>0)
    assert.equal(sample({altitude:820},700).ground,0)
    assert(sample({speed:337}).transonic>.8)
  })
  test(jet+' engine damage reduces thrust and introduces vibration',()=>{
    const fault=sample({power:1,integrity:{limits:{thrust:.7,drag:.1}}})
    assert(fault.damage>=.7)
    assert(fault.power<.5&&fault.burn===0)
  })
  for(const move of ['cobra','left']){
    test(jet+' audio follows simulated '+move+' and release at different frame rates',()=>{
      const peaks=[]
      for(const hz of [30,60,120]){
        const s=make({altitude:2000}),ground=()=>0
        assert.equal(beginManeuver(s,move,ground),undefined)
        let peak=0,wake=0,last,burn=0
        for(let i=0;i<10*hz;i++){
          advanceFlight(s,{},1/hz,ground)
          last=flightControls(s,plane)
          assert(Object.values(last).every(Number.isFinite))
          peak=Math.max(peak,last.gust)
          wake=Math.max(wake,Math.abs(last.sweep))
          burn=Math.max(burn,last.burn)
        }
        assert(peak>last.gust+.05)
        if(move==='cobra')assert(burn>.5)
        else assert(wake>.7)
        peaks.push(peak)
      }
      assert(Math.max(...peaks)-Math.min(...peaks)<.04)
    })
  }
}
test('the two profiles have different reheat transitions at equal engine power',()=>{
  const s=createFlight(0,{power:.64})
  assert(flightControls(s,1).burn>flightControls(s,0).burn)
})
