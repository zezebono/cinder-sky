// Physics uses world coordinates. All render objects are relative to the
// player's moving origin, including when the camera follows the debris.
import * as T from 'three'
import {createAirContact} from './airContact.js'
import {createAirDamage} from './airDamage.js'
import {punctureSample} from './puncture.js'
import {takeHit} from './integrity.js'
import {engineTrails} from './engines.js'
import {disposeCreases,prepareEdits} from './buckle.js'
import {proxyScale,reimpact} from './reimpact.js'
import {createCrash,groundHold} from './crash.js'
import {createSpray} from './spray.js'
import {createAsh} from './ash.js'
import {fracture,damageArt,makeScraps} from './rupture.js'
import {fragments} from './fragments.js'

const v=(...a)=>new T.Vector3(...a)
const world=s=>v(s.east,s.altitude,s.south)
function velocity(s){
  const yaw=s.heading+s.slip,flat=Math.cos(s.pathAngle)
  return v(-Math.sin(yaw)*flat,Math.sin(s.pathAngle),-Math.cos(yaw)*flat).multiplyScalar(s.speed)
}
function glass(){
  const paint=new T.MeshStandardMaterial({color:0x918779,metalness:.68,roughness:.21,side:T.DoubleSide})
  return fragments.map(arr=>arr.map(vertices=>{
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
    g.computeVertexNormals()
    g.computeBoundingBox()
    const mesh=new T.Mesh(g,paint)
    mesh.half=g.boundingBox.getSize(v()).multiplyScalar(.32)
    return mesh
  }))
}

// Cut away the fractured upper sheet on wreck copies only. Keep the
// lower lip, bonded sides and the intact airframe's index data in place.
const brokenGlass=new WeakMap()
function tornPart(part,glass){
  const clone=part.clone()
  if(!glass)return clone
  for(const mesh of clone.children){
    if(mesh.name.replaceAll('_',' ')!=='Crown glass')continue
    const source=mesh.geometry
    if(!brokenGlass.has(source)){
      const p=source.attributes.position,indices=source.index.array
      const mid=(source.boundingBox.min.z+source.boundingBox.max.z)*.5
      const keep=[]
      for(let i=0;i<indices.length;i+=3){
        const a=indices[i],b=indices[i+1],c=indices[i+2]
        const x=(p.getX(a)+p.getX(b)+p.getX(c))/3
        const z=(p.getZ(a)+p.getZ(b)+p.getZ(c))/3-mid
        if((x/.42)**2+(z/.94)**2>1+.13*Math.sin(z*48+x*62))keep.push(a,b,c)
      }
      const geometry=new T.BufferGeometry()
      for(const name in source.attributes)geometry.setAttribute(name,source.attributes[name])
      geometry.setIndex(keep)
      brokenGlass.set(source,geometry)
    }
    mesh.geometry=brokenGlass.get(source)
  }
  return clone
}


const clamp=T.MathUtils.clamp,fade=T.MathUtils.smoothstep
const forward=v(0,0,-1)
const toWorld=(p,q,x)=>x.clone().applyQuaternion(q).add(p)
function hold(item,skin){
  item.coat=skin.coat
  item.coat.refs++
  return item
}

