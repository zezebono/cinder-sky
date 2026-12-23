// Inspect the browser calls on the actual contact frames. No GPU fences,
// driver cache assumptions or frame time thresholds are needed.
const assert=require('node:assert/strict')
const {chromium}=require('./chrome.cjs')
const root=new URL(process.argv[2]||'http://127.0.0.1:8787/')
assert.ok(root.protocol==='http:'&&['127.0.0.1','localhost'].includes(root.hostname))

function countPrograms(){
  const counts=window.programCounts={'WebGL 2':0,WebGPU:0}
  function observe(proto,name,backend){
    const method=proto?.[name]
    if(!method)return
    proto[name]=function(...args){
      counts[backend]++
      return method.apply(this,args)
    }
  }
  observe(window.WebGL2RenderingContext?.prototype,'linkProgram','WebGL 2')
  observe(window.GPUDevice?.prototype,'createRenderPipeline','WebGPU')
  observe(window.GPUDevice?.prototype,'createRenderPipelineAsync','WebGPU')
}

async function check(browser,gpu,scene,jet,hit){
  const page=await browser.newPage({viewport:{width:1280,height:720},serviceWorkers:'block'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{
    if(m.type()==='error'||/GPUValidationError|Material warmup/i.test(m.text()))errors.push(m.text().slice(0,180))
  })
  try{
    await page.addInitScript(countPrograms)
    await page.goto(new URL('?replay='+scene+'&jet='+jet+'&seed=1328&t=0&gpu='+gpu,root).href,
      {waitUntil:'domcontentloaded'})
    await page.waitForFunction(()=>{
      if(window.__qaError)throw Error(window.__qaError)
      return window.__frameReady&&window.rainlineQA&&document.getElementById('load').hidden
    },null,{timeout:60000})
    const result=await page.evaluate(async({scene,hit})=>{
      const player=window.frames[0]
      const api=player.rainlineQA
      const {backend}=api.snapshot()
      const count=()=>player.programCounts[backend]
      const prepared=count(),contacts=[]
      // Play all preceding frames. Jumping directly to the first hit can
      // skip first use of unrelated effects and asynchronous startup work.
      let frame=0
      for(const tick of scene==='R08'?[hit,156]:[hit]){
        while(frame<tick-1)await api.seek(++frame/60,true)
        // These single-tick seeks submit the draw before yielding. Stop
        // counting before unrelated async warmups can resume.
        const before=count()
        const pending=api.seek(++frame/60,true)
        const created=count()-before
        if(api.snapshot().tick!==tick)throw Error('Contact seek yielded before the target tick')
        const state=await pending
        contacts.push({tick,created,
          hit:state.events.some(e=>e.tick===tick&&e.type==='cue'&&e.value==='hit'),
          ground:state.events.some(e=>e.tick===tick&&e.type==='impact'&&e.value==='ground')})
      }
      return {backend,prepared,contacts}
    },{scene,hit})
    assert.deepEqual(errors,[])
    const {backend,prepared,contacts}=result
    if(gpu==='gl')assert.equal(backend,'WebGL 2')
    assert.ok(prepared>0,'Pipeline instrumentation did not see any programs')
    for(const c of contacts){
      const label=[backend,scene,jet,'tick',c.tick].join(' ')
      assert.ok(c.tick===hit?c.hit:c.ground,label+' missed the expected contact')
      assert.equal(c.created,0,label+' compiled a new pipeline on contact')
      console.log(label,'passed')
    }
    return backend
  }finally{await page.close()}
}

async function main(){
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']})
  try{
    for(const [scene,jet,tick] of [['R08','f22',88],['R08','su57',102],['R09','su57',230]]){
      const backend=await check(browser,'auto',scene,jet,tick)
      if(backend==='WebGPU')await check(browser,'gl',scene,jet,tick)
      else console.log('WebGPU unavailable, checked WebGL 2 only.')
    }
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
