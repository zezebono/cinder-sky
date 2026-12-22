// Original, short Web Audio voices. Motion is sampled from the rendered
// bay and missile every frame, independent of the player's throttle.
const rate=32000,tau=2*Math.PI
const spans={unfold:.61,shut:.53,eject:.34,latch:.21,whoosh:1.62,cover:.17,
  hostileGun:.29,graze:.19,skin:.31,strike:.23}

function synth(ctx,name,small){
  const n=Math.round(spans[name]*rate)
  const b=ctx.createBuffer(1,n,rate),wave=b.getChannelData(0)
  let seed=977*name.charCodeAt(0)+82*name.length+(small?641:0)
  let hissLow=0,jet=0,resonance=0,bore=0
  let dc=0,bass=0,body=0,mid=0,air=0,slow=0,grain=0,phase=0
  for(let i=0;i<n;i++){
    const t=i/rate
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    const x=seed/2147483648-1
    dc+=.006*(x-dc);bass+=.026*(x-bass);body+=.095*(x-body)
    mid+=.32*(x-mid);air+=.88*(x-air)
    slow+=.002*(x-slow);grain+=.043*(x-grain)
    const rumble=17*(bass-dc),low=8.7*(body-bass)
    const rasp=4.2*(mid-body),hiss=2.1*(air-mid)
    let y=0
    if(name==='whoosh'){
      // A pressure front, then a rough continuous plume. The short-range
      // motor has an earlier, brighter peak and a shorter tail.
      const u=t*(small?1.32:1)
      const shock=Math.exp(-u/.048),rise=1-Math.exp(-u/.046)
      phase+=tau*(61+186*Math.exp(-u/.014))*(small?1.37:1)/rate
      const impulse=(1.62*Math.sin(phase)+1.15*rumble+.62*rasp+.43*hiss)*shock
      const crackle=Math.max(0,low+.6*rasp-.85)**2
      // Two noisy resonances widen on ignition and sweep down as the
      // flame recedes. Noise excitation keeps the motor free of pure tones.
      const sweep=.32+.68*Math.exp(-u/.34)
      const k=(.18+.16*slow+.043*grain)*sweep
      jet+=k*(rasp-hissLow-.21*jet);hissLow+=k*jet
      bore+=.049*sweep*(rumble-resonance-.39*bore);resonance+=.049*sweep*bore
      const plume=(small?.62:.88)*rumble+.72*low+.41*rasp+(small?.43:.25)*hiss+
        .24*(crackle-.19)*(1+.22*hiss)
      const flutter=1+.13*Math.sin(105*t+3*Math.sin(17*t))+4*slow+1.1*grain
      y=impulse+(.15+.89*rise)*(plume*flutter+.65*jet+.46*bore)*Math.exp(-u/.54)
    }else if(name==='graze'){
      const cross=Math.exp(-Math.abs(t-.047)*44)
      phase+=tau*(640+1400*Math.exp(-t/.057))/rate
      y=cross*(.4*Math.sin(phase)+.7*rasp+.9*hiss)
    }else if(name==='hostileGun'){
      y=(.92*low+.63*rasp+.82*rumble)*Math.exp(-t/.058)+hiss*Math.exp(-t/.007)
    }else{
      // A moving hydraulic drive or a double mechanical impact, with a
      // damped steel chassis underneath. No sustained pitched alert tones.
      const door=name==='unfold'||name==='shut',out=name==='unfold'
      const rack=name==='eject',hit=name==='skin'||name==='strike'
      const u=t-(rack?.031:hit?.013:.023)
      const weight=small?1.29:1
      const snap=Math.exp(-t/.013)+(u<0?0:.65*Math.exp(-u/.009))
      const mode=rack?91:hit?194:door?233:318
      const ring=tau*mode*weight*t
      const metal=(Math.sin(ring)+.41*Math.sin(ring*2.37)+.22*Math.sin(ring*5.78))
      y=(.72*rasp+(hit?1.08:.46)*hiss)*snap+
        (.8*low+.7*metal+(rack||hit?.84:.28)*rumble)*Math.exp(-t/(rack?.064:.035))
      if(hit)y+=(.45*hiss+.4*rasp)*Math.exp(-t/.07)*(1+.67*Math.sin(231*t))
      if(door){
        const a=Math.sin(Math.PI*i/n)
        phase+=tau*(out?348-216*a:157+180*a)/rate
        y+=a*(.33*low+.26*rasp+.13*hiss+.13*Math.sin(phase)+.07*Math.sin(3*phase))
      }
    }
    wave[i]=Math.tanh(y)*Math.min(1,i/19,(n-1-i)/790)
  }
  return b
}

