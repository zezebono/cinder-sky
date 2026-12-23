import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createFlight} from '../public/src/flight.js'
import {setLanguage} from '../public/src/i18n.js'

const pointer={matches:false}
const pad={dataset:{state:'disconnected'}}
let button
Object.assign(globalThis,{innerWidth:1440,innerHeight:900,devicePixelRatio:1,Path2D:class{},
  matchMedia:()=>pointer,document:{
    getElementById:id=>id==='flying'?{append(b){button=b}}:id==='padStatus'?pad:null,
    createElement:()=>({style:{},setAttribute(){},remove(){button=null}})
  }})
const {createHUD}=await import('../public/src/hud.js')

function flight(size){
  let calls=[]
  const gradient={addColorStop(){}}
  const context=new Proxy({createRadialGradient:()=>gradient},{
    get:(o,key)=>o[key]??((...args)=>calls.push([key,...args])),
    set:(o,key,value)=>{calls.push([key,value]);return true}
  })
  const dataset={},hud=createHUD({dataset,getContext:()=>context})
  const contacts=Array.from({length:2*size-1},(_,i)=>({
    slot:i+1,dx:i*400-900,dz:-820,yaw:.12,x:.2+i*.14,y:.62
  }))
  const squad={mode:'survival',size,slot:0,target:2,dead:new Set(),contacts}
  const focus={...contacts[1],squad,rival:'su57',kind:'medium',limit:2400,phase:'locked',
    locked:true,progress:1,distance:826,size:.03,covered:false}
  const state=createFlight(0,{view:0,elapsed:0,focus})
  function draw(time){
    calls=[]
    const dt=time-state.elapsed
    state.elapsed=time
    hud.update(state,dt,0,'idle')
    const labels=calls.filter(([key])=>key==='fillText').map(([,str])=>str)
    const echoes=calls.filter(([key,dash])=>key==='setLineDash'&&dash[0]===5).length
    const strokes=color=>calls.filter(([key,value])=>key==='strokeStyle'&&value===color).length
    return {calls,labels,echoes,strokes}
  }
  return {dataset,hud,squad,focus,draw}
}

for(const size of [2,3])test(2*size+' pilots see only hostile peers and the total surviving count',()=>{
  const {dataset,hud,squad,draw}=flight(size)
  const {calls,labels,strokes}=draw(.1)
  assert.equal(dataset.team,'FFA')
  assert.equal(dataset.wingmen,'0')
  assert.equal(dataset.alive,String(2*size))
  assert.equal(dataset.enemies,String(2*size-1))
  assert.ok(labels.includes('ALIVE')&&labels.includes(2*size+'/'+2*size))
  assert.ok(!labels.some(s=>/^(BLUE|RED) /.test(s)))
  for(let i=1;i<=2*size;i++)assert.ok(labels.includes('P'+i),'P'+i)
  assert.equal(labels.filter(s=>s==='P3').length,2,'selected target on strip and aircraft')
  assert.ok(!calls.some(([key,color])=>key==='fillStyle'&&color==='#103e56'))
  assert.ok(strokes('#ff9976')>=2*(2*size-2),'one radar and one world marker per secondary contact')
  assert.equal(calls.filter(([key,color])=>key==='fillStyle'&&color==='#942e21').length,2*size-2)
  squad.dead.add(1)
  squad.contacts=squad.contacts.filter(c=>c.slot!==1)
  const after=draw(.2)
  assert.equal(dataset.enemies,String(2*size-2))
  assert.ok(after.labels.includes((2*size-1)+'/'+2*size))
  assert.ok(!after.labels.includes('P2'))
  hud.reset()
  assert.ok(!('alive' in dataset)&&!('team' in dataset))
})

test('a hidden same-parity enemy leaves a stationary fading fix, without hiding other threats',()=>{
  const {squad,focus,draw}=flight(3)
  draw(.1)
  const peer=squad.contacts.find(c=>c.slot===4)
  peer.covered=true
  const shot={active:true,status:'tracking',time:2,gap:850,dx:-640,dz:540,vx:30,vz:-300}
  Object.assign(focus,{enemyLock:'locked',missile:shot})
  squad.threats=[shot,{...shot,dx:730,dz:490}]
  const hidden=draw(.2)
  assert.equal(hidden.echoes,1)
  assert.ok(!hidden.labels.includes('P5'))
  assert.ok(hidden.labels.includes('ENEMY LOCK')&&hidden.labels.includes('MISSILE'))
  assert.ok(hidden.strokes('#ffcf49')>=2)
  Object.assign(peer,{dx:-1183,dz:188,x:.85,y:.72,yaw:1})
  assert.deepEqual(draw(.2).calls,hidden.calls)
  squad.target=4
  Object.assign(focus,peer,{phase:'hidden',locked:false,progress:0})
  const selected=draw(.3)
  assert.equal(selected.echoes,1)
  assert.equal(selected.labels.filter(s=>s==='P5').length,1,'only the selected callsign is known')
  assert.ok(selected.labels.includes('ENEMY LOCK')&&selected.labels.includes('MISSILE'))
  assert.equal(draw(2.2).echoes,0)
})

