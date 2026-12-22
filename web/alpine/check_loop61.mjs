import {test} from 'node:test'
import assert from 'node:assert/strict'
import {advanceFlight,createFlight} from '../public/src/flight.js'
import {createDuelPilot,spawnDuelRival} from '../public/src/duelPilot.js'
import {beginManeuver} from '../public/src/maneuvers.js'
import {pursuit} from '../public/src/pursuit.js'

const sea=()=>0
test('tail classification follows the nose through vertical and inverted flight',()=>{
  const s=createFlight(0),r=createFlight(1,{south:600})
  const cue={},sight=pursuit(cue,()=>{})
  const observe=(pitch,onTail)=>{
    s.nose=pitch
    for(let i=0;i<24;i++)sight.observe(1/60,s,r,false,600,true,true)
    assert.equal(cue.onTail,onTail)
  }
  observe(0,true)
  observe(Math.PI/2,false)
  observe(Math.PI,false)
  observe(2*Math.PI,true)
  // At a 45 degree climb, an aircraft low behind is in the tail cone.
  // At the same horizontal coordinates, one above is abeam.
  r.south=420
  r.pitch=Math.PI/4
  r.altitude=s.altitude-Math.sqrt(600**2-420**2)
  observe(Math.PI/4,true)
  r.pitch=-Math.PI/4
  r.altitude=s.altitude+Math.sqrt(600**2-420**2)
  observe(Math.PI/4,false)
})

// Start with the normal head-on merge, without live rounds. The pilot
// flies straight until a tail chase develops, then pulls a single loop.
function reversal(plane,hz,range){
  const h=1/hz,p=createFlight(plane,{altitude:1800,flight:true})
  const enemy=spawnDuelRival(1-plane,p,sea)
  const ai=createDuelPilot(()=>.5),cue={},sight=pursuit(cue,()=>{})
  let d=Infinity,lock=0,start,entered=false,nearest=Infinity
  for(let i=0;i<65*hz;i++){
    if(start===undefined&&cue.onTail&&d<range)start=i
    const t=(i-start)*h
    if(i-start===hz/5){
      assert.equal(beginManeuver(p,'cobra',sea),undefined)
      entered=true
    }
    const input=t<.86?{brake:true,pitch:t<.1||t>=.2?1:0}:{}
    advanceFlight(p,input,h)
    p.nose=p.pitch+(p.maneuver?.alpha??0)
    p.maneuverKind=p.maneuver?.kind
    p.maneuverRate=p.maneuver?.rate??0
    const controls=ai.step(h,!sight.blind&&lock>.46,false,false,
      sight.target??p,enemy,sea,Infinity,sight.breakaway)
    const {east,south,altitude,travelled}=enemy
    advanceFlight(enemy,controls,h)
    const step=Math.hypot(enemy.east-east,enemy.south-south,enemy.altitude-altitude)
    assert.ok(Math.abs(step-(enemy.travelled-travelled))<.001)
    const x=enemy.east-p.east,y=enemy.altitude-p.altitude,z=enemy.south-p.south
    d=Math.hypot(x,y,z)
    sight.observe(h,p,enemy,false,d,true,true)
    const forward=-x*Math.sin(p.heading)-z*Math.cos(p.heading)
    const aim=(forward*Math.cos(p.nose)+y*Math.sin(p.nose))/d
    lock=d<2400&&aim>Math.cos(Math.PI/15)?lock+h:0
    if(!entered)continue
    nearest=Math.min(nearest,d)
    if(!p.maneuver){
      assert.ok(t>8&&t<11&&nearest>20)
      const aft=-x*Math.sin(enemy.heading)-z*Math.cos(enemy.heading)
      return {forward,behindEnemy:aft/d,aim}
    }
  }
  assert.fail('no loop exit')
}

for(const [plane,name] of ['F-22','Su-57'].entries()){
  test(name+' can reverse a fast 1.5 km chase, without forcing a pass at 2.3 km',()=>{
    for(const hz of [30,60,120]){
      const close=reversal(plane,hz,1500)
      assert.ok(close.forward>600&&close.behindEnemy>.85&&close.aim>.95)
      assert.ok(reversal(plane,hz,2300).forward<0)
    }
  })
}
