// Browser smoke test against a running Worker. Uses two isolated contexts,
// ordinary UI controls and a one-use invitation. No video or traces are saved.
const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
const base=new URL(process.argv[2]||'http://127.0.0.1:8787/')
const errors=[]
const waitFor=(page,phase)=>page.waitForFunction(
  name=>document.body.dataset.match===name,phase,{timeout:60000})
const hud=(page,key,value)=>page.waitForFunction(
  ([k,v])=>document.getElementById('hud').dataset[k]===v,[key,value],{timeout:20000})

async function player(browser,url,locale){
  const context=await browser.newContext({locale,viewport:{width:1024,height:650}})
  const page=await context.newPage()
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(url.href,{waitUntil:'domcontentloaded',timeout:90000})
  await page.waitForSelector('body[data-backend] #load[hidden]',{state:'attached',timeout:90000})
  assert.equal(await page.getAttribute('html','lang'),locale.split('-')[0])
  console.log(await page.getAttribute('meta[name="rainline-release"]','content'),
    await page.getAttribute('body','data-backend'),await page.getAttribute('body','data-scene'))
  return page
}

async function test(browser){
  const {koMatch}=await import('../public/src/ko-match.js')
  const host=await player(browser,base,'en-US')
  await waitFor(host,'ready')
  assert.equal(await host.getAttribute('#soloMode','aria-pressed'),'true')
  assert.equal(await host.getAttribute('body','data-scene'),'f22-2-0')
  assert.equal(await host.innerText('#commit span'),'Start Duel')
  await host.click('#onlineMode')
  await host.click('#commit')
  await waitFor(host,'waiting')
  const link=new URL(await host.inputValue('#inviteLink'))
  assert.equal(link.origin,base.origin)
  assert.equal(link.searchParams.get('jet'),'su57')
  assert.match(link.hash,/^#join=[a-f0-9]{32}$/)
  // An invite shares the aircraft and sky. Each pilot keeps their own locale.
  assert.equal(link.searchParams.has('lang'),false)
  const guest=await player(browser,link,'ko-KR')
  const pages=[host,guest]
  const together=phase=>Promise.all(pages.map(p=>waitFor(p,phase)))
  await together('paired')
  async function begin(){
    await host.click('#commit')
    await waitFor(host,'armed')
    await guest.click('#commit')
    await together('live')
    await Promise.all(pages.map(p=>hud(p,'action','online')))
  }
  async function result(winner,hostReason,guestReason){
    await together('result')
    for(const p of pages){
      assert.equal(await p.getAttribute('#duel','data-won'),String(p===winner))
      const reason=p===host?hostReason:koMatch[guestReason]
      assert.ok(reason&&(await p.textContent('#outcome')).includes(reason))
    }
  }
  await begin()
  await host.keyboard.press('l')
  await hud(host,'tracking','locked')
  await host.keyboard.press('j')
  await hud(guest,'missileActive','true')
  await result(host,'Missile kill','Hit by a missile')
  await begin()
  await host.keyboard.press('Escape')
  assert.equal(await host.getAttribute('body','data-match'),'live')
  await host.keyboard.press('Escape')
  await result(guest,'You surrendered','Opponent surrendered')
  await guest.click('#leaveMatch')
  await host.waitForFunction(()=>document.getElementById('objective').textContent.includes('Your friend left the room.'))
  await host.click('#leaveMatch')
  assert.deepEqual(errors,[])
  console.log('Bilingual invitation, live lock, missile kill, rematch, surrender and exit passed.')
}

async function main(){
  const browser=await chromium.launch({channel:'chrome',headless:true,args:[
    '--mute-audio','--disable-background-timer-throttling','--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows']})
  try{await test(browser)}finally{await browser.close()}
}
main().catch(error=>{console.error(error,errors);process.exitCode=1})
