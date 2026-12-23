import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {createFlight} from '../public/src/flight.js'
import {createMatch} from '../public/src/match.js'

const paths={three:'three.webgpu.js','three/tsl':'three.tsl.js','three/webgpu':'three.webgpu.js'}
registerHooks({resolve(s,c,next){
  return paths[s]?{shortCircuit:true,url:new URL('../public/vendor/'+paths[s],import.meta.url).href}:next(s,c)
}})
globalThis.matchMedia=()=>({matches:false})
const T=await import('three')
const {terrainGround}=await import('../public/src/alpine.js')
const {createBurst}=await import('../public/src/burst.js')
const {createRehearsal}=await import('../public/src/rehearsal.js')

// The crest is 80 m downrange. Only the shooter descends after the pulse
// clears it. A second run starts below the crest on the same bearing.
const field=new Float32Array(2048*2048)
field.fill(120,1408*2048,1409*2048)
const ground=terrainGround(field,120),dt=1/60

for(const mode of ['duel','teams','survival']){
  test(mode+' cannon contact beyond a ridge',async t=>{
    const size=mode==='duel'?0:2,target=size?(mode==='teams'?3:2):1
    const pilot=createFlight(0),scene=new T.Scene(),craft=new T.Group(),anchor=new T.Group()
    const camera=new T.PerspectiveCamera(72,1.6,.1,9000)
    scene.add(craft)
    craft.add(anchor)
    const hud={dataset:{}},roster=Array.from({length:2*size},(_,slot)=>({slot,jet:'f22'}))
    const bodies=[]
    const app={scene,craft,camera,plane:0,ground,lightPanel:{anchor,set(){}},companion(plane){
      if(bodies[plane])return bodies[plane]
      const body=new T.Group()
      body.add(new T.Mesh(new T.BoxGeometry(14,12,2)))
      scene.add(body)
      return bodies[plane]=body
    }}
    const game=createRehearsal(app,new URLSearchParams(),{pilot,hud,
      practice:{getAttribute(){},setAttribute(){}},flare:{dataset:{}}},()=>{},()=>{})
    const burst=createBurst(app,()=>{}),motion=new T.Vector3()
    const cases=['live','blocked','stale']
    if(size)cases.push('retired','switched')
    else cases.push('mesh first','terrain first')
    cases.push('clear')
    for(const status of cases)await t.test(status,async()=>{
      const hits=[]
      const seat={roster,mode,slot:0,size,seat:'host',dead:new Set(),inbox:[],
        send(m){if(m.type==='hit')hits.push(m)}}
      burst.reset()
      assert.ok(await game.toggle(true,false,false,false,createMatch(seat)))
      if(size)game.deployTeam()
      if(mode==='teams')game.cycleTarget()
      // At 30 FPS the second physics substep crosses both the obstacle
      // and the box. Only the order of the two contacts changes.
      const close=status.endsWith(' first')
      const south=close?(status==='mesh first'?8:-1.5):-525.5
      const stepCount=close?2:1,frameTime=dt*stepCount
      const altitude=close||status==='blocked'?100:130
      Object.assign(pilot,{east:4.5,south:84.5,altitude,heading:0,pathAngle:-.013,flight:true,view:0,stepCount,elapsed:0})
      let pulse
      for(let frame=-60;frame<=(close?3:48);frame++){
        if(status==='switched'&&frame===25){
          game.cycleTarget()
          if(mode==='survival')game.cycleTarget()
          assert.equal(pilot.focus.squad.target,1)
        }
        if(status==='retired'&&frame===25){
          seat.dead.add(target)
          game.eliminated({slot:target,cause:'quit'})
        }
        // Keep the original team target current while the selected jet goes stale.
        for(const from of size?[1,target]:[target]){
          if(seat.dead.has(from)||from===target&&status==='stale'&&frame>0)continue
          const pose=createFlight(0,{east:pilot.east+(from===target?0:180),altitude,south,
            heading:Math.PI,speed:0,lock:0})
          seat.inbox.push({type:'pose',n:frame+61,from,target:0,pose,missile:null,guns:[]})
        }
        motion.y=status!=='blocked'&&status!=='clear'&&frame>=9&&frame<29?-1.5:0
        pilot.altitude+=motion.y
        pilot.elapsed+=frameTime
        pilot.steps=Array.from({length:stepCount},()=>({...pilot,steps:null,motion}))
        if(frame===0)burst.press(1)
        burst.advance(pilot,frameTime,motion)
        game.step(pilot,frameTime,motion,'medium')
        burst.step(pilot,frameTime,0)
        if(frame===0){
          burst.release(1)
          pulse=pilot.burst.traces.find(p=>p.age===0)
          assert.ok(pulse)
          if(close)pulse.dir.set(0,0,-1)
          assert.equal(pilot.focus.covered,status==='blocked'||status==='terrain first')
          if(size)assert.equal(pilot.focus.squad.target,target)
        }
        if(frame===8){
          if(status==='blocked')assert.ok(pulse.hit&&pulse.point.z>=-80)
          else assert.ok(!pulse.hit&&pulse.point.z< -80)
        }
        if(frame>=29&&status!=='clear'&&!seat.dead.has(target)){
          assert.ok(pilot.focus.covered&&!pilot.focus.locked)
          if(size)assert.ok(pilot.focus.squad.contacts.find(c=>c.slot===target).covered)
          assert.equal(hud.dataset.gap,'')
          assert.equal(pilot.burst.cue.visible,false)
        }
      }
      if(close)assert.ok(pulse.impactAt>.5&&pulse.impactAt<1)
      const contact=['live','switched','clear','mesh first'].includes(status)
      assert.equal(hits.length,contact?1:0)
      if(contact){
        assert.equal(hits[0].weapon,'gun')
        if(size)assert.equal(hits[0].target,target)
      }
    })
  })
}
