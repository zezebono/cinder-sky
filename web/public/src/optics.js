// P1.13. Both rendering backends use the same lighting and surface functions.
import {plume} from './plume.js'
import {finish} from './finish.js'
import {flightFrame} from './heatWake.js'
import {rangeReflection} from './rangeReflection.js'
import * as T from 'three'
import {output,normalViewGeometry, screenUV, cameraProjectionMatrix, normalWorld, cameraPosition, positionWorld, positionLocal, normalWorldGeometry, normalGeometry, texture, uniform, uv, equirectUV, mix, vec2, vec3, vec4, float, materialRoughness, materialMetalness, vertexColor} from 'three/tsl'

// The display panoramas are sRGB. Rebuild a separate, unclipped lighting
// source, restoring broad cloud highlights before the GGX convolution.
const linear=Float32Array.from({length:256},(_,i)=>i<=10?i/3294.6:((i/255+.055)/1.055)**2.4)
const half=T.DataUtils.toHalfFloat
export function lightProbe(pano,pmrem,index){
  const c=document.createElement('canvas')
  const w=c.width=1024,h=c.height=512
  const ctx=c.getContext('2d',{willReadFrequently:true})
  ctx.translate(0,h);ctx.scale(1,-1)
  ctx.drawImage(pano.image,0,0,w,h)
  const src=ctx.getImageData(0,0,w,h).data
  const hdr=new Uint16Array(src.length)
  const shoulder=[2.46,2.52,1.35,1.48,3.37,2.39][index]
  const tint=index===4?.11:.206
  for(let i=0;i<src.length;i+=4){
    const r=linear[src[i]],g=linear[src[i+1]],b=linear[src[i+2]]
    const y=r*.2126+g*.7152+b*.0722
    const gain=.749+.19*y+shoulder*y*y*y*y*y*y
    hdr[i]=half(((1-tint)*r+tint*y)*gain)
    hdr[i+1]=half(((1-tint)*g+tint*y)*gain)
    hdr[i+2]=half(((1-tint)*b+tint*y)*gain)
    hdr[i+3]=0x3c00
  }
  const low=new T.DataTexture(hdr,w,h,T.RGBAFormat,T.HalfFloatType)
  low.colorSpace=T.LinearSRGBColorSpace
  low.mapping=T.EquirectangularReflectionMapping
  low.needsUpdate=true
  const env=pmrem.fromEquirectangular(low)
  low.dispose()
  return env
}

