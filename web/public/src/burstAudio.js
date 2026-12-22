// One stereo report per rendered pulse. Synthesize exterior and cabin
// together, retaining the same action but different transmission paths.
const rate=24000,tau=2*Math.PI
function report(context,plane,variation){
  const frames=rate*.42
  const buffers=[0,1].map(()=>context.createBuffer(2,frames,rate))
  const [[left,right],[seatL,seatR]]=buffers.map(b=>[b.getChannelData(0),b.getChannelData(1)])
  let seed=1093+variation*11119+plane*607
  function noise(){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0
    return seed/2147483648-1
  }
  const pitch=(plane?.71:1.05)*(1+.055*noise()),weight=1+.12*noise()
  let dc=0,low=0,body=0,air=0,edge=0,flutter=0,cabin=0,frame=0,direct=0
  let recoil=0,chamber=0,rotor=0
  const history=new Float32Array(frames)
  for(let i=0;i<frames;i++){
    const t=i/rate,n=noise(),rise=Math.min(1,i/6,(frames-1-i)/550)
    dc+=.013*(n-dc);low+=.051*(n-low);body+=.165*(n-body)
    air+=.51*(n-air);edge+=.91*(n-edge);flutter+=.007*(noise()-flutter)
    // Initial muzzle pressure wave, turbulent discharge and steel resonance.
    const snap=Math.exp(-t/.004),blast=Math.exp(-t*(plane?26:41))
    const roll=Math.exp(-t/.093)
    recoil+=tau*pitch*(102+182*snap+34*blast)/rate
    chamber+=tau*pitch*(333+84*blast)*(1+.27*flutter)/rate
    const kick=weight*(Math.sin(recoil)+.35*Math.sin(chamber))*blast
    const bass=9*(low-dc),mid=4.5*(body-low),top=(air-body)*2.7
    const plume=((1.23*bass+.95*mid+(plane?.53:.72)*top)*blast+
      (2.9*(edge-body)+.43*Math.sin(chamber*4.93))*snap+
      (.78*bass+.48*mid+.21*top)*Math.exp(-t/.117))*(1+2.3*flutter)
    // Cyclic mechanical rasp left running under the burst. At the end of
    // the burst the last source coasts to a stop and the cover latches.
    rotor+=tau*pitch*(55+176*roll)*(1+.24*flutter)/rate
    const rasp=(Math.sin(rotor)+.73*Math.sin(rotor*3.09)+.49*Math.sin(rotor*5.83))
    const drive=((.33*rasp+.46*mid+.28*top)*(.86+.28*Math.sin(rotor*.49)))*roll
    const u=t-.317
    const latch=u<0?0:Math.min(1,u*3500)*Math.exp(-u/.014)*
      (.32*top+.25*mid+.31*Math.sin(1940*u)+.19*Math.sin(5715*u))
    const action=drive*(plane?.48:1.33)+.54*latch
    const muzzle=Math.tanh((plane?1.06:.73)*kick+.66*plume+.42*action)
    // A tight early reflection broadens the plume. Keep recoil centred
    // while the high-frequency attack favours the right shoulder.
    history[i]=muzzle
    const a=i>547?history[i-548]:0,b=i>802?history[i-803]:0
    direct+=.16*(muzzle-direct)
    const base=.196*rise
    left[i]=base*(.80*muzzle+.13*direct+.21*a+.3*action)
    right[i]=base*(1.07*muzzle+.15*b+.36*action)
    cabin+=.23*(muzzle-cabin)
    frame+=.13*(.84*kick+.40*action+.23*bass*roll-frame)
    const seat=.72*cabin+.68*frame+.17*action
    seatL[i]=base*(seat+.05*a)
    seatR[i]=base*(seat+.09*muzzle+.06*b)
  }
  return buffers
}

export function createBurstAudio(){
  let context,output,banks,seed=619,index=0,next=0,last
  const active=new Map()
  function unlock(shared,bus){
    if(!shared&&!globalThis.AudioContext)return
    try{
      if(!context||context.state==='closed'||shared&&shared!==context){
        hush()
        context=shared??new AudioContext({latencyHint:'interactive'})
        output=bus??context.destination
        banks=[0,1].map(p=>Array.from({length:9},(_,i)=>report(context,p,i)))
      }
      if(!shared&&context.state!=='running')context.resume().catch(()=>{})
    }catch{ /* Audio output is optional, including in a restricted browser. */ }
  }
  function shot(inside,plane=0){
    if(context?.state!=='running'||!banks)return
    const now=context.currentTime,at=Math.max(now,next)
    // Smooth frame jitter at the game's 18 Hz without replaying a backlog.
    if(at-now>.067)return
    const continuing=last&&at-next<.1
    if(continuing){
      // A following shot takes over the mechanism. Leave enough of the
      // previous report to bridge the gap without stacking tail sounds.
      last.gain.setValueAtTime(last.level,at)
      last.gain.linearRampToValueAtTime(0,at+.066)
      last.source.stop(at+.067)
    }
    next=at+1/18
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    index=(index+1+(seed>>>29))%9
    const source=context.createBufferSource(),level=context.createGain()
    source.buffer=banks[plane][index][inside?1:0]
    level.gain.value=(continuing?.95:1.09)*(1+.05*Math.sin(seed))
    source.connect(level)
    level.connect(output)
    last={source,gain:level.gain,level:level.gain.value}
    active.set(source,level)
    source.onended=()=>{
      source.disconnect()
      level.disconnect()
      active.delete(source)
      if(last?.source===source)last=null
    }
    source.start(at)
  }
  function hush(){
    next=0;last=null
    if(!active.size)return
    const now=context.currentTime,running=context.state==='running'
    for(const [source,level] of active){
      if(running){
        level.gain.cancelScheduledValues(now)
        level.gain.setTargetAtTime(0,now,.002)
      }else level.disconnect()
      source.stop(running?now+.008:now)
    }
    active.clear()
  }
  return {unlock,shot,hush}
}
