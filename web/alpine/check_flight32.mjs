// node web/alpine/check_flight32.mjs
// Exercise the browser's game integrator without rendering or watching a replay.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createFlight,advanceFlight} from '../public/src/flight.js'

const flat=()=>0
const start=plane=>createFlight(plane,{altitude:3000})
const distance=(a,b)=>Math.hypot(a.east-b.east,a.south-b.south,a.altitude-b.altitude)
const angle=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b))
const stick=input=>({roll:0,pitch:0,boost:false,brake:false,...input})
function run(state,seconds,input){
  const control=stick(input)
  for(let i=0;i<Math.round(seconds*60);i++)advanceFlight(state,control,1/60,flat)
  return state
}

// Aligned input edges and samples let us compare the *whole* path across FPS.
const sequence=[
  [2,{boost:true}],[3,{roll:1,pitch:.6}],[1,{}],[2,{roll:-1,brake:true}],
  [3,{pitch:-.8}],[3,{boost:true,roll:.75}],[2,{roll:-.5,pitch:1}],[3,{}]
]
function path(plane,fps){
  const state=start(plane),points=[]
  for(const [duration,input] of sequence){
    const control=stick(input)
    for(let i=1;i<=duration*fps;i++){
      advanceFlight(state,control,1/fps,flat)
      if(i%(fps/30)===0)points.push({...state})
    }
  }
  return points
}

