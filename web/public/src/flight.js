// Cinder Sky's assisted flight model. All tuning is for game feel, in scene
// metres, seconds and radians. Neither the camera nor the pilot owns a pose.
import {stepManeuver} from './maneuvers.js'
import {gravity as g,profiles,sampleAir,forces} from './aerodynamics.js'
const clamp=(x,lo,hi)=>Math.min(hi,Math.max(lo,x))
const ease=(x,target,k,h)=>x+(target-x)*(-Math.expm1(-k*h))
const smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x)}
const sea=()=>0

export function createFlight(plane,initial={}){
  return sampleAir({plane,travelled:0,east:0,south:0,altitude:820,speed:205,heading:0,bank:0,pitch:0,
    rollInput:0,pitchInput:0,trimLift:g,bankRate:0,pitchRate:0,yawRate:0,pathAngle:initial.pitch??0,slip:0,
    damage:0,damageSide:0,integrity:null,wound:null,power:0,brake:0,impact:null,
    stalled:false,stallAmount:0,stallSpeed:0,
    normalG:1,aoa:0,separation:0,dragAccel:0,thrustAccel:0,upForce:0,turnForce:0,
    maneuver:null,...initial})
}

// Torque and damping limit how quickly a control reversal can change the
// angular velocity. Stick, attitude and direction of travel are separate.
function rate(value,velocity,target,frequency,limit,h){
  const torque=frequency*frequency*(target-value)-1.76*frequency*velocity-.65*velocity**3
  return velocity+limit*Math.tanh(torque/limit)*h
}

