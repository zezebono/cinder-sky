'use strict'
// node web/qa/check_sdf_perf.cjs http://127.0.0.1:8893/ /tmp/run.json [repeats] [scene]
// The replay advances exactly one 1/60 s tick per rendered frame. A fence on
// every frame measures serialized simulation + rendering throughput. It
// includes queue synchronization and is independent of monitor refresh rate.
// Run sequentially on an idle machine. No screenshots or recording during timing.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {chromium}=require('./chrome.cjs')
const air=require('./airfire.cjs'),ground=require('./groundfire.cjs')
const cases=[
  ['turn','R05',0,90,240],
  ['damage','R10',1,0,300],
  ['sunset','R01',4,30,180],
  ['wreck','R08',0,90,360]
]

// Track the logical sizes of textures and non-staging buffers created by the
// page and not explicitly destroyed. No strong references to the GPU objects.
// The figures exclude browser-owned swapchains, pipelines, implicit copies,
// driver padding and physical residency. depth24plus is estimated at 4 B/px.
// Implicitly collected resources can remain in this estimate until page close.
function trackResources(){
  const sizes=new WeakMap(),volumes=new Map(),unknown=new Set()
  const totals={textureBytes:0,bufferBytes:0,textures:0,buffers:0}
  let peak=0
  function textureBytes(t){
    const f=t.format
    let bytes=/^depth32float-stencil8$/.test(f)?8:/^(depth|rgb10|rg11|rgb9)/.test(f)?4:
      /^(stencil8|r8)/.test(f)?1:/^(r16|rg8)/.test(f)?2:/^(r32|rg16|rgba8|bgra8)/.test(f)?4:
      /^(rg32|rgba16)/.test(f)?8:/^rgba32/.test(f)?16:0
    if(!bytes)unknown.add(f)
    let n=0
    for(let m=0;m<t.mipLevelCount;m++){
      const depth=t.dimension==='3d'?Math.max(1,t.depthOrArrayLayers>>m):t.depthOrArrayLayers
      n+=Math.max(1,t.width>>m)*Math.max(1,t.height>>m)*depth
    }
    return n*bytes*t.sampleCount
  }
  function hook(kind,method,prototype){
    const create=GPUDevice.prototype[method],destroy=prototype.destroy
    GPUDevice.prototype[method]=function(desc){
      const r=create.call(this,desc)
      if(kind==='buffer'&&r.usage&(GPUBufferUsage.MAP_READ|GPUBufferUsage.MAP_WRITE))return r
      const bytes=kind==='texture'?textureBytes(r):r.size
      const row={bytes}
      if(r.dimension==='3d'||/sdf|distance field/i.test(r.label)){
        row.detail={label:r.label,format:r.format,size:[r.width,r.height,r.depthOrArrayLayers],bytes}
        volumes.set(row,row.detail)
      }
      sizes.set(r,row)
      totals[kind+'Bytes']+=bytes
      totals[kind+'s']++
      peak=Math.max(peak,totals.textureBytes+totals.bufferBytes)
      return r
    }
    prototype.destroy=function(){
      const row=sizes.get(this)
      if(row){
        totals[kind+'Bytes']-=row.bytes
        totals[kind+'s']--
        volumes.delete(row)
        sizes.delete(this)
      }
      return destroy.call(this)
    }
  }
  hook('texture','createTexture',GPUTexture.prototype)
  hook('buffer','createBuffer',GPUBuffer.prototype)
  window.sdfMemory=()=>({...totals,totalBytes:totals.textureBytes+totals.bufferBytes,peakBytes:peak,
    volumes:[...volumes.values()],unknown:[...unknown]})
}

