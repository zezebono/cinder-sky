// The truss hands a deformed section to Jolt. Keep its *current* skin as
// the rest shape. Subsequent impulses fold this surface in the local frame
// of the moving body, including any older seam caps, fittings and dents.
import * as T from 'three'
import {disposeCreases} from './buckle.js'
import {edgeSkin,ownCut} from './rip.js'
import {sliceGeometry} from './slice.js'

const {clamp}=T.MathUtils
const v=(...a)=>new T.Vector3(...a)
export const metalSurface={track:true,restitution:.075,friction:.87,angular:1.38}
export const proxyScale=.66

// Gather the two packed formats used by the aircraft directly. Leave
// interleaving, half floats and other normalization rules to Three.
function gather(a,ids,count,ordered){
  const n=a.itemSize,src=a.array,out=new Float32Array(count*n)
  if(!a.isInterleavedBufferAttribute&&src instanceof Float32Array&&!a.normalized){
    if(ordered)out.set(src.subarray(0,out.length))
    else for(let i=0,k=0;i<count;i++){
      const start=ids[i]*n
      for(let j=0;j<n;j++)out[k++]=src[start+j]
    }
  }else if(!a.isInterleavedBufferAttribute&&src instanceof Uint16Array&&a.normalized&&!a.isFloat16BufferAttribute){
    for(let i=0,k=0;i<count;i++){
      const start=ids[i]*n
      for(let j=0;j<n;j++)out[k++]=src[start+j]/65535
    }
  }else for(let i=0;i<count;i++)for(let j=0;j<n;j++)out[n*i+j]=a.getComponent(ids[i],j)
  return new T.BufferAttribute(out,n)
}

// Clone only vertices used by this shard. Airborne panels can still index
// a shared, aircraft-wide attribute. Never bend or dispose those buffers.
export function compact(src,matrix){
  const g=ownCut(new T.BufferGeometry())
  const attr=src.attributes.position
  const ids=new Int32Array(Math.min(attr.count,src.index?.count??attr.count))
  let count=0,ordered=true
  if(src.index){
    const ix=src.index.array,indices=new ix.constructor(ix.length)
    const lookup=new Uint32Array(attr.count)
    for(let i=0;i<ix.length;i++){
      const id=ix[i]
      if(!lookup[id]){
        if(id!==count)ordered=false
        ids[count++]=id
        lookup[id]=count
      }
      indices[i]=lookup[id]-1
    }
    g.setIndex(new T.BufferAttribute(indices,1))
  }else for(;count<attr.count;count++)ids[count]=count
  g.groups=src.groups.map(x=>({...x}))
  for(const [key,a] of Object.entries(src.attributes)){
    g.setAttribute(key,gather(a,ids,count,ordered))
  }
  // A panel may keep only a few vertices from the aircraft-wide buffer.
  const map=src.userData.sourceIndex
  if(map)for(let i=0;i<count;i++)ids[i]=map[ids[i]]
  g.userData.sourceIndex=ids.length===count?ids:ids.slice(0,count)
  return g.applyMatrix4(matrix)
}

function prepare(node,parent=new T.Matrix4()){
  for(const m of node.children){
    m.updateMatrix()
    const matrix=parent.clone().multiply(m.matrix)
    if(m.isMesh){
      const geo=compact(m.geometry,matrix)
      disposeCreases(m)
      m.geometry=geo
    }
    m.position.setScalar(0);m.scale.setScalar(1);m.quaternion.identity()
    m.updateMatrix()
    if(m.children.length)prepare(m,matrix)
  }
}

function skin(node){
  const meshes=[],bounds=new T.Box3()
  node.traverse(m=>{
    if(!m.isMesh)return
    meshes.push(m)
    m.geometry.computeBoundingBox()
    bounds.union(m.geometry.boundingBox)
  })
  return {meshes,bounds}
}

// The contact manifold is on the collision proxy. Look for the closest
// load-bearing skin towards the ground, not the centre of the rigid body.
function locate(meshes,local,n,half){
  const p=v(),site=v(),d=v()
  const shell=meshes.some(a=>a.name==='Monocoque')
  let best=Infinity
  for(const m of meshes){
    if(m.name!=='Monocoque'&&shell)continue
    const a=m.geometry.attributes.position
    for(let i=0;i<a.count;i++){
      p.fromBufferAttribute(a,i)
      d.subVectors(p,local)
      const normal=d.dot(n)
      const score=d.lengthSq()+normal*Math.min(1.2,half.length()*.41)
      if(score<best){best=score;site.copy(p)}
    }
  }
  return site
}

