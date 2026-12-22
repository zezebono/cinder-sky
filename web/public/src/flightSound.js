// Procedural flight audio for Cinder Sky. Profiles are artistic voices, not
// recordings of the aircraft. Units are the existing flight model's m/s,
// Pa, rad/s and g. All filtering / resampling runs in native Web Audio.
const unit=x=>Math.min(1,Math.max(0,x))
const curve=x=>{x=unit(x);return x*x*(3-2*x)}
const tau=2*Math.PI
const voices=[
  {shaft:1.01,whistle:1.08,burn:.94,light:.61,rough:.17,spool:.23},
  {shaft:.83,whistle:.79,burn:1.12,light:.54,rough:.43,spool:.32}
]

// Low-pressure rumble, hot stream, blade harmonics, air over the canopy,
// and nonlinear buffet. Share these mono beds between both jets and use
// decorrelated taps for the two exhausts. Only built on first audio unlock.
const sharedBeds=new WeakMap()
export function flightTextures(ctx){
  if(sharedBeds.has(ctx))return sharedBeds.get(ctx)
  const rate=24000,n=rate*5,overlap=rate*.25
  const beds=Array.from({length:7},()=>ctx.createBuffer(1,n,rate))
  const channels=beds.map(b=>b.getChannelData(0))
  let seed=728493,a=0,b=0,c=0,d=0,e=0,f=0,drift=0,grit=0
  let bass=0,dc=0,boom=0,blade=0,shaft=0,whirl=0,pulse=0
  function noise(){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0
    return seed/2147483648-1
  }
  const values=new Float64Array(beds.length)
  for(let i=0;i<n+overlap;i++){
    const x=noise()
    a+=.008*(x-a);b+=.028*(x-b);c+=.072*(x-c)
    d+=.21*(x-d);e+=.51*(x-e);f+=.87*(x-f)
    drift+=.0013*(noise()-drift);grit+=.006*(noise()-grit)
    const sub=18*(b-a),low=11*(c-b),mid=6*(d-c),high=3*(e-d)
    const flutter=1+2.8*drift+1.6*grit
    // Lower jet mixing noise has a slower envelope than the plume's edges.
    bass+=.023*(a-bass);dc+=.008*(bass-dc);boom+=.044*(bass-dc-boom)
    values[6]=Math.tanh(38*boom)*(.91+6*drift+1.6*grit)
    // Turbulent exhaust retains a broad midrange on small speakers.
    values[0]=(.71*sub+.39*low+.21*mid+.14*high)*flutter
    // Sharp positive pressure excursions ride a slower, turbulent wake.
    const crest=Math.min(2.4,Math.max(0,sub+.7*low-.68))
    values[1]=.65*sub+.26*low+.18*mid+.10*high+
      (crest*crest-.07)*(.36+.31*high+.22*(f-e))
    shaft+=tau/rate*147*(1+.009*mid+.31*drift)
    blade+=tau/rate*1160*(1+.026*mid+.50*drift)
    whirl+=tau/rate*548*(1+.019*mid+.21*drift)
    values[2]=(.15*Math.sin(shaft)+.070*Math.sin(shaft*2.04)+.135*Math.sin(whirl)
      +.109*Math.sin(blade)+.031*Math.sin(2*blade+whirl*.5)+.115*mid)*flutter
    values[3]=(.54*mid+.37*high+.23*(f-e)+.27*low)*flutter
    pulse+=tau/rate*(19+76*grit+75*drift)
    const slap=1+.37*Math.sin(pulse)+.18*Math.sin(1.71*pulse)+5*drift
    values[4]=Math.tanh((sub+.36*low+.22*mid)*slap)*slap+.12*high
    values[5]=(.44*Math.sin(shaft*.65)+.23*Math.sin(shaft*1.32)+
      .09*Math.sin(shaft*2.60)+.29*low+.31*mid)*(.8+.25*Math.sin(pulse)+5*drift)
    // Crossfade the end over the head without a dip or a phase reset.
    const j=i%n,mix=i<n?1:j/overlap
    const tail=Math.cos(mix*Math.PI*.5),head=Math.sin(mix*Math.PI*.5)
    for(let k=0;k<beds.length;k++){
      const ch=channels[k]
      ch[j]=i<n?values[k]:ch[j]*head+values[k]*tail
    }
  }
  for(const ch of channels){
    let sum=0,sq=0
    for(const v of ch){sum+=v;sq+=v*v}
    const mean=sum/n,scale=.16/Math.sqrt(sq/n-mean*mean)
    for(let j=0;j<n;j++)ch[j]=(ch[j]-mean)*scale
  }
  sharedBeds.set(ctx,beds)
  return beds
}