export async function createWreck(app,sound){
  const random=app.replayRandom?.('wreck')??(()=>Math.random())
  const jitter=k=>(random()*2-1)*k
  const toss=k=>v(jitter(k),jitter(k),jitter(k))
  const {createFall}=await import('./fall.js')
  const physics=await createFall(),art=damageArt(app),air=createAirDamage()
  const {camera,scene,ground,craft}=app
  const spray=createSpray(scene,camera,ground),wash=app.wash
  const waterline=new T.Plane(v(0,1,0),0)
  const firstEffect=scene.children.length
  const fx=createAsh(scene,camera,ground,app.lighting,app.terrainDepth),chips=glass(),scraps=makeScraps(),pieces=new Set()
  const engineSmoke=engineTrails(fx)
  const edits=new Map()
  // A single displayed frame can span several simulation ticks. Paint
  // fresh damage first, then spend one preparation budget per frame.
  // An immediate crash still binds the surviving surface synchronously.
  let editsPaused=false
  function resumeEdits(){editsPaused=false}
  function deferEdits(){
    if(!app.beforeDraw)return
    editsPaused=true
    app.beforeDraw.add(resumeEdits)
  }
  const zero=v(),a=v(),b=v(),c=v(),path=new T.Line3()
  const crash=createCrash(app,fx,loose,hold,scraps)
  // Use the actual buffers and materials, without firing an emitter,
  // moving the camera, or consuming the simulation's random stream.
  if(app.prepareMaterials){
    const lips=new T.Group()
    const rim=punctureSample(),pilotRim=rim.clone()
    pilotRim.receiveShadow=pilotRim.castShadow=true
    rim.frustumCulled=pilotRim.frustumCulled=false
    // The cut edge survives a crash and gets the same clip plane as its panel.
    lips.add(rim.clone())
    app.clipWreck?.(lips)
    lips.add(rim,pilotRim)
    app.prepareMaterials(lips,true)
    const group=new T.Group()
    for(const mesh of [...scene.children.slice(firstEffect),scraps[0]]){
      if(!mesh.isMesh)continue
      const sample=new T.Mesh(mesh.geometry,mesh.material)
      sample.frustumCulled=false
      group.add(sample)
    }
    app.prepareMaterials(group)
  }
  const stats={fires:0,landings:0,surface:'none',released:0,bumps:0,separated:0,zone:'none',recontacts:[],airHits:[]}
  let subject=null,cooldown=0
  function remove(item){
    if(item.flush)app.beforeDraw?.delete(item.flush)
    item.h.remove()
    item.node.removeFromParent()
    disposeCreases(item.node)
    pieces.delete(item)
    if(item.coat)item.coat.refs--
    if(item===subject)subject=null
  }
  function clear(){
    edits.clear()
    app.beforeDraw?.delete(resumeEdits)
    editsPaused=false
    for(const item of pieces)remove(item)
    physics.clear()
    fx.clear()
    crash.clear()
    spray.clear()
    wash?.clear()
    art.clear()
    air.clear()
    stats.fires=stats.landings=stats.released=stats.bumps=stats.separated=cooldown=0
    stats.structure=null
    stats.recontacts.length=0
    stats.airHits.length=0
    stats.surface=stats.zone='none'
  }
  function repair(shell){
    edits.delete(shell)
    art.repair(shell)
    air.repair(shell)
    stats.airHits.length=0
  }
  function loose(node,p,q,half,speed,spin,burn=0,life=17,drag=.16,surface){
    if(pieces.size>=60){
      // Small shavings expire first, even when two bursts overlap.
      let victim,lowest=Infinity
      for(const part of pieces){
        if(part===subject||part===surface?.parent)continue
        const cost=part.life<5?0:part.links?4:part.core?3:part.burn>.29?2:1
        if(cost<lowest){victim=part;lowest=cost}
        if(!lowest)break
      }
      remove(victim)
    }
    const h=surface?.handle??surface?.truss??physics.add(p,q,half,speed,spin,drag,surface?.angular??(life<5?.29:.18),surface)
    node.userData.wreckage=true
    scene.add(node)
    node.visible=true
    const item={node,h,age:0,life,burn,rest:0,previous:p.clone(),inbound:speed.clone()}
    pieces.add(item)
    stats.released++
    return item
  }
  function scatter(at,q,speed,total,force,source=scraps){
    for(let i=0;i<total;i++){
      const base=source[i%source.length]
      const radial=v(jitter(1),jitter(1),jitter(1)).normalize().applyQuaternion(q)
      const pos=at.clone().addScaledVector(radial,.21+i*.045)
      const vel=speed.clone().addScaledVector(radial,force*(.25+random()))
      loose(base.clone(),pos,q,base.half,vel,toss(11),0,1.45+random()*2.1,.31+random()*.51)
    }
  }
  function panel(part,node,p,q,speed,spin,skin,k,scorched){
    const offset=node.position.clone().applyQuaternion(q)
    const outward=offset.clone().normalize()
    const kick=outward.multiplyScalar(5.6*k).add(toss(3*k))
    const half=part.half.clone().multiplyScalar(proxyScale).clampScalar(.068,3)
    const pose=q.clone().multiply(node.quaternion)
    const linear=speed.clone().add(spin.clone().cross(offset)).add(kick)
    const angular=spin.clone().add(toss(2.8*k))
    const drag=/^(flap|tip|fin|tail)/.test(part.name)?.29:.15
    skin.solo(node)
    const item=loose(node,offset.add(p),pose,half,linear,angular,scorched,Math.max(17,10+p.y*drag/9),drag,{track:true})
    Object.assign(item,{label:part.name,half:part.half.clone()})
    stats.separated++
    return hold(item,skin)
  }
  function work(shell,s,hit,plan){
    art.repair(shell)
    if(!hit.direction||!hit.normal||!hit.weapon||!hit.panel)return
    art.prepare(shell,s.plane)
    const damage=air.strike(shell,hit,plan,s.speed)
    if(damage)stats.airHits.push(damage.record)
    return damage
  }
  function eject(damage,p,q,speed,spin,skin){
    if(!damage?.fragment)return
    const {fragment,record,push}=damage
    const {frame,offset,half,axis}=fragment
    skin.apply(frame)
    const missile=record.weapon==='missile'
    // Include the original rotational motion at the fragment centre.
    // An off-centre blow imparts a turning moment as well as translation.
    const arm=offset.clone().applyQuaternion(q)
    const kick=push.clone().multiplyScalar(missile?11:5).addScaledVector(axis,missile?8:4)
    const moment=record.at.clone().sub(offset).cross(kick)
      .multiplyScalar(.86/Math.max(1,half.lengthSq())).clampLength(0,7).applyQuaternion(q)
    const drift=spin.clone().cross(arm).add(speed).add(kick.applyQuaternion(q))
    const hot=missile?.55:.21
    const piece=hold(loose(frame,arm.add(p),q,half.clone().multiplyScalar(proxyScale),drift,
      moment.add(spin),hot,Math.max(24,15+p.y*.03),.19,{track:true}),skin)
    Object.assign(piece,{airSkin:true,label:record.panel,half})
    stats.separated++
  }
  // Cut once, then use that very fracture (including any detached panel)
  // to decide whether the survivor keeps flying or transfers to Jolt.
  function hitAircraft(shell,s,local,point){
    const plan=fracture(shell,s.plane,local)
    const damage=work(shell,s,local,plan)
    const down=takeHit(s,local,damage?.record)
    if(down)destroy(shell,s,local,point,plan,damage)
    else shed(shell,s,local,point,plan,damage)
    return down
  }
  function shed(shell,s,local,point,plan=fracture(shell,s.plane,local),damage=work(shell,s,local,plan)){
    const p=world(s),q=shell.quaternion,speed=velocity(s)
    stats.zone=plan.zone
    if(damage){
      const skin=art.wound(shell,s,local,plan)
      edits.set(shell,prepareEdits(shell,s.plane))
      deferEdits()
      eject(damage,p,q,speed,v(),skin)
      const kick=damage.push.clone().applyQuaternion(q)
      scatter(point,q,speed.clone().addScaledVector(kick,6),damage.fragment?5:3,8)
      s.wound=local.clone()
      fx.burst(point,local.weapon==='missile'?3.38:1.29,'air',speed.clone().multiplyScalar(.25))
      return
    }
    const options=shell.children.filter(part=>part.visible&&/^(tip|flap|fin|tail)/.test(part.name))
    const cost=part=>part.name===local.panel?-1:part.box.distanceToPoint(local)
    options.sort((a,b)=>cost(a)-cost(b))
    // A centre strike scores the local skin. Do not remove a distant
    // wingtip just because it is the nearest detachable control surface.
    const part=options[0],separate=part&&cost(part)<.87+s.damage*.8
    if(separate){
      part.visible=false
      s.damageSide=Math.sign(part.position.x)
    }
    const skin=art.wound(shell,s,local,plan)
    if(separate){
      const clone=part.clone()
      skin.apply(clone)
      panel(part,clone,p,q,speed,v(),skin,.62,0)
    }
    if(shell.getObjectByName('Monocoque'))scatter(point,q,speed,separate?5:3,10)
    s.wound=local.clone()
    fx.burst(point,1.64,'air',speed.clone().multiplyScalar(.25))
  }
  function destroy(shell,s,local,point,plan=fracture(shell,s.plane,local),damage=work(shell,s,local,plan)){
    edits.delete(shell)
    const impact=s.impact
    const p=world(s),q=impact?.orientation??shell.quaternion,speed=impact?.inbound??velocity(s)
    const skin=art.acquire(shell,s.plane,local,plan,1,s.wound)
    // The lake pass has its own depth buffer. Keep the original visible
    // above the surface and clip the submerged portion of every panel.
    const core=new (T.ClippingGroup??T.Group)(),links=new Map()
    core.clippingPlanes=[waterline]
    core.name='Failing airframe'
    for(const part of shell.children){
      if(!part.visible)continue
      const node=tornPart(part,plan.canopy&&!damage)
      skin.apply(node)
      skin.expose(node)
      core.add(node)
      links.set(part.name,{part,node,airBounds:part.userData.airBounds})
    }
    air.repair(shell,true)
    const {sign,anchor,zone,canopy}=plan
    const roll=-sign*(zone==='wing'?1.14:.76)
    const spin=v(-.26+clamp(local.z*.024,-.15,.15),sign*.18,roll)
    if(damage)spin.addScaledVector(local.clone().cross(damage.push),local.weapon==='missile'?.079:.036)
    spin.applyQuaternion(q)
    if(impact)spin.copy(impact.spin??v())
    const momentum=impact?speed.clone():speed.clone().add(v(jitter(3),-10,jitter(3)))
    if(damage)momentum.addScaledVector(damage.push.clone().applyQuaternion(q),local.weapon==='missile'?3.7:1.2)
    const length=damage?.fragment&&/^(body|bow)/.test(local.panel)?clamp(Math.abs(damage.record.cut[2])*.84,.42,5.08):5.08
    subject=hold(loose(core,p,q,v(1.31,.77,length),momentum,spin,.91,Math.max(33,19+p.y*.011),.096),skin)
    const lip=anchor.clone().add(zone==='aft'?v(.62*sign,.24,-.98):v(-.25*sign,.19,1.31))
    stats.structure=null
    Object.assign(subject,{probe:impact?null:createAirContact(links,ground),skin,links,plan,jet:s.plane,hit:local.clone(),yaw:s.heading,
      exhaust:anchor.clone(),lip,load:0,ignition:0,airSkin:!!damage})
    stats.surface='air'
    stats.zone=zone
    stats.separated=0
    // A flying aircraft already touched the terrain. Transfer that exact
    // contact to strike() without an airborne hit or a second Jolt bounce.
    if(impact){
      const h=subject.h
      h.remove()
      h.landed=true
      h.water=impact.water
      if(h.water){h.entry=p.clone();h.position.y=0}
      if(impact.point)subject.contact=impact
      return
    }
    eject(damage,p,q,momentum,spin,skin)
    if(damage?.fragment)subject.peeled=0
    scatter(point,q,speed,13,22)
    if(canopy){
      const hood=toWorld(p,q,v(0,s.plane?1.1:1.4,s.plane?-6.65:-5.53))
      scatter(hood,q,speed,chips[s.plane].length,15,chips[s.plane])
    }
    fx.burst(point,6.37,'air',speed.clone().multiplyScalar(.38))
  }
  function release(item,link){
    const {skin,h,links,plan}=item
    const {part,node}=link
    const hot=/^(wing|rear)/.test(part.name)
    panel(part,node,h.position,h.quaternion,h.velocity,h.spin,skin,1,hot?.47:.08)
    links.delete(part.name)
    skin.lost.add(part.name)
    for(const kept of links.values())skin.expose(kept.node)
    if(hot){
      item.ignition=item.age
      item.peeled=0
      const at=toWorld(h.position,h.quaternion,plan.anchor)
      fx.burst(at,3.18,'air',h.velocity.clone().multiplyScalar(.32))
      scatter(at,h.quaternion,h.velocity,3,16)
    }
  }
  // After the spar gives way, peel a few thin strips off the moving
  // seam as the slipstream works inwards. Inherit rotation at that point.
  const peeling=[.17,.32,.58,.93]
  function peel(item){
    const {h,plan}=item
    while(item.peeled<peeling.length&&item.age-item.ignition>=peeling[item.peeled]){
      const i=item.peeled++,sign=plan.sign,q=h.quaternion
      const rail=plan.anchor.clone().lerp(item.lip,(i+.5)/peeling.length)
      const at=rail.applyQuaternion(q)
      const base=scraps[(i*3+6)%scraps.length]
      const pull=v(sign*(4+jitter(2)),(i%2?-1:1)*(2+jitter(1)),3+jitter(2)).applyQuaternion(q)
      const speed=h.spin.clone().cross(at).add(h.velocity).add(pull)
      const spin=v(4+jitter(4),jitter(6),sign*(8+jitter(4))).applyQuaternion(q).add(h.spin)
      loose(base.clone(),at.add(h.position),q,base.half,speed,spin,0,2.3,.76)
    }
  }
  // The rotating shell stays a Jolt rigid body. A restoring moment turns its
  // nose towards its falling path while the uneven lift induces a roll.
  function strain(item,dt){
    const {h,links,plan}=item
    const slip=a.copy(h.velocity).normalize()
    const nose=b.copy(forward).applyQuaternion(h.quaternion)
    const pressure=clamp(h.velocity.lengthSq()/42000,.12,1.8)
    const alignment=clamp(slip.dot(nose),-1,1)
    const wind=c.crossVectors(nose,slip)
    const roll=h.spin.dot(nose)
    const target=plan.sign*(.36+pressure*.69+Math.min(.97,item.load*.29))
    const accel=wind.multiplyScalar(2.4+pressure).addScaledVector(nose,
      (target-roll)*.76+.27*Math.sin(2.46*item.age))
    const next=h.spin.clone().multiplyScalar(Math.exp(-dt*.39)).addScaledVector(accel,dt)
    h.turn(next.clampLength(0,3.4))
    item.load+=dt*(.46+.57*pressure+.48*(1-alignment)+.15*Math.abs(roll))
    for(const weak of plan.loading){
      const link=links.get(weak.part.name)
      if(!link)continue
      // Bend around the attachment before the last connection breaks.
      const id=weak.part.name,center=weak.part.position
      const span=weak.part.half.x
      const fin=id.startsWith('fin'),rear=id.startsWith('rear'),flap=id.startsWith('flap')
      const side=id.at(-1)
      if(id.startsWith('wing')&&links.has('tip'+side))continue
      if(id.startsWith('tip')&&links.has('flap'+side))continue
      if(rear&&(links.has('fin'+side)||links.has('tail'+side)))continue
      const pivot=fin?v(0,-weak.part.half.y,0):rear||flap?v(0,0,-weak.part.half.z):
        v(-Math.sign(center.x)*span,0,0)
      const bend=fade(item.load/weak.strength,.5,1)
      if(!bend)continue
      const axis=rear||flap?'x':'z'
      link.node.rotation[axis]=bend*(axis==='x'?.39:.37*Math.sign(center.x))
      link.node.position.copy(center).add(pivot).sub(pivot.applyQuaternion(link.node.quaternion))
      if(item.load>=weak.strength)release(item,link)
    }
    if(item.peeled!==undefined&&item.peeled<peeling.length)peel(item)
  }
  function strike(item,watch){
    const {h,links,inbound}=item,{position:p,quaternion:q,water}=h
    stats.landings++
    if(!links){
      if(!water)crash.touch(item)
      else if(item.life>5){
        const size=item.burn>.29?.32:.18
        spray.impact(p,inbound,size)
        wash?.impact(p,inbound,size)
      }
      return
    }
    item.probe=null
    item.node.visible=false
    h.remove()
    if(item===subject)stats.surface=water?'water':'ground'
    // Project the last incoming velocity on the slope. Broken sections
    // skid across the ground instead of shooting straight up on contact.
    const slope=water?v(0,1,0):item.contact?.normal??crash.normal(p)
    const drift=inbound.clone().projectOnPlane(slope).multiplyScalar(.38).clampLength(0,58)
    item.drift=drift
    if(water){
      // Put the first splash under the leading, low end of the hull, then
      // carry the partially submerged body onwards through the spray.
      const lead=forward.clone().applyQuaternion(q)
      lead.multiplyScalar(clamp(-lead.y*9.4,-4.3,5.8))
      const entry=p.clone().add(lead).setY(0)
      if(ground(entry.x,entry.z)>0)entry.copy(p)
      const size=clamp(.58+inbound.length()*.00225+Math.abs(inbound.y)*.00186,.78,1.13)
      item.entry=entry
      spray.impact(entry,inbound,size)
      wash?.impact(entry,inbound,size)
      if(item.lastFlame)fx.quench(item.lastFlame,entry,drift)
    }else{
      const report=crash.breakUp(item,slope,drift)
      if(item===subject)stats.structure=report
    }
    sound(water?'splash':'impact')
    if(!water&&watch&&item===subject)sound('ground')
  }
  function follow(item,player,dt){
    const t=item.age,field=item.field
    const p=field?.target??item.h.position
    const sign=item.plan.sign
    const start=item.yaw+sign*(1.08+Math.min(1.53,(field?t-item.rest:t)*.193))
    // Look ahead for terrain when choosing a side. Swing clear of the
    // uphill wall before contact, keeping the impact point in frame.
    if(!field&&!item.h.landed&&item.turn==null&&t>.58){
      for(let j=1;j<=10;j++){
        const seconds=.13*j
        const test=c.copy(p).addScaledVector(item.h.velocity,seconds)
        test.y-=4.9*seconds*seconds
        const floor=ground(test.x,test.z)
        if(test.y>floor+3||floor<=0)continue
        test.y=floor
        item.turn=crash.bearing(test,start+sign*seconds*.193,sign)
        break
      }
    }
    const land=field||item.turn!=null
    item.approach=clamp((item.approach??0)+(land?dt:-dt),0,1.49)
    const blend=fade(item.approach,0,1.49)
    let angle=start+(item.turn??0)*blend
    if(field){
      field.turn??=crash.bearing(p,start+(item.turn??0),sign)
      angle+=field.turn*fade(item.rest,.1,6.8)+sign*.031*item.rest
    }
    const rise=fade(t,.25,2.7)
    const close=1-fade(p.y-Math.max(0,ground(p.x,p.z)),0,135)
    const splash=item.h.water
    const widening=splash?1-Math.exp(-.68*item.rest):0
    const push=field?fade(item.rest,1.3,6.8):0
    const range=25+rise*12+(splash?18*widening:3*fade(item.rest,0,1.2)-16*push-13*blend)+close*20+3.4*(1-fade(t,0,.62))
    const height=9+9*rise+close*12+(field?4*fade(item.rest,0,1.1)-16*push:item.rest*5)-3*blend
    const eye=a.set(Math.sin(angle)*range,height,Math.cos(angle)*range).add(p)
    eye.y=Math.max(eye.y,ground(eye.x,eye.z)+(field?12:8))
    if(field){
      for(let i=1;i<=10;i++){
        const k=i/11
        const check=c.lerpVectors(p,eye,k)
        eye.y=Math.max(eye.y,p.y+(ground(check.x,check.z)+2.8*k-p.y)/k)
      }
    }
    camera.position.copy(eye).sub(zero)
    camera.up.set(0,1,0)
    const aim=b.copy(p).sub(zero)
    if(splash){
      aim.lerp(c.copy(item.entry).sub(zero),fade(item.rest,0,.22))
      aim.addScaledVector(item.drift,.16*(1-Math.exp(-item.rest*2.6)))
      aim.y+=4.45*fade(item.rest,0,.61)*(1-fade(item.rest,1.12,3.28))
    }else if(field)aim.y+=1.54*fade(item.rest,0,.68)-1.18*push
    else aim.addScaledVector(c.copy(item.hit).applyQuaternion(item.h.quaternion),.31*(1-rise))
    aim.y+=1.31+close*2.3
    camera.lookAt(aim)
    camera.fov=34+rise*6
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    craft.visible=false
    player.watching=true
    player.ruin={age:item.age,speed:item.h.velocity.length(),spin:item.h.spin.length(),
      landed:!!item.h.landed,water:!!item.h.water,distance:Math.hypot(range,height),jet:item.jet}
  }
  function smoke(s,q,dt){
    if(!s?.damage||s.integrity?.down||engineSmoke(s,q,dt))return
    if(s.wound)a.copy(s.wound)
    else a.set((s.plane?4.88:4.47)*s.damageSide,.05,3.63)
    a.applyQuaternion(q)
    a.x+=s.east;a.y+=s.altitude;a.z+=s.south
    fx.trail(a,dt,.12+s.damage*.44,s)
  }
  function advance(dt){
    if(!pieces.size)return
    for(const item of pieces){
      if(!item.h.landed){
        item.inbound.copy(item.h.velocity)
        if(item.links){
          strain(item,dt)
          item.probe.save(item.h)
        }
      }
      item.age+=dt
    }
    physics.step(dt,ground)
    // Consume resolved contacts outside the locked Jolt callback. Refit
    // before the next physics step, including on frames without a draw.
    for(const item of pieces){
      if(!item.h.impacts?.length)continue
      const event=reimpact(item,physics)
      if(!event)continue
      crash.secondary(item,event)
      const {label,speed,depth,edges,point}=event
      stats.recontacts.push({label,speed,depth,edges,point:point.toArray(),
        generation:item.generation??0,age:item.age,groundRelease:!!item.field})
    }
    for(const item of pieces){
      if(!item.probe||item.struck)continue
      if(item.contact){item.remainder+=dt;continue}
      const contact=item.probe.sweep(item.h)
      if(contact){
        item.contact=contact
        item.remainder=dt*(1-contact.fraction)
        item.inbound.copy(item.h.velocity)
      }
    }
  }
  function step(dt,player,rival,partner,watch,advanced=false,ended=false){
    if(!advanced)advance(dt)
    art.step(dt)
    zero.set(player.east,player.altitude,player.south)
    waterline.constant=zero.y
    crash.begin(dt,player,watch,subject)
    stats.fires=0
    cooldown=Math.max(0,cooldown-dt)
    for(const item of pieces){
      const {node,h}=item
      if(item.plane&&!h.landed)crash.clip(item,zero)
      if(item.bonds&&!h.water){
        item.bonds(item,item.remainder??dt)
        item.remainder=null
      }
      if(h.landed){
        if(!item.struck){item.struck=true;strike(item,watch)}
        item.rest+=dt
        if(!item.links&&!h.water&&item.life>5){
          stats.fires+=crash.settle(item,dt,zero)||0
        }
        if(item.links&&item.field){
          const {primary,target}=item.field
          const lead=primary?.h.position??h.position
          target.lerp(lead,1-Math.exp(-dt*8.8))
          target.y=Math.max(target.y,ground(target.x,target.z)+.6)
        }
      }
      const holdTime=item.links?(h.water?4.92:groundHold):item.field?Infinity:3.65
      if(item.age>=item.life||item.rest>holdTime||crash.retired(item)||(h.water&&!item.links)){
        remove(item)
        continue
      }
      node.position.copy(h.position).sub(zero)
      node.quaternion.copy(h.quaternion)
      if(h.water&&item.links&&item.rest<.47){
        const t=item.rest
        node.position.copy(h.entry).sub(zero).addScaledVector(item.inbound,.103*(1-Math.exp(-t/.103)))
        node.position.y-=t*(17+15*t)
        const axis=a.copy(h.spin)
        const w=axis.length()
        if(w>.001)node.rotateOnWorldAxis(axis.normalize(),.15*w*(1-Math.exp(-t/.15)))
      }
      // Relative swept path prevents skipping a passing fragment on a slow frame.
      if(!ended&&!cooldown&&!h.landed&&item.life>5&&!player.integrity?.down&&(!item.airSkin||item.age>.65)){
        path.start.subVectors(item.previous,zero)
        for(let i=0;i<player.stepCount;i++)path.start.add(player.steps[i].motion)
        path.end.copy(node.position)
        path.closestPointToPoint(b.set(0,0,0),true,a)
        if(a.lengthSq()<(item.links?14:5)){
          const hit=a.clone().applyQuaternion(craft.quaternion.clone().invert())
          hit.weapon='debris'
          hit.force=Math.min(.31,.2+h.velocity.length()*.00045)
          takeHit(player,hit)
          player.wound=hit
          cooldown=1.2
          stats.bumps++
          fx.burst(a.add(zero),2,'air')
          if(!player.integrity?.down){
            const mark=player.integrity?.hits?.at(-1)
            sound('hit',hit.x,0,{own:true,weapon:'debris',zone:mark?.region??'body',severity:mark?.severity??.3})
          }
        }
      }
      item.previous.copy(h.position)
    }
    if(watch&&subject)follow(subject,player,dt)
    if(rival&&partner?.visible)smoke(rival,partner.quaternion,dt)
    if(!player.watching&&!player.integrity?.down)smoke(player,craft.quaternion,dt)
    // Mountains are rendered into a separate background pass. Discard
    // distant debris behind ridges in the same frame as the camera change.
    const eye=a.copy(zero).add(camera.position)
    for(const item of pieces){
      const {node,h}=item
      node.visible=!(item.links&&h.landed&&(!h.water||item.rest>=.47))
      if(!node.visible)continue
      const n=Math.min(64,Math.ceil(eye.distanceTo(h.position)/23))
      for(let j=1;j<n;j++){
        b.lerpVectors(eye,h.position,j/n)
        if(ground(b.x,b.z)>b.y+1){node.visible=false;break}
      }
    }
    for(const item of pieces){
      const {h,node,links,age,burn}=item
      if(links)item.coat.layer?.cool((1-.45*fade(age,0,5))*(.9+.1*Math.sin(age*17)))
      if(item.links&&item.field)item.coat.layer?.scorch?.(.81*fade(item.rest,0,1.24))
      if(!node.visible||!burn||h.water||h.landed)continue
      if(links){
        // The torn edge is attached to the rolling shell. A second pocket
        // of flame is exposed by the next fracture and cools independently.
        const root=b.copy(item.hit).lerp(item.exhaust,fade(age,.04,.37)).applyQuaternion(h.quaternion).add(h.position)
        const second=c.copy(item.lip).applyQuaternion(h.quaternion).add(h.position)
        item.lastFlame??=v()
        item.lastFlame.copy(root)
        const pulse=.053*Math.sin(6.92*age)+.054*Math.sin(3.27*age+.7)
        const fresh=1-fade(age-item.ignition,.11,.96)
        const intensity=clamp(burn+pulse+.046*fresh-.135*fade(age,2.5,9),.56,1)
        fx.trail(root,dt,intensity,h,true)
        fx.trail(second,dt,(.49+.17*fresh-pulse)*fade(age,.08,.35),item)
        if(item===subject)wash?.fire(root,h.velocity,intensity*(.9+.12*Math.sin(age*15)))
      }else if(item.field)fx.trail(h.position,dt,burn*.61,h)
      else if(burn>.1||age<1.19)fx.trail(h.position,dt,burn*(1-fade(age,.67,3.7)),h)
    }
    fx.step(dt,player)
    spray.step(dt,player)
    crash.step(dt,player)
    if(edits.size&&!editsPaused){
      deferEdits()
      const until=performance.now()+1
      for(const [shell,pending] of edits){
        while(performance.now()<until){
          if(pending.next().done){edits.delete(shell);break}
        }
        if(performance.now()>=until)break
      }
    }
  }
  return {advance,step,clear,destroy,shed,hitAircraft,stats,prepare:art.prepare,repair,engineSmoke,
    get tracking(){return !!subject},get size(){return physics.size}}
}
