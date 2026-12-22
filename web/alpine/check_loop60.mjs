import {test} from 'node:test'
import assert from 'node:assert/strict'
import {advanceFlight,createFlight} from '../public/src/flight.js'
import {beginManeuver,instrumentPose} from '../public/src/maneuvers.js'
import {takeHit} from '../public/src/integrity.js'

const flat=()=>0
const pull={pitch:1,brake:true}
const wrap=x=>Math.atan2(Math.sin(x),Math.cos(x))
const tau=2*Math.PI
function start(plane,options){
  const s=createFlight(plane,{flight:true,altitude:1800,...options})
  assert.equal(beginManeuver(s,'cobra',flat),undefined)
  return s
}

for(const plane of [0,1]){
  const name=plane?'Su-57':'F-22'
  test(name+' needs a continuous half-second pull on the second press',()=>{
    const s=start(plane)
    advanceFlight(s,pull,59/120)
    assert.equal(s.maneuver.loop,false)
    advanceFlight(s,{brake:true},1/120)
    advanceFlight(s,pull,1.5)
    assert.equal(s.maneuver.loop,false)
    advanceFlight(s,{},6)
    assert.equal(s.maneuver,null)
    const held=start(plane)
    advanceFlight(held,pull,.5)
    assert.equal(held.maneuver.loop,true)
    advanceFlight(held,pull,9.5)
    assert.equal(held.maneuver,null)
  })

  test(name+' flies a complete pitch loop without axial roll at 30/60/120 Hz',()=>{
    const exits=[]
    for(const hz of [30,60,120]){
      const h=1/hz,heading=1.13,s=start(plane,{heading})
      let angle=0,reverse=0,up=0,down=0,high=s.altitude
      for(let i=0;i<12*hz&&s.maneuver;i++){
        const {east,south,altitude,pathAngle,travelled}=s
        const nose=s.pitch+s.maneuver.alpha
        advanceFlight(s,i<hz*.5?pull:{},h)
        const da=wrap(s.pitch+(s.maneuver?.alpha??0)-nose)
        angle+=da
        assert.ok(Math.abs(da)<1.9*h&&Math.abs(wrap(s.pathAngle-pathAngle))<1.2*h)
        assert.equal(s.bank,0)
        assert.equal(s.maneuver?.roll??0,0)
        assert.ok(Math.abs(s.heading-heading)<1e-8)
        const dx=s.east-east,dy=s.altitude-altitude,dz=s.south-south
        const ds=s.travelled-travelled
        assert.ok(Math.abs(Math.hypot(dx,dy,dz)-ds)<.001*ds)
        reverse+=Math.max(0,Math.sin(heading)*dx+Math.cos(heading)*dz)
        high=Math.max(high,s.altitude)
        up=Math.max(up,dy/h)
        down=Math.max(down,-dy/h)
        const v=instrumentPose(s)
        assert.ok(Math.abs(v.pitch)<=Math.PI/2)
        assert.ok(Math.abs(Math.cos(v.heading)*Math.cos(v.pathAngle)-
          Math.cos(s.heading)*Math.cos(s.pathAngle))<1e-8)
        if(Math.abs(angle-Math.PI)<.06){
          assert.ok(Math.cos(v.heading-heading)<-.999&&Math.cos(v.bank)<-.999)
          assert.ok(Math.abs(v.pitch)<.07)
        }
      }
      assert.equal(s.maneuver,null)
      assert.ok(Math.abs(angle-tau)<.01&&Math.abs(s.pathAngle)<.02)
      assert.ok(reverse>260&&up>110&&down>110&&high-s.altitude>260)
      assert.ok(!s.stalled&&!s.impact)
      exits.push(s.travelled)
      advanceFlight(s,{roll:1,pitch:-1},.5)
      assert.ok(s.bank>.25&&s.pitch<-.1)
    }
    assert.ok(Math.max(...exits)-Math.min(...exits)<7)
  })

  test(name+' descent still hits rising terrain behind the entry point',()=>{
    const s=start(plane)
    const ridge=(_x,z)=>z>32?2090:0
    for(let i=0;i<660&&!s.impact;i++)advanceFlight(s,i<35?pull:{},1/60,ridge)
    assert.equal(s.impact?.water,false)
    assert.ok(s.south>32&&s.pathAngle>Math.PI&&s.maneuver.loop)
  })
}

test('low stall margin and damage on the way up allow early recovery',()=>{
  const low=start(0,{altitude:7700,speed:125,brake:.5})
  advanceFlight(low,pull,.5)
  assert.equal(low.maneuver.loop,false)
  const hit=start(0,{altitude:8200,speed:140,brake:.7})
  advanceFlight(hit,pull,.6)
  assert.equal(hit.maneuver.loop,true)
  takeHit(hit,{panel:'tailL',x:-2,z:0,weapon:'missile',force:.95})
  advanceFlight(hit,{},.1)
  assert.ok(hit.stalled&&!hit.maneuver.loop)
  advanceFlight(hit,{boost:true},7)
  assert.equal(hit.maneuver,null)
  assert.ok(hit.altitude<9000&&Math.abs(hit.pathAngle)<1.5)
})
