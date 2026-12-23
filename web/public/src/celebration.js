// A short, self-contained piece of animation for the end of a practice pass.
import * as T from 'three'
import {effectMaterial} from './shotTerrain.js'

const {smoothstep:fade,lerp}=T.MathUtils
const tau=2*Math.PI

// Paint a glow, two different billows of soot and one hot, broken-edged
// brush in a single atlas. Warp the noise before cutting the silhouette so
// neither the rolling fire nor the smoke has a circular outline.
function brushes(){
  const grid=new Float32Array(256*256)
  let seed=12349
  for(let i=0;i<grid.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    grid[i]=seed/2147483648-1
  }
  function noise(x,y){
    const i=Math.floor(x),j=Math.floor(y)
    const u=fade(x-i,0,1),v=fade(y-j,0,1)
    const k=(i+256*j)&65535
    return lerp(lerp(grid[k],grid[(k+1)&65535],u),
      lerp(grid[(k+256)&65535],grid[(k+257)&65535],u),v)
  }
  const bytes=new Uint8Array(256*256*4)
  for(let j=0;j<256;j++)for(let i=0;i<256;i++){
    const tile=(i>>7)+2*(j>>7)
    const x=((i&127)-63.5)/64,y=((j&127)-63.5)/64,r=Math.hypot(x,y)
    if(r>=.97)continue
    let red=1,green=1,blue=1,alpha=Math.exp(-6*r*r)
    if(tile){
      const u=5*x+tile*43+29+.63*noise(x*2+34,y*2),v=5*y+.63*noise(x*2,y*2+24)
      let n=0
      for(let a=.66,f=1;f<=16;a*=.57,f*=2)n+=a*noise(f*u,f*v)
      const density=.69-r+.29*n+.13*noise(2*x,2*y+tile*4)
      if(tile===3){
        const heat=density+.34*n
        red=.55+.45*fade(heat,-.18,.19)
        green=.018+.95*fade(heat,-.04,.82)
        blue=.003+.81*fade(heat,.37,.99)
        alpha=fade(density,-.08,.17)
      }else{
        const light=fade(n+.27*y-.17*x,-.69,.73)
        red=green=blue=.011+.12*light*light
        alpha=fade(density,-.14,.27)
      }
    }
    const k=4*(j*256+i)
    bytes[k]=255*red
    bytes[k+1]=255*green
    bytes[k+2]=255*blue
    bytes[k+3]=255*alpha*(1-fade(r,.76,.97))
  }
  const map=new T.DataTexture(bytes,256,256)
  map.magFilter=T.LinearFilter
  map.minFilter=T.LinearMipmapLinearFilter
  map.generateMipmaps=map.needsUpdate=true
  return map
}

// Two draws, one for the dense colours and one for the light they shed.
function layer(group,map,additive,terrainDepth){
  const max=256,geo=new T.BufferGeometry(),faces=[]
  function field(name,n){
    const attr=new T.BufferAttribute(new Float32Array(max*4*n),n).setUsage(T.DynamicDrawUsage)
    geo.setAttribute(name,attr)
    return attr
  }
  const pos=field('position',3),uv=field('uv',2),ink=field('color',4)
  for(let i=0;i<4*max;i+=4)faces.push(i,i+1,i+2,i+2,i+1,i+3)
  geo.setIndex(faces)
  const material=effectMaterial({map,transparent:true,vertexColors:true,
    fog:false,toneMapped:false,depthWrite:false,
    blending:additive?T.AdditiveBlending:T.NormalBlending},terrainDepth)
  const mesh=new T.Mesh(geo,material)
  mesh.frustumCulled=false
  mesh.renderOrder=additive?1:0
  group.add(mesh)
  let count=0
  function stamp(tile,x,y,w,h,angle,r,g,b,alpha){
    if(alpha<.002||count>=max)return
    const c=Math.cos(angle),s=Math.sin(angle)
    for(let i=0;i<4;i++){
      const k=count*4+i,u=i&1,v=i>>1
      const dx=u?w:-w,dy=v?h:-h
      pos.setXYZ(k,x+c*dx-s*dy,y+s*dx+c*dy,0)
      uv.setXY(k,((tile&1)+u)*.5,((tile>>1)+v)*.5)
      ink.setXYZW(k,r,g,b,alpha)
    }
    count++
  }
  function finish(){
    mesh.visible=count>0
    geo.setDrawRange(0,6*count)
    if(count)for(const attr of [pos,uv,ink]){
      attr.clearUpdateRanges()
      attr.addUpdateRange(0,count*4*attr.itemSize)
      attr.needsUpdate=true
    }
    count=0
  }
  return {stamp,finish}
}

