import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const paths={three:'three.webgpu.js','three/tsl':'three.tsl.js','three/webgpu':'three.webgpu.js'}
registerHooks({resolve(spec,ctx,next){
  return paths[spec]?{shortCircuit:true,url:new URL('../public/vendor/'+paths[spec],import.meta.url).href}:next(spec,ctx)
}})
const T=await import('three')
const {terrainGround}=await import('../public/src/alpine.js')
const {inbound}=await import('../public/src/inbound.js')
const {runner}=await import('../public/src/runner.js')
const {createContacts}=await import('../public/src/contacts.js')
const {createFlight}=await import('../public/src/flight.js')
const {createMatch}=await import('../public/src/match.js')
const {createRehearsal}=await import('../public/src/rehearsal.js')

// At 100 m the top of this ridge spans only 22 mm. A single frame can
// cross that whole obstacle and, at 10 Hz, reach the aircraft behind it.
const field=new Float32Array(2048*2048)
field[1408*2048+1024]=100.125
const ground=terrainGround(field,100.125)
const v=(...args)=>new T.Vector3(...args)
const pilot=(south,altitude=100)=>({east:4.5,south,altitude,heading:0,motion:v()})
function hull(z){
  const mesh=new T.Mesh(new T.BoxGeometry(4,4,4))
  mesh.position.z=z
  return createContacts(mesh)
}
function launch(s,duel,x,z,stars=[]){
  const partner=new T.Group(),contacts=hull(0)
  partner.position.set(x-.52,1.35,z-.3)
  const missile=inbound(new T.Scene(),new T.PerspectiveCamera(),ground,()=>{})
  const step=(dt,allow=false)=>missile.update(dt,s,partner,contacts,stars,()=>true,()=>{},allow,duel)
  step(1/60,true)
  return {step,ui:missile.ui}
}

for(const duel of [false,true]){
  const mode=duel?'duel':'practice'
  test(mode+' outbound resolves the first terrain or mesh contact across frame rates',()=>{
    for(const hz of [10,30,60,120]){
      for(const [altitude,z,expected] of [[100,-40,'terrain'],[100,-13,'mesh'],[101,-40,'mesh']]){
        const missile=runner(),s=pilot(24.5,altitude),contacts=hull(z)
        missile.start(v(),new T.Quaternion(),700,[])
        let result
        for(let i=0;i<hz&&!result;i++)result=missile.step(1/hz,v(0,0,z),[],1,contacts,s,ground,!duel)
        assert.equal(result?.touch,expected,hz+' Hz, altitude '+altitude+', target '+z)
        if(expected==='terrain')assert.ok(Math.abs(missile.pos.z+20-9*.125/100.125)<.001)
      }
    }
  })
  test(mode+' inbound resolves the first terrain or mesh contact across frame rates',()=>{
    for(const hz of [10,30,60,120]){
      for(const [altitude,south,expected] of [[100,-15.5,'terrain'],[100,15.5,'hit'],[101,-15.5,'hit']]){
        const {ui,step}=launch(pilot(south,altitude),duel,0,40)
        for(let i=0;i<hz&&ui.active;i++)step(1/hz)
        assert.equal(ui.status,expected,hz+' Hz, altitude '+altitude+', south '+south)
      }
    }
  })
  test(mode+' inbound seeker checks the missile world position after a pilot translation',()=>{
    const s=pilot(-75.5)
    s.east-=20
    const {step,ui}=launch(s,duel,20,160)
    assert.ok(ui.seeking)
    s.motion.x=20
    s.east+=20
    step(.05)
    assert.ok(ui.active&&!ui.seeking)
    assert.equal(ui.vx,0)
    s.east+=20
    step(.05)
    assert.ok(ui.active&&!ui.seeking)
    assert.equal(ui.dx,-20)
    assert.equal(ui.vx,0)
  })
  test(mode+' outbound coast preserves its last heading even if the target emerges',()=>{
    const s=pilot(84.5,101),missile=runner(),contacts=hull(-600)
    missile.start(v(),new T.Quaternion(),700,[])
    const step=(x,y)=>missile.step(.02,v(x,y,-160),[],1,contacts,s,ground,!duel)
    step(0,0)
    assert.ok(missile.seeking)
    step(0,-4)
    assert.ok(!missile.seeking)
    s.motion.x=12
    s.east+=12
    step(60,5)
    assert.ok(!missile.seeking)
    assert.equal(missile.pos.y,0)
    assert.equal(missile.pos.x,-12)
  })
  test(mode+' seekers ignore a hidden flare and collide with one in front of the crest',()=>{
    for(const visible of [false,true]){
      const distance=visible?40:120
      const missile=runner(),stars=[v(0,0,-distance)]
      missile.start(v(),new T.Quaternion(),700,stars)
      const hit=missile.step(.1,v(20,0,-160),stars,1,hull(-600),pilot(84.5),ground,!duel)
      assert.equal(hit?.touch,visible?'spark':undefined)
      assert.equal(missile.seeking,!visible)

      const s=pilot(-75.5)
      s.east+=20
      const tip={live:true,p:v(-20,0,160-distance)}
      const {step,ui}=launch(s,duel,-20,160,[tip])
      step(.1)
      assert.equal(ui.status,visible?'flare':'tracking')
      assert.equal(ui.seeking,!visible)
    }
  })
  test(mode+' a shot beyond the ridge hits the masked aircraft but not detached or hidden parts',()=>{
    for(const hz of [10,30,60,120])for(const part of ['live','hidden','detached','blocked']){
      const s=pilot(84.5),missile=runner(),shell=new T.Group()
      const mesh=new T.Mesh(new T.BoxGeometry(4,4,4))
      shell.position.set(0,0,-160)
      shell.add(mesh)
      const contacts=createContacts(shell)
      shell.visible=!ground.screened(s,0,0,-160)
      assert.ok(!shell.visible)
      if(part==='hidden')mesh.visible=false
      if(part==='detached')shell.remove(mesh)
      const from=v(0,0,part==='blocked'?0:-105)
      missile.start(from,new T.Quaternion(),700,[])
      let result
      for(let i=0;i<hz&&!result;i++)
        result=missile.step(1/hz,shell.position,[],1,contacts,s,ground,!duel,true)
      if(part==='live'){
        assert.ok(missile.seeking)
        assert.equal(result?.touch,'mesh')
        assert.ok(Math.abs(missile.pos.z+158)<.001)
        assert.equal(contacts.probe(from,v(0,0,-165),shell.matrixWorld.clone().invert()),null)
      }else if(part==='blocked')assert.equal(result?.touch,'terrain')
      else assert.ok(!result?.touch)
      assert.ok(!shell.visible)
    }
  })
}

