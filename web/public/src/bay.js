import * as T from 'three'
import {makeHatch} from './hatch.js'
import {createProp,createAnimatedProp} from './prop.js'

// Keyframes for a reusable, purely visual arcade sequence. The animation
// advances with the scene clock so that help, hiding the tab, and recording
// at a fixed frame rate all pause/advance the same set of poses.
const OPEN=.60, LEAVE=.92, FLASH=1.29, CLOSE=1.59, SHUT=2.12, END=2.72
export function bayAnimation(scene,craft,terrainDepth){
  const sets=new WeakMap()
  const flying=createAnimatedProp(terrainDepth)
  const origin=new T.Vector3(),travel=new T.Vector3(),drift=new T.Vector3()
  const released=new T.Quaternion()
  const spill=new T.PointLight(0xffab5e,0,4.7,2)
  scene.add(flying.body,spill)
  flying.body.visible=false
  let rig,slot=0,elapsed=0,phase='idle',others=0,cut=false
  let cue=()=>{}, inspecting=false, lidTime=0
  // Asymmetric curves keep the brief arc readable and soften the last
  // few degrees. Inspect mode shares the very same first half of the shot.
  const clamp=T.MathUtils.clamp
  const ease=x=>x*x*(3-2*x)
  function lids(t,all=false){
    const a=clamp(t/OPEN,0,1)
    const b=clamp((t-CLOSE)/(SHUT-CLOSE),0,1)
    const rise=ease(a+.46*a*(1-a))
    const fall=ease(b-.28*b*(1-b))
    const f=rise*(1-fall)
    rig.set(f,all?-1:rig.slots[slot].cell,others)
    for(const prop of rig.props){
      if(prop.parent.visible&&prop.visible)prop.userData.illumination(.135+.416*f)
    }
  }
  function report(name){
    const mount=rig.slots[slot]
    cue(name,mount?.position[0]??0,mount?.kind??'medium')
  }
  function inspect(){
    if(!rig||phase!=='idle')return
    inspecting=!inspecting
    cue(inspecting?'unfold':'shut')
  }
  function cancel(){
    phase='idle'
    cut=false
    inspecting=false;lidTime=0
    spill.intensity=0
    elapsed=others=0
    flying.body.visible=false
    flying.trail.userData.animate(-1)
    if(rig){
      rig.set(0)
      for(const prop of rig.props)prop.visible=true
    }
  }
  function bind(root,second){
    cancel()
    if(!sets.has(root)){
      const bay=makeHatch(root,second)
      bay.next={medium:0,short:0}
      bay.groups={medium:[],short:[]}
      bay.props=bay.slots.map(({liner,position,scale,style},i)=>{
        const body=createProp(style)
        const {kind,cell}=bay.slots[i]
        bay.groups[kind].push(i)
        body.userData.kind=kind
        body.userData.cell=cell
        body.name+=' '+(i+1)
        body.position.fromArray(position)
        body.scale.fromArray(scale)
        liner.add(body)
        return body
      })
      sets.set(root,bay)
    }
    rig=sets.get(root)
    rig.set(0)
    slot=-1
  }
  function start(kind='medium'){
    if(!rig||phase!=='idle')return false
    const choices=rig.groups[kind]
    if(!choices?.length)return false
    slot=choices[rig.next[kind]]
    rig.next[kind]=(rig.next[kind]+1)%choices.length
    flying.body.geometry=rig.props[slot].geometry
    flying.body.userData.kind=kind
    others=ease(lidTime/OPEN+.46*(lidTime/OPEN)*(1-lidTime/OPEN))
    elapsed=lidTime
    phase=elapsed>=OPEN?'open':'opening'
    if(!lidTime)report('unfold')
    inspecting=false;lidTime=0
    return true
  }
  function animate(dt,state,motion){
    if(phase==='idle'){
      const next=clamp(lidTime+(inspecting?dt:-dt),0,OPEN)
      if(next!==lidTime){lidTime=next;lids(lidTime,true)}
      return
    }
    const last=elapsed,t=elapsed+=dt
    if(t>=END){cancel();return}
    others=Math.max(0,others-dt/OPEN)
    lids(t)
    phase=t<OPEN?'opening':t<LEAVE?'open':t<CLOSE?'release':'closing'
    if(last<LEAVE&&t>=LEAVE)report('eject')
    if(last<CLOSE&&t>=CLOSE)report('shut')
    if(last<SHUT&&t>=SHUT)report('latch')
    if(t<LEAVE)return
    const {body,trail}=flying
    rig.props[slot].visible=false
    // The separate cockpit set is centred on the eye, not the exterior origin.
    // Keep exterior geometry and its local light out of the instrument panel.
    body.visible=!cut&&state.view!==4
    if(last<FLASH){
      const q=T.MathUtils.clamp((t-LEAVE)/(FLASH-LEAVE),0,1)
      body.userData.illumination(.551+.449*T.MathUtils.smoothstep(q,.1,.8))
      rig.props[slot].getWorldPosition(body.position)
      body.position.add(drift.set(0,-1.56*q*q*(1.6-.6*q),-.22*q*q).applyQuaternion(craft.quaternion))
      body.quaternion.copy(craft.quaternion)
      body.scale.copy(rig.props[slot].scale)
      if(t>=FLASH){
        origin.copy(body.position)
        released.copy(body.quaternion)
        drift.set(0,0,0)
        travel.copy(motion??drift).multiplyScalar(state.flight&&dt>0?1/dt:0)
        report('whoosh')
      }
    }
    const age=t-FLASH
    if(age>=0){
      body.quaternion.copy(released)
      // Move the detached prop in scene space. Changing the camera or
      // banking the ship no longer rotates the outgoing light streak.
      if(state.flight&&motion)drift.addScaledVector(motion,Math.min(1,age/dt||0))
      const drop=4.88*age/(1+2.45*age)
      body.position.set(0,-drop,-age*(1.5+75*age))
        .applyQuaternion(body.quaternion).add(origin).addScaledVector(travel,age).sub(drift)
      body.scale.copy(rig.props[slot].scale).multiplyScalar(1-T.MathUtils.smoothstep(age,1.04,1.43))
      spill.position.set(0,0,1.8).applyQuaternion(released).add(body.position)
      spill.intensity=body.visible?(6.8+.85*Math.cos(72*age))*(1-T.MathUtils.smoothstep(age,.015,.33)):0
    }
    body.rotateX(-.067*T.MathUtils.smoothstep(t,LEAVE,FLASH)*(1-T.MathUtils.smoothstep(age,0,.38)))
    trail.userData.animate(age)
  }
  // Hand off the foreground artwork once it clears the player model.
  function cutToLight(origin,rotation){
    if(cut||elapsed<FLASH+.39)return false
    origin.copy(flying.body.position)
    rotation?.copy(released)
    cut=true
    flying.body.visible=false
    return true
  }
  return {bind,animate,cancel,start,inspect,cutToLight,
    get outgoing(){return !cut&&elapsed>=FLASH?flying.body.position:null},
    get inspecting(){return inspecting},onCue(fn){cue=fn},get phase(){return phase}}
}
