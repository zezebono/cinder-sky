import {t} from './i18n.js'
// Key edges are simulation ticks, not wall-clock timers.
// A replay has its own frame, input clock, AI and debris randomness.
export const hz=60, duration=20
export const shots={
  R01:{title:'Sunset cruise',sky:4,t:2,altitude:2300,look:[-133,-43,1.37]},
  R02:{title:'Cloud crossing',sky:5,t:4.65,east:500,south:-2900,altitude:620,speed:291,inputs:[[1,'ArrowUp',360],[8,'ShiftLeft',450]]},
  R03:{title:'Lake flyby',sky:2,t:3,altitude:82,speed:310,look:[0,-7,.965],inputs:[[1,'ShiftLeft',342],[268,'ArrowUp',394]]},
  R04:{title:'Afterburner',sky:1,t:2,altitude:1310,speed:298,look:[-38,-27,1.4],inputs:[[16,'ShiftLeft',480]]},
  R05:{title:'High-speed turn',sky:0,t:4.25,altitude:1800,speed:288,inputs:[[12,'ShiftLeft',321],[52,'KeyA',288],[108,'ArrowUp',278],[320,'KeyD',390]]},
  R06:{title:'Cobra and loop',sky:2,t:2.5,altitude:1480,inputs:[[20,'KeyE',80],[24,'ArrowUp',29],[36,'ArrowUp',100],[125,'ShiftLeft',385]]},
  R07:{title:'Missile and flares',sky:2,t:5,altitude:1450,practice:'attack',inputs:[[119,'KeyJ',120]]},
  R08:{title:'Gun hit and crash',sky:0,t:3,practice:'defend',inputs:[[103,'ArrowDown',480]]},
  R09:{title:'Cockpit combat',sky:2,t:4.65,altitude:1700,hud:true,view:4,practice:'attack',inputs:[[64,'KeyJ',65],[196,'KeyD',260]]},
  R10:{title:'Online merge',sky:2,t:4.65,altitude:1800,hud:true,practice:'network',inputs:[[154,'KeyJ',155],[340,'KeyA',464]]}
}
export const passes=['final','wire','clay','material']
export function passName(value){
  return value==='wireframe'?'wire':passes.includes(value)?value:'final'
}
export function toTick(seconds){
  const time=Number(seconds)
  if(!Number.isFinite(time)||time<0||time>duration)throw RangeError(t('Replay time must be between 0 and 20 seconds.'))
  return Math.round(time*hz)
}
export function shotOptions(params){
  const key=params.get('replay')||params.get('qaFrame')||'R01'
  if(!Object.hasOwn(shots,key))throw RangeError(t('Unknown scene. Choose R01–R10.'))
  const shot=shots[key],seed=params.get('seed')??'1328'
  if(!/^\d{1,10}$/.test(seed)||Number(seed)>4294967295)throw RangeError(t('Invalid seed.'))
  const sky=params.has('sky')?Number(params.get('sky')):shot.sky
  if(!Number.isInteger(sky)||sky<0||sky>5)throw RangeError(t('Choose a sky from 0 to 5.'))
  return {scene:key,jet:params.get('jet')==='su57'?'su57':'f22',sky,seed:Number(seed),
    pass:passName(params.get('pass')),hud:params.has('hud')?params.get('hud')==='1':!!shot.hud,tick:toTick(params.get('t')??shot.t)}
}
export function randomStream(seed,name){
  let n=(seed^({formation:0,duel:0xe1a78b1,crash:0x7945abc9,wreck:0x485da3a}[name]??0))>>>0
  return ()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296)
}
export function edges(shot){
  return (shot.inputs??[]).flatMap(([start,key,end])=>[[start,key,true],[end,key,false]]).sort((a,b)=>a[0]-b[0])
}
export function timings(values){
  if(values.length===0||!values.every(x=>Number.isFinite(x)&&x>0))throw Error(t('No valid frame samples.'))
  const sorted=values.slice().sort((a,b)=>a-b)
  const frames=values.length,ms=values.reduce((a,b)=>a+b,0)
  const pct=q=>+sorted[Math.ceil(q*frames)-1].toFixed(2)
  return {frames,seconds:+(ms/1000).toFixed(3),fps:+(frames*1000/ms).toFixed(1),
    p50Ms:pct(.5),p95Ms:pct(.95),p99Ms:pct(.99),hitches:values.filter(x=>x>50).length}
}
