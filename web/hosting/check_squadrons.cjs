// Real game clients. Run only against a private local Worker to avoid
// occupying public matchmaking slots or disrupting a human player.
const {chromium}=require('../qa/chrome.cjs')
const assert=require('node:assert/strict')
const base=new URL(process.argv[2]||'http://127.0.0.1:8787/')
assert.ok(['localhost','127.0.0.1'].includes(base.hostname))
const size=Number(process.argv[3]||2)
assert.ok([1,2,3].includes(size))
const errors=[],pages=[]
const phase=(p,expected)=>p.waitForFunction(expected=>{
  if(document.body.dataset.match==='ended')throw Error(document.getElementById('objective').textContent)
  return document.body.dataset.match===expected
},expected,{timeout:70000})
const data=(p,k,v)=>p.waitForFunction(([k,v])=>document.getElementById('hud').dataset[k]===String(v),[k,v],{timeout:35000})
async function enter(browser,i){
  const p=await browser.newPage({viewport:{width:900,height:560},deviceScaleFactor:1})
  pages.push(p)
  p.on('pageerror',e=>{errors.push(e.stack.slice(0,450));console.error('page',i,errors.at(-1))})
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,160))})
  const jet=[0,3,5].includes(i)?'f22':'su57'
  const route=i?'?online&size='+size:'?match'
  await p.goto(new URL(route+'&jet='+jet,base).href,{waitUntil:'domcontentloaded',timeout:95000})
  await p.waitForSelector('body[data-backend] #load[hidden]',{state:'attached',timeout:95000})
  await phase(p,'ready')
  if(!i){
    await p.click('#publicMode')
    await p.click('#teamSizes [data-size="'+size+'"]')
  }
  assert.equal(await p.getAttribute('#teamSizes [data-size="'+size+'"]','aria-pressed'),'true')
  await p.click('#commit')
  if(i+1<size*2){
    await phase(p,'queue')
    await pages[0].waitForFunction(count=>document.querySelectorAll('#formation .filled').length===count,i+1)
  }
  console.log('joined',i,jet)
}
async function resign(p){
  await p.keyboard.press('Escape')
  assert.equal(await p.getAttribute('body','data-match'),'live')
  await p.keyboard.press('Escape')
}
async function run(){
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio','--disable-background-timer-throttling',
    '--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']})
  try{
    for(let i=0;i<size*2;i++)await enter(browser,i)
    await Promise.all(pages.map(p=>phase(p,'live')))
    await Promise.all(pages.map(async(p,i)=>{
      await data(p,'slot',i)
      await data(p,'targetSlot',i^1)
      await data(p,'wingmen',size-1)
      await data(p,'enemies',size)
      await data(p,'action','online')
    }))
    const lead=pages[0]
    console.log('all live',size*2)
    if(size>1){
      await lead.keyboard.press('Tab')
      await data(lead,'targetSlot',3)
      for(let i=1;i<size;i++)await lead.keyboard.press('Tab')
      await data(lead,'targetSlot',1)
    }
    await data(lead,'tracking','locked')
    await lead.keyboard.press('j')
    await data(pages[1],'missileActive',true)
    console.log('targeted missile in flight')
    for(const p of pages.slice(2))assert.equal(await p.getAttribute('#hud','data-missile-active'),'false')
    // A hit to a non-critical panel may damage the jet without killing it.
    // Confirm it reached only its recipient, then exercise the surrender path
    // if the first pass left the pilot flying.
    const damage=await pages[1].waitForFunction(()=>{
      const d=document.getElementById('hud').dataset
      if(d.down==='true'||Number(d.damage)>0)return {down:d.down==='true',damage:Number(d.damage)}
    },null,{timeout:30000})
    const hit=await damage.jsonValue()
    console.log('missile contact',hit)
    if(!hit.down)await resign(pages[1])
    if(size>1){
      await phase(pages[1],'eliminated')
      await data(lead,'enemies',size-1)
      await data(lead,'targetSlot',3)
      assert.equal(await lead.getAttribute('body','data-match'),'live')
      console.log('retargeted after first elimination')
      for(let i=3;i<size*2;i+=2){
        await resign(pages[i])
        if(i+2<size*2)await phase(pages[i],'eliminated')
      }
    }
    await Promise.all(pages.map(async(p,i)=>{
      await phase(p,'result')
      assert.equal(await p.getAttribute('#duel','data-won'),String(i%2===0))
    }))
    await lead.click('#commit')
    await phase(lead,'queue')
    await lead.click('#leaveMatch')
    await lead.waitForFunction(()=>!document.body.dataset.match)
    assert.deepEqual(errors,[])
    console.log('PASS',size+'v'+size,'match, elimination, team result, requeue and cancel')
  }catch(e){
    for(const p of pages)console.error(await p.evaluate(()=>{
      const h=document.getElementById('hud').dataset
      return [document.body.dataset.match,document.getElementById('objective').innerText,h.slot,h.targetSlot,h.enemies,h.tracking,h.gap,h.missileStatus,h.down,h.damage].join(' / ')
    }).catch(()=>'?'))
    throw e
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
