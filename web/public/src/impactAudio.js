// Airframe impacts. Banks are generated once and shared by all listeners.
// Pressure is correlated across both ears. Fragments and late reflections
// fan out after the first wavefront, even when the source is dead ahead.
const rate=24000,tau=2*Math.PI
const unit=x=>Math.max(0,Math.min(1,x))
const durations={breakup:2.6,blast:1.04,decoy:.57,panel:.36,frame:.52}
function build(ctx,key){
  const n=Math.round(rate*durations[key]),b=ctx.createBuffer(2,n,rate)
  const l=b.getChannelData(0),r=b.getChannelData(1)
  const breakup=key==='breakup',light=key==='decoy',panel=key==='panel'
  const explosive=breakup||light||key==='blast'
  let seed=4129+17*n
  function noise(){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return seed/2147483648-1
  }
  // Irregular metal ribbons. Each is an excitation followed by a cluster
  // of inharmonic flexural modes. The initial strike stays at the surface.
  function tear(time,weight,bend,swing){
    const start=Math.floor(rate*time),end=Math.min(n,start+rate*.24)
    const f=tau*bend/rate
    let a=0,z=0,c=0,s=1,flutter=0
    const decay=Math.exp(-1/(rate*(.024+.009*noise())))
    for(let i=start;i<end;i++){
      const t=(i-start)/rate,x=noise()
      flutter+=.022*(x-flutter)
      a+=f*(1+flutter*.42)
      z+=f*(2.61+.023*Math.sin(110*t))
      c+=f*5.14
      const strike=(.40*Math.sin(a)+.32*Math.sin(z)+.15*Math.sin(c))*(1+2.3*flutter)
      const h=weight*s*Math.min(1,t*4700)*(strike+1.52*x*s*s*s)
      l[i]+=h*(1-swing);r[i]+=h*(1+swing)
      s*=decay
    }
  }
  if(!light){
    tear(.0004,explosive?.76:1.15,panel?541:279,0)
    tear(.013,.6,panel?874:497,0)
    const count=breakup?13:explosive?7:5
    for(let k=0;k<count;k++){
      const t=.023+(breakup?1.31:explosive?.52:.205)*((k+.5+.44*noise())/count)**1.49
      tear(t,(explosive?.74:1)*(.55+.28*noise())*(1-k/count*.70),645+noise()*445,.77*noise())
    }
  }
  // Several local pressure peaks merge into one expanding cloud. These
  // decay rates let high frequencies recede before the low turbulent tail.
  const scale=breakup?1.10:light?.135:explosive?.46:panel?.12:.21
  const fade=Math.exp(-1/(rate*.48*scale))
  const soften=Math.exp(-1/(rate*.182*scale))
  let dc=0,sub=0,low=0,mid=0,top=0,dust=0,throb=0
  let diffuse=0,shock=1,bed=1,heat=1,crack=1
  const pulses=breakup?[.078,.166,.295,.53,.84,1.17]:light?[]:explosive?[.071,.198]:[]
  let next=0,body=0,slap=0,plume=0,wash=0
  let tearBand=0,tearLow=0,shockLow=0,shockBand=0
  for(let i=0;i<n;i++){
    const t=i/rate,x=noise()
    dc+=.009*(x-dc);sub+=.025*(x-sub);low+=.084*(x-low)
    mid+=.315*(x-mid);top+=.85*(x-top)
    throb+=.004*(noise()-throb)
    dust+=.17*(noise()-dust)
    diffuse+=.041*(dust-diffuse)
    if(t>=pulses[next]){
      const force=(breakup?.49:.36)/(1+.39*next++)
      bed+=force;heat+=force*.74;crack+=force*.46
    }
    const bass=18*(sub-dc),growl=9*(low-sub),grain=4*(mid-low)
    plume+=.049*(bass-plume)
    wash+=.12*(growl-wash)
    const roar=(.61*plume+.17*bass+.25*wash+.08*growl)*bed+(.21*grain+.13*(top-mid))*heat
    const front=(.52*growl+.63*grain+1.36*(top-mid))*crack
    // Damped panel movement under a short, asymmetrical pressure pulse.
    const u=t*(panel?1850:explosive?384:810)
    const pressure=u>10?0:2.9*(1-u)*Math.exp(-u)
    body+=(panel?.099:explosive?.023:.044)*(pressure+.24*growl*crack-slap-.32*body)
    slap+=(panel?.099:explosive?.023:.044)*body
    // A short, bending resonance as the stressed frame releases.
    // A broader secondary pressure pulse follows a full breakup.
    const bend=.105+.30*crack+.033*Math.sin(t*73)+.16*throb
    tearBand+=bend*(grain-tearLow-.17*tearBand)
    tearLow+=bend*tearBand
    shockBand+=.018*(growl-shockLow-.35*shockBand)
    shockLow+=.018*shockBand
    const flex=light?0:tearBand*(explosive?.23:.31)*heat
    const delta=t-.31
    const secondary=breakup&&delta>0?.43*(shockLow+.54*grain)*
      Math.min(1,delta*63)*Math.exp(-delta*4.8):0
    const dry=flex+secondary+(pressure+1.31*slap)*shock+.84*front+
      roar*(.94+3.2*throb)*(explosive?.78:.63)*(1-.64*shock)
    const spread=(1-shock)*(1.02*diffuse*bed+.35*dust*heat)
    const edge=Math.min(1,i/10,(n-1-i)/1700)
    const early=i>462?l[i-463]*.22:0,late=i>712?r[i-713]*.19:0
    l[i]=edge*Math.tanh(l[i]+dry+spread+late)
    r[i]=edge*Math.tanh(r[i]+dry-spread+early)
    shock*=.9984;bed*=fade;heat*=soften;crack*=.994
  }
  return b
}

