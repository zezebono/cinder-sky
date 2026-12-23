import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {createFlight,advanceFlight} from '../public/src/flight.js'
import {crashFlight,repairFlight,takeHit} from '../public/src/integrity.js'

const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(s,c,next){return s==='three'?{shortCircuit:true,url:three}:next(s,c)}})
const T=await import('three')
const {createFlightContact}=await import('../public/src/airContact.js')
const {GLTFLoader}=await import('../public/vendor/loaders/GLTFLoader.js')
const {splitAirframe}=await import('../public/src/panels.js')
const {createContacts}=await import('../public/src/contacts.js')
const {createAirDamage}=await import('../public/src/airDamage.js')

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

for(const [plane,jet] of ['f22','su57'].entries()){
  test(jet+' clears the lake on a shortened wing and hits it again after repair',async()=>{
    const loader=new GLTFLoader().register(()=>({name:'Skip',loadTexture:()=>Promise.resolve(new T.Texture())}))
    const bytes=readFileSync(new URL('../public/models/'+jet+'.glb',import.meta.url))
    const {scene}=await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'')
    const shell=splitAirframe(scene,plane)
    shell.visible=true
    const lake=()=>-107
    const probe=createFlightContact(shell,lake),air=createAirDamage()
    const hit=createContacts(shell).probe(new T.Vector3(-5.25,10,3.1),new T.Vector3(-5.25,-10,3.1),new T.Matrix4())
    assert.equal(hit.panel,'tipL')
    hit.weapon='missile'
    const start=()=>createFlight(plane,{altitude:4.55,speed:205,bank:.55})
    function pass(s){
      for(let i=0;i<60&&!s.impact;i++)
        advanceFlight(s,{roll:i<24?1:-1,pitch:.15},1/120,lake,probe)
      return s.impact
    }
    const before=pass(start())
    assert.ok(before.water&&before.panel==='tipL')
    const s=start()
    const {record}=air.strike(shell,hit,{anchor:new T.Vector3()},s.speed)
    assert.ok(record.detached&&!takeHit(s,hit,record))
    const tip=shell.getObjectByName('tipL')
    assert.ok(tip.visible&&new T.Box3().setFromObject(tip,true).min.x>before.local.x+1)
    const lower={...s,altitude:3.48}
    assert.equal(pass(s),null)
    const remaining=pass(lower)
    assert.ok(remaining.water&&remaining.local.x>before.local.x+1)
    air.repair(shell)
    assert.deepEqual(pass(start()),before)
  })
}

test('a second in-place deformation updates cached contact points on the same mesh',()=>{
  const shell=new T.Group(),panel=new T.Group(),skin=new T.BoxGeometry(2,1,3)
  panel.name='body'
  panel.add(new T.Mesh(skin))
  shell.add(panel)
  const ground=()=>100,probe=createFlightContact(shell,ground)
  function pass(){
    const s=createFlight(0,{altitude:100.9})
    advanceFlight(s,{},1/120,ground,probe)
    return s.impact
  }
  assert.equal(pass(),null)
  skin.translate(0,-.5,0)
  shell.userData.damageRevision=1
  assert.equal(pass()?.panel,'body')
  skin.translate(0,.5,0)
  shell.userData.damageRevision++
  assert.equal(pass(),null)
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
