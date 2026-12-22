import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createFlight,advanceFlight} from '../public/src/flight.js'
import {beginManeuver,flightTaps,pitchCommand} from '../public/src/maneuvers.js'

const sea=()=>0
test('S pulls the nose up and W pushes it down on both jets, with unchanged arrows',()=>{
  for(const [code,sign] of [['KeyS',1],['KeyW',-1],['ArrowUp',1],['ArrowDown',-1]]){
    const pitch=pitchCommand(new Set([code]))
    assert.equal(pitch,sign)
    for(const plane of [0,1]){
      const s=createFlight(plane,{flight:true})
      advanceFlight(s,{pitch},.5,sea)
      assert.equal(Math.sign(s.pitch),sign)
    }
  }
  assert.equal(pitchCommand(new Set(['KeyS','KeyW'])),0)
  assert.equal(pitchCommand(new Set(['KeyS','ArrowUp'])),1)
})

test('Only two deliberate presses produce a request',()=>{
  const keys=flightTaps()
  for(const [key,brake,expected] of [
    ['KeyA',false,'left'],['ArrowRight',false,'right'],['KeyS',true,'cobra'],
    ['ArrowUp',true,'cobra'],['KeyS',false,undefined],['ArrowDown',true,undefined],['KeyW',true,undefined]
  ]){
    keys.reset()
    assert.equal(keys.press(key,brake,0),undefined)
    assert.equal(keys.press(key,brake,45),undefined)
    keys.release(key,82)
    keys.release(key,83)
    assert.equal(keys.press(key,brake,198),expected)
  }
  for(const [hold,pause] of [[500,45],[70,350]]){
    keys.reset()
    keys.press('KeyD',false,10)
    keys.release('KeyD',hold+10)
    assert.equal(keys.press('KeyD',false,hold+pause+10),undefined)
  }
  keys.reset()
  keys.press('KeyS',true,42)
  keys.release('KeyS',88)
  keys.release('KeyE',92)
  assert.equal(keys.press('KeyS',true,145),undefined)
})

