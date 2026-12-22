import {t} from './i18n.js'
const pullKey='KeyS'
export function pitchCommand(keys){
  const up=Number(keys.has(pullKey))+Number(keys.has('ArrowUp'))
  const down=Number(keys.has('KeyW'))+Number(keys.has('ArrowDown'))
  return Math.sign(up-down)
}

// Ordinary steering still sees both presses. Only a short first tap and a
// second rising edge request a maneuver, even when both arrive in one frame.
const axis={KeyA:1,ArrowLeft:1,KeyD:-1,ArrowRight:-1,[pullKey]:2,ArrowUp:2}
export function flightTaps(){
  let held=null,prior=null
  function reset(){held=prior=null}
  function press(code,brake,now){
    const side=axis[code]
    if(!side||side===2&&!brake){reset();return}
    if(held?.code===code)return
    if(prior?.code===code&&now-prior.time<=280){
      reset()
      return side===2?'cobra':side>0?'left':'right'
    }
    prior=null
    held={code,time:now}
  }
  function release(code,now){
    if(code==='KeyE'){reset();return}
    if(held?.code!==code)return
    if(now-held.time<=190)prior={code,time:now}
    held=null
  }
  return {press,release,reset}
}

const rad=Math.PI/180
const circle=2*Math.PI
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v))
const smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x)}

// Instruments use a level reference. Keep the integrated path and nose
// continuous in physics, but report a reversed compass when upside down.
export function instrumentPose(s){
  const m=s.maneuver
  if(!m)return s
  const nose=s.pitch+m.alpha
  const flip=Math.cos(nose)<0?Math.PI:0
  return {...s,pitch:Math.asin(Math.sin(nose)),heading:s.heading+flip,
    bank:s.bank+m.roll+flip,screenRoll:(s.screenRoll??s.bank)+flip,
    pathAngle:flip?Math.PI-s.pathAngle:s.pathAngle}
}

export function beginManeuver(s,move,ground){
  if(!s.flight||s.watching||s.integrity?.down)return
  if(s.stalled)return t('Stall · Release E and hold Shift to accelerate')
  if(s.maneuver)return t('Wait for the maneuver to finish')
  const cobra=move==='cobra',limits=s.integrity?.limits
  if((cobra?limits?.pitch:limits?.roll)>.56)return t('Damaged controls limit this maneuver')
  if(s.speed<(cobra?100:80)||cobra&&s.speed*3.6>880)
    return cobra?t('Cobra · Maintain 360–880 km/h'):t('Roll · Increase speed')
  if(cobra&&(Math.abs(s.bank)>.58||Math.abs(s.pathAngle)>.34))return t('Cobra · Level the wings and nose first')
  // Reserve the climb and pull-out, including the slower response of a
  // damaged jet. Hitting the world ceiling would flatten the velocity.
  if(cobra&&10000-s.altitude<(s.speed+90)*4.45/(1-.38*(limits?.pitch??0)))
    return t('Cobra · Not enough room to climb. Reduce altitude.')
  // Only gate the optional stunt. This never changes ordinary flight inputs.
  const heading=s.heading+s.slip
  for(let i=0;i<=12;i++){
    const d=s.speed*(cobra?2.3:2.05)*i/12
    const clearance=s.altitude+d*Math.min(0,Math.sin(s.pathAngle))-
      Math.max(0,ground(s.east-d*Math.sin(heading),s.south-d*Math.cos(heading)))
    if(clearance<(cobra?105:62))return t('Terrain close · Gain more altitude')
  }
  s.maneuver={kind:cobra?'cobra':'roll',sign:move==='right'?-1:1,hold:0,loop:false,
    roll:0,alpha:0,rate:0,stick:cobra?s.pitchInput:s.rollInput,load:0,surge:0,recover:false}
}

