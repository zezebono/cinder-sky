// Compare the same manoeuvre before and after real damage-state transitions.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {advanceFlight,createFlight} from '../public/src/flight.js'
import {repairFlight,takeHit} from '../public/src/integrity.js'

const hit=(panel,x,z,weapon='gun')=>({panel,x,z,weapon})
const wingL=hit('wingL',-3.8,2),wingR=hit('wingR',3.8,2)
const engineL=hit('rearL',-1,6),engineR=hit('rearR',1,6)
const body=hit('body',0,0)
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,a+' != '+b)

for(const [plane,name] of ['F-22','Su-57'].entries()){
  function fly(strikes,controls={}){
    const s=createFlight(plane)
    for(const h of strikes)assert.equal(takeHit(s,h,{incidence:.85}),false)
    advanceFlight(s,controls,1.5)
    assert.ok(s.travelled>0)
    return s
  }

  test(name+' wing hits mirror the pull and the pilot can counter it',()=>{
    const l=fly([wingL]),r=fly([wingR])
    assert.ok(l.bank>0&&l.heading>0&&l.east<0)
    for(const key of ['bank','heading','east'])near(l[key],-r[key])
    near(l.speed,r.speed)
    assert.equal(l.integrity.regions.wingR,0)
    assert.ok(l.integrity.regions.wingL>0)
    const counter=fly([wingL],{roll:-1})
    assert.ok(counter.bank<0&&counter.bank>fly([],{roll:-1}).bank)
  })

  test(name+' opposite hits cancel bias but do not restore control authority',()=>{
    const pair=[wingL,wingR],straight=fly(pair)
    near(straight.bank,0)
    near(straight.heading,0)
    assert.ok(straight.integrity.limits.roll>fly([wingL]).integrity.limits.roll)
    for(const roll of [-1,1]){
      const damaged=fly(pair,{roll}),clean=fly([],{roll})
      assert.ok(damaged.bank*roll>0&&Math.abs(damaged.bank)<Math.abs(clean.bank))
    }
  })

  test(name+' engine hits slow acceleration and induce yaw instead of wing roll',()=>{
    const boost={boost:true},l=fly([engineL],boost),r=fly([engineR],boost)
    const wing=fly([wingL],boost),both=fly([engineL,engineR],boost)
    assert.ok(l.speed<wing.speed&&l.power<wing.power&&both.speed<l.speed)
    assert.ok(l.heading>0)
    near(l.heading,-r.heading)
    near(both.heading,0)
    near(l.bank,0)
    assert.equal(l.integrity.limits.roll,0)
    assert.equal(wing.integrity.limits.thrust,0)
  })

  test(name+' tailplane, fin, nose and body affect different axes',()=>{
    const stick={pitch:1,roll:.7},clean=fly([],stick)
    const tail=fly([hit('tailL',-3.3,7)],stick),fin=fly([hit('finL',-2.3,5)],stick)
    assert.ok(tail.pitch<fin.pitch&&fin.heading<tail.heading)
    near(fin.pitch,clean.pitch)
    assert.ok(fin.integrity.limits.yaw>tail.integrity.limits.yaw)
    const nose=fly([hit('bow',0,-7)],stick),hull=fly([body],stick)
    assert.ok(nose.pitch<clean.pitch&&hull.pitch<clean.pitch)
    assert.ok(hull.integrity.limits.drag>nose.integrity.limits.drag)
    assert.ok(fly([body]).speed<fly([]).speed)
  })

  test(name+' a glancing missile can be survived, a direct or severing hull hit is fatal',()=>{
    const missile=hit('body',0,0,'missile'),s=createFlight(plane)
    assert.equal(takeHit(s,missile,{incidence:.08}),false)
    advanceFlight(s,{pitch:.6},.5)
    assert.ok(s.damage>0&&s.damage<1&&s.pitch>0)
    assert.equal(takeHit(createFlight(plane),missile,{incidence:1}),true)
    assert.equal(takeHit(createFlight(plane),missile,{incidence:.08,detached:1}),true)
    const tip=hit('tipL',-6.3,3.5,'missile')
    assert.equal(takeHit(createFlight(plane),tip,{incidence:1,detached:1}),false)
  })

  test(name+' three grazing gun hits leave the aircraft flying until cumulative failure',()=>{
    const s=createFlight(plane)
    for(const strike of [wingL,hit('flapR',4,4),hit('finR',2.3,5)]){
      const before=s.damage
      assert.equal(takeHit(s,strike,{incidence:.04}),false)
      assert.ok(s.damage>before)
    }
    assert.deepEqual(s.integrity.hits.map(h=>h.region),['wingL','wingR','tailR'])
    advanceFlight(s,{roll:.5},.4)
    assert.ok(s.travelled>0&&s.bank>0)
    for(let i=0;i<8&&!s.integrity.down;i++)takeHit(s,body,{incidence:1})
    assert.ok(s.integrity.down)
    assert.equal(s.damage,1)
    const stopped=structuredClone(s)
    advanceFlight(s,{boost:true},1)
    assert.deepEqual(s,stopped)
  })

  test(name+' repairing clears the contact map, penalties and defeat state',()=>{
    const s=createFlight(plane),clean=createFlight(plane)
    assert.equal(s.integrity,null)
    takeHit(s,wingR)
    takeHit(s,hit('body',0,0,'missile'),{incidence:1})
    assert.ok(s.integrity.down)
    s.wound={x:1}
    repairFlight(s)
    assert.deepEqual(s,clean)
    const stick={pitch:.3,roll:-.5,boost:true}
    advanceFlight(s,stick,1)
    advanceFlight(clean,stick,1)
    assert.deepEqual(s,clean)
  })
}
