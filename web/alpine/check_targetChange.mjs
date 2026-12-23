import {test} from 'node:test'
import assert from 'node:assert/strict'
import {flight} from './contactFixture.mjs'

for(const mode of ['teams','survival']){
  test(mode+' keeps the lock warning independent of an unrelated pilot leaving',async()=>{
    const {pose,tick,ridge,game,seat,pilot,sounds}=await flight(mode)
    const advance=()=>{
      for(const from of [1,2,3]){
        if(!seat.dead.has(from))pose(from===3?450:0,1800,from===3?1:0,from)
      }
      tick()
    }
    for(let i=0;i<18;i++)advance()
    const cue=pilot.focus
    assert.equal(cue.squad.painter.slot,3)
    assert.equal(cue.enemyLock,'locked')
    const retire=()=>{
      seat.dead.add(1)
      game.eliminated({slot:1,cause:'quit'})
    }
    if(mode==='teams')retire()
    advance()
    assert.equal(sounds.filter(s=>s==='painted').length,1,'the current warning must not restart')
    ridge(x=>x>140?2000:0)
    advance()
    assert.equal(cue.enemyReason,'terrain')
    if(mode==='survival')retire()
    for(let i=0;i<45;i++)advance()
    assert.equal(cue.enemyLock,'lost')
    assert.equal(cue.enemyReason,'terrain')
    for(let i=0;i<32;i++)advance()
    assert.equal(cue.enemyLock,'search')
    assert.equal(cue.enemyReason,'')
  })

  test(mode+' enables flares for any visible enemy in range, independently of selection',async()=>{
    const {pilot,pose,tick,game,ridge,seat}=await flight(mode)
    pilot.south=-300
    function advance(z,frames=60){
      while(frames--){
        pose(1800)
        if(mode==='teams')pose(0,1800,0,2,-400) // Nearby wingman.
        if(z!==null)pose(0,1800,0,3,z)
        tick()
      }
    }
    advance(-901)
    assert.equal(pilot.light.ready,false)
    advance(-900)
    assert.notEqual(pilot.focus.squad.target,3)
    assert.ok(pilot.light.ready,'unselected enemy at 600 m')
    ridge(()=>1990)
    advance(-900,1)
    assert.equal(pilot.light.ready,false,'a ridge hides the enemy')
    ridge(()=>0)
    advance(null)
    assert.equal(pilot.light.ready,false,'stale position')
    advance(-500)
    assert.ok(pilot.light.ready)
    seat.dead.add(3)
    game.eliminated({slot:3,cause:'quit'})
    assert.equal(pilot.light.ready,false,'retirement must apply before the next tick')
    game.play()
    assert.equal(pilot.light.count,6)
    for(let i=0;i<65;i++){pose(0,1800,0,undefined,-500);tick()}
    game.play()
    assert.equal(pilot.light.count,5)
  })

  test(mode+' keeps smoke fading and respects shot recovery while switching after a miss',async()=>{
    const {app,pose,tick,pilot,game}=await flight(mode)
    app.bay={cutToLight:()=>true}
    const step=(x=100)=>{pose(x);pose(-100,1800,0,3);tick()}
    for(let i=0;i<75;i++)step()
    assert.ok(game.canPlay('medium'))
    game.beginRound()
    for(let i=0;i<160&&pilot.focus.phase==='outbound';i++)step(100+Math.max(0,i-60)*6)
    assert.equal(pilot.focus.phase,'missed')
    const trail=app.scene.children.find(m=>m.visible&&m.name.endsWith('wisps'))
    assert.ok(trail)
    const initial=trail.geometry.drawRange.count
    game.cycleTarget()
    assert.equal(pilot.focus.squad.target,3)
    for(let i=0;i<30;i++)step()
    assert.ok(pilot.focus.locked,'the next lock can be acquired during recovery')
    assert.ok(game.busy&&!game.canPlay('medium'))
    assert.ok(trail.visible&&trail.geometry.drawRange.count<initial,'trail fades gradually')
    for(let i=0;i<30;i++)step()
    assert.equal(trail.visible,false)
    assert.ok(game.busy)
    for(let i=0;i<18;i++)step()
    assert.ok(!game.busy&&game.canPlay('medium'))
  })
}