// A compact plastic hinge. The normal impulse presses the patch inward,
// friction drags it upwind. The rest of the sheet bends over a longer
// lever. Transform normals with the inverse transpose of that deformation.
function fold(meshes,at,dir,depth,radius,axis){
  const p=v(),d=v(),grad=v(),n=v()
  const inv=1/(radius*radius)
  for(const m of meshes){
    const geo=m.geometry
    const {position,normal}=geo.attributes
    for(let i=0;i<position.count;i++){
      p.fromBufferAttribute(position,i)
      d.subVectors(p,at)
      const x=d.dot(axis),r=d.lengthSq()*inv
      if(r>9)continue
      const wave=x*12+d.y*7+d.z*3
      const base=depth*Math.exp(-r)
      const bend=base*(.93+.07*Math.cos(wave))
      p.addScaledVector(dir,bend)
      position.setXYZ(i,p.x,p.y,p.z)
      if(normal){
        const k=-.07*base*Math.sin(wave)
        grad.copy(d).multiplyScalar(-2*inv*bend).addScaledVector(axis,12*k)
        grad.y+=7*k;grad.z+=3*k
        n.fromBufferAttribute(normal,i)
        n.addScaledVector(grad,-dir.dot(n)/Math.max(.32,1+grad.dot(dir))).normalize()
        normal.setXYZ(i,n.x,n.y,n.z)
      }
    }
    position.needsUpdate=true
    if(normal)normal.needsUpdate=true
    geo.computeBoundingSphere()
    geo.computeBoundingBox()
  }
}

// Place the tear across the loaded arm. Reject a nick through trim alone,
// or an end too small to support separate opposing impulses.
function divide(meshes,at,axis,span){
  const cross=v().crossVectors(axis,Math.abs(axis.y)>.85?v(1,0,0):v(0,1,0)).normalize()
  const binormal=v().crossVectors(axis,cross),mid=at.dot(axis)
  const wobble=Math.min(.11,span*.027)
  function field(x,y,z){
    const t=x*axis.x+y*axis.y+z*axis.z-mid
    if(Math.abs(t)>wobble*2)return t
    const u=x*cross.x+y*cross.y+z*cross.z,b=x*binormal.x+y*binormal.y+z*binormal.z
    return t+wobble*(.59*Math.sin(u*5+b*3)+.31*Math.sin(u*13-b*7)+.19*Math.sin(u*29+b*31))
  }
  const cuts=[]
  let count=0
  for(const m of meshes){
    if(m.name!=='Monocoque')continue
    const cut=sliceGeometry(m.geometry,field)
    cuts.push({m,...cut})
    count+=cut.edges.length
  }
  if(!count)return
  const child=new T.Group()
  child.name='Separated metal'
  for(const m of meshes)if(m.name!=='Monocoque')cuts.push({m,...sliceGeometry(m.geometry,field)})
  for(const {m,positive,negative,edges} of cuts){
    if(!positive)continue
    if(!negative){child.add(m);continue}
    const part=new T.Mesh(ownCut(positive),m.material)
    part.name=m.name
    part.castShadow=m.castShadow;part.receiveShadow=m.receiveShadow
    child.add(part)
    disposeCreases(m)
    m.geometry=ownCut(negative)
    if(edges.length&&m.name==='Monocoque'){
      const thickness=Math.min(.23,.057*span)
      child.add(edgeSkin(positive,edges,axis,1,thickness).lip)
      m.parent.add(edgeSkin(negative,edges,axis,-1,thickness).lip)
    }
  }
  return {node:child,edges:count}
}

// Area of remaining sheet provides relative masses, independent of the
// tessellation density and the new orientation of the bounding boxes.
function fit(node){
  const {meshes,bounds}=skin(node)
  const center=bounds.getCenter(v()),half=bounds.getSize(v()).multiplyScalar(.5).clampScalar(.05,15)
  const a=v(),b=v(),c=v()
  let area=0
  for(const m of meshes){
    const g=m.geometry
    g.translate(-center.x,-center.y,-center.z)
    if(m.name!=='Monocoque')continue
    const ix=g.index?.array,p=g.attributes.position
    for(let i=0;i<(ix?.length??p.count);i+=3){
      a.fromBufferAttribute(p,ix?ix[i]:i)
      b.fromBufferAttribute(p,ix?ix[i+1]:i+1).sub(a)
      c.fromBufferAttribute(p,ix?ix[i+2]:i+2).sub(a)
      area+=b.cross(c).length()*.5
    }
  }
  return {center,half,area}
}

