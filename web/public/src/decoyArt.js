// The distant airshow fan. Keep the whole flourish in the frame in which
// it began, so a later camera roll doesn't rotate the suspended brushwork.
import * as T from 'three'
import {effectMaterial,warmEffects} from './shotTerrain.js'

const fade=T.MathUtils.smoothstep
// delay, sweep, rise, drop, duration
const arcs=[
  [0,35.2,-6,10,.75],
  [.02,47,19,15,1.46],
  [.08,51,11,14,1.28],
  [.03,45,4,12,1.54],
  [.09,42,-2,14,1.34],
  [.12,31,-14,9,1.41],
  [.05,24,-19,11,1.21],
  [.14,15,-25,11,1.34],
  [.21,34,20,19,1.32],
  [.18,37,9,17,1.49],
  [.23,29,1,14,1.21],
  [.24,20,-13,11,1.32],
  [.18,8,-24,13,1.54]
]

// One textured quad batch for the softly shaded wisps and emissive
// filaments. The brush on the right is a smooth bloom for point lights.
function brushes(){
  const bytes=new Uint8Array(256*128*4)
  for(let y=0;y<128;y++)for(let x=0;x<256;x++){
    const u=((x&127)-63.5)/64,v=(y-63.5)/64
    const w=Math.sin(7*u+2*v+Math.sin(14*v))+.57*Math.cos(19*v-6*u)+.3*Math.cos(31*u+14*v)
    const r=u*u+v*v,smoke=x<128
    const light=smoke?.68+.2*v+.12*w:1
    const alpha=smoke?1-fade(r,.02,.61+.18*w):Math.exp(-6*r)
    const j=4*(y*256+x)
    bytes[j]=bytes[j+1]=bytes[j+2]=255*Math.min(1,light)
    bytes[j+3]=255*alpha*(1-fade(r,.77,.97))
  }
  const map=new T.DataTexture(bytes,256,128)
  map.magFilter=T.LinearFilter
  map.minFilter=T.LinearMipmapLinearFilter
  map.generateMipmaps=map.needsUpdate=true
  return map
}

