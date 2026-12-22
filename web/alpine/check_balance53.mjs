import test from 'node:test'
import assert from 'node:assert/strict'
import {createFlight} from '../public/src/flight.js'
import {flightControls,followManeuver} from '../public/src/flightSound.js'

for(const [plane,jet] of ['F-22','Su-57'].entries()){
  const mix=overrides=>flightControls(createFlight(plane,{flight:true,speed:200,...overrides}),plane)
  test(jet+' keeps full bass and engine level at constant thrust away from Mach 1',()=>{
    for(const power of [0,.45,1]){
      assert.equal(mix({power}).duck,0)
      assert.equal(mix({power,normalG:1.1,bankRate:.1}).duck,0)
    }
    assert.equal(mix({power:1,damage:.5}).duck,0)
  })
  test(jet+' makes room for hard turns, separation, rolls and braking',()=>{
    assert.equal(mix({normalG:9}).duck,1)
    assert.equal(mix({normalG:-5}).duck,1)
    assert.equal(mix({aoa:.39}).duck,1)
    assert(mix({normalG:3}).duck<mix({normalG:5}).duck)
    const roll=rate=>mix({maneuver:{kind:'roll',rate}}).duck
    assert.equal(roll(-5),roll(5))
    assert(roll(5)>.8)
    const brake=mix({brake:1}).duck
    assert(brake>.5&&brake<roll(5))
  })
}

test('maneuver gain rides through brief unloads and releases consistently at 30 to 120 fps',()=>{
  const runs=[30,60,120].map(fps=>{
    let level=0
    function advance(target,seconds){
      for(let i=0;i<Math.round(fps*seconds);i++)level=followManeuver(level,target,1/fps)
      return level
    }
    const onset=advance(1,.1),peak=advance(1,.5),hold=advance(0,.1),rest=advance(0,1)
    assert(onset>.8&&onset<.9&&peak<1&&peak>.99)
    assert(hold>.7&&hold<.8&&rest<.05&&rest>0)
    return [onset,peak,hold,rest]
  })
  for(const run of runs)run.forEach((value,i)=>assert(Math.abs(value-runs[0][i])<1e-6))
})
