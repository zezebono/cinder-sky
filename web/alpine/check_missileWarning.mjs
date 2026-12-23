import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {createFlight} from '../public/src/flight.js'

const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(s,c,next){return s==='three'?{shortCircuit:true,url:three}:next(s,c)}})
const T=await import('three')
const {createNetArt}=await import('../public/src/netFlight.js')
const {createSquad}=await import('../public/src/squad.js')
const dt=1/60

function rig(mode='survival'){
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(),ground=()=>0
  const pilot=createFlight(0),cue={},ui={hold:0,count:0},sounds=[]
  const room={mode,slot:0,size:3,dead:new Set(),inbox:[],
    roster:Array.from({length:6},(_,slot)=>({slot,jet:'f22'}))}
  let n=0,frame=0
  const acquire=()=>({shell:new T.Group(),art:createNetArt(scene,camera,
    (name,side)=>sounds.push({name,side,frame}),ground)})
  const solo=mode==='duel'?acquire():null
  const squad=solo?null:createSquad(room,pilot,{camera,ground},new Map([[0,{}]]),acquire)
  pilot.motion=new T.Vector3()
  const point=(side,z)=>[pilot.east+side,pilot.altitude,pilot.south+z]
  const launch=(from,distance,side=0,target=0)=>room.inbox.push({from,target,n:++n,type:'launch',
    missile:{p:point(side,-distance),v:[0,0,640],seeking:true,target}})
  const finish=(from,status)=>room.inbox.push({from,target:0,n:++n,type:'intercept',
    p:point(0,0),index:0,status})
  const tick=(frames=1)=>{
    while(frames--){
      frame++
      if(solo)solo.art.update(dt,pilot,solo.shell,room.inbox.splice(0),ui,()=>{})
      else{
        squad.advance(dt,pilot,cue,false)
        squad.defend(dt,pilot,ui,()=>{})
      }
    }
  }
  return {room,squad,ui,launch,finish,tick,heard:name=>sounds.filter(s=>s.name===name)}
}

test('each inbound jet retains its warning timer as the selected target changes',()=>{
  const {squad,launch,tick,heard}=rig()
  for(let i=1;i<6;i++)launch(i,i===4?175:1900)
  tick()
  assert.equal(squad.display.threats.filter(t=>t.active).length,5)
  assert.equal(heard('hostileLaunch').length,5)
  assert.equal(heard('warning').length,5)
  squad.cycle()
  tick(14)
  assert.deepEqual(heard('warning').map(s=>s.frame),[1,1,1,1,1,9])
  squad.close()
})

test('teammates and missiles aimed elsewhere stay silent while hostile passes retain their sides',()=>{
  const {launch,finish,tick,heard}=rig('teams')
  launch(2,300)
  launch(3,300,0,2)
  tick()
  assert.equal(heard('warning').length,0)
  launch(1,90,-12)
  launch(5,90,12)
  tick(10)
  assert.equal(heard('warning').length,4)
  finish(1,'passed')
  finish(5,'passed')
  tick()
  for(const name of ['approach','pass']){
    assert.deepEqual(heard(name).map(s=>Math.sign(s.side)),[-1,1])
  }
})

for(const mode of ['duel','teams','survival'])test(mode+' stops warnings on expiry and intercept and clamps time after a pass',()=>{
  const {launch,finish,tick,ui,heard}=rig(mode)
  launch(1,1900)
  tick(45)
  assert.equal(ui.status,'expired')
  assert.equal(heard('warning').length,1)
  launch(1,230)
  tick()
  finish(1,'flare')
  tick(30)
  assert.equal(ui.status,'flare')
  assert.equal(heard('warning').length,2)
  launch(1,70)
  tick(14)
  assert.equal(ui.active,true)
  assert.equal(ui.time,0)
  tick(20)
  assert.equal(ui.status,'expired')
})

test('retiring each attacker silences only its own warning',()=>{
  const {launch,tick,room,squad,heard}=rig()
  launch(1,310)
  launch(2,330)
  tick()
  room.dead.add(1)
  squad.retire(1)
  tick(12)
  assert.equal(heard('warning').length,3)
  assert.ok(heard('warning')[2].frame>=9)
  room.dead.add(2)
  squad.retire(2)
  tick(30)
  assert.equal(heard('warning').length,3)
  launch(5,900)
  tick()
  assert.equal(heard('warning').length,4)
})
