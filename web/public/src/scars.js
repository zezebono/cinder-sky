// Damage lives in the skin's undeformed model space. Mirrored paint UVs
// cannot mirror a scar, and separating a piece does not slide its soot.
import * as T from 'three'
import {positionGeometry,normalLocal,texture,uniform,vertexColor,materialColor,materialRoughness,
  materialMetalness,mix,vec2,vec3,vec4} from 'three/tsl'

let swatch
function grain(){
  if(swatch)return swatch
  const n=256,bytes=new Uint8Array(n*n*4)
  let seed=31471
  for(let channel=0;channel<4;channel++){
    const m=[8,32,64,256][channel],g=new Float32Array(m*m)
    for(let i=0;i<g.length;i++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0
      g[i]=seed/4294967296
    }
    const read=(x,y)=>g[(x%m)+(y%m)*m]
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const u=x*m/n,v=y*m/n,i=u|0,j=v|0
      const a=T.MathUtils.smoothstep(u-i,0,1),b=T.MathUtils.smoothstep(v-j,0,1)
      const z=(1-b)*((1-a)*read(i,j)+a*read(i+1,j))+b*((1-a)*read(i,j+1)+a*read(i+1,j+1))
      bytes[(x+y*n)*4+channel]=Math.round(z*255)
    }
  }
  swatch=new T.DataTexture(bytes,n,n)
  swatch.wrapS=swatch.wrapT=T.RepeatWrapping
  swatch.minFilter=T.LinearMipmapLinearFilter
  swatch.magFilter=T.LinearFilter
  swatch.generateMipmaps=swatch.needsUpdate=true
  return swatch
}

