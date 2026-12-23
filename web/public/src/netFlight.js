// The browser owning a jet flies it and applies damage to it. Only the
// shooter sweeps outgoing projectiles against the moving target and flares.
// Positions on the wire are absolute. Hit coordinates are in aircraft space.
import * as T from 'three'
import {createFlight} from './flight.js'
import {spawnDuelRival} from './duelPilot.js'
import {passArt} from './passArt.js'
import {createFestival} from './festival.js'
import {shotTerrain,effectMaterial} from './shotTerrain.js'

const vec=()=>new T.Vector3()
const wrap=x=>Math.atan2(Math.sin(x),Math.cos(x))
const inRange=(x,min,max)=>Number.isFinite(x)&&x>=min&&x<=max
const triple=(a,bound)=>Array.isArray(a)&&a.length===3&&a.every(x=>inRange(x,-bound,bound))
const unit=a=>triple(a,1.01)&&Math.abs(Math.hypot(...a)-1)<.01
const panel=/^(body|bow|(wing|tip|tail|fin|flap|rear)[LR])$/
const bounds={
  east:4000000,altitude:11000,south:4000000,heading:4,pitch:4,bank:4,
  pathAngle:4,slip:4,speed:1600,power:2,normalG:200,bankRate:50,aoa:10,
  separation:2,damage:1,lock:1
}
const keys=Object.keys(bounds)
export const staleAfter=.5
// Optional appearance fields never participate in flight or impact handling.
const engines=['engineL','engineR']
const engineLevel=x=>inRange(x,0,1)&&x>0?x:0
const world=(s,p)=>[s.east+p.x,s.altitude+p.y,s.south+p.z]
const local=(out,s,p)=>out.set(p[0]-s.east,p[1]-s.altitude,p[2]-s.south)
function validRound(body){
  return triple(body?.p,4000000)&&triple(body.v,900)&&inRange(Math.hypot(...body.v),550,910)
}
function validPose(packet){
  const p=packet.pose
  return p&&keys.every(k=>inRange(p[k],-bounds[k],bounds[k]))&&p.speed>=0&&p.lock>=0&&p.damage>=0&&
    (!packet.missile||validRound(packet.missile))&&Array.isArray(packet.guns)&&
    packet.guns.length<=5&&packet.guns.every(validRound)
}
function validHit(m){
  return (m.weapon==='gun'||m.weapon==='missile')&&typeof m.panel==='string'&&panel.test(m.panel)&&
    triple(m.at,15)&&unit(m.normal)&&unit(m.direction)
}

