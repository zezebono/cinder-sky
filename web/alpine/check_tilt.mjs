import {test} from 'node:test'
import assert from 'node:assert/strict'
import {getEventListeners} from 'node:events'
import {createTilt} from '../public/src/tilt.js'

const zero={pitch:0,roll:0}

function fixture({permission,legacy=false,angle=0,gesture=true}={}){
  let time=0
  const timers=new Map(),events=[]
  const view=new EventTarget(),doc=new EventTarget(),screen=new EventTarget()
  view.navigator={userActivation:{isActive:gesture}}
  view.isSecureContext=true
  view.DeviceOrientationEvent={requestPermission:permission}
  view.document=doc
  if(legacy)view.orientation=angle
  else{screen.angle=angle;view.screen={orientation:screen}}
  view.setTimeout=(fn,ms)=>{timers.set(fn,time+ms);return fn}
  view.clearTimeout=fn=>timers.delete(fn)
  function advance(ms){
    time+=ms
    for(const [fn,when] of timers)if(when<=time){timers.delete(fn);fn()}
  }
  function rotate(value){
    if(legacy){view.orientation=value;view.dispatchEvent(new Event('orientationchange'))}
    else{screen.angle=value;screen.dispatchEvent(new Event('change'))}
  }
  function read(beta,gamma,alpha=null){
    view.dispatchEvent(Object.assign(new Event('deviceorientation'),{beta,gamma,alpha}))
  }
  function hold(beta,gamma){
    read(beta,gamma)
    for(let i=0;i<10;i++){advance(20);read(beta,gamma)}
  }
  function detached(){
    for(const name of ['deviceorientation','blur','focus','orientationchange','pageshow','pagehide']){
      assert.equal(getEventListeners(view,name).length,0,name)
    }
    assert.equal(getEventListeners(doc,'visibilitychange').length,0)
    assert.equal(getEventListeners(screen,'change').length,0)
    assert.equal(timers.size,0)
  }
  const tilt=createTilt({view,now:()=>time,status:s=>events.push(s)})
  return {tilt,view,screen,doc,events,advance,read,hold,rotate,detached}
}

test('no acquisition on load, polling, insecure context, absent API or unactivated calls',async()=>{
  let requests=0
  const {tilt,view,events,detached}=fixture({gesture:false,permission:()=>{requests++}})
  assert.deepEqual(tilt.poll(),zero)
  assert.deepEqual(events,[])
  assert.equal(tilt.center(),false)
  assert.equal(await tilt.enable(),false)
  assert.equal(requests,0)
  view.navigator.userActivation.isActive=true
  view.isSecureContext=false
  assert.equal(await tilt.enable(),false)
  view.isSecureContext=true
  delete view.DeviceOrientationEvent
  assert.equal(await tilt.enable(),false)
  assert.deepEqual(events,['denied','unavailable'])
  assert.equal(requests,0)
  detached()
})

test('request runs in the click, refusal and rejection attach nothing, cancellation wins over a late grant',async()=>{
  for(const permission of [()=>Promise.resolve('denied'),()=>{throw new DOMException('blocked','NotAllowedError')}]){
    const {tilt,events,detached}=fixture({permission})
    assert.equal(await tilt.enable(),false)
    assert.deepEqual(events,['pending','denied'])
    detached()
  }
  let grant
  const {tilt,events,detached}=fixture({permission:()=>new Promise(resolve=>{grant=resolve})})
  const pending=tilt.enable()
  assert.equal(typeof grant,'function')
  tilt.disable()
  grant('granted')
  assert.equal(await pending,false)
  assert.deepEqual(events,['pending','off'])
  detached()
})

test('permission granted after blur waits for both focus and visibility before calibration',async()=>{
  for(const hidden of [false,true]){
    let grant,focused=true
    const {tilt,view,doc,events,read,advance,detached}=fixture({permission:()=>new Promise(resolve=>{grant=resolve})})
    doc.hasFocus=()=>focused
    const pending=tilt.enable()
    focused=false
    view.dispatchEvent(new Event('blur'))
    doc.hidden=hidden
    grant('granted')
    assert.equal(await pending,true)
    read(0,0)
    read(30,0)
    assert.deepEqual(tilt.poll(),zero)
    advance(3000)
    assert.deepEqual(events,['pending'])
    focused=true
    view.dispatchEvent(new Event('focus'))
    if(hidden){
      read(10,0)
      advance(3000)
      assert.deepEqual(events,['pending'])
      doc.hidden=false
      doc.dispatchEvent(new Event('visibilitychange'))
    }
    read(-15,0)
    assert.deepEqual(events,['pending','active'])
    assert.deepEqual(tilt.poll(),zero)
    read(5,0)
    assert.ok(tilt.poll().pitch>0)
    tilt.disable()
    detached()
  }
})