export function damageCoat(src,player=false){
  const m=new T.MeshStandardNodeMaterial()
  for(const key of ['name','color','map','side','vertexColors','normalMap','normalScale','metalness','metalnessMap','roughness','roughnessMap','fog']){
    m[key]=src[key]
  }
  const soot=uniform(0)
  const earlier=uniform(new T.Vector3(0,50,0))
  const hit=uniform(new T.Vector3()),tear=uniform(new T.Vector3())
  const size=uniform(1),heat=uniform(0),fold=uniform(0),side=uniform(1)
  const p=positionGeometry,d=p.sub(hit),r=p.sub(tear)
  // Local creases, dented skin and a bent lip. Do not move an intact panel's
  // other edge when the damaged edge is close to a seam.
  const zone=d.mul(vec3(1,1.26,.82)).length().div(size)
  const cut=r.mul(vec3(1.36,1.28,.75)).length().div(size)
  const w=zone.min(cut).smoothstep(.03,.76).oneMinus()
  const ripple=p.x.mul(10).add(p.z.mul(6.8)).add(p.x.mul(16).sin().mul(1.38)).sin()
  const crease=p.z.mul(24).sub(p.x.mul(7)).sin().mul(.26).add(ripple)
  const inset=zone.smoothstep(0,.57).oneMinus().mul(-.115).add(crease.mul(.045).mul(w))
  const curl=p.x.mul(side).sub(3.78).max(0).mul(fold)
  const lift=vec3(curl.mul(side).mul(-.072),curl.mul(.145),curl.mul(.075))
  const lip=player?zone.smoothstep(.62,.93):1
  // A struck rival already carries the physical creases and open lips.
  // Only the player's damage preview still needs the vertex offset.
  if(player)m.positionNode=p.add(normalLocal.mul(inset.mul(size).mul(lip))).add(lift)
    .add(vec3(0,w.mul(crease).mul(.048).mul(lip),0))
  const uv=vec2(p.x.add(p.y.mul(.79)),p.z.sub(p.y.mul(.54)))
  const grainMap=texture(grain(),uv.mul(.268))
  const grain2=texture(grain(),vec2(p.x.sub(p.y),p.z.add(p.x.mul(.18))).mul(vec2(.95,.108)))
  const variation=grainMap.r.sub(.5).mul(.45).add(grainMap.g.sub(.5).mul(.23)).add(grainMap.b.sub(.5).mul(.15))
  const distance=zone.min(cut.mul(1.07)).add(variation)
  // Wind draws thin ribbons of carbon aft, with oxidised edges and spots
  // where a fresh crease has scraped the paint through to bright metal.
  const smear=vec3(d.x.mul(1.68),d.y.mul(1.9),d.z.mul(mix(.97,.22,d.z.smoothstep(0,.78)))).length().div(size)
    .add(grain2.g.mul(.26)).add(variation)
  const previous=p.sub(earlier).mul(vec3(1.46,1.32,.91)).length().add(variation)
    .smoothstep(.17,.92).oneMinus().mul(.94)
  const ash=distance.smoothstep(.32,1.23).oneMinus().max(smear.smoothstep(.18,1).oneMinus().mul(.89)).max(previous)
  const carbon=distance.smoothstep(.17,.86).oneMinus().max(previous)
  const fleck=grainMap.b.mul(.56).add(grain2.g.mul(.27)).add(grainMap.a.mul(.17))
  const ragged=distance.smoothstep(.12,.26).mul(distance.smoothstep(.41,.73).oneMinus())
  // Physical hits carry the slicer's signed distance in the opaque skin's
  // spare alpha channel. Only the legacy preview uses the sheared ellipse
  // from breach.js. In either case a value of zero lies on the cut.
  const edge=player
    ?vec3(d.x.sub(d.z.mul(.19/.405)).div(.73),d.y.div(.24),d.z.div(.405)).length().sub(1)
    :vertexColor().a.sub(.6).mul(2.5)
  const wear=edge.add(fleck.sub(.5).mul(.21)).add(grainMap.a.sub(.5).mul(.064))
  const alloy=wear.smoothstep(.045,.23).oneMinus()
  const primer=wear.smoothstep(.17,.39).oneMinus().mul(fleck.mul(.38).add(.54))
  const sootRing=wear.smoothstep(.3,.86).oneMinus()
  const scrape=fleck.smoothstep(.62,.75).mul(ragged).max(alloy)
  const char=vec3(.017,.013,.011).add(grainMap.g.mul(.016))
  const burnt=mix(vec3(.094,.06,.036),char,carbon)
  const skin=mix(materialColor.rgb,burnt,ash)
  const deposit=soot.mul(grainMap.r.mul(.5).add(grain2.g.mul(.41)).add(.23)).saturate()
  const paint=mix(skin,char,deposit.max(sootRing.mul(.84)))
  const undercoat=mix(paint,vec3(.255,.147,.059),primer)
  const metal=mix(vec3(.34,.301,.26),vec3(.75,.73,.67),alloy.mul(fleck))
  m.colorNode=vec4(mix(undercoat,metal,scrape),materialColor.a)
  m.roughnessNode=mix(mix(materialRoughness,.94,ash.max(deposit).max(sootRing)),.36,scrape)
  m.metalnessNode=mix(materialMetalness.mul(ash.max(sootRing).oneMinus()),.78,scrape)
  const fissure=fleck.sub(.53).abs().smoothstep(.008,.05).oneMinus()
  const hot=distance.smoothstep(.04,.39).oneMinus().mul(heat)
    .mul(fissure.mul(.74).add(grainMap.g.mul(.38))).mul(grainMap.r.smoothstep(.24,.66))
  m.emissiveNode=vec3(2.45,.32,.028).mul(hot)
  return {material:m,rimPosition:p.add(lift),mark(point,root,radius,bend,sign,old){
    if(old)earlier.value.copy(old)
    else earlier.value.set(0,50,0)
    soot.value=0
    hit.value.copy(point);tear.value.copy(root)
    side.value=sign;size.value=radius;fold.value=bend
  },cool(t){heat.value=t},scorch(t){soot.value=t}}
}