for(const size of [0,2])test((size?'switched squad target':'invited duel')+
  ' stays off the HUD behind a ridge and can only receive a hit while live and fresh',async()=>{
  for(const status of size?['live','stale','retired']:['live','stale']){
    const pilot=createFlight(0),scene=new T.Scene(),craft=new T.Group(),anchor=new T.Group()
    const roster=Array.from({length:size*2},(_,slot)=>({slot,jet:'f22'}))
    const packets=[],hud={dataset:{}},target=size?3:1
    const seat={roster,slot:0,size,seat:'host',dead:new Set(),inbox:[],send:m=>packets.push(m)}
    const camera=new T.PerspectiveCamera(72,1.6,.1,9000)
    scene.add(craft)
    craft.add(anchor)
    const app={scene,craft,camera,plane:0,ground,bay:{cutToLight:()=>true},lightPanel:{anchor,set(){}},companion(){
      const body=new T.Group()
      body.add(new T.Mesh(new T.BoxGeometry(4,4,4)))
      scene.add(body)
      return body
    }}
    const game=createRehearsal(app,new URLSearchParams(),{pilot,hud,
      practice:{getAttribute(){},setAttribute(){}},flare:{dataset:{}}},()=>{},()=>{})
    assert.ok(await game.toggle(true,false,false,false,createMatch(seat)))
    if(size){game.deployTeam();game.cycleTarget()}
    Object.assign(pilot,{flight:true,view:0,stepCount:1,elapsed:0,burst:{traces:[]},east:4.5,south:84.5,altitude:110})
    const dt=1/60,motion=v()
    for(let n=1;n<=180;n++){
      if(n===90){
        assert.ok(game.canPlay('medium'))
        game.beginRound()
      }
      if(status==='retired'&&n===140){
        seat.dead.add(target)
        game.eliminated({slot:target,cause:'quit'})
      }
      // For a stale switched target keep updating the original seat.
      const stale=status==='stale'&&n>=100
      if((!stale||size)&&!seat.dead.has(target)){
        const pose=createFlight(0,{east:pilot.east,altitude:110,south:-750,heading:Math.PI,speed:0})
        pose.lock=0
        seat.inbox.push({type:'pose',n,from:stale?1:target,target:0,pose,missile:null,guns:[]})
      }
      // The aircraft descends after the missile has cleared the ridge.
      motion.y=n>=110&&n<130?-1:0
      pilot.altitude+=motion.y
      pilot.elapsed+=dt
      pilot.steps=[{...pilot,steps:null,motion}]
      game.step(pilot,dt,motion,'medium')
      if(n>=130&&!seat.dead.has(target)){
        assert.ok(pilot.focus.covered&&!pilot.focus.locked)
        assert.equal(hud.dataset.gap,'')
      }
    }
    const hits=packets.filter(p=>p.type==='hit')
    assert.equal(hits.length,status==='live'?1:0,status)
    if(status==='live'){
      assert.equal(hits[0].weapon,'missile')
      if(size)assert.equal(hits[0].target,target)
    }
  }
})