// Convert independent flight inputs to normalized acoustic controls. The
// air keeps rushing past after a throttle cut, even as the rotors wind down.
export function flightControls(s,plane,fx={},clearance=Infinity){
  const p=voices[plane],fault=s.integrity,limits=fault?.limits
  const speed=unit(s.speed/385),pressure=unit(s.dynamicPressure/68000)
  const throttle=unit(s.power??fx.accel??0),brake=unit(s.brake??0)
  const pull=unit(Math.abs(s.normalG-1)/7)
  const aoa=curve((Math.abs(s.aoa)-.08)/.26)
  const edge=unit(Math.max(aoa,s.separation*2.3))
  const spin=s.maneuver?.kind==='roll'?s.maneuver.rate:0
  const roll=(s.bankRate||0)+spin
  const sweep=Math.tanh(roll*.33+(s.yawRate||0)*2.5)
  const loss=unit(limits?.thrust??0)
  const load=Math.max(pull,edge,Math.abs(sweep)*.51,fx.pull??0)
  const power=throttle*(1-.76*loss)
  const spool=unit(.31+.12*speed+.55*power-.29*brake-.25*loss)
  const burn=curve((power-p.light)/(1-p.light))
  const ground=curve(1-Math.min(s.altitude,clearance)/265)*speed
  const transonic=curve(1-Math.abs((s.mach??0)-.975)/.148)
  const lift=Math.sqrt(pressure)
  const gust=lift*(.52*load+.46*edge+.34*brake+.20*transonic)
  // Follow the same loads that drive buffet, lateral airflow and vibration.
  // Steady thrust and the normal 1g cruise keep the full engine spectrum.
  const duck=Math.max(curve((load-.08)/.73),.85*curve((Math.abs(sweep)-.15)/.74),
    .58*curve(brake),.35*transonic)
  const damage=unit(Math.max(loss,limits?.drag??0,s.damage??0))
  return {power,spool,burn,brake,load,edge,sweep,speed,pressure,ground,transonic,gust,damage,duck}
}

// Smooth the reduction in dB. A slower release bridges brief changes in G.
export function followManeuver(previous,target,dt){
  const lag=target>previous?.052:.35
  return previous+(target-previous)*(-Math.expm1(-dt/lag))
}

