// Ground leaks and truss nodes are in absolute world metres. Reuse the
// capsule per emitter and keep scratch vectors out of the particle pool.
import {Vector3} from 'three'
const previous=new Vector3(),center=new Vector3(),axis=new Vector3(),normal=new Vector3()

// Return the closest station and leave the outward displacement in normal.
function project(a,b,p){
  axis.subVectors(b,a)
  normal.subVectors(p,a)
  const lengthSq=axis.lengthSq()
  const t=lengthSq>1e-12?Math.max(0,Math.min(1,normal.dot(axis)/lengthSq)):0
  normal.addScaledVector(axis,-t)
  return t
}

function section(rib){
  center.setScalar(0)
  let count=0
  for(const node of rib)if(!node.gone){
    center.add(node.p)
    count++
  }
  if(!count)return 0
  center.divideScalar(count)
  let spread=0
  for(const node of rib)if(!node.gone)spread+=node.p.distanceToSquared(center)
  return Math.max(.6,Math.min(1,.53*Math.sqrt(spread/count)))
}

export function wreckField(item,point,target){
  const ribs=item.body?.liveRibs??item.body?.ribs
  const {half,h}=item
  if(ribs&&ribs.length===0)return null
  if(!ribs&&!(half&&h?.position&&h.quaternion))return null
  const field=target??{}
  field.a??=new Vector3()
  field.b??=new Vector3()
  if(ribs){
    // Test adjacent spans rather than bridging two nearby folds in a
    // crumpled hull. A single remaining rib reduces to a sphere.
    let prior=0,best=Infinity
    for(const rib of ribs){
      const radius=section(rib)
      if(!radius)continue
      if(prior){
        const t=project(previous,center,point)
        const d=normal.lengthSq()
        if(d<best){
          best=d
          field.a.copy(previous)
          field.b.copy(center)
          field.radius=prior+(radius-prior)*t
        }
      }
      previous.copy(center)
      prior=radius
    }
    if(best<Infinity)return field
    if(!prior)return null
    field.a.copy(previous)
    field.b.copy(previous)
    field.radius=prior
    return field
  }
  // Follow a loose panel's orientation without inflating its thin skin
  // to the width of the entire wing.
  const {x,y,z}=half
  const major=Math.max(x,y,z),radius=Math.min(1,x,y,z)
  if(!(radius>0&&Number.isFinite(major)))return null
  axis.set(0,0,0).setComponent(major===x?0:major===y?1:2,major-radius).applyQuaternion(h.quaternion)
  field.a.copy(h.position).sub(axis)
  field.b.copy(h.position).add(axis)
  field.radius=radius
  return field
}

// Project newly emitted particles out of the padded capsule. Carry inward
// speed around its sides as buoyancy while retaining tangential wind.
export function deflect(field,position,velocity,pad=0){
  if(!field)return false
  project(field.a,field.b,position)
  const d=normal.length(),gap=d-field.radius
  if(gap>=pad)return false
  if(d>1e-7)normal.divideScalar(d)
  else{
    axis.normalize()
    normal.set(0,1,0).addScaledVector(axis,-axis.y)
    if(normal.lengthSq()<1e-8)normal.set(1,0,0).addScaledVector(axis,-axis.x)
    normal.normalize()
  }
  position.addScaledVector(normal,pad-gap)
  const inward=Math.max(0,-velocity.dot(normal))
  velocity.addScaledVector(normal,inward)
  velocity.y+=inward*.55+Math.min(.7,(pad-gap)*1.4)
  velocity.addScaledVector(normal,Math.max(0,-velocity.dot(normal)))
  return true
}
