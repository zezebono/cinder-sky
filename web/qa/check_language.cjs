// Browser check for the language controls, real decoded audio and HUD. No microphone needed.
const {chromium}=require('./chrome.cjs')
const assert=require('node:assert/strict')
const root=new URL(process.argv[2]||'http://127.0.0.1:8787/')
async function check(browser){
  const {radioKo}=await import('../public/src/radio-ko.js')
  const {radioEn}=await import('../public/src/radio-en.js')
  const {koGame}=await import('../public/src/ko-game.js')
  const page=await browser.newPage({locale:'en-US',viewport:{width:1320,height:820}})
  const banks=[],errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',r=>{
    const path=new URL(r.url()).pathname
    if(r.status()>=400)errors.push(r.status()+' '+path)
    if(/radio-(en|ko)\.m4a$/.test(path))banks.push(path.split('/').at(-1))
  })
  await page.addInitScript(()=>{
    window.transmissions=[]
    const start=AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start=function(when,offset,length){
      if(this.buffer?.duration>25&&length>0){
        const sr=this.buffer.sampleRate
        const pcm=this.buffer.getChannelData(0).subarray(Math.round(offset*sr),Math.round((offset+length)*sr))
        const energy=pcm.reduce((sum,x)=>sum+x*x,0)
        window.transmissions.push([offset,length,Math.sqrt(energy/pcm.length)])
      }
      return start.apply(this,arguments)
    }
  })
  const open=async query=>{
    await page.goto(new URL(query,root).href,{waitUntil:'domcontentloaded',timeout:95000})
    await page.waitForSelector('#load',{state:'hidden',timeout:95000})
  }
  const reading=async(selector,text)=>{
    try{
      await page.waitForFunction(([selector,text])=>
        document.querySelector(selector).textContent===text,[selector,text],{timeout:15000})
    }catch(error){
      console.error(selector,await page.locator(selector).textContent(),banks,errors,
        await page.evaluate(()=>[window.transmissions,document.querySelector('#audio').title,document.querySelector('#guide').open]))
      throw error
    }
  }
  await open('?fly&jet=f22')
  assert.equal(await page.getAttribute('html','lang'),'en')
  assert.equal(await page.innerText('#practice'),'Practice')
  assert.deepEqual(banks,[])
  await page.keyboard.press('h')
  await page.selectOption('#textLanguage','ko')
  assert.equal(await page.getAttribute('html','lang'),'ko')
  assert.equal(await page.innerText('#guide h2'),koGame.Controls)
  assert.equal(await page.getAttribute('#audio','aria-label'),koGame['Enable sound'])
  await page.click('#voiceTest')
  await reading('#radioNote',radioKo.check)
  await reading('#radioNote',radioKo.copy)
  await page.selectOption('#voiceLanguage','en')
  await page.click('#voiceTest')
  await reading('#radioNote',radioKo.check)
  assert.deepEqual(banks,['radio-ko.m4a','radio-en.m4a'])
  await page.click('#close')
  await page.keyboard.press('m')
  await reading('#radioCaption span',radioKo.check)
  await page.waitForSelector('#radioCaption:not([hidden])')
  const reads=await page.evaluate(()=>window.transmissions)
  assert.ok(reads.length>=4&&reads.every(r=>r[2]>.015))
  assert.notEqual(reads[0][1],reads[2][1])
  assert.equal(reads[2][1],reads[3][1])
  await page.keyboard.press('m')
  await page.waitForSelector('#radioCaption',{state:'hidden'})
  await page.click('#hudMenu')
  await page.click('#language')
  assert.equal(await page.getAttribute('html','lang'),'en')
  assert.equal(await page.getAttribute('body','data-scene'),'f22-2-0')
  assert.equal(await page.locator('#guide h2').textContent(),'Controls')
  await page.click('#language')
  await open('?fly&jet=su57')
  assert.equal(await page.getAttribute('html','lang'),'ko')
  assert.equal(await page.inputValue('#voiceLanguage'),'en')
  await page.keyboard.press('h')
  await page.selectOption('#voiceLanguage','auto')
  await page.selectOption('#textLanguage','en')
  await page.click('#voiceTest')
  await reading('#radioNote',radioEn.check)
  await page.selectOption('#voiceLanguage','off')
  assert.ok(await page.isDisabled('#voiceTest'))
  await page.click('#close')
  await page.keyboard.press('m')
  await page.waitForTimeout(350)
  assert.ok(await page.isHidden('#radioCaption'))
  assert.deepEqual(errors,[])
  console.log('Both jets passed with saved language, mixed voice/subtitle playback, mute and radio preview.')
}
;(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']})
  try{await check(browser)}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
