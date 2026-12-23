'use strict'
// Test-only R10 fixture. Replay the same surface contacts in old and new
// local builds without teaching the public game a special damage command.
// Place the camera before the visible effects are built, including the
// first frame after control passes to the wreck camera.
const path = require('node:path')
const fs = require('node:fs')
const fixture = `
import {Vector3} from 'three'
import {splitAirframe} from './panels.js'
import {createContacts} from './contacts.js'

async function strikesAt(app){
  const proxy=(await app.companion(app.plane)).clone(true)
  const shell=splitAirframe(proxy,app.plane)
  shell.visible=true
  const contacts=createContacts(shell)
  const x=app.plane?1.5:.76, strikes=new Map()
  for(const [tick,px,z,weapon,panel] of [[30,x,5.23,'gun','rearR'],[39,x+.02,6.35,'gun','rearR'],[180,.24,.64,'missile','body']]){
    const hit=contacts.cross(new Vector3(px,8,z),new Vector3(px,-8,z))
    if(!hit||hit.panel!==panel||-hit.normal.dot(hit.direction)<.8)
      throw Error('F3 contact mismatch at '+tick+' '+hit?.panel)
    hit.weapon=weapon
    strikes.set(tick-3,hit)
  }
  return strikes
}
`
const follow = `
  const center=new Vector3()
  function aim(){
    const c=app.camera,t=tick/60,s=camera.state
    function ease(a,b){
      const k=Math.max(0,Math.min(1,(t-a)/(b-a)))
      return k*k*(3-2*k)
    }
    const pull=ease(2.18,3.07),out=ease(3,3.78)
    const pitch=.25+.05*pull+.13*out
    const yaw=.50+.40*ease(0,2.45)+.18*ease(2.3,3)+.24*ease(3.3,6)
    const distance=21+26*pull+28*out
    const wreck=tick>=180?app.scene.getObjectByName('Failing airframe'):null
    center.set(0,.14,5.5*(1-pull))
    if(wreck){
      wreck.getWorldPosition(center)
      center.z+=Math.min(17,Math.max(0,-center.z*.5))*(1-ease(3.25,3.63))
    }
    c.position.setFromSphericalCoords(distance,Math.PI/2-pitch,yaw).add(center)
    c.up.set(0,1,0)
    c.lookAt(center)
    c.fov=25+9*pull
    c.updateProjectionMatrix()
    c.updateMatrixWorld()
    window.f3info={tick,down:!!s.integrity?.down,engine:s.integrity?.regions?.engineR??0,
      hits:s.integrity?.hits?.map(r=>[r.weapon,r.region])??[],damage:s.damage,aim:coords(center),
      wreck:wreck?coords(wreck.position):null}
  }
`
function patch(src) {
  const substitutions = [
    ['function network(plane,ground,log){','function network(plane,ground,log,strikes){'],
    ['link=network(app.plane,app.ground,mark)','link=network(app.plane,app.ground,mark,await strikesAt(app))'],
    ['net.transmit(dt,remote,0)','if(strikes.has(t))net.hit(strikes.get(t))\n    net.transmit(dt,remote,0)'],
    ['inputs=edges(shot)','inputs=[]'],
    ['  function observe(){',follow+'\n  function observe(){\n    aim()'],
    ['    await app.refine()','    await app.refine()\n    window.f3camera=aim'],
    ['    app.draw(0,cut)',"    app.draw(0,cut)\n    if(window.f3grab)window.f3jpeg=app.renderer.domElement.toDataURL('image/jpeg',.975).split(',')[1]"]
  ]
  for (const [a,b] of substitutions) {
    if(src.split(a).length!==2)throw Error('Replay hook not unique: '+a)
    src=src.replace(a,b)
  }
  return fixture+'\n'+src
}
async function main() {
  const [base,out,mode='stills',jets='both',gpu='auto']=process.argv.slice(2)
  const url=new URL(base)
  if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!url.port||!out||!['stills','film','slow','bench'].includes(mode)||!['f22','su57','both'].includes(jets))throw Error('Usage: node web/qa/airfire.cjs http://127.0.0.1:PORT/ OUT [stills|film|slow|bench] [both|f22|su57] [auto|gl]')
  const {chromium}=require('./chrome.cjs')
  fs.mkdirSync(out,{recursive:true})
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']})
  try{
    for(const jet of jets==='both'?['f22','su57']:[jets]){
      const page=await browser.newPage({viewport:{width:1280,height:720},deviceScaleFactor:1,serviceWorkers:'block'})
      let patched=false
      const errors=[]
      page.on('pageerror',e=>errors.push(e.message))
      page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,500))})
      await page.route('**/*',async route=>{
        const dest=new URL(route.request().url())
        if(dest.origin!==url.origin)return route.abort()
        if(dest.pathname.endsWith('/src/wreck.js')){
          const response=await route.fetch({maxRedirects:0})
          const code=await response.text()
          const anchor='if(watch&&subject)follow(subject,player,dt)'
          if(!code.includes(anchor))throw Error('No camera hook')
          return route.fulfill({response,body:code.replace(anchor,anchor+'\n    window.f3camera?.()')})
        }
        if(!dest.pathname.endsWith('/src/replay.js'))return route.continue()
        const response=await route.fetch({maxRedirects:0})
        const body=patch(await response.text())
        patched=true
        await route.fulfill({response,body})
      })
      const uri=new URL(url)
      for(const [key,val] of Object.entries({qaFrame:'R10',jet,seed:'1328',sky:'1',hud:'0',pass:'final',lighting:'5'}))uri.searchParams.set(key,val)
      if(gpu==='gl')uri.searchParams.set('gpu','gl')
      await page.goto(uri.href,{waitUntil:'domcontentloaded'})
      await page.waitForFunction(()=>{if(window.__qaError)throw Error(window.__qaError);return !!window.rainlineQA},null,{timeout:100000})
      if(!patched)throw Error('No replay module intercepted')
      const meta={url:uri.href,mode,jet,samples:[]}
      if(mode==='bench'){
        const {timing,sample}=await page.evaluate(async()=>({timing:await window.rainlineQA.benchmark(6),sample:window.f3info}))
        meta.timing=timing
        meta.samples.push(sample)
        console.log(jet,timing,sample)
      }else{
        const ticks=mode==='film'?Array.from({length:180},(_,i)=>i*2):
          mode==='slow'?Array.from({length:48},(_,i)=>i+164):[0,30,39,65,98,141,176,180,183,187,194,204,219,245,280,344]
        for(const [index,tick] of ticks.entries()){
          const {jpeg,info,snapshot,width,height}=await page.evaluate(async t=>{
            window.f3grab=true
            window.f3jpeg=null
            const state=await window.rainlineQA.seek(t/60,true)
            const canvas=document.querySelector('canvas')
            return {jpeg:window.f3jpeg,info:window.f3info,snapshot:state,width:canvas?.width,height:canvas?.height}
          },tick)
          if(!jpeg||info.tick!==tick||snapshot.hud)throw Error('Frame invalid: '+tick)
          const file=jet+'-'+String(mode==='stills'?tick:index).padStart(3,'0')+'.jpg'
          fs.writeFileSync(path.join(out,file),Buffer.from(jpeg,'base64'))
          meta.backend=snapshot.backend
          meta.width=width;meta.height=height
          meta.samples.push({...info,file,camera:snapshot.camera})
          if(mode==='stills'||index%30===0)console.log(jet,tick,snapshot.backend,info.engine,info.down,info.wreck)
        }
      }
      if(errors.length)throw Error(errors.join('\n'))
      fs.writeFileSync(path.join(out,jet+'-'+mode+'.json'),JSON.stringify(meta,null,2))
      if(mode!=='bench'&&!meta.samples.some(m=>m.tick>50&&m.tick<180&&m.engine>0&&!m.down))throw Error('Missing engine-hit period')
      if(!meta.samples.some(m=>m.tick>=180&&m.down&&m.hits.some(([weapon])=>weapon==='missile')))throw Error('Missing missile fatal hit')
      await page.close()
    }
  }finally{await browser.close()}
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1})
module.exports={patch}
