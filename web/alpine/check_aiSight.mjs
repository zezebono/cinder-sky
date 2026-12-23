import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {pursuit} from '../public/src/pursuit.js'
import {createFlight} from '../public/src/flight.js'

const paths={three:'three.webgpu.js','three/tsl':'three.tsl.js','three/webgpu':'three.webgpu.js'}
registerHooks({resolve(spec,ctx,next){
  return paths[spec]?{shortCircuit:true,url:new URL('../public/vendor/'+paths[spec],import.meta.url).href}:next(spec,ctx)
}})
const T=await import('three')
const {terrainGround}=await import('../public/src/alpine.js')
const {createRehearsal}=await import('../public/src/rehearsal.js')
const {createMatch}=await import('../public/src/match.js')
const dt=1/60
const field=new Float32Array(2048*2048)
field.fill(1248,1301*2048,1302*2048)
const ground=terrainGround(field,1248)

async function sortie(duel){
  const scene=new T.Scene(),craft=new T.Group(),anchor=new T.Group()
  const camera=new T.PerspectiveCamera(72,1.6,.1,9000)
  scene.add(craft)
  craft.add(anchor)
  const pilot=createFlight(0),sounds=[]
  const app={scene,craft,camera,plane:0,ground,replayRandom:()=>()=>.25,
    bay:{cutToLight:()=>true},lightPanel:{anchor,set(){}},companion(){
      const body=new T.Group()
      body.add(new T.Mesh(new T.BoxGeometry(4,4,4)))
      scene.add(body)
      return body
    }}
  const game=createRehearsal(app,new URLSearchParams(),{pilot,hud:{dataset:{}},
    practice:{getAttribute(){},setAttribute(){}},flare:{dataset:{}}},name=>sounds.push(name),assert.fail)
  Object.assign(pilot,{flight:true,view:0,stepCount:1,elapsed:0,burst:{traces:[]},
    east:4.5,south:84.5,altitude:1250,speed:205})
  assert.ok(await game.toggle(true,false,false,!duel,duel?createMatch():null))
  const motion=new T.Vector3(0,0,-205*dt)
  function step(descend=false){
    motion.y=descend&&pilot.altitude>1180?-1:0
    pilot.altitude+=motion.y
    pilot.south+=motion.z
    pilot.elapsed+=dt
    pilot.steps=[{...pilot,steps:null,motion}]
    game.step(pilot,dt,motion,'medium')
  }
  for(let n=0;n<150&&!game.canPlay('medium');n++)step()
  assert.ok(game.canPlay('medium'))
  return {game,step,cue:pilot.focus,camera,sounds,fan:scene.getObjectByName('Cinder Sky • golden fan')}
}

test('looking away in practice keeps the nose radar locked and never repeats its tone',async()=>{
  const {game,step,camera,cue,sounds}=await sortie(false)
  camera.rotation.y=Math.PI/2
  step()
  assert.ok(cue.off&&!cue.covered&&game.canPlay('medium'))
  camera.rotation.y=0
  for(let n=0;n<35;n++)step()
  assert.ok(!cue.off&&cue.locked)
  assert.equal(cue.breaks,0)
  assert.deepEqual(sounds.filter(name=>name==='lock'),['lock'])
})

test('a duel flare can intercept beyond the ridge without revealing its hidden source',async()=>{
  for(const hide of [false,true]){
    const {game,step,cue,sounds,fan}=await sortie(true)
    game.beginRound()
    let seen=false
    // The shot clears the crest before the player descends out of view.
    for(let n=0;n<200&&cue.phase==='outbound';n++){
      step(hide&&n>=65)
      seen||=fan.visible
    }
    assert.equal(cue.covered,hide)
    assert.equal(cue.phase,'decoy')
    assert.equal(cue.touch,'spark')
    assert.equal(seen,!hide)
    assert.equal(sounds.includes('flare'),!hide)
    assert.equal(sounds.includes('decoy'),!hide)
  }
})

test('a hidden turn does not affect the first visible radar sample',()=>{
  for(const duel of [false,true])for(const yawRate of [0,.2]){
    const cue={},radar=pursuit(cue,()=>{})
    const target=createFlight(0,{south:-800,altitude:700,yawRate})
    const self=createFlight(1,{south:0,altitude:700})
    for(let n=0;n<40;n++)radar.observe(dt,target,self,true,800,true,duel)
    assert.equal(cue.enemyProgress,0)
    target.yawRate=.2
    radar.observe(dt,target,self,false,800,true,duel)
    assert.equal(cue.enemyLock,'acquiring')
    assert.equal(cue.enemyProgress,dt/1.05)
  }
})
