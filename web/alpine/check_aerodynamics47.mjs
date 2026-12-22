// SI, per unit mass. All tests step the same integrator the player uses.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createFlight,advanceFlight} from '../public/src/flight.js'
import {sampleAir,forces,profiles,gravity} from '../public/src/aerodynamics.js'
import {beginManeuver} from '../public/src/maneuvers.js'

const sea=()=>0
const approx=(x,y,tol)=>assert.ok(Math.abs(x-y)<tol,x+' vs '+y)
test('density, sound speed and dynamic pressure vary with altitude and airspeed',()=>{
  const s=createFlight(0,{altitude:0,speed:150})
  approx(s.airDensity,1.225,.003)
  approx(s.soundSpeed,340.3,.2)
  const pressure=s.dynamicPressure
  s.speed*=2
  sampleAir(s)
  approx(s.dynamicPressure,pressure*4,1e-6)
  const mach=s.mach
  s.altitude=8000
  sampleAir(s)
  assert.ok(s.airDensity<.54&&s.airDensity>.51&&s.mach>mach)
})

for(const [plane,name] of ['F-22','Su-57'].entries()){
  const start=(altitude=1700,speed=205)=>createFlight(plane,{altitude,speed,flight:true})
  test(name+' leaves the camera, distance counter and ground velocity in the same world scale',()=>{
    for(const speed of [110,205,335]){
      const a=start(480,speed)
      advanceFlight(a,{},1/60)
      approx(-a.south,a.travelled,.00001)
      approx(a.travelled*60,(speed+a.speed)/2,.01)
      approx(a.altitude,480,.0001)
    }
  })
  test(name+' altitude changes throttle response and bank authority',()=>{
    const low=start(400,165),high=start(8000,165)
    for(const s of [low,high])advanceFlight(s,{roll:1,boost:true},.75)
    assert.ok(high.bank<low.bank&&high.speed<low.speed)
  })
  test(name+' positive and negative load are bounded in ordinary pitch changes',()=>{
    for(const v of [120,205,350]){
      const s=start(3000,v)
      for(let i=0;i<600;i++){
        advanceFlight(s,{pitch:i<150?1:-1},1/120)
        assert.ok(s.normalG>=-5.21&&s.normalG<=9.01)
      }
      assert.ok(s.pathAngle<0)
    }
  })
  test(name+' lift-dependent drag, separation and recovery are continuous',()=>{
    const s=start(),p=profiles[plane]
    const run=(nose,n=1)=>{for(let i=0;i<n;i++)forces(s,p,nose,0,1/120,0,0)}
    run(0)
    const drag=s.dragAccel
    approx(s.normalG,1,.001)
    run(.11)
    assert.ok(s.dragAccel>drag&&s.upForce>gravity)
    run(.58)
    const attached=s.normalG
    run(.58,100)
    assert.ok(s.separation>.89&&s.normalG<attached)
    run(0)
    assert.ok(s.separation>.8)
    run(0,240)
    assert.ok(s.separation<.005)
  })
  test(name+' sustained braking loses lift, acceleration restores it with altitude to spare',()=>{
    let prior=0
    for(const altitude of [375,3000,8000]){
      const s=start(altitude)
      for(let i=0;i<2000&&!s.stalled;i++)advanceFlight(s,{brake:true},1/60)
      assert(s.stalled&&s.brake>.98&&s.speed<=s.stallSpeed+.05)
      assert(s.stallSpeed>prior)
      prior=s.stallSpeed
      advanceFlight(s,{brake:true,pitch:1},2)
      assert(s.stalled&&s.altitude<altitude-6&&s.normalG<.6&&s.pathAngle<-.09)
      const low=s.speed
      advanceFlight(s,{boost:true},6)
      assert(!s.impact&&!s.stalled&&s.speed>low+30&&s.stallAmount<.01)
      assert(Math.abs(s.pathAngle)<.04)
    }
  })
  test(name+' holding the brake through a low-altitude stall ends in water contact',()=>{
    for(const fps of [30,60,120]){
      const s=start(82)
      let first=0
      for(let i=1;i<=25*fps&&!s.impact;i++){
        advanceFlight(s,{brake:true},1/fps,()=>-107)
        if(s.stalled&&!first)first=i/fps
      }
      assert(first>9&&first<17&&s.impact?.water&&s.altitude===0)
      assert(s.pathAngle<-.25)
      const stopped=s.south
      advanceFlight(s,{boost:true},4)
      assert.equal(s.south,stopped)
    }
  })
  test(name+' bank inputs keep the requested direction in both a dive and a climb',()=>{
    for(const pitch of [-1,1])for(const roll of [-1,1])for(const speed of [150,205,350]){
      const s=start(3000,speed)
      advanceFlight(s,{pitch,roll},3)
      assert.ok(roll*s.heading>.03)
    }
  })
  test(name+' anticipates the ceiling during sustained climbs without clipping vertical velocity',()=>{
    for(const roll of [0,1]){
      const s=start(8000,290)
      let prior=0
      for(let i=0;i<2100;i++){
        const {altitude,south,east}=s
        advanceFlight(s,{roll,boost:true,pitch:1},1/60)
        const path=Math.atan2(s.altitude-altitude,Math.hypot(s.south-south,s.east-east))
        assert.ok(Math.abs(path-prior)<.04&&s.altitude<=10000)
        prior=path
      }
      assert.ok(s.altitude>9700)
    }
    assert.match(beginManeuver(start(9400),'cobra',sea),/altitude/)
  })
}
