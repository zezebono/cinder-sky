// Original Cinder Sky arcade prop. The scene owns all transforms and timing.
import * as T from 'three'
import {clipProjectile,glowMaterial,effectMaterial} from './shotTerrain.js'

const pi=Math.PI
const shells={}
const enamel={vertexColors:true,roughness:.365,metalness:.265}
let kit

function makeShell(style){
  const position=[],normal=[],color=[],index=[]
  // The short arcade miniature has its own silhouette and enamel pattern.
  const cool=style==='frost',ivory=style==='ivory'
  const pearl=cool?0xe5eff8:0xf0ece2,ice=cool?0xcddde8:0xd7d6cd
  const edge=0x8996a3,slate=cool?0x7b8da1:0x505358
  const amber=cool?0xa3b6c6:0xd69037,dark=0x1b232c
  // Bake the small trim pieces into one shared, shadow-casting PBR draw.
  function add(g,hex){
    const rgb=new T.Color(hex),offset=position.length/3
    position.push(...g.attributes.position.array)
    normal.push(...g.attributes.normal.array)
    const count=g.attributes.position.count
    const pos=g.attributes.position
    for(let i=0;i<count;i++){
      const h=pos.getY(i),z=pos.getZ(i)
      const shade=1-.19*T.MathUtils.smoothstep(h,-.09,.094)-.085*T.MathUtils.smoothstep(Math.abs(z),1.12,1.55)
      color.push(rgb.r*shade,rgb.g*shade,rgb.b*shade)
    }
    if(g.index)for(const i of g.index.array)index.push(i+offset)
    else for(let i=0;i<count;i++)index.push(i+offset)
    g.dispose()
  }
  function sweep(hex,profile,arc=2*pi,centre=0,n=40){
    const path=profile.map(([z,r])=>new T.Vector2(r,z))
    add(new T.LatheGeometry(path,n,centre-arc*.5,arc).rotateX(pi/2),hex)
  }
  function band(hex,z,length,r=.106){
    sweep(hex,[[z,r],[z+length,r]])
  }
  const cream=0xfff7e2,ink=0x202838,brass=0xe7ae54
  if(ivory){
    // Smoked jewel and narrow bright bevels read clearly in the shadow pass.
    sweep(0x203243,[[-1.55,0],[-1.545,.026],[-1.531,.043],[-1.508,.054],[-1.474,.061],[-1.447,.062]])
    sweep(0x6e8596,[[-1.447,.062],[-1.441,.067],[-1.423,.068]])
    sweep(ink,[[-1.423,.068],[-1.391,.071]])
    sweep(cream,[[-1.391,.071],[-1.381,.077],[-1.304,.082],[-1.14,.087],[.73,.087],[.87,.098],[1.382,.098]])
    band(brass,-1.122,.032,.089)
    band(slate,-.642,.009,.0885)
    for(const z of [.21,.403,.596])band(ink,z,.107,.0885)
    band(brass,.787,.016,.094)
    sweep(ice,[[1.382,.098],[1.4,.102],[1.469,.102],[1.48,.095]])
    sweep(ink,[[1.48,.095],[1.536,.085],[1.55,.079],[1.55,.069],[1.519,.062],[1.516,0]])
  }else{
    sweep(cool?0xc5cfdf:0x989893,[[-1.55,0],[-1.542,.015],[-1.52,.032],[-1.466,.053],
      [-1.385,.073],[-1.295,.089],[-1.205,.099],[-1.139,.102]])
    sweep(edge,[[-1.139,.102],[-1.126,.105],[-1.105,.105]])
    sweep(pearl,[[-1.105,.105],[1.302,.105]])
    band(dark,-1.105,.014)
    band(amber,-1.091,.084)
    band(slate,-.973,.022)
    band(edge,-.573,.009)
    band(edge,.495,.009)
    band(slate,.79,cool?.042:.15)
    band(amber,.94,cool?.023:.048)
    sweep(slate,[[1.302,.105],[1.309,.109],[1.422,.109],[1.5,.094]])
    sweep(edge,[[1.5,.094],[1.545,.09],[1.55,.085],[1.55,.072]])
    sweep(dark,[[1.55,.072],[1.515,.064],[1.514,0]])
  }
  // Four repeats of the same livery keep the silhouette legible when banked.
  for(let j=0;j<4;j++){
    const a=j*pi/2
    const strip=(c,start,end,arc,shift=0)=>{
      const r=c===ice?.108:.109
      sweep(c,[[start,r],[end,r]],arc,a+shift,8)
    }
    // Low swept fluting. Rounded edges catch narrow lines of sky light.
    function facet(c,points){
      const shape=new T.Shape(points.map(([z,r])=>new T.Vector2(r,z)))
      const g=new T.ExtrudeGeometry(shape,{depth:.011,bevelThickness:.003,
        bevelSize:.002,bevelSegments:2,steps:1})
      g.translate(0,0,-.0055).rotateX(pi/2).rotateZ(a+pi/4)
      add(g,c)
    }
    if(ivory){
      // Cinder Sky's split chevron and gilt tips are baked into the same draw.
      sweep(ice,[[-.56,.088],[-.055,.088]],.68,a,8)
      sweep(slate,[[-.51,.089],[-.395,.089]],.37,a,8)
      sweep(brass,[[-.37,.089],[-.21,.089]],.13,a,8)
      facet(cream,[[-1.06,.079],[-.96,.155],[-.89,.155],[-.874,.079]])
      facet(ice,[[-.855,.078],[-.795,.139],[-.72,.078]])
      facet(cream,[[.862,.091],[1.04,.262],[1.365,.262],[1.451,.221],[1.388,.091]])
      facet(brass,[[1.045,.263],[1.074,.277],[1.32,.277],[1.36,.263]])
      continue
    }
    strip(ice,-.49,.426,.86)
    strip(slate,-.449,-.278,.33)
    strip(slate,-.241,-.219,.33)
    strip(slate,-.187,-.165,.33)
    strip(amber,.157,.384,.095,.12)
    strip(edge,.157,.324,.06,-.07)
    facet(ice,[[-.539,.096],[-.243,.174],[.158,.174],[.23,.096]])
    facet(ice,[[.842,.099],[1.224,.237],[1.456,.237],[1.417,.099]])
    facet(slate,[[1.243,.238],[1.299,.249],[1.451,.249],[1.453,.238]])
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(position,3))
  g.setAttribute('normal',new T.Float32BufferAttribute(normal,3))
  g.setAttribute('color',new T.Float32BufferAttribute(color,3))
  g.setIndex(index)
  const m=new T.MeshStandardMaterial(enamel)
  const shell=new T.Mesh(g,m)
  shell.name='Cinder Sky • pearl and ochre'
  shell.castShadow=shell.receiveShadow=true
  return shell
}

