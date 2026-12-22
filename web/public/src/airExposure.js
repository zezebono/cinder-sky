import * as T from 'three'
import {Fn,If,uniform,screenUV,screenSize,vec2,vec4} from 'three/tsl'

// A narrow optical point spread in linear light. Four half-texel samples
// reconstruct a symmetric 3x3 tent with bilinear filtering. Keep the centre
// dominant, and limit light spilling out of very bright reflections.
export function softFocus(frame,strength){
  return Fn(()=>{
    const read=uv=>frame.sample(uv).level(0)
    const center=read(screenUV).toVar()
    const rgb=center.rgb.toVar()
    If(strength.greaterThan(0),()=>{
      const a=vec2(.5,.5).div(screenSize)
      const b=vec2(.5,-.5).div(screenSize)
      const pair=dx=>read(screenUV.add(dx)).rgb.add(read(screenUV.sub(dx)).rgb)
      const blur=pair(a).add(pair(b)).mul(.25)
      rgb.addAssign(blur.sub(center.rgb).min(center.rgb.add(.42)).mul(strength))
    })
    // Alpha on the terrain pass encodes distance, not opacity.
    return vec4(rgb,center.a)
  })()
}

// Project the travelled metres over a short shutter interval into the
// terrain pass. Its alpha holds radial distance in 100 km units. Only the
// scenery is exposed: the jet, cockpit glass and HUD are drawn afterwards.
export function airExposure(frame,camera,softness){
  const center=softFocus(frame,softness)
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)
    return {image:center,step(){}}
  const velocity=new T.Vector3(),inverse=new T.Quaternion()
  const travel=uniform(new T.Vector3()),lens=uniform(new T.Vector2())
  function step(s,dt,motion){
    if(!s.flight||s.watching||dt<=0){
      travel.value.setScalar(0)
      return
    }
    velocity.copy(motion).multiplyScalar(1/dt)
    // Short, velocity-aligned exposure over the terrain only. The
    // outboard pixels travel farthest on a low, fast pass.
    const shutter=.055*T.MathUtils.smoothstep(velocity.length(),90,325)
    velocity.applyQuaternion(inverse.copy(camera.quaternion).invert())
    const half=2*Math.tan(camera.fov*Math.PI/360)
    lens.value.set(half*camera.aspect,half)
    travel.value.set(-velocity.x/lens.value.x,velocity.y/lens.value.y,-velocity.z).multiplyScalar(shutter)
  }
  const image=Fn(()=>{
    const src=center.toVar()
    const pixel=screenUV.sub(.5)
    const border=pixel.length().smoothstep(.125,.555)
    const offset=pixel.mul(lens)
    const depth=src.a.mul(100000).div(offset.dot(offset).add(1).sqrt()).max(25)
    const flow=pixel.mul(travel.z).add(travel.xy).mul(border).div(depth)
    const step=flow.div(flow.dot(flow).mul(1150).add(1).sqrt()).toVar()
    const out=src.rgb.toVar()
    If(step.dot(step).greaterThan(.00000029),()=>{
      // Depth rejection prevents a distant bright sky leaking through
      // trees and cliffs when a close object sweeps past the lens.
      const sum=src.rgb.mul(1.12).toVar(),weight=src.a.mul(0).add(1.12).toVar()
      for(const t of [-.5,-.33,-.16,.16,.33,.5]){
        const uv=screenUV.add(step.mul(t)).clamp(.0001,.9999)
        const sample=frame.sample(uv).level(0).toVar()
        const w=sample.a.sub(src.a).abs().div(src.a.max(.0005)).smoothstep(.07,.28).oneMinus()
        sum.addAssign(sample.rgb.mul(w))
        weight.addAssign(w)
      }
      out.assign(sum.div(weight))
    })
    return vec4(out,src.a)
  })()
  return {step,image}
}