function perfHook(src){
  const key='return {snapshot,seek,setPass:display,benchmark,tape,'
  assert.equal(src.split(key).length,2)
  return src.replace(key,`return {snapshot,seek,setPass:display,benchmark,tape,
    async timed(count){
      const queue=app.renderer.backend.device.queue
      for(let i=0;i<12;i++){app.draw();await queue.onSubmittedWorkDone()}
      const start=window.sdfMemory()
      const samples=[]
      let last=performance.now()
      for(let i=0;i<count;i++){
        step(true)
        await queue.onSubmittedWorkDone()
        const now=performance.now()
        samples.push(now-last)
        last=now
      }
      return {start,end:window.sdfMemory(),sample:snapshot(),frameMs:samples.map(x=>+x.toFixed(3)),
        timing:{...timings(samples),maxMs:+Math.max(...samples).toFixed(2)}}
    },`)
}

async function trial(browser,root,jet,[name,scene,sky,offset,count],round){
  const page=await browser.newPage({viewport:{width:1280,height:720},deviceScaleFactor:1,serviceWorkers:'block'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,500))})
  try{
    await page.addInitScript(trackResources)
    await page.route('**/*',async route=>{
      const dest=new URL(route.request().url())
      if(dest.origin!==root.origin)return route.abort()
      const wreck=name==='damage'&&dest.pathname.endsWith('/src/wreck.js')
      if(!wreck&&!dest.pathname.endsWith('/src/replay.js'))return route.continue()
      const response=await route.fetch({maxRedirects:0})
      let body=await response.text()
      if(wreck){
        const anchor='if(watch&&subject)follow(subject,player,dt)'
        assert.ok(body.includes(anchor))
        body=body.replace(anchor,anchor+'\n    window.f3camera?.()')
      }else{
        if(name==='damage')body=air.patch(body)
        if(name==='wreck')body=ground.patch(body)
        body=perfHook(body)
      }
      return route.fulfill({response,body})
    })
    const uri=new URL(root)
    for(const [key,val] of Object.entries({qaFrame:scene,jet,seed:1328,sky,hud:0,pass:'final',lighting:5}))
      uri.searchParams.set(key,val)
    await page.goto(uri.href,{waitUntil:'domcontentloaded',timeout:90000})
    await page.waitForFunction(()=>{
      if(window.__qaError)throw Error(window.__qaError)
      return !!window.rainlineQA
    },null,{timeout:100000})
    const data=await page.evaluate(async([offset,count])=>{
      const qa=window.rainlineQA,stage=document.getElementById('stage')
      await qa.seek(offset/60)
      const result=await qa.timed(count)
      return {...result,dimensions:[stage.width,stage.height],release:document.querySelector('meta[name=cinder-sky-release]').content,
        hits:window.f3info?.hits,down:window.f3info?.down}
    },[offset,count])
    assert.deepEqual(errors,[])
    assert.deepEqual(data.end.unknown,[])
    assert.equal(data.sample.backend,'WebGPU')
    assert.equal(data.sample.tick,offset+count)
    assert.equal(data.sample.jet,jet)
    assert.deepEqual(data.dimensions,[1280,720])
    if(name==='damage')assert.ok(data.down&&data.hits.some(([weapon])=>weapon==='missile'))
    if(name==='wreck')assert.ok(data.sample.groundHit)
    return {round,name,scene,sky,jet,offset,count,...data}
  }finally{await page.close()}
}

async function run(){
  const [base,out,repeats='1',only]=process.argv.slice(2),root=new URL(base),n=Number(repeats)
  const selected=cases.filter(([name])=>!only||name===only)
  assert.ok(selected.length)
  assert.ok(root.protocol==='http:'&&root.hostname==='127.0.0.1'&&root.port&&out)
  assert.ok(Number.isInteger(n)&&n>=1&&n<=12)
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio','--disable-background-networking']})
  const log={browser:browser.version(),base,runs:[]}
  try{
    for(let round=1;round<=n;round++)for(const scenario of selected)for(const jet of ['f22','su57']){
      const row=await trial(browser,root,jet,scenario,round)
      log.runs.push(row)
      fs.writeFileSync(out,JSON.stringify(log)+'\n')
      console.log(round,jet,row.name,row.timing.fps,'fps',row.timing.p95Ms,'ms p95',
        (row.end.totalBytes/1048576).toFixed(2),'MiB at end of replay')
    }
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