export function createNetFlight(link,pilot,ground,remote=null){
  let rival=remote
  if(!rival){
    const host=link.seat==='host',lead=createFlight(host?pilot.plane:1-pilot.plane,{altitude:1800})
    const other=spawnDuelRival(1-lead.plane,lead,ground)
    Object.assign(pilot,host?lead:other)
    rival=host?other:lead
  }
  let n=0,last=0,pose=null,age=0,sendIn=null,missile=null
  let reconnect=false,rebased=false
  const engineVisual={engineL:0,engineR:0}
  const events=[],velocity=vec().set(0,0,-rival.speed*Math.cos(rival.heading)),guns=[]
  function send(type,fields){link.send({type,n:++n,...fields})}
  function capture(dt,s,motion){
    // burst.advance has just advanced the new rounds for the first time.
    // Their previous endpoints are relative to the previous scene origin.
    if(dt>0)for(const p of s.burst?.traces??[]){
      if(p.swept&&p.age===dt&&guns.length<5){
        guns.push({p:world(s,vec().subVectors(p.last,motion)),v:p.dir.clone().multiplyScalar(860).toArray()})
      }
    }
  }
  function transmit(dt,s,lock,force=false){
    sendIn=sendIn===null?0:sendIn-dt
    if(!force&&sendIn>1e-6)return
    sendIn=Math.max(0,sendIn+.05)
    const snapshot={}
    for(const key of keys)snapshot[key]=s[key]
    const regions=s.integrity?.regions
    if(regions)for(const key of engines){
      const level=Math.round(engineLevel(regions[key])*100)/100
      if(level)snapshot[key]=level
    }
    snapshot.heading=wrap(s.heading)
    snapshot.pitch=wrap(s.pitch+(s.maneuver?.alpha??0))
    snapshot.bank=wrap(s.bank+(s.maneuver?.roll??0))
    snapshot.pathAngle=wrap(s.pathAngle)
    snapshot.lock=lock
    send('pose',{pose:snapshot,missile,guns:guns.splice(0)})
  }
  function launch(s,point,rotation){
    missile={p:world(s,point),v:vec().set(0,0,-640).applyQuaternion(rotation).toArray(),seeking:true}
    send('launch',{missile})
  }
  function move(s,point,dt,seeking){
    if(!missile||!dt)return
    const p=world(s,point)
    missile={p,v:p.map((x,i)=>(x-missile.p[i])/dt),seeking}
  }
  function finish(s,point,result){
    missile=null
    if(result.touch!=='mesh')send('intercept',{p:world(s,point),index:result.index??-1,
      status:result.touch==='spark'?'flare':result.touch==='terrain'?'terrain':'passed'})
  }
  function hit(at,target){
    send('hit',{...(target==null?{}:{target}),weapon:at.weapon,panel:at.panel,at:at.toArray(),
      normal:at.normal.toArray(),direction:at.direction.toArray()})
  }
  function flare(offset){send('flare',{offset:offset.toArray()})}
  // Squads validate one packet at a time to retain the server's ordering
  // across shooters. A private duel drains its single peer in one batch.
  function accept(m){
    if(!Number.isSafeInteger(m?.n)||m.n<=last)return false
    switch(m.type){
      case 'pose':
        if(!validPose(m))return false
        // Several snapshots can arrive in one frame. Keep the discontinuity
        // until advance() has applied the newest valid one.
        if(age>staleAfter)reconnect=true
        pose=m.pose
        // Every pose is a full snapshot, also for legacy peers. Reuse one
        // object per remote jet so a continuing fire keeps its source ID.
        for(const key of engines)engineVisual[key]=engineLevel(pose[key])
        rival.engineVisual=engineVisual.engineL||engineVisual.engineR?engineVisual:null
        age=0
        const course=pose.heading+pose.slip,flat=pose.speed*Math.cos(pose.pathAngle)
        velocity.set(-flat*Math.sin(course),pose.speed*Math.sin(pose.pathAngle),-flat*Math.cos(course))
        break
      case 'hit':
        if(!validHit(m))return false
        break
      case 'flare':
        if(!triple(m.offset,15))return false
        break
      case 'launch':
        if(!validRound(m.missile))return false
        break
      case 'intercept':
        if(!triple(m.p,4000000)||!['terrain','passed','flare'].includes(m.status)||
          !Number.isInteger(m.index)||!inRange(m.index,-1,5))return false
        break
      default:return false
    }
    last=m.n
    return true
  }
  function poll(){
    events.length=0
    for(const m of link.inbox.splice(0))if(accept(m))events.push(m)
    return events
  }
  function expire(){
    // Do not interpolate across time spent away from the simulation.
    // Preserve sequence numbers and any missile we already launched.
    pose=null
    age=Infinity
    sendIn=0
    guns.length=0
  }
  function advance(dt,cue,final=false){
    rebased=reconnect
    reconnect=false
    age+=dt
    cue.vx=velocity.x;cue.vy=velocity.y;cue.vz=velocity.z
    if(!pose)return
    // Keep closing motion continuous between 20 Hz poses. Limit prediction
    // after packet stalls and never fly an AI substitute for the other seat.
    const horizon=final?0:Math.min(age,.15)
    const k=final?1:-Math.expm1(-dt*22)
    for(const key of keys){
      if(key==='lock')continue
      // A stale pose has already left the map. Easing from that old point
      // can briefly reveal a pilot who has since moved behind a ridge.
      if(rebased){rival[key]=pose[key];continue}
      const axis=key==='east'?'x':key==='altitude'?'y':key==='south'?'z':null
      if(axis){
        const v=velocity[axis]
        if(!final&&age<=.15)rival[key]+=v*dt
        rival[key]+=(pose[key]+v*horizon-rival[key])*k
      }else if(key==='heading'||key==='pitch'||key==='bank'||key==='pathAngle'){
        rival[key]=wrap(rival[key]+wrap(pose[key]-rival[key])*k)
      }else rival[key]=pose[key]
    }
    cue.damage=rival.damage
  }
  return {rival,accept,poll,advance,expire,capture,transmit,launch,move,finish,hit,flare,
    get lock(){return pose&&age<staleAfter?pose.lock:0},get stale(){return age>staleAfter},get rebased(){return rebased}}
}

