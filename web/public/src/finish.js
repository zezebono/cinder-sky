import {enamel} from './enamel.js'
// A single linear, mip-filtered grain tile shared by all painted surfaces.
// Its average becomes neutral grey under minification, so gloss settles in
// wide shots without screen-space grain or time-dependent sampling.
import * as T from 'three'
import {
  mix, materialColor, materialNormal, materialRoughness, materialMetalness,
  modelViewMatrix, positionLocal, texture, vec2, vec3, vec4, vertexColor
} from 'three/tsl'

let tile
function grain(){
  if(tile)return tile
  const size=256, heights=new Uint8Array(size*size)
  let seed=0x4d13be97
  for(let i=0;i<heights.length;i++){
    seed^=seed<<13
    seed^=seed>>>17
    seed^=seed<<5
    heights[i]=seed>>>24
  }
  // Bake periodic height gradients once. Storing both slopes and the
  // low-passed height keeps each layer to one filtered fetch at runtime.
  const bytes=new Uint8ClampedArray(size*size*4)
  const at=(x,y)=>heights[(y&255)*size+(x&255)]
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=4*(y*size+x)
    const c=at(x,y),l=at(x-1,y),r=at(x+1,y),u=at(x,y-1),d=at(x,y+1)
    const lu=at(x-1,y-1),ld=at(x-1,y+1),ru=at(x+1,y-1),rd=at(x+1,y+1)
    bytes[i]=c
    bytes[i+1]=127.5+(2*(r-l)+ru+rd-lu-ld)*.22
    bytes[i+2]=127.5+(2*(d-u)+ld+rd-lu-ru)*.22
    bytes[i+3]=127.5+(4*c+2*(l+r+u+d)+lu+ru+ld+rd-2040)*.12
  }
  tile=new T.DataTexture(new Uint8Array(bytes.buffer),size,size,T.RGBAFormat)
  tile.name='Satin grain'
  tile.wrapS=tile.wrapT=T.RepeatWrapping
  tile.minFilter=T.LinearMipmapLinearFilter
  tile.magFilter=T.LinearFilter
  tile.generateMipmaps=true
  tile.needsUpdate=true
  return tile
}

