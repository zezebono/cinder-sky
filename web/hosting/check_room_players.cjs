// Exercise the actual room controls with isolated browser clients. Local only.
const {chromium}=require('../qa/chrome.cjs')
const assert=require('node:assert/strict')
const base=new URL(process.argv[2]||'http://127.0.0.1:8787/')
assert.ok(['localhost','127.0.0.1'].includes(base.hostname))
const pages=[],errors=[]
const phase=(p,s)=>p.waitForFunction(s=>document.body.dataset.match===s,s,{timeout:60000})
const lobby=p=>p.waitForSelector('#rooms[open] #roomLobby:not([hidden])')
const ready=p=>p.waitForSelector('#roomReady:enabled')
async function enter(browser,locale,url=base.href){
  const p=await browser.newPage({locale,viewport:{width:1024,height:650}})
  p.on('pageerror',e=>errors.push(e.message))
  pages.push(p)
  await p.goto(url,{waitUntil:'domcontentloaded',timeout:90000})
  await p.waitForSelector('body[data-backend] #load[hidden]',{state:'attached',timeout:90000})
  await phase(p,'ready')
  return p
}
async function browse(p){
  await p.click('#publicMode')
  await p.click('#browseRooms')
  await p.waitForSelector('#roomForm')
}
async function create(p,name,privateRoom=false){
  await p.fill('#roomName',name)
  if(privateRoom)await p.check('#roomPrivate')
  await p.click('#roomCreate')
  await lobby(p)
  assert.equal(await p.innerText('#roomTitle'),name)
}
async function surrender(p){
  await p.keyboard.press('Escape')
  await p.keyboard.press('Escape')
  await Promise.all(pages.map(x=>phase(x,'result')))
  for(const x of pages)assert.equal(await x.getAttribute('#duel','data-won'),String(x!==p))
}
// A new invitation can change only the URL fragment. No fresh page load
// occurs when a pilot opens it in the same tab after leaving a room.
async function revisit(p,link){
  const previous=new URL(p.url()),next=new URL(link)
  assert.ok(previous.origin===next.origin&&previous.pathname===next.pathname&&previous.search===next.search)
  const initial=await p.evaluate(()=>performance.timeOrigin)
  await p.evaluate(url=>location.assign(url),link)
  await p.waitForFunction(()=>!location.hash,null,{timeout:5000})
  assert.equal(await p.evaluate(()=>performance.timeOrigin),initial)
}
async function run(browser){
  const host=await enter(browser,'en-US')
  await browse(host)
  await create(host,'Night flight')
  await host.check('#roomTeam [value="1"]')
  await host.waitForSelector('#roomRoster [data-slot="1"]')
  await ready(host)
  await host.check('#roomJet [value="su57"]')
  await host.waitForFunction(()=>document.querySelector('#roomRoster [data-slot="1"]').textContent.includes('Su-57'))
  const guest=await enter(browser,'ko-KR')
  await browse(guest)
  await guest.waitForSelector('#roomList li button')
  assert.equal(await guest.innerText('#roomList li button'),'참가')
  await guest.click('#roomList li button')
  await lobby(guest)
  await host.waitForSelector('#roomRoster [data-slot="0"]')
  console.log('Public list, join, team and aircraft selection passed.')
  async function hostReady(on){
    await host.click('#roomReady')
    await guest.waitForSelector('#roomRoster [data-slot="1"][data-ready="'+on+'"]')
    await ready(host)
    assert.equal(await host.isDisabled('#roomJet input:checked'),on)
  }
  await hostReady(true)
  await hostReady(false)
  for(const loser of [host,guest]){
    await hostReady(true)
    await guest.click('#roomReady')
    await Promise.all(pages.map(p=>phase(p,'live')))
    await host.waitForFunction(()=>document.querySelector('#hud').dataset.slot==='1')
    assert.match(await host.getAttribute('body','data-scene'),/^su57-/)
    assert.equal(await guest.isVisible('#rooms'),false)
    await surrender(loser)
    for(const p of pages){
      await p.click('#commit')
      await lobby(p)
      await p.waitForSelector('#roomRoster [data-slot="1"][data-ready="false"]')
    }
  }
  console.log('Readiness, launch, both results and rematch passed.')
  await host.click('#roomLeave')
  await guest.waitForSelector('#roomNotice:visible')
  assert.match(await guest.innerText('#roomNotice'),/방장/)
  await host.click('#browseRooms')
  await create(host,'Private flight',true)
  await guest.click('#roomRefresh')
  await guest.waitForFunction(()=>document.querySelector('#roomEmpty').textContent.includes('아직'))
  assert.equal(await guest.locator('#roomList li').count(),0)
  await host.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:undefined}))
  await host.click('#roomCopy')
  const link=await host.inputValue('#roomLink')
  assert.match(link,/\?online#room=[a-f0-9]{32}$/)
  await guest.goto(link,{waitUntil:'domcontentloaded'})
  await lobby(guest)
  assert.equal(new URL(guest.url()).hash,'')
  assert.equal(await guest.innerText('#roomTitle'),'Private flight')
  await guest.keyboard.press('Escape')
  await host.waitForFunction(()=>document.querySelectorAll('#roomRoster [data-slot]').length===1)
  await revisit(guest,link)
  await lobby(guest)
  await host.waitForFunction(()=>document.querySelectorAll('#roomRoster [data-slot]').length===2)
  await revisit(guest,link)
  assert.match(await guest.innerText('#roomNotice'),/격납고/)
  assert.equal(await host.locator('#roomRoster [data-slot]').count(),2)
  await guest.click('#roomLeave')
  await host.click('#roomLeave')
  await host.click('#onlineMode')
  async function invite(){
    await host.click('#commit')
    await phase(host,'waiting')
    return host.inputValue('#inviteLink')
  }
  const first=await invite()
  await guest.goto(first,{waitUntil:'domcontentloaded'})
  await phase(guest,'paired')
  await guest.click('#leaveMatch')
  await phase(host,'ended')
  await host.click('#commit')
  await phase(host,'ready')
  const second=await invite()
  await revisit(guest,second)
  await Promise.all(pages.map(p=>phase(p,'paired')))
  // Opening the now-expired first invitation must not end this session.
  await revisit(guest,first)
  await Promise.all(pages.map(p=>p.click('#commit')))
  await Promise.all(pages.map(p=>phase(p,'live')))
  await revisit(guest,first)
  assert.match(await guest.innerText('#notice'),/격납고/)
  await surrender(host)
  // When the guest has switched aircraft since the last duel, the link
  // still determines which jet must be loaded before joining a new host.
  const jet=new URL(second).searchParams.get('jet')
  await guest.click('#leaveMatch')
  assert.ok((await guest.getAttribute('body','data-scene')).startsWith(jet+'-'))
  await guest.keyboard.press('g')
  await guest.waitForFunction(jet=>!document.body.dataset.scene.startsWith(jet+'-')&&!document.querySelector('#switch').disabled,jet)
  await host.click('#leaveMatch')
  await host.keyboard.press('9')
  await host.click('#onlineMode')
  const third=await invite()
  assert.equal(new URL(third).searchParams.get('jet'),jet)
  await guest.evaluate(url=>location.assign(url),third)
  await Promise.all(pages.map(p=>phase(p,'paired')))
  assert.equal(new URL(guest.url()).hash,'')
  assert.ok((await guest.getAttribute('body','data-scene')).startsWith(jet+'-'))
  assert.deepEqual(errors,[])
  console.log('Host exit, repeat room and duel invitations, active match protection and cleanup passed.')
}
async function main(){
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio',
    '--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']})
  try{await run(browser)}catch(error){
    for(const p of pages)console.error(await p.evaluate(()=>[document.body.dataset.match,
      document.querySelector('#rooms')?.innerText.slice(0,250),document.querySelector('#objective')?.textContent]))
    console.error(errors)
    throw error
  }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})
