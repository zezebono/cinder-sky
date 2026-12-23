import {test} from 'node:test'
import {registerHooks} from 'node:module'
import assert from 'node:assert/strict'
import {createFlight} from '../public/src/flight.js'
import {createMatch} from '../public/src/match.js'

const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(s,c,next){return s==='three'?{shortCircuit:true,url:three}:next(s,c)}})
const T=await import('three')
const {createRehearsal}=await import('../public/src/rehearsal.js')
const {createSquad,squadPool}=await import('../public/src/squad.js')
const {runner}=await import('../public/src/runner.js')

for(const size of [2,3])test(size+'v'+size+' hides a covered peer and drops both locks until visibility returns',async()=>{
  const roster=Array.from({length:size*2},(_,slot)=>({slot,jet:'f22'}))
  const pilot=createFlight(0),scene=new T.Scene(),craft=new T.Group(),anchor=new T.Group()
  const seat={roster,slot:0,size,dead:new Set(),pilot,inbox:[],send(m){if(m.type==='pose')this.last=m}}
  const camera=new T.PerspectiveCamera(72,1.6,.1,9000)
  scene.add(craft)
  craft.add(anchor)
  let ridge=false
  const ground=(x,z)=>ridge&&Math.abs(z+550)<10&&Math.abs(x-pilot.east)<45?2000:0
  const app={scene,craft,camera,plane:0,ground,lightPanel:{anchor,set(){}},companion(){
    const body=new T.Group()
    body.add(new T.Mesh(new T.BoxGeometry(2,1,4)))
    scene.add(body)
    return body
  }}
  const game=createRehearsal(app,new URLSearchParams(),{pilot,hud:{dataset:{}},
    practice:{getAttribute(){},setAttribute(){}},flare:{dataset:{}}},()=>{},()=>{})
  assert.ok(await game.toggle(true,false,false,false,createMatch(seat)))
  game.deployTeam()
  Object.assign(pilot,{flight:true,view:0,stepCount:1,elapsed:0,burst:{traces:[]}})
  const dt=1/60,motion=new T.Vector3()
  let n=0
  function advance(frames,secondLock=false){
    while(frames--){
      n++
      for(const from of [1,3]){
        const pose=createFlight(0,{east:pilot.east+(from===1?0:600),altitude:pilot.altitude,
          south:-1250,heading:Math.PI,speed:0})
        // The covered peer continues sending a full lock in every packet.
        pose.lock=from===1||secondLock?1:0
        seat.inbox.push({type:'pose',n,from,target:0,pose,missile:null,guns:[]})
      }
      pilot.elapsed+=dt
      pilot.steps=[{...pilot,steps:null,motion}]
      game.step(pilot,dt,motion,'medium')
    }
  }
  advance(60)
  const cue=pilot.focus,peer=id=>cue.squad.contacts.find(c=>c.slot===id)
  assert.ok(game.canPlay('medium'))
  assert.equal(cue.enemyLock,'locked')
  assert.equal(seat.last.pose.lock,1)
  ridge=true
  advance(1)
  assert.ok(peer(1).covered&&!peer(3).covered)
  assert.ok(cue.covered&&!game.canPlay('medium'))
  assert.equal(cue.enemyLock,'lost')
  assert.equal(cue.enemyProgress,0)
  advance(4)
  assert.equal(seat.last.pose.lock,0)
  advance(1,true)
  assert.equal(cue.enemyLock,'locked','a second visible enemy can still paint the player')
  assert.ok(cue.covered&&!game.canPlay('medium'))
  ridge=false
  advance(1)
  assert.ok(!peer(1).covered&&!game.canPlay('medium'))
  advance(40)
  assert.ok(game.canPlay('medium'))
  assert.equal(seat.last.pose.lock,1)
})

for(const mode of ['teams','survival'])test(mode+' flares still intercept behind cover without revealing their source',()=>{
  const roster=Array.from({length:4},(_,slot)=>({slot,jet:'f22'}))
  const room={mode,roster,slot:0,size:2,dead:new Set(),inbox:[]}
  const pilot=createFlight(0,{motion:new T.Vector3()}),scene=new T.Scene(),sounds=[]
  let ridge=false,n=0
  const ground=(x,z)=>ridge&&Math.abs(z-pilot.south+220)<35?3500:0
  const app={scene,camera:new T.PerspectiveCamera(),ground}
  const fleet=new Map([[0,{shell:new T.Group()}]])
  const squad=createSquad(room,pilot,app,fleet,squadPool(app,name=>sounds.push(name)))
  const {slot,art,contact}=squad.target
  const pose=createFlight(0,{east:pilot.east,south:pilot.south-500,altitude:pilot.altitude,speed:0,lock:0})
  const meshes=scene.children.filter(m=>m.name.endsWith('wisps')||m.name.endsWith('festival lights'))
  const drawn=()=>meshes.filter(m=>m.visible&&m.geometry.drawRange.count).length
  function step(dt,covered,emit){
    ridge=covered
    for(const from of [1,2])room.inbox.push({type:'pose',from,n:++n,pose,guns:[]})
    if(emit)room.inbox.push({type:'flare',from:emit,n:++n,offset:[-1,-1,0]})
    squad.advance(dt,pilot,{},false)
    squad.defend(dt,pilot,{},()=>{})
    assert.equal(contact.covered,covered)
  }
  step(.4,false)
  step(.1,true,slot)
  assert.equal(drawn(),0)
  assert.deepEqual(sounds,[])
  // A missile already past the crest must still intercept a hidden star.
  const missile=runner(),from=art.stars[0].clone()
  from.z+=30
  missile.start(from,new T.Quaternion(),500,art.stars)
  const hit=missile.step(.06,squad.target.shell.position,art.stars,1,squad.target.contacts,pilot,ground,false,true)
  assert.equal(hit?.touch,'spark')
  art.snuff(hit.index)
  step(.2,false)
  assert.equal(art.stars[hit.index],null)
  assert.ok(art.stars.some(Boolean))
  assert.equal(drawn(),0,'delayed stars stay hidden after reacquisition')
  step(.1,false,slot)
  assert.equal(drawn(),2)
  pose.east+=80
  step(.2,true)
  assert.equal(drawn(),2,'existing trails outlive sight of the jet')
  assert.ok(art.stars.at(-1).x>60,'later stars follow the hidden jet')
  for(const {visible,geometry:g} of meshes)if(visible){
    const drawnIndices=g.index.array.subarray(0,g.drawRange.count)
    assert.ok(drawnIndices.every(i=>g.attributes.position.getX(i)<40),'only the original trails are rendered')
  }
  step(.1,true,slot)
  assert.equal(drawn(),0,'a new burst samples visibility again')
  squad.close()
  assert.ok(!art.stars.some(Boolean))
  step(.1,false,mode==='teams'?2:slot)
  assert.equal(drawn(),2,'a teammate or a fresh burst can still be seen')
  assert.deepEqual(sounds,['flare','flare'])
  squad.close()
  assert.equal(drawn(),0)
})
