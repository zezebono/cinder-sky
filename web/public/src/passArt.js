// The close fly-by uses the same shell and light as the player's bay. The
// smoke follows actual exhaust positions, not the chase camera or the jet.
import * as T from 'three'
import {createAnimatedProp} from './prop.js'
import {wispBatch} from './festival.js'
import {glowMaterial} from './shotTerrain.js'

const vec=()=>new T.Vector3()
const smooth=T.MathUtils.smoothstep
const life=1.95,capacity=240
const white=[.92,.903,.853]

export function passArt(scene,camera,terrainDepth){
  const {body,trail}=createAnimatedProp(terrainDepth)
  body.name='Cinder Sky • inbound'
  body.castShadow=body.receiveShadow=false
  scene.add(body)
  const forward=vec().set(0,0,-1),eye=camera?.position??vec()
  // Retain a warm rim on bright clouds, even when additive light saturates.
  const halo=trail.children.find(child=>child.isSprite)
  const ember=new T.Sprite(glowMaterial({map:halo.material.map,
    transparent:true,color:0xff9539,fog:false,depthWrite:false,toneMapped:false},terrainDepth))
  ember.position.z=.095
  ember.renderOrder=5
  trail.add(ember)
  const smoke=wispBatch(scene,terrainDepth)
  const samples=Array.from({length:capacity},()=>({
    source:vec(),p:vec(),axis:vec(),t:0,width:0,alpha:0,v:0
  }))
  const at=i=>samples[(first+i)%capacity]
  const offset=vec(),tangent=vec()
  let first,count,time,lastAge
  function reset(){
    first=count=time=0
    lastAge=-1
    body.visible=false
    offset.setScalar(0)
    smoke.finish()
  }
  reset()

  function head(shot){
    body.visible=true
    body.position.copy(shot.position)
    body.quaternion.setFromUnitVectors(forward,shot.direction)
    trail.userData.animate(Math.min(.45,shot.age))
    // Keep the light readable in the distance without scaling the airframe.
    const distance=eye.distanceTo(shot.position)
    const flare=1.65+.018*Math.min(640,distance)
    const blink=.94+.06*Math.cos(shot.age*62)
    halo.scale.setScalar(flare*blink)
    halo.material.opacity=.87
    ember.scale.setScalar(flare*.73)
    ember.material.opacity=.82*blink
    // Leave the tip live between fixed samples, also at high render rates.
    if(count<2||at(count-1).t-at(count-2).t>=1/110){
      if(count===capacity){first=(first+1)%capacity;count--}
      count++
    }
    const q=at(count-1)
    q.source.copy(shot.position).addScaledVector(shot.direction,-1.55).add(offset)
    q.t=time
    q.v=shot.age*3.4
  }
  function edge(q){smoke.edge(q.p,q.axis,q.width,white,q.alpha,q.v)}
  function draw(){
    for(let i=0;i<count;i++){
      const q=at(i),age=time-q.t
      q.p.subVectors(q.source,offset)
      // Expansion and gentle crosswind act on old smoke, never the shot.
      q.p.x+=age*(1.3+.32*Math.sin(25*q.t+age*2))
      q.p.y+=age*(.43+.21*Math.cos(q.t*31-age))
      const distance=q.p.distanceTo(eye)
      q.width=.18+age*1.5+Math.min(1.5,distance*.0036)
      q.alpha=.88*smooth(distance,1.8,7)*(1-smooth(age,.065,life))*
        (.64+.36*smooth(age,0,.037))
    }
    for(let i=0;i<count;i++){
      const a=at(Math.max(0,i-1)),q=at(i),b=at(Math.min(count-1,i+1))
      tangent.subVectors(b.p,a.p)
      q.axis.subVectors(eye,q.p).cross(tangent)
      if(q.axis.lengthSq()<1e-9){
        if(i)q.axis.copy(a.axis)
        else q.axis.set(1,0,0)
      }else q.axis.normalize()
      if(!i)continue
      if(q.axis.dot(a.axis)<0)q.axis.negate()
      edge(a);edge(q)
    }
    smoke.finish()
  }
  function update(dt,state,shot){
    if(!(dt>0))return
    if(shot&&(lastAge<0||shot.age<lastAge))reset()
    if(!shot&&!count)return
    time+=dt
    offset.add(state.motion)
    while(count&&time-at(0).t>=life){
      first=(first+1)%capacity
      count--
    }
    lastAge=shot?.age??-1
    if(shot)head(shot)
    else body.visible=false
    draw()
  }
  return {reset,update}
}
