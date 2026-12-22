// Data only. Key edges are simulation ticks, not wall-clock timers.
// A replay has its own frame, input clock, AI and debris randomness.
export const hz=60, duration=20
export const shots={
  R01:{title:'노을 속 순항',sky:4,t:2,altitude:2300,look:[-133,-43,1.37]},
  R02:{title:'구름층 통과',sky:5,t:4.65,east:500,south:-2900,altitude:620,speed:291,inputs:[[1,'ArrowUp',360],[8,'ShiftLeft',450]]},
  R03:{title:'산악 호수 저공 비행',sky:2,t:3,altitude:82,speed:310,look:[0,-7,.965],inputs:[[1,'ShiftLeft',342],[268,'ArrowUp',394]]},
  R04:{title:'애프터버너 가속',sky:1,t:2,altitude:1310,speed:298,look:[-38,-27,1.4],inputs:[[16,'ShiftLeft',480]]},
  R05:{title:'고속 급선회',sky:0,t:4.25,altitude:1800,speed:288,inputs:[[12,'ShiftLeft',321],[52,'KeyA',288],[108,'ArrowUp',278],[320,'KeyD',390]]},
  R06:{title:'코브라와 후방 루프',sky:2,t:2.5,altitude:1480,inputs:[[20,'KeyE',80],[24,'ArrowUp',29],[36,'ArrowUp',100],[125,'ShiftLeft',385]]},
  R07:{title:'미사일과 플레어',sky:2,t:5,altitude:1450,practice:'attack',inputs:[[119,'KeyJ',120]]},
  R08:{title:'기총 피격과 지상 충돌',sky:0,t:3,practice:'defend',inputs:[[103,'ArrowDown',480]]},
  R09:{title:'콕핏 교전',sky:2,t:4.65,altitude:1700,hud:true,view:4,practice:'attack',inputs:[[64,'KeyJ',65],[196,'KeyD',260]]},
  R10:{title:'온라인 교차 접근',sky:2,t:4.65,altitude:1800,hud:true,practice:'network',inputs:[[154,'KeyJ',155],[340,'KeyA',464]]}
}
export const passes=['final','wire','clay','material']
export function passName(value){
  return value==='wireframe'?'wire':passes.includes(value)?value:'final'
}
export function toTick(seconds){
  const t=Number(seconds)
  if(!Number.isFinite(t)||t<0||t>duration)throw RangeError('리플레이 범위는 0–20초입니다.')
  return Math.round(t*hz)
}
export function shotOptions(params){
  const key=params.get('replay')||params.get('qaFrame')||'R01'
  if(!Object.hasOwn(shots,key))throw RangeError('알 수 없는 장면입니다. R01–R10 중 선택하세요.')
  const shot=shots[key],seed=params.get('seed')??'1328'
  if(!/^\d{1,10}$/.test(seed)||Number(seed)>4294967295)throw RangeError('유효하지 않은 시드입니다.')
  const sky=params.has('sky')?Number(params.get('sky')):shot.sky
  if(!Number.isInteger(sky)||sky<0||sky>5)throw RangeError('조명 범위는 0–5입니다.')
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
  if(values.length===0||!values.every(x=>Number.isFinite(x)&&x>0))throw Error('유효한 프레임 표본이 없어요.')
  const sorted=values.slice().sort((a,b)=>a-b)
  const frames=values.length,ms=values.reduce((a,b)=>a+b,0)
  const pct=q=>+sorted[Math.ceil(q*frames)-1].toFixed(2)
  return {frames,seconds:+(ms/1000).toFixed(3),fps:+(frames*1000/ms).toFixed(1),
    p50Ms:pct(.5),p95Ms:pct(.95),p99Ms:pct(.99),hitches:values.filter(x=>x>50).length}
}