for(const mode of ['survival','teams'])test(mode+' tail hints follow the visible attacker, independently of the target',()=>{
  const {squad,focus,draw}=flight(3)
  squad.mode=mode
  squad.target=1
  squad.contacts[0].covered=true
  squad.painter=squad.contacts[2]
  Object.assign(focus,{covered:true,phase:'hidden',enemyLock:'locked',onTail:true,brakeHint:true})
  assert.ok(draw(.1).labels.includes('E  BRAKE'))
  focus.brakeHint=false
  assert.ok(draw(.2).labels.includes('A / D  TURN HARD'))
  squad.painter.covered=true
  assert.ok(!draw(.3).labels.includes('A / D  TURN HARD'))
  squad.painter=null
  assert.ok(!draw(.4).labels.includes('A / D  TURN HARD'))
})

test('the Korean survival strip counts the last pilot and a simultaneous wipeout',()=>{
  const {squad,focus,draw,dataset}=flight(2)
  squad.dead=new Set([1,2,3])
  squad.contacts=[]
  focus.phase='destroyed'
  setLanguage('ko')
  try{
    const last=draw(.1)
    assert.ok(last.labels.includes('생존')&&last.labels.includes('1/4'))
    assert.ok(!last.labels.includes('P3')&&!last.labels.includes('TAB'))
    assert.equal(dataset.enemies,'0')
    squad.dead.add(0)
    assert.ok(draw(.2).labels.includes('0/4'))
    assert.equal(dataset.alive,'0')
    assert.equal(dataset.enemies,'0')
  }finally{
    setLanguage('en')
  }
})

test('the cycle prompt follows touch and gamepad availability across a disconnect',()=>{
  const saved=Object.getOwnPropertyDescriptor(globalThis,'navigator')
  const device={maxTouchPoints:5}
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:device})
  const {hud,draw}=flight(2)
  try{
    pad.dataset.state='connected'
    assert.ok(draw(.1).labels.includes('NEXT'))
    assert.ok(button&&!button.hidden)
    device.maxTouchPoints=0
    assert.ok(draw(.2).labels.includes('R3'))
    assert.equal(button.hidden,true)
    pad.dataset.state='disconnected'
    assert.ok(draw(.3).labels.includes('TAB'))
  }finally{
    pad.dataset.state='disconnected'
    hud.reset()
    if(saved)Object.defineProperty(globalThis,'navigator',saved)
    else delete globalThis.navigator
  }
})

test('on a small landscape or square screen NEXT stays below the top row of controls',()=>{
  const {hud,draw}=flight(2)
  const size=[innerWidth,innerHeight]
  pointer.matches=true
  try{
    for(const [w,h] of [[360,360],[375,320],[390,320],[320,568]]){
      innerWidth=w
      innerHeight=h
      assert.ok(draw(.1).labels.includes('NEXT'))
      assert.ok(parseInt(button.style.top)>=54)
      assert.ok(parseInt(button.style.left)+parseInt(button.style.width)<=w)
    }
  }finally{
    hud.reset()
    pointer.matches=false
    globalThis.innerWidth=size[0]
    globalThis.innerHeight=size[1]
  }
})

test('touch cycling stops with one opponent and a team rematch restores friendly coding',()=>{
  const {squad,draw,dataset,hud}=flight(2)
  pointer.matches=true
  try{
    assert.ok(draw(.1).labels.includes('NEXT'))
    assert.ok(button&&!button.hidden)
    squad.dead.add(1)
    squad.dead.add(3)
    squad.contacts=squad.contacts.filter(c=>c.slot===2)
    assert.ok(!draw(.2).labels.includes('NEXT'))
    assert.ok(button.hidden)
    const {contacts}=squad
    squad.mode='teams'
    squad.dead.clear()
    squad.target=1
    contacts.push({slot:1,dx:30,dz:-200,x:.5,y:.5,yaw:0})
    const team=draw(.3)
    assert.equal(dataset.team,'BLUE')
    assert.equal(dataset.wingmen,'1')
    assert.ok(!('alive' in dataset))
    assert.ok(team.labels.includes('BLUE 1')&&team.labels.includes('RED 1'))
    assert.ok(team.calls.some(([key,color])=>key==='fillStyle'&&color==='#103e56'))
  }finally{
    hud.reset()
    pointer.matches=false
  }
})
