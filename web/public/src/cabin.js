export {interior} from "./interior.js"
// Interior details seen through the exterior glazing. All occlusion and
// pigment gradients are computed once, in the unposed model's local frame.
import {BufferAttribute, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping} from 'three'

const finish={
  // Linear pigments, roughness and metal fraction.
  'Pearl':[[.287,.309,.308],.506,.091],
  'Helmet satin':[[.049,.062,.067],.41,.23],
  'Visor':[[.009,.027,.038],.108,.55],
  'Seat':[[.088,.082,.067],.89,.015],
  'Cockpit charcoal':[[.033,.041,.047],.69,.09],
  'Black neoprene':[[.019,.024,.023],.72,.03],
  'Flight cloth':[[.137,.157,.094],.86,0],
  'Khaki':[[.227,.196,.133],.84,0],
  'Buckles':[[.32,.291,.239],.34,.67],
  'Amber cord':[[.63,.297,.059],.77,.032],
  'Pewter':[[.11,.142,.154],.414,.49]
}
const smooth=(lo,hi,t)=>{
  const u=Math.min(1,Math.max(0,(t-lo)/(hi-lo)))
  return u*u*(3-2*u)
}

// Small greyscale details in linear light. Use the existing PBR color
// sampler and its mip chain, so distant views have no shimmering line work.
const maps=new Map()
function detail(kind){
  if(maps.has(kind))return maps.get(kind)
  const n=kind==='fabric'?64:256
  const pixels=new Uint8Array(n*n*4)
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    let q=1
    if(kind==='fabric'){
      const yarn=((i+j*2)&7)<3
      q=(yarn?.68:.96)+.038*Math.sin(i*84.2+j*23.5)
    }else if(kind==='helmet'){
      // Paired satin vents, crown stripe and recessed ear-plate seam.
      const x=i-128,y=j-128
      const line=Math.abs(x-y*.22-41)
      if(y>4&&y<55&&(line<2||Math.abs(line-8)<2))q=.14
      const seam=Math.hypot((x-5)*.90,y+10)
      if(seam>32&&seam<35&&y<9)q=.22
      if(seam<30)q=.62
      if(y>31&&Math.abs(x+.23*y+5)<17)q=.79
      if(y>30&&Math.abs(x+.23*y+22)<1.5)q=.46
      if(Math.abs(x-19)<12&&Math.abs(y+6)<6)q=.21
      if(Math.abs(x-19)<10&&(y===-5||y===-8))q=.92
    }else{
      // Small hardware label, edge rebate and stitched rear padding.
      const x=i-128,y=j-128
      if(Math.abs(x)<6||Math.abs(x-68)<4)q=.25
      if(Math.abs(x-6)<1.2||Math.abs(x-72)<1.2)q=.95
      if(Math.abs(x-33)<19&&Math.abs(y-14)<11){
        q=.18
        if(Math.abs(x-33)<15&&y>8&&y<21&&y%4===0)q=.96
      }
      if(y>24&&y<61&&x>11&&x<58&&y%7<2)q=.45
    }
    const k=4*(j*n+i)
    pixels[k]=pixels[k+1]=pixels[k+2]=Math.round(255*q)
    pixels[k+3]=255
  }
  const texture=new DataTexture(pixels,n,n)
  texture.generateMipmaps=true
  texture.minFilter=LinearMipmapLinearFilter
  texture.magFilter=LinearFilter
  if(kind==='fabric')texture.wrapS=texture.wrapT=RepeatWrapping
  texture.needsUpdate=true
  maps.set(kind,texture)
  return texture
}

export function cabin(o,mat,second){
  const name=mat.name
  if(!Object.hasOwn(finish,name))return
  const [base,roughness,metalness]=finish[name]
  mat.color.setRGB(...base)
  mat.roughness=roughness
  mat.metalness=metalness
  const helmet=name==='Pearl',visor=name==='Visor'
  const fabric=['Seat','Khaki','Flight cloth'].includes(name)
  const deck=name==='Cockpit charcoal'
  if(helmet){
    if(second)mat.color.setRGB(.505,.52,.506)
    mat.clearcoat=.145
    mat.clearcoatRoughness=.285
  }
  if(visor){
    if(second)mat.color.setRGB(.018,.024,.042)
    mat.clearcoat=.81
    mat.clearcoatRoughness=.084
  }
  if(second&&name==='Flight cloth')mat.color.setRGB(.087,.138,.152)
  const g=o.geometry,p=g.getAttribute('position'),n=g.getAttribute('normal')
  const color=new Uint8Array(p.count*3)
  const uv=(helmet||fabric||deck)?new Float32Array(p.count*2):null
  for(let i=0;i<p.count;i++){
    // Undo the per-model seating offset in sculpt.py.
    const x=p.getX(i), y=p.getY(i)+(second?.187:-.119), z=p.getZ(i)+(second?1.894:.902)
    const ny=n.getY(i),down=smooth(-.8,.7,ny)
    const h=y-1.112,fore=z+4.753
    const light=smooth(second?.60:.689,1.132,y)
    let shade=(.17+.83*light)*(.67+.33*down)
    if(helmet){
      shade=(.45+.55*smooth(-.081,.129,h))*(.79+.21*down)
      // Contact shadow at the back of the shell, opposite the forehead.
      shade*=1-.36*smooth(.092,.201,fore)*(1-smooth(.06,.179,h))
      uv[2*i]=.5+(fore-x*(second?-.128:.115))/.525
      uv[2*i+1]=.5+h/.49
    }else if(visor){
      // Leave a brighter coated band toward the sky and shade the brow.
      shade=(.28+.72*smooth(-.047,.065,h))*(1-.7*smooth(.066,.115,h))
    }else if(fabric){
      shade*=1.39
      if(name==='Flight cloth'){
        // Sink the sleeve ends into the shadow under the dashboard.
        shade*=.027+.973*smooth(-.395,-.143,fore)
        shade*=.47+.53*smooth(.11,.265,Math.abs(x))
        // Keep the stitched folds legible around the webbing.
        const folds=Math.sin(172*(fore+.29*h)+Math.abs(x)*21)
        shade*=1+.135*folds*smooth(.185,.28,Math.abs(x))
      }else if(name==='Seat'){
        shade*=.46+.54*smooth(.15,.272,Math.abs(x))
      }
      uv[2*i]=(z-.61*x)*11
      uv[2*i+1]=(y+.35*x)*11
    }else if(deck){
      const rim=smooth(.08,.231,Math.abs(x))
      const top=smooth(.91,1.21,y)
      shade*=(.61+.39*rim)*(.66+.34*top)
      if(z>-4.52&&z<-4.10)shade*=1-.32*smooth(.227,.30,Math.abs(x))
      uv[2*i]=.5+(z+4.307)/.758
      uv[2*i+1]=.5+(y-1.032)/.665
    }else if(name==='Black neoprene'){
      if(fore<-.16&&h>-.22)shade*=1.24
      else shade*=.72
    }else if(name==='Amber cord'||name==='Buckles')shade=Math.sqrt(shade)
    const k=i*3,c=Math.round(255*Math.min(1,shade))
    color[k]=color[k+1]=color[k+2]=c
  }
  if(uv){
    g.setAttribute('uv',new BufferAttribute(uv,2))
    mat.map=detail(helmet?'helmet':deck?'deck':'fabric')
  }
  g.setAttribute('color',new BufferAttribute(color,3,true))
  mat.vertexColors=true
}