// The controller requests torque. Keep the existing trim, angular momentum
// and flight path, even when the first tap is still moving the airframe.
export function stepManeuver(s,h,pitch){
  const m=s.maneuver
  if(!m)return
  const cobra=m.kind==='cobra'
  const loss=s.integrity?.limits?.[cobra?'pitch':'roll']??0
  const authority=(.69+.31*smooth((s.speed-50)/145))*(1-.46*loss)
  const prev=m.rate
  if(!cobra){
    // Unload while inverted. Brake the spin according to remaining angle
    // and angular momentum, never by setting an end pose on a timer.
    const left=circle-m.sign*m.roll
    if(Math.abs(left)<.022&&Math.abs(prev)<.58){
      // The regular stabilizer takes the residual angle and angular rate.
      s.bank-=m.sign*left
      s.bankRate+=prev
      s.maneuver=null
      return
    }
    const max=(s.plane?4.98:4.66)*authority
    const target=m.sign*max*(.91-.09*Math.cos(m.roll))*Math.tanh(left*1.22)
    const torque=(target-prev)*((s.plane?7.5:7)+3*smooth((1.4-left)/1.3))
    const limit=24*authority
    m.rate+=limit*Math.tanh(torque/limit)*h
    m.roll+=(prev+m.rate)*h*.5
    m.load=Math.min(1,Math.abs(m.rate)/max)
    m.stick+=(clamp((m.rate+.18*torque)/max,-1,1)-m.stick)*(-Math.expm1(-16*h))
  }else{
    // Crest once the velocity has turned uphill. A slow or damaged jet
    // takes longer to get there. Ease out early near the world ceiling.
    const peak=(s.plane?88.8:87.6)*rad
    const nose=s.pitch+m.alpha
    // Only a continuous second pull may extend this Cobra. Later steering
    // after a tap, or holding the brake alone, cannot start a loop.
    if(s.stalled&&s.pathAngle<1.5){
      // Unload into the ordinary nose-down recovery while still climbing.
      m.loop=false
      m.recover=true
    }
    if(!m.loop&&m.hold>=0){
      m.hold=pitch>0&&!s.stalled&&!m.recover?m.hold+h:-1
      if(m.hold>=.5-1e-8){
        m.loop=s.speed>s.stallSpeed+4
        m.hold=-1
        if(m.loop)m.cruise=clamp(s.speed,s.stallSpeed+15,145)
      }
    }
    if(m.loop){
      const left=circle-m.alpha
      if(Math.abs(left)<.004&&Math.abs(prev)<.019){
        // Rebase both angles together. The jet keeps its velocity and
        // pitch rate as the ordinary controls take over.
        s.pathAngle-=circle
        s.pitch-=left
        s.pitchRate+=prev
        s.maneuver=null
        return
      }
      // Keep the nose a little ahead of the velocity vector. A heavy or
      // damaged airframe takes longer to follow the pull over the top.
      const lead=nose-s.pathAngle
      const limit=(s.plane?3.48:3.2)*authority
      // Climb on a slightly wider arc than the pull-out to leave room
      // for the extra speed gained on the downhill leg.
      const rise=Math.sin(s.pathAngle)
      const turn=clamp(1.05*authority+3*(.16-lead)-(.095+.18*loss)*rise,.08,1.2)
      const desired=Math.min(turn,3.1*left)
      const torque=7*(desired-prev)
      m.rate+=limit*Math.tanh(torque/limit)*h
      m.alpha+=(prev+m.rate)*h*.5
      m.stick+=(clamp((m.rate+.12*torque)/1.14,-1,1)-m.stick)*(-Math.expm1(-12*h))
      m.load=clamp(Math.abs(lead)*2.2+Math.abs(m.rate)*.2,0,1)
      const climb=smooth((m.cruise+12+9*rise-s.speed)/29)*(1-smooth((m.alpha-2.8)/1.4))
      // A hit can raise the stall speed after commitment, even inverted.
      m.surge=s.stalled?1:Math.max(climb,smooth((s.stallSpeed+14-s.speed)/11))
      return m
    }
    if((s.pathAngle>peak-.064&&nose>peak-.04)||10000-s.altitude<s.speed*1.65)
      m.recover=true
    if(m.recover&&Math.abs(m.alpha)<.004&&Math.abs(prev)<.019){
      s.pitch+=m.alpha
      s.pitchRate+=prev
      s.maneuver=null
      return
    }
    // Avoid tipping the nose well below a still-rising flight path.
    // Ease off the pitch torque as incidence approaches the control limit.
    const error=m.recover?-m.alpha:peak-nose
    const frequency=(m.recover?4.65:4.75)*Math.sqrt(authority)
    const limit=(m.recover?2.1:3.2)*authority*(s.plane?1.09:1)
    const deviation=(nose-s.pathAngle)*(m.recover?-1:1)
    const follow=1-.78*smooth((deviation-.115)/(m.recover?.184:.29))
    const torque=frequency*frequency*error*follow-2*frequency*prev
    m.rate+=limit*Math.tanh(torque/limit)*h
    m.alpha+=(prev+m.rate)*h*.5
    m.stick+=(clamp((m.rate+.18*torque)/2.2,-1,1)-m.stick)*(-Math.expm1(-14*h))
    m.load=clamp(Math.abs(nose-s.pathAngle)*2.2+Math.abs(m.rate)*.2,0,1)
    m.surge=smooth((s.pathAngle-.31)/.68)*smooth((nose-.86)/.42)
  }
  return m
}
