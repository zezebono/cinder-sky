import {test} from 'node:test'
import {registerHooks} from 'node:module'
import assert from 'node:assert/strict'
import {setLanguage} from '../public/src/i18n.js'
import {koMatch} from '../public/src/ko-match.js'
import {createMatch,describeResult} from '../public/src/match.js'
import {pursuit} from '../public/src/pursuit.js'
import {createFlight} from '../public/src/flight.js'

const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(s,c,next){return s==='three'?{shortCircuit:true,url:three}:next(s,c)}})
const T=await import('three')
const {runner}=await import('../public/src/runner.js')
const {createContacts}=await import('../public/src/contacts.js')

test('only a terminal event ends combat, and the first result survives later debris impacts',()=>{
  const round=createMatch()
  round.record('gun')
  round.record('gun')
  assert.equal(round.result,null)
  round.record('missile')
  round.finish(true,'missile',{elapsed:69.2,damage:.34})
  round.finish(false,'debris',{elapsed:70,damage:1})
  round.record('gun')
  assert.deepEqual(round.result,{won:true,cause:'missile',gun:2,missile:1,time:69.2,damage:34})
  const summary=describeResult(round.result)
  assert.equal(summary.reason,'Missile kill')
  assert.match(summary.stats,/01:09/)
  assert.match(summary.stats,/Cannon hits 2/)
})

test('a fresh match has no inherited hits and distinguishes surface loss from a kill',()=>{
  for(const won of [true,false])for(const cause of ['water','ground']){
    const round=createMatch()
    assert.equal(round.result,null)
    round.finish(won,cause,{elapsed:12,damage:won?0:1})
    assert.equal(round.result.missile+round.result.gun,0)
    assert.equal(describeResult(round.result).reason,(won?'Enemy':'You')+' hit '+(cause==='ground'?'terrain':'water'))
  }
})

test('switching language preserves a confirmed result, time and hit counts',()=>{
  const round=createMatch()
  round.record('missile')
  round.confirm(true,'missile',{elapsed:89.3,damage:.19})
  const before=describeResult(round.result)
  try{
    setLanguage('ko')
    const summary=describeResult(round.result)
    assert.equal(summary.reason,koMatch['Missile kill'])
    assert.notEqual(summary.stats,before.stats)
    assert.deepEqual(summary.stats.match(/\d+/g),['01','29','1','0'])
    assert.doesNotMatch(summary.stats,/[{}]/)
  }finally{setLanguage('en')}
  assert.deepEqual(describeResult(round.result),before)
})

test('the rival must reacquire after a ridge even in long-range duel mode',()=>{
  const cue={},sight=pursuit(cue,()=>{})
  const pilot=createFlight(0,{south:-1910}),enemy=createFlight(1)
  const tick=(seconds,covered=false,duel=true)=>{
    for(let i=0;i<seconds*60;i++)sight.observe(1/60,pilot,enemy,covered,1910,true,duel)
  }
  tick(3,false,false)
  assert(!sight.armed)
  tick(3)
  assert(sight.armed)
  tick(.2,true)
  assert(!sight.armed&&sight.blind)
  tick(1.2)
  assert.equal(cue.enemyLock,'acquiring')
  tick(3)
  assert(sight.armed)
})

function pass(ground,drift){
  const shell=new T.Group()
  shell.add(new T.Mesh(new T.BoxGeometry(6,2,12)))
  shell.position.z=-480
  const contacts=createContacts(shell),shot=runner()
  const s={east:0,altitude:130,south:0,motion:new T.Vector3(drift,0,-3)}
  shot.start(new T.Vector3(),new T.Quaternion(),480,[])
  for(let n=0;n<120;n++){
    shell.position.sub(s.motion)
    s.east+=s.motion.x;s.south+=s.motion.z
    const hit=shot.step(1/60,shell.position,[],1,contacts,s,ground)
    if(hit)return hit.touch
  }
}
test('outbound shot stays in world space after a player turn and cannot pass through a ridge',()=>{
  for(const drift of [0,2,-3]){
    assert.equal(pass(()=>0,drift),'mesh')
    assert.equal(pass((x,z)=>z< -260&&z> -268?200:0,drift),'terrain')
  }
})

test('the HUD can paint both the first kill and the following practice target',async()=>{
  const text=[]
  const context=new Proxy({fillText:t=>text.push(t),createRadialGradient:()=>({addColorStop(){}})},
    {get:(obj,key)=>obj[key]??(()=>{})})
  Object.assign(globalThis,{innerWidth:1280,innerHeight:720,devicePixelRatio:1,document:{getElementById:()=>null},
    Path2D:class{},matchMedia:()=>({matches:false})})
  const {createHUD}=await import('../public/src/hud.js')
  const hud=createHUD({dataset:{},getContext:()=>context})
  const state=createFlight(0,{elapsed:24,view:0,focus:{rival:'su57',phase:'destroyed',hits:1,after:1,kind:'medium'}})
  hud.update(state,1/60,0,'idle')
  assert(text.includes('TARGET DESTROYED')&&text.some(t=>/^KILL +01$/.test(t)))
  Object.assign(state.focus,{phase:'focus',distance:600,dx:0,dz:-600,x:.5,y:.45,size:.04,progress:.15})
  hud.update(state,1/60,0,'idle')
  assert(text.includes('SU-57'))
})