// Only the player's own launch gets this wave and the wide, delayed
// reflections. Keep the rival's distant launch in its original space.
function ignition(ctx,plume,small){
  const dry=plume.getChannelData(0),n=dry.length
  const b=ctx.createBuffer(2,n,rate)
  const left=b.getChannelData(0),right=b.getChannelData(1)
  const speed=small?1.26:1
  let seed=small?8471:3691,phase=0,deep=0,body=0,lower=0,edge=0
  for(let i=0;i<n;i++){
    const t=i/rate*speed
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    const x=seed/2147483648-1
    deep+=.006*(x-deep)
    body+=.024*(x-body)
    lower+=.052*(x-lower)
    edge+=.24*(x-edge)
    // A downward sweep with short, uneven harmonics to carry the
    // weight of ignition on laptop speakers as well as headphones.
    phase+=tau*(49+49*Math.exp(-t/.066)+91*Math.exp(-t/.009))*speed/rate
    const chest=Math.sin(phase)+.42*Math.sin(phase*2.03)+.26*Math.sin(phase*3.17)
    const pulse=chest*Math.exp(-t/.138)*1.32
    const bed=12*(body-deep)+6*(lower-body)+1.1*(edge-lower)
    const wash=(1-Math.exp(-t/.021))*Math.exp(-t/.438)
    const mid=dry[i]+(small?.81:1)*(pulse+bed*wash*.98)
    const gain=Math.min(1,i/76,(n-1-i)/970)
    const l=(dry[i-974]||0)*.39+(dry[i-2609]||0)*.24+(dry[i-4807]||0)*.17
    const r=(dry[i-1327]||0)*.39+(dry[i-2027]||0)*.24+(dry[i-5251]||0)*.17
    left[i]=gain*Math.tanh(mid+l)
    right[i]=gain*Math.tanh(mid+r)
  }
  return b
}

// A short distance scale keeps the plume present for a moment in chase
// view. Use the listener's coordinate frame even during a bank or orbit.
export function motorPerspective(point,side,age,inside,small){
  const d=Math.hypot(point.x,point.y,point.z)
  const far=Math.max(0,d-29)
  const air=1/(1+far/(small?39:53))
  const focus=Math.exp(-age*3.6)
  const wake=(1-air)*.46*Math.exp(-age*1.32)
  const pan=.84*Math.tanh(3.1*point.x/Math.max(1,d)+focus*side*.23)
  return {pan:pan*(inside?.61:1),gain:(air+wake)*(inside?.72:1),
    hz:(inside?2330:8700)*(.11+.89*air)*(.38+.62*focus),pitch:(small?1.16:1)*(.68+.18*focus+.20*air)}
}

export function createOrdnanceAudio(ctx,output){
  const cache=new Map(),voices=new Set()
  let motor,variation=0
  function sample(name,small){
    const key=name+(small?'S':'M')
    if(!cache.has(key)){
      cache.set(key,name==='ignition'?ignition(ctx,sample('whoosh',small),small):synth(ctx,name,small))
    }
    return cache.get(key)
  }
  function play(name,side=0,kind='medium',inside=false,gap=0){
    const distant=name==='hostileLaunch'
    const key=distant?'whoosh':name
    if(!Object.hasOwn(spans,key))return
    const t=ctx.currentTime,small=kind==='short'
    const source=ctx.createBufferSource(),pan=ctx.createStereoPanner()
    const volume=ctx.createGain(),filter=ctx.createBiquadFilter()
    source.buffer=sample(name==='whoosh'?'ignition':key,small)
    source.connect(filter).connect(pan).connect(volume).connect(output)
    filter.type='lowpass';filter.Q.value=-3
    const v={source,volume,pan,filter,side,small,t}
    voices.add(v)
    source.onended=()=>{
      voices.delete(v)
      if(motor===v)motor=null
      source.disconnect();filter.disconnect();pan.disconnect();volume.disconnect()
    }
    const level={unfold:.165,shut:.128,latch:.20,eject:.335,cover:.136,whoosh:.41,
      hostileLaunch:.225,hostileGun:.31,graze:.33,skin:.49,strike:.38}[name]
    const range=distant||name==='hostileGun'||name==='strike'
    let air=1
    if(range)air=1/(1+gap/(distant?440:235))
    if(name==='graze')air=1/(1+gap*.059)
    const panX=range?side/Math.max(8,gap)*2.3:side*.47
    const angle=(name==='whoosh'?.49:.8)*Math.tanh(panX)
    const direct=name==='skin'||name==='cover'||name==='eject'
    volume.gain.value=level*air*(inside?(direct?.92:.64):1)
    pan.pan.value=angle*(inside?.65:1)
    filter.frequency.value=(inside?(direct?2930:1650):direct?5900:11600)*(range?.09+.56*air:1)
    const pitch=distant?.83:small?1.14:1
    source.playbackRate.value=pitch*(1+.023*Math.sin(++variation*13.97))
    if(name==='whoosh'){
      motor=v
      v.level=level
    }else if(name==='graze'){
      pan.pan.linearRampToValueAtTime(angle*.09,t+.155)
    }
    source.start(t)
  }
  function follow(point,inside){
    if(!motor||!point)return
    const t=ctx.currentTime,v=motor
    const m=motorPerspective(point,v.side,t-v.t,inside,v.small)
    v.pan.pan.setTargetAtTime(m.pan,t,.026)
    v.volume.gain.setTargetAtTime(m.gain*v.level,t,.044)
    v.filter.frequency.setTargetAtTime(m.hz,t,.04)
    v.source.playbackRate.setTargetAtTime(m.pitch,t,.038)
  }
  function hush(){
    motor=null
    for(const {volume,source} of voices){
      volume.gain.cancelScheduledValues(ctx.currentTime)
      volume.gain.setTargetAtTime(0,ctx.currentTime,.003)
      source.stop(ctx.currentTime+.016)
    }
    voices.clear()
  }
  return {play,follow,hush}
}
