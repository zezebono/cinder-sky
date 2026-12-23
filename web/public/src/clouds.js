// The camera, cloud base and terrain depth share a metre scale. The smaller
// optical coordinates below match the data baked by web/atmos/volume.cpp.
// Sky layers and phase lobes inspired by Tailfin (felixpy/tailfin, MIT).
import * as T from 'three'
import {Fn, If, Loop, Break, float, vec2, vec3, vec4, uniform, texture, texture3D,
        screenUV, screenCoordinate, mix, min, max, equirectUV, equirectDirection} from 'three/tsl'
import {asset} from './asset.js'

// Rank a high-pass-filtered random tile once. Neighbours then take
// different samples without the diagonal streaks of a screen-space grid.
function sampleOffsets(){
  const count=128*128,data=new Uint8Array(count)
  let state=186595
  for(let i=0;i<count;i++){
    state=(Math.imul(state,1664525)+1013904223)>>>0
    data[i]=state>>>24
  }
  const get=i=>data[i&(count-1)]
  const rank=Array.from(data,(x,i)=>({i,v:x*5-get(i-1)-get(i+1)-get(i-128)-get(i+128)}))
  // Locally stratify every 2x2 block as well as the full pattern.
  for(let y=0;y<128;y+=2)for(let x=0;x<128;x+=2){
    const n=x+y*128
    const pixels=[rank[n],rank[n+1],rank[n+128],rank[n+129]]
    pixels.sort((a,b)=>a.v-b.v)
    for(let j=0;j<4;j++){
      const i=pixels[j].i
      data[i]=(data[i]&63)+64*j
    }
  }
  const offsets=new T.DataTexture(data,128,128,T.RedFormat)
  offsets.wrapS=offsets.wrapT=T.RepeatWrapping
  offsets.needsUpdate=true
  return offsets
}

async function atlasPixels(name,size,depth){
  const atlas=await new T.TextureLoader().loadAsync(asset('./sky/'+name+'.png'))
  const canvas=document.createElement('canvas')
  const w=canvas.width=8*size,h=canvas.height=depth/8*size
  let src
  try{
    if(atlas.image.width!==w||atlas.image.height!==h)throw Error('Unexpected cloud atlas size')
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    ctx.drawImage(atlas.image,0,0)
    src=ctx.getImageData(0,0,w,h).data
  }finally{atlas.dispose()}
  const data=new Uint8Array(size*size*depth*4)
  for(let y=0;y<depth;y++)for(let z=0;z<size;z++){
    const start=((size*(y>>3)+z)*w+size*(y&7))*4
    data.set(src.subarray(start,start+size*4),(y*size+z)*size*4)
  }
  return data
}

// A fine voxel centre lies a quarter step from its coarse parent. Blend
// alternating byte lanes in parallel with enough headroom for the sum.
function quarter(a,b){
  const mask=0x00ff00ff
  const lo=((a&mask)*3+(b&mask)+0x20002)>>>2
  const hi=(((a>>>8)&mask)*3+((b>>>8)&mask)+0x20002)>>>2
  return (lo&mask)|((hi&mask)<<8)
}
function expandAxis(src,stride,count,repeat){
  const out=new Uint32Array(src.length*2),span=stride*count
  for(let base=0;base<src.length;base+=span){
    for(let i=base;i<base+span;i+=stride){
      const left=i>base?i-stride:repeat?base+span-stride:i
      const right=i+stride<base+span?i+stride:repeat?base:i
      for(let j=0;j<stride;j++){
        const pixel=src[i+j]
        out[i*2+j]=quarter(pixel,src[left+j])
        out[i*2+j+stride]=quarter(pixel,src[right+j])
      }
    }
  }
  return out
}
async function densityField(name,size,depth,preview){
  let data
  if(preview)try{
    const coarse=await atlasPixels(name+'-preview',size/2,depth/2)
    const x=expandAxis(new Uint32Array(coarse.buffer),1,size/2,true)
    const z=expandAxis(x,size,size/2,true)
    data=new Uint8Array(expandAxis(z,size*size,depth/2,name!=='volume').buffer)
  }catch{ /* Use the original atlas on a failed or incomplete preview. */ }
  const field=new T.Data3DTexture(data??await atlasPixels(name,size,depth),size,size,depth)
  field.name='Cumulus • '+name
  field.wrapS=field.wrapT=T.RepeatWrapping
  field.wrapR=name==='volume'?T.ClampToEdgeWrapping:T.RepeatWrapping
  field.minFilter=field.magFilter=T.LinearFilter
  field.needsUpdate=true
  // Keep the same texture and dimensions for the CPU fog sampler and
  // every shader. A failed refinement leaves the complete preview intact.
  let pending
  function refine(){
    if(!data)return
    return pending??=atlasPixels(name,size,depth).then(full=>{
      field.image.data.set(full)
      field.needsUpdate=true
      data=null
    }).catch(()=>{pending=null})
  }
  return {field,refine}
}

