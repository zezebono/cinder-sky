// Chromium reports face buttons by position. The Switch Pro labels in
// bottom, right, left, top order are B, A, Y, X.
const assert=require('node:assert/strict')
const {chromium}=require('../qa/chrome.cjs')
const {gamepad}=require('./pad_fixture.cjs')
const base=new URL(process.argv[2]||'http://127.0.0.1:8787/')
assert.ok(base.protocol==='http:'&&['localhost','127.0.0.1'].includes(base.hostname))

async function test(p){
  const errors=[]
  p.on('pageerror',error=>errors.push(error.message))
  const {input,hold,tap,navigate}=await gamepad(p)
  const [B,A,Y,X,L,R,ZL,ZR]=[0,1,2,3,4,5,6,7]
  const attached=selector=>p.waitForSelector(selector,{state:'attached',timeout:10000})
  const field=key=>p.getAttribute('#hud','data-'+key)
  async function badges(expected){
    const labels=await p.evaluate(()=>['gun','flare','kind','launch'].map(id=>
      document.querySelector('#'+id+' kbd').textContent.trim()))
    assert.deepEqual(labels,expected)
  }
  await p.goto(new URL('?match&lang=ko',base).href,{waitUntil:'domcontentloaded'})
  await p.bringToFront()
  await p.waitForSelector('body[data-backend] #load[hidden]',{state:'attached',timeout:90000})
  await input({connected:false})
  await p.evaluate(()=>{
    window.padTest.pad={...window.padTest.pad,id:'Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)'}
  })
  await input({connected:true})
  await attached('body[data-gamepad=connected][data-pad-layout=switch]')
  await tap(10)
  await p.waitForSelector('#guide.padOnly[open]')
  assert.equal(await p.inputValue('#padLayout'),'auto')
  for(const mode of ['standard','switch','auto']){
    await p.selectOption('#padLayout',mode)
    await input()
    assert.equal(await p.getAttribute('body','data-pad-layout'),mode==='standard'?'standard':'switch')
  }
  await tap(B)
  await p.waitForSelector('#guide',{state:'hidden'})
  await tap(B)
  await p.waitForSelector('#panel')

  for(const jet of ['f22','su57']){
    if(jet==='su57'){
      await tap(9)
      await p.waitForSelector('#panel')
      await tap(Y)
    }
    await p.waitForSelector('body[data-scene^="'+jet+'-"] #switch:enabled',{timeout:60000})
    await navigate('#fly')
    await tap(A)
    await p.waitForSelector('#hud')
    await badges(['L','X','B','R'])
    await tap(X)
    await attached('#flare[data-count="5"]')
    assert.equal(await field('gun'),'900')
    assert.equal(await field('maneuver'),'idle')
    await hold(L)
    await p.waitForFunction(()=>Number(document.getElementById('hud').dataset.gun)<900)
    await hold(L,0)
    await attached('#hud[data-firing=false]')
    await tap(B)
    assert.equal(await field('kind'),'short')
    await tap(B)
    await tap(R)
    await attached('#hud[data-medium="79"]')
    console.log(jet+' Switch Pro menu, badges, X flares, L cannon, B selection and R missile passed.')
  }

  async function restart(){
    await p.keyboard.press('l')
    await input()
  }
  await restart()
  const speed=Number(await field('mach'))
  await hold(ZR)
  await p.waitForFunction(v=>Number(document.getElementById('hud').dataset.mach)>v+.015,speed)
  await hold(ZR,0)
  await input({axes:[-1,0,0,0],buttons:{[Y]:1}})
  await input({axes:[0,0,0,0],buttons:{[Y]:0}})
  await attached('#hud[data-maneuver=roll]')
  await restart()
  await hold(ZL)
  for(const value of [1,0,1,0])await input({buttons:{[Y]:value}},1)
  await attached('#hud[data-maneuver=cobra]')
  await hold(ZL,0)

  await restart()
  await tap(10)
  await p.click('#padProbe')
  for(const button of [A,B,Y,X]){
    await hold(button)
    assert.ok(await p.isVisible('#guide'),'input check leaked a menu command')
    if(button===X)assert.match(await p.innerText('#padReadout'),/X.*플레어/)
    await hold(button,0)
  }
  await p.click('#padProbe')
  await tap(B)
  await p.waitForSelector('#guide',{state:'hidden'})
  await input({connected:false})
  await badges(['X','Z','Q','J'])
  assert.equal(await field('gun'),'900')
  assert.equal(await field('kind'),'medium')
  assert.equal(await p.getAttribute('#flare','data-count'),'6')
  assert.deepEqual(errors,[])
  console.log('Switch Pro automatic layout, overrides, triggers, Y gestures, input check and keyboard fallback passed.')
}

async function run(){
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio',
    '--disable-background-timer-throttling','--disable-renderer-backgrounding']})
  try{
    await test(await browser.newPage({locale:'ko-KR',viewport:{width:1280,height:720}}))
  }finally{await browser.close()}
}
run().catch(error=>{console.error(error);process.exitCode=1})