export function createDecoyArt(scene,camera,terrainDepth,prepareMaterials){
  const slices=64,max=arcs.length*(slices+38)+4
  const geo=new T.BufferGeometry(),faces=[]
  function attribute(name,n){
    const a=new T.BufferAttribute(new Float32Array(max*4*n),n).setUsage(T.DynamicDrawUsage)
    geo.setAttribute(name,a)
    return a
  }
  const pos=attribute('position',3),col=attribute('color',4),uv=attribute('uv',2)
  for(let i=0;i<4*max;i+=4)faces.push(i,i+1,i+2,i+2,i+1,i+3)
  geo.setIndex(faces)
  const mesh=new T.Mesh(geo,effectMaterial({map:brushes(),
    transparent:true,vertexColors:true,fog:false,toneMapped:false,depthWrite:false},terrainDepth))
  mesh.name='Cinder Sky • golden fan'
  mesh.frustumCulled=mesh.visible=false
  mesh.renderOrder=-1
  scene.add(mesh)
  // In a close pass the first decoy can appear on the impact frame.
  warmEffects(prepareMaterials,mesh)
  const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
  // The rendered tips and the game share world positions. Each arc keeps
  // its index and vector for the entire effect, including across restarts.
  const tips=arcs.map(()=>new T.Vector3()),stars=arcs.map(()=>null)
  const stopped=new Float64Array(arcs.length)
  const minAlpha=.004
  let age=-1,count=0
  function dab(tile,x,y,w,h,angle,r,g,b,opacity){
    if(opacity<minAlpha)return
    const c=Math.cos(angle),s=Math.sin(angle)
    for(let j=0;j<4;j++){
      const u=j&1,v=j>>1,k=4*count+j
      const dx=u?w:-w,dy=v?h:-h
      pos.setXYZ(k,x+c*dx-s*dy,y+s*dx+c*dy,0)
      col.setXYZW(k,r,g,b,opacity)
      uv.setXY(k,.5*(tile+u),v)
    }
    count++
  }
  function glint(x,y,size,a){
    dab(1,x,y,5.8*size,5.8*size,0,2.15,.38,.023,a*.33)
    dab(1,x,y,2.7*size,2.7*size,0,2.45,.46,.027,a*.94)
    dab(1,x,y,5.3*size,.34*size,0,2.2,1.1,.45,a*.93)
    dab(1,x,y,.29*size,2.9*size,0,2.2,1.1,.45,a*.72)
    dab(1,x,y,1.48*size,1.48*size,0,3.7,2.32,1.13,a)
  }
  function clear(){
    age=-1
    mesh.visible=false
    stars.fill(null)
  }
  function start(position,scale=1,rotation=camera.quaternion,visible=true){
    stopped.fill(Infinity)
    mesh.position.copy(position)
    mesh.scale.setScalar(scale)
    mesh.quaternion.copy(rotation)
    mesh.visible=visible
    age=0
    step(0)
  }
  function snuff(i){
    if(!Number.isInteger(i)||!stars[i])return false
    // Leave existing smoke free to drift, without laying down more of it.
    stopped[i]=age-arcs[i][0]
    step(0)
    return true
  }
  function step(dt,motion){
    if(age<0)return
    if(motion)mesh.position.sub(motion)
    age+=dt
    if(age>=2.12){clear();return}
    mesh.updateWorldMatrix(true,false)
    stars.fill(null)
    count=0
    // Lay the vapour down first, then the points of light on top.
    for(let pass=0;pass<2;pass++)for(let i=0;i<arcs.length;i++){
      const [delay,sweep,rise,drop,life]=arcs[i],t=age-delay
      if(t<0)continue
      const end=Math.min(t,life,stopped[i])
      const x=s=>-.75-sweep*(1-Math.exp(-2.25*s))-.8*s
      const y=s=>rise*(1-Math.exp(-3.08*s))-drop*s*s
      if(!pass){
        for(let j=1;j<=slices;j++){
          const f=j/slices*(.58+.42*j/slices),s=end*f,lag=t-s,phase=s*19+i*7.6-lag
          const curl=lag*(.6+lag*.59)
          const u=x(s)+curl*Math.cos(phase*.81)
          const v=y(s)+curl*(Math.sin(phase)+.28*Math.sin(phase*3.1))
          const w=(.89+lag*1.62)*(.98+.19*Math.sin(phase*2.7))
          const opacity=.61*fade(f,0,.19)*fade(t,0,.14)*(1-fade(lag,.24,1.34))*(1-fade(age,1.4,2.12))
          dab(0,u,v,w*1.39,w,phase,1.15,1.15,1.18,opacity)
        }
        continue
      }
      const a=i===0?1-fade(t,.75,.86):1-fade(t,life-.52,life)
      if(a<minAlpha||stopped[i]!==Infinity)continue
      const px=x(end),py=y(end)
      stars[i]=tips[i].set(px,py,0).applyMatrix4(mesh.matrixWorld)
      for(let j=1;j<=13;j++){
        const lag=j*.009
        if(lag>t)break
        const u=x(t-lag),v=y(t-lag)
        dab(1,u,v,1.01,.52,Math.atan2(py-v,px-u),2.1,.62,.06,a*(1-j/14))
      }
      if(!reduced?.matches)for(let j=0;j<17;j++){
        const seed=i*7.2+j*11.37
        const lag=(t+.026*j)%.38
        if(lag>t)continue
        const u=x(t-lag)+lag*9*Math.cos(seed)
        const v=y(t-lag)+lag*(10*Math.sin(seed)-lag*19)
        dab(1,u,v,.54,.37,seed,2.9,1.61,.45,a*(1-lag/.38))
      }
      glint(px,py,i===0?1.52:.91+.18*Math.sin(i*7.1),a)
    }
    dab(1,0,0,8,8,0,2.25,1.18,.34,.84*(1-fade(age,.03,.28)))
    geo.setDrawRange(0,6*count)
    for(const a of [pos,col,uv]){
      a.clearUpdateRanges()
      a.addUpdateRange(0,count*4*a.itemSize)
      a.needsUpdate=true
    }
  }
  return {start,step,clear,snuff,get stars(){return stars},get star(){return stars[0]}}
}