// Base (m ASL), density, ambient / direct / haze, vertical compression,
// noise origin, zenith / middle atmosphere, solar visibility, cirrus cover.
const weather=[
  [1510,.48,0x8ca9c6,0xfff9f4,0xbed6eb,1.46,3120,4230,0x194578,0x4b90c0,1,.30],
  [1210,.67,0x8996ac,0xffecd4,0xd6dbe0,1.64,4980,3450,0x324972,0x648ab3,.91,.33],
  [2330,.53,0x939caf,0xffd5ad,0xe5d4c5,1.40,4900,2300,0x254872,0x6c91b2,1,.42],
  [940,1.15,0x8597ad,0xe3f0ff,0xbacbda,1.04,2900,4190,0x344762,0x7189a4,.075,.82],
  [1740,.66,0x937381,0xffb472,0xe5a38b,1.12,3190,4560,0x282f56,0x766f8e,1,.41],
  [745,.89,0x8ba3c3,0xfffcf5,0xbdd7f3,1.10,3610,4480,0x1e467a,0x417eb6,1,.30]
]
const metresPerUnit=2.65

export async function cloudFiles(){
  const preview=document.documentElement.hasAttribute('data-packed')
  const [base,noise]=await Promise.all([
    densityField('volume',128,64,preview),densityField('erosion',96,96,preview)
  ])
  return {field:base.field,erosion:noise.field,refine:()=>Promise.all([base.refine(),noise.refine()])}
}

