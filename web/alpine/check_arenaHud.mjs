import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createFlight,createBoundary,updateBoundary,lakeArena} from '../public/src/flight.js'
import {setLanguage} from '../public/src/i18n.js'

Object.assign(globalThis,{devicePixelRatio:1,document:{getElementById:()=>null},Path2D:class{}})
const {createHUD}=await import('../public/src/hud.js')
const {west,east,north,south,ceiling,grace}=lakeArena
const close=(value,expected)=>assert.ok(Math.abs(value-expected)<1e-8,`${value} vs ${expected}`)

// Exercise the real HUD paint path. Record the screen boxes for concurrent
// warnings and the world-space transform used for the clipped map outline.
function pilot(initial={},width=1280,height=720,touch=false){
  Object.assign(globalThis,{innerWidth:width,innerHeight:height,matchMedia:()=>({matches:touch})})
  const stack=[]
  let x=0,y=0,k=1,rotation,box,labels,edge,panel,arrow,missile,lock,stall
  const c=new Proxy({
    createRadialGradient:()=>({addColorStop(){}}),
    save(){stack.push([x,y,k])},
    restore(){[x,y,k]=stack.pop()},
    translate(a,b){x+=a*k;y+=b*k},
    scale(a){k*=a},
    rotate(a){rotation=a},
    rect(...args){box={rotation,args}},
    setLineDash(d){if(d[0]===12)edge=box},
    fillRect(a,b,w,h){box={left:x+a*k,right:x+(a+w)*k,top:y+b*k,bottom:y+(b+h)*k}},
    fillText(str){
      labels.push(str)
      if(str==='ARENA EDGE'||str==='RETURN'){panel=box;arrow=rotation}
      if(str==='MISSILE')missile=box
      if(str==='STALL')stall=box
      if(str==='ENEMY LOCK')lock=y
    }
  },{get:(target,key)=>target[key]??(()=>{})})
  const hud=createHUD({dataset:{},getContext:()=>c})
  const state=createFlight(0,{view:0,elapsed:10,...initial})
  state.boundary=createBoundary(state)
  function draw(dt=0){
    labels=[]
    edge=panel=arrow=missile=lock=stall=null
    if(state.boundary)updateBoundary(state.boundary,state,dt)
    state.elapsed+=dt
    hud.update(state,dt,0,'idle')
    assert.equal(stack.length,0)
    return {labels,edge,panel,arrow,missile,lock,stall}
  }
  return {state,hud,draw}
}

test('map perimeter uses terrain scale, pilot position, heading and zoom only in matches',()=>{
  const {state,hud,draw}=pilot({east:30,south:90,heading:.57})
  const base=draw()
  assert.ok(!base.labels.includes('ARENA EDGE')&&!base.labels.includes('CEILING'))
  close(base.edge.rotation,state.heading)
  const unit=144/10000
  const expected=[west-30,north-90,east-west,south-north]
  base.edge.args.forEach((n,i)=>close(n,expected[i]*unit))
  hud.range()
  state.east+=2500
  state.heading=-1.3
  const zoomed=draw()
  close(zoomed.edge.rotation,state.heading)
  close(zoomed.edge.args[0],(west-state.east)*unit*2)
  close(zoomed.edge.args[2],(east-west)*unit*2)
  hud.range()
  assert.equal(draw().edge,null)
  state.boundary=null
  state.east=east+1
  state.altitude=ceiling
  const free=draw()
  assert.equal(free.edge,null)
  assert.ok(!free.labels.includes('RETURN')&&!free.labels.includes('CEILING'))
})

test('relative turn cue follows the compass on both sides and through an inverted loop',()=>{
  const {state,draw}=pilot({east:east-742,heading:.37})
  const scene=draw()
  assert.ok(scene.labels.includes('742 M'))
  close(scene.arrow,-state.boundary.turn)
  assert.ok(scene.arrow<0)
  state.east=west+100
  const right=draw().arrow
  close(right,-state.boundary.turn)
  assert.ok(right>0)
  state.maneuver={loop:true,alpha:Math.PI,roll:0}
  close(draw().arrow,right+Math.PI)
})

test('the return cue persists at a corner until the pilot crosses the perimeter',()=>{
  const {state,draw}=pilot({east:east+2,south:north+2})
  draw(grace-.5)
  state.east=east
  state.south=north
  for(const dt of [1/60,0]){
    const {labels}=draw(dt)
    assert.ok(labels.includes('RETURN')&&labels.includes('1 s'))
    assert.ok(!labels.includes('ARENA EDGE'))
  }
  state.east-=2
  state.south+=2
  const {labels}=draw(1/60)
  assert.ok(labels.includes('ARENA EDGE')&&!labels.includes('RETURN'))
  assert.equal(state.boundary.remaining,grace)
})

test('countdown uses the simulation clock, clears on reentry and stops at expiry',()=>{
  const {state,draw}=pilot({east:east+200})
  assert.ok(draw().labels.includes('12 s'))
  assert.ok(draw(11.9).labels.includes('1 s'))
  assert.ok(draw(0).labels.includes('1 s'))
  state.east=east-300
  const inside=draw(.01)
  assert.ok(!inside.labels.includes('RETURN')&&inside.labels.includes('300 M'))
  state.east=east+20
  assert.ok(draw(.1).labels.includes('12 s'))
  assert.equal(draw(grace).panel,null)
})

test('Korean ceiling warning is independent of the horizontal boundary',()=>{
  setLanguage('ko')
  try{
    const {state,draw}=pilot({altitude:ceiling-100})
    const high=draw().labels
    assert.ok(high.includes('고도 한계')&&high.includes(ceiling+' M')&&!high.includes('전장 경계'))
    state.south=north+15
    assert.ok(draw().labels.includes('전장 경계'))
    state.south=north-15
    assert.ok(draw().labels.includes('복귀'))
    state.altitude=ceiling-301
    assert.ok(!draw().labels.includes('고도 한계'))
  }finally{setLanguage('en')}
})

test('return and ceiling cues stay clear of missile, stall and lock alerts in all flight views',()=>{
  const focus={rival:'su57',phase:'hidden',covered:true,enemyLock:'locked',
    missile:{active:true,status:'tracking',time:1.8,gap:1700,dx:0,dz:-1700,vx:0,vz:700}}
  for(const [w,h,touch] of [[1280,720,false],[390,844,true],[844,390,true],[568,320,true],[320,568,true]]){
    for(const view of [0,2,4])for(const covered of [true,false]){
      Object.assign(focus,{covered,phase:covered?'hidden':'locked',x:.5,y:.26,size:.04,distance:800,dx:0,dz:-800})
      const {draw}=pilot({east:east+10,altitude:ceiling,focus,view,stalled:true},w,h,touch)
      const {labels,panel,missile,lock,stall}=draw()
      for(const text of ['RETURN','CEILING','MISSILE','ENEMY LOCK','STALL'])assert.ok(labels.includes(text))
      assert.ok(panel.left>0&&panel.right<w&&panel.top>0&&panel.bottom<h)
      for(const box of [missile,stall])
        assert.ok(panel.left>box.right||panel.right<box.left||panel.top>box.bottom||panel.bottom<box.top)
      assert.ok(panel.bottom<lock-10||panel.top>lock+10)
    }
  }
})