for(const plane of [0,1]){
  const fresh=overrides=>createFlight(plane,{flight:true,...overrides})
  const jet=plane?'Su-57':'F-22'
  test(jet+' turns normally on a held direction, without auto-rolling',()=>{
    const s=fresh()
    advanceFlight(s,{roll:1},3)
    assert.ok(s.heading>.4&&s.bank>1&&s.bank<1.3&&!s.maneuver)
  })
  for(const kind of ['left','right','cobra']){
    test(jet+' '+kind+' preserves momentum and recovers at 30/60/120Hz',()=>{
      const runs=[]
      for(const fps of [30,60,120]){
        const s=fresh()
        beginManeuver(s,kind,sea)
        assert.ok(s.maneuver)
        assert.ok(beginManeuver(s,'right',sea))
        let z=0,angle=0,peak=0,verticalTime=0,climb=0,trough=s.speed
        for(let i=0;i<fps*8;i++){
          const {east,altitude,travelled,pathAngle}=s
          advanceFlight(s,{},1/fps,sea)
          assert.ok(s.south<z&&s.speed>60&&Number.isFinite(s.heading))
          const ground=Math.hypot(s.east-east,s.south-z),dy=s.altitude-altitude
          // A tilted velocity trades forward travel for altitude. A visual
          // rotation or an added height offset must not pass this test.
          const ds=s.travelled-travelled
          assert.ok(Math.abs(Math.hypot(ground,dy)-ds)<.002*ds)
          if(kind==='cobra'){
            assert.ok(dy>=-1e-6)
            // Keep the near-vertical climb, but bound the turn and the
            // difference between the velocity and nose on both arcs.
            assert.ok(Math.abs(s.pathAngle-pathAngle)*fps<.9)
            assert.ok(Math.abs(s.normalG)<13)
            assert.ok(Math.abs(s.pitch+(s.maneuver?.alpha??0)-s.pathAngle)<.47)
            if(s.maneuver&&!s.maneuver.recover)trough=Math.min(trough,s.speed)
            if(s.pathAngle>84*Math.PI/180){
              assert.ok(dy>8*ground)
              verticalTime+=1/fps
              climb=Math.max(climb,dy*fps)
            }
          }else assert.ok(Math.abs(s.altitude-820)<28)
          const roll=s.maneuver?.roll??0
          assert.ok(Math.abs(Math.sin((roll-angle)*.5))<.16)
          peak=Math.max(peak,s.maneuver?.alpha??0)
          if(s.maneuver)angle=roll
          z=s.south
        }
        if(kind==='cobra'){
          assert.ok(peak>85*Math.PI/180&&peak<Math.PI/2)
          assert.ok(verticalTime>.25&&climb>175&&climb>trough+15)
          assert.ok(s.altitude-820>540&&s.altitude-820<690)
          assert.ok(Math.abs(s.pathAngle)<.01&&s.speed<200)
        }else{
          assert.ok(Math.abs(angle-(kind==='left'?1:-1)*Math.PI*2)<.03)
          assert.ok(Math.abs(s.heading)<.02)
        }
        assert.equal(s.maneuver,null)
        beginManeuver(s,'right',sea)
        assert.equal(s.maneuver?.kind,'roll')
        runs.push(s.speed)
      }
      assert.ok(Math.max(...runs)-Math.min(...runs)<.1)
    })
  }
  test(jet+' follows the nose and accelerates even with E held after the second S',()=>{
    for(const hold of [false,true]){
      const s=fresh()
      const dt=1/60
      for(let i=0;i<30;i++)advanceFlight(s,{brake:true,pitch:i>=18&&i<24?1:0},dt)
      const {speed,altitude}=s
      assert.equal(beginManeuver(s,'cobra',sea),undefined)
      let peak=0,maxRise=0,trough=speed
      for(let i=0;i<480&&s.maneuver;i++){
        const y=s.altitude,z=s.south
        advanceFlight(s,{brake:hold||i<16,pitch:i<8?1:0},dt)
        const nose=s.pitch+(s.maneuver?.alpha??0)
        assert.ok(nose>=0&&nose<Math.PI/2)
        if(s.maneuver&&!s.maneuver.recover)trough=Math.min(trough,s.speed)
        if(s.pathAngle>1.47&&Math.abs(nose-s.pathAngle)<.04){
          peak=Math.max(peak,s.speed)
          assert.ok((z-s.south)/dt<26)
          maxRise=Math.max(maxRise,(s.altitude-y)/dt)
        }
      }
      assert.ok(trough<speed-32&&peak>trough+15&&maxRise>trough+15)
      assert.ok(s.altitude-altitude>480&&s.altitude-altitude<640)
      assert.equal(s.maneuver,null)
      assert.ok(Math.abs(s.pathAngle)<.04)
      advanceFlight(s,{},1.15)
      assert.ok(Math.abs(s.pathAngle)<.005)
      const exit=s.altitude
      advanceFlight(s,{pitch:-1},.25)
      assert.ok(s.pitch<-.06&&s.pathAngle<0)
      advanceFlight(s,{pitch:-1},1.2)
      assert.ok(s.altitude<exit-30)
    }
  })
  test(jet+' keeps angular momentum through the second tap and maneuver handoff',()=>{
    const h=1/120
    for(const kind of ['left','right','cobra']){
      const s=fresh(),cobra=kind==='cobra',sign=kind==='right'?-1:1
      const body=()=>cobra?s.pitch+(s.maneuver?.alpha??0):s.bank+(s.maneuver?.roll??0)
      let last=body(),rate=0,bend=0
      for(let i=-24;i<960;i++){
        if(i===0)assert.equal(beginManeuver(s,kind,sea),undefined)
        const held=i< -12||i>=0&&i<16
        const path=s.pathAngle
        advanceFlight(s,{pitch:cobra&&held?1:0,roll:!cobra&&held?sign:0,brake:cobra&&i<32},h)
        const delta=body()-last
        const next=sign*Math.atan2(Math.sin(delta),Math.cos(delta))/h
        const curvature=(s.pathAngle-path)/h
        if(i===0)assert.ok(rate>0&&next>0)
        assert.ok(Math.abs(next-rate)<.26)
        assert.ok(Math.abs(curvature-bend)<.1)
        rate=next
        bend=curvature
        last=body()
      }
      assert.equal(s.maneuver,null)
      assert.ok(Math.abs(rate)<.01)
    }
  })
  test(jet+' roll carries lift through inversion and responds to speed and wing damage',()=>{
    const fly=(speed,roll=0)=>{
      const s=fresh({speed,integrity:{limits:{roll}}})
      beginManeuver(s,'left',sea)
      let steps=0,peak=0,firstQuarter=0,high=s.altitude,low=s.altitude
      while(s.maneuver&&steps++<480){
        advanceFlight(s,{},1/120)
        if(!s.maneuver)break
        const {rate,roll}=s.maneuver
        peak=Math.max(peak,rate)
        if(roll<Math.PI/2)firstQuarter=Math.max(firstQuarter,rate)
        high=Math.max(high,s.altitude)
        low=Math.min(low,s.altitude)
      }
      assert.equal(s.maneuver,null)
      assert.ok(peak>firstQuarter*1.08)
      assert.ok(high>820.5&&low<818)
      return steps
    }
    const nominal=fly(205)
    assert.ok(fly(105)>nominal+15)
    assert.ok(fly(205,.4)>nominal+15)
  })
  test(jet+' speed, ground, upright attitude and actual control damage gate entry',()=>{
    for(const s of [fresh({speed:290}),fresh({speed:92}),fresh({altitude:80}),fresh({altitude:9840}),
      fresh({bank:1}),fresh({integrity:{limits:{pitch:.72}}})]){
      assert.ok(beginManeuver(s,'cobra',sea))
      assert.equal(s.maneuver,null)
    }
    assert.ok(beginManeuver(fresh(),'left',(x,z)=>z< -150?805:0))
    assert.ok(beginManeuver(fresh({integrity:{limits:{roll:.66}}}),'right',sea))
  })
}