export function optics(clouds,range=null,probe=null,field=null){
  const exposure=uniform(1), heat=uniform(0)
  const localSun=uniform(new T.Vector3(0,1,0)),inverse=new T.Quaternion()
  const light=uniform(new T.Vector3()), radiance=uniform(new T.Color())
  const sunlit=uniform(1)
  const eye=cameraPosition.sub(positionWorld).normalize()
  const n=normalWorldGeometry.normalize()
  const ray=eye.negate().reflect(n).normalize()
  const panorama=texture(new T.Texture())
  const small=document.documentElement.dataset.cloud==='on'||document.documentElement.dataset.quick==='on'
  function reflection(direction,rough){
    const sky=clouds.reflection(direction,panorama.sample(equirectUV(direction))
      .level(rough?(small?4.45:6.45):(small?.36:2.36)).rgb,rough?3.45:.64)
    const fallback=probe?probe.reflect(direction,sky,rough):sky
    return rangeReflection(range,direction,fallback,rough)
  }
  const glassSky=reflection(ray,false)
  function update(image,sun,climate){
    panorama.value=image
    exposure.value=[1.06,1.10,1.18,.44,.78,.94][climate]
    light.value.copy(sun.position).normalize()
    radiance.value.copy(sun.color).multiplyScalar(climate===3?.12:sun.intensity/3.65)
  }
  // One surface only, so the far face never overlays the pilot. Use the
  // lightly filtered sky for glass, independent of the paint's blurred light probe.
  function canopy(second){
    const m=new T.MeshBasicNodeMaterial({name:'Canopy',transparent:true,depthWrite:false,side:T.FrontSide})
    const cosine=n.dot(eye).abs().saturate()
    const grazing=cosine.oneMinus()
    const edge=grazing.pow(3.6)
    const altitude=ray.y.smoothstep(-.47,.51)
    const facing=ray.dot(light).saturate()
    const glint=facing.pow(2350).mul(3.8).add(facing.pow(110).mul(.19))
    const crown=second?positionLocal.y.smoothstep(.5,1.30):positionLocal.y.smoothstep(.92,1.59)
    const forward=positionLocal.z.negate().smoothstep(6.73,7.23)
    const nose=positionLocal.z.negate().smoothstep(5.57,7.01)
    // Sample the already-rendered cockpit, not a second copy of the glass.
    // The small displacement scales with the projected lens thickness,
    // tending to zero near the silhouette so the sky cannot leak inside.
    const focal=vec2(cameraProjectionMatrix.element(0).x,cameraProjectionMatrix.element(1).y)
    const thickness=cosine.smoothstep(.055,.52).mul(.0075).div(cameraPosition.distance(positionWorld).max(2.1))
    const offset=normalViewGeometry.xy.mul(vec2(-1,1)).mul(focal).mul(thickness)
    const inner=flightFrame.sample(screenUV.add(offset).clamp(.001,.999)).rgb
    // Shorter view paths reveal the seat and visor. At the rim the
    // reflected landscape and the metal oxide coating take over.
    const transmission=second?vec3(.58,.684,.86):vec3(.92,.628,.337)
    const inside=inner.mul(transmission).mul(crown.mul(.145).add(.77)).mul(edge.oneMinus())
    const blue=mix(vec3(.54,.42,.8),vec3(.22,.63,1),forward)
    const gold=mix(vec3(.66,.25,.086),vec3(1,.79,.39),crown)
    const coat=mix(second?blue:gold,vec3(1,.983,.93),grazing.pow(7))
    const haze=mix(vec3(glassSky.dot(vec3(.24,.64,.12))),glassSky,.67)
    const transmissionBand=altitude.mul(.46).add(crown.mul(.54))
    const lip=crown.mul(grazing.pow(2)).mul(second?.065:.156)
    const fresnel=edge.mul(.77).add(grazing.pow(1.3).mul(.143)).add(.058).add(lip)
    const image=haze.mul(coat).mul(fresnel).mul(transmissionBand.mul(.76).add(.45))
    const bounce=crown.oneMinus().pow(1.65)
    const tint=second?blue.mul(.025).add(vec3(.006,.017,.04).mul(bounce)):gold.mul(.02)
    const line=ray.y.sub(.094).abs().smoothstep(.008,.107).oneMinus()
    const arc=second?vec3(.33,.66,1).mul(forward).mul(line.mul(.081).add(edge.mul(.35))):
      vec3(1,.64,.172).mul(nose).mul(edge.mul(.92).add(line.mul(.051)))
    const reflection=image.add(tint).add(arc).mul(exposure)
    const lightRing=edge.pow(2.4).mul(.28).add(lip.mul(.22))
    const result=inside.mul(lip.oneMinus()).add(reflection).add(radiance.mul(glint).mul(sunlit)).add(lightRing)
    if(second){
      // Curved opaque return on the trailing edge. Its arc lives on the
      // exterior surface so it never floats in front of the cockpit.
      const seal=positionLocal.z.add(6.097).sub(crown.mul(.359))
      const moulding=seal.smoothstep(-.022,.016)
      const seam=seal.add(.048).abs().smoothstep(.006,.017).oneMinus()
      const frame=haze.mul(.052).add(vec3(.043,.063,.092)).add(
        radiance.mul(n.dot(light).saturate().mul(.215).add(glint).add(facing.pow(28).mul(.41))))
      const paint=mix(result,frame,moulding).mul(seam.mul(-.37).add(1))
      const scatter=bounce.mul(altitude.mul(.5).add(.5)).mul(vec3(.017,.037,.058))
      m.fragmentNode=vec4(paint.add(scatter.mul(moulding.oneMinus())),1)
    }else m.fragmentNode=vec4(result,1)
    return m
  }
  // Separate the broad satin finish from small scratches and panel edges.
  // Both lobes are lit by Three's direct light and shadowed physical BRDF.
  function paint(src,second){
    const m=new T.MeshPhysicalNodeMaterial()
    for(const key of ['name','color','map','side','vertexColors','normalMap','normalScale','metalness','metalnessMap','roughness','roughnessMap']){
      m[key]=src[key]
    }
    m.roughnessNode=materialRoughness.mul(second?.76:.69).add(second?.158:.183).clamp(.37,.87)
    m.metalnessNode=materialMetalness.mul(.69).add(second?.082:.116).saturate()
    m.clearcoat=second?.064:.076
    m.clearcoatRoughness=.506
    if(src.vertexColors)m.aoNode=vertexColor().r.pow(1.26)
    m.specularIntensity=.76
    finish(m,src,second)
    // Resolve a second, sharper sky response on top of the broad PBR
    // environment. It follows the perturbed base normal and sampled cloud
    // volume. Occlusion keeps the response out of recessed panel edges.
    // Reflected light spans many paint grains. A low-frequency normal
    // keeps the sky response coherent across the satin panels in motion.
    const normal=mix(n,normalWorld,.31).normalize()
    const r=eye.negate().reflect(normal).normalize()
    const lobe=reflection(r,true)
    const reflected=mix(vec3(lobe.dot(vec3(.24,.64,.12))),lobe,.53)
    const rim=normal.dot(eye).abs().saturate().oneMinus().pow(3.65)
    const satin=m.roughnessNode.oneMinus().mul(m.metalnessNode.add(.12))
    const weight=satin.mul(rim.mul(.33).add(second?.048:.068)).mul(exposure)
      .mul(sunlit.mul(.45).add(.55)).mul(normal.dot(light).smoothstep(-.42,.38).mul(.6).add(.4))
    const mask=src.vertexColors?vertexColor().r.pow(1.65):1
    const returnLight=reflected.mul(weight)
    const diffuse=probe?probe.bounce(normal).mul(.106).mul(exposure).mul(sunlit.mul(.57).add(.43)):vec3(0)
    m.emissiveNode=returnLight.add(diffuse).mul(mask)
    if(field){
      // The exterior GLBs store paint in the same rest space as the field.
      // Measure how much of the open hemisphere is lost to nearby surfaces.
      // Bias shallow taps above the voxel interpolation error on thin panels.
      const outward=normalGeometry.normalize()
      const clearance=t=>field.sample(positionLocal.add(outward.mul(t)))
        .add(.045).div(t).saturate().oneMinus()
      const blocked=clearance(.21).mul(.34).add(clearance(.53).mul(.39))
        .add(clearance(1.28).mul(.27)).mul(field.ready)
      m.aoNode=blocked.mul(-.67).add(1).mul(m.aoNode??1)
      // Supplement the shadow map only near another surface in the light
      // direction. Grazing faces already lose direct light through the BRDF.
      const start=positionLocal.add(outward.mul(.085))
      const penumbra=t=>field.sample(start.add(localSun.mul(t))).smoothstep(-.04,t*.23+.045)
      const shade=penumbra(.32).min(penumbra(.74)).min(penumbra(1.56)).oneMinus()
        .mul(outward.dot(localSun).smoothstep(.04,.42)).mul(field.ready).mul(sunlit)
      m.emissiveNode=m.emissiveNode.mul(blocked.mul(-.74).add(1)).mul(shade.mul(-.61).add(1))
      m.colorNode=vec4(m.colorNode.rgb.mul(shade.mul(-.28).add(1)),m.colorNode.a)
    }
    // Compress only the upper shoulder of the paint radiance. Preserve
    // hue and surface contrast even across a near-mirror sun alignment.
    return shoulder(m,.148,.445)
  }
  function shoulder(m,knee,rolloff){
    const energy=output.rgb.dot(vec3(.2126,.7152,.0722))
    const peak=energy.sub(knee).max(0)
    const scale=float(1).sub(peak.div(peak.add(rolloff)).mul(peak.div(energy.max(.001))))
    m.outputNode=vec4(output.rgb.mul(scale).mul(vec3(.964,.985,1)),output.a)
    return m
  }
  function trim(src){
    const m=new T.MeshStandardNodeMaterial({name:src.name,side:src.side,
      color:src.color,vertexColors:src.vertexColors,metalness:.52,roughness:.555})
    return shoulder(m,.072,.172)
  }
  // Directional colour stays inside the paint, fading to black at the outer lip.
  // The glow is purely cosmetic and the still gallery stays unlit.
  function bands(src,second){
    // Sparsely polished strips, with cooler reflections near a worn edge.
    const m=new T.MeshStandardNodeMaterial({name:src.name,side:src.side,vertexColors:true})
    const z=positionLocal.z
    const brush=z.mul(204).add(positionLocal.x.mul(3.5)).sin().mul(.026)
    const broad=z.mul(13).sin().mul(.047)
    const glint=z.mul(4.91).fract().sub(.5).abs().smoothstep(.395,.46)
    const shade=z.smoothstep(6.28,7.63)
    const clean=mix(vec3(.35,.33,.317),vec3(.133,.132,.147),shade)
    const color=mix(vertexColor().rgb,clean,second?.57:.36)
    m.colorNode=vec4(color.mul(brush.add(broad).add(1)).add(glint.mul(.035)),1)
    m.metalnessNode=float(.69).sub(shade.mul(.064))
    m.roughnessNode=brush.add(broad).add(.48).sub(glint.mul(.036))
    return shoulder(m,.083,.19)
  }
  function inset(src,second){
    const m=new T.MeshStandardNodeMaterial({name:src.name, vertexColors:true, roughness:.68, metalness:.22})
    const x=positionLocal.x.abs().sub(second?1.52:.795).div(second?.545:.515)
    const y=positionLocal.y.add(second?.12:.104).div(second?.545:.353)
    const ripple=positionLocal.x.mul(34).add(y.mul(12)).sin().mul(.025)
    const grad=vec2(x,y.add(.063))
    const radial=second?grad.length().add(ripple):grad.abs().pow(3.8).dot(vec2(1)).pow(1/3.8).add(ripple)
    const falloff=float(1).sub(radial.smoothstep(.16,1.105))
    const band=float(1).sub(radial.sub(.65).abs().smoothstep(.01,.295))
    const inlay=vertexColor().r.smoothstep(.017,.147)
    const warm=vec3(.48,.089,.019).mul(falloff).mul(inlay.mul(.56).add(.73))
    const flare=vec3(.31,.085,.021).mul(band).mul(y.negate().add(.60).saturate())
    if(second){
      const variation=x.mul(9.3).add(y.mul(14.7)).add(phase.mul(9)).sin()
        .mul(y.mul(10.6).sub(x.mul(16)).sub(phase.mul(12)).cos()).mul(.22).add(.91)
      const core=vec3(.018,.109,.57).mul(variation).mul(falloff).mul(inlay.mul(.35).add(.91))
      const ring=mix(vec3(.063,.041,.30),vec3(.029,.157,.679),heat.smoothstep(.22,1.04))
      m.emissiveNode=core.add(ring.mul(band)).mul(heat.mul(heat.smoothstep(.04,.66).mul(.53).add(.16))).add(vec3(.002,.003,.008))
    }else m.emissiveNode=vec3(.006,.0019,.001).add(warm.add(flare).mul(heat).mul(heat.smoothstep(.04,.58).mul(.54).add(.46)))
    m.emissiveNode=m.emissiveNode.mul(mix(efficiency.x,efficiency.y,positionLocal.x.smoothstep(-.08,.08)))
    return m
  }
  // The small aft halo is additive. The plume itself uses optical depth
  // and normal alpha blending so it remains coloured against a bright sky.
  const bloom=new WeakMap(),phase=uniform(0),efficiency=uniform(new T.Vector2(1,1))
  async function rearLight(renderer,root,second){
    const glow=await plume(renderer,second)
    const halos=[]
    root.add(glow.root)
    bloom.set(root,{glow,halos})
    const g=new T.PlaneGeometry(second?3.1:3.32,second?3.1:2.51)
    const m=new T.MeshBasicNodeMaterial({transparent:true,blending:T.AdditiveBlending,depthWrite:false})
    const r=uv().sub(.5).length().mul(2)
    const soft=float(1).sub(r.smoothstep(.026,1)).pow(2.45)
    const visible=n.dot(eye).smoothstep(.38,.99).mul(heat.smoothstep(.073,1.98))
    m.fragmentNode=vec4(second?vec3(.27,.42,1.14):vec3(1,.334,.092),visible.mul(soft).mul(.29))
    for(const sign of [-1,1]){
      const halo=new T.Mesh(g,m)
      halo.name='Light scatter '+sign
      halo.position.set((second?1.52:.795)*sign,second?-.12:-.104,second?7.80:7.23)
      halo.visible=false
      halo.renderOrder=3.1
      root.add(halo)
      halos.push(halo)
    }
  }
  function pose(state,dt,fx,root){
    phase.value=(phase.value+dt)%(Math.PI*2)
    const drive=.79*fx.accel+.21*fx.boost
    const target=.042+2.04*drive+.05*(fx.pull||0)
    heat.value=state.flight?T.MathUtils.damp(heat.value,target,11,dt):0
    const external=state.flight&&(state.view===0||state.view===1)
    const {glow,halos}=bloom.get(root)
    glow.update(state,dt,fx,external)
    efficiency.value.set(glow.ports[0].gain,glow.ports[1].gain)
    for(let i=0;i<halos.length;i++){
      const gain=glow.ports[i].gain
      halos[i].visible=external&&gain>.01
      halos[i].scale.setScalar(Math.sqrt(gain))
    }
  }
  function shadow(value,orientation){
    sunlit.value=value
    if(field)localSun.value.copy(light.value).applyQuaternion(inverse.copy(orientation).invert())
  }
  return {shadow,paint,canopy,update,bands,trim,inset,pose,rearLight}
}
