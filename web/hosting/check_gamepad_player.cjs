// Local browser smoke test. Only the Gamepad API is mocked. Exercise the
// real menu, renderer, flight, weapon controls and keyboard fallback.
const {chromium}=require('../qa/chrome.cjs')
const assert=require('node:assert/strict')
const {gamepad,focused,checkRing}=require('./pad_fixture.cjs')
const base=new URL(process.argv[2]||'http://127.0.0.1:8787/')
assert.ok(base.protocol==='http:'&&['localhost','127.0.0.1'].includes(base.hostname))

async function test(p){
  const errors=[]
  p.on('pageerror',error=>errors.push(error.message))
  const {input,hold,tap,navigate}=await gamepad(p,4)
  const phase=name=>p.waitForFunction(name=>document.body.dataset.match===name,name,{timeout:60000})
  const status=value=>p.waitForSelector('#padStatus[data-state='+value+']',{state:'attached'})
  const hud=()=>p.evaluate(()=>({...document.getElementById('hud').dataset}))
  const field=(key,value)=>p.waitForFunction(([k,v])=>document.getElementById('hud').dataset[k]===String(v),[key,value])
  async function restart(){
    await p.keyboard.press('l')
    await input() // Let the new flight sample neutral before a fresh button press.
  }
  async function firing(){
    const gun=Number((await hud()).gun)
    await p.waitForFunction(before=>{
      const h=document.getElementById('hud').dataset
      return h.firing==='true'&&Number(h.gun)<before
    },gun)
  }
  async function stopped(){
    await field('firing',false)
    const count=(await hud()).gun
    await input({},6)
    const after=await hud()
    assert.equal(after.firing,'false')
    assert.equal(after.gun,count,'released cannon must not consume ammunition')
  }

  await p.goto(new URL('?fly&jet=f22&lang=en',base).href,{waitUntil:'domcontentloaded'})
  await p.bringToFront()
  await p.waitForSelector('body[data-backend] #load[hidden]',{state:'attached',timeout:90000})
  await p.waitForFunction(()=>document.hasFocus())
  await status('connected')
  await field('gun',900)
  await stopped()
  await hold(4,0)
  // Disconnect after one sampled press, before the door can finish opening.
  await p.evaluate(()=>{
    window.padTest.pad.buttons[4]={pressed:true,value:1}
    window.padTest.unplug=true
  })
  await status('disconnected')
  await input({},24)
  assert.equal((await hud()).gun,'900','a disconnected controller fired a delayed shot')
  await input({connected:true,buttons:{4:0}})
  await status('connected')
  await p.keyboard.press('h')
  await p.waitForSelector('#guide[open]')
  if(!await p.locator('#padSettings').evaluate(el=>el.open))await p.click('#padSettings summary')
  for(const [selector,steps] of [['#padDeadzone',6],['#padSensitivity',5]]){
    await p.focus(selector)
    for(let i=0;i<steps;i++)await tap(15)
  }
  await p.focus('#padInvert')
  await tap(0)
  assert.ok(await p.isChecked('#padInvert'))
  assert.equal(await p.textContent('#padDeadzoneValue'),'18%')
  assert.equal(await p.textContent('#padSensitivityValue'),'1.25×')
  const kind=(await hud()).kind
  // Both edges arrive in one poll. Back must consume the remaining menu inputs.
  await input({buttons:{1:1,3:1}})
  await input({buttons:{1:0,3:0}})
  await p.waitForSelector('#guide',{state:'hidden'})
  await input()
  assert.equal((await hud()).kind,kind,'closing help changed the active weapon')
  const speed=Number((await hud()).mach)
  await input({axes:[0,-.15,0,0],buttons:{7:.9}})
  await p.waitForFunction(v=>Number(document.getElementById('hud').dataset.mach)>v+.015,speed)
  assert.ok(Math.abs(Number((await hud()).climbRate))<3,'drift inside the tuned deadzone')
  await input({axes:[0,-.88,0,0]})
  await p.waitForFunction(()=>Number(document.getElementById('hud').dataset.climbRate)>12)
  const fast=Number((await hud()).mach)
  await input({axes:[0,0,0,0],buttons:{6:.85}})
  await p.waitForFunction(v=>Number(document.getElementById('hud').dataset.mach)<v-.02,fast)
  await input({buttons:{6:0,7:0}})
  console.log('Live tuning, inverted pitch, deadzone, throttle and brake passed.')

  await hold(4)
  await firing()
  await p.evaluate(()=>window.dispatchEvent(new Event('blur')))
  await field('firing',false)
  await p.evaluate(()=>window.dispatchEvent(new Event('focus')))
  await stopped()
  await hold(4,0)
  await hold(4)
  await firing()
  await input({connected:false})
  await status('disconnected')
  await stopped()
  await p.keyboard.down('x')
  await firing()
  await p.keyboard.up('x')
  await stopped()
  await input({connected:true})
  await status('connected')
  await stopped()
  await hold(4,0)
  await hold(4)
  await firing()
  await hold(4,0)
  await stopped()
  // The browser can reuse an index before a frame observes the empty slot.
  await p.evaluate(()=>{
    const old=window.padTest.pad
    old.connected=false
    window.dispatchEvent(Object.assign(new Event('gamepaddisconnected'),{gamepad:old}))
    const next=window.padTest.pad=structuredClone(old)
    next.connected=true
    next.buttons[1]={pressed:true,value:1}
  })
  await input()
  assert.equal((await hud()).kind,kind,'replacement controller acted before neutral')
  await hold(1,0)
  await tap(1)
  assert.notEqual((await hud()).kind,kind,'replacement controller failed to rearm')
  await tap(1)
  console.log('Focus loss, disconnect, held reconnect and keyboard fallback passed.')

  await input({axes:[0,-1,0,0],buttons:{7:1}})
  await p.waitForFunction(()=>Number(document.getElementById('hud').dataset.climbRate)>12)
  await restart()
  const initialMach=Number((await hud()).mach)
  await input({},30)
  const fresh=await hud()
  assert.ok(Math.abs(Number(fresh.climbRate))<3,'held pitch crossed a restart')
  assert.ok(Number(fresh.mach)<initialMach+.01,'held boost crossed a restart')
  await input({axes:[0,0,0,0],buttons:{7:0}})
  for(const side of [-1,1]){
    await restart()
    await input({axes:[side,0,0,0],buttons:{3:1}})
    await input({axes:[0,0,0,0],buttons:{3:0}})
    await p.waitForFunction(sign=>{
      const d=document.getElementById('hud').dataset
      return d.maneuver==='roll'&&Number(d.turnAngle)*sign>15
    },-side)
    assert.equal((await hud()).kind,kind,'rolling must not switch missiles')
  }
  for(const loop of [false,true]){
    await restart()
    await hold(6)
    await input({buttons:{3:1}},1)
    await input({buttons:{3:0}},1)
    assert.equal((await hud()).maneuver,'idle','the first Y tap started a maneuver')
    await input({buttons:{3:1}},1)
    await input({buttons:{6:0,3:loop?1:0}})
    await field('maneuver',loop?'loop':'cobra')
    if(loop)await hold(3,0)
    else{
      await p.waitForFunction(()=>document.getElementById('hud').dataset.maneuver!=='cobra')
      assert.equal((await hud()).maneuver,'idle','short second tap started a loop')
    }
  }
  await restart()
  await tap(2)
  await p.waitForSelector('#flare[data-count="5"]',{state:'attached'})
  assert.equal((await hud()).gun,'900','X should release a flare without firing the cannon')
  console.log('Stick + Y rolls, L2 double Y Cobra, held loop and X flares passed.')

  const center=()=>p.waitForFunction(()=>{
    const d=document.getElementById('hud').dataset
    return Math.abs(Number(d.lookYaw))<2&&Math.abs(Number(d.lookPitch))<2
  })
  await restart()
  await input({axes:[0,0,1,0]})
  await p.waitForFunction(()=>Math.abs(Number(document.getElementById('hud').dataset.lookYaw))>170)
  await input({axes:[0,0,0,0]})
  await center()
  await p.keyboard.press('i')
  await p.waitForSelector('body.inside')
  await input({axes:[0,0,-1,0]})
  await p.waitForFunction(()=>Number(document.getElementById('hud').dataset.lookYaw)>130)
  await input({},10)
  assert.ok(Number((await hud()).lookYaw)<=136,'cockpit camera looked through the seat')
  await input({axes:[0,0,0,0]})
  await center()
  const cruise=Number((await hud()).mach)
  await p.keyboard.down('Shift')
  await p.keyboard.down('ArrowUp')
  await p.keyboard.down('ArrowRight')
  await p.waitForFunction(()=>{
    const d=document.getElementById('hud').dataset
    return Number(d.lookYaw)<-40&&Number(d.lookPitch)>8
  })
  await input({},15)
  const looking=await hud()
  assert.ok(Math.abs(Number(looking.climbRate))<3,'looking up pitched the aircraft')
  assert.ok(Number(looking.mach)<cruise+.01,'Shift + arrows applied boost')
  assert.equal(looking.maneuver,'idle')
  await p.keyboard.up('ArrowRight')
  await p.keyboard.up('ArrowUp')
  await p.keyboard.up('Shift')
  await center()
  await tap(8)
  await p.waitForSelector('body:not(.inside)')
  await restart()
  console.log('Rear view, cockpit yaw limit, keyboard look and automatic centering passed.')

  // Interrupt a keyboard Cobra and change sources before the next frame.
  // The new pull must not extend the previous key into a loop.
  await p.evaluate(()=>{
    const key=(code,type='keydown')=>window.dispatchEvent(new KeyboardEvent(type,{code}))
    key('KeyE');key('KeyS');key('KeyS','keyup');key('KeyS')
    window.dispatchEvent(new Event('blur'))
    window.dispatchEvent(new Event('focus'))
    key('ArrowUp')
  })
  await field('maneuver','cobra')
  await p.waitForFunction(()=>document.getElementById('hud').dataset.maneuver!=='cobra')
  assert.equal((await hud()).maneuver,'idle','interrupted Cobra turned into a loop')
  await p.keyboard.up('ArrowUp')
  await restart()

  await p.keyboard.press('9')
  await phase('ready')
  await p.waitForSelector('#padHint')
  await p.click('#publicMode')
  for(const other of [1,9]){
    await p.focus('#browseRooms')
    await input({buttons:{0:1,[other]:1}})
    await input({buttons:{0:0,[other]:0}})
    assert.ok(await p.isVisible('#roomForm'),'opening rooms also dismissed the panel')
    assert.equal(await p.locator('#roomForm [aria-invalid=true]').count(),0,'opening rooms also submitted the form')
    if(other===1)await tap(1)
  }
  await input({buttons:{1:1,3:1}})
  await input({buttons:{1:0,3:0}})
  await p.waitForSelector('#rooms',{state:'hidden'})
  await p.waitForFunction(()=>!document.getElementById('switch').disabled)
  assert.match(await p.getAttribute('body','data-scene'),/^f22-/,'closing rooms changed the aircraft')
  await p.click('#soloMode')
  await input()
  await tap(15)
  const selection=()=>p.evaluate(()=>document.activeElement?.id)
  const first=await selection()
  await tap(15)
  assert.notEqual(await selection(),first,'D-pad moves menu focus')
  assert.equal(await p.getAttribute('#soloMode','aria-pressed'),'true')
  await tap(3)
  await p.waitForFunction(()=>document.body.dataset.scene.startsWith('su57-')&&!document.getElementById('switch').disabled)
  await tap(9)
  await phase('live')
  await field('kind','medium')
  await tap(1)
  await field('kind','short')
  await tap(5)
  assert.equal((await hud()).stock,'120','an unlocked missile must stay in the bay')
  assert.equal(await p.getAttribute('body','data-bay'),'idle')
  await tap(1)
  await field('kind','medium')
  const scene=await p.getAttribute('body','data-scene')
  await tap(8)
  assert.notEqual(await p.getAttribute('body','data-scene'),scene)
  for(let i=0;i<4&&await p.getAttribute('body','data-scene')!==scene;i++)await tap(8)
  await field('tracking','locked')
  await tap(5)
  await field('medium',79)
  await tap(9)
  await phase('paused')
  await navigate('#swapJet')
  await tap(0)
  await phase('live')
  await field('medium',80)
  await tap(9)
  await phase('paused')
  await navigate('#leaveMatch')
  await tap(0)
  await p.waitForSelector('#panel')
  assert.deepEqual(errors,[])
  console.log('Menu navigation, jet switch, duel launch, camera, weapon change and locked missile passed.')
}

