// Arcade handling state, shared by the two pilots. Coordinates and panel
// names come from the same local-space surface that produced the tear.
const unit=x=>Math.min(1,Math.max(0,x))
function fresh(){
  return {
    regions:{wingL:0,wingR:0,tailL:0,tailR:0,engineL:0,engineR:0,nose:0,body:0},
    limits:{roll:0,pitch:0,yaw:0,thrust:0,drag:0},
    hits:[],fins:0,planes:0,pull:0,drift:0,load:0,down:false
  }
}

export function regionAt(hit){
  const {panel='',x,z}=hit
  const side=/[LR]$/.test(panel)?panel.at(-1):x<0?'L':'R'
  if(/^(wing|tip|flap)/.test(panel))return 'wing'+side
  if(/^(tail|fin)/.test(panel))return 'tail'+side
  if(panel==='bow'||z< -3.8)return 'nose'
  if(!panel&&Math.abs(x)>2.6)return (z>4.4?'tail':'wing')+side
  if(panel.startsWith('rear')||z>2.3&&Math.abs(x)>.55)return 'engine'+side
  return 'body'
}

function recalculate(s,a){
  const r=a.regions,f=a.limits
  const wing=r.wingL+r.wingR,engine=r.engineL+r.engineR
  f.roll=unit(.72*wing+.22*r.body)
  f.pitch=unit(.72*a.planes+.18*wing+.41*r.nose+.28*r.body)
  f.yaw=unit(.82*a.fins+.18*a.planes+.28*engine)
  f.thrust=unit(.61*engine+.16*r.body)
  f.drag=unit(.58*r.body+.39*r.nose+.18*wing+.12*(a.fins+a.planes))
  // Positive bank turns left in the flight model. The pilot can trim
  // against a one-sided loss. Equal damage cancels the bias, not the loss.
  a.pull=.37*(r.wingL-r.wingR)+.055*(r.tailL-r.tailR)
  a.drift=.026*(r.engineL-r.engineR)+.012*(r.tailL-r.tailR)
  a.down=r.body>=1||r.nose>=1||wing>=1.38||engine>=1.67||
    a.planes>=1.58||a.load>=1
  const peak=Math.max(...Object.values(r))
  s.damage=a.down?1:Math.min(.98,Math.max(a.load,peak*.62))
}

// Accumulate both local loss and overall fatigue. A broken outer tip can
// leave the inboard surface intact. A severed central hull cannot fly.
export function takeHit(s,hit,record){
  const a=s.integrity??=fresh()
  if(a.down)return true
  const region=regionAt(hit),r=a.regions
  const incidence=unit(record?.incidence??(hit.normal&&hit.direction?
    -hit.normal.dot(hit.direction):.5))
  const missile=hit.weapon==='missile'
  const force=hit.force??(missile?.39+.82*incidence:.105+.205*incidence)
  const detached=!!record?.detached
  const span=unit((Math.abs(hit.x)-2.4)/4.6)
  let severity=force
  if(region.startsWith('wing'))severity*=1-.42*span
  if(region.startsWith('engine'))severity*=1.1
  if(region==='nose')severity*=.86
  if(detached){
    const lost=region==='body'||region==='nose'&&hit.z> -7?1:
      region.startsWith('wing')?.92-.59*span:.78
    severity=Math.max(severity,lost-r[region])
  }
  r[region]=unit(r[region]+severity)
  if(region.startsWith('tail')){
    if(hit.panel?.startsWith('fin'))a.fins+=severity
    else a.planes+=severity
  }
  a.load+=severity*(region==='body'?.88:region==='nose'?.71:.49)
  s.damageSide=Math.sign(hit.x)
  a.hits.push({x:hit.x,z:hit.z,region,severity:unit(severity),weapon:hit.weapon})
  if(a.hits.length>24)a.hits.shift()
  recalculate(s,a)
  return a.down
}

// A surface collision is terminal regardless of which panel touched.
// Preserve the hit history without manufacturing an airborne weapon hit.
export function crashFlight(s){
  const a=s.integrity??=fresh()
  a.down=true
  s.damage=1
  s.stalled=false
  s.maneuver=null
}

export function repairFlight(s){
  s.impact=null
  s.integrity=null
  s.wound=null
  s.damage=s.damageSide=0
}
