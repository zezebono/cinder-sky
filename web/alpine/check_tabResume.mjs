import {test} from 'node:test'
import assert from 'node:assert/strict'
import {flight,v} from './contactFixture.mjs'

for(const mode of ['duel','teams','survival']){
  test(mode+' discards a stale radar fix before the first input on tab return',async()=>{
    const {pilot,game,seat,hud,pose,tick,ridge,hits}=await flight(mode)
    const from=mode==='survival'?2:1
    for(let i=0;i<60;i++){
      pose(-22,1800,1)
      if(mode!=='duel')pose(315,1800,0,3,-400)
      tick()
    }
    seat.inbox.push({type:'launch',from,target:0,n:121,
      missile:{target:0,p:[0,1800,-430],v:[0,0,640],seeking:true}})
    tick()
    const c=pilot.focus
    assert.ok(game.canPlay('medium')&&c.incoming&&pilot.light.ready)
    game.resumeOnline(.35)
    assert.ok(game.canPlay('medium'),'short visibility events preserve the current contact')
    const generation=c.trackGeneration
    seat.inbox.push({type:'hit',from,target:0,n:122,weapon:'gun',panel:'body',at:[0,0,-2],
      normal:[0,0,-1],direction:[1,0,0]})
    game.resumeOnline(1.6)
    assert.ok(!game.canPlay('medium')&&!c.incoming&&!c.locked)
    assert.ok(c.trackGeneration>generation)
    assert.equal(hud.gap,'')
    assert.equal(hud.enemyLock,'off')
    assert.equal(hud.missileActive,false)
    assert.ok(!pilot.light.ready)
    game.play()
    assert.equal(pilot.light.count,6)
    tick()
    assert.equal(pilot.integrity.hits.length,1,'damage received during the interruption still applies')
    assert.equal(hud.tracking,'hidden')
    assert.equal(hud.gap,'')
    if(c.squad)assert.ok(c.squad.contacts.every(p=>p.covered))
    pilot.burst.traces=[{age:.1,swept:true,last:v(0,0,-1193),point:v(0,0,-1207)}]
    // A new position beyond the ridge must neither appear on the radar
    // nor sweep the fighter through rounds between the two observations.
    ridge(()=>1940)
    const fresh=()=>{pose(122);seat.inbox.at(-1).n+=120;tick()}
    fresh()
    assert.equal(c.dx,122)
    assert.ok(c.covered&&!hits.length)
    ridge(()=>0)
    for(let i=0;i<15;i++)fresh()
    assert.ok(!c.locked&&!hits.length)
    for(let i=0;i<30;i++)fresh()
    assert.ok(game.canPlay('medium'))
    assert.equal(pilot.integrity.hits.length,1)
  })
}
