// Cinder Sky's decorative starburst. One soft paint brush for the curling
// smoke and one additive pass for the glowing tips, filaments and embers.
import * as T from 'three'
import {effectMaterial} from './shotTerrain.js'

const {smoothstep}=T.MathUtils
const vec=()=>new T.Vector3()
const gold=[1,.36,.072],amber=[1,.18,.023],ivory=[1,.85,.56]
const vapour=[.82,.82,.8]
const steps=52

function brush(smoke){
  const w=64,h=smoke?256:64,bytes=new Uint8Array(w*h*4)
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const x=(i+.5)/w*2-1,t=(j+.5)/h
    let alpha
    if(smoke){
      // Phase-shift the twisting filaments to avoid a repeating chain
      // of circles when the trails are stretched across the screen.
      const y=t*Math.PI*2
      const d=x+.14*Math.sin(3*y)+.083*Math.sin(9*y+2*x)+.042*Math.sin(23*y)
      const m=d+.27*Math.sin(4*y+.4)
      const grain=.82+.13*Math.sin(8*y+6*x)+.09*Math.cos(27*y-11*x)
      alpha=grain*(.46*Math.exp(-6*d*d)+.49*Math.exp(-37*m*m))
    }else{
      alpha=Math.exp(-5.4*(x*x+(2*t-1)**2))
    }
    bytes.set([255,255,255,Math.round(255*Math.min(1,alpha)*(1-smoothstep(Math.abs(x),.84,1)))],(j*w+i)*4)
  }
  const map=new T.DataTexture(bytes,w,h)
  if(smoke)map.wrapT=T.RepeatWrapping
  map.magFilter=T.LinearFilter
  map.minFilter=T.LinearMipmapLinearFilter
  map.generateMipmaps=map.needsUpdate=true
  return map
}

export function wispBatch(scene,terrainDepth){return batch(scene,true,terrainDepth)}
function batch(scene,smoke,terrainDepth){
  const g=new T.BufferGeometry()
  const max=smoke?6*steps:6*(steps+14)+2
  function field(name,n){
    const a=new T.BufferAttribute(new Float32Array(max*4*n),n).setUsage(T.DynamicDrawUsage)
    g.setAttribute(name,a)
    return a
  }
  const pos=field('position',3),uv=field('uv',2),color=field('color',4)
  const idx=new Uint16Array(max*6)
  for(let i=0;i<max;i++){
    const j=i*4
    idx.set([j,j+1,j+2,j+2,j+1,j+3],i*6)
  }
  g.setIndex(new T.BufferAttribute(idx,1))
  const material=effectMaterial({map:brush(smoke),vertexColors:true,
    fog:false,toneMapped:false,transparent:true,depthWrite:false,side:T.DoubleSide,
    blending:smoke?T.NormalBlending:T.AdditiveBlending},terrainDepth)
  material.forceSinglePass=true
  const mesh=new T.Mesh(g,material)
  mesh.name=smoke?'Cinder Sky • wisps':'Cinder Sky • festival lights'
  mesh.frustumCulled=mesh.visible=false
  mesh.renderOrder=smoke?7:8
  scene.add(mesh)
  let n=0
  function edge(p,axis,w,tint,alpha,v){
    for(let i=0;i<2;i++,n++){
      const s=i?w:-w
      pos.setXYZ(n,p.x+s*axis.x,p.y+s*axis.y,p.z+s*axis.z)
      color.setXYZW(n,tint[0],tint[1],tint[2],alpha)
      uv.setXY(n,i,v)
    }
  }
  function finish(){
    mesh.visible=n>0
    g.setDrawRange(0,n*1.5)
    if(n)for(const a of [pos,color,uv]){
      a.clearUpdateRanges()
      a.addUpdateRange(0,n*a.itemSize)
      a.needsUpdate=true
    }
    n=0
  }
  return {edge,finish,mesh}
}

// Authored curves in the player's moving scene. Each stroke captures its
// own orientation when it starts, so it doesn't rotate with a later bank.
const strokes=[
  // offset, spread, drop, drift, bend, fade
  [0,      9.5,2.26,4.7,1.44,1.76],
  [.048,   6.8,4.34,3.4,1.77,1.89],
  [.082,  10.8,1.09,3.7,1.85,1.64],
  [.129,   5.7,5.87,4.3,1.19,1.96],
  [.177,   8.4,3.35,5.1,2.08,1.78],
  [.233,   9.2,1.47,6.1,1.47,1.72]
]

function curve(out,star,t,age){
  const {spread,drop,drift,bend,phase}=star
  const u=1-Math.exp(-2.35*t),wake=age-t
  const curl=(1-Math.exp(-4*wake))*(.073+.09*wake)
  const wave=phase+t*31-age*5
  out.set(
    -spread*u-.63*t+curl*Math.cos(wave),
    -drop*u-.24*(1-Math.exp(-17*t))-bend*t*t+curl*(Math.sin(wave)+.39*Math.sin(wave*2.6)),
    drift*(.36*u+.64*t)+wake*(3.1+t)+curl*Math.sin(wave*1.7)
  ).applyQuaternion(star.rotation).add(star.base)
}

