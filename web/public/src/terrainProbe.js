// A spherical terrain probe centred on the aircraft, in the same metres and
// coordinates as the clip rings. It serves reflections outside the camera;
// the in-view pass can still resolve finer features like trees and ripples.
import * as T from 'three'
import {Fn,If,Loop,Break,globalId,vec2,vec3,vec4,float,texture,textureStore,
  equirectDirection,equirectUV,uniform,mix} from 'three/tsl'

function atlas(width,height){
  const map=new T.StorageTexture(width,height)
  map.type=T.HalfFloatType
  map.wrapS=T.RepeatWrapping
  map.minFilter=map.magFilter=T.LinearFilter
  map.generateMipmaps=false
  map.name='Alpine • radiance'
  return map
}
export function terrainProbe(renderer,terrain,temporal){
  if(!renderer.backend.isWebGPUBackend)return null
  const {location,heightAt,visibility,cover,light,key,sky,density,fog}=terrain
  const center=uniform(new T.Vector3()),strength=uniform(0)
  const shift=uniform(new T.Vector3()),historyWeight=uniform(0)
  const width=temporal?128:192,height=width/2
  const scale=temporal?2:1
  const surface=p=>heightAt(p).max(0)
  const trace=Fn(([dir])=>{
    const result=vec4(0).toVar()
    // Start with short intervals for low flight. Grow with distance to
    // cover a complete tile without a fixed fine step to the horizon.
    const t=float(2).toVar(),lo=float(0).toVar()
    const at=d=>center.add(dir.mul(d))
    const above=p=>p.y.sub(surface(p.xz))
    Loop(48,()=>{
      const p=at(t).toVar()
      If(p.y.greaterThan(3600).and(dir.y.greaterThanEqual(0)),()=>{Break()})
      If(above(p).lessThanEqual(0),()=>{
        for(let i=0;i<6;i++){
          const mid=lo.add(t).mul(.5).toVar()
          If(above(at(mid)).greaterThan(0),()=>{lo.assign(mid)}).Else(()=>{t.assign(mid)})
        }
        const hit=at(t).toVar(),p=hit.xz,altitude=heightAt(p).toVar()
        const dx=vec2(12,0),dz=vec2(0,12)
        const n=vec3(surface(p.sub(dx)).sub(surface(p.add(dx))),24,
          surface(p.sub(dz)).sub(surface(p.add(dz)))).normalize().toVar()
        const cliff=mix(vec3(.136,.127,.123),vec3(.095,.108,.058),n.y.smoothstep(.62,.94))
        const land=mix(cliff,vec3(.026,.043,.025),cover(p).saturate())
        const snow=altitude.smoothstep(1460,1910).mul(n.y.smoothstep(.46,.91))
        const sun=visibility(p).toVar()
        const direct=key.mul(n.dot(light).saturate().mul(1.7)).mul(sun)
        const indirect=sky.mul(n.y.mul(.24).add(.19))
        const rock=mix(land,vec3(.84,.87,.90),snow).mul(direct.add(indirect))
        const glint=dir.reflect(vec3(0,1,0)).dot(light).saturate().pow(72).mul(sun)
        const water=sky.mul(vec3(.026,.091,.108)).add(key.mul(glint.mul(.39)))
        const color=mix(water,rock,altitude.smoothstep(-.5,1))
        const haze=t.mul(density).negate().exp()
        // Alpha holds hit distance for reprojection. Zero denotes a miss.
        result.assign(vec4(mix(fog,color,haze),t))
        Break()
      })
      lo.assign(t)
      t.assign(t.mul(1.14).add(5))
      If(t.greaterThan(16900),()=>{Break()})
    })
    return result
  })
  const target=atlas(width*scale,height*scale)
  const raw=temporal?atlas(width,height):target
  const encode=(hit,rgb)=>{
    const weight=hit.smoothstep(7400,16400).oneMinus().mul(hit.smoothstep(.01,1)).mul(strength)
    return vec4(rgb.mul(weight),weight)
  }
  const kernel=Fn(()=>{
    const index=globalId.xy
    const uv=vec2(index).add(.5).div(vec2(width,height))
    const hit=trace(equirectDirection(uv)).toVar()
    textureStore(raw,index,temporal?hit:encode(hit.a,hit.rgb)).toWriteOnly()
  })().compute([width/8,height/8,1],[8,8,1])
  // Previous radiance is indexed by world direction, never screen UV. The
  // camera can roll independently of the aircraft. Reproject each terrain
  // hit from the preceding probe origin and discard disoccluded samples.
  function resolve(previous,next){
    return Fn(()=>{
      const index=globalId.xy
      const uv=vec2(index).add(.5).div(vec2(width*scale,height*scale))
      const current=texture(raw,uv).level(0).toVar()
      const dir=equirectDirection(uv)
      const rgb=current.rgb.toVar()
      If(current.a.greaterThan(1).and(historyWeight.greaterThan(0)),()=>{
        const relative=dir.mul(current.a).add(shift).toVar()
        const length=relative.length().max(.001)
        const prior=texture(previous,equirectUV(relative.div(length))).level(0).toVar()
        const valid=prior.a.sub(length).abs().div(length).smoothstep(.025,.135).oneMinus()
        // Suppress bright trails as the reflection crosses the lake glint.
        const tolerance=current.rgb.mul(.32).add(.026)
        const diff=prior.rgb.sub(current.rgb)
        const clipped=diff.clamp(tolerance.negate(),tolerance)
        rgb.addAssign(clipped.mul(historyWeight).mul(valid))
      })
      textureStore(next,index,vec4(rgb,current.a)).toWriteOnly()
      textureStore(target,index,encode(current.a,rgb)).toWriteOnly()
    })().compute([width/4,height/4,1],[8,8,1])
  }
  const filters=[]
  if(temporal){
    const a=atlas(width*2,height*2),b=atlas(width*2,height*2)
    filters.push(resolve(a,b),resolve(b,a))
  }
  const map=texture(target)
  let last=-1,parity=0
  function update(active,fog,climate,cut){
    if(!active){last=-1;return}
    const weight=1-Math.min(.87,Math.max(0,fog)*1.4)
    shift.value.subVectors(location,center.value)
    const travel=shift.value.length()
    const reset=cut||last!==climate||travel>32||Math.abs(strength.value-weight)>.18
    if(!reset&&travel<.001&&Math.abs(strength.value-weight)<.001)return
    historyWeight.value=reset?0:.72*Math.max(0,1-travel/32)
    center.value.copy(location)
    strength.value=weight
    last=climate
    renderer.compute(kernel)
    if(temporal){
      renderer.compute(filters[parity])
      parity^=1
    }
  }
  function reflect(ray,base,rough){
    const uv=equirectUV(ray)
    const tap=p=>map.sample(p).level(0)
    let sample=tap(uv)
    if(rough){
      const x=vec2(1.4/width,0),y=vec2(0,1.4/height)
      sample=sample.mul(.36).add(tap(uv.add(x)).add(tap(uv.sub(x)))
        .add(tap(uv.add(y))).add(tap(uv.sub(y))).mul(.16))
    }
    const k=rough?.69:.92
    return base.mul(sample.a.mul(k).oneMinus()).add(sample.rgb.mul(k))
  }
  // Sample the reflected lower hemisphere for a broad secondary lobe. The
  // new term follows water/rock hue instead of tinting all paint uniformly.
  function bounce(normal){
    const ray=normal.mul(.68).sub(vec3(0,1,0)).normalize()
    const sample=map.sample(equirectUV(ray)).level(0)
    return sample.rgb.min(.45).mul(normal.y.mul(-.42).add(.58))
  }
  return {update,reflect,bounce}
}
