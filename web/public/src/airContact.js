// The falling airframe has a small Jolt collision box for other moving
// debris. Dry terrain must hit the remaining skin, including the wingtips.
import {Euler,Matrix4,Quaternion,Vector3} from 'three'

const cache=new WeakMap()
// The GLBs share position buffers across every panel. Read this panel's
// index only, retaining the extreme vertices along the axes and the
// diagonals of each 0.6 m cell. The latter catch oblique strikes.
// These are real points on the mesh, not corners of an enclosing box.
function support(geometry){
  const p=geometry.attributes.position,index=geometry.index
  // A later hit can bend an already compacted panel in place.
  const saved=cache.get(geometry),version=p.data?.version??p.version
  if(saved&&saved.position===p&&saved.version===version&&
    saved.index===index&&saved.indexVersion===index?.version)return saved.points
  const seen=new Uint8Array(p.count),cells=new Map(),dots=new Float64Array(7)
  for(let i=0,n=index?.count??p.count;i<n;i++){
    const id=index?index.getX(i):i
    if(seen[id])continue
    seen[id]=1
    const x=p.getX(id),y=p.getY(id),z=p.getZ(id)
    const key=Math.floor(x/.6)+256*(Math.floor(y/.6)+256*Math.floor(z/.6))
    dots[0]=x;dots[1]=y;dots[2]=z
    dots[3]=x+y+z;dots[4]=x+y-z;dots[5]=x-y+z;dots[6]=x-y-z
    const cell=cells.get(key)
    if(!cell){
      cells.set(key,{min:dots.slice(),max:dots.slice(),ids:new Array(14).fill(id)})
      continue
    }
    for(let j=0;j<7;j++){
      if(dots[j]<cell.min[j]){cell.min[j]=dots[j];cell.ids[j]=id}
      if(dots[j]>cell.max[j]){cell.max[j]=dots[j];cell.ids[j+7]=id}
    }
  }
  const xyz=[]
  for(const {ids} of cells.values())for(const id of ids)if(seen[id]){
    seen[id]=0
    xyz.push(p.getX(id),p.getY(id),p.getZ(id))
  }
  const points=new Float32Array(xyz)
  cache.set(geometry,{points,position:p,version,index,indexVersion:index?.version})
  return points
}

export function prepareAirContact(shell){
  for(const part of shell.children)for(const mesh of part.children){
    if(mesh.isMesh)support(mesh.geometry)
  }
}

export function createAirContact(links,ground,flying=false){
  const pieces=[]
  for(const [panel,{node}] of links){
    for(const mesh of node.children){
      if(!mesh.isMesh)continue
      mesh.updateMatrix()
      pieces.push({panel,node,mesh,xyz:support(mesh.geometry),toBody:new Matrix4()})
    }
  }
  const from=new Vector3(),attitude=new Quaternion(),velocity=new Vector3(),spin=new Vector3()
  const p=new Vector3(),q=new Quaternion(),rot=new Matrix4(),world=new Matrix4()
  const local=new Vector3(),point=new Vector3()
  let panel,ready=false
  function save(h){
    ready=!h.landed&&pieces.length>0
    if(!ready)return
    from.copy(h.position)
    attitude.copy(h.quaternion).normalize()
    velocity.copy(h.velocity)
    spin.copy(h.spin)
    // Keep the normal Jolt surface response over the lake.
    h.sweepLand=ground(from.x,from.z)>0
  }
  function clearance(shore){
    rot.makeRotationFromQuaternion(q).setPosition(p)
    let min=Infinity
    for(const part of pieces){
      if(!part.active)continue
      const m=world.multiplyMatrices(rot,part.toBody).elements,a=part.xyz
      for(let i=0;i<a.length;i+=3){
        const x=a[i],y=a[i+1],z=a[i+2]
        const east=m[0]*x+m[4]*y+m[8]*z+m[12]
        const south=m[2]*x+m[6]*y+m[10]*z+m[14]
        const height=Math.max(0,ground(east,south))
        if(!height&&!shore)continue
        const gap=m[1]*x+m[5]*y+m[9]*z+m[13]-height
        if(gap>=min)continue
        min=gap
        local.set(x,y,z).applyMatrix4(part.toBody)
        point.set(east,height,south)
        panel=part.panel
      }
    }
    return min
  }
  const end=new Quaternion()
  function sweep(h){
    const dry=h.sweepLand
    h.sweepLand=false
    if(!ready)return null
    ready=false
    if(h.landed)return null
    const distance=from.distanceTo(h.position)
    // Bound the relief under the 11 m radius hull, including cliffs in
    // the 9 m DEM. Most of the descent never needs to sample the skin.
    if(!flying&&from.y-ground(from.x,from.z)>154+distance*12)return null
    // A dry-start sweep can cross the shoreline and pass under the lake
    // within the same step. Jolt's box was filtered for that entire step.
    const shore=flying||dry&&h.position.y<=0&&ground(h.position.x,h.position.z)<=0
    for(const part of pieces){
      const {node,mesh,panel}=part
      part.active=links.get(panel)?.node===node&&node.visible&&mesh.visible
      if(!part.active)continue
      node.updateMatrix()
      part.toBody.multiplyMatrices(node.matrix,mesh.matrix)
    }
    end.copy(h.quaternion).normalize()
    const steps=Math.max(1,Math.ceil(distance/2),Math.ceil(attitude.angleTo(end)/.07))
    function sample(t){
      p.lerpVectors(from,h.position,t)
      q.slerpQuaternions(attitude,end,t)
      return clearance(shore)
    }
    for(let i=0;i<=steps;i++){
      let fraction=i/steps
      if(sample(fraction)>0)continue
      // Re-evaluate all panels while bracketing first touch: a second
      // station can have penetrated more deeply by the end of the step.
      if(i>0){
        let low=(i-1)/steps
        for(let j=0;j<11;j++){
          const mid=(fraction+low)*.5
          if(sample(mid)>0)low=mid
          else fraction=mid
        }
      }
      const gap=sample(fraction)
      h.position.copy(p)
      h.position.y-=gap
      h.quaternion.copy(q)
      h.spin.lerpVectors(spin,h.spin,fraction)
      h.velocity.lerpVectors(velocity,h.velocity,fraction)
      h.landed=true
      h.water=point.y===0
      // Several flight samples can run before the crash consumes this hit.
      h.remove?.()
      if(h.water&&!flying){
        h.entry=h.position.clone()
        h.position.y=0
        return null
      }
      const {x,z}=point,r=.35
      const normal=h.water?new Vector3(0,1,0):new Vector3(ground(x-r,z)-ground(x+r,z),2*r,ground(x,z-r)-ground(x,z+r)).normalize()
      const speed=h.spin.clone().cross(local.clone().applyQuaternion(q)).add(h.velocity)
      return {point:point.clone(),local:local.clone(),panel,normal,velocity:speed,fraction}
    }
    return null
  }
  return {save,sweep}
}

