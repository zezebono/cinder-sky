import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {createBoundary} from '../public/src/flight.js'
import {createMatch,survivalSummary} from '../public/src/match.js'
import {setLanguage} from '../public/src/i18n.js'
const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(s,c,next){return s==='three'?{shortCircuit:true,url:three}:next(s,c)}})
const T=await import('three')
const {createSquad,formationFlight}=await import('../public/src/squad.js')
const ground=()=>1561.375
const mode='survival'
test('only the final pair share a draw, and a rematch cannot change the result',()=>{
  const pilot={elapsed:42,damage:1}
  for(const slot of [0,1,2,3]){
    const room={mode,slot,dead:new Set([3,1,0,2])}
    const match=createMatch(room)
    match.confirm(false,'gun',pilot,{draw:true,winnerSlot:null})
    room.dead.clear()
    assert.equal(survivalSummary(match.result).title,slot%2?'Defeat':'Draw')
    try{
      setLanguage('ko')
      assert.equal(survivalSummary(match.result).title,slot%2?'패배':'무승부')
    }finally{setLanguage('en')}
  }
})
test('the same last survivor is named on every screen, preserving earlier causes',()=>{
  for(const slot of [0,1,2,3]){
    const match=createMatch({mode,slot,dead:new Set([1,0,2])})
    match.confirm(slot===3,'boundary',{elapsed:72,damage:0},{draw:false,winnerSlot:3})
    const summary=survivalSummary(match.result)
    assert.equal(summary.title,slot===3?'Victory':'Defeat')
    assert.match(summary.description,/P4 is the last pilot flying/)
    if(slot!==3)assert.match(summary.description,/Left the combat area/)
  }
})
for(const capacity of [4,6]){
  const size=capacity/2
  const roster=Array.from({length:capacity},(_,slot)=>({slot,jet:slot%2?'su57':'f22'}))
  test(capacity+' survival seats start equally spaced, facing the centre and outside lock range',()=>{
    const starts=roster.map(m=>formationFlight(m,size,ground,mode))
    for(const p of starts){
      assert.equal(p.altitude,2100)
      assert.ok(createBoundary(p).margin>=5000)
      const r=Math.hypot(p.east,p.south+1500)
      assert.ok(Math.abs(p.east-r*Math.sin(p.heading))<1e-6)
      assert.ok(Math.abs(p.south+1500-r*Math.cos(p.heading))<1e-6)
      const nearest=Math.min(...starts.filter(q=>q!==p).map(q=>Math.hypot(p.east-q.east,p.south-q.south)))
      assert.ok(Math.abs(nearest-3000)<1e-6)
    }
  })
  test(capacity+' survival seats can target every other live jet, including same parity',()=>{
    for(let slot=0;slot<capacity;slot++){
      const dead=new Set(),pilot={}
      const room={slot,size,dead,mode,roster,inbox:[],send(){}}
      const squad=createSquad(room,pilot,{ground},new Map([[0,{}],[1,{}]]),
        ()=>({shell:new T.Group(),art:{reset(){}}}))
      assert.equal(squad.target.slot,(slot+size)%capacity)
      const targets=new Set()
      for(let i=0;i<capacity-1;i++){
        targets.add(squad.target.slot)
        assert.equal(squad.cycle(),true)
      }
      assert.equal(targets.size,capacity-1)
      assert.ok(!targets.has(slot))
      const eliminated=squad.target.slot
      dead.add(eliminated)
      squad.retire(eliminated)
      for(let i=0;i<capacity;i++){
        assert.notEqual(squad.target.slot,eliminated)
        squad.cycle()
      }
      squad.close()
    }
  })
}
