// The far pass has radial depth in metres. These samples use only the depth
// of the near scene, where one scene unit is one metre.
import * as T from 'three'
import {Fn,If,uniform,screenUV,screenSize,vec2,vec3,vec4,float,mix} from 'three/tsl'

export function nearLight(frame,base,camera,sun,indirect){
  const lens=uniform(new T.Vector2()),clip=uniform(new T.Vector2())
  const light=uniform(new T.Vector3()),radius=uniform(1),power=uniform(0)
  const depth=frame.getTextureNode('depth'),limitZ=uniform(0)
  const color=frame.getTextureNode()
  const range=uv=>clip.x.div(clip.y.sub(depth.sample(uv).level(0).r))
  const image=Fn(()=>{
    const src=base.toVar(),uv=screenUV.toVar(),z=range(uv).toVar()
    const result=src.rgb.toVar()
    If(z.lessThan(limitZ),()=>{
      const inv=screenSize.reciprocal().toVar()
      const ray=p=>vec3(p.sub(.5).mul(lens),-1)
      const point=p=>ray(p).mul(range(p))
      const P=ray(uv).mul(z).toVar(),V=P.negate().normalize().toVar()
      const pixel=inv.y.mul(lens.y.abs()).mul(z).toVar()
      // Choose the depth-continuous side at silhouettes. dFdx alone also
      // picks up sky and canopy edges, producing a dark fringe in a bank.
      function diff(axis){
        const a=point(uv.add(axis)).sub(P).toVar(),b=P.sub(point(uv.sub(axis))).toVar()
        return a.z.abs().lessThan(b.z.abs()).select(a,b)
      }
      const dx=diff(vec2(inv.x,0)),dy=diff(vec2(0,inv.y))
      const normal=dy.cross(dx).add(vec3(0,0,1e-12)).normalize().toVar()
      const R=radius.min(pixel.mul(27)).max(pixel.mul(3)).toVar()
      const span=R.div(pixel).toVar()
      const blocked=float(0).toVar(),bounce=vec3(0).toVar()
      // GTAO: integrate the visible cosine-weighted arc on both halves of
      // three slices. Normalize by the unobstructed arc of the same normal.
      const cosine=normal.dot(V).clamp(.035,1).toVar()
      for(const angle of [.17,1.2172,2.2644]){
        const axis=vec2(Math.cos(angle),Math.sin(angle))
        const tangent=vec3(axis.x,axis.y.negate(),0)
        const T=tangent.sub(V.mul(tangent.dot(V))).normalize().toVar()
        const along=normal.dot(T).toVar()
        const local=vec2(cosine,along).normalize().toVar()
        const bias=local.y.asin().toVar()
        for(const side of [-1,1]){
          const horizon=float(-1).toVar()
          for(const fraction of [.1,.32,.83]){
            const step=span.mul(fraction).max(1.25)
            const offset=axis.mul(side).mul(step).round().mul(inv)
            const sampleUV=uv.add(offset).toVar()
            const D=point(sampleUV).sub(P).toVar()
            const dist2=D.dot(D).max(1e-12).toVar()
            const weight=dist2.div(R.mul(R)).smoothstep(.1,1.7).oneMinus()
            const towards=D.mul(dist2.inverseSqrt()).toVar()
            const h=V.dot(towards).sub(.032)
            const newH=mix(-1,h,weight).toVar()
            if(indirect){
              // One diffuse return from each newly visible angular band.
              // The donor must be in the receiver's hemisphere and closer
              // than the local radius. Depth-one sky is never a donor.
              const arc=newH.sub(horizon).clamp(0,.85)
              const facing=normal.dot(towards).sub(.055).saturate()
              const incident=color.sample(sampleUV).level(0).rgb.max(0)
              const flux=incident.div(incident.mul(.56).add(1))
              bounce.addAssign(flux.mul(facing.mul(arc).mul(weight)))
            }
            horizon.assign(horizon.max(newH))
          }
          const n=bias.mul(side),limit=n.add(Math.PI/2)
          const h=horizon.clamp(-1,1).acos().min(limit).toVar()
          const arc=t=>t.mul(2).sub(n).cos().negate().add(t.mul(2).mul(local.y).mul(side))
          blocked.addAssign(arc(limit).sub(arc(h)).max(0).mul(.25))
        }
      }
      // Short directional contact test. Limit thickness so a distant wing
      // cannot cast shadows across the intervening air or an instrument.
      const shadow=float(0).toVar()
      for(const fraction of [.12,.23,.42,.67,.95]){
        const q=P.add(light.mul(R.mul(fraction))).toVar()
        const st=q.xy.div(lens.mul(q.z.negate().max(.0001))).add(.5).toVar()
        const gap=q.z.negate().sub(range(st)).div(R).toVar()
        const edge=st.sub(.5).abs()
        const valid=edge.x.max(edge.y).smoothstep(.47,.5).oneMinus()
        const hit=gap.smoothstep(.053,.13).mul(gap.smoothstep(.24,.56).oneMinus())
        shadow.assign(shadow.max(hit.mul(valid).mul(1-.55*fraction)))
      }
      const ao=blocked.mul(1/3).saturate()
      const contact=shadow.mul(normal.dot(light).smoothstep(.12,.76)).mul(power)
      const lum=src.rgb.dot(vec3(.2126,.7152,.0722))
      const protect=lum.smoothstep(.38,1.5).oneMinus().mul(z.smoothstep(54,85).oneMinus())
      result.mulAssign(ao.mul(.59).add(contact.mul(.28)).mul(protect).oneMinus())
      if(indirect){
        const albedo=src.rgb.max(0).sqrt().mul(.86).add(.19).min(.75)
        result.addAssign(bounce.mul(albedo).mul(.165).mul(protect))
      }
    })
    return vec4(result,src.a)
  })()
  function update(inside,craft){
    // Dust and flame cards don't write depth. Do not project the contours
    // of the wreck through them when control moves to the impact camera.
    limitZ.value=inside?3:craft.visible?Math.min(85,camera.position.distanceTo(craft.position)+13):0
    const f=2*Math.tan(camera.fov*Math.PI/360)
    lens.value.set(f*camera.aspect,-f)
    clip.value.set(camera.near*camera.far/(camera.far-camera.near),camera.far/(camera.far-camera.near))
    light.value.copy(sun.position).transformDirection(camera.matrixWorldInverse)
    power.value=Math.min(1,sun.intensity*.27)
    radius.value=inside?.068:1.15
  }
  return {image,update}
}