async function hangar(p){
  const errors=[]
  p.on('pageerror',error=>errors.push(error.message))
  const {input,tap,navigate}=await gamepad(p)
  async function open(query){
    await p.goto(new URL(query,base).href,{waitUntil:'domcontentloaded'})
    await p.waitForSelector('body[data-backend] #load[hidden]',{state:'attached',timeout:90000})
    await input()
  }
  await open('?match&lang=ko')
  await navigate('#padHelp')
  await tap(0)
  await p.waitForSelector('#guide.padOnly[open] #padSettings[open]')
  const map=await p.innerText('#padSettings')
  for(const action of ['코브라','후방 루프','기총','미사일 발사','다시 비행'])assert.ok(map.includes(action),action)
  await tap(1)
  await p.waitForSelector('#guide',{state:'hidden'})
  await navigate('#leaveMatch')
  await tap(0)
  await p.waitForSelector('#panel')
  await navigate('#help')
  await tap(0)
  await p.waitForSelector('#guide[open]')
  await navigate('#padSettings summary')
  if(!await p.locator('#padSettings').evaluate(el=>el.open))await tap(0)
  assert.match(await p.innerText('#padSettings'),/코브라/)
  await tap(1)
  await p.waitForSelector('#guide',{state:'hidden'})
  await input()
  await navigate('#fly')
  await tap(0)
  await p.waitForSelector('#hud')
  await tap(13)
  assert.ok(await focused(p,'#hudMenu'),'D-pad should reach the flight menu')
  await checkRing(p)
  await tap(0)
  await p.waitForSelector('#hudMenu[aria-expanded=true]')
  await navigate('#padHelp')
  await tap(0)
  await p.waitForSelector('#guide.padOnly[open] #padSettings[open]')
  await tap(10)
  await p.waitForSelector('#guide',{state:'hidden'})
  await tap(10)
  await p.waitForSelector('#guide.padOnly[open]')
  await tap(1)
  await p.waitForSelector('#guide',{state:'hidden'})
  assert.equal(await p.getAttribute('#hud','data-kind'),'medium','closing the overlay switched weapons')
  await tap(9)
  await p.waitForSelector('#panel')
  await tap(9)
  await p.waitForSelector('body[data-match=ready]')

  await open('?lake&lang=ko')
  await input({axes:[0,-1,0,0]})
  await p.waitForSelector('#restart')
  await input({axes:[0,0,0,0]})
  assert.equal(await p.getAttribute('#hud','data-impact'),'water')
  await tap(0)
  await p.waitForSelector('#restart',{state:'hidden'})
  assert.ok(await p.isVisible('#hud'))
  assert.equal(await p.getAttribute('#hud','data-impact'),'none')
  assert.equal(await p.getAttribute('#hud','data-kind'),'medium')
  assert.deepEqual(errors,[])
  console.log('Controller-only hangar, Korean controls, free flight and crash retry passed.')
}

async function run(){
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio',
    '--disable-background-timer-throttling','--disable-renderer-backgrounding']})
  try{
    const page=await browser.newPage({locale:'en-US',viewport:{width:1280,height:720}})
    await test(page)
    await page.close()
    await hangar(await browser.newPage({locale:'ko-KR',viewport:{width:1280,height:720}}))
  }finally{
    await browser.close()
  }
}
run().catch(error=>{console.error(error);process.exitCode=1})