export function createFlightSound(ctx,output){
  const bank=flightTextures(ctx)
  const master=ctx.createGain(),canopy=ctx.createBiquadFilter(),body=ctx.createGain()
  master.gain.value=0
  canopy.type='lowpass';canopy.Q.value=-3
  canopy.connect(master);body.connect(master);master.connect(output)
  const guard=ctx.createBiquadFilter()
  guard.type='highpass';guard.frequency.value=32;guard.Q.value=-3
  guard.connect(canopy)
  // A short, dark ground return, suppressed high above the lake.
  const bounce=ctx.createDelay(.2),dark=ctx.createBiquadFilter(),reflected=ctx.createGain()
  dark.frequency.value=730;dark.Q.value=-4
  bounce.delayTime.value=.093;reflected.gain.value=0
  guard.connect(bounce).connect(dark).connect(reflected).connect(canopy)
  let time=0,last=null
  function set(param,value,lag=.055){
    if(last===null)param.setValueAtTime(value,time)
    else param.setTargetAtTime(value,time,lag)
  }
  function layer(index,offset,output=guard){
    const node=ctx.createBufferSource(),gain=ctx.createGain()
    const filter=ctx.createBiquadFilter(),pan=ctx.createStereoPanner()
    node.buffer=bank[index];node.loop=true;gain.gain.value=0
    filter.type='lowpass';filter.Q.value=-2.8
    node.connect(filter).connect(pan).connect(gain).connect(output)
    node.start(ctx.currentTime,offset)
    return (level,rate,hz,side,lag=.08)=>{
      set(gain.gain,level,lag)
      set(node.playbackRate,rate,.105)
      set(filter.frequency,hz,.10)
      set(pan.pan,side,.075)
    }
  }
  // Only sustained rotor and exhaust layers pass through this bus.
  // Intake transients, slipstream, buffet and structural sounds stay clear.
  const motors=ctx.createGain(),bass=ctx.createBiquadFilter()
  bass.type='lowshelf';bass.frequency.value=185
  motors.connect(bass).connect(guard)
  const engines=[-1,1].map(side=>({side,
    core:layer(0,side<0?.15:2.8,motors),fan:layer(2,side<0?.7:3.03,motors),
    flame:layer(1,side<0?2.64:.31,motors)}))
  // An intake resonance follows rotor speed, not groundspeed. Its
  // strongest change is during spool-up, brake application and unloading.
  const throat=ctx.createBiquadFilter(),intake=layer(3,4.16,throat)
  throat.type='bandpass'
  throat.connect(guard)
  const deep=layer(6,1.45,motors),echo=layer(6,3.5,motors)
  const left=layer(3,1.1),right=layer(3,3.36),buffet=layer(4,.53)
  const frame=layer(5,2.61,body),fracture=layer(4,3.17,body)
  let shaft=0,combustion=0,reduction=0
  return function update(state,plane,fx,clearance){
    time=ctx.currentTime
    if(!state||state.integrity?.down||state.watching){
      if(last!==null)master.gain.setTargetAtTime(0,time,.032)
      last=null
      return
    }
    const dt=last===null?0:Math.max(0,Math.min(.15,time-last))
    const p=voices[plane],inside=state.view===4
    const {power,spool,burn,brake,load,edge,sweep,speed,pressure,ground,
      transonic,gust,damage,duck}=flightControls(state,plane,fx,clearance)
    if(last===null){
      shaft=spool;combustion=burn;reduction=duck
      master.gain.setTargetAtTime(.835,time,.023)
    }
    shaft+=(spool-shaft)*(-Math.expm1(-dt/(spool>shaft?p.spool:.46)))
    combustion+=(burn-combustion)*(-Math.expm1(-dt/(burn>combustion?.048:.14)))
    const start=unit((burn-combustion)*3.7)
    const surge=unit(3.1*(spool-shaft)),coast=unit(3.1*(shaft-spool))
    reduction=followManeuver(reduction,duck,dt)
    set(motors.gain,10**(-6.5*reduction/20),.018)
    set(bass.gain,4.4-2.6*reduction,.035)
    const air=Math.sqrt(pressure)
    const drift=.006*Math.sin(time*4.41)+.004*Math.sin(time*7.17)
    set(canopy.frequency,inside?1430:11800,.075)
    set(reflected.gain,ground*(inside?.055:.23),.15)
    const r=state.integrity?.regions
    const rising=unit(1.7*(surge+.49*coast))
    const howl=curve(1-Math.abs(shaft-.70)/.305)
    set(throat.frequency,(plane?370:715)*(.61+.82*shaft+.13*edge),.052)
    set(throat.Q,plane?10.5:5,.084)
    intake((inside?.55:1)*(.063+.24*rising+.12*edge+
      (plane?1.22:.26)*howl+.14*load),.87+.23*shaft,2850,-.24*sweep,.054)
    const low=(inside?.64:1)*(.135+.070*shaft+.182*combustion+.245*start+.11*coast+.15*gust)
    deep(low*(1-.46*brake),.96+.24*shaft+.09*load,330,-.18)
    echo(low*(.39+p.rough*.55),.83+.27*shaft+.065*edge,440+290*start,.29)
    for(const {side,core,fan,flame} of engines){
      const hit=unit((side<0?r?.engineL:r?.engineR)??0)
      const throttle=1-.78*hit
      const wobble=1+side*(.007+drift)+.04*hit*Math.sin(time*37+side)
      const rpm=(.677+.624*shaft)*wobble*(1-.24*hit)
      const strength=(inside?.61:1)*throttle
      const width=side*(inside?.17:.37)
      core((.141+.098*shaft+.065*power)*(1-.46*brake)*strength,
        (.79+.35*shaft)*p.shaft*wobble,2550+2880*shaft,width,.108)
      fan((.025+.011*shaft+.122*surge+.061*coast+p.rough*.067)*strength,
        rpm*p.whistle,3320+1710*shaft,width*.57,.06)
      flame(((.108+p.rough*.237)*combustion+.167*start)*(1+p.rough*Math.sin(time*39+side)*.23)*strength,
        p.burn*(.85+.18*combustion+side*.025),2950+3900*combustion+1360*start,width*1.25,.041)
    }
    const sweepAir=Math.abs(sweep)*(.08+.12*pressure)
    const flow=(sweepAir+.026+.16*pressure+.035*brake+.046*transonic+.030*coast)*(inside?.51:1)
    const freq=1200+3280*speed*speed+950*brake+950*ground
    left(flow*(1+.58*sweep),.671+.565*speed,freq,-.65)
    right(flow*(1-.58*sweep),.695+.537*speed,freq,.65)
    buffet((.60*gust+.09*coast*air)*(inside?.76:1),
      .59+.47*speed+.11*edge,760+1510*load+.62*freq*brake,-.75*sweep,.049)
    frame((.015+.18*gust+.043*combustion+.075*load+p.rough*.067)*(inside?1.19:.54),
      p.shaft*(.7+.31*shaft+.085*speed),inside?680:1210,.07*sweep,.078)
    fracture(.16*damage*(1+.27*Math.sin(time*31.5))*(inside?1:.7),
      .78+speed*.48,510+1430*damage,.7*(state.damageSide??0))
    last=time
  }
}