// Replay impacts through the original player skin, collision and damage
// path. Directions and normals in contacts.js are already aircraft-local.
export function decodeHit(m,shell){
  const point=vec().fromArray(m.at).applyQuaternion(shell.quaternion)
  point.direction=vec().fromArray(m.direction).normalize()
  point.normal=vec().fromArray(m.normal).normalize()
  point.panel=m.panel
  return point
}

// A pilot hears a single lock alarm regardless of how many jets are
// painting them. Its timer and loss message belong to the whole flight.
export function createLockWarning(sound){
  let paint=0,stop,loss=0
  function clearAlert(){
    if(typeof stop==='function')stop()
    stop=null
    paint=0
  }
  function alert(dt,cue,lock,state,partner,masked){
    const p=partner.position
    const nose=state.nose??state.pitch
    cue.onTail=lock>0&&(p.x*Math.sin(state.heading)+p.z*Math.cos(state.heading))*Math.cos(nose)-
      p.y*Math.sin(nose)>.61*cue.distance
    loss=Math.max(0,loss-dt)
    if(cue.enemyLock==='locked'&&lock<1){
      loss=1.2
      cue.enemyReason=masked?'terrain':''
    }
    cue.enemyProgress=lock
    cue.enemyLock=lock===1?'locked':lock?'acquiring':loss?'lost':'search'
    if(cue.enemyLock!=='lost')cue.enemyReason=''
    paint-=dt
    if(lock===1&&paint<=0){
      stop=sound('painted')
      paint=.88
    }else if(lock<1)clearAlert()
  }
  function reset(){clearAlert();loss=0}
  return {alert,reset}
}

