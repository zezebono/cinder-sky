// One shared graph for gameplay and offline renders. Keep quiet flight
// unchanged. Leave headroom for simultaneous gun, impact and fly-by peaks.
export function createMix(context){
  const sum=context.createGain(),master=context.createGain()
  const limiter=context.createWaveShaper()
  // WaveShaper clamps its input to [-1,1]. Scale first so even the largest
  // overlaps see a smooth knee instead of hitting a hard digital ceiling.
  sum.gain.value=.25
  const curve=new Float32Array(8193)
  for(let i=0;i<curve.length;i++){
    const x=8*i/(curve.length-1)-4
    const over=Math.abs(x)-.5
    curve[i]=over<=0?x:Math.sign(x)*(.5+.36*Math.tanh(over/.36))
  }
  limiter.curve=curve
  sum.connect(limiter).connect(master).connect(context.destination)

  function bus(level,output=sum){
    const node=context.createGain()
    node.gain.value=level
    node.connect(output)
    return node
  }
  const background=bus(1),radio=bus(.84)
  const flight=bus(1,background),music=bus(1,background),effects=bus(.86),gun=bus(.76),alerts=bus(1)

  // A separate gain stage leaves warning tones and their timing untouched.
  function radioActive(active){
    background.gain.setTargetAtTime(active?.55:1,context.currentTime,active?.03:.18)
  }

  // Repeated warning ticks renew the hold. Never turn down the warning
  // itself or the directional approach cue in the last moments of a pass.
  function warn(name){
    const now=context.currentTime,hold=name==='painted'?.40:.17
    for(const bus of [flight,music]){
      const level=bus.gain
      level.cancelScheduledValues(now)
      level.setTargetAtTime(bus===flight?.84:.72,now,.012)
      level.setTargetAtTime(1,now+hold,.16)
    }
  }
  function mute(off){
    const now=context.currentTime
    master.gain.setTargetAtTime(off?0:1,now,off?.007:.018)
    if(off)for(const bus of [flight,music]){
      bus.gain.cancelScheduledValues(now)
      bus.gain.setTargetAtTime(1,now,.07)
    }
  }
  return {flight,music,effects,gun,alerts,radio,radioActive,mute,warn}
}
