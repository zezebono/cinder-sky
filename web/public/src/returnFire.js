// Short, telegraphed bursts for the arcade opponent. As in burst.js the
// scene follows the player, but each pulse keeps its world direction.
import * as T from 'three'
import {shotTerrain,effectMaterial,warmEffects} from './shotTerrain.js'

const vector=()=>new T.Vector3()
const speed=860, life=.83

function lights(scene,terrainDepth){
  const geometry=new T.SphereGeometry(1,8,6)
  const material=(color,opacity)=>effectMaterial({color,opacity,
    transparent:true,blending:T.AdditiveBlending,depthWrite:false,fog:false,toneMapped:false},terrainDepth)
  const core=material(0xffdea4,.98),rim=material(0xff4825,.46)
  const pixels=new Uint8Array(32*32*4)
  for(let i=0;i<1024;i++){
    const d=Math.hypot(i%32-15.5,(i>>5)-15.5)/16
    pixels.set([255,255,255,255*Math.max(0,1-d)**3],i*4)
  }
  const map=new T.DataTexture(pixels,32,32)
  map.minFilter=map.magFilter=T.LinearFilter
  map.needsUpdate=true
  function flash(){
    const sprite=new T.Sprite(new T.SpriteMaterial({map,color:0xff8844,
      blending:T.AdditiveBlending,depthWrite:false,fog:false,toneMapped:false}))
    sprite.visible=false
    scene.add(sprite)
    return sprite
  }
  function pulse(){
    const mesh=new T.Mesh(geometry,core),halo=new T.Mesh(geometry,rim)
    halo.scale.set(3,3,1.1)
    mesh.add(halo)
    mesh.visible=false
    scene.add(mesh)
    return {mesh,dir:vector(),point:vector(),age:life}
  }
  return {shots:[pulse(),pulse(),pulse()],muzzle:flash(),spark:flash()}
}

export function createReturnFire(scene,ground,sound,prepareMaterials,terrainDepth){
  const {shots,muzzle,spark}=lights(scene,terrainDepth),trace=shotTerrain()
  // The muzzle may be off screen until the first contact.
  warmEffects(prepareMaterials,shots[0].mesh,spark)
  const before=new T.Matrix4(),start=vector(),motion=vector(),origin=vector()
  const axis=vector().set(0,0,1),forward=vector(),aim=vector(),wander=vector()
  let clock,wait,focus,round,fired,hits,count,warning,glow,flash
  function reset(){
    for(const p of shots){p.age=life;p.mesh.visible=false}
    spark.visible=muzzle.visible=warning=false
    round=fired=hits=count=clock=wait=focus=glow=flash=0
    motion.set(0,0,0)
  }
  reset()
  function step(dt,state,opponent,partner,player,contacts,onHit,allowFire=true){
    if(!(dt>0))return false
    clock+=dt
    player.updateWorldMatrix(true,false)
    glow=Math.max(0,glow-dt)
    flash=Math.max(0,flash-dt)
    wait=Math.max(0,wait-dt)
    count=0
    for(const p of shots){
      if(p.age>=life)continue
      start.copy(p.point)
      p.age+=dt
      p.point.addScaledVector(p.dir,speed*dt).sub(state.motion)
      p.mesh.visible=false
      if(p.age>=life)continue
      // The start belongs to the previous player-centred frame and the
      // end to this one. probe handles rotation and torn-away panels.
      const hit=contacts.probe(start,p.point,before)
      trace.begin(state,start)
      if(trace.impact(ground,p.point,hit?.fraction)<=1){
        p.age=life
        continue
      }
      if(hit){
        p.age=life
        hits++
        spark.position.copy(hit)
        glow=.135
        if(onHit(hit)){
          for(const shot of shots){shot.mesh.visible=false;shot.age=life}
          count=0
          warning=muzzle.visible=spark.visible=false
          return true
        }
        continue
      }
      // Play the wake once, at the closest point of a genuine near miss.
      if(!p.heard&&start.dot(p.dir)<0&&p.point.dot(p.dir)>=0){
        p.heard=true
        const gap=p.point.length()
        if(gap<32)sound('graze',p.point.x*Math.cos(state.heading)-p.point.z*Math.sin(state.heading),gap)
      }
      count++
      const half=Math.min(7,p.age*speed*.5)
      p.mesh.visible=true
      p.mesh.position.copy(p.point).addScaledVector(p.dir,-half)
      p.mesh.scale.set(.085,.085,half)
      p.mesh.quaternion.setFromUnitVectors(axis,p.dir)
    }
    before.copy(player.matrixWorld).invert()

    // The rival must point at the player and keep a clear view. Roll out
    // of its sight during the warning to interrupt its run. After release
    // neither a lost target nor a change of heading moves a round.
    origin.set(1.46,opponent.plane?.115:.33,opponent.plane?-3.09:-3.45)
      .applyQuaternion(partner.quaternion).add(partner.position)
    forward.set(0,0,-1).applyQuaternion(partner.quaternion)
    const range=origin.length()
    const aligned=allowFire&&partner.visible&&range>=70&&range<=500&&
      forward.dot(origin)<-.978*range
    motion.lerp(wander.copy(state.motion).multiplyScalar(1/dt),1-Math.exp(-dt*3))
    if(!aligned){
      if(round)wait=2
      round=focus=0
    }else if(!wait){
      focus+=dt
      if(focus>=1.15+round*.115){
        // Drift and a lagging estimate of player motion give each round
        // its own trajectory. Only the mesh sweep can score a hit.
        wander.set(.012*Math.sin(2.6*fired+.71),.004*Math.sin(4.4*fired+1.3),0)
          .applyQuaternion(partner.quaternion)
        aim.copy(origin).normalize().multiplyScalar(-.76).addScaledVector(motion,1/speed)
          .normalize().add(wander).normalize()
        if(forward.dot(aim)>.96){
          const p=shots[round]
          p.age=0;p.heard=false
          p.point.copy(origin)
          sound('hostileGun',origin.x*Math.cos(state.heading)-origin.z*Math.sin(state.heading),range)
          p.dir.copy(aim)
          flash=.078
          count++
          fired++
        }
        if(++round===shots.length){
          wait=2.12+.27*Math.sin(clock)
          focus=round=0
        }
      }
    }
    warning=focus>.12||count>0
    muzzle.visible=flash>0&&partner.visible
    muzzle.position.copy(origin)
    muzzle.scale.setScalar(5.6*flash/.078)
    spark.visible=glow>0
    spark.scale.setScalar(4.1*glow/.135)
    return false
  }
  return {step,reset,get warning(){return warning},get fired(){return fired},
    get count(){return count},get hits(){return hits}}
}
