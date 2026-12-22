import {flightTextures} from './flightSound.js'

const unit=x=>Math.min(1,Math.max(0,x))
function ease(x){x=unit(x);return x*x*(3-2*x)}

// Radial speed in the moving scene. Camera motion changes stereo bearing
// only. So the engine cannot rev when a pilot just changes the viewpoint.
export function trafficControls(s,r){
  const d=Math.max(1,Math.hypot(r.dx,r.dy,r.dz))
  const course=s.heading+(s.slip??0),h=s.speed*Math.cos(s.pathAngle)
  const vx=r.vx+h*Math.sin(course),vy=r.vy-s.speed*Math.sin(s.pathAngle)
  const vz=r.vz+h*Math.cos(course)
  const closing=-(vx*r.dx+vy*r.dy+vz*r.dz)/d
  const speed=Math.hypot(vx,vy,vz)
  const broadside=Math.sqrt(Math.max(0,speed*speed-closing*closing))
  // Compress the pitch excursion for arcade closing speeds, including
  // supersonic passes. Preserve unison when flying in formation.
  const doppler=Math.pow(2,.69*Math.tanh(closing/245))
  const front=unit(.5-.5*(r.dx*r.vx+r.dy*r.vy+r.dz*r.vz)/(d*Math.max(1,r.speed)))
  const pan=.94*Math.tanh(1.85*r.x/Math.max(8,Math.hypot(r.x,r.z,.6*r.y)))
  const rear=unit(r.z/Math.max(1,Math.hypot(r.x,r.z)))
  const load=Math.max(ease((Math.abs(r.normalG-1)-.55)/6),ease(Math.abs(r.bankRate)/2.9),
    ease((Math.abs(r.aoa)-.08)/.27),unit(2*r.separation))
  const sweep=ease(broadside/235)/(1+(d/76)**2)
  const radial=Math.tanh(closing/166)
  const proximity=.63*(1-ease((d-970)/690))/Math.pow(1+(d/92)**2,.65)
  const inside=s.view===4
  const power=unit(r.power)*(1-.48*r.damage)
  const speedTone=unit(r.speed/370)
  const shade=1/(1+(d/460)**1.42)
  const hz=r.covered?430:(inside?2380:12300)*(.22+.78*shade)*(1-.44*rear)
  return {d,closing,doppler,front,load,sweep,radial,power,speedTone,hz,
    pan:r.covered?pan*.11:pan*(inside?.76:1),
    level:proximity*(inside?.58:1)*(r.covered?.115:1)}
}

