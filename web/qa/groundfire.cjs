'use strict'
// R08 follows a real terrain impact. Keep the stock camera and flight inputs.
// Only the loopback copy of replay.js gains a readback hook and a benchmark
// offset so we can also time the steady burn, after the impact has settled.
const fs=require('node:fs')
const path=require('node:path')
const hz=60
const usage='node web/qa/groundfire.cjs http://127.0.0.1:PORT/ OUT [stills|film|bench] [both|f22|su57] [auto|gl] [startTick] [lengthTicks] [stride]'

function patch(src){
  const hooks=[
    ['  function observe(){',`  let groundHit=null
  function observe(){
    if(!groundHit&&overlay.dataset.surface==='ground'){
      const hit=camera.state.impact
      groundHit={tick,time:rounded(tick/hz),panel:overlay.dataset.firstPanel,
        normalSpeed:overlay.dataset.normalSpeed,point:hit?.point?coords(hit.point):null}
    }`],
    ['  function snapshot(){',`  function snapshot(){
    const wreck=app.scene.getObjectByName('Impact • body')??app.scene.getObjectByName('Failing airframe')
    const wreckPose=wreck?{position:coords(wreck.position),rotation:coords(wreck.quaternion)}:null`],
    ['return {scene,jet,sky,seed,pass,tick,hz,','return {groundHit,wreckPose,fires:Number(d.fires||0),scene,jet,sky,seed,pass,tick,hz,'],
    ['    app.draw(0,cut)',`    app.draw(0,cut)
    if(window.f4grab)window.f4jpeg=app.renderer.domElement.toDataURL('image/jpeg',.975).split(',')[1]`],
    ['n>15||tick!==0','n>15||tick+toTick(n)>1200'],
    ['const samples=[],end=toTick(n)','const samples=[],offset=tick,end=offset+toTick(n)'],
    ['Math.min(end,1+Math.floor','Math.min(end,offset+1+Math.floor'],
    ['return {...timings(samples),ticks:tick,','return {...timings(samples),frameMs:samples.map(rounded),ticks:tick-offset,']
  ]
  for(const [a,b] of hooks){
    if(src.split(a).length!==2)throw Error('R08 replay hook not unique: '+a)
    src=src.replace(a,b)
  }
  return src
}

async function main(){
  const [base,out,mode='stills',jets='both',gpu='auto',begin,count,interval]=process.argv.slice(2)
  const url=new URL(base)
  const probe=mode==='stills',bench=mode==='bench'
  const start=Number(begin??(probe?0:120)),length=Number(count??(probe?900:480))
  const end=start+length,stride=Number(interval??(probe?30:bench?1:2))
  if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!url.port||!out||
     !['stills','film','bench'].includes(mode)||!['f22','su57','both'].includes(jets)||!['auto','gl'].includes(gpu)||
     ![start,length,stride].every(Number.isSafeInteger)||start<0||length<1||end>1200||stride<1||
     bench&&(length<30||length>900||stride!==1))throw Error(usage)
  const {chromium}=require('./chrome.cjs')
  fs.mkdirSync(out,{recursive:true})
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']})
  try{
    for(const jet of jets==='both'?['f22','su57']:[jets]){
      const page=await browser.newPage({viewport:{width:1280,height:720},deviceScaleFactor:1,serviceWorkers:'block'})
      const errors=[]
      page.on('pageerror',e=>errors.push(e.message))
      page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,400))})
      let patched=false
      await page.route('**/*',async route=>{
        const dest=new URL(route.request().url())
        if(dest.origin!==url.origin)return route.abort()
        if(!dest.pathname.endsWith('/src/replay.js'))return route.continue()
        const response=await route.fetch({maxRedirects:0})
        const body=patch(await response.text())
        patched=true
        await route.fulfill({response,body})
      })
      const uri=new URL(url)
      for(const [key,val] of Object.entries({qaFrame:'R08',jet,seed:1328,sky:0,hud:0,pass:'final',lighting:5}))uri.searchParams.set(key,val)
      if(gpu==='gl')uri.searchParams.set('gpu','gl')
      await page.goto(uri.href,{waitUntil:'domcontentloaded'})
      await page.waitForFunction(()=>{if(window.__qaError)throw Error(window.__qaError);return !!window.rainlineQA},null,{timeout:100000})
      if(!patched)throw Error('No replay module intercepted')
      const meta={url:uri.href,mode,jet,hz,start,length,stride,groundHit:null,samples:[],fires:[]}
      function record(snapshot,width,height,file){
        const {scene,tick,backend,lighting,sky,hud,state,camera,groundHit,wreckPose,fires}=snapshot
        if(scene!=='R08'||hud||width!==1280||height!==720||camera.tick!==tick)throw Error('Bad R08 frame '+tick)
        Object.assign(meta,{width,height,backend,lighting,sky,groundHit})
        meta.samples.push({tick,time:tick/hz,camera,state,wreck:wreckPose,file})
        meta.fires.push(fires)
      }
      if(bench){
        const {timing,snapshot}=await page.evaluate(async ([from,n])=>{
          const qa=window.rainlineQA
          if(from)await qa.seek(from/60)
          const timing=await qa.benchmark(n/60)
          return {timing,snapshot:qa.snapshot()}
        },[start,length])
        if(timing.ticks!==length||snapshot.tick!==end)throw Error('Incomplete benchmark')
        const {frameMs,...summary}=timing
        meta.timing=summary
        meta.frameMs=frameMs
        record(snapshot,timing.width,timing.height)
        console.log(jet,summary)
      }else{
        // Film uses [start,end). The stills probe also includes the end tick.
        for(let tick=start,index=0;tick<end||probe&&tick===end;tick+=stride,index++){
          const {jpeg,snapshot,width,height}=await page.evaluate(async t=>{
            window.f4grab=true
            window.f4jpeg=null
            const snapshot=await window.rainlineQA.seek(t/60,true)
            const {width,height}=document.querySelector('canvas')
            return {jpeg:window.f4jpeg,snapshot,width,height}
          },tick)
          if(!jpeg||snapshot.tick!==tick)throw Error('Missing frame '+tick)
          const file=jet+'-'+String(probe?tick:index).padStart(3,'0')+'.jpg'
          record(snapshot,width,height,file)
          fs.writeFileSync(path.join(out,file),Buffer.from(jpeg,'base64'))
          if(probe||index%30===0)console.log(jet,tick,meta.backend,snapshot.state.surface,snapshot.fires,'fires',snapshot.state.debris,'pieces')
        }
      }
      if(errors.length)throw Error(errors.join('\n'))
      fs.writeFileSync(path.join(out,jet+'-'+mode+'.json'),JSON.stringify(meta,null,2))
      console.log(jet,'impact',meta.groundHit)
      await page.close()
    }
  }finally{await browser.close()}
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1})
module.exports={patch}
