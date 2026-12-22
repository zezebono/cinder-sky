import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {createFlight,advanceFlight} from '../public/src/flight.js'
import {crashFlight,repairFlight,takeHit} from '../public/src/integrity.js'

const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(s,c,next){return s==='three'?{shortCircuit:true,url:three}:next(s,c)}})
const T=await import('three')
const {createFlightContact}=await import('../public/src/airContact.js')

function hull(ground){
  const shell=new T.Group()
  for(const x of [-6,0,6]){
    const piece=new T.Group()
    piece.name=x<0?'tipL':x>0?'tipR':'body'
    piece.position.x=x
    piece.add(new T.Mesh(new T.BoxGeometry(1,.6,x?2:12)))
    shell.add(piece)
  }
  return createFlightContact(shell,ground)
}

test('a banked wing hits the lake while the centre is still above water',()=>{
  const lake=()=>-107
  const s=createFlight(1,{altitude:4,pitch:-.31,bank:.72,speed:313})
  const probe=hull(lake)
  advanceFlight(s,{roll:1,pitch:-1},.065,lake,probe)
  assert(s.impact.water&&s.impact.panel==='tipL')
  assert(s.altitude>3&&s.impact.point.y===0)
  assert(s.impact.inbound.y<0)
  const contact=s.impact
  crashFlight(s)
  assert(s.damage===1&&s.integrity.down&&!s.integrity.hits.length)
  advanceFlight(s,{boost:true},1,lake,probe)
  assert.equal(s.impact,contact)
  repairFlight(s)
  assert(!s.impact&&!s.damage&&!s.integrity)
})

test('the skin stops at the rising hillside before the aircraft centre crosses it',()=>{
  const hill=(x,z)=>Math.max(-20,-z-30)
  const probe=hull(hill)
  const s=createFlight(0,{altitude:150,speed:320})
  for(let i=0;i<12&&!s.impact;i++)advanceFlight(s,{},.065,hill,probe)
  assert(s.impact&&!s.impact.water&&s.impact.panel==='body')
  assert(Math.abs(s.altitude-150)<.01&&s.altitude-hill(s.east,s.south)>5)
  assert(Math.abs(s.impact.point.y-hill(s.impact.point.x,s.impact.point.z))<1e-6)
  assert(Math.abs(s.pathAngle)<1e-6)
})

test('stall entry speed rises with a damaged wing and has a distinct recovery threshold',()=>{
  const healthy=createFlight(0),hurt=createFlight(0)
  takeHit(hurt,{panel:'wingL',x:-4,z:1,weapon:'gun',force:.55})
  for(const s of [healthy,hurt])advanceFlight(s,{},1/60)
  assert(hurt.stallSpeed>healthy.stallSpeed)
  const s=createFlight(0,{speed:healthy.stallSpeed-2})
  advanceFlight(s,{},1/60)
  assert(s.stalled)
  s.speed=s.stallSpeed*1.04
  advanceFlight(s,{},1/60)
  assert(s.stalled)
  s.speed=s.stallSpeed*1.18
  advanceFlight(s,{boost:true},1/60)
  assert(!s.stalled)
})
