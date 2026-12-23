// All coordinates are relative to the plane, including the keys for near-field light.
import {Euler,MathUtils as math} from 'three'
import {vec} from './render.js'
import {createFlight,advanceFlight} from './flight.js'
import {readFlightInput} from './flightInput.js'
const {clamp,damp}=math
export const keys=new Set()
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches
const turn=a=>Math.atan2(Math.sin(a),Math.cos(a))
const delta=vec(), aim=vec(),eye=vec()
const shoulderLimit=3*Math.PI/4
// A digital glance sweeps through the side view before reaching the tail.
// Keep this spring separate from the mouse pose so releasing the stick
// restores the pilot's chosen framing without drifting the flight path.
function glance(angle,target,rate,dt){
  if(!angle&&!target)return 0
  const next=damp(angle,target,15,dt)
  if(Math.abs(next-target)<.0001)return target||0
  return angle+clamp(next-angle,-rate*dt,rate*dt)
}
export function rig(app,inputs={}) {
  const {camera,craft,fx}=app
  const photo={angle:0,tilt:0,zoom:1,time:0,panel:0}
  const state={drawMap:app.drawMap,view:0,flight:false,lookYaw:0,lookPitch:0,...createFlight(app.plane),steps:[]}
  const stick={roll:0,pitch:0,boost:false,brake:false}
  const look={x:0,y:0}
  const lens={angle:0,tilt:.069,zoom:1,focus:0,roll:0,panel:0}
  const controls={angle:0,tilt:0,zoom:1}
  const gaze=new Euler(0,0,0,'YXZ')
  const velocity=vec(),drift=vec(),lag=vec()
  let tracking=false,flow=0,surge=0,proximity=0,passView=0
  const launchHeight=()=>[925,364,485,550,375,2050][app.sky]
  let tick=0,device=null
  function home(view=state.view){
    if(state.flight&&state.view!==view){
      lens.angle=lens.tilt=lens.panel=0
      lens.zoom=1
    }
    tracking=false
    state.lookYaw=state.lookPitch=0
    photo.angle=0;photo.tilt=0;photo.zoom=1;photo.panel=0
    device=null
    state.view=view
  }
  // An optional, raised inspection camera lets the player read both panes
  // around the centre grip. Home and flight still use the original eye.
  function panel(amount=1){
    if(state.view!==4||app.plane!==1)return
    photo.angle=0;photo.tilt=0;photo.zoom=1
    device=null
    photo.panel=clamp(amount,0,1)
  }
  // Frame the fitted hardware from the pilot's seat. Offsets stay relative
  // to the grip when changing airframes or looking around with the mouse.
  function controlPose(){
    const central=app.plane===1
    const angle=device==='throttle'?.865:central?0:-.857
    const tilt=device==='throttle'?-.566:central?-.731:-.562
    const front=state.flight&&!central
    const span=front?Math.max(.396,.451/camera.aspect):Math.max(state.flight?.695:.787,.647/camera.aspect)
    const aperture=device==='throttle'?Math.max(.235,.293/camera.aspect):Math.max(.246,.185/camera.aspect)
    const reference=front?.158:state.flight?.027:.355
    controls.angle=angle
    controls.tilt=tilt+reference
    controls.zoom=span/aperture
    return controls
  }
  function focusControl(name,snap){
    home(4)
    device=name
    if(snap)Object.assign(lens,controlPose(),{panel:0})
  }
  function adjust(x,y){
    if(state.view===4){
      const limit=state.flight?shoulderLimit:1.36
      photo.angle=clamp(photo.angle+x*.0032,-limit,limit)
      photo.tilt=clamp(photo.tilt+y*.0032,-.829,.953)
      return
    }
    photo.angle-=x*.006
    photo.tilt+=y*.005
    photo.tilt=clamp(photo.tilt,-1.6,1.6)
  }
  function zoom(ratio){
    photo.zoom=clamp(photo.zoom*ratio,.65,4.5)
  }
  function travel(enabled) {
    Object.assign(state,createFlight(app.plane,{altitude:launchHeight()}),{flight:enabled})
    keys.clear()
    tick=state.elapsed=0
    lens.angle=lens.tilt=lens.panel=lens.roll=0
    lens.zoom=1
    flow=surge=proximity=passView=0
    fx.reset()
    home(0)
  }
  // A constant world velocity leaves the jet at its mark. A change of
  // velocity carries the camera along the old course for a moment. Keep
  // this offset in world space even as the jet rolls underneath it.
  function follow(motion,h){
    if(!tracking){
      lag.set(0,0,0)
      lens.roll=state.bank*(state.view===0?.77:.26)
      if(h<=0)return
      velocity.copy(motion).multiplyScalar(1/h)
      tracking=true
    }
    lens.roll=damp(lens.roll,state.bank*(state.view===0?.77:.26),6.25,h)
    if(reduce||state.view!==0||h<=0)return
    drift.copy(velocity).addScaledVector(motion,-1/h)
    velocity.addScaledVector(drift,Math.expm1(-6*h))
    // Soft travel limit for a hard pull or a large thrust change.
    drift.multiplyScalar(.067/Math.sqrt(1+drift.lengthSq()/540))
    lag.lerp(drift,-Math.expm1(-10*h))
  }
  function exterior(){
    const chase=state.view===0
    const loop=state.maneuver?.loop
    // Show the full backward arc in profile, keeping the horizon stable.
    // The side view and the cockpit already follow their own rigs.
    const arc=loop&&chase&&!reduce?math.smoothstep(Math.sin(state.maneuver.alpha*.5)**2,.08,.9):0
    // Both exterior views reach directly aft at either horizontal stop.
    const front=1-Math.abs(state.lookYaw)/Math.PI
    const yaw=state.heading+lens.angle+state.lookYaw+front*(arc*1.19-.27*passView)
    const rise=Math.sin(craft.rotation.x)
    const steep=rise*rise
    if(chase){
      // Follow the path, leaving room to see the nose rotate away from
      // it. Keep a horizon reference even in a sustained vertical climb.
      const pitch=.48*Math.tanh((loop?Math.sin(state.pathAngle):state.pathAngle)*1.85)*Math.cos(state.lookYaw)
      const groundView=reduce?0:(.038+.143*flow+.047*proximity)*(1-steep)
      const elevation=clamp(lens.tilt+.178+groundView-state.lookPitch,Math.max(-1.36,pitch-1.49),Math.min(1.36,pitch+1.49))
      // At cruise, keep the wings large enough to judge bank while
      // uncovering the near ground. Let the jet pull ahead under thrust.
      const range=31.4+4.2*steep+3.4*passView-(reduce?0:1.35+flow*5.1)+surge*1.65
      eye.set(0,Math.sin(elevation)*range,Math.cos(elevation)*range)
        .applyEuler(gaze.set(pitch,yaw,lens.roll*.9,'YXZ'))
      aim.set(0,0,0)
    }else{
      const elevation=clamp(lens.tilt+.145-state.lookPitch,-1.45,1.45)
      eye.setFromSphericalCoords(34+7*steep,Math.PI/2-elevation,yaw+1.18*front)
      aim.set(0,0,-.7).applyEuler(craft.rotation)
    }
    camera.position.copy(eye)
    camera.lookAt(aim)
    camera.rotateZ(lens.roll)
    if(chase){
      camera.position.add(lag)
      camera.rotateX((.041-.021*steep)*Math.min(1,1/lens.zoom))
    }
  }
  function forward(dt,hull) {
    readFlightInput(stick,keys,inputs,look)
    const span=state.view===4?shoulderLimit:Math.PI
    state.lookYaw=glance(state.lookYaw,-look.x*span,8,dt)
    state.lookPitch=glance(state.lookPitch,-look.y*1.1,4.5,dt)
    state.plane=app.plane
    // Preserve the player's substeps for relative motion on slow frames.
    const {east,south,altitude,steps}=state
    const n=state.stepCount=Math.max(1,Math.ceil(dt*60))
    for(let i=0;i<n;i++){
      const sample=steps[i]??={motion:vec()}
      const x=state.east,y=state.altitude,z=state.south
      advanceFlight(state,stick,dt/n,app.ground,hull)
      sample.motion.set(state.east-x,state.altitude-y,state.south-z)
      if(state.view<2)follow(sample.motion,dt/n)
      else tracking=false
      sample.east=state.east;sample.south=state.south;sample.altitude=state.altitude
      sample.heading=state.heading;sample.pitch=state.pitch;sample.speed=state.speed;sample.bank=state.bank
      sample.nose=state.pitch+(state.maneuver?.alpha??0)
      sample.bodyBank=state.bank+(state.maneuver?.roll??0)
      sample.maneuverKind=state.maneuver?.kind
      sample.maneuverRate=state.maneuver?.rate??0
      sample.pathAngle=state.pathAngle;sample.slip=state.slip
      sample.acceleration=state.acceleration;sample.normalG=state.normalG
      sample.yawRate=state.yawRate;sample.bankRate=state.bankRate
    }
    delta.set(state.east-east,state.altitude-altitude,state.south-south)
    // Open the field of view with actual airspeed, including dives and
    // coasting. A slight change in boom angle reveals more passing terrain.
    if(!reduce){
      const agl=state.altitude-Math.max(0,app.ground?.(state.east,state.south)??0)
      const near=1-math.smoothstep(agl,70,430)
      const fast=math.smoothstep(state.speed,105,352)
      const thrust=math.smoothstep(state.acceleration??0,4,21)
      // The acceleration cue releases as the engines reach steady speed.
      // It is independent of key state and cannot alter the flight path.
      flow=damp(flow,fast-.31,5,dt)
      surge=damp(surge,thrust*math.smoothstep(state.speed,105,185),thrust>surge?8.8:3.3,dt)
      proximity=damp(proximity,near*fast,3.1,dt)
    }
    const move=state.maneuver,cobra=move?.kind==='cobra'
    const alpha=move?.alpha??0,spin=move?.roll??0
    state.stickRoll=move?.kind==='roll'?move.stick:state.rollInput
    state.stickPitch=cobra?move.stick:state.pitchInput
    fx.step(state,dt,cobra?move.surge>.1:stick.boost,state.stickRoll,state.stickPitch)
    if(move)fx.pull=Math.max(fx.pull,move.load*(cobra?.94:.56))
    craft.rotation.set(state.pitch+.013+alpha,state.heading,state.bank+spin,'YXZ')
    const view=state.view
    craft.visible=view!==2
    // In a steep pull, give the passing projectile room below the tail.
    // Ease back to centre, yielding immediately to free look and pilot views.
    const m=state.focus?.missile
    if(reduce||view!==0)passView=0
    else{
      const showing=m?.status==='tracking'?1-math.smoothstep(m.time??3,.21,.97):
        m?.status==='passed'?math.smoothstep(m.hold,.51,1.35):0
      const handsOff=1-math.smoothstep(Math.abs(lens.angle)+Math.abs(lens.tilt)+Math.abs(state.lookYaw)+Math.abs(state.lookPitch),.01,.24)
      const target=cobra?showing*handsOff*math.smoothstep(alpha,.08,.59):0
      passView=damp(passView,target,5.4,dt)
    }
    if(view<2)exterior()
    else if(view===2){
      // Follow the body directly through vertical and inverted attitudes.
      camera.position.set(0,0,0)
      camera.quaternion.copy(craft.quaternion)
      if(state.lookYaw||state.lookPitch)camera.rotateY(state.lookYaw).rotateX(state.lookPitch)
      lens.roll=state.bank
    }
    const fov=view===1?Math.max(34,math.radToDeg(2*Math.atan(.38/camera.aspect))):
      (view===0?42:54)*Math.max(1,Math.pow((view===0?1.34:1.25)/camera.aspect,.7))
    const width=view===0?(.074+.54*flow+.058*proximity+.149*surge):
      view===1?(.025+.21*flow+.054*surge):(.047+.33*flow+.086*surge)
    // Ease very wide portrait projections toward the lens limit so that
    // the first-person view still has room to open under acceleration.
    const requested=fov*(1+(reduce?0:width))/lens.zoom
    camera.fov=!reduce&&camera.aspect<1&&requested>77
      ?77-22*Math.expm1(-(requested-77)/22):clamp(requested,12,99)
  }
  function gallery(dt) {
    state.altitude=launchHeight()
    craft.visible=true
    const t=reduce?0:photo.time
    const floating=Math.sin(t*.51)
    craft.rotation.set(-.073+.016*floating,2.31,.364+.034*Math.sin(t*.37),'YXZ')
    const isGlass=state.view===1, isRear=state.view===2
    lens.focus=damp(lens.focus,isGlass?(app.plane?-6.59:-5.52):isRear?3.75:0,7,dt)
    aim.set(0,isGlass?(app.plane?.85:1.11):isRear?.29:-.36,lens.focus)
    lens.y=damp(lens.y??aim.y,aim.y,7,dt)
    aim.y=lens.y
    aim.applyEuler(craft.rotation)
    const bearing=lens.angle+(reduce?0:Math.sin(t*.24)*.052)
    const elevation=clamp(lens.tilt,-1.53,1.53)
    const width=isGlass?6.56:isRear?18.2:(app.plane?24.9:23.4)
    const height=isGlass?3.85:isRear?11.2:12.3
    const far=isGlass?14:isRear?25:29
    const scale=Math.max(height,width/camera.aspect)
    lens.distance=damp(lens.distance??far,far,6,dt)
    lens.span=damp(lens.span??scale,scale,6,dt)
    eye.setFromSphericalCoords(lens.distance,Math.PI/2-elevation,bearing)
    camera.position.copy(eye).add(aim)
    camera.lookAt(aim)
    const roll=isGlass?-.042:isRear?0:.127
    lens.roll=damp(lens.roll,roll,5,dt)
    camera.rotateZ(lens.roll)
    camera.fov=math.radToDeg(2*Math.atan(lens.span/(2*lens.distance*lens.zoom)))
    delta.set(0,0,0)
  }
  function pilot(){
    // The outside airframe stays in its own local space. A separate
    // near-field model uses the same attitude, with the eye at its origin.
    craft.visible=false
    const sway=reduce?0:1
    if(!state.flight){
      craft.rotation.set(.012+.003*sway*Math.sin(tick*.53),0,.014*sway*Math.sin(tick*.32),'YXZ')
    }
    const front=state.flight&&app.plane===0
    const close=app.plane===1&&lens.panel>1e-5?lens.panel:0
    const limit=state.flight?shoulderLimit:1.36
    const yaw=clamp(lens.angle+state.lookYaw,-limit,limit)
    const pitch=clamp(math.lerp(front?-.041:state.flight?-.027:-.355,-.858,close)+lens.tilt+state.lookPitch,-1.132,.65)
    const headRoll=sway*(.003*Math.sin(1.08*tick)-state.bank*.028)
    camera.position.set(Math.sin(yaw)*.041+.011*state.bank*sway,
       (front?-.09:0)+Math.sin(tick*1.42)*.0017*sway+.008*(Math.cos(pitch)-1),.018*(Math.cos(yaw)-1))
    if(close)camera.position.addScaledVector(eye.set(0,.686,.3825),close)
    camera.position.applyQuaternion(craft.quaternion)
    camera.quaternion.setFromEuler(gaze.set(pitch,yaw,headRoll,'YXZ')).premultiply(craft.quaternion)
    const span=front?Math.max(.396,.451/camera.aspect):Math.max(state.flight?.695:.787,.647/camera.aspect)
    const aperture=math.lerp(span,Math.max(.168,.299/camera.aspect),close)
    camera.fov=clamp(math.radToDeg(2*Math.atan(aperture/lens.zoom)),close||device?13:21,106)
  }
  function detail(){
    // Follow the fixed point in the paint, never the animated light.
    const light=app.lightDetail
    const yaw=light?clamp(lens.angle-.83,-2.95,-.2):clamp(lens.angle+2.16,1.05,3.14)
    const elevation=light?clamp(lens.tilt-(app.plane?.42:.63),-1.38,-.14):clamp(lens.tilt+.61,.25,1.36)
    const anchor=light?app.lightPanel.anchor:app.prism.marker
    anchor.getWorldPosition(aim)
    aim.add(eye.set(light?-.23:0,light?-.18:.085,.005).applyQuaternion(craft.quaternion))
    eye.setFromSphericalCoords(3.7,Math.PI/2-elevation,yaw).applyQuaternion(craft.quaternion)
    camera.position.copy(eye).add(aim)
    camera.up.set(0,1,0).applyQuaternion(craft.quaternion)
    camera.lookAt(aim)
    camera.up.set(0,1,0)
    camera.fov=clamp((light?34:18)*Math.max(1,1.04/camera.aspect)/lens.zoom,9,80)
  }
  function advance(dt,hull) {
    tick+=dt
    const pilotView=state.view===4
    const focus=device?controlPose():null
    const targetAngle=photo.angle+(focus?.angle??0)+(state.flight||pilotView?0:state.view===2?2.78:state.view===1?.414:0)
    const targetTilt=photo.tilt+(focus?.tilt??0)+(state.flight||pilotView?0:state.view===2?.32:state.view===1?.105:.082)
    const ease=reduce?100:11
    lens.angle+=turn(targetAngle-lens.angle)*(1-Math.exp(-ease*dt))
    lens.tilt=damp(lens.tilt,targetTilt,ease,dt)
    lens.zoom=damp(lens.zoom,photo.zoom*(focus?.zoom??1),13,dt)
    if(app.plane!==1)photo.panel=lens.panel=0
    else lens.panel=damp(lens.panel,photo.panel,ease,dt)
    if(state.flight)forward(dt,hull)
    else {photo.time+=dt;gallery(dt)}
    if(pilotView)pilot()
    if(state.flight&&state.view===0&&app.detail)detail()
    if(state.flight&&!reduce){
      const exterior=state.view===0||state.view===1
      const amplitude=exterior?1:pilotView?.24:.47
      const buffet=state.separation*.0022+(.00065+.00034*proximity)*math.smoothstep(state.dynamicPressure,21000,77000)
      const tremor=.00032*fx.boost+.00038*fx.pull+buffet
      camera.rotateX(amplitude*(.007*fx.kick+tremor*Math.sin(49*tick)))
      camera.rotateY(amplitude*tremor*(.57*Math.sin(67*tick)+.29*Math.sin(39*tick)))
      if(!pilotView)camera.fov=Math.min(103,camera.fov*(1+fx.shock*.034))
    }
    // The chase lens follows only part of the bank. The screen overlay
    // follows the visible horizon, while the cockpit keeps its own glass.
    state.screenRoll=lens.roll+(state.view===2?(state.maneuver?.roll??0):0)
    state.elapsed=tick
    state.panelView=pilotView&&app.plane===1?lens.panel:0
    camera.updateProjectionMatrix()
    return delta
  }
  return {state,advance,adjust,zoom,home,travel,panel,focusControl}
}
