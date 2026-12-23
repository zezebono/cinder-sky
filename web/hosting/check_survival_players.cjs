// Launch only on the local Worker. Every slot runs the real game client.
const {chromium}=require('../qa/chrome.cjs')
const assert=require('node:assert/strict')
const {gamepad}=require('./pad_fixture.cjs')
const base=new URL(process.argv[2]||'http://127.0.0.1:8787/')
const count=Number(process.argv[3]||4)
assert.ok(['localhost','127.0.0.1'].includes(base.hostname)&&[4,6].includes(count))
const pages=[],errors=[]
let pad
const phase=(p,s)=>p.waitForFunction(s=>{
  if(document.body.dataset.match==='ended')throw Error(document.querySelector('#objective').innerText)
  return document.body.dataset.match===s
},s,{timeout:60000})
const hud=(p,key,n)=>p.waitForFunction(([key,n])=>document.querySelector('#hud').dataset[key]===String(n),[key,n])
const together=s=>Promise.all(pages.map(p=>phase(p,s)))
const lobby=p=>p.waitForSelector('#roomRoster[data-mode=survival] li[data-slot]')
async function join(browser,i){
  const phone=i===1
  const p=await browser.newPage({locale:i%2?'ko-KR':'en-US',hasTouch:phone,isMobile:phone,
    viewport:phone?{width:375,height:667}:{width:880,height:540}})
  p.on('pageerror',e=>errors.push(e.message))
  p.on('console',m=>{if(m.type()==='error')console.log('page',i,m.text().slice(0,160))})
  pages.push(p)
  if(!i)pad=await gamepad(p)
  if(i===count-1)await p.addInitScript(()=>{
    window.WebSocket=class extends WebSocket{
      constructor(...args){
        super(...args)
        if(new URL(this.url).pathname.startsWith('/api/rooms/'))window.disconnectRoom=()=>this.close()
      }
    }
  })
  await p.goto(new URL('?match&jet='+(i%2?'su57':'f22'),base).href,{waitUntil:'domcontentloaded'})
  await p.waitForFunction(()=>{
    const load=document.querySelector('#load')
    if(load?.classList.contains('failed'))throw Error(load.innerText)
    return !!document.body.dataset.backend&&load?.hidden
  },null,{timeout:45000})
  await phase(p,'ready')
  await p.click('#publicMode')
  await p.click('#browseRooms')
  if(!i){
    await p.fill('#roomName','Last flight')
    await p.check('#roomMode [value=survival]')
    assert.ok(await p.isDisabled('#roomCapacity [value="2"]'))
    await p.check('#roomCapacity [value="'+count+'"]')
    await p.click('#roomCreate')
  }else await p.click('#roomList li[data-mode=survival] button')
  await lobby(p)
  assert.ok(await p.isHidden('#roomTeam'))
  await pages[0].waitForSelector('#roomRoster li[data-slot="'+i+'"]')
  console.log('Joined',i,await p.getAttribute('body','data-backend'))
}
async function launch(){
  await Promise.all(pages.map(p=>p.click('#roomReady')))
  await together('live')
  await Promise.all(pages.map(async(p,i)=>{
    await hud(p,'team','FFA')
    await hud(p,'slot',i)
    await hud(p,'alive',count)
    await hud(p,'wingmen',0)
    await hud(p,'enemies',count-1)
    await hud(p,'targetSlot',(i+count/2)%count)
  }))
}
async function resign(p){
  await p.keyboard.press('Escape')
  await p.keyboard.press('Escape')
}
async function touchControls(p){
  await p.waitForSelector('#cycleTarget')
  await p.tap('#hudMenu')
  assert.ok(await p.isHidden('#cycleTarget'))
  assert.ok(await p.locator('#views [data-view="4"]').evaluate(b=>{
    const {x,y,width,height}=b.getBoundingClientRect()
    return b.contains(document.elementFromPoint(x+width/2,y+height/2))
  }),'the invisible target selector blocked the toolbar')
  await p.tap('#hudMenu')
  for(const [width,height] of [[375,667],[360,360],[375,320],[390,320],[667,375]]){
    await p.setViewportSize({width,height})
    await p.waitForFunction(()=>{
      const next=document.getElementById('cycleTarget').getBoundingClientRect()
      const quit=document.getElementById('combat').getBoundingClientRect()
      return next.width&&quit.width&&(next.top>=quit.bottom||next.right<=quit.left)
    },null,{timeout:5000})
    const previous=await p.getAttribute('#hud','data-target-slot')
    await p.tap('#cycleTarget')
    await p.waitForFunction(old=>document.querySelector('#hud').dataset.targetSlot!==old,previous)
  }
  await p.setViewportSize({width:500,height:320})
  assert.ok(await p.locator('#combat').evaluate(b=>{
    const flag=getComputedStyle(b,'::before')
    return parseFloat(getComputedStyle(b).fontSize)>0||
      (flag.display!=='none'&&parseFloat(flag.width)>0&&parseFloat(flag.height)>0)
  }),'compact surrender button has no label or icon')
  await p.tap('#combat')
  await p.tap('#combat')
}
async function run(browsers){
  for(let i=0;i<count;i++)await join(browsers[Math.floor(i/2)],i)
  console.log(count,'pilots in room')
  await launch()
  const host=pages[0]
  const targets=new Set()
  for(let i=0;i<count-1;i++){
    const previous=await host.getAttribute('#hud','data-target-slot')
    targets.add(previous)
    await host.keyboard.press('Tab')
    await host.waitForFunction(value=>document.querySelector('#hud').dataset.targetSlot!==value,previous)
  }
  assert.equal(targets.size,count-1)
  assert.ok(!targets.has('0'))
  await host.bringToFront()
  await pad.input()
  const initial=await host.getAttribute('#hud','data-target-slot')
  for(let i=0;i<count-1;i++){
    const previous=await host.getAttribute('#hud','data-target-slot')
    assert.ok(targets.delete(previous),'R3 must visit every opponent once')
    await pad.tap(11)
    await host.waitForFunction(old=>document.querySelector('#hud').dataset.targetSlot!==old,previous)
  }
  assert.equal(await host.getAttribute('#hud','data-target-slot'),initial)
  for(let i=1;i<count;i++){
    if(i===1)await touchControls(pages[i])
    else await resign(pages[i])
    if(i+1===count)break
    await phase(pages[i],'eliminated')
    if(i===1)await pages[i].setViewportSize({width:375,height:667})
    await hud(host,'alive',count-i)
    await pad.tap(11)
    assert.ok(Number(await host.getAttribute('#hud','data-target-slot'))>i,'R3 selected an eliminated pilot')
    await pages[i].keyboard.press('l')
    await pages[i].keyboard.press('Enter')
    assert.equal(await pages[i].getAttribute('body','data-match'),'eliminated')
    assert.equal(await pages[i].isDisabled('#commit'),true)
  }
  await together('result')
  for(const [i,p] of pages.entries()){
    assert.equal(await p.getAttribute('#duel','data-won'),String(!i))
    assert.match(await p.innerText('#objective'),/P1\b|P1입/)
    await p.click('#commit')
    await lobby(p)
  }
  console.log('Target cycle, elimination lockout and common survivor passed.')
  // Neither a held cannon nor a held target button should cross a rematch.
  await pad.input({buttons:{4:1,11:1}})
  await launch()
  await pad.input({},8)
  assert.equal(await host.getAttribute('#hud','data-target-slot'),initial)
  assert.equal(await host.getAttribute('#hud','data-gun'),'900')
  await pad.input({buttons:{4:0,11:0}})
  // Priming each confirmation first keeps the final requests close together.
  for(const p of pages.slice(2)){
    await resign(p)
    await phase(p,'eliminated')
  }
  const pair=pages.slice(0,2)
  await Promise.all(pair.map(p=>p.keyboard.press('Escape')))
  await Promise.all(pair.map(p=>p.keyboard.press('Escape')))
  await together('result')
  for(const [i,p] of pages.entries()){
    assert.equal(await p.getAttribute('#duel','data-won'),i<2?'draw':'false')
    assert.match(await p.innerText('#objective'),i%2?/동시에/:/together/)
  }
  assert.deepEqual(errors,[])
  console.log('Rematch, final pair draw, earlier losses and bilingual results passed.')

  // Drop a previously eliminated pilot while the others keep flying.
  // The UI must still identify the match after releasing the socket.
  for(const p of pages){
    await p.click('#commit')
    await lobby(p)
  }
  await launch()
  const lost=pages.at(-1)
  await resign(lost)
  await phase(lost,'eliminated')
  await lost.evaluate(()=>window.disconnectRoom())
  await lost.waitForFunction(()=>document.body.dataset.match==='ended')
  assert.match(await lost.innerText('#operation'),/서바이벌/)
  await lost.click('#language')
  assert.match(await lost.innerText('#operation'),/Survival/)
  assert.doesNotMatch(await lost.innerText('#bindings'),/team size/i)
  assert.ok(await lost.isHidden('#formation'))
  await lost.click('#commit')
  await phase(lost,'ready')
  assert.doesNotMatch(await lost.innerText('#outcome'),/Survival/)
  await hud(host,'alive',count-1)
  assert.equal(await host.getAttribute('body','data-match'),'live')
  assert.deepEqual(errors,[])
  console.log('Disconnect after elimination, bilingual match type and menu reset passed.')
}
async function main(){
  // Distribute the WebGPU contexts across browser processes, as in a match
  // played from separate machines.
  const browsers=[]
  try{
    for(let i=0;i<count/2;i++)browsers.push(await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio',
      '--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']}))
    await run(browsers)
  }catch(error){
    for(const p of pages)console.error(await p.evaluate(()=>{
      const {slot,alive,targetSlot,team}=document.querySelector('#hud').dataset
      return [document.body.dataset.match,slot,team,alive,targetSlot,document.querySelector('#objective').textContent,
        document.querySelector('#roomNotice').textContent,document.querySelector('#load')?.innerText.slice(0,180)]
    }).catch(()=>'?'))
    console.error(errors)
    throw error
  }finally{await Promise.all(browsers.map(b=>b.close()))}
}
main().catch(error=>{console.error(error);process.exitCode=1})
