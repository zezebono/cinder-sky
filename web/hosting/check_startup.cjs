// Run against check_duel.cjs --serve <packaged build> <port> with Chrome installed.
// node web/hosting/check_startup.cjs http://127.0.0.1:8787/ [rounds=1] [latencyMs=0] [thinkMs=0]
// For the Su-57 use the quoted URL 'http://127.0.0.1:8787/?match&jet=su57'.
// Nonzero latency uses Chrome's network emulation at 100 Mbit/s. Each pair
// opens a new temporary browser profile, then reuses its cache on a new page.
// Output is JSON Lines. Times are ms from navigation except launch (from
// the actual click). draw includes hidden warmup, scene requires a visible
// model frame and menu accepts a loaded aircraft preview. A warm revisit
// can still fetch assets that had not finished before the first flight.
// Measure the AI duel, so no network matchmaking or countdown is included.
const {chromium}=require('../qa/chrome.cjs')
const assert=require('node:assert/strict')
const url=new URL(process.argv[2]||'http://127.0.0.1:8787/')
assert.ok(['localhost','127.0.0.1'].includes(url.hostname)&&url.protocol==='http:')
const jet=url.searchParams.get('jet')??'f22'
if(url.searchParams.has('jet'))assert.ok(url.searchParams.has('match'),'Use ?match&jet=su57 to open the duel menu')
const rounds=Number(process.argv[3]??1),latency=Number(process.argv[4]??0),think=Number(process.argv[5]??0)
assert.ok(Number.isSafeInteger(rounds)&&rounds>0&&[latency,think].every(ms=>Number.isFinite(ms)&&ms>=0))

// Count the next frame opportunity after a draw to the visible swap chain.
// Waiting for a menu flag or a hidden spinner alone would miss GPU startup.
// A frame opportunity estimates presentation and is not a scan-out timestamp.
function observe(){
  const times=window.startTimes={}
  const mark=(name,t=performance.now())=>{times[name]??=Math.round(t)}
  const $=id=>document.getElementById(id)
  performance.setResourceTimingBufferSize(1000)
  const proto=GPUCanvasContext.prototype,get=proto.getCurrentTexture
  const visible=e=>e?.checkVisibility({opacityProperty:true,visibilityProperty:true})
  let rendered,scene,live
  proto.getCurrentTexture=function(){
    const t=get.call(this)
    if(this.canvas.id==='stage'){
      rendered=true
      const phase=document.body.dataset.match
      if(phase==='live')live=true
      if(phase==='ready'||live)scene=true
    }
    return t
  }
  addEventListener('click',e=>{
    if(e.target.closest('#commit'))mark('click',e.timeStamp)
  },true)
  function watch(){
    const phase=document.body?.dataset.match
    if(phase)mark(phase)
    if(rendered&&document.body.dataset.backend)mark('draw')
    const poster=$('startupPoster'),covered=visible($('load'))
    if(!times.poster&&poster?.naturalWidth&&visible(poster)&&!covered)mark('poster')
    if(!times.scene&&scene&&!covered&&!visible(poster)&&visible($('stage')))mark('scene')
    if(!times.menu&&phase==='ready'&&!covered){
      const b=$('commit'),r=b.getBoundingClientRect()
      const center=[r.left+r.width/2,r.top+r.height/2]
      if((times.poster||times.scene)&&!b.disabled&&visible(b)&&r.width&&r.height&&b.contains(document.elementFromPoint(...center))){
        mark('menu')
        times.point=center
      }
    }
    if(live&&phase==='live'&&visible($('hud'))&&$('hud').dataset.gun&&!covered&&!visible(poster)&&visible($('stage'))){
      mark('play')
      return
    }
    requestAnimationFrame(watch)
  }
  requestAnimationFrame(watch)
}

async function trial(ctx,cache,round){
  const page=await ctx.newPage(),errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  if(latency){
    const cdp=await ctx.newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions',{offline:false,latency,downloadThroughput:12500000,uploadThroughput:12500000})
  }
  await page.addInitScript(observe)
  try{
    await page.goto(url.href,{waitUntil:'commit',timeout:90000})
    await page.waitForFunction(()=>window.startTimes?.point,null,{timeout:60000})
    if(think)await page.waitForTimeout(think)
    const point=await page.evaluate(()=>window.startTimes.point)
    await page.mouse.click(...point)
    await page.waitForFunction(()=>window.startTimes.play,null,{timeout:60000})
    const sample=await page.evaluate(()=>{
      const t=window.startTimes
      const entries=performance.getEntriesByType('resource').filter(e=>e.responseEnd<=t.play)
      const nav=performance.getEntriesByType('navigation')[0]
      const assets=entries.filter(e=>e.transferSize&&e.name.includes('/assets/')).map(e=>[e.name.split('/').at(-1),Math.round(e.startTime),Math.round(e.responseEnd),Math.round(e.transferSize/1024)])
      return {version:document.querySelector('meta[name="cinder-sky-release"]').content,
        renderer:document.body.dataset.backend,jet:document.body.dataset.scene,
        menu:t.menu,poster:t.poster,draw:t.draw,scene:t.scene,click:t.click,launch:t.play-t.click,total:t.play,live:t.live,
        html:Math.round(nav.responseEnd),dom:Math.round(nav.domContentLoadedEventEnd),
        js:entries.filter(e=>e.name.endsWith('.js')).length,
        transferKiB:Math.round((nav.transferSize+entries.reduce((sum,e)=>sum+e.transferSize,0))/1024),assets}
    })
    assert.deepEqual(errors,[])
    assert.equal(sample.renderer,'WebGPU')
    assert.equal(sample.jet.split('-')[0],jet)
    assert.ok(sample.scene<=sample.total&&sample.menu<=sample.click&&sample.live>=sample.click)
    assert.ok(Number.isFinite(sample.launch)&&sample.launch>0)
    console.log(JSON.stringify({cache,round,latency,think,...sample}))
  }catch(error){
    console.error(await page.evaluate(()=>[document.body.dataset.match,window.startTimes,document.querySelector('#progress')?.textContent]),errors)
    throw error
  }finally{await page.close()}
}
async function run(){
  for(let i=1;i<=rounds;i++){
    const ctx=await chromium.launchPersistentContext('',{channel:'chrome',headless:true,locale:'en-US',deviceScaleFactor:1,serviceWorkers:'block',
      viewport:{width:1280,height:720},args:['--disable-background-networking','--disable-component-update','--mute-audio']})
    try{
      await trial(ctx,'cold',i)
      await trial(ctx,'warm',i)
    }finally{await ctx.close()}
  }
}
run().catch(error=>{console.error(error);process.exitCode=1})
