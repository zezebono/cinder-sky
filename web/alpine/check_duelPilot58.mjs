import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createFlight,advanceFlight} from '../public/src/flight.js'
import {createDuelPilot,spawnDuelRival} from '../public/src/duelPilot.js'
import {pursuit} from '../public/src/pursuit.js'

const flat=()=>0,h=1/60
const gap=(a,b)=>Math.hypot(a.east-b.east,a.south-b.south,a.altitude-b.altitude)

for(const [plane,name] of ['F-22','Su-57'].entries()){
  test(name+' attacks, crosses, and turns back for another pass with ordinary flight inputs',()=>{
    const player=createFlight(1-plane,{altitude:1800})
    const rival=spawnDuelRival(plane,player,flat)
    const pilot=createDuelPilot(()=>.5),sight=pursuit({},()=>{})
    assert(gap(player,rival)>2900&&gap(player,rival)<3100)
    assert(Math.cos(rival.heading-player.heading)<-.99)
    let first=false,second=false,crossed=false,closest=Infinity
    for(let i=0;i<35*60;i++){
      const locked=i>=120&&i<365
      const controls=pilot.step(h,locked,false,false,sight.target??player,rival,flat,Infinity,sight.breakaway)
      assert(Math.abs(controls.roll)<=1&&Math.abs(controls.pitch)<=1)
      assert(!(controls.brake&&controls.boost))
      advanceFlight(player,{},h)
      advanceFlight(rival,controls,h)
      const d=gap(player,rival)
      closest=Math.min(closest,d)
      sight.observe(h,player,rival,false,d,true,true)
      if(!crossed&&sight.armed)first=true
      if(rival.south>player.south)crossed=true
      if(crossed&&sight.armed&&Math.cos(rival.heading)>.8)second=true
      assert(!rival.stalled&&!rival.impact)
    }
    assert(first&&crossed&&second)
    assert(closest>20&&closest<500)
  })

  test(name+' steers over a ridge even when the last sighting is below it',()=>{
    const ridge=(_,z)=>Math.max(0,Math.min(720,-(z+610)*.55))
    const target=createFlight(1-plane,{altitude:250,south:-4000})
    const self=createFlight(plane,{altitude:255}),pilot=createDuelPilot()
    let climbed=false
    for(let i=0;i<12*60;i++){
      const control=pilot.step(h,false,false,false,target,self,ridge)
      if(control.move==='climb'&&control.pitch>0)climbed=true
      advanceFlight(self,control,h,ridge)
    }
    assert(climbed&&!self.impact&&self.south< -2100&&self.altitude>720)
  })
}

test('a short lock is harmless, a sustained lock provokes evasive flight without mutating either jet',()=>{
  const pilot=createDuelPilot(()=>.5)
  const player=Object.freeze(createFlight(0,{altitude:1200}))
  const self=Object.freeze(createFlight(1,{altitude:1200,south:-750}))
  const update=()=>pilot.step(h,true,false,false,player,self,flat)
  assert.notEqual(update().move,'evade')
  for(let i=0;i<100;i++)update()
  assert.equal(pilot.pose.move,'evade')
  assert(!pilot.pose.flash)
})

test('decoys require a closing shot and respect the six charges, cooldown and reset',()=>{
  const pilot=createDuelPilot(()=>.2),player=createFlight(0)
  const self=spawnDuelRival(1,player,flat)
  const tick=(live,d)=>pilot.step(h,true,live,true,player,self,flat,d).flash
  assert(!tick(false,20))
  assert(!tick(true,Infinity))
  for(let n=0;n<7;n++){
    assert(!tick(true,690))
    assert.equal(tick(true,260),n<6)
    assert(!tick(true,140))
    tick(false,Infinity)
    assert(!tick(true,180))
    for(let i=0;i<180;i++)tick(false,Infinity)
  }
  pilot.reset()
  assert(tick(true,260))
})

test('a stalled rival levels its wings and uses thrust to regain control',()=>{
  const pilot=createDuelPilot(),self=createFlight(1,{speed:72,altitude:2500})
  const player=createFlight(0,{east:500})
  advanceFlight(self,{},h)
  assert(self.stalled)
  const tick=()=>pilot.step(h,false,false,false,player,self,flat)
  const input=tick()
  assert(input.boost&&!input.brake&&input.roll===0)
  for(let i=0;i<3*60;i++)advanceFlight(self,tick(),h)
  assert(!self.stalled&&self.speed>self.stallSpeed*1.16)
})

test('a prolonged same-rate orbit breaks up and produces a second lock opportunity',()=>{
  for(const plane of [0,1])for(const roll of [-1,1]){
    const player=createFlight(plane,{altitude:1800}),rival=spawnDuelRival(1-plane,player,flat)
    const pilot=createDuelPilot(()=>.6),sight=pursuit({},()=>{})
    let hold=0,reversed=false,reacquired=false
    for(let n=0;n<60*65;n++){
      const distance=gap(player,rival)
      const bearing=Math.atan2(player.east-rival.east,player.south-rival.south)-player.heading
      const rise=Math.asin((rival.altitude-player.altitude)/distance)-player.pitch
      const inView=distance<2400&&Math.cos(bearing)>Math.cos(.212)&&Math.abs(rise)<.21
      hold=inView?hold+h:0
      const input=pilot.step(h,hold>.46,false,false,sight.target??player,rival,flat,Infinity,sight.breakaway)
      if(input.move==='extend')reversed=true
      if(reversed&&hold>.46){reacquired=true;break}
      advanceFlight(player,{roll:n>300?roll:0},h)
      advanceFlight(rival,input,h)
      sight.observe(h,player,rival,false,distance,true,true)
    }
    assert(reversed&&reacquired)
  }
})
