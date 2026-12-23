// Practice AI. It flies towards a sighting or a short extrapolation of the
// last sighting. Search never receives the pilot's hidden control inputs.
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a))
const clamp01=x=>Math.max(0,Math.min(1,x))

// Signed projection onto a nose or velocity axis. Heading alone doesn't
// reverse when the aircraft goes over the top of a pitch loop.
function along(x,y,z,heading,elevation){
  return (-x*Math.sin(heading)-z*Math.cos(heading))*Math.cos(elevation)+y*Math.sin(elevation)
}

// Remember the last visible pass. The faster a pursuer is closing and the
// less time it has to reach the sighting, the more it carries its speed
// through that point. Distant and crossing contacts leave room to turn.
function planBreakaway(s,self,x,y,z,d,side,forced){
  const course=self.heading+(self.slip??0)
  const aim=along(x,y,z,course,self.pathAngle??self.pitch)/d
  const track=s.heading+(s.slip??0),path=s.pathAngle??s.pitch
  const speed=self.speed*aim
  const closing=speed-s.speed*along(x,y,z,track,path)/d
  // Time to the last known position, not time to intercept the moving jet.
  const time=d/Math.max(1,speed)
  const near=clamp01((5.7-time)/1.5)
  const aligned=clamp01((aim-.87)/.11)
  const carry=forced?clamp01((8.7-time)/1.9)*aligned*Math.max(near,clamp01(closing/32)):0
  const lead=Math.min(3,time*.5)*s.speed*Math.cos(path)
  const bearing=Math.atan2(-x+lead*Math.sin(track),-z+lead*Math.cos(track))
  const duration=4.7+carry*Math.max(1.8,Math.min(4.7,time-2.5))
  return {age:0,duration,side,carry,course:bearing,speed:self.speed+(324-self.speed)*near}
}

// Terrain and aircraft share the same east/south coordinates. Only test the
// interior of the segment: the aircraft contact tests own its endpoints.
export function screened(ground,s,dx,dy,dz){
  if(ground.screened)return ground.screened(s,dx,dy,dz)
  // Procedural practice surfaces may only provide a height function.
  const n=Math.min(2048,Math.max(2,Math.ceil(Math.hypot(dx,dz)/2)))
  for(let i=1;i<n;i++){
    const f=i/n
    if(ground(s.east+f*dx,s.south+f*dz)>=s.altitude+f*dy)return true
  }
  return false
}