export function createImpactAudio(ctx,output){
  const cache=new Map(),active=new Set()
  const recent=[-Infinity,-Infinity]
  // Bake the longest tail between frames, with the same synchronous
  // fallback when the first destruction arrives before an idle callback.
  globalThis.requestIdleCallback?.(()=>{
    if(ctx.state!=='closed'&&!cache.has('breakup'))cache.set('breakup',build(ctx,'breakup'))
  })
  let sequence=0
  function play(name,side=0,gap=0,inside=false,info={}){
    const {weapon='gun',own=false,zone='',severity=.3}=info
    const t=ctx.currentTime,hit=name==='hit',small=name==='decoy'
    const light=/^(wing|tail|fin|flap|tip)/.test(zone)
    const key=!hit?name:weapon==='missile'?'blast':light?'panel':'frame'
    if(!Object.hasOwn(durations,key))return
    const index=own?1:0,interval=t-recent[index]
    // Fold only repeated bullet strikes. A simultaneous missile or
    // fragment impact has its own pressure front and decay.
    const gun=hit&&weapon==='gun'
    if(gun&&interval<.034)return
    if(gun)recent[index]=t
    if(!cache.has(key))cache.set(key,build(ctx,key))
    const distance=own?0:Math.max(0,gap)
    const air=1/(1+distance/(hit?525:850))
    const bearing=Math.tanh(side/(own?2.25:Math.max(5,distance*.62)))
    const weight=unit(severity)
    const cluster=gun&&interval<.18?.74:1
    const level=small?.43:!hit?.76:weapon==='missile'?.71:own?.63:.57
    const perspective=inside?(own?1:.73):1
    const gain=level*air*perspective*cluster*(hit?.69+.31*weight:1)
    const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter()
    const pan=ctx.createStereoPanner(),volume=ctx.createGain()
    source.buffer=cache.get(key)
    const pitch=zone==='nose'?1.12:zone?.startsWith('engine')?.88:1
    source.playbackRate.value=(hit?pitch*(1.05-.12*weight):1)*
      (1+(hit?.105:.038)*Math.sin(++sequence*2.41))
    filter.type='lowpass';filter.Q.value=-3
    filter.frequency.value=(inside?(own?5200:2100):10600)*(.13+.87*air*air)
    pan.pan.value=bearing*(own?.64:.77)
    volume.gain.value=gain
    source.connect(filter).connect(pan).connect(volume).connect(output)
    const voice={source,volume}
    active.add(voice)
    source.onended=()=>{
      active.delete(voice)
      source.disconnect();filter.disconnect();pan.disconnect();volume.disconnect()
    }
    source.start(t+Math.min(.118,distance*.00019))
  }
  function hush(){
    const t=ctx.currentTime
    for(const {source,volume} of active){
      volume.gain.setTargetAtTime(0,t,.003)
      source.stop(t+.016)
    }
    active.clear();recent.fill(-Infinity)
  }
  return {play,hush}
}
