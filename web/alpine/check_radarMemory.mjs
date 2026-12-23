import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createFlight} from '../public/src/flight.js'

Object.assign(globalThis,{innerWidth:1440,innerHeight:900,devicePixelRatio:1,document:{getElementById:()=>null},
  Path2D:class{},matchMedia:()=>({matches:false})})
const {createHUD}=await import('../public/src/hud.js')

// Record the actual HUD paint calls, including the labels and the positions
// of warning panels, so a hidden turn cannot leak via a different instrument.
function cockpit(){
  const gradient={addColorStop(){}}
  const context=new Proxy({createRadialGradient:()=>gradient},{
    get:(target,key)=>target[key]??((...args)=>calls.push([key,...args])),
    set:(target,key,value)=>{calls.push([key,value]);return true}
  })
  let calls=[]
  const hud=createHUD({dataset:{},getContext:()=>context})
  const focus={rival:'su57',kind:'medium',limit:2400,phase:'locked',locked:true,progress:1,
    dx:1400,dz:0,yaw:1.2,x:.53,y:.39,distance:1400,size:.04,covered:false,trackGeneration:1}
  const state=createFlight(0,{east:200,south:1500,view:0,elapsed:0,focus})
  function draw(time,visible=true){
    calls=[]
    const dt=time-state.elapsed
    state.elapsed=time
    hud.update(state,dt,0,'idle',visible)
    const echoes=[]
    let position,alpha
    for(const [key,v,w] of calls){
      if(key==='translate')position=[v,w]
      if(key==='globalAlpha')alpha=v
      if(key==='setLineDash'&&v[0]===5)echoes.push({position,alpha})
    }
    return {calls,echoes,labels:calls.filter(([key])=>key==='fillText').map(([,text])=>text)}
  }
  return {state,focus,hud,draw}
}
const masked={covered:true,phase:'hidden',locked:false,progress:0,enemyLock:'lost',enemyReason:'terrain'}

test('a hidden jet cannot steer the radar echo, reveal range or shift the warning panel',()=>{
  const {focus,draw,state}=cockpit()
  assert.ok(draw(.3).labels.includes('1400 M'))
  Object.assign(focus,masked,{x:.5,y:.21,distance:888,dx:888,dz:200,damage:.29})
  const first=draw(.6)
  assert.ok(first.labels.includes('MASKED'))
  assert.ok(!first.labels.includes('888 M'))
  assert.equal(first.echoes.length,1)
  assert.ok(first.echoes[0].position[0]>0)
  Object.assign(focus,{x:.8,y:.5,off:true,yaw:-1.6,dx:-300,dz:100,distance:316,damage:.75})
  assert.deepEqual(draw(.6).calls,first.calls)
  // The last sighting was at (1600,1500). The player is now 1 km south.
  state.east=1600
  state.south=2500
  const second=draw(1.3).echoes[0]
  assert.equal(second.position[0],0)
  assert.ok(second.position[1]<0)
  assert.ok(second.alpha>0&&second.alpha<first.echoes[0].alpha)
  state.heading=Math.PI/2
  const turned=draw(1.4).echoes[0]
  assert.ok(turned.position[0]>0&&Math.abs(turned.position[1])<.001)
  assert.deepEqual(draw(2.31).echoes,[])
  Object.assign(focus,{covered:false,phase:'focus',off:false})
  assert.ok(draw(2.5).labels.includes('316 M'))
})

test('a new or restarted flight inherits no radar memory, even during replay seeks',()=>{
  for(const action of ['never','reset','generation','rewind','absent','destroyed']){
    const {focus,draw,state,hud}=cockpit()
    if(action!=='never')draw(1,false)
    if(action==='reset')hud.reset()
    if(action==='generation')focus.trackGeneration++
    if(action==='absent'){state.focus=null;draw(1.1);state.focus=focus}
    if(action==='destroyed'){focus.phase='destroyed';draw(1.1)}
    Object.assign(focus,masked)
    if(action==='rewind')draw(.2)
    assert.deepEqual(draw(1.2).echoes,[],action)
  }
})

test('a live missile warning survives losing the launching aircraft, without a tail hint',()=>{
  const {focus,draw}=cockpit()
  draw(0)
  Object.assign(focus,masked,{phase:'outbound',enemyLock:'locked',onTail:true,brakeHint:true,
    missile:{active:true,status:'tracking',time:2,gap:854,dx:-740,dz:426,vx:20,vz:-300}})
  const {labels,echoes}=draw(.2)
  assert.ok(labels.includes('MISSILE'))
  assert.ok(labels.some(t=>String(t).includes('854 M')))
  assert.ok(!labels.some(t=>String(t).includes('BRAKE')))
  assert.ok(!labels.includes('1400 M'))
  assert.equal(echoes.length,1)
})

test('team radar keeps separate fixes across target changes and preserves friendly contacts',()=>{
  const {focus,draw}=cockpit()
  const selected={...focus,slot:1},ally={slot:2,dx:400,dz:300,yaw:.1,covered:true}
  const other={...focus,slot:3,dx:-1400},unseen={...other,slot:5,covered:true}
  const group=focus.squad={size:3,slot:0,target:1,dead:new Set(),contacts:[selected,ally,other,unseen]}
  draw(.1)
  Object.assign(focus,masked)
  selected.covered=other.covered=true
  const hidden=draw(.2)
  assert.equal(hidden.echoes.length,2)
  assert.ok(hidden.calls.some(([key,v])=>key==='strokeStyle'&&v==='#79faff'))
  Object.assign(other,{dx:57,dz:-670,yaw:-3.1,x:.65,y:.1})
  Object.assign(unseen,{dx:-601,dz:90,yaw:2.1})
  assert.deepEqual(draw(.2).calls,hidden.calls)
  group.target=3
  Object.assign(focus,{dx:other.dx,dz:other.dz})
  const switched=draw(.3)
  assert.equal(switched.echoes.length,2)
  assert.ok(switched.echoes.some(e=>e.position[0]<0)&&switched.echoes.some(e=>e.position[0]>0))
  ally.dx=-700
  assert.notDeepEqual(draw(.3).calls,switched.calls)
  group.dead.add(1)
  group.contacts=group.contacts.filter(c=>c.slot!==1)
  assert.equal(draw(.4).echoes.length,1)
  focus.squad={...group}
  assert.deepEqual(draw(.5).echoes,[])
})