export function finish(m,src,second){
  // Project in object metres instead of mirrored livery UVs. Different
  // oblique axes keep the sidewalls and fin faces from stretching together.
  const p=positionLocal
  const a=vec2(p.x.add(p.y.mul(.76)),p.z.sub(p.y.mul(.53)))
  const b=vec2(p.x.sub(p.y.mul(.93)),p.z.add(p.y.mul(.12)))
  const etch=texture(enamel(second))
  const sheet=texture(grain(),a.mul(.033)).sub(.5)
  const brush=texture(grain(),b.mul(vec2(.31,.061))).sub(.5)
  const fine=texture(grain(),a.mul(1.43)).sub(.5)
  const haze=sheet.a,rub=brush.r,tooth=fine.r

  // Carry very shallow waviness through the clear coat. The second
  // projection is elongated along the fuselage. Lift each 2D slope back
  // into the model's axes before adding it to the authored normal map.
  const uv=sheet.gb.mul(.012).add(fine.gb.mul(.018))
  const stroke=brush.gb.mul(vec2(.018,.005))
  const cross=uv.x.mul(.76).sub(uv.y.mul(.53)).sub(stroke.x.mul(.93)).add(stroke.y.mul(.12))
  const relief=vec3(uv.x.add(stroke.x),cross,uv.y.add(stroke.y))
  const slope=modelViewMatrix.mul(vec4(relief,0)).xyz
  m.normalNode=materialNormal.sub(slope).normalize()
  m.clearcoatNormalNode=m.normalNode

  // Existing artwork encodes recessed joints at the matte end of the
  // roughness map. Small pigment deposits belong on those lines alone.
  const joint=materialRoughness.smoothstep(second?.55:.525,.692)
  const pocket=src.vertexColors?vertexColor().r.oneMinus().saturate().mul(.065):0
  const graphite=joint.mul(.121).add(pocket).add(etch.r.mul(.57))
  const patina=haze.mul(vec3(.052,.044,.036)).add(brush.a.mul(.022))
  const tint=patina.add(1).sub(graphite)
  // White-grey, satin paint picks up the sky. Leave grilles and black
  // lettering untouched. A quieter contrast helps the broad Su-57 panels
  // read as a single surface as their highlights sweep across the seams.
  const substrate=materialColor.rgb
  const value=substrate.dot(vec3(.23,.67,.10))
  const mask=value.smoothstep(.037,.15)
  const cool=second?vec3(.002,.009,.024):vec3(.015,.016,.018)
  // The two airframes read differently under the same sky. Pull the bright
  // patches back toward a blued steel midtone on the second livery.
  const envelope=second?mix(vec3(.21,.238,.257),vec3(.55,.616,.71),value.smoothstep(.14,.43)):
    mix(vec3(.808,.831,.857),vec3(1.11,1.089,1.034),value.smoothstep(.09,.31))
  const ground=substrate.mul(envelope).add(cool.mul(mask))
  const mid=second?vec3(.111,.136,.168):vec3(.254,.269,.28)
  const enamelBase=mix(ground,mid,mask.mul(second?.33:.15)).mul(second?.95:.82)
  // Fade the old printed belly rectangles into the articulated skin.
  const belly=p.y.negate().smoothstep(second?.06:.5,second?.21:.84)
    .mul(p.x.abs().smoothstep(1.68,2.39).oneMinus())
    .mul(p.z.sub(.67).abs().smoothstep(3.79,4.41).oneMinus())
  const base=second?vec3(.119,.149,.188):vec3(.248,.264,.279)
  const pigment=mix(enamelBase,base,belly.mul(.89)).mul(etch.b.mul(-.206).add(1))
  let color=pigment
  if(!second){
    // Original split ivory accent at the heel of each fin. The narrow
    // separation line and inset mark follow the paint as the camera turns.
    const slope=p.y.add(p.z.sub(5.05).mul(.51))
    const fin=p.z.smoothstep(3.34,3.65).mul(p.y.smoothstep(.76,.87))
        .mul(p.x.abs().smoothstep(1.88,2.08))
    const stripe=slope.smoothstep(1.08,1.10).mul(slope.smoothstep(1.72,1.74).oneMinus())
    const trim=slope.sub(1.81).abs().smoothstep(.012,.021).oneMinus()
    const pearl=vec3(.379,.405,.428).mul(joint.mul(-.28).add(1))
    color=mix(pigment.mul(fin.mul(-.32).add(1)),pearl,stripe.add(trim.mul(.88)).mul(fin))
  }
  // Keep the printed lines in the enamel from going ink black in sun.
  const dust=joint.mul(value.smoothstep(.007,.033)).mul(.024)
  m.colorNode=vec4(color.mul(tint).add(dust).add(etch.g.mul(vec3(.085,.092,.096))),materialColor.a)

  // Broaden the satin response in matte pockets. More reflective sheets
  // get a tighter second highlight along their original painted borders.
  const satin=materialMetalness.smoothstep(second?.048:.094,second?.169:.231).mul(mask)
  const polish=satin.mul(joint.oneMinus())
  const wear=haze.mul(.055).add(rub.mul(.035)).add(tooth.mul(.027))
  const film=polish.mul(second?.049:.045).add(etch.b.mul(.042))
  m.metalnessNode=m.metalnessNode.add(film.mul(1.31)).sub(wear.mul(.38)).saturate()
  m.roughnessNode=m.roughnessNode.add(wear.mul(second?.93:1)).sub(film).add(joint.mul(.039)).add(etch.r.mul(.061)).clamp(.388,.88)
  m.clearcoatRoughnessNode=wear.mul(.88).add(m.clearcoatRoughness)
    .sub(polish.mul(.061)).add(joint.mul(.11)).clamp(.391,.76)
  m.clearcoatNode=joint.mul(-.69).add(1).mul(m.clearcoat).add(polish.mul(.031))
  return m
}
