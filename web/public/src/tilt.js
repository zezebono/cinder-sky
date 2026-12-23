// Opt in from the control's click handler. No sensor or permission API is
// touched on page load. A missing feed returns control to the touch buttons.
const radians=Math.PI/180,timeout=2500,settleMs=160
const dead=Math.sin(1.6*radians),pitchTravel=Math.sin(18*radians),rollTravel=Math.sin(24*radians)

function command(value,travel,gain){
  const movement=Math.max(0,Math.abs(value)-dead)
  return Math.sign(value)*Math.min(1,gain*movement/(travel-dead))
}

export function createTilt({status=()=>{},view=globalThis.window,now=()=>performance.now()}={}){
  const axes={pitch:0,roll:0}
  const screen=view?.screen?.orientation,doc=view?.document
  let state='off',generation=0,listening=false,blurred=false,paused=false
  let timeoutId,deadline,angle,neutral,recenter=false,permission
  let settling=false,anchor
  let x=0,y=0,z=1
  function report(next){
    if(next===state)return
    state=next
    status(next)
  }
  function reset(){
    axes.pitch=axes.roll=0
    // Do not carry movements made in a menu into the next flight.
    recenter=true
  }
  function calibrate(){
    reset()
    const span=Math.hypot(y,z)
    neutral={x,span,y:span>1e-8?y/span:0,z:span>1e-8?z/span:1}
    recenter=false
  }
  function center(){
    if(!neutral||paused)return false
    calibrate()
    return true
  }
  function clear(){
    reset()
    neutral=anchor=null
    if(timeoutId!=null)view.clearTimeout(timeoutId)
    timeoutId=null
  }
  function watch(){
    timeoutId=null
    if(!listening||paused)return
    const remaining=deadline-now()
    if(remaining<=0)return stop('unavailable')
    timeoutId=view.setTimeout(watch,Math.ceil(remaining))
  }
  function rotation(){
    const degrees=screen?.angle??view.orientation??0
    return (Math.round(degrees/90)%4+4)%4
  }
  function restart(){
    clear()
    const next=rotation()
    if(angle!=null&&angle!==next)settling=true
    angle=next
    if(!paused){
      deadline=now()+timeout
      watch()
    }
    report('pending')
  }
  function rotate(){
    if(rotation()!==angle)restart()
  }
  function visibility(){
    const hidden=blurred||!!doc?.hidden
    if(hidden===paused)return
    paused=hidden
    restart()
  }
  function blur(){blurred=true;visibility()}
  function focus(){blurred=false;visibility()}
  function restore(){
    // A mobile tab can become visible without a matching window focus event.
    if(!doc?.hidden&&doc?.hasFocus)blurred=!doc.hasFocus()
    visibility()
  }
  function show(){
    blurred=doc?.hasFocus?.()===false
    visibility()
  }

  function read({beta,gamma}){
    if(!listening||paused)return
    if(!Number.isFinite(beta)||!Number.isFinite(gamma)||Math.abs(beta)>180||Math.abs(gamma)>90){
      reset()
      neutral=anchor=null
      report('pending')
      return
    }
    // Earth-up in device coordinates, from the Z-X-Y orientation matrix.
    // This ignores compass drift and stays continuous across Euler wraps.
    const b=beta*radians,g=gamma*radians,cos=Math.cos(b)
    const right=-cos*Math.sin(g),top=Math.sin(b)
    z=cos*Math.cos(g)
    rotate()
    if(angle===1){x=-top;y=right}
    else if(angle===2){x=-right;y=-top}
    else if(angle===3){x=top;y=-right}
    else{x=right;y=top}
    const time=now()
    deadline=time+timeout
    // The viewport can rotate halfway through a physical turn. Wait for
    // steady samples once, then leave deliberate steering untouched.
    if(settling){
      if(!anchor||Math.hypot(x-anchor.x,y-anchor.y,z-anchor.z)>dead)anchor={x,y,z,time}
      if(time-anchor.time<settleMs)return
      settling=false
      anchor=null
    }
    if(!neutral){
      calibrate()
      report('active')
    }
  }

  function listeners(method){
    view[method]('deviceorientation',read)
    view[method]('blur',blur)
    view[method]('focus',focus)
    view[method]('pagehide',blur)
    view[method]('pageshow',show)
    doc?.[method]('visibilitychange',restore)
    if(screen?.addEventListener)screen[method]('change',rotate)
    else view[method]('orientationchange',rotate)
  }
  function stop(reason){
    generation++
    if(listening)listeners('removeEventListener')
    listening=blurred=paused=settling=false
    angle=null
    clear()
    report(reason)
    return false
  }
  async function enable(event=view?.event){
    if(listening||state==='pending')return listening
    const sensor=view?.DeviceOrientationEvent
    if(!sensor||view.isSecureContext===false)return stop('unavailable')
    const gesture=view.navigator?.userActivation?.isActive??
      (event?.isTrusted&&['click','pointerup','touchend','keydown'].includes(event.type))
    if(!gesture)return stop('denied')
    const token=++generation
    report('pending')
    if(token!==generation)return false
    try{
      // iOS requires this call in the user gesture, before any other await.
      if(sensor.requestPermission){
        // Stop cancels the listener, but cannot dismiss an OS prompt.
        // A fresh opt-in may share that prompt only while it is unsettled.
        permission??=Promise.resolve(sensor.requestPermission()).finally(()=>{permission=null})
        const result=await permission
        if(token!==generation)return false
        if(result!=='granted')return stop('denied')
      }
      if(token!==generation)return false
      listening=true
      // A permission prompt can outlast focus before our blur listener exists.
      blurred=doc?.hasFocus?.()===false
      paused=blurred||!!doc?.hidden
      listeners('addEventListener')
      restart()
      return true
    }catch(error){
      if(token!==generation)return false
      return stop(error?.name==='NotAllowedError'?'denied':'unavailable')
    }
  }

  function poll({sensitivity=1,invert=false}={},dt=1/60){
    if(!listening||paused)return axes
    rotate()
    if(now()>=deadline)stop('unavailable')
    if(!neutral)return axes
    if(recenter)center()
    // Project the current up vector onto the two tangent axes of the
    // calibrated pose. Positive roll lowers screen-left, positive pitch
    // brings the top edge toward the pilot.
    const pitch=y*neutral.z-z*neutral.y
    const roll=x*neutral.span-(y*neutral.y+z*neutral.z)*neutral.x
    const gain=Number.isFinite(sensitivity)?Math.max(0,Math.min(4,sensitivity)):1
    const blend=Number.isFinite(dt)?-Math.expm1(-Math.max(0,dt)/.065):0
    axes.pitch+=(command(pitch,pitchTravel,gain)*(invert?-1:1)-axes.pitch)*blend
    axes.roll+=(command(roll,rollTravel,gain)-axes.roll)*blend
    if(Math.abs(axes.pitch)<.0001)axes.pitch=0
    if(Math.abs(axes.roll)<.0001)axes.roll=0
    return axes
  }
  return {enable,disable:()=>stop('off'),center,reset,poll,axes}
}