export async function cumulus(renderer,camera,sun,files=cloudFiles()){
  const {field,erosion,refine}=await files
  const offsets=sampleOffsets()
  const gpu=renderer.backend.isWebGPUBackend
  const steps=gpu?50:32
  const rt=new T.RenderTarget(4,4,{depthBuffer:false,stencilBuffer:false,
    type:T.HalfFloatType,minFilter:T.LinearFilter,magFilter:T.LinearFilter})
  rt.texture.name='Cloud radiance and opacity'
  const probe=new T.RenderTarget(256,128,{depthBuffer:false,stencilBuffer:false,
    type:T.HalfFloatType,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter})
  probe.texture.name='Clouds reflected by the airframe'
  probe.texture.wrapS=T.RepeatWrapping
  const scanning=uniform(0)
  const v=()=>uniform(new T.Vector3())
  const tint=()=>uniform(new T.Color())
  const origin=v(),across=v(),up=v(),forward=v(),sunDir=v()
  const shade=tint(),white=tint(),haze=tint()
  const strength=uniform(1),spin=uniform(new T.Vector2(1,0))
  const compression=uniform(1),solar=uniform(1),cirrus=uniform(0)
  const zenith=tint(),middleAir=tint(),observer=v(),wind=v()
  const visible=uniform(1),near=uniform(0)
  const center=new T.Vector3(),offset=new T.Vector3()
  let active=true,wasFlying=false
  // Fall back to the clear sky distance when rendering without a terrain pass.
  const empty=new T.DataTexture(new Uint8Array([0,0,0,255]),1,1)
  empty.needsUpdate=true
  const depth=texture(empty,screenUV).level(0)
  const terrain=map=>{depth.value=map}
  function sync(index,eye=camera.position){
    const [altitude,weight,dark,bright,air,squash,dx,dz,zen,mid,disc,ice]=weather[index]
    sunDir.value.copy(sun.position).normalize()
    visible.value=+active
    compression.value=squash
    const s=sunDir.value
    const theta=Math.atan2(-.86,-.23)-Math.atan2(s.z,s.x)
    const cs=Math.cos(theta),sn=Math.sin(theta)
    spin.value.set(cs,sn)
    center.copy(eye).add(offset).multiplyScalar(1/metresPerUnit)
    const top=(eye.y-altitude)*squash/metresPerUnit
    // Keep the same cloud-space basis for the sun, distance and motion.
    origin.value.set(dx+(center.x*cs-center.z*sn)%5800,top,dz+(center.x*sn+center.z*cs)%5800)
    strength.value=weight
    observer.value.copy(eye)
    wind.value.copy(offset)
    shade.value.setHex(dark)
    white.value.setHex(bright).multiplyScalar(Math.min(1.32,sun.intensity/3.55))
    haze.value.setHex(air)
    zenith.value.setHex(zen)
    middleAir.value.setHex(mid)
    solar.value=disc
    cirrus.value=ice
  }
  // Project onto the optical volume along the live solar direction.
  // The atlas already integrates light toward the sun above its base.
  const shadow=Fn(([point])=>{
    const delta=point.sub(observer).div(metresPerUnit)
    const sunHeight=sunDir.y.mul(compression).max(.09)
    const h=origin.y.add(delta.y.mul(compression))
    const toBank=h.negate().max(0).div(sunHeight)
    const p=delta.xz.add(sunDir.xz.mul(toBank))
    const uv=vec2(p.x.mul(spin.x).sub(p.y.mul(spin.y)),p.y.mul(spin.x).add(p.x.mul(spin.y)))
    const at=origin.xz.add(uv).div(5800).add(.5/128)
    const y=h.max(0).mul(63/(64*1350)).add(.5/64)
    const beam=texture3D(field,vec3(at,y)).level(0).g
    return beam.oneMinus().mul(visible).mul(strength).mul(-.55).max(-.55).add(1)
  })
  // Curved atmospheric limb, path-dependent Rayleigh colour, narrow and
  // broad forward scatter. All values are linear HDR up to final display.
  const sky=Fn(([ray])=>{
    const alt=observer.y.max(0)
    const dip=alt.mul(2/6371000).sqrt()
    const elevation=ray.y.add(dip).saturate().toVar()
    const high=alt.smoothstep(1200,13800)
    const facing=ray.dot(sunDir).clamp(-1,1).toVar()
    const mu=facing.saturate()
    const slant=elevation.mul(high.mul(-10).sub(10)).exp().toVar()
    const warmth=mu.pow(5).mul(sunDir.y.smoothstep(.08,.55).oneMinus()).mul(solar)
    const limb=mix(haze,white.mul(1.26),warmth.mul(.48))
    const vertical=mix(middleAir,zenith,elevation.sqrt()).mul(high.mul(-.52).add(1))
    const radiance=mix(vertical,limb,slant).toVar()
    // Thin ice filaments at 11 km. The stable quadratic root lets them
    // approach the horizon without the singularity of a flat sky plane.
    If(ray.y.greaterThan(.005).and(alt.lessThan(11000)),()=>{
      const h=float(11000).sub(alt)
      const distance=h.mul(2).div(ray.y.add(ray.y.mul(ray.y).add(h.mul(2/6371000)).sqrt()))
      const p=observer.xz.add(wind.xz.mul(2)).add(ray.xz.mul(distance)).mul(1/86000).toVar()
      const flow=texture3D(erosion,vec3(p,.36)).level(0).rgb.toVar()
      const ribbon=vec2(p.x.add(p.y.mul(.32)),p.y.sub(p.x.mul(.57)).mul(1.03)).add(flow.gb.mul(.075))
      const eddy=texture3D(erosion,vec3(ribbon,.78)).level(0).rgb.toVar()
      const strand=texture3D(erosion,vec3(ribbon.mul(vec2(2.5,3.2)).add(eddy.gb.mul(.081)),.08)).level(0).r
      const cover=flow.r.mul(.38).add(eddy.r.mul(.32)).add(strand.mul(.30)).smoothstep(.49,.78)
      const alpha=cover.mul(cirrus).mul(.68).mul(ray.y.smoothstep(.048,.24)).mul(alt.smoothstep(9400,11000).oneMinus())
      radiance.assign(mix(radiance,white.mul(.91).add(shade.mul(.4)),alpha))
    })
    const halo=mu.pow(16).mul(.088).add(mu.pow(197).mul(.47)).add(mu.pow(2450).mul(1.6))
    const sunDisk=mu.smoothstep(.999982,.999994).mul(30)
    return radiance.add(white.mul(halo.add(sunDisk)).mul(solar))
  })
  // Henyey-Greenstein phase, normalized to a unit isotropic response.
  const phase=(mu,g)=>float(1-g*g).div(mu.mul(-2*g).add(1+g*g).pow(1.5))
  const pass=new T.MeshBasicNodeMaterial({depthTest:false,depthWrite:false,toneMapped:false})
  pass.fragmentNode=Fn(()=>{
    const ndc=screenUV.mul(vec2(2,-2)).add(vec2(-1,1))
    const aim=forward.add(across.mul(ndc.x)).add(up.mul(ndc.y)).normalize()
    const dir=scanning.greaterThan(.5).select(equirectDirection(screenUV),aim).toVar()
    const vertical=dir.y.mul(compression).abs().max(.0001).mul(dir.y.lessThan(0).select(-1,1))
    const a=origin.y.negate().div(vertical)
    const b=float(1350).sub(origin.y).div(vertical)
    const start=max(min(a,b),38).toVar()
    const ground=scanning.greaterThan(.5).select(5600,depth.a.mul(100000/metresPerUnit))
    const end=min(max(a,b),min(ground,5600)).toVar()
    const ds=end.sub(start).div(steps).toVar()
    const alignment=dir.dot(sunDir).clamp(-1,1).toVar()
    const first=phase(alignment,.76).min(13).mul(.16).add(phase(alignment,-.31).mul(.32))
    const diffuse=phase(alignment,.28).mul(.38).add(.49)
    const sunbeam=white.mul(first.mul(solar).add(diffuse)).toVar()
    const softAir=mix(haze,white,alignment.saturate().pow(5).mul(.29).mul(solar)).toVar()
    // Drier presets lose smaller cells first, leaving clear gaps between
    // the strongest updrafts rather than making every cloud translucent.
    const edge=strength.mul(-.45).add(.624).toVar()
    const lightStep=vec3(-.0029,-.0108,sunDir.y.mul(.039).add(.006))
    const ray=vec3(dir.x.mul(spin.x).sub(dir.z.mul(spin.y)),
                   dir.z.mul(spin.x).add(dir.x.mul(spin.y)),dir.y.mul(compression))
    const scale=vec3(1/5800,1/5800,63/(64*1350))
    const base=origin.xzy.mul(scale).add(vec3(.5/128,.5/128,.5/64))
    const stride=ray.mul(scale)
    const jitter=texture(offsets,screenCoordinate.div(128)).level(0).r
    const remain=float(1).toVar(),result=vec3(0).toVar()
    If(ds.greaterThan(.01),()=>{
      Loop(steps,({i})=>{
        If(remain.lessThan(.012),()=>{Break()})
        // Stratify in view space. Thin slices close to the camera
        // prevent broad steps from cutting stripes through the near bank.
        const t=float(i).add(jitter.add(float(i).mul(.618034)).fract().mul(.88).add(.06)).div(steps)
        const dist=start.add(end.sub(start).mul(t).mul(t.mul(.62).add(.38))).toVar()
        const step=ds.mul(t.mul(1.24).add(.38))
        const p=base.add(stride.mul(dist)).toVar()
        const coarse=texture3D(field,p).level(0).rgb.toVar()
        If(coarse.r.greaterThan(.001),()=>{
          // Wind-sheared lobes at three scales. Displace the *lighting* with
          // the density to preserve shaded folds as the viewpoint moves.
          const metres=p.mul(vec3(5800,5800,1350))
          const warp=texture3D(erosion,metres.mul(3/5800)).level(0).rgb.sub(.5).toVar()
          const detail=texture3D(erosion,metres.yzx.mul(11/5800).add(warp.mul(.05))).level(0).rgb.sub(.5).toVar()
          const fine=texture3D(erosion,metres.zxy.mul(33/5800).add(detail.mul(.09))).level(0).rgb.sub(.5)
          const q=p.add(warp.mul(vec3(.030,.030,.081))).add(detail.mul(vec3(.005,.005,.018))).toVar()
          // Integrate a short segment straddling each sample. This resists
          // distant, thin edges flashing between adjacent camera positions.
          const span=stride.mul(step.mul(.259))
          const air=texture3D(field,q.sub(span)).level(0).rgb.add(
                    texture3D(field,q.add(span)).level(0).rgb).mul(.5).toVar()
          const ridges=warp.dot(vec3(.14,.12,.21)).add(detail.dot(vec3(.11,.042,.088)))
          const filaments=fine.dot(vec3(.075,.025,.041)).mul(dist.smoothstep(1520,3800).oneMinus())
          const ribs=ridges.add(filaments).toVar()
          const shape=air.r.mul(.81).add(coarse.r.mul(.19)).add(ribs).sub(edge)
          const rho=shape.smoothstep(-.025,.60)
          const fog=dist.mul(-.000104).exp().oneMinus()
          const density=rho.mul(strength).mul(dist.smoothstep(55,265)).mul(dist.smoothstep(3650,5600).oneMinus())
          const opacity=density.mul(step).mul(-.0152).exp().oneMinus().saturate()
          // Warm, forward-scattered light wraps around the thin outer edge.
          // Diffuse skylight reaches further into shaded, denser regions.
          const gradient=texture3D(field,q.add(lightStep)).level(0).r
          const facing=air.r.sub(gradient).mul(.59).add(ribs.mul(.34))
          const lit=air.g.mul(.81).add(coarse.g.mul(.19)).add(facing).saturate().toVar()
          const overhang=texture3D(field,q.add(vec3(-.001,.004,.064))).level(0).rgb
          const gap=overhang.r.mul(-.63).add(1)
          const open=overhang.b.mul(.70).add(air.b.mul(.30)).mul(gap)
          const skylight=shade.mul(open.mul(.72).add(.25))
          const powder=air.r.mul(-5.3).exp().oneMinus()
          const scatter=sunbeam.mul(lit.pow(1.53)).mul(air.b.mul(.56).add(.44)).mul(powder.mul(.43).add(.63))
          const height=q.z.smoothstep(.04,.69)
          const bounce=white.mul(overhang.g.mul(.102).add(open.mul(.161)).add(.047).add(height.mul(.095)))
          const col=mix(skylight.add(scatter).add(bounce).mul(ribs.mul(.63).add(1)),softAir,fog)
          result.addAssign(col.mul(opacity).mul(remain))
          remain.mulAssign(opacity.oneMinus())
        })
      })
    })
    // Resolve the visible sky into the small reflection probe once. Below
    // the limb, retain the rough environment and near cloud reflections.
    If(scanning.greaterThan(.5).and(dir.y.greaterThan(0)),()=>{
      const upper=dir.y.smoothstep(0,.11)
      result.addAssign(sky(dir).mul(remain).mul(upper))
      remain.mulAssign(upper.oneMinus())
    })
    return vec4(result,remain.oneMinus())
  })()
  const quad=new T.QuadMesh(pass)
  // Light diffusion on upsampling suppresses isolated marcher samples.
  const texel=uniform(new T.Vector2())
  // Use a separable nine-tap tent at the marcher resolution. Axial
  // samples keep dithering out of silhouettes under camera motion.
  const cloudTap=(x,y)=>texture(rt.texture,screenUV.add(texel.mul(vec2(x,y))))
  const outer=cloudTap(1,1).add(cloudTap(-1,1)).add(cloudTap(-1,-1)).add(cloudTap(1,-1))
  const middle=cloudTap(1,0).add(cloudTap(0,1)).add(cloudTap(-1,0)).add(cloudTap(0,-1))
  const layer=outer.mul(.0625).add(middle.mul(.125)).add(cloudTap(0,0).mul(.25))
  const reflection=(ray,base,lod)=>{
    const cloud=texture(probe.texture,equirectUV(ray)).level(lod)
    return base.mul(cloud.a.mul(visible).oneMinus()).add(cloud.rgb.mul(visible))
  }
  const composite=(sky,focus)=>{
    const amount=visible.mul(focus.smoothstep(1.8,4.45).mul(-.88).add(1))
    const body=sky.rgb
    const lit=body.mul(layer.a.mul(amount).oneMinus()).add(layer.rgb.mul(amount))
    return mix(lit,haze,near.mul(visible))
  }
  function move(state,dt){
    if(!state.flight){
      if(wasFlying)offset.set(0,0,0)
      wasFlying=false
      return
    }
    wasFlying=true
    offset.x-=dt*9.5
    offset.z+=dt*4.5
  }
  // Refresh the small environment probe before both ocean and airframe.
  // It has no terrain occlusion, so use an initialized stand-in for depth.
  function illuminate(index,eye){
    sync(index,eye)
    const previous=renderer.getRenderTarget()
    const far=depth.value
    try{
      if(active||!probe.texture.userData.initialized){
        scanning.value=1
        depth.value=empty
        renderer.setRenderTarget(probe)
        quad.render(renderer)
        probe.texture.userData.initialized=true
      }
    }finally{
      scanning.value=0
      depth.value=far
      renderer.setRenderTarget(previous)
    }
  }
  function prepare(){
    const w=renderer.domElement.width,h=renderer.domElement.height
    const scale=Math.min(.76,Math.sqrt((gpu?354000:149000)/(w*h)))
    rt.setSize(Math.max(2,Math.round(w*scale)),Math.max(2,Math.round(h*scale)))
    texel.value.set(1.30/rt.width,1.30/rt.height)
    const half=Math.tan(camera.fov*Math.PI/360)
    const q=camera.quaternion
    forward.value.set(0,0,-1).applyQuaternion(q)
    up.value.set(0,half,0).applyQuaternion(q)
    across.value.set(half*camera.aspect,0,0).applyQuaternion(q)
    // Match shadow(point) so the sky and ground darken on the same pass
    // beneath a cloud. Below base the sampled density plane is empty.
    const {x,y:top,z}=origin.value
    const {x:cs,y:sn}=spin.value
    const light=sunDir.value
    const bank=Math.max(0,-top)/Math.max(.09,light.y*compression.value)
    const X=T.MathUtils.euclideanModulo(x+bank*(cs*light.x-sn*light.z),5800)*128/5800
    const Z=T.MathUtils.euclideanModulo(z+bank*(cs*light.z+sn*light.x),5800)*128/5800
    const Y=T.MathUtils.clamp(top*63/1350,0,63)
    // Interpolate density at the eye as well. The first few metres of
    // fog must veil the aircraft and the background simultaneously.
    let density=0,beam=0
    for(let k=0;k<8;k++){
      const x=Math.floor(X)+(k&1),z=Math.floor(Z)+((k>>1)&1),y=Math.floor(Y)+(k>>2)
      const w=(1-Math.abs(X-x))*(1-Math.abs(Z-z))*(1-Math.abs(Y-y))
      const i=((Math.min(y,63)*128+(z&127))*128+(x&127))*4
      density+=field.image.data[i]*w/255
      beam+=field.image.data[i+1]*w/255
    }
    near.value=T.MathUtils.smoothstep(density,.045,.72)*.61
    const previous=renderer.getRenderTarget()
    try{
      renderer.setRenderTarget(rt)
      if(active)quad.render(renderer)
      else renderer.clear()
    }finally{renderer.setRenderTarget(previous)}
    if(!active)return {fog:0,shade:0}
    return {fog:near.value,shade:Math.min(.55,(1-beam)*strength.value*.55)}
  }
  return {erosion,offsets,sky,shadow,terrain,illuminate,composite,reflection,move,prepare,refine,toggle(){active=!active;return active}}
}