export function createCelebration(scene,camera,terrainDepth){
  const group=new T.Group(),map=brushes()
  const paint=layer(group,map,false,terrainDepth),shine=layer(group,map,true,terrainDepth)
  group.name='Cinder Sky • fire and cinders'
  group.visible=false
  group.renderOrder=-1
  scene.add(group)
  const origin=new T.Vector3(),travel=new T.Vector3()
  const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
  let age=-1,size=1,range=1,turn=0,anchored=false
  function clear(){
    age=-1
    group.visible=false
  }
  function start(position,scale=1,{worldSpace=false}={}){
    anchored=worldSpace
    origin.copy(position)
    travel.set(0,0,0)
    group.quaternion.copy(camera.quaternion)
    range=Math.max(1,origin.distanceTo(camera.position))
    size=scale
    age=0
    turn=(turn+2.4)%tau
    group.visible=true
    step(0)
  }
  function embers(t){
    // A few long, sooty fingers break up the outline. Smaller flecks
    // keep streaking clear of them as the central light falls away.
    for(let i=0;i<58;i++){
      const trail=i<8
      const angle=turn+i*2.4+.39*Math.sin(i*10.7)
      const dx=Math.cos(angle),dy=Math.sin(angle)
      const life=(trail?1.38:.69)+.28*Math.cos(i*19.51)
      const radius=(trail?35:25)+12*Math.sin(i*43.4)
      const reach=radius*(1-Math.exp(-3.3*t)),drop=8*t*t
      if(trail){
        for(let j=1;j<=16;j++){
          const f=j/16,lag=t*(1-f)
          const a=radius*(1-Math.exp(-3.3*t*f))
          const w=.6+lag*3.8+.34*Math.sin(i+j*2.81)
          paint.stamp(1+(j&1),dx*a+lag,dy*a-drop*f*f,w*1.36,w,
            angle+.2*Math.cos(i+j),1.05,.87,.81,
            .67*fade(t,0,.2)*(1-fade(t,.38,life+.23))*(1-.63*f))
        }
      }
      if(t>=life||reduced?.matches&&!trail)continue
      const x=dx*reach,y=dy*reach-drop
      const speed=3.3*(radius-reach),slope=Math.atan2(dy*speed-16*t,dx*speed)
      const k=1-fade(t,.18,life),r=trail?1:.53
      shine.stamp(0,x,y,r*(.85+.054*speed),.45*r,slope,2.4,.87,.18,k)
      shine.stamp(0,x,y,2.5*r,1.9*r,slope,1,.18,.015,k*.67)
    }
  }
  function step(dt,motion){
    if(age<0)return
    const t=age+=dt
    if(t>=3.05){clear();return}
    if(motion)travel.add(motion)
    if(anchored){
      // The scene origin follows the jet. Leave flare smoke at the hit
      // site so the pilot can fly past it and look back at it.
      group.position.copy(origin).sub(travel)
      group.quaternion.copy(camera.quaternion)
    }else{
      // Keep the fallback aircraft breakup in the practice camera.
      group.position.copy(origin).addScaledVector(travel,-.32*range/(range+travel.length()))
    }
    const span=2*group.position.distanceTo(camera.position)*Math.tan(camera.fov*Math.PI/360)
    group.scale.setScalar(Math.min(size,.008*span))
    const grow=1-Math.exp(-7*t),cool=fade(t,.27,1.05)
    const flash=(1-fade(t,.012,.24))*(reduced?.matches?.32:1)
    const fadeOut=1-fade(t,1.08,3.05)
    embers(t)
    for(let i=0;i<21;i++){
      const a=turn+i*2.4,r=(10+5*Math.sin(i*18.25))*grow
      const w=(5+2.8*Math.cos(i*3.31)+3.7*t)*grow
      paint.stamp(1+(i&1),r*Math.cos(a)+1.4*t,r*.74*Math.sin(a)+t*(2+i%4),
        w*1.19,w,a*.12+.42*t*Math.sin(i*5),
        1.07+1.8*(1-cool),1,.98,fadeOut*fade(t,0,.21)*.91)
    }
    for(let i=0;i<16;i++){
      const f=t-.014*(i%7),a=turn+i*2.4+.33*Math.sin(i)
      if(f<0)continue
      const life=.78+.31*Math.cos(i*5.12),burn=1-fade(f,.21,life)
      const reach=(1-Math.exp(-6*f))*(11.6-i*.63)
      const w=(3.7+2.3*Math.sin(i*4.14)+i*.31)*(1-Math.exp(-13*f))*(.6+.4*burn)
      paint.stamp(3,reach*Math.cos(a),reach*.8*Math.sin(a)+f*4.4,
        w*1.19,w,a+f*Math.sin(i)*1.72,1.38,.38+.75*burn,burn,burn)
    }
    const hot=1-fade(t,.14,.91)
    shine.stamp(0,0,0,27,23,0,1,.17,.016,.44*hot)
    shine.stamp(0,0,0,13,11,0,2,1.25,.55,flash)
    shine.stamp(0,0,0,46,1.4,0,1,.72,.42,flash*.88)
    paint.finish()
    shine.finish()
  }
  return {start,step,clear}
}