// Two small procedural maps, generated once. Mip filtering keeps the light
// streak smooth as it shrinks to just a couple of screen pixels.
function brush(w,h,sample){
  const data=new Uint8ClampedArray(w*h*4)
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    data.set(sample((i+.5)/w*2-1,(j+.5)/h),4*(j*w+i))
  }
  const map=new T.DataTexture(new Uint8Array(data.buffer),w,h)
  map.colorSpace=T.SRGBColorSpace
  map.generateMipmaps=true
  map.minFilter=T.LinearMipmapLinearFilter
  map.magFilter=T.LinearFilter
  map.needsUpdate=true
  return map
}
const ramp=T.MathUtils.smoothstep
function paintPlume(x,y){
  const c=x-y*(.044*Math.sin(y*19)+.039*Math.sin(y*32))
  const width=.079+.43*y+.026*y*Math.cos(37*y)
  const d=c*c/(width*width)
  const hot=Math.exp(-2.9*d-11*y)
  const gold=Math.exp(-.73*d-5.8*y)
  // Round, irregular soft lobes avoid a repeating grid across the smoke.
  let haze=.36*Math.exp(-1.53*d)
  for(let i=1;i<29;i++){
    const z=i/30,r=.035+.122*z
    const dx=(c-Math.sin(34.35*i)*z*.239)/r
    const dz=(y-z)/(.025+.022*z)
    haze+=.138*Math.exp(-dx*dx-dz*dz)
  }
  const a=Math.min(1,haze+gold+hot)*(1-ramp(y,.244,1))*(1-ramp(Math.abs(x),.68,1))
  return [212+43*gold,219-101*gold+118*hot,229-181*gold+166*hot,255*a]
}
function paintHalo(x,y){
  const r=x*x+(2*y-1)**2
  const a=Math.min(1,.38*Math.exp(-6*r)+.81*Math.exp(-38*r)+.56*Math.exp(-224*r))
  return [255,139+111*a,57+150*a,255*a]
}

// A displayed prop only needs a mesh. Keep a single light trail for the
// animated copy and share each paint scheme's geometry across both.
export function createProp(style,terrainDepth){
  const body=(shells[style]??=makeShell(style)).clone()
  body.name='Cinder Sky • arcade prop'
  if(terrainDepth){
    body.material=clipProjectile(new T.MeshStandardNodeMaterial(enamel),terrainDepth)
    // The screen-space range belongs to the pilot, not the shadow camera.
    body.material.maskShadowNode=T.TSL.bool(true)
  }else body.material=body.material.clone()
  body.userData.illumination=level=>body.material.color.setRGB(level*.99,level,level*(1.08-.08*level))
  return body
}

export function createAnimatedProp(terrainDepth){
  kit??={card:new T.PlaneGeometry(1.85,9).rotateX(pi/2).translate(0,0,4.5),
    haze:brush(96,384,paintPlume),halo:brush(96,96,paintHalo)}
  const body=createProp('pearl',terrainDepth),trail=new T.Group()
  trail.name='Painted light'
  body.add(trail)
  trail.position.z=1.54
  const common={transparent:true,depthWrite:false,toneMapped:false}
  const plume=new T.Mesh(kit.card,effectMaterial({...common,map:kit.haze},terrainDepth))
  const halo=new T.Sprite(glowMaterial({...common,map:kit.halo,blending:T.AdditiveBlending},terrainDepth))
  plume.renderOrder=5
  halo.renderOrder=6
  trail.add(plume,halo)
  // Rotate one soft ribbon around its own centreline instead of drawing an
  // intersecting pair of cards. The halo stays round even when seen end-on.
  const eye=new T.Vector3()
  plume.onBeforeRender=(_renderer,_scene,camera)=>{
    trail.worldToLocal(camera.getWorldPosition(eye))
    plume.rotation.z=Math.atan2(eye.y,eye.x)+pi/2
    plume.updateMatrixWorld()
  }
  trail.userData.animate=age=>{
    trail.visible=age>=0&&age<1.39
    if(!trail.visible){
      halo.position.z=0
      halo.scale.setScalar(0)
      plume.scale.set(0,1,0)
      return
    }
    const flash=1-ramp(age,.028,.214)
    const fade=1-ramp(age,.65,1.39)
    plume.scale.set(.67+.33*ramp(age,0,.29),1,.014+.986*ramp(age,0,.35))
    plume.material.opacity=.94*fade
    halo.position.z=.089
    halo.scale.setScalar(1.24+.65*flash+.04*Math.sin(79*age))
    halo.material.opacity=fade*(.74+.24*flash)
  }
  trail.userData.animate(-1)
  return {body,trail}
}
