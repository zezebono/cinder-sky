// Keep the load-bearing structure together on impact. A few overstressed
// joints can tear while the rest buckles and ploughs along the slope.
import * as T from 'three'
import {buckle,bodyAnchor} from './buckle.js'
import {metalSurface,proxyScale} from './reimpact.js'
import {createScrape} from './scrape.js'
import {createSoil} from './soil.js'

const {clamp,smoothstep:fade}=T.MathUtils
const v=(...a)=>new T.Vector3(...a)
export const groundHold=8.8

export function createCrash(app,fx,loose,hold,scraps){
  const random=app.replayRandom?.('crash')??(()=>Math.random())
  const noise=k=>k*(2*random()-1)
  const toss=k=>v(noise(k),noise(k),noise(k))
  const {ground,scene,camera,site}=app
  const soil=createSoil(scene,camera,ground)
  const normal=(p)=>v(ground(p.x-2,p.z)-ground(p.x+2,p.z),4,
    ground(p.x,p.z-2)-ground(p.x,p.z+2)).normalize()
  const point=v(),eye=v()
  let latest=null
  const skid=createScrape(scene,camera,ground)
  const contactNormal=v(),slide=v(),ahead=v(),inverse=new T.Quaternion()
  const plate={restitution:.048,friction:.87,angular:1.38}
  // Frayed strips peel out along the track, mostly at grazing angles.
  function fragments(p,n,drift,q,size,start,count){
    const side=v().crossVectors(drift,n)
    if(side.lengthSq()<.01)side.set(1,0,0)
    side.normalize()
    for(let i=start;i<start+count;i++){
      const mesh=scraps[(i*5+3)%scraps.length]
      const dir=random()<.5?-1:1
      const at=p.clone().addScaledVector(side,dir*(.8+random()*1.12))
      at.y=Math.max(at.y,ground(at.x,at.z)+.18)
      const speed=drift.clone().projectOnPlane(n).multiplyScalar(.43+random()*.55)
        .addScaledVector(side,(3.2+random()*9)*size*dir)
        .addScaledVector(n,(1.1+random()*4.3)*size)
      const scale=.66+random()*.63,shard=mesh.clone()
      shard.scale.set(scale*.63,scale*.58,scale*1.22)
      shard.name='Ejected skin'
      loose(shard,at,q,mesh.half.clone().multiply(shard.scale),speed,toss(9),0,3.45,.63,plate)
    }
  }
  function wrapper(name){
    const group=new (T.ClippingGroup??T.Group)()
    group.name='Impact • '+name
    group.clippingPlanes=[new T.Plane(v(0,1,0),1e6)]
    return group
  }
  // Transfer the severed structure's measured linear and angular momentum
  // to Jolt. The mesh is already frozen in that body's local frame.
  function release(body,joint,frame,pose){
    const {field}=body
    const {position:pos,velocity:speed,spin,quaternion:q}=pose
    const group=wrapper(joint.name)
    group.add(frame)
    app.clipWreck?.(group)
    const half=joint.half??joint.link.part.half
    const index=field.next++
    const piece=hold(loose(group,pos,q,half.clone().multiplyScalar(proxyScale),
      speed,spin,index===2?.56:.19,33,.55,metalSurface),body.skin)
    Object.assign(piece,{field,index,half,label:joint.name,plane:group.clippingPlanes[0],offset:v()})
    fragments(pos,normal(pos),speed,q,.56,index*3,2)
  }
  function secondary(item,event){
    const {child,point,speed}=event
    if(item.struck&&ground(point.x,point.z)>0){
      soil.impact(point,event.velocity,event.normal,clamp(speed*.006,.08,.31))
    }
    item.still=0
    if(!child)return
    // A secondary tear also creates a new lip on the retained piece.
    if(item.plane)app.clipWreck?.(item.node)
    const {h,half,label,scars}=child,{field}=item
    const group=wrapper(label)
    group.name='Reimpact • '+label
    group.add(child.node)
    app.clipWreck?.(group)
    const share=h.mass/(h.mass+item.h.mass)
    const burn=item.burn*share
    item.burn-=burn
    const piece=hold(loose(group,h.position,h.quaternion,half,h.velocity,h.spin,
      burn,item.life,.55,{handle:h,parent:item}),item)
    Object.assign(piece,{field,index:field?field.next++:0,half,label,scars,age:item.age,rest:item.rest,
      struck:true,still:0,plane:group.clippingPlanes[0],offset:v(),generation:(item.generation??0)+1})
  }
  function breakUp(item,n,drift){
    const {h,skin,links,inbound}=item,q=h.quaternion
    const size=clamp(.55+.0022*inbound.length()+.0029*Math.max(0,-inbound.dot(n)),.73,1.23)
    if(!item.contact){
      // Shoreline transition from the lake's Jolt collision layer.
      const point=h.position.clone()
      point.y=ground(point.x,point.z)
      const local=point.clone().sub(h.position).applyQuaternion(q.clone().invert())
      item.contact={panel:'body',point,normal:n,local,velocity:inbound.clone()}
    }
    const origin=item.contact.point
    const field={primary:null,target:h.position.clone(),next:2}
    latest=field
    item.field=field
    item.life=Math.max(item.life,item.age+groundHold+1)
    site?.strike(field,origin,drift,size)
    soil.impact(origin,inbound,n,size)
    fx.burst(origin.clone().addScaledVector(n,1.2),5.48*size,'ground',drift.clone().multiplyScalar(.43))
    if(!links.size)return
    fragments(origin,n,drift,q,size,0,4)
    const group=wrapper('body')
    // The distributed masses now own the pose. Do not apply a second
    // ground impulse from a rigid bounding box underneath the same skin.
    const truss={position:h.position.clone(),quaternion:q.clone(),spin:h.spin.clone(),
      velocity:inbound.clone(),landed:true,water:false,remove(){}}
    const core=hold(loose(group,h.position,q,null,inbound,h.spin,1,Infinity,.67,{truss}),skin)
    const {update,report,body,flush}=buckle(group,item,ground,release,app)
    Object.assign(core,{field,skin,body,bonds:update,flush,remainder:item.remainder??0,index:0,
      plane:group.clippingPlanes[0],core:true,heavy:true,struck:true,still:0,floor:n,
      half:v(2.48,.99,6.48),offset:v(item.plan.sign*.53,0,1.84),
      vent:v(-item.plan.sign*1.19,.14,-2.43),ventId:{}})
    field.primary=core
    links.clear()
    return report
  }
  function touch(item){
    const {h,inbound}=item
    const p=h.position
    if(item.life<=5||ground(p.x,p.z)<=0)return
    const n=normal(p),force=-n.dot(inbound)
    if(force>3||item.core){
      soil.impact(p,inbound,n,item.core?.24:item.heavy?.26:clamp(force*.004,.14,.25))
    }
    // This also handles hot pieces torn off well before the main crash.
    if(!item.field&&item.burn>.29)fx.burst(p,1.55,'ground')
    item.floor=n
    item.still=0
  }
  function clip(item,zero){
    const p=item.h.position,y=ground(p.x,p.z)
    point.copy(p).sub(zero)
    point.y=Math.max(0,y)-zero.y-.12
    item.plane.setFromNormalAndCoplanarPoint(item.floor??normal(p),point)
  }
  function ignite(item,offset,rise,dt,intensity,id,index){
    const {body,h}=item
    if(!body||!bodyAnchor(body,offset,point)){
      if(offset)point.copy(offset).applyQuaternion(h.quaternion).add(h.position)
      else point.copy(h.position)
    }
    // A rolling fuselage can straddle the shore. Test each leak separately.
    const floor=ground(point.x,point.z)
    if(floor<=0)return false
    point.y=Math.max(floor+.32,point.y+rise)
    // Fire and spill share the same flicker. Reflected light falls off
    // with the gap as a hot panel bounces away from the hillside.
    const power=fx.fire(point,dt,intensity,id,item)??0
    if(item.field){
      const gap=Math.max(0,point.y-floor-1.25)
      site?.glow(item.field,index,point,power/(1+.22*gap*gap),item.rest)
    }
    return true
  }
  function settle(item,dt,zero){
    const {h}=item,p=h.position
    const y=ground(p.x,p.z)
    if(y<=0&&p.y<1.2){
      h.water=true
      return
    }
    if(!item.sleeping){
      if(!item.floor||!item.last||item.last.distanceToSquared(p)>.64){
        item.floor=normal(p)
        item.last=p.clone()
      }
      item.still=h.velocity.lengthSq()+h.spin.lengthSq()<.09?item.still+dt:0
      // Keep the final non-penetrating pose without retaining terrain tiles
      // or a rigid body for every cold shell on the map.
      if(item.still>.6){
        h.remove()
        item.sleeping=true
      }
    }
    if(item.plane){
      site?.project(item,y)
      clip(item,zero)
    }
    if(item.field&&!item.sleeping&&h.velocity.lengthSq()>2.56){
      const up=contactNormal.copy(item.floor).applyQuaternion(inverse.copy(h.quaternion).invert())
      const extent=(Math.abs(up.x)*item.half.x+Math.abs(up.y)*item.half.y+Math.abs(up.z)*item.half.z)*(item.core?.74:proxyScale)
      const clearance=(p.y-y)*item.floor.y-extent
      if(item.core?h.patch:clearance<.29){
        const velocity=slide.copy(h.velocity).projectOnPlane(item.floor)
        if(item.core)point.copy(h.patch)
        else point.copy(p).addScaledVector(ahead.copy(velocity).normalize(),.35)
        point.y=ground(point.x,point.z)
        if(point.y>0){
          skid.drag(point,velocity,item.floor,item.core?1:.53,dt)
          if(item.core&&velocity.lengthSq()>12&&(!item.scuff||item.scuff.distanceToSquared(point)>1.6)){
            soil.scuff(point,velocity,item.floor)
            item.scuff??=v()
            item.scuff.copy(point)
          }
        }
      }
    }
    if(!item.burn||eye.distanceToSquared(p)>4300**2)return 0
    const life=item.rest
    const ramp=fade(life,0,.31)
    const intensity=item.burn*(.45+.55*ramp)*(1-.64*fade(life,17,63))
    let fires=ignite(item,item.offset,item.core?.57:.29,dt,intensity,item,item.index)?1:0
    if(item.vent&&life>.21){
      const flare=intensity*fade(life,.21,.76)*(.64+.055*Math.cos(life*3.1))
      if(ignite(item,item.vent,.26,dt,flare,item.ventId,1))fires++
    }
    return fires
  }
  function begin(dt,player,watch,subject){
    site?.step(dt)
    if(watch&&subject)eye.copy(subject.h.position)
    else eye.set(player.east,player.altitude,player.south).add(camera.position)
  }
  // Choose a lateral view of the smoke, with a low, clear line of sight
  // across the slope. Choose once at contact so the camera never hunts.
  function bearing(p,start,sign){
    let best=Infinity,turn=0
    for(let j=-17;j<=17;j++){
      const offset=j*.148,angle=start+offset
      const x=Math.sin(angle),z=Math.cos(angle)
      let ridge=-1
      for(let r=6;r<=48;r+=6)ridge=Math.max(ridge,(ground(p.x+x*r,p.z+z*r)-p.y)/r)
      const wind=x*.955+z*.297
      const score=Math.max(0,ridge+.19)*4.9+Math.max(0,wind)*1.82+
        Math.abs(wind)*.49+Math.abs(offset)*.42+(sign*j<0?.13:0)
      if(score<best){best=score;turn=offset}
    }
    return turn
  }
  function clear(){skid.clear();soil.clear();site?.clear();latest=null}
  return {begin,breakUp,secondary,touch,clip,settle,clear,normal,bearing,step(dt,player){soil.step(dt,player);skid.step(dt,player);site?.finish()},
    retired:item=>item.field&&item.field!==latest&&!item.links&&item.rest>13}
}