test('older browsers accept a trusted input gesture and request permission only once',async()=>{
  let requests=0
  const {view,tilt,read,events,detached}=fixture({permission:()=>{requests++;return 'granted'}})
  delete view.navigator.userActivation
  assert.equal(await tilt.enable({type:'click',isTrusted:false}),false)
  assert.equal(await tilt.enable({type:'click',isTrusted:true}),true)
  read(43,-8)
  assert.equal(await tilt.enable(),true)
  assert.equal(requests,1)
  assert.deepEqual(events,['denied','pending','active'])
  assert.equal(getEventListeners(view,'deviceorientation').length,1)
  tilt.disable()
  tilt.disable()
  assert.equal(events.at(-1),'off')
  detached()
})

test('a second opt-in shares only the pending prompt and a refusal can be retried',async()=>{
  for(const answer of ['granted','denied']){
    const prompts=[]
    const {tilt,view,events,detached}=fixture({permission:()=>new Promise(resolve=>prompts.push(resolve))})
    const first=tilt.enable()
    tilt.disable()
    const second=tilt.enable()
    assert.equal(prompts.length,1)
    prompts[0](answer)
    assert.equal(await first,false)
    assert.equal(await second,answer==='granted')
    assert.equal(getEventListeners(view,'deviceorientation').length,answer==='granted'?1:0)
    if(answer==='denied')assert.equal(events.at(-1),'denied')
    else tilt.disable()
    const retry=tilt.enable()
    assert.equal(prompts.length,2)
    prompts[1]('granted')
    assert.equal(await retry,true)
    tilt.disable()
    detached()
  }
})

test('empty or invalid streams fall back at 2500 ms and can be retried by the user',async()=>{
  const {tilt,read,events,advance,detached}=fixture()
  await tilt.enable()
  advance(2000)
  read(null,0)
  read(15,NaN)
  read(190,0)
  read(15,Infinity)
  advance(499)
  assert.deepEqual(events,['pending'])
  advance(1)
  assert.deepEqual(events,['pending','unavailable'])
  detached()
  read(20,0)
  assert.deepEqual(tilt.poll(),zero)
  await tilt.enable()
  read(30,0)
  assert.deepEqual(tilt.poll(),zero)
  assert.equal(events.at(-1),'active')
})

test('all screen rotations pull up with the top edge toward the pilot and bank left with the left edge down',async()=>{
  const {tilt,rotate,read,hold}=fixture()
  await tilt.enable()
  for(const [angle,up,left] of [[0,[18,0],[0,-24]],[90,[0,-18],[-24,0]],
    [180,[-18,0],[0,24]],[270,[0,18],[24,0]]]){
    rotate(angle)
    assert.deepEqual(tilt.axes,zero)
    hold(0,0)
    for(const sign of [1,-1]){
      read(up[0]*sign,up[1]*sign)
      assert.equal(tilt.poll({},1),tilt.axes)
      assert.ok(tilt.axes.pitch*sign>.999)
      assert.equal(tilt.axes.roll,0)
      read(left[0]*sign,left[1]*sign)
      tilt.poll({},1)
      assert.ok(tilt.axes.roll*sign>.999)
      assert.equal(tilt.axes.pitch,0)
    }
  }
})

test('legacy landscape change and an unannounced angle change both require fresh neutral',async()=>{
  const {tilt,view,rotate,read,hold}=fixture({legacy:true})
  await tilt.enable()
  read(20,0)
  read(45,0)
  assert.ok(tilt.poll().pitch>0)
  rotate(-90)
  hold(0,52)
  assert.deepEqual(tilt.poll(),zero)
  read(0,68)
  assert.ok(tilt.poll().pitch>0)
  view.orientation=90
  assert.deepEqual(tilt.poll(),zero)
  hold(0,-63)
  assert.deepEqual(tilt.poll(),zero)
  view.orientation=180
  hold(-40,0)
  assert.deepEqual(tilt.poll(),zero)
})

test('a screen turn settles before centering once, even when the change event arrives late',async()=>{
  for(const sign of [-1,1]){
    const {tilt,read,hold,screen,rotate,advance,events}=fixture()
    await tilt.enable()
    read(45,0)
    // The screen changes halfway through the turn while the phone is
    // inclined 45 degrees. No pitch or roll command has been requested.
    if(sign===1)rotate(90)
    else screen.angle=270
    for(const [beta,gamma] of [[30,-35.264],[20,-41],[10,-44],[0,-45]]){
      read(beta,sign*gamma)
      assert.deepEqual(tilt.poll(),zero)
      assert.equal(events.at(-1),'pending')
      advance(70)
    }
    hold(0,-45*sign)
    assert.equal(events.at(-1),'active')
    assert.deepEqual(tilt.poll(),zero)
    hold(0,-63*sign)
    rotate(screen.angle)
    hold(0,-63*sign)
    assert.ok(tilt.poll({},1).pitch>.99)
    assert.deepEqual(events,['pending','active','pending','active'])
  }
})