function integrate(s,p,roll,pitch,power,brake,h){
  const v=s.speed
  sampleAir(s)
  // Game thresholds in m/s. Reduced air density or a damaged wing
  // needs more speed for the same lift. Hysteresis avoids a flickering HUD.
  const limits=s.integrity?.limits
  const liftFraction=1-.43*(limits?.roll??0)-.2*(limits?.pitch??0)
  s.stallSpeed=Math.sqrt(2*p.loading*g/(s.airDensity*p.clMax*.55*liftFraction))
  if(!s.stalled&&v<s.stallSpeed)s.stalled=true
  else if(s.stalled&&v>s.stallSpeed*1.16&&s.brake<.45)s.stalled=false
  s.stallAmount=ease(s.stallAmount,s.stalled?1:0,s.stalled?2.6:3.8,h)
  const stall=s.stallAmount
  const m=stepManeuver(s,h,pitch)
  const cobra=m?.kind==='cobra',spin=m?.kind==='roll'
  const a=s.integrity,f=a?.limits
  const loss=clamp(s.damage??0,0,1),pull=a?.pull??-(s.damageSide||0)*loss*.32
  const rollLoss=f?.roll??loss*.5,pitchLoss=f?.pitch??loss*.5
  const yawLoss=f?.yaw??0
  const pressure=s.dynamicPressure
  const authority=.5+.5*smooth((pressure-1700)/14000)-.32*smooth((s.mach-.66)/.5)
  // Control authority decays with pressure. The pilot retains airbrake control.
  const reserve=pressure*p.clMax*(1-.43*rollLoss-.2*pitchLoss)/(p.loading*g)
  const support=smooth((reserve-1.12)/2.6)
  if(cobra){
    const crest=m.loop?1:smooth(m.alpha/1.1)
    // E initiates the pull. The engine spools as the nose and velocity
    // align in the climb. Blend the pilot back in on the way out.
    const release=m.recover?1-smooth(m.alpha/.72):0
    pitch*=release
    roll*=release
    power=Math.max(m.surge,power*release)
    brake*=1-crest
  }else if(spin){
    roll*=smooth((Math.abs(m.roll)-5.46)/.79)
    // A small pull before crossing knife-edge leaves room for gravity.
    pitch=pitch*.72+.205*(1-smooth(Math.abs(m.roll)/1.6))
  }
  s.rollInput=ease(s.rollInput,roll,roll===0?9:13,h)
  s.pitchInput=ease(s.pitchInput,pitch,pitch===0?8.5:12,h)
  const cap=clamp((10000-s.altitude)/Math.max(1,v*2.55),0,1.08)
  const climb=s.pitchInput*.58*(1-.6*pitchLoss)
  const demand=climb>0?climb*support:climb
  const unload=smooth((s.separation-.22)/.46)*.085
  const allowed=clamp(demand-unload,s.pathAngle-.56,s.pathAngle+.58)
  const commanded=cobra?demand:allowed
  const drop=clamp(s.pathAngle-.24+.17*s.pitchInput,-1.32,-.23)
  const target=Math.min(cap,commanded+(drop-commanded)*stall)
  // Keep some lift in reserve when a steep pull and bank are combined.
  const room=1-.16*Math.abs(s.pitchInput)-.17*(1-smooth((reserve-2.2)/3))
  const bank=clamp(s.rollInput*(1-.56*rollLoss)*room+pull,-1,1)
  const rollPower=authority*(1-.6*rollLoss)
  const pitchPower=authority*(1-.54*pitchLoss)
  const prevRoll=s.bankRate,prevPitch=s.pitchRate
  s.bankRate=rate(s.bank,s.bankRate,bank*p.bank*(.36+.64*support),p.roll*Math.sqrt(rollPower),17*rollPower,h)
  s.pitchRate=rate(s.pitch,s.pitchRate,target,4.75*Math.sqrt(pitchPower),5.6*pitchPower,h)
  s.bank+=(prevRoll+s.bankRate)*.5*h
  s.pitch+=(prevPitch+s.pitchRate)*.5*h

  // Flight-path axes: gravity acts downward and bank redirects lift.
  // Tangential thrust changes speed while normal force bends velocity.
  s.power=ease(s.power,power,p.spool*(1-.52*(f?.thrust??0)),h)
  s.brake=ease(s.brake,brake,5.2,h)
  const elevation0=s.pathAngle
  const nose=s.pitch+(m?.alpha??0),bankAngle=s.bank+(m?.roll??0)
  forces(s,p,nose,bankAngle,h,pitchLoss,rollLoss)
  const remaining=1-(f ? .76*(f.thrust??0) : .23*loss)
  const resistance=1+(f ? .86*(f.drag??0) : .34*loss)
  const thrust=s.thrustAccel*remaining
  const cross=thrust*Math.sin(nose-elevation0)
  const yaw=clamp(s.turnForce/Math.max(55,v*Math.cos(elevation0))*(1-.52*yawLoss)+(a?.drift??0),-.54,.54)
  s.yawRate=ease(s.yawRate,yaw,6.2*(1-.54*yawLoss),h)
  const turn=s.yawRate*h
  const slip=ease(s.slip,-s.yawRate*.16,6.6,h)
  // The Cobra entry gate reserves clearance above the loop. Its flight
  // path can cross both poles, so retain the full angle until recovery.
  const ceiling=m?.loop?Infinity:Math.max(-85,((10000-s.altitude)/2.55-elevation0*v)*2.2)
  const bend=Math.min(ceiling,s.upForce+cross)
  const next=elevation0+bend*h/Math.max(v,40)
  const path=m?.loop?next:clamp(next,-1.53,1.563)
  const elevation=(path+elevation0)*.5
  const course=s.heading+(turn+slip+s.slip)*.5
  const accel=thrust*Math.cos(nose-elevation)-s.dragAccel*resistance-g*Math.sin(elevation)
  s.speed=Math.max(1,s.speed+accel*h)
  s.acceleration=accel
  const ds=(v+s.speed)*.5*h
  s.travelled+=ds
  s.heading+=turn
  s.slip=slip
  s.pathAngle=path

  // Only the upper map boundary remains. Never bend the path at a ridge.
  const sx=-Math.sin(course),sz=-Math.cos(course)
  const dy=Math.min(ds*Math.sin(elevation),Math.max(0,10000-s.altitude))
  const run=m?.loop?ds*Math.cos(elevation):Math.sqrt(Math.max(0,ds*ds-dy*dy))
  s.east+=run*sx
  s.south+=run*sz
  s.altitude+=dy
}

export function advanceFlight(state,controls,dt,ground=sea,hull){
  if(!(dt>0)||state.integrity?.down||state.impact)return
  const p=profiles[state.plane]
  const roll=clamp(controls.roll??0,-1,1),pitch=clamp(controls.pitch??0,-1,1)
  const brake=controls.brake?1:0,power=controls.boost&&!brake?1:0
  const steps=Math.ceil(dt*120)
  for(let i=0;i<steps;i++){
    const {east,south,altitude}=state
    hull?.save(state)
    integrate(state,p,roll,pitch,power,brake,dt/steps)
    const contact=hull?.sweep(state)
    if(contact){state.impact=contact;break}
    // Also works before the mesh or physics module has loaded. Bracket
    // first contact within this substep, even at high speed on a slope.
    if(state.altitude<=Math.max(0,ground(state.east,state.south))){
      const dx=state.east-east,dy=state.altitude-altitude,dz=state.south-south
      let lo=0,hi=1
      for(let j=0;j<12;j++){
        const t=(lo+hi)*.5
        if(altitude+t*dy>Math.max(0,ground(east+t*dx,south+t*dz)))lo=t
        else hi=t
      }
      state.east=east+hi*dx
      state.south=south+hi*dz
      state.altitude=Math.max(0,ground(state.east,state.south))
      state.impact={water:state.altitude===0,fraction:hi}
      break
    }
  }
  sampleAir(state)
}