function replace(item,physics,axis,child,release){
  const {h}=item
  const mass=h.mass
  const a=fit(item.node),b=child&&fit(child.node)
  const share=b?clamp(b.area/Math.max(.0001,a.area+b.area),.025,.975):0
  const relative=v()
  if(b){
    // Use the residual Jolt motion, never replay the original impact.
    // Opposite velocities are weighted by the surviving mass fractions.
    const lever=b.center.clone().sub(a.center).applyQuaternion(h.quaternion)
    // Only part of the rotational energy survives bending of the hinge.
    relative.crossVectors(h.spin,lever).multiplyScalar(.76).addScaledVector(axis.clone().applyQuaternion(h.quaternion),release)
  }
  const marks=item.scars
  function spawn(target,shape,fraction,scale){
    const {center,half}=shape
    const pos=center.clone().applyQuaternion(h.quaternion).add(h.position)
    const vel=h.velocity.clone().addScaledVector(relative,scale)
    const m=mass*fraction
    const spin=b?h.spin.clone().multiplyScalar(.84):h.spin
    const next=physics.add(pos,h.quaternion,half.clone().multiplyScalar(proxyScale),vel,spin,.55,
      metalSurface.angular,{...metalSurface,mass:m,landed:true})
    const scars=marks.map(s=>({...s,at:s.at.clone().sub(center)})).filter(s=>
      Math.abs(s.at.x)<half.x+s.radius&&Math.abs(s.at.y)<half.y+s.radius&&Math.abs(s.at.z)<half.z+s.radius)
    Object.assign(target,{h:next,half,mass:m,scars})
  }
  h.remove()
  spawn(item,a,1-share,-share)
  if(b)spawn(child,b,share,1-share)
}

export function reimpact(item,physics){
  const {h,half,label}=item
  if(!h.impacts?.length)return
  // Simultaneous contacts are one load case. Replacing the old rigid
  // body consumes its manifold, never feed it back into either daughter.
  const hit=h.impacts.reduce((a,b)=>a.speed>b.speed?a:b)
  h.impacts.length=0
  if(h.water||hit.speed<5.5||half.length()<.32)return
  if(!item.scars){
    prepare(item.node)
    item.scars=[]
  }
  const {meshes,bounds}=skin(item.node)
  if(bounds.isEmpty())return
  const {speed,point,local,localNormal:n,localVelocity}=hit
  const at=locate(meshes,local,n,half),center=bounds.getCenter(v()),size=bounds.getSize(v())
  const shear=localVelocity.clone().projectOnPlane(n)
  const drag=Math.min(.39,shear.length()/(speed+.01))
  const force=n.clone().addScaledVector(shear.normalize(),-drag).normalize()
  const arm=at.clone().sub(center)
  let key,score=0
  for(const k of ['x','y','z']){
    const bending=size[k]*(.51+.45*Math.abs(force[k]))+Math.abs(arm[k])*.97
    if(bending>score){score=bending;key=k}
  }
  if(!key)return
  const span=size[key],lever=clamp(2*Math.abs(arm[key])/span,0,1)
  const axis=v()
  axis[key]=Math.sign(arm[key])||1
  axis.addScaledVector(force,.145).addScaledVector(shear,-.12).normalize()
  const radius=clamp(span*.34,.39,2.7)
  // Accumulated work is spatial, so a second blow beside a crease has
  // more effect than an equally hard strike at the untouched far end.
  let fatigue=0
  for(const s of item.scars)fatigue+=s.work*Math.exp(-at.distanceToSquared(s.at)/(s.radius*s.radius))
  const yieldSpeed=5.4
  const strength=/body|bow|rear/.test(label)?43:37
  // Available collision energy falls with the amount of sheet per unit
  // crack length. Short remnants run out of lever arm before long ones.
  const work=(speed*speed-yieldSpeed**2)/(strength*strength)*(.76+.53*lever)*Math.min(1,span/5)
  const depth=radius*Math.min(.39,(speed-yieldSpeed)*.0087*(1+.18*lever))
  fold(meshes,at,force,depth,radius,axis)
  item.scars.push({at:at.clone().addScaledVector(force,depth),work:Math.min(.36,work),radius:radius*.64})
  const event={label,speed,point,velocity:hit.velocity,normal:hit.normal,depth,axis,edges:0}
  const load=work+Math.min(.48,fatigue)
  if(load>=1&&span>1.04){
    const through=at.clone().addScaledVector(force,depth*.65)
    const bend=through.clone().sub(center).dot(axis)
    through.addScaledVector(axis,clamp(bend*.57,-span*.295,span*.295)-bend)
    const split=divide(meshes,through,axis,span)
    if(split){
      event.child={node:split.node,label}
      event.edges=split.edges
      event.at=through
    }
  }
  if(event.child||depth>.055)replace(item,physics,axis,event.child,Math.min(7,speed*.104))
  return event
}