export function pursuit(cue,sound){
  const seen={},estimate={}
  let known,blind,blindAge,delay,lossTime,strain,alert,attackTime,paintStop
  let trail,breakaway,rest
  function silence(){
    if(typeof paintStop==='function')paintStop()
    paintStop=null
  }
  function reset(){
    silence()
    known=blind=false
    blindAge=delay=lossTime=strain=alert=attackTime=0
    trail=rest=0
    breakaway=null
    cue.onTail=false
    cue.enemyLock='off'
    cue.enemyReason=''
    cue.enemyProgress=0
  }
  reset()
  function remember(s){
    known=true
    blind=false
    blindAge=0
    Object.assign(seen,{east:s.east,south:s.south,altitude:s.altitude,
      heading:s.heading,pitch:s.pitch,pathAngle:s.pathAngle??s.pitch,speed:s.speed})
    Object.assign(estimate,seen)
  }
  function search(h,self){
    if(!known)remember(self)
    blind=true
    blindAge+=h
    const t=blindAge
    const glide=seen.speed*Math.cos(seen.pathAngle)*t
    const drift=1-Math.exp(-t)
    // Keep flying through the last observed course. After a short coast,
    // sweep each side of that course without turning towards a hidden jet.
    estimate.east=seen.east-Math.sin(seen.heading)*glide
    estimate.south=seen.south-Math.cos(seen.heading)*glide
    estimate.altitude=seen.altitude+seen.speed*Math.sin(seen.pathAngle)*drift
    estimate.heading=seen.heading+.37*drift*Math.sin(1.31*t)
    estimate.pitch=seen.pitch*(1-drift)
  }
  function observe(h,s,self,covered,d,enable,duel=false){
    delay=Math.max(0,delay-h)
    lossTime=Math.max(0,lossTime-h)
    const held=cue.enemyLock==='locked'
    const trying=cue.enemyLock==='acquiring'
    const x=s.east-self.east,y=s.altitude-self.altitude,z=s.south-self.south
    const yaw=wrap(Math.atan2(-x,-z)-self.heading)
    const rise=Math.atan2(y,Math.hypot(x,z))-self.pitch
    const angle=Math.hypot(yaw,rise)
    rest=Math.max(0,rest-h)
    if(breakaway){
      breakaway.age+=h
      if(breakaway.age>=breakaway.duration)breakaway=null
    }
    // A crossing aircraft, or one merely pointing in the same direction,
    // has not established a tail chase. Measure both pilots' bearings.
    const aft=along(x,y,z,s.heading,s.nose??s.pitch)
    const trailing=duel&&enable&&!blind&&!covered&&angle<.61&&aft>.61*d&&d<=2400
    trail=trailing?trail+h:0
    cue.onTail=trail>.25
    // A brief stick tap or engine spool is harmless. Count sustained
    // departures from the last contact, using measured motion only.
    const spin=Math.abs(s.maneuverRate??0)
    const dodge=(s.maneuverKind==='roll'&&spin>2.45)||
      (s.maneuverKind==='cobra'&&(spin>.76||s.nose-s.pathAngle>.21))
    const turning=Math.abs(s.yawRate??0)>.105||
      Math.abs(s.normalG-1)>4.5||Math.abs(s.bank)>(trailing?.77:.97)&&Math.abs(s.bankRate??0)>.32
    const accelerating=s.acceleration>12&&(trailing||s.speed-self.speed>2.4)
    const braking=trailing&&s.acceleration< -9
    // Hidden inputs must not change the next acquisition window.
    const stress=covered||blind?'':dodge?'evade':braking?'brake':turning?'turn':accelerating?'accel':''
    const limit=dodge ? .165 : turning&&trailing ? .24 : turning ? .31 : .32
    strain=stress?Math.min(1,strain+h/limit):Math.max(0,strain-3*h)
    // Commit to the old pass instead of mirroring every speed change.
    // Once committed the pilot gets no updates from the hidden aircraft.
    // Unopposed runs last long enough for multiple attacks before a reset.
    const forced=strain>=1&&!!stress
    if(cue.onTail&&!rest&&(forced||trail>12&&d<760)){
      const side=Math.abs(s.bank)>.36?-Math.sign(s.bank):yaw>0?-1:1
      breakaway=planBreakaway(s,self,x,y,z,d,side,forced&&stress!=='accel')
      delay=breakaway.duration
      rest=delay+4
      cue.onTail=false
    }
    const maxDistance=duel?2400:held?1120:1010
    const reason=covered?'terrain':
      breakaway?stress||'extend':
      d<(held?285:330)||d>maxDistance?'range':
      angle>(held ? .32 : .228)?'angle':strain>=1?stress:''
    if((held||trying)&&reason){
      if(held||cue.enemyProgress>.32){
        cue.enemyReason=held?reason:''
        lossTime=held?1.48:0
        if(!breakaway)delay=reason==='terrain' ? .85 : reason==='accel'?2.15:1.78
      }
      cue.enemyProgress=0
      attackTime=0
      silence()
    }
    // A formation target can look back at the player. Once it actually
    // loses a contact, it must find it again in its forward search sector.
    // In open combat a second pass may start several kilometres away.
    // A new radar contact is not an instant lock. The same forward cone,
    // acquisition time and terrain masking still apply to weapon release.
    const outside=duel?d>800&&angle>1.57&&blindAge<4:angle>.67||d>1230
    const concealed=covered||!!breakaway||delay>0||(blind&&outside)
    if(concealed)search(h,self)
    else remember(s)
    if(!enable||concealed||reason){
      cue.enemyLock=!enable?'off':lossTime>0?'lost':'search'
      if(!lossTime)cue.enemyReason=''
      cue.enemyProgress=0
      attackTime=0
      alert=0
      silence()
      return
    }
    cue.enemyReason=''
    cue.enemyProgress=Math.min(1,cue.enemyProgress+h/1.05)
    if(cue.enemyProgress<1){
      cue.enemyLock='acquiring'
      return
    }
    cue.enemyLock='locked'
    attackTime+=h
  }
  function warn(h,ready){
    if(cue.enemyLock!=='locked'){silence();alert=0;return}
    alert-=h
    // Play the lock transition even while reloading. Repeat only when
    // there is a live launch threat, including the next attack window.
    if(attackTime<=h||ready&&alert<=0){
      silence()
      paintStop=sound('painted')
      alert=.88
    }
  }
  return {reset,observe,warn,get blind(){return blind},
    get breakaway(){return breakaway},
    get target(){return known?estimate:null},get armed(){return attackTime>=1.64}}
}

// Only uninterrupted visibility builds a lock. Brief glimpses between
// successive ridges cannot restore the old solution or replay its tone.
export function trackContact(cue,dt,side,rise){
  const held=cue.locked
  cue.lost=Math.max(0,cue.lost-dt)
  const outside=Math.hypot(side/.212,rise/.21)>1
  // The camera controls the edge indicator. The nose controls the radar.
  if(cue.covered||cue.distance>cue.limit||outside){
    if(cue.covered&&(cue.progress>0||cue.clearDelay>0))cue.clearDelay=.14
    cue.progress=0
    cue.locked=false
    cue.tracking=cue.covered?'hidden':cue.off?'edge':cue.distance>cue.limit?'far':'outside'
    if(held){cue.breaks++;cue.lost=.72}
  }else{
    const delay=Math.min(dt,cue.clearDelay||0)
    cue.clearDelay=(cue.clearDelay||0)-delay
    cue.progress=Math.min(1,cue.progress+(dt-delay)/.46)
    cue.locked=cue.progress>=1-1e-10
    if(cue.locked)cue.progress=1
    cue.tracking=cue.locked?'locked':'focus'
    if(!held&&cue.locked)cue.lost=0
  }
  return !held&&cue.locked
}
