import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFlightInput} from '../public/src/flightInput.js'
import {advanceFlight,createFlight} from '../public/src/flight.js'
import {beginManeuver} from '../public/src/maneuvers.js'

test('keyboard commands override only the requested axes and release back to other devices',()=>{
  const pad={roll:.25,pitch:-.32,brake:0,boost:.37},tilt={roll:-.2,pitch:.42}
  const keys=new Set(['KeyD','KeyE']),stick={}
  assert.equal(readFlightInput(stick,keys,{pad,tilt}),stick)
  assert.deepEqual(stick,{roll:-1,pitch:.42,brake:1,boost:0})
  keys.clear()
  assert.deepEqual(readFlightInput(stick,keys,{pad,tilt}),{roll:.25,pitch:.42,brake:0,boost:.37})
  assert.deepEqual(readFlightInput(stick,keys,{}),{roll:0,pitch:0,brake:0,boost:0})
  for(const [key,pitch] of [['KeyS',1],['KeyW',-1]]){
    assert.equal(readFlightInput(stick,new Set([key]),{pad,tilt}).pitch,pitch)
  }
  assert.equal(readFlightInput(stick,new Set(['KeyW','KeyS']),{pad}).pitch,0)
  assert.equal(readFlightInput(stick,new Set(['ShiftLeft']),{pad:{brake:.1}}).boost,0)
})

for(const plane of [0,1]){
  test('analog thrust and brake produce intermediate speeds on jet '+plane,()=>{
    function speed(controls){
      const state=createFlight(plane,{altitude:2100})
      for(let i=0;i<75;i++)advanceFlight(state,controls,1/60)
      return state.speed
    }
    const neutral=speed({})
    const fast=speed({boost:.35}),slow=speed({brake:.35})
    assert.ok(fast>neutral&&fast<speed({boost:true}))
    assert.ok(slow<neutral&&slow>speed({brake:true}))
    assert.equal(speed({boost:1,brake:.35}),slow)
  })
  test('an explicit cobra pull can be released early or held into a loop on jet '+plane,()=>{
    const keys=new Set(),stick={}
    for(const hold of [.1,.65]){
      const state=createFlight(plane,{altitude:2100,flight:true})
      assert.equal(beginManeuver(state,'cobra',()=>0),undefined)
      for(let i=0;i<40;i++){
        readFlightInput(stick,keys,{pull:i/60<hold})
        advanceFlight(state,stick,1/60)
      }
      assert.equal(state.maneuver.loop,hold>=.5)
    }
  })
}
