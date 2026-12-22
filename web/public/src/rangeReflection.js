import {Fn,If,float,vec2,vec4,mix,cameraViewMatrix,cameraProjectionMatrix,
        cameraPosition,positionWorld} from 'three/tsl'

// The mountain pass is already complete, including the lake and its mirror.
// Alpha encodes radial range in 100 km units, not clip depth. Both cameras
// share a basis, so the offset from eye to aircraft is in the right frame.
export function rangeReflection(range,ray,environment,rough=false){
  if(!range)return environment
  return Fn(()=>{
    const result=environment.toVar()
    const dir=cameraViewMatrix.mul(vec4(ray,0)).xyz.toVar()
    If(dir.z.lessThan(-.08),()=>{
      const eye=cameraViewMatrix.mul(vec4(positionWorld.sub(cameraPosition),0)).xyz.toVar()
      const along=eye.dot(dir).toVar()
      const side2=eye.dot(eye).sub(along.mul(along)).max(0).toVar()
      const focal=vec2(cameraProjectionMatrix.element(0).x,cameraProjectionMatrix.element(1).y).mul(vec2(.5,-.5))
      const project=v=>v.xy.mul(focal).div(v.z.negate().max(.001)).add(.5)
      const sample=p=>range.sample(p.clamp(.001,.999)).level(0)
      // Refine the distant projection twice for close banks and lake water.
      // Intersect each sampled range sphere with the actual reflected ray.
      const at=p=>{
        const d=sample(p).a.mul(100000).toVar()
        return d.mul(d).sub(side2).max(0).sqrt().sub(along).toVar()
      }
      const first=at(project(dir))
      const t=at(project(eye.add(dir.mul(first))))
      const hit=eye.add(dir.mul(t)).toVar()
      const uv=project(hit).toVar()
      const edge=uv.sub(.5).abs()
      const fade=edge.x.max(edge.y).smoothstep(.36,.495).oneMinus()
      If(t.greaterThan(.5).and(hit.z.lessThan(0)).and(fade.greaterThan(0)),()=>{
        const core=sample(uv).toVar()
        const depth=hit.length().toVar()
        const agree=rgba=>rgba.a.mul(100000).sub(depth).abs()
          .div(depth.add(3)).smoothstep(.035,.24).oneMinus()
        const confidence=fade.mul(agree(core)).mul(core.a.smoothstep(.22,.76).oneMinus())
        // A fixed angular footprint in the view basis keeps reflections
        // stable under zoom. Reject taps across the terrain/sky boundary.
        const spread=focal.abs().mul(rough?.036:.006)
        const rgb=core.rgb.min(1.8).toVar()
        const sum=rgb.mul(rough?1.5:3).toVar()
        const count=float(rough?1.5:3).toVar()
        for(const [x,y] of [[.91,.41],[-.91,-.41],[.41,-.91],[-.41,.91]]){
          const tap=sample(uv.add(spread.mul(vec2(x,y)))).toVar()
          const w=agree(tap).toVar()
          sum.addAssign(tap.rgb.min(1.8).mul(w))
          count.addAssign(w)
        }
        result.assign(mix(result,sum.div(count),confidence.mul(rough?.75:.92)))
      })
    })
    return result
  })()
}