export function createFestival(scene,craft,camera,terrainDepth){
  const smoke=wispBatch(scene,terrainDepth),lights=batch(scene,false,terrainDepth)
  const stars=strokes.map(([delay,spread,drop,drift,bend,life],i)=>({
    delay,spread,drop,drift,bend,life,phase:1.8+3.79*i,
    rotation:new T.Quaternion(),base:vec(),p:vec(),live:false,started:false,visible:false
  }))
  const points=Array.from({length:steps+1},()=>({
    p:vec(),axis:vec(),intensity:0,size:0,opacity:0,width:0,v:0
  }))
  const x=vec(),y=vec(),eye=vec(),ray=vec(),tangent=vec(),corner=vec(),ember=vec()
  const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
  let clock=-1,lens=1
  function clear(){
    clock=-1
    for(const star of stars)star.live=false
    smoke.finish()
    lights.finish()
  }
  function start(star,origin,visible){
    star.base.copy(origin)
    star.rotation.copy(craft.quaternion)
    star.visible=visible
    star.started=true
    star.spent=false
  }
  function emit(origin,visible=true){
    clock=0
    for(const star of stars)star.started=false
    start(stars[0],origin,visible)
  }
  function glow(p,w,h,tint,opacity){
    if(opacity<.003)return
    lights.edge(corner.copy(p).addScaledVector(y,-h),x,w,tint,opacity,0)
    lights.edge(corner.copy(p).addScaledVector(y,h),x,w,tint,opacity,1)
  }
  function trail(star,age){
    const fade=1-smoothstep(age,star.life-.58,star.life)
    const burn=fade*(1-smoothstep(age,star.life-.88,star.life-.13))
    const head=points[steps]
    for(let i=0;i<=steps;i++){
      // More samples near the star, where the paint changes fastest.
      const f=i/steps,t=Math.max(0,age-(1-f)*(1-.64*f)*Math.min(.94,age))
      const q=points[i]
      curve(q.p,star,t,age)
      const depth=ray.subVectors(camera.position,q.p).dot(eye)
      const front=smoothstep(depth,.22,1.2)
      const scale=Math.min(1,Math.max(.05,depth*lens))
      const wake=age-t
      q.size=(.044+.068*Math.exp(-10*wake))*scale
      q.intensity=burn*front*Math.exp(-12*wake)*smoothstep(f,0,.26)
      q.width=(.105+.58*wake)*(.93+.13*Math.cos(star.phase+18*t))*(.35+.65*scale)
      q.opacity=front*fade*.67*smoothstep(wake,.012,.09)*(1-smoothstep(wake,.19,.93))*smoothstep(f,0,.31)
      q.v=star.phase+.98*t+.097*age
    }
    for(let i=0;i<=steps;i++){
      const q=points[i]
      tangent.subVectors(points[Math.min(steps,i+1)].p,points[Math.max(i-1,0)].p)
      q.axis.subVectors(camera.position,q.p).cross(tangent)
      if(q.axis.lengthSq()<1e-9)q.axis.copy(i?points[i-1].axis:x)
      else q.axis.normalize()
      if(!i)continue
      const a=points[i-1]
      if(q.axis.dot(a.axis)<0)q.axis.negate()
      if(q.opacity+a.opacity>.003){
        smoke.edge(a.p,a.axis,a.width,vapour,a.opacity,a.v)
        smoke.edge(q.p,q.axis,q.width,vapour,q.opacity,q.v)
      }
      if(q.intensity+a.intensity>.003){
        lights.edge(a.p,a.axis,a.size,gold,a.intensity,.5)
        lights.edge(q.p,q.axis,q.size,gold,q.intensity,.5)
      }
    }
    const r=head.size/.112
    const shine=head.intensity*(reduced?.matches?.82:.90+.08*Math.cos(age*43+star.phase))
    glow(head.p,1.13*r,1.13*r,amber,.41*shine)
    glow(head.p,.49*r,.49*r,gold,.88*shine)
    glow(head.p,.173*r,.173*r,ivory,shine)
    glow(head.p,.68*r,.036*r,ivory,.68*shine)
    if(reduced?.matches)return
    for(let j=0;j<9;j++){
      const phase=j*3.87+star.phase
      const life=.22+.07*Math.cos(phase)
      const lag=(age+j*.031)%life
      if(lag>=age)continue
      curve(ember,star,age-lag,age)
      ember.addScaledVector(x,lag*1.04*Math.cos(phase)).addScaledVector(y,lag*(Math.sin(phase)-2*lag))
      const alpha=shine*(1-lag/life)
      glow(ember,.049*r,.053*r,ivory,.89*alpha)
    }
  }
  function step(dt,motion,origin,view,visible=true){
    if(clock<0)return
    clock+=dt
    if(clock>=2.1){clear();return}
    x.set(1,0,0).applyQuaternion(camera.quaternion)
    y.set(0,1,0).applyQuaternion(camera.quaternion)
    eye.set(0,0,1).applyQuaternion(camera.quaternion)
    lens=Math.tan(camera.fov*Math.PI/360)/5.2
    for(const star of stars){
      const age=clock-star.delay
      star.live=age>=0&&age<star.life&&(!star.started||!star.spent)
      if(!star.live)continue
      // A hidden burst stays hidden. For a visible burst, only trails
      // released before the jet enters cover should reveal its path.
      if(!star.started)start(star,origin,stars[0].visible&&visible)
      star.base.sub(motion)
      curve(star.p,star,age,age)
      if(star.visible&&view!==4)trail(star,age)
    }
    smoke.finish()
    lights.finish()
  }
  return {emit,step,clear,stars}
}
