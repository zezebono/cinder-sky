// One arcade opponent shot at a time. The scenery origin moves with the
// player. Integrate the projectile independently and sweep both poses.
import {Vector3,MathUtils} from 'three'
import {shotTerrain} from './shotTerrain.js'
import {passArt} from './passArt.js'
const vec=()=>new Vector3()
const ramp=MathUtils.smoothstep

export function inbound(scene,camera,ground,sound,terrainDepth){
  const art=passArt(scene,camera,terrainDepth),trace=shotTerrain()
  const position=vec(),direction=vec(),start=vec(),forward=vec(),relative=vec()
  const desired=vec(),step=vec(),nearest=vec(),aim=vec(),lastTip=vec(),old=vec()
  const shot={position,direction,speed:470,age:0,passed:false}
  const ui={status:'idle',gap:0,closest:Infinity,time:null,hold:0,count:0,side:0}
  let flying,wait,free,flare,previous,beep,approach
  function reset(){
    art.reset()
    flying=free=false
    wait=beep=0
    ui.active=ui.seeking=false
    flare=previous=null
    Object.assign(ui,{status:'idle',gap:0,closest:Infinity,time:null,hold:0,count:0,side:0})
  }
  reset()
  function fire(partner){
    position.set(.52,-1.35,.3).applyQuaternion(partner.quaternion).add(partner.position)
    direction.copy(forward)
    shot.age=0
    flying=true
    free=shot.passed=false
    approach=false
    beep=0
    wait=7.5
    flare=previous=null
    Object.assign(ui,{status:'tracking',gap:position.length(),closest:Infinity,time:null,hold:0,side:0})
    ui.count++
    sound('hostileLaunch',position.clone().applyMatrix4(camera.matrixWorldInverse).x,ui.gap)
  }
  function finish(status){
    flying=false
    ui.status=status
    ui.time=null
    ui.hold=1.26
  }
  function move(h,s,contacts,stars,onHit,onSpark,duel){
    const p=position
    shot.age+=h
    start.copy(p)
    trace.begin(s,start)
    const range=trace.from.length()
    // The flare heads in the scene are also the decoys tested below.
    // A launched projectile has its own limited view. Breaking the
    // opponent's lock cannot erase a shot or negate a later collision.
    if(!free&&!flare){
      const crossing=range>16&&range<118&&Math.abs(s.maneuverRate??0)>3.12
      const turn=range>16&&range<145&&Math.abs(s.yawRate??0)>.16
      if(crossing||turn||trace.masked(ground,aim.set(0,0,0)))free=true
    }
    if(!free&&!flare&&range<325&&range>52){
      for(const tip of stars){
        // During a head-on pass the flare trails behind the player. A
        // small window lets the seeker pull away before crossing the jet.
        const window=duel?range+55:range
        if(tip.live&&tip.p.length()>14&&tip.p.distanceToSquared(trace.from)<window*window&&
          !trace.masked(ground,tip.p)){
          flare=tip
          break
        }
      }
    }
    if(flare&&(!flare.live||trace.masked(ground,flare.p))){free=true;flare=null}
    if(!free){
      if(flare)aim.copy(flare.p)
      else aim.set(0,0,0)
      // An ordinary pursuit follows the player's movement quite closely.
      // Fast rotation disrupts it only while closing. A loaded roll or a
      // hard pitch-up has to move the aircraft clear of the old path.
      const close=1-ramp(range,195,380)
      const roll=s.maneuverKind==='roll'?ramp(Math.abs(s.maneuverRate),1.1,3.45):0
      const pitch=s.maneuverKind==='cobra'?ramp(s.nose-s.pathAngle,.1,.31):0
      const lag=flare ? .038 : .048+close*(1.9*roll+.37*pitch)
      desired.subVectors(aim,p)
      if(flare&&previous===flare)relative.subVectors(aim,lastTip).add(s.motion)
      else relative.copy(s.motion)
      relative.multiplyScalar(1/h)
      const closing=Math.max(80,shot.speed-relative.dot(direction))
      desired.setLength(closing).add(relative).normalize()
      const turn=direction.angleTo(desired)
      const amount=Math.min(-Math.expm1(-h/lag),h*(flare?1.85:.64)/Math.max(.0001,turn))
      direction.lerp(desired,amount).normalize()
      if(range<16||turn>1.47)free=true
    }
    p.addScaledVector(direction,h*shot.speed).sub(s.motion)
    step.subVectors(p,start)
    const f=MathUtils.clamp(-start.dot(step)/Math.max(1e-10,step.lengthSq()),0,1)
    nearest.copy(start).addScaledVector(step,f)
    ui.gap=p.length()
    if(nearest.length()<ui.closest){
      ui.closest=nearest.length()
      ui.side=nearest.x*Math.cos(s.heading)-nearest.z*Math.sin(s.heading)
    }
    const hit=contacts.cross(start,p)
    let first=contacts.fraction??Infinity,spark=false
    // Sweep the lit tip as well, resolving the earliest contact when a
    // frame spans both a flare and a moving aircraft triangle.
    if(flare){
      if(previous===flare)old.subVectors(start,lastTip)
      else old.subVectors(trace.from,flare.p)
      relative.subVectors(p,flare.p).sub(old)
      const t=MathUtils.clamp(-old.dot(relative)/Math.max(1e-10,relative.lengthSq()),0,1)
      lastTip.copy(flare.p)
      previous=flare
      if(t<first&&old.addScaledVector(relative,t).lengthSq()<2.4**2){
        first=t
        spark=true
      }
    }
    const impact=trace.impact(ground,p,first)
    if(impact!==Infinity){
      p.copy(nearest.lerpVectors(trace.from,p,impact))
      ui.gap=p.length()
      if(shot.passed)flying=false
      else finish('terrain')
      return false
    }
    if(spark){
      p.copy(nearest.lerpVectors(trace.from,p,first))
      finish('flare')
      onSpark(p,flare)
      return false
    }
    if(hit){
      finish('hit')
      return onHit(hit,'missile')
    }
    const remaining=-p.dot(step)*h/Math.max(1e-10,step.lengthSq())
    if(!shot.passed){
      ui.time=Math.max(0,remaining)
      if(!approach&&remaining>0&&remaining<=.18&&!flare){
        approach=true
        nearest.copy(p).addScaledVector(step,remaining/h)
        const side=nearest.x*Math.cos(s.heading)-nearest.z*Math.sin(s.heading)
        if(nearest.length()<75)sound('approach',side,nearest.length(),{speed:step.length()/h,height:nearest.y,lead:remaining})
      }
      if(remaining<=0){
        free=true
        // Wait until even the nose and tail are clear before reporting a miss.
        if(ui.gap>13){
          shot.passed=true
          ui.status='passed'
          ui.time=null
          ui.hold=1.45
          if(ui.closest<75)sound('pass',ui.side,ui.closest,{speed:step.length()/h,height:nearest.y})
        }
      }else if((beep-=h)<=0){
        sound('warning')
        beep=.12+.33*ramp(remaining,.18,1.9)
      }
    }
    if((shot.passed&&ui.gap>680)||shot.age>7){
      if(shot.passed)flying=false
      else finish('expired')
    }
    return false
  }
  function update(dt,s,partner,contacts,stars,onHit,onSpark,allow,duel=false){
    if(!(dt>0))return false
    ui.hold=Math.max(0,ui.hold-dt)
    wait=Math.max(0,wait-dt)
    if(!ui.hold&&!flying&&ui.status!=='idle')ui.status='idle'
    let lost=false
    if(flying){
      lost=move(dt,s,contacts,stars,onHit,onSpark,duel)
    }else if(!wait&&allow&&partner.visible){
      forward.set(0,0,-1).applyQuaternion(partner.quaternion)
      fire(partner)
      contacts.reset()
    }
    ui.active=flying
    ui.seeking=flying&&!free&&!flare
    if(flying){
      ui.dx=position.x;ui.dz=position.z
      ui.vx=direction.x*shot.speed;ui.vz=direction.z*shot.speed
    }
    art.update(dt,s,flying?shot:null)
    return lost
  }
  function stop(){
    if(ui.status!=='hit')reset()
    else art.reset()
  }
  return {update,reset,stop,ui,get closing(){return flying&&!shot.passed},get ready(){return !flying&&wait<=1.64}}
}
