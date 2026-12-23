// Local Chrome clients and a real Worker. Stall delivery without changing
// the order, contents or recipients of the game's WebSocket messages.
const {chromium}=require('../qa/chrome.cjs')
const assert=require('node:assert/strict')
const base=new URL(process.argv[2]||'http://127.0.0.1:8787/')
assert.ok(base.protocol==='http:'&&['localhost','127.0.0.1'].includes(base.hostname))
const errors=[]
function delayDelivery(){
  const queue=[],cues=[]
  let next
  window.addEventListener('rainline:cue',e=>cues.push(e.detail))
  window.delivery={
    cues,shots:0,
    hide(hidden){
      if(hidden){
        cues.length=0
        Object.defineProperty(document,'hidden',{configurable:true,value:true})
      }else delete document.hidden
      document.dispatchEvent(new Event('visibilitychange'))
      const {tracking,gap}=document.querySelector('#hud').dataset
      return {tracking,gap}
    },
    hold(type){next=type},
    get blocked(){return queue.length>0},
    release(){next=null;for(const run of queue.splice(0))run()}
  }
  window.WebSocket=class extends WebSocket{
    set onmessage(fn){
      super.onmessage=event=>{
        const message=JSON.parse(event.data)
        if(document.hidden&&message.data?.guns?.length)window.delivery.shots++
        if(queue.length||next===message.type)queue.push(()=>fn(event))
        else fn(event)
      }
    }
  }
}
const phase=(p,value)=>p.waitForFunction(v=>document.body.dataset.match===v,value)
const ready=p=>p.waitForSelector('#roomReady:enabled')
const locked=p=>p.waitForFunction(()=>document.querySelector('#hud').dataset.tracking==='locked')
const hold=(p,type)=>p.evaluate(t=>window.delivery.hold(t),type)
const blocked=p=>p.waitForFunction(()=>window.delivery.blocked)
const release=p=>p.evaluate(()=>window.delivery.release())

