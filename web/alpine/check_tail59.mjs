import {test} from 'node:test'
import assert from 'node:assert/strict'
import {advanceFlight,createFlight} from '../public/src/flight.js'
import {createDuelPilot} from '../public/src/duelPilot.js'
import {pursuit} from '../public/src/pursuit.js'
import {beginManeuver} from '../public/src/maneuvers.js'

const flat=()=>0
const wrap=x=>Math.atan2(Math.sin(x),Math.cos(x))

// Begin on a parallel course, let the pursuer establish its lock, then
// measure relative motion, not just the lock annunciator.
function chase(plane,gap,hz=60){
  const h=1/hz
  const player=createFlight(plane,{altitude:1800,flight:true})
  const self=createFlight(1-plane,{altitude:1800,south:gap})
  const cue={},sight=pursuit(cue,()=>{}),ai=createDuelPilot(()=>.5)
  const stats={nearest:Infinity,farthest:0,clear:0,forward:0}
  let lock=0,t=-2
  function fly(seconds,controls={}){
    for(let i=0;i<Math.round(seconds*hz);i++){
      advanceFlight(player,controls,h)
      player.nose=player.pitch+(player.maneuver?.alpha??0)
      player.maneuverRate=player.maneuver?.rate??0
      player.maneuverKind=player.maneuver?.kind
      const action=ai.step(h,false,false,false,sight.target??player,self,flat,Infinity,sight.breakaway)
      advanceFlight(self,action,h)
      t+=h
      const x=self.east-player.east,y=self.altitude-player.altitude,z=self.south-player.south
      const d=Math.hypot(x,y,z)
      sight.observe(h,player,self,false,d,true,true)
      if(t<h*.5)continue
      assert(!player.impact&&!self.impact&&!player.stalled&&!self.stalled)
      const yaw=wrap(Math.atan2(-x,-z)-player.heading)
      const rise=Math.atan2(y,Math.hypot(x,z))-player.nose
      if(Math.abs(yaw)<Math.PI*.75)stats.clear+=h
      if(Math.abs(yaw)<Math.PI*.5)stats.forward+=h
      if(d<2400&&Math.hypot(yaw/.212,rise/.21)<1)lock+=h
      else lock=0
      if(lock>=.46)stats.counter??=t
      stats.nearest=Math.min(stats.nearest,d)
      stats.farthest=Math.max(stats.farthest,d)
      if(cue.enemyLock==='lost'){
        stats.lost??=t
        stats.reason??=cue.enemyReason
      }
      if(stats.lost&&cue.enemyLock==='locked')stats.relock??=t
      if(sight.armed)stats.attack??=t
    }
  }
  fly(2)
  assert.equal(cue.enemyLock,'locked')
  return {fly,stats,sight,player,self,ai}
}

for(const [plane,name] of ['F-22','Su-57'].entries()){
  test(name+' braking brings a trailing rival past the player and into the lock cone',()=>{
    for(const hz of [30,60,120])for(const gap of [400,540,900]){
      const {fly,stats}=chase(plane,gap,hz)
      fly(3,{brake:true})
      fly(11)
      assert.equal(stats.reason,'brake')
      assert(stats.lost<.65&&!stats.attack)
      assert(stats.nearest>20&&stats.forward>3&&stats.counter<14)
    }
  })

  test(name+' a sustained turn clears the tail and creates time to reverse course',()=>{
    for(const roll of [-1,1]){
      const {fly,stats}=chase(plane,540)
      fly(4,{roll})
      fly(8)
      assert.equal(stats.reason,'turn')
      assert(stats.clear>4&&!stats.relock&&!stats.attack)
    }
  })

  test(name+' acceleration disrupts even a faster pursuer, which can still return',()=>{
    const {fly,stats}=chase(plane,900)
    fly(4,{boost:true})
    fly(18)
    assert.equal(stats.reason,'accel')
    assert(stats.farthest>1450&&stats.relock>8&&stats.attack>stats.relock)
  })

  test(name+' roll and cobra can shake a close tail without a scripted hit outcome',()=>{
    for(const maneuver of ['right','cobra']){
      const {player,fly,stats}=chase(plane,540)
      assert.equal(beginManeuver(player,maneuver,flat),undefined)
      fly(12)
      assert.equal(stats.reason,'evade')
      assert(stats.forward>3&&stats.nearest>20&&!stats.attack)
    }
  })
}

test('a brake tap leaves a real threat, but a straight chase is not permanent',()=>{
  const {fly,stats}=chase(0,540)
  fly(.08,{brake:true})
  fly(12)
  assert(stats.attack<1&&stats.lost>8&&stats.reason==='extend')
})

test('a committed aircraft cannot copy hidden changes of direction and restarts cleanly',()=>{
  const a=chase(0,540),b=chase(0,540)
  for(const run of [a,b])run.fly(.75,{brake:true})
  a.fly(3,{roll:1})
  b.fly(3,{roll:-1})
  assert(Math.abs(a.player.east-b.player.east)>10)
  assert.deepEqual(a.self,b.self)
  for(const {sight,ai} of [a,b]){
    assert(sight.blind&&sight.breakaway&&!sight.armed)
    sight.reset()
    ai.reset()
    assert(!sight.blind&&!sight.breakaway&&!sight.armed&&!sight.target)
  }
})