// Reused across rematches. Tracers and the inbound missile are visual only:
// a network correction must never produce an extra collision or damage.
export function createNetArt(scene,camera,sound,ground,terrainDepth){
  const trail=passArt(scene,camera,terrainDepth)
  const mount={quaternion:new T.Quaternion()},flare=createFestival(scene,mount,camera,terrainDepth)
  const offset=vec(),origin=vec(),stars=flare.stars.map(()=>null)
  const tracers=new T.InstancedMesh(new T.SphereGeometry(1,6,4),
    effectMaterial({color:0xffd48a,transparent:true,opacity:.94,depthWrite:false,
      blending:T.AdditiveBlending,toneMapped:false},terrainDepth),20)
  tracers.frustumCulled=false
  tracers.name='Remote gunfire'
  scene.add(tracers)
  const marker=new T.Object3D(),along=vec().set(0,0,1),shots=[]
  const position=vec(),direction=vec(),goal=vec(),velocity=vec(),relative=vec(),shot={position,direction,age:0}
  const trace=shotTerrain()
  const lockWarning=createLockWarning(sound)
  let flying,beep,approach,silence
  function reset(){
    lockWarning.reset()
    beep=silence=0
    flying=approach=false
    tracers.visible=false
    shots.length=0
    trail.reset()
    flare.clear()
    stars.fill(null)
  }
  reset()
  function end(ui,status){
    flying=false
    Object.assign(ui,{active:false,seeking:false,status,time:null,hold:1.3})
  }
  function update(dt,state,partner,events,ui,intercepted){
    ui.hold=Math.max(0,ui.hold-dt)
    if(!ui.hold&&!flying)ui.status='idle'
    mount.quaternion.copy(partner.quaternion)
    for(const m of events){
      if(m.type==='flare'){
        offset.fromArray(m.offset)
        flare.emit(origin.copy(offset).applyQuaternion(mount.quaternion).add(partner.position),partner.visible)
        if(partner.visible)sound('flare')
      }
      if(m.type==='intercept'){
        end(ui,m.status)
        if(m.status==='flare')intercepted(local(origin,state,m.p),m.index)
        if(m.status==='passed'&&ui.closest<75)sound('pass',ui.side,ui.closest,{speed:640,height:position.y})
      }
      if(m.type==='hit'&&m.weapon==='missile')end(ui,'hit')
      if(m.type!=='pose'&&m.type!=='launch')continue
      if(m.type==='pose')for(const g of m.guns){
        if(shots.length>=20)break
        const p=local(vec(),state,g.p)
        if(partner.visible)sound('hostileGun',p.x*Math.cos(state.heading)-p.z*Math.sin(state.heading),p.length())
        // The received point is already relative to the current frame.
        shots.push({p:p.add(state.motion),v:vec().fromArray(g.v),age:0})
      }
      if(!m.missile){
        if(flying)end(ui,'expired')
        continue
      }
      local(goal,state,m.missile.p)
      velocity.fromArray(m.missile.v)
      silence=0
      if(!flying){
        flying=true
        approach=false
        shot.age=beep=0
        position.copy(goal)
        Object.assign(ui,{closest:Infinity,side:0,count:ui.count+1,hold:0})
        sound('hostileLaunch',origin.copy(position).applyMatrix4(camera.matrixWorldInverse).x,position.length())
      }
      ui.seeking=m.missile.seeking===true
    }
    flare.step(dt,state.motion,origin.copy(offset).applyQuaternion(mount.quaternion).add(partner.position),0,partner.visible)
    for(const [i,star] of flare.stars.entries())stars[i]=star.live?star.p:null
    tracers.count=0
    for(let i=shots.length-1;i>=0;i--){
      const {p,v}=shots[i]
      trace.begin(state,p)
      p.addScaledVector(v,dt).sub(state.motion)
      if((shots[i].age+=dt)>.83||trace.impact(ground,p)<=1){
        shots.splice(i,1)
        continue
      }
      marker.position.copy(p)
      marker.quaternion.setFromUnitVectors(along,direction.copy(v).normalize())
      marker.scale.set(.093,.093,6.8)
      marker.updateMatrix()
      tracers.setMatrixAt(tracers.count++,marker.matrix)
    }
    tracers.visible=tracers.count>0
    if(tracers.visible)tracers.instanceMatrix.needsUpdate=true
    if(flying&&(silence+=dt)>.3)end(ui,'expired')
    if(flying&&dt>0){
      shot.age+=dt
      direction.copy(velocity).normalize()
      relative.copy(velocity).addScaledVector(state.motion,-1/dt)
      goal.addScaledVector(relative,dt)
      position.addScaledVector(relative,dt).lerp(goal,-Math.expm1(-dt*34))
      const gap=position.length()
      const time=Math.max(0,-position.dot(relative)/Math.max(1,relative.lengthSq()))
      Object.assign(ui,{active:true,status:'tracking',gap,time,dx:position.x,dz:position.z,vx:velocity.x,vz:velocity.z})
      if(gap<ui.closest){
        ui.closest=gap
        ui.side=position.x*Math.cos(state.heading)-position.z*Math.sin(state.heading)
      }
      if(!approach&&time>0&&time<=.18&&gap<150){
        approach=true
        sound('approach',ui.side,gap,{speed:relative.length(),height:position.y,lead:time})
      }
      if((beep-=dt)<=0){
        sound('warning')
        beep=.12+.33*T.MathUtils.smoothstep(time,.18,1.9)
      }
    }
    trail.update(dt,state,flying?shot:null)
    return flying||shots.length>0
  }
  return {reset,alert:lockWarning.alert,update,stars,snuff(i){if(flare.stars[i])flare.stars[i].spent=true}}
}
