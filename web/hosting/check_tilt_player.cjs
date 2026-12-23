// Local browser QA. Permission and orientation are simulated. The game,
// renderer, flight physics, touch contacts and keyboard input are real.
const {chromium}=require('../qa/chrome.cjs')
const assert=require('node:assert/strict')
const base=new URL(process.argv[2]||'http://127.0.0.1:8787/')
assert.ok(base.protocol==='http:'&&['localhost','127.0.0.1'].includes(base.hostname))
const target=new URL('?fly&jet=f22&lang=en',base)

function installSensor(){
  // Ignore hardware data (including Chrome's null reading on a desktop).
  const readings=new WeakSet()
  window.addEventListener('deviceorientation',event=>{
    if(!readings.has(event))event.stopImmediatePropagation()
  },true)
  const mock=window.tiltFixture={answer:'granted',requests:[],pitch:0,stream:false}
  const sensor=window.DeviceOrientationEvent??(window.DeviceOrientationEvent=class {})
  Object.defineProperty(sensor,'requestPermission',{value:async()=>{
    mock.requests.push(navigator.userActivation.isActive)
    if(mock.answer==='defer')return new Promise(resolve=>{mock.grant=()=>resolve('granted')})
    return mock.answer
  }})
  mock.sample=(beta,gamma)=>{
    const event=Object.assign(new Event('deviceorientation'),{alpha:0,beta,gamma})
    readings.add(event)
    window.dispatchEvent(event)
  }
  mock.emit=()=>{
    if(!mock.stream)return
    const direction=((screen.orientation?.angle??window.orientation??0)+360)%360
    const beta=direction===0?mock.pitch:direction===180?-mock.pitch:0
    const gamma=direction===90?-mock.pitch:direction===270?mock.pitch:0
    mock.sample(beta,gamma)
  }
  setInterval(mock.emit,80)
}

