// Keep a short history of the positions supplied by the game. Reproject
// the whole wisp with the current lens, including after a camera cut.
import * as T from 'three'
import {wispBatch} from './festival.js'
import {glowMaterial,warmEffects} from './shotTerrain.js'

export function createStreak(scene,camera,terrainDepth,prepareMaterials){
  const n=128,rgba=new Uint8ClampedArray(n*n*4)
  for(let i=0;i<n*n;i++){
    const x=(i%n+.5)/n-.75,y=((i/n|0)+.5)/n-.5
    const d=17*x*x+10*y*y
    const ember=Math.exp(-84*d),halo=Math.exp(-6*d)
    const s=y/(.01-.07*Math.min(0,x))
    const trail=Math.exp(4.7*Math.min(0,x)-80*Math.max(0,x)-s*s)
    const core=Math.min(1,ember+trail)
    rgba.set([255,65+190*core,8+230*core,255*(halo*.78+ember+trail)],4*i)
  }
  const map=new T.DataTexture(new Uint8Array(rgba.buffer),n,n)
  map.magFilter=T.LinearFilter
  map.minFilter=T.LinearMipmapLinearFilter
  map.generateMipmaps=map.needsUpdate=true
  // A warm edge stays visible on white clouds where additive light clips.
  const stroke=new T.Sprite(glowMaterial({map,
    transparent:true,depthWrite:false,fog:false,toneMapped:false},terrainDepth))
  stroke.center.set(.75,.5)
  stroke.renderOrder=8
  stroke.visible=false
  stroke.name='Cinder Sky • glint'
  scene.add(stroke)
  const smoke=wispBatch(scene,terrainDepth),white=[.93,.923,.882],smooth=T.MathUtils.smoothstep
  warmEffects(prepareMaterials,stroke,smoke.mesh)
  const life=.74,capacity=192
  const samples=Array.from({length:capacity},()=>({
    p:new T.Vector3(),axis:new T.Vector3(),screen:new T.Vector3(),t:0,span:0
  }))
  let clock=0,first=0,count=0,dying=false
  const at=i=>samples[(first+i)%capacity]
  function clear(){
    stroke.visible=false
    stroke.material.rotation=Math.PI/2
    smoke.finish()
    first=count=clock=0
    dying=false
  }
  function advance(dt){
    clock+=dt
    while(count&&clock-at(0).t>=life){
      first=(first+1)%capacity
      count--
    }
  }
  function edge(q){
    const age=clock-q.t
    const width=q.span*(.005+.023*age)
    const opacity=.94*(1-smooth(age,.02,life))*smooth(q.t,0,.12)
    smoke.edge(q.p,q.axis,width,white,opacity,q.t*2.1)
  }
  function paint(){
    const lens=2/camera.projectionMatrix.elements[5]
    for(let i=0;i<count;i++){
      const q=at(i),s=q.screen.copy(q.p).applyMatrix4(camera.matrixWorldInverse)
      q.span=s.z < -camera.near ? -s.z*lens : 0
      if(q.span)s.set(s.x/q.span,s.y/q.span,0)
    }
    // Use the same width vector at both ends of each join. Never connect
    // across the near plane or a large discontinuity in the input.
    let prev=null
    for(let i=0;i<count;i++){
      const q=at(i)
      if(!q.span){prev=null;continue}
      const next=i+1<count?at(i+1):null
      if(prev&&prev.screen.distanceToSquared(q.screen)>.16)prev=null
      const a=prev?.screen??q.screen
      const b=next?.span&&next.screen.distanceToSquared(q.screen)<=.16?next.screen:q.screen
      const x=b.x-a.x,y=b.y-a.y
      if(x*x+y*y>1e-12){
        q.axis.set(-y,x,0).normalize().applyQuaternion(camera.quaternion)
        if(i===count-1)stroke.material.rotation=Math.atan2(y,x)
      }else if(prev)q.axis.copy(prev.axis)
      else q.axis.set(1,0,0).applyQuaternion(camera.quaternion)
      if(prev){
        if(q.axis.dot(prev.axis)<0)q.axis.negate()
        edge(prev);edge(q)
      }
      prev=q
    }
    smoke.finish()
    stroke.visible=!dying&&!!prev
    if(stroke.visible){
      const span=prev.span,k=smooth(span,25,220)
      stroke.scale.set(span*(.135-.046*k),span*(.094-.029*k),1)
    }
  }
  function fade(dt){
    if(!count)return
    dying=true
    advance(dt)
    if(count<2)return clear()
    paint()
  }
  function draw(position,dt){
    if(dying)clear()
    advance(dt)
    stroke.position.copy(position)
    if(!count||dt>0){
      if(count===capacity){first=(first+1)%capacity;count--}
      count++
    }
    const q=at(count-1)
    q.p.copy(position)
    q.t=clock
    paint()
  }
  return {draw,fade,clear}
}