// A live jet is not a Jolt body. Use the same mesh sweep as wreckage
// before handing its momentum to the debris simulation. Check the lake
// here too, since it has no rigid-body proxy until after the collision.
export function createFlightContact(shell,ground){
  const links=new Map(shell.children.map(node=>[node.name,{node}]))
  let probe=createAirContact(links,ground,true),revision=shell.userData.damageRevision
  const h={position:new Vector3(),quaternion:new Quaternion(),velocity:new Vector3(),spin:new Vector3()}
  const from=new Vector3(),euler=new Euler(0,0,0,'YXZ')
  const start={position:from,quaternion:new Quaternion(),velocity:new Vector3(),spin:new Vector3()}
  function pose(body,s){
    const pitch=s.pitch+.013+(s.maneuver?.alpha??0),bank=s.bank+(s.maneuver?.roll??0)
    body.position.set(s.east,s.altitude,s.south)
    body.quaternion.setFromEuler(euler.set(pitch,s.heading,bank))
    const flat=Math.cos(s.pathAngle),yaw=s.heading+s.slip
    body.velocity.set(-Math.sin(yaw)*flat,Math.sin(s.pathAngle),-Math.cos(yaw)*flat).multiplyScalar(s.speed)
    const m=s.maneuver
    body.spin.set(s.pitchRate+(m?.kind==='cobra'?m.rate:0),s.yawRate,
      s.bankRate+(m?.kind==='roll'?m.rate:0)).applyQuaternion(body.quaternion)
  }
  function save(s){pose(start,s)}
  function sweep(s){
    // A partial tear replaces meshes inside a still-visible panel. Drop
    // the old skin on damage or repair, but rebuild only near the surface.
    if(revision!==shell.userData.damageRevision){
      revision=shell.userData.damageRevision
      probe=null
    }
    const min=Math.min(from.y,s.altitude)
    const radius=12+Math.max(Math.abs(s.east-from.x),Math.abs(s.south-from.z))
    if(ground.ceiling&&min>radius+ground.ceiling(from.x,from.z,radius))return
    if(!ground.ceiling&&min>Math.max(0,ground(from.x,from.z))+radius*14)return
    probe??=createAirContact(links,ground,true)
    probe.save(start)
    h.landed=h.water=false
    pose(h,s)
    const hit=probe.sweep(h)
    if(!hit)return
    s.east=h.position.x;s.south=h.position.z;s.altitude=h.position.y
    return {...hit,water:h.water,orientation:h.quaternion.clone(),
      inbound:h.velocity.clone(),spin:h.spin.clone()}
  }
  return {save,sweep}
}
