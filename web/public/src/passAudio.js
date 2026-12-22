// Build these small mono voices once. The audio graph handles bearing,
// distance and mute independently for each live or replayed event.
const banks=new WeakMap()
const rate=32000,tau=2*Math.PI
const spans={stall:.42,lock:.32,painted:.39,warning:.084,approach:.30,pass:1.39}
const ramp=x=>Math.max(0,Math.min(1,x))
function alertTone(name,t){
  if(name==='stall'){
    const u=t%.21,a=tau*326*u
    return .089*(Math.sin(a)+.32*Math.sin(a*2)+.18*Math.sin(a*3))*ramp(u/.014)*ramp((.163-u)/.054)
  }
  if(name==='warning'){
    return .064*Math.sin(tau*990*t)*ramp(t/.006)*ramp((.08-t)/.037)**2
  }
  const friendly=name==='lock'
  // Rising clean confirmation, falling raspy two-stroke warning.
  const interval=friendly ? .083 : .164
  const second=t>=interval
  const u=second?t-interval:t
  const duration=friendly?(second ? .224 : .082):(second ? .203 : .128)
  const f=friendly ? (second?1250:834) : (second?551:736)
  const a=tau*f*u
  const shape=ramp(u/.005)*ramp((duration-u)/(friendly ? .105 : .041))
  return shape*(friendly?
    .087*(Math.sin(a)+.115*Math.sin(2*a)) :
    .079*(Math.sin(a)+.35*Math.sin(3*a)+.18*Math.sin(5*a))*(.88+.12*Math.cos(tau*33*t)))
}

function flyby(wave,approach,inside){
  let seed=approach?73901:67543
  let shock=0,duct=0,band=0,flutter=0
  let low=0,mid=0,high=0,deep=0,sub=0,cabin=0,phase=0,ring=0,gust=0
  for(let i=0;i<wave.length;i++){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0
    const noise=seed/2147483648-1,t=i/rate
    // Follow the pitch bend across the listener. The low rumble spreads
    // out behind a much shorter pass of high-frequency exhaust noise.
    const shift=approach ? .29+.71*ramp(t/.24)**2 : Math.exp(-t/.146)
    sub+=.009*(noise-sub)
    deep+=.031*(noise-deep)
    low+=(.062+.076*shift)*(noise-low)
    mid+=(.13+.26*shift)*(noise-mid)
    high+=(.35+.5*shift)*(noise-high)
    gust+=.0031*(noise-gust)
    const body=(low-deep)*4.6+(mid-low)*3.6
    const air=(high-mid)*1.47
    const rumble=(deep-sub)*10.8
    phase+=tau*(380+shift*1150)*(1+.24*gust)/rate
    // A narrow band of turbulent air crosses the ear faster than the wake.
    const k=.049+.17*shift+.046*flutter
    band+=k*(body-duct-.17*band);duct+=k*band
    flutter+=.017*(noise-flutter)
    const whine=.11*Math.sin(phase)+.04*Math.sin(phase*1.98)+.60*band*(1+1.85*flutter)
    let x
    if(approach){
      const rise=ramp(t/.186)
      x=(body*.64+air*.79+whine*.91+rumble*.29)*rise**2.8*ramp((.295-t)/.08)
    }else{
      // The abrupt pressure front rings briefly through the airframe.
      ring+=tau*(67+147*Math.exp(-t/.033))/rate
      // A narrow bipolar front precedes the longer, irregular wake.
      shock+=.035*(noise-shock)
      const snap=(1-2*ramp(t/.011))*Math.exp(-t/.012)
      const crack=(Math.sin(ring)+air*.81)*Math.exp(-t/.039)+
        1.1*snap+(high-low)*1.92*Math.exp(-t/.014)
      const swell=.71+.33*Math.sin(24*t+.9)+.13*Math.cos(83*t)
      const roar=(body*.79+air*.49+whine*.89)*(1+.93*shock)*Math.exp(-t/.222)
      const wake=rumble*swell*(1.04-.72*Math.exp(-t/.042))*Math.exp(-t/.38)
      x=(crack*1.1+roar+wake)*ramp(t/.0027)*ramp((1.37-t)/.16)
    }
    const soft=Math.tanh(x)
    cabin+=.18*(soft-cabin)
    wave[i]=inside?cabin:soft
  }
}
function sample(context,name,cabin){
  if(!banks.has(context))banks.set(context,new Map())
  const cache=banks.get(context)
  const key=cabin?name+'-interior':name
  if(!cache.has(key)){
    const buffer=context.createBuffer(1,Math.round(spans[name]*rate),rate)
    const wave=buffer.getChannelData(0)
    if(name==='approach'||name==='pass')flyby(wave,name==='approach',cabin)
    else for(let i=0;i<wave.length;i++)wave[i]=alertTone(name,i/rate)
    cache.set(key,buffer)
  }
  return cache.get(key)
}

// Use spare time during the warning to keep the first close fly-by smooth.
// Browsers without idle scheduling build the same voices on first use.
function prewarm(context,cockpit){
  if(!globalThis.requestIdleCallback)return
  const bank=banks.get(context),key=cockpit?'warm-interior':'warm'
  if(bank.has(key))return
  bank.set(key,true)
  for(const name of ['approach','pass']){
    globalThis.requestIdleCallback(()=>{
      if(context.state!=='closed')sample(context,name,cockpit)
    })
  }
}

export function passMotion(incoming,side,gap,{speed=315,height=0,lead=.18}={}){
  const fast=ramp((speed-160)/520)
  const close=1-ramp(gap/60)
  const elevation=Math.tanh(height/7)
  const shift=.86+.27*fast
  const duration=incoming?Math.max(.115,Math.min(.22,lead)):.16
  const pitch=shift*(1+.07*elevation)
  return {duration,pitch:incoming?.17/duration:pitch,
    endPitch:incoming?1.22+.18*fast:pitch*(.87-.20*fast),
    bearing:.86*Math.tanh(side/3.8),gain:(incoming?.293:.537)*(.74+.26*close)/(1+.018*gap)}
}

export function passAudio(context,name,side=0,gap=8,cockpit=false,output=context.destination,info){
  if(!Object.hasOwn(spans,name))return
  const spatial=name==='approach'||name==='pass'
  const source=context.createBufferSource(),volume=context.createGain()
  source.buffer=sample(context,name,spatial&&cockpit)
  const t=context.currentTime
  if(spatial){
    const incoming=name==='approach'
    const m=passMotion(incoming,side,gap,info)
    const pan=context.createStereoPanner()
    volume.gain.value=m.gain*(cockpit?.69:1)
    if(source.playbackRate){
      source.playbackRate.setValueAtTime(m.pitch,t)
      source.playbackRate.linearRampToValueAtTime(m.endPitch,t+m.duration)
      if(!incoming)source.playbackRate.linearRampToValueAtTime(.98,t+.43)
    }
    pan.pan.setValueAtTime(m.bearing*(incoming?.16:1),t)
    pan.pan.linearRampToValueAtTime(m.bearing*(incoming?1:.58),t+m.duration)
    if(!incoming)pan.pan.linearRampToValueAtTime(.09*m.bearing,t+.78)
    source.connect(pan).connect(volume)
  }else source.connect(volume)
  volume.connect(output)
  source.start(t)
  if(name==='painted'||name==='warning')prewarm(context,cockpit)
  return ()=>{
    const now=context.currentTime
    volume.gain.setTargetAtTime(0,now,.003)
    source.stop(now+.015)
  }
}
