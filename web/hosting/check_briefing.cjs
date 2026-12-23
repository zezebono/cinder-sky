// Exercise the hosted briefing with the real flight bundle deliberately stalled.
// Run against a local packaged build prepared with esbuild and check_duel.cjs --serve.
const {chromium}=require('../qa/chrome.cjs')
const assert=require('node:assert/strict')
const root=new URL(process.argv[2]||'http://127.0.0.1:8787/')
assert.ok(root.protocol==='http:'&&['127.0.0.1','localhost'].includes(root.hostname))

async function check(browser,keyboard){
  const page=await browser.newPage({locale:keyboard?'en-US':'ko-KR',viewport:{width:1280,height:720},
    serviceWorkers:'block',deviceScaleFactor:1})
  const errors=[],sockets=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('websocket',s=>sockets.push(new URL(s.url()).pathname))
  const first=keyboard?'f22':'su57',selected=keyboard?'su57':'f22'
  const lang=keyboard?'ko':'en',url=new URL(keyboard?'/':'/?match&jet=su57',root)
  const phase=expected=>page.waitForFunction(value=>document.body.dataset.match===value,expected)
  const pressed=async selector=>assert.equal(await page.getAttribute(selector,'aria-pressed'),'true',selector)
  const preview=jet=>page.waitForFunction(id=>{
    const image=document.getElementById('startupPoster')
    return image?.naturalWidth>0&&!image.hidden&&image.currentSrc.endsWith('/brief-'+id+'.webp')
  },jet)
  let release
  const gate=new Promise(resolve=>{release=resolve})
  await page.route('**/src/launch.js',async route=>{
    await gate
    await route.continue()
  })
  // A failed initial preview must not block changing aircraft or starting a flight.
  if(!keyboard)await page.route('**/brief-su57.webp',route=>route.abort())
  try{
    await Promise.all([
      page.waitForRequest('**/src/launch.js'),
      page.goto(url.href,{waitUntil:'commit'})
    ])
    await phase('ready')
    await page.waitForSelector('#commit:enabled')
    assert.ok(await page.isHidden('#load'))
    if(keyboard)await preview(first)
    else await page.waitForSelector('#startupPoster[hidden]',{state:'attached'})
    await pressed('#soloMode')
    assert.equal(await page.getAttribute('html','lang'),keyboard?'en':'ko')
    await page.click('#language')
    assert.equal(await page.getAttribute('html','lang'),lang)
    assert.equal(await page.textContent('#commit span'),keyboard?'교전 시작':'Start Duel')
    await page.keyboard.press('g')
    await preview(selected)
    assert.ok((await page.textContent('#outcome')).startsWith(keyboard?'Su-57':'F-22'))
    await page.click('#publicMode')
    await pressed('#publicMode')
    await page.click('#teamSizes [data-size="3"]')
    await pressed('#teamSizes [data-size="3"]')
    await page.click('#browseRooms')
    await phase('loading')
    await page.click('#leaveMatch')
    await phase('ready')
    await pressed('#teamSizes [data-size="3"]')
    await page.click('#onlineMode')
    await pressed('#onlineMode')
    assert.ok(await page.isHidden('#teamSizes'))
    await page.click('#commit')
    await phase('loading')
    await page.keyboard.press('Escape')
    await phase('ready')
    await pressed('#onlineMode')
    await page.click('#soloMode')
    await pressed('#soloMode')
    if(keyboard){
      // Move focus off the last mode button so Enter is the global shortcut.
      await page.mouse.click(640,260)
      await page.keyboard.press('Enter')
    }else await page.click('#commit')
    await phase('loading')
    assert.ok(await page.isDisabled('#commit'))
    assert.equal(await page.getAttribute('body','data-backend'),null)
    assert.deepEqual(sockets,[])
    release()
    await phase('live')
    await page.waitForFunction(()=>{
      const hud=document.getElementById('hud')
      return document.body.dataset.backend&&!document.body.hasAttribute('data-preview')&&
        !document.getElementById('startupPoster')&&document.getElementById('load').hidden&&
        hud.dataset.gun&&hud.checkVisibility()&&document.getElementById('stage').checkVisibility()
    },null,{timeout:60000})
    const backend=await page.getAttribute('body','data-backend')
    assert.ok(['WebGPU','WebGL 2'].includes(backend))
    assert.equal((await page.getAttribute('body','data-scene')).split('-')[0],selected)
    assert.equal(await page.getAttribute('html','lang'),lang)
    assert.ok(await page.isHidden('#rooms'))
    assert.equal(await page.getAttribute('#hud','data-kind'),'medium')
    await page.keyboard.press('q')
    await page.waitForSelector('#hud[data-kind="short"]')
    await page.keyboard.down('s')
    await page.waitForFunction(()=>Number(document.getElementById('hud').dataset.climbRate)>10)
    await page.keyboard.up('s')
    await phase('live')
    assert.deepEqual(sockets,[],'a cancelled online action connected')
    assert.deepEqual(errors,[])
    console.log(selected,lang,backend,keyboard?'Enter':'missing preview + click',
      'passed delayed briefing, cancellation, live weapons and pitch.')
  }finally{
    release()
    await page.close()
  }
}
async function run(){
  const browser=await chromium.launch({channel:'chrome',headless:true,
    args:['--mute-audio','--disable-background-networking','--disable-component-update']})
  try{await check(browser,true);await check(browser,false)}
  finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
