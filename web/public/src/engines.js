import {MathUtils,Vector3} from 'three'

// Both the healthy plume and leaking fuel start at the same aircraft-space lip.
export const outlets=[
  {x:.765,y:-.104,z:6.885,width:2.79,depth:1.91,height:6.08},
  {x:1.52,y:-.12,z:7.53,width:2.42,depth:2.42,height:6.32}
]
const fade=MathUtils.smoothstep
export function exhaustGain(damage=0){
  return 1-fade(damage,.08,.72)
}

export function engineTrails(fx){
  // Trail interpolation must never cross between nozzles, aircraft or lives.
  const ids=new WeakMap(),p=new Vector3()
  return function emit(s,q,dt){
    // A remote aircraft sends only the two visual strengths. It never
    // acquires local flight limits, damage authority or an invented wound.
    const health=s.integrity??s.engineVisual,r=health?.regions??health
    if(health?.down||!(r?.engineL||r?.engineR))return false
    let pair=ids.get(health)
    if(!pair)ids.set(health,pair=[{},{}])
    const {x,y,z}=outlets[Number(s.plane)]
    for(let side=0;side<2;side++){
      const damage=side?r.engineR:r.engineL
      if(!damage)continue
      const k=.15+.72*fade(damage,.04,.69)
      p.set(side?x:-x,y+.14,z-.21).applyQuaternion(q)
      p.x+=s.east;p.y+=s.altitude;p.z+=s.south
      fx.trail(p,dt,k,pair[side],true)
    }
    // Keep a subsequent wing tear as an independent, weaker smoke source.
    const last=health.hits?.at(-1)?.region
    return !s.integrity||last==='engineL'||last==='engineR'
  }
}