export function createTrafficSound(ctx,output){
  const beds=flightTextures(ctx)
  const sum=ctx.createGain(),pan=ctx.createStereoPanner(),shade=ctx.createBiquadFilter()
  sum.gain.value=0
  shade.type='lowpass';shade.Q.value=-3
  sum.connect(shade).connect(pan).connect(output)
  const guard=ctx.createBiquadFilter()
  guard.type='highpass';guard.frequency.value=40;guard.Q.value=-3
  guard.connect(sum)
  // A short, darker reflection trails the direct sound.
  const echo=ctx.createDelay(.16),dark=ctx.createBiquadFilter(),returnLevel=ctx.createGain()
  echo.delayTime.value=.093;dark.frequency.value=750;dark.Q.value=-3
  returnLevel.gain.value=.32
  shade.connect(echo).connect(dark).connect(returnLevel).connect(output)
  let t=0,last=null,shaft=0
  function target(p,value,lag){
    if(last===null)p.setValueAtTime(value,t)
    else p.setTargetAtTime(value,t,lag)
  }
  function voice(index,offset,band=false){
    const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain()
    source.buffer=beds[index];source.loop=true
    filter.type=band?'bandpass':'lowpass'
    filter.Q.value=band?3.3:-3
    gain.gain.value=0
    source.connect(filter).connect(gain).connect(guard)
    source.start(ctx.currentTime,offset)
    return (volume,rate,hz,lag=.055)=>{
      target(gain.gain,volume,lag)
      target(source.playbackRate,rate,.047)
      target(filter.frequency,hz,.043)
    }
  }
  const core=voice(0,3.89),low=voice(6,.27),jet=voice(1,1.73)
  const growl=voice(0,1.13,true)
  const blades=voice(2,2.18),intake=voice(3,3.87,true),buffet=voice(4,1.68)
  // The tracking camera follows the torn fuselage, not the flying player.
  // Reuse the voices for rotor coast, turbulent flame and airflow. Ground
  // and splash cues take over on surface contact.
  let tumble=0
  function falling(w){
    const age=w.age,wind=unit(w.speed/225),spin=unit(w.spin/2.2)
    tumble+=Math.min(.1,last===null?0:t-last)*w.spin
    const turn=Math.sin(tumble*2.3)
    const coast=Math.exp(-age*1.46),flutter=1+.12*Math.sin(13*age)+.16*spin*turn
    const falloff=1/(1+w.distance/38)
    sum.gain.setTargetAtTime(.57*falloff,t,.11)
    target(pan.pan,.21*turn*spin,.12)
    target(shade.frequency,5800+1100*turn,.098)
    core(.28*coast+.29*wind,.66+.52*wind,2800)
    jet((.72+.3*wind)*flutter,.66+.25*wind,2350+620*turn)
    low(.68*flutter,.72+.13*turn,370)
    blades(.52*coast,(w.jet?.77:1)*(.29+.83*coast),2250)
    growl(.51*wind,.75+.12*wind,143+136*wind+31*spin)
    intake(.6*wind,.78+.29*wind,510+723*coast+61*turn)
    buffet(.60*wind*(1+.3*turn*spin),.54+.51*wind,1070+2000*wind)
    last=t
  }
  return function update(s,r){
    t=ctx.currentTime
    if(s?.watching&&s.ruin&&!s.ruin.landed&&!s.ruin.water)return falling(s.ruin)
    tumble=0
    if(!r||!s||s.integrity?.down||s.watching){
      if(last!==null)sum.gain.setTargetAtTime(0,t,.042)
      last=null
      return
    }
    const m=trafficControls(s,r)
    const {front,load,doppler,sweep,speedTone,power,radial}=m
    const dt=last===null?0:Math.min(.15,Math.max(0,t-last))
    const second=r.plane===1,thrust=.42+.22*speedTone+.46*power
    if(last===null)shaft=thrust
    shaft+=(thrust-shaft)*(-Math.expm1(-dt/(thrust>shaft?(second?.26:.19):.37)))
    const surge=unit((thrust-shaft)*4)
    const tail=1-front,hot=ease((power-.46)/.54)
    const turn=load*(.45+.64*speedTone)
    const rpm=(.55+.73*shaft)*doppler
    const rough=second?1.13:.96
    const stress=1+.28*r.damage*Math.sin(39*t)
    // Gain ramps even on first acquisition. A destroyed aircraft cuts its
    // direct sound rapidly while the delayed exhaust finishes naturally.
    const crossing=unit(Math.abs(m.closing)/320)
    sum.gain.setTargetAtTime(m.level*(1+.31*crossing+.16*sweep),t,.028)
    target(pan.pan,m.pan,.027)
    target(shade.frequency,m.hz,.047)
    core((.50+.29*shaft+.29*tail+.35*hot)*stress,doppler*(second?.84:1.03),2940+2670*shaft)
    low((.39+.55*tail+.45*hot+.29*sweep)*rough,doppler*(.86+.2*shaft),370,.095)
    jet((.17+.45*tail+.77*hot+.29*turn)*rough,doppler*(second?1.03:.93),2860+3210*hot)
    blades((.12+.53*front+.24*surge)*(1-.64*r.damage),rpm*(second?.78:1.09),4800)
    // The broad low resonance carries past the listener after the
    // sharper inlet noise has fallen away.
    growl(.28+.31*tail+.33*turn+.3*sweep,rpm*.83,
      (second?266:328)*rpm*(1+.15*turn),.093)
    intake((.49+.62*front+.54*surge+.46*turn+.52*sweep+.69*crossing*front)*(second?1.55:1),
      .86+.23*shaft,(second?557:960)*rpm*(1+.19*radial))
    buffet(.49*turn+.59*sweep+.17*r.damage,doppler*(.7+.32*speedTone),
      1290+2250*sweep+1190*load,.032)
    last=t
  }
}