test('crossing vertical in landscape and the portrait ±180 wrap does not invert or saturate commands',async()=>{
  const {tilt,read,rotate,hold}=fixture({angle:90})
  await tilt.enable()
  read(0,-88,0)
  read(180,88,180)
  const axes=tilt.poll({},1)
  assert.ok(axes.pitch>0&&axes.pitch<.18)
  assert.equal(axes.roll,0)
  rotate(0)
  hold(179,0)
  read(-179,0)
  tilt.poll({},1)
  assert.ok(axes.pitch>0&&axes.pitch<.04)
  assert.equal(axes.roll,0)
})

test('dead zone, sensitivity, inversion, bounds and filter timing are stable across frame rates',async()=>{
  const {tilt,read}=fixture()
  await tilt.enable()
  read(0,0)
  for(let i=-12;i<=12;i++){
    read(i/10,-i/10,i*14)
    assert.deepEqual(tilt.poll({sensitivity:4}),zero)
  }
  read(10,-10)
  const first={...tilt.poll({},1/30)}
  assert.ok(first.pitch>0&&first.pitch<.3&&first.roll>0&&first.roll<.25)
  read(0,0)
  assert.ok(tilt.center())
  read(10,-10)
  tilt.poll({},1/60)
  const axes=tilt.poll({},1/60)
  assert.ok(Math.abs(axes.pitch-first.pitch)<1e-10)
  assert.ok(Math.abs(axes.roll-first.roll)<1e-10)
  const {pitch,roll}=tilt.poll({},1)
  tilt.poll({sensitivity:.5,invert:true},1)
  assert.ok(Math.abs(axes.pitch+pitch/2)<.001&&Math.abs(axes.roll-roll/2)<.001)
  read(45,-75)
  tilt.poll({sensitivity:4},1)
  assert.ok(axes.pitch>.999&&axes.pitch<=1&&axes.roll>.999&&axes.roll<=1)
})

test('centering, a menu reset, invalid readings and a stalled sensor all drop held axes',async()=>{
  const {tilt,read,events,advance,detached}=fixture()
  await tilt.enable()
  read(0,0)
  read(25,0)
  const axes=tilt.poll()
  assert.ok(axes.pitch>0)
  assert.ok(tilt.center())
  assert.deepEqual(axes,zero)
  read(10,0)
  assert.ok(tilt.poll().pitch<0)
  tilt.reset()
  assert.deepEqual(axes,zero)
  read(30,10)
  read(45,-4)
  assert.deepEqual(tilt.poll(),zero)
  read(65,-4)
  assert.ok(tilt.poll().pitch>0)
  read(null,null)
  assert.deepEqual(axes,zero)
  assert.equal(events.at(-1),'pending')
  advance(1500)
  read(10,0)
  read(25,0)
  assert.ok(tilt.poll().pitch>0)
  advance(2499)
  assert.equal(events.at(-1),'active')
  advance(1)
  assert.deepEqual(axes,zero)
  assert.equal(events.at(-1),'unavailable')
  detached()
})

test('blur, hidden tab and page suspension clear inputs until a new reading after resume',async()=>{
  const {tilt,view,doc,read,advance,events,detached}=fixture()
  await tilt.enable()
  read(0,0)
  for(const [target,leave,back] of [[view,'blur','focus'],[doc,'visibilitychange','visibilitychange'],
    [view,'pagehide','pageshow']]){
    read(20,0)
    assert.ok(tilt.poll().pitch>0)
    if(target===doc)doc.hidden=true
    target.dispatchEvent(new Event(leave))
    read(-40,-25)
    advance(3000)
    assert.deepEqual(tilt.poll(),zero)
    if(target===doc)doc.hidden=false
    target.dispatchEvent(new Event(back))
    assert.equal(events.at(-1),'pending')
    read(0,0)
    assert.deepEqual(tilt.poll(),zero)
  }
  tilt.disable()
  detached()
})

test('returning to a visible tab reconciles actual focus before accepting fresh samples',async()=>{
  for(const focused of [true,false]){
    const {tilt,view,doc,events,read,advance,detached}=fixture()
    await tilt.enable()
    read(0,0)
    read(20,0)
    assert.ok(tilt.poll().pitch>0)
    view.dispatchEvent(new Event('blur'))
    doc.hidden=true
    doc.dispatchEvent(new Event('visibilitychange'))
    advance(4000)
    doc.hasFocus=()=>focused
    doc.hidden=false
    doc.dispatchEvent(new Event('visibilitychange'))
    if(!focused){
      view.dispatchEvent(new Event('pageshow'))
      read(-40,10)
      advance(3000)
      assert.equal(events.at(-1),'pending')
      assert.deepEqual(tilt.poll(),zero)
      assert.equal(tilt.center(),false)
      view.dispatchEvent(new Event('focus'))
    }
    read(-15,0)
    assert.equal(events.at(-1),'active')
    assert.deepEqual(tilt.poll(),zero)
    read(6,0)
    assert.ok(tilt.poll().pitch>0)
    tilt.disable()
    detached()
  }
})
