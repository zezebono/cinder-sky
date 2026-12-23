// Render projectiles and countermeasures at known foreground distances. The
// terrain pass writes distance into alpha separately from aircraft depth.
const assert=require('node:assert/strict')
const {chromium}=require('./chrome.cjs')
const root=new URL(process.argv[2]||'http://127.0.0.1:8787/')
assert.ok(root.protocol==='http:'&&['127.0.0.1','localhost'].includes(root.hostname))

async function test(browser,gl){
  const page=await browser.newPage({viewport:{width:640,height:360},serviceWorkers:'block'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,180))})
  try{
    await page.route('**/src/main.js',r=>r.fulfill({contentType:'text/javascript',body:''}))
    await page.goto(new URL('?fly',root).href,{waitUntil:'domcontentloaded'})
    const result=await page.evaluate(async gl=>{
      const T=await import('three')
      const {createNetArt}=await import(new URL('./src/netFlight.js',document.baseURI))
      const {createStreak}=await import(new URL('./src/streak.js',document.baseURI))
      const {createDecoyArt}=await import(new URL('./src/decoyArt.js',document.baseURI))
      const {createCelebration}=await import(new URL('./src/celebration.js',document.baseURI))
      const renderer=new T.WebGPURenderer({forceWebGL:gl,antialias:true})
      await renderer.init()
      renderer.setSize(640,360)
      const canvas=document.createElement('canvas')
      canvas.width=640
      canvas.height=360
      const ctx=canvas.getContext('2d',{willReadFrequently:true})
      const scene=new T.Scene(),camera=new T.PerspectiveCamera(20,640/360,.1,1000)
      scene.background=new T.Color(0)
      const left=T.TSL.uniform(1),right=T.TSL.uniform(1)
      const depth=T.TSL.screenUV.x.lessThan(.5).select(left,right)
      const art=createNetArt(scene,camera,()=>{},()=>0,depth)
      const pilot={east:0,south:0,altitude:300,motion:new T.Vector3()}
      const partner=new T.Group(),ui={hold:0,count:0}
      const step=(events=[])=>art.update(1/60,pilot,partner,events,ui,()=>{})
      const guns=[{p:[-6,300,-50],v:[0,0,-800]},{p:[17,300,-160],v:[0,0,-800]}]
      art.update(.01,pilot,partner,[{type:'pose',guns}],ui,()=>{})
      function pixels(metres,other=metres){
        left.value=metres/100000
        right.value=other/100000
        renderer.render(scene,camera)
        ctx.drawImage(renderer.domElement,0,0)
        const data=ctx.getImageData(0,0,640,360).data
        const sides=[0,0]
        for(let i=0;i<data.length;i+=4)if(data[i])sides[(i/4)%640<320?0:1]++
        return sides
      }
      const backend=renderer.backend.isWebGPUBackend?'WebGPU':'WebGL 2'
      const frames=[500,100,20,500].map(m=>pixels(m))
      const count=scene.getObjectByName('Remote gunfire').count
      const samples={}
      function sample(name){samples[name]=[pixels(500),pixels(500,20),pixels(20),pixels(500)]}
      art.reset()
      scene.add(new T.AmbientLight(0xffffff,2))
      step([{type:'launch',missile:{p:[-10,300,-100],v:[100,0,0],seeking:true}}])
      for(let i=1;i<12;i++)step()
      sample('inbound')
      const tracking=ui.active&&ui.seeking&&ui.count===1
      step([{type:'intercept',status:'passed'}])
      sample('inboundSmoke')
      art.reset()
      const streak=createStreak(scene,camera,depth)
      for(let x=-12;x<=12;x++)streak.draw(new T.Vector3(x,0,-100),1/60)
      sample('outbound')
      streak.fade(.08)
      sample('outboundSmoke')
      streak.clear()
      partner.position.set(0,0,-100)
      step([{type:'flare',offset:[0,0,0]}])
      for(let i=1;i<12;i++)step()
      sample('flares')
      const live=art.stars.some(Boolean)
      art.reset()
      const fan=createDecoyArt(scene,camera,depth)
      fan.start(partner.position)
      fan.step(.18,pilot.motion)
      sample('aiFlares')
      fan.clear()
      const pop=createCelebration(scene,camera,depth)
      pop.start(partner.position,.46,{worldSpace:true})
      pop.step(.08,pilot.motion)
      sample('intercept')
      pop.step(1.1,pilot.motion)
      sample('interceptSmoke')
      pop.step(2,pilot.motion)
      const expired=pixels(500)
      renderer.dispose()
      return {backend,count,frames,samples,tracking,live,expired}
    },gl)
    assert.deepEqual(errors,[])
    assert.equal(result.backend,gl?'WebGL 2':'WebGPU')
    const [clear,between,hidden,again]=result.frames
    console.log(result.backend,result.frames,JSON.stringify(result.samples))
    assert.ok(clear.every(x=>x>0))
    assert.deepEqual(between,[clear[0],0])
    assert.deepEqual(hidden,[0,0])
    assert.deepEqual(again,clear)
    assert.equal(result.count,2)
    assert.ok(result.tracking&&result.live)
    assert.deepEqual(result.expired,[0,0])
    for(const [name,[open,partial,blocked,restored]] of Object.entries(result.samples)){
      assert.ok(open.every(x=>x>0),name)
      assert.deepEqual(partial,[open[0],0],name)
      assert.deepEqual(blocked,[0,0],name)
      assert.deepEqual(restored,open,name)
    }
  }finally{await page.close()}
}
;(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']})
  try{for(const gl of [false,true])await test(browser,gl)}
  finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1})