for(const [plane,name] of ['F-22','Su-57'].entries()){
  test(name+' independent actors respond identically to identical input',()=>{
    const a=start(plane),b=createFlight(plane,{east:420,south:-192,altitude:3000})
    assert.equal(a.speed,205)
    for(const [duration,input] of sequence){
      for(let i=0;i<duration*60;i++){
        advanceFlight(a,stick(input),1/60,flat)
        advanceFlight(b,stick(input),1/60,flat)
        for(const key of ['speed','pitch','heading','bank','altitude'])assert.equal(a[key],b[key],key)
        assert.ok(Math.abs(b.east-a.east-420)<1e-7&&Math.abs(b.south-a.south+192)<1e-7)
      }
    }
  })

  test(name+' releasing boost and applying brakes preserve momentum',t=>{
    const state=start(plane),initial=state.speed
    const first=run(state,1/60,{boost:true}).speed
    const fast=run(state,179/60,{boost:true}).speed
    assert.ok(fast>initial+5&&first<initial+(fast-initial)*.1)
    const coast=run(state,1/60,{}).speed
    assert.ok(Math.abs(fast-coast)<.1*(fast-initial))
    const released=run(state,179/60,{}).speed
    assert.ok(released<fast&&released>initial)
    const braking=run(state,1/60,{brake:true}).speed
    assert.ok(Math.abs(released-braking)<.05*released)
    const slow=run(state,239/60,{brake:true}).speed
    assert.ok(slow<initial)
    const recover=run(state,3,{}).speed
    assert.ok(recover>slow)
    t.diagnostic('speed at start, boost, coast, brake, recovery (m/s) '+
      [initial,fast,released,slow,recover].map(x=>x.toFixed(2)).join(' → '))
  })

  test(name+' reversal and recentring take time',()=>{
    const state=run(start(plane),1.5,{roll:1,pitch:1})
    const {bank,pitch,heading}=state
    assert.ok(bank>0&&pitch>0&&heading>0)
    run(state,1/60,{roll:-1,pitch:-1})
    assert.ok(state.bank>bank*.8&&state.pitch>pitch*.8&&angle(state.heading,heading)>0)
    run(state,2,{roll:-1,pitch:-1})
    assert.ok(state.bank<0&&state.pitch<0)
    run(state,1/60,{})
    assert.ok(state.bank<0&&state.pitch<0)
    run(state,3,{})
    assert.ok(Math.abs(state.bank)<.05&&Math.abs(state.pitch)<.05)
  })

  test(name+' stick, airframe and velocity respond in order and coast after release',()=>{
    const s=start(plane)
    run(s,.6,{pitch:1,roll:1})
    const {pitch,bank,pathAngle}=s
    assert.ok(s.pitchInput>.95&&s.rollInput>.95)
    assert.ok(pathAngle>0&&pitch>pathAngle+.08&&bank>.5)
    run(s,4/60,{})
    assert.ok(s.pitchInput<.65&&s.rollInput<.65)
    assert.ok(s.pitch>pitch&&s.bank>bank&&s.pathAngle>pathAngle)
    run(s,.6,{})
    assert.ok(s.pathAngle>s.pitch&&s.bank<bank*.4)
    run(s,2,{})
    assert.ok(Math.abs(s.bank)<.005&&Math.abs(s.pathAngle)<.005)
  })

  test(name+' roll and pitch response vary across the speed envelope',()=>{
    const sample=speed=>{
      const s=createFlight(plane,{speed,altitude:3000})
      return run(s,.4,{roll:1,pitch:1})
    }
    const slow=sample(105),cruise=sample(205),fast=sample(350)
    for(const edge of [slow,fast]){
      assert.ok(edge.bank<cruise.bank-.04)
      assert.ok(edge.pitch<cruise.pitch-.01)
    }
  })

  test(name+' climb and turn spend speed, descent gains it',t=>{
    const [level,up,down,turn]=[{}, {pitch:1},{pitch:-1},{roll:1}].map(input=>run(start(plane),3,input))
    assert.ok(up.altitude>level.altitude&&down.altitude<level.altitude)
    assert.ok(up.speed<level.speed&&down.speed>level.speed)
    assert.ok(turn.speed<level.speed&&turn.east<level.east)
    t.diagnostic('level, climb, dive, turn at 3 s (m/s) '+
      [level,up,down,turn].map(x=>x.speed.toFixed(2)).join(', '))
  })

  test(name+' 30, 60 and 120 fps follow the same path',t=>{
    const reference=path(plane,120)
    for(const fps of [30,60]){
      const sample=path(plane,fps)
      assert.equal(sample.length,reference.length)
      const maxGap=Math.max(...sample.map((s,i)=>distance(s,reference[i])))
      const maxDrift=Math.max(...sample.map((s,i)=>Math.abs(s.speed-reference[i].speed)))
      t.diagnostic(fps+' vs 120 fps max deviation '+maxGap.toFixed(6)+' m, '+maxDrift.toFixed(6)+' m/s')
      assert.ok(maxGap<.25&&maxDrift<.05)
    }
  })

  test(name+' dives hit water without a last-second pull-up',t=>{
    const terrain=(x,z)=>{
      const f=Math.max(0,Math.min(1,(-z-4000)/1150))
      return -107+1450*f*f*(3-2*f)
    }
    const s=createFlight(plane,{altitude:485}),cmd=stick({pitch:-1,boost:true})
    let last=0,maxBend=0,minClearance=Infinity
    for(let i=0;i<35*60&&!s.impact;i++){
      const before={...s}
      advanceFlight(s,cmd,1/60,terrain)
      // Check displacement direction as well as its length. A vertical
      // correction can snap the path while leaving speed and attitude intact.
      const trajectory=Math.atan2(s.altitude-before.altitude,before.south-s.south)
      maxBend=Math.max(maxBend,Math.abs(angle(trajectory,last)))
      minClearance=Math.min(minClearance,s.altitude-Math.max(0,terrain(s.east,s.south)))
      assert.ok(distance(s,before)<=1.01*Math.max(s.speed,before.speed)/60)
      last=trajectory
    }
    t.diagnostic('peak path bend '+maxBend.toFixed(4)+' rad/frame, min clearance '+minClearance.toFixed(2)+' m')
    assert.ok(s.impact?.water&&s.south> -4000&&minClearance===0&&maxBend<.05)
    const level=createFlight(plane,{altitude:485})
    for(let i=0;i<35*60&&!level.impact;i++){
      advanceFlight(level,{},1/60,terrain)
      assert(Math.abs(level.pathAngle)<1e-6)
    }
    assert(level.impact&&!level.impact.water)
    assert(level.south< -4000&&level.south> -5150)
    assert(Math.abs(level.altitude-485)<.005)
  })

  test(name+' continuous travel over hills at uneven frame intervals',t=>{
    let seed=3219
    const random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296)
    const hill=(x,z)=>240+110*Math.sin(x/1100)-100*Math.sin(z/800)
    const s=createFlight(plane,{altitude:435})
    let cmd=stick({pitch:-1,boost:true}),until=5
    let maxStep=0,maxRatio=0,maxAccel=0,minClearance=Infinity,frames=0,crashes=0
    for(let elapsed=0;elapsed<180;){
      if(elapsed>=until){
        const power=random()
        cmd=stick({roll:2*random()-1,pitch:2*random()-1,boost:power>.63,brake:power<.21})
        until=elapsed+.3+2.7*random()
      }
      const before={...s}
      const dt=frames%17===0?.065:1/(25+random()*105)
      advanceFlight(s,cmd,dt,hill)
      const step=distance(s,before)
      const ratio=step/(dt*Math.max(before.speed,s.speed))
      const acceleration=Math.abs(s.speed-before.speed)/dt
      const clearance=s.altitude-hill(s.east,s.south)
      const info=name+' at '+elapsed.toFixed(3)+' s'
      // Loose regression guards for game continuity, independent of the tuning.
      assert.ok(s.speed>0&&clearance>=0,info+' speed or clearance')
      if(s.impact){
        assert(!s.impact.water&&clearance===0&&ratio<=1.01)
        crashes++
        Object.assign(s,createFlight(plane,{altitude:435}))
        elapsed+=dt
        continue
      }
      assert.ok(ratio>.97&&ratio<1.01,info+' travel / speed budget '+ratio)
      assert.ok(acceleration<350,info+' speed jump '+acceleration)
      assert.ok(Math.abs(angle(s.heading,before.heading))<2*dt,info+' heading')
      assert.ok(Math.abs(s.bank-before.bank)<10*dt&&Math.abs(s.pitch-before.pitch)<5*dt,info+' attitude')
      maxStep=Math.max(maxStep,step)
      maxRatio=Math.max(maxRatio,ratio)
      minClearance=Math.min(minClearance,clearance)
      maxAccel=Math.max(maxAccel,acceleration)
      elapsed+=dt
      frames++
    }
    assert(crashes>0&&frames>1000)
    t.diagnostic(frames+' frames in 180 s, max step '+maxStep.toFixed(2)+' m, max travel / speed budget '+
      maxRatio.toFixed(6)+', peak Δspeed/Δt '+maxAccel.toFixed(2)+' m/s², min clearance '+minClearance.toFixed(2)+' m')
  })
}

test('the two game profiles differ under matched controls',()=>{
  const [a,b]=[0,1].map(plane=>run(start(plane),1,{boost:true,roll:1}))
  assert.ok(Math.abs(a.speed-b.speed)>.01||Math.abs(a.bank-b.bank)>.001||Math.abs(a.heading-b.heading)>.001)
})