async function enter(browser,locale,sky){
  const p=await browser.newPage({locale,viewport:{width:880,height:540},serviceWorkers:'block'})
  p.on('pageerror',e=>errors.push(e.message))
  await p.addInitScript(delayDelivery)
  await p.goto(new URL('?match&recordCues&jet=f22&sky='+sky,base).href,{waitUntil:'domcontentloaded'})
  await p.waitForSelector('#load',{state:'hidden',timeout:60000})
  await phase(p,'ready')
  await p.click('#publicMode')
  return p
}
async function create(p,name){
  await p.click('#browseRooms')
  await p.fill('#roomName',name)
  await p.click('#roomCreate')
  await ready(p)
}
async function stallAsset(p,url,begin,whileWaiting){
  let release
  const gate=new Promise(resolve=>{release=resolve})
  await p.route(url,async r=>{await gate;await r.continue()})
  const requested=p.waitForRequest(url)
  await begin()
  const request=await requested
  try{await whileWaiting()}finally{release()}
  assert.ok((await request.response()).ok())
  await p.unroute(url)
}
async function cancelledLoad(p,asset,jet){
  await create(p,'Preparing')
  if(jet){
    await p.check('#roomJet input[value=su57]')
    await p.waitForFunction(()=>document.querySelector('#roomRoster').textContent.includes('Su-57'))
    await ready(p)
  }
  await stallAsset(p,asset,()=>p.click('#roomReady'),async()=>{
    await phase(p,'loading')
    await p.click('#roomLeave')
    await phase(p,'ready')
  })
  // Let the decoder finish, then redraw the menu from the current renderer
  // state. The old DOM alone can hide an unwanted model or weather switch.
  await p.waitForTimeout(1200)
  await p.click('#language')
  assert.match(await p.getAttribute('body','data-scene'),/^f22-1-/)
}
async function tabReturn(a,b){
  // Keep the socket open while the pilot's tab is hidden. Simulate only
  // the visibility event so Chrome continues to run the local test clock.
  await a.evaluate(()=>window.delivery.hide(true))
  await b.keyboard.down('x')
  try{await a.waitForFunction(()=>window.delivery.shots>0,null,{timeout:3000})}
  finally{await b.keyboard.up('x')}
  await b.waitForFunction(()=>document.querySelector('#hud').dataset.tracking==='hidden')
  await a.waitForTimeout(450)
  assert.deepEqual(await a.evaluate(()=>window.delivery.hide(false)),{tracking:'hidden',gap:''})
  await a.keyboard.press('j')
  await locked(a)
  assert.notEqual(await a.getAttribute('#hud','data-focus'),'outbound')
  const cues=await a.evaluate(()=>window.delivery.cues)
  assert.ok(cues.includes('lock')&&!cues.includes('hostileGun'))
  console.log('Tab return reacquired the lock without firing or replaying buffered gunshots.')
}
async function run(browser){
  const a=await enter(browser,'en-US',1)
  const aircraft=/\/models\/su57\.(bin|glb)$/
  await cancelledLoad(a,aircraft,true)
  await cancelledLoad(a,/\/sky\/2\.(webp|jpg)$/,false)
  console.log('Leaving during model and sky loading preserves the selected jet and weather.')
  await create(a,'Relay')
  const b=await enter(browser,'ko-KR',2)
  await stallAsset(b,aircraft,()=>b.click('#swapJet'),async()=>{
    assert.ok(await b.isDisabled('#browseRooms'))
  })
  await b.waitForSelector('#browseRooms:enabled')
  await b.click('#browseRooms')
  await b.click('#roomList li:has-text("Relay") button')
  await ready(b)
  await hold(a,'room')
  await a.click('#roomReady')
  await b.waitForSelector('#roomRoster [data-slot="0"][data-ready=true]')
  await blocked(a)
  await a.focus('#roomCopy')
  await release(a)
  await ready(a)
  assert.equal(await a.evaluate(()=>document.activeElement.id),'roomCopy','late acknowledgement stole focus')
  await hold(a,'start')
  await b.click('#roomReady')
  await blocked(a)
  await phase(b,'countdown')
  await a.click('#roomReady')
  await a.waitForSelector('#roomReady:disabled')
  await release(a)
  const both=state=>Promise.all([a,b].map(p=>phase(p,state)))
  await both('live')
  await locked(a)
  await hold(a,'play')
  await blocked(a)
  await a.waitForFunction(()=>document.querySelector('#hud').dataset.tracking==='hidden')
  assert.equal(await a.getAttribute('#hud','data-gap'),'')
  await release(a)
  await locked(a)
  console.log('Late unready, lock loss during silence and reacquisition passed.')
  await tabReturn(a,b)
  await hold(a,'room')
  await a.keyboard.press('Escape')
  await a.keyboard.press('Escape')
  await blocked(a)
  await phase(a,'result')
  await a.click('#commit')
  assert.ok(await a.isVisible('#roomPending'))
  assert.ok(await a.isHidden('#roomLobby'))
  await release(a)
  await ready(a)
  await a.waitForSelector('#roomRoster [data-slot="0"][data-ready=false]')
  await phase(b,'result')
  await b.click('#commit')
  await ready(b)
  await a.click('#roomReady')
  await b.waitForSelector('#roomRoster [data-slot="0"][data-ready=true]')
  await b.click('#roomReady')
  await both('live')
  await a.close()
  await phase(b,'result')
  assert.equal(await b.getAttribute('#duel','data-won'),'true')
  await b.click('#commit')
  await ready(b)
  assert.equal(await b.locator('#roomRoster [data-slot]').count(),1)
  assert.match(await b.innerText('#roomRoster'),/방장/)
  assert.deepEqual(errors,[])
  console.log('The fresh roster, rematch and host departure agree on both clients.')
}
async function main(){
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio',
    '--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']})
  try{await run(browser)}finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})