async function run(p){
  const errors=[]
  p.setDefaultTimeout(12000)
  p.on('pageerror',e=>errors.push(e.message))
  await p.route('**/*',route=>new URL(route.request().url()).origin===base.origin?
    route.continue():route.abort())
  await p.addInitScript(installSensor)
  const sensor=patch=>p.evaluate(patch=>{
    Object.assign(window.tiltFixture,patch)
    window.tiltFixture.emit()
  },patch)
  const requests=()=>p.evaluate(()=>window.tiltFixture.requests)
  const state=value=>p.waitForSelector('body[data-tilt="'+value+'"]',{state:'attached'})
  const hud=()=>p.evaluate(()=>({...document.getElementById('hud').dataset}))
  const climb=()=>p.waitForFunction(()=>Number(document.getElementById('hud').dataset.climbRate)>10)
  const dpad='.touch [data-key="ArrowUp"]'
  const frames=n=>p.evaluate(async n=>{
    for(let i=0;i<n;i++)await new Promise(requestAnimationFrame)
  },n)
  async function restart(code='l'){
    await p.keyboard.press(code)
    await frames(4)
    const h=await hud()
    assert.equal(h.impact,'none')
    assert.equal(h.maneuver,'idle')
  }
  async function settings(){
    await p.keyboard.press('h')
    await p.waitForSelector('#guide[open]')
    if(!await p.locator('#tiltSettings').evaluate(el=>el.open))await p.tap('#tiltSettings summary')
    await p.waitForSelector('#tiltToggle')
  }
  async function closeSettings(){
    await p.keyboard.press('Escape')
    await p.waitForSelector('#guide',{state:'hidden'})
    await frames(3)
  }

  await p.goto(target.href,{waitUntil:'domcontentloaded',timeout:90000})
  await p.bringToFront()
  await p.waitForSelector('#load',{state:'hidden',timeout:90000})
  await p.waitForFunction(()=>document.hasFocus()&&document.getElementById('hud').dataset.gun==='900')
  assert.ok(await p.evaluate(()=>matchMedia('(pointer: coarse)').matches&&innerWidth>innerHeight))
  await state('off')
  assert.ok(await p.isVisible(dpad))
  assert.deepEqual(await requests(),[],'no permission prompt on page load')

  // A permission prompt can leave the page visible but unfocused when the
  // answer arrives. Sensor samples in that interval cannot set a neutral.
  await sensor({answer:'defer'})
  await p.tap('#tiltQuick')
  await state('pending')
  await p.evaluate(()=>{
    Object.defineProperty(document,'hasFocus',{configurable:true,value:()=>false})
    window.dispatchEvent(new Event('blur'))
    window.tiltFixture.grant()
  })
  await sensor({stream:true,pitch:0,answer:'granted'})
  await sensor({pitch:25})
  await frames(12)
  assert.equal(await p.getAttribute('body','data-tilt'),'pending')
  assert.ok(await p.isVisible(dpad))
  await p.evaluate(()=>{
    delete document.hasFocus
    window.dispatchEvent(new Event('focus'))
    window.tiltFixture.emit()
  })
  await state('active')
  await frames(20)
  assert.ok(Math.abs(Number((await hud()).climbRate))<3,'background motion moved the aircraft')
  console.log('A deferred orientation grant waits for focus and calibrates the first foreground reading.')
  await p.waitForSelector(dpad,{state:'hidden'})
  await sensor({pitch:44})
  await climb()
  await p.tap('#tiltQuick')
  // Observe recentering before a restart can mask it. Allow inertia to settle.
  await p.waitForFunction(()=>Math.abs(Number(document.getElementById('hud').dataset.climbRate))<3)
  await frames(12)
  assert.ok(Math.abs(Number((await hud()).climbRate))<3,'recenter must cancel the held pull')
  assert.deepEqual(await requests(),[true],'recenter must not request permission again')

  await restart()
  // Screen orientation can change before the pilot finishes turning the phone.
  const during=await p.evaluate(selector=>{
    const mock=window.tiltFixture
    const angle=screen.orientation.angle===90?270:90
    Object.defineProperty(screen.orientation,'angle',{value:angle,configurable:true})
    screen.orientation.dispatchEvent(new Event('change'))
    mock.sample(30,angle===90?-35:35)
    mock.pitch=45
    mock.emit()
    return [document.body.dataset.tilt,document.querySelector(selector).getClientRects().length>0]
  },dpad)
  assert.deepEqual(during,['pending',true],'touch must remain available while turning the phone')
  await state('active')
  await frames(24)
  assert.ok(Math.abs(Number((await hud()).climbRate))<3,'the screen turn caused uncommanded pitch')
  await sensor({pitch:62})
  await climb()
  // Some browsers restore focus on visibilitychange without a window focus event.
  await p.evaluate(()=>{
    window.dispatchEvent(new Event('blur'))
    Object.defineProperty(document,'hidden',{value:true,configurable:true})
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await state('pending')
  await sensor({pitch:0})
  await p.evaluate(()=>{
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await state('active')
  await restart()
  await sensor({pitch:18})
  await climb()
  assert.deepEqual(await requests(),[true],'orientation changes or resume prompted again')
  console.log('Screen rotation, touch fallback while settling and visibility-only resume passed.')

  await settings()
  await sensor({pitch:0})
  await p.tap('#tiltCenter')
  const sensitivity=Number(await p.inputValue('#tiltSensitivity'))
  await p.locator('#tiltSensitivity').press('ArrowRight')
  assert.ok(Number(await p.inputValue('#tiltSensitivity'))>sensitivity)
  await p.tap('#tiltInvert')
  assert.ok(await p.isChecked('#tiltInvert'))
  await closeSettings()
  await restart()
  await sensor({pitch:-17})
  await climb()
  // Start a low pass with the same tilted device. It must become neutral.
  await restart('n')
  await frames(24)
  assert.ok(Math.abs(Number((await hud()).climbRate))<3,'old tilt leaked into low pass')
  await state('active')
  assert.deepEqual(await requests(),[true])
  await sensor({pitch:0})
  await restart()
  console.log('Virtual sensor opt-in, flight response, recenter and inverted pitch passed.')

  await settings()
  await p.tap('#tiltToggle')
  await state('off')
  await sensor({stream:false,answer:'denied'})
  await p.tap('#tiltToggle')
  await state('denied')
  await closeSettings()
  await p.waitForSelector(dpad)
  await sensor({answer:'granted'})
  await p.tap('#tiltQuick')
  await state('pending')
  await state('unavailable')
  await p.waitForSelector(dpad)
  assert.deepEqual(await requests(),[true,true,true])
  await sensor({stream:true,pitch:20})
  await restart()
  await state('unavailable')
  assert.ok(await p.isVisible(dpad),'late sensor readings must not re-enable motion controls')

  const cdp=await p.context().newCDPSession(p)
  async function hold(selectors,check){
    const touchPoints=await p.evaluate(selectors=>selectors.map((selector,id)=>{
      const button=document.querySelector(selector)
      const box=button.getBoundingClientRect()
      const x=box.left+box.width/2,y=box.top+box.height/2
      if(!button.contains(document.elementFromPoint(x,y)))throw new Error('Obstructed touch button '+selector)
      return {x,y,id:id+1}
    }),selectors)
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints})
    try{await check()}finally{
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
    }
  }
  await hold([dpad],climb)
  await restart()
  await p.keyboard.down('s')
  try{await climb()}finally{await p.keyboard.up('s')}
  console.log('Denied permission, missing feed, directional touch and keyboard fallback passed.')

  for(const move of ['left','right','cobra']){
    await restart()
    await p.tap('[data-stunt="'+move+'"]')
    await p.waitForFunction(move=>{
      const h=document.getElementById('hud').dataset
      if(move==='cobra')return h.maneuver==='cobra'&&Number(h.alpha)>8
      return h.maneuver==='roll'&&Number(h.turnAngle)*(move==='left'?1:-1)>15
    },move)
  }
  await restart()
  await hold(['[data-stunt="cobra"]'],()=>p.waitForFunction(
    ()=>document.getElementById('hud').dataset.maneuver==='loop'))
  await restart()
  const before=await hud()
  await hold(['#throttle','#gun'],()=>p.waitForFunction(before=>{
    const h=document.getElementById('hud').dataset
    return h.firing==='true'&&Number(h.gun)<Number(before.gun)&&Number(h.mach)>Number(before.mach)+.015
  },before))
  await p.waitForFunction(()=>document.getElementById('hud').dataset.firing==='false')
  const remaining=(await hud()).gun
  await frames(8)
  assert.equal((await hud()).gun,remaining,'released cannon kept firing')
  await sensor({pitch:0})
  await p.tap('#tiltQuick')
  await state('active')
  await p.tap('#tiltOff')
  await state('off')
  assert.ok(await p.isVisible(dpad))
  assert.deepEqual(errors,[])
  console.log('Both rolls, Cobra, loop, simultaneous boost + cannon and in-flight opt-out passed.')
}

async function main(){
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio',
    '--disable-background-timer-throttling','--disable-renderer-backgrounding']})
  let timer
  try{
    const page=await browser.newPage({locale:'en-US',viewport:{width:932,height:430},
      isMobile:true,hasTouch:true,deviceScaleFactor:1,serviceWorkers:'block'})
    const limit=new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(new Error('Touch player check timed out')),180000)
    })
    await Promise.race([run(page),limit])
  }finally{
    clearTimeout(timer)
    await browser.close()
  }
}
main().catch(error=>{console.error(error);process.exitCode=1})
