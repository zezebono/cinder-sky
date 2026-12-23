import {test} from 'node:test'
import assert from 'node:assert/strict'
import {T,v,flight} from './contactFixture.mjs'
const {createContacts}=await import('../public/src/contacts.js')

for(const mode of ['duel','teams','survival']){
  test(mode+' returns from a stalled feed at the latest pose without a false lock, flash or gun hit',async()=>{
    const {pose,tick,ridge,pilot,hits}=await flight(mode)
    ridge(()=>1920)
    for(let i=0;i<60;i++){pose(0,2250,1);tick()}
    assert.equal(pilot.focus.enemyLock,'locked')
    const cue=tick(50)
    assert.ok(cue.covered)
    assert.equal(cue.enemyReason,'','network silence is not terrain')
    // Both snapshots arrive together. The last one is below the ridge.
    pose(0,2250)
    pose(0,1940)
    tick()
    assert.ok(cue.covered&&!cue.locked)
    assert.equal(cue.dy,140)
    ridge(()=>0)
    for(let i=0;i<60;i++){pose(-22);tick()}
    tick(50)
    assert.ok(cue.covered)
    const shot=x=>({age:.1,swept:true,last:v(x,0,-1193),point:v(x,0,-1207)})
    pilot.burst.traces=[shot(0)]
    pose(122)
    tick()
    assert.equal(hits.length,0,'the gap is not one long sweep across the shot')
    assert.equal(cue.dx,122)
    pilot.burst.traces=[shot(122)]
    tick()
    assert.equal(hits.length,1)
  })
}

test('both projectile sweeps keep the moving player origin when a remote pose resumes',()=>{
  const shell=new T.Mesh(new T.BoxGeometry(2,1,4))
  shell.position.set(-22,0,-1200)
  const contacts=createContacts(shell),before=new T.Matrix4()
  shell.position.x=102
  contacts.reset(v(20,0,0),before)
  // A stationary world point at x=122 is now x=102 from the pilot.
  const from=v(122,0,-1193),to=v(102,0,-1207)
  assert.ok(contacts.probe(from,to,before))
  assert.ok(contacts.cross(from,to))
})

for(const mode of ['teams','survival']){
  test(mode+' attributes terrain loss to the previous attacker independently of target selection',async()=>{
    const {pose,tick,ridge,pilot}=await flight(mode)
    for(let i=0;i<60;i++){pose(0);pose(450,1800,1,3);tick()}
    const cue=pilot.focus
    assert.equal(cue.squad.painter.slot,3)
    assert.notEqual(cue.squad.target,3)
    ridge(x=>x>150?2000:0)
    tick()
    assert.equal(cue.enemyLock,'lost')
    assert.equal(cue.enemyReason,'terrain')
    assert.ok(!cue.covered)
    ridge(x=>x<150?2000:0)
    pose(450,1800,0,3)
    tick()
    assert.equal(cue.enemyReason,'terrain','retain the reason throughout this notice')
    pose(450,1800,1,3)
    tick()
    assert.equal(cue.enemyLock,'locked')
    pose(450,1800,0,3)
    tick()
    assert.ok(cue.covered)
    assert.equal(cue.enemyLock,'lost')
    assert.equal(cue.enemyReason,'')
  })
}

test('retiring the last attacker clears survival warnings before draw settlement',async()=>{
  const {pilot,game,seat,pose,tick,hud}=await flight('survival')
  for(const slot of [1,3]){
    seat.dead.add(slot)
    game.eliminated({slot,cause:'quit'})
  }
  for(let n=1;n<=60;n++){pose(0,1800,1);tick()}
  const {east,altitude,south}=pilot
  seat.inbox.push({type:'launch',n:61,from:2,target:0,
    missile:{p:[east,altitude,south-450],v:[0,0,640],seeking:true,target:0}})
  tick()
  assert.equal(hud.enemyLock,'locked')
  assert.ok(pilot.focus.incoming&&pilot.focus.missile.active&&pilot.light.ready)
  seat.dead.add(2)
  game.eliminated({slot:2,cause:'quit'})
  const count=pilot.light.count
  game.play()
  assert.equal(pilot.light.count,count)
  tick(12)
  assert.equal(pilot.focus.squad.contacts.length,0)
  assert.equal(pilot.focus.phase,'destroyed')
  assert.equal(hud.enemyLock,'off')
  assert.equal(hud.missileActive,false)
  assert.equal(pilot.focus.missile.gap,0)
  assert.equal(pilot.focus.incoming,false)
  assert.equal(pilot.light.ready,false)
})
