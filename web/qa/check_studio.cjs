// UI checks are separate from performance and pixel regression runs.
const {chromium}=require('./chrome.cjs')
const assert=require('node:assert/strict')
const {koStudio}=require('../public/src/ko-studio.js')
const root=new URL(process.argv[2]||'http://127.0.0.1:8787/')

async function check(browser){
  const page=await browser.newPage({viewport:{width:1350,height:800}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{
    if(m.type()==='error'||/GPUValidationError|invalid (bind group|command buffer)|error while parsing WGSL/i.test(m.text()))
      errors.push(m.text().slice(0,210))
  })
  page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())})
  page.on('websocket',()=>errors.push('Replay opened a socket'))
  const ready=()=>page.waitForFunction(()=>{
    if(window.__qaError)throw Error(window.__qaError)
    return window.__frameReady===true
  },null,{timeout:95000})
  const snap=()=>page.evaluate(()=>window.rainlineQA.snapshot())
  await page.goto(new URL('?studio&replay=R05&t=4.25&lang=en',root).href,{waitUntil:'domcontentloaded'})
  await ready()
  const original=await snap()
  assert.equal(original.tick,255)
  assert.equal(await page.locator('#runScene').textContent(),'Play')
  assert.equal(await page.inputValue('#studioLanguage'),'en')
  const highest=original.backend==='WebGPU'?5:3
  assert.equal(original.lighting,highest)
  for(const mode of ['wire','clay','material','final']){
    await page.click('[data-pass="'+mode+'"]')
    await ready()
    const next=await snap()
    assert.equal(next.pass,mode)
    assert.deepEqual(next.state,original.state)
    assert.deepEqual(next.camera,original.camera)
  }
  for(const [width,height] of [[390,820],[1350,800]]){
    await page.setViewportSize({width,height})
    await page.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth)
    for(const id of ['scenePick','lightPick','runScene','seekScene','measure','studioLanguage']){
      const box=await page.locator('#'+id).boundingBox()
      assert.ok(box&&box.x>=0&&box.y>=0&&box.x+box.width<=width+1&&box.y+box.height<=height+1,id)
    }
  }
  await page.selectOption('#studioLanguage','ko')
  await page.waitForURL(url=>url.searchParams.get('lang')==='ko')
  await page.waitForFunction(text=>document.getElementById('runScene')?.textContent===text,koStudio.Play)
  await ready()
  assert.equal(await page.inputValue('#studioLanguage'),'ko')
  assert.equal(await page.locator('#runScene').textContent(),koStudio.Play)
  assert.equal(new URL(await page.getAttribute('#preview iframe','src')).searchParams.get('lang'),'ko')
  assert.equal((await snap()).tick,original.tick)
  assert.deepEqual((await snap()).state,original.state)
  for(const stage of [0,highest]){
    await page.selectOption('#lightPick',String(stage))
    await page.waitForURL(url=>url.searchParams.get('lighting')===String(stage))
    await ready()
    const next=await snap()
    assert.equal(next.lighting,stage)
    assert.equal(next.tick,original.tick)
    assert.deepEqual(next.state,original.state)
    assert.deepEqual(next.camera,original.camera)
  }
  await page.click('#runScene')
  await page.waitForFunction(()=>window.rainlineQA.snapshot().tick>260)
  await page.click('#runScene')
  await ready()
  await page.evaluate(()=>window.rainlineQA.seek(1.25))
  assert.equal((await snap()).tick,75)
  const download=page.waitForEvent('download')
  await page.click('#exportTake')
  const recording=await download
  const bytes=[]
  for await(const chunk of await recording.createReadStream())bytes.push(chunk)
  await recording.delete()
  const data=JSON.parse(Buffer.concat(bytes))
  assert.equal(data.frames.length,76)
  assert.ok(data.events.some(e=>e.type==='press'))
  await page.click('#measure')
  await ready()
  const summary=await page.locator('#meter').innerText()
  assert.match(summary,/FPS.*P95/)
  assert.equal((await snap()).tick,300)
  await page.selectOption('#scenePick','R10')
  await page.waitForURL(url=>url.searchParams.get('replay')==='R10')
  await ready()
  const net=await snap()
  assert.ok(net.hud&&net.state.packets>0)
  assert.equal(new URL(page.url()).searchParams.get('lang'),'ko')
  assert.deepEqual(errors,[])
  console.log(original.backend,summary.split('　50 ms')[0],'· R10 packets',net.state.packets,'· Bilingual Studio OK')
}

;(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']})
  try{await check(browser)}finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1})
