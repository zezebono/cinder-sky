// Segment contacts against the rendered faces of the moving aircraft.
import {Box3,Matrix4,Quaternion,Ray,Triangle,Vector3} from 'three'

// A second round can arrive in the same step as a tear. Rebuild the
// bounds from the current index range, including only referenced vertices.
function batchBounds(pos,index,begin,end,box){
  if(index&&index.itemSize===1&&!index.normalized&&!index.isInterleavedBufferAttribute&&!index.isFloat16BufferAttribute&&
    (index.array instanceof Uint16Array||index.array instanceof Uint32Array)&&
    pos.itemSize===3&&!pos.normalized&&!pos.isInterleavedBufferAttribute&&pos.array instanceof Float32Array){
    const xyz=pos.array,ids=index.array
    let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity
    for(let i=begin;i<end;i++){
      const j=ids[i]*3,x=xyz[j],y=xyz[j+1],z=xyz[j+2]
      x0=Math.min(x0,x);y0=Math.min(y0,y);z0=Math.min(z0,z)
      x1=Math.max(x1,x);y1=Math.max(y1,y);z1=Math.max(z1,z)
    }
    box.min.set(x0,y0,z0)
    box.max.set(x1,y1,z1)
  }else{
    const point=new Vector3()
    for(let i=begin;i<end;i++)box.expandByPoint(point.fromBufferAttribute(pos,index?index.getX(i):i))
  }
}

function visible(mesh,root,maskedTarget){
  let attached=false
  for(let node=mesh;node;node=node.parent){
    // A ridge can hide a whole live aircraft from the launcher while the
    // projectile is already on the far side. Detached/hidden parts stay gone.
    if(!node.visible&&!(maskedTarget&&node===root))return false
    if(node===root)attached=true
  }
  return attached
}

export function createContacts(root){
  const whole=new Box3(),parts=[]
  const a=new Vector3(),b=new Vector3(),c=new Vector3()
  let revision
  function rebuild(){
    whole.makeEmpty()
    parts.length=0
    root.updateWorldMatrix(true,true)
    root.traverse(indexMesh)
    revision=root.userData.damageRevision
  }
  function indexMesh(mesh){
    if(!mesh.isMesh)return
    const {attributes,index,groups,drawRange}=mesh.geometry
    const pos=attributes.position
    if(!pos)return
    const local=new Matrix4()
    for(let node=mesh;node!==root;node=node.parent)local.premultiply(node.matrix)
    const bounds=new Box3(),chunks=[]
    const limit=Math.min(index?.count??pos.count,drawRange.start+drawRange.count)
    // Keep the source attributes, indices, and material sidedness untouched.
    // Contiguous triangles in both GLTF and generated geometry are typically
    // neighbours, so a small box per batch cheaply skips most vertices.
    function batch(first,last,material){
      const end=Math.min(limit,last)
      for(let begin=Math.max(first,drawRange.start,0);begin+2<end;begin+=384){
        const box=new Box3(),stop=Math.min(begin+384,end)
        batchBounds(pos,index,begin,stop,box)
        box.applyMatrix4(local)
        bounds.union(box)
        chunks.push({begin,stop,box,material})
      }
    }
    if(Array.isArray(mesh.material)){
      for(const g of groups)batch(g.start,g.start+g.count,mesh.material[g.materialIndex])
    }else batch(0,limit,mesh.material)
    whole.union(bounds)
    parts.push({mesh,bounds,chunks,local,index,pos})
  }
  rebuild()

  const ray=new Ray(),sweep=new Box3(),trial=new Vector3(),closest=new Vector3(),normal=new Vector3()
  function overlaps(box){
    return sweep.intersectsBox(box)&&ray.intersectsBox(box)
  }
  function intersect(start,stop,maskedTarget){
    sweep.makeEmpty().expandByPoint(start).expandByPoint(stop)
    if(!sweep.intersectsBox(whole))return null
    ray.origin.copy(start)
    ray.direction.subVectors(stop,start)
    let best=ray.direction.lengthSq()
    if(best===0)return null
    ray.direction.normalize()
    let found=false,hitMesh=null
    for(const {mesh,bounds,chunks,local,index,pos} of parts){
      if(!overlaps(bounds)||!visible(mesh,root,maskedTarget))continue
      for(const {begin,stop,box,material} of chunks){
        if(!material?.visible||!overlaps(box))continue
        for(let i=begin;i+2<stop;i+=3){
          a.fromBufferAttribute(pos,index?index.getX(i):i).applyMatrix4(local)
          b.fromBufferAttribute(pos,index?index.getX(i+1):i+1).applyMatrix4(local)
          c.fromBufferAttribute(pos,index?index.getX(i+2):i+2).applyMatrix4(local)
          if(!ray.intersectTriangle(a,b,c,false,trial))continue
          const d=start.distanceToSquared(trial)
          if(d>best)continue
          best=d
          closest.copy(trial)
          Triangle.getNormal(a,b,c,normal)
          found=true;hitMesh=mesh
        }
      }
    }
    if(!found)return null
    const face=closest.clone().applyMatrix4(root.matrixWorld)
    // Use the deformed triangle itself, including its child transform.
    // Keep both vectors in aircraft space. Double-sided torn skins may
    // expose their reverse face to the incoming segment.
    face.direction=ray.direction.clone()
    face.normal=normal.clone()
    if(face.normal.dot(face.direction)>0)face.normal.negate()
    let panel=hitMesh
    while(panel!==root&&panel.parent!==root)panel=panel.parent
    if(panel!==root&&panel.name)face.panel=panel.name
    return face
  }

  const pose=()=>({p:new Vector3(),q:new Quaternion(),s:new Vector3()})
  const old=pose(),now=pose(),mid=pose(),previous=pose(),inverse=new Matrix4(),matrix=new Matrix4()
  const start=new Vector3(),stop=new Vector3()
  let fraction=Infinity
  function reset(motion,before){
    fraction=Infinity
    root.updateWorldMatrix(true,false)
    root.matrixWorld.decompose(old.p,old.q,old.s)
    inverse.copy(root.matrixWorld)
    // After a network gap, hold the new position fixed in world space.
    // The start of both projectile sweeps uses the previous player origin.
    if(motion)inverse.setPosition(old.p.add(motion))
    inverse.invert()
    if(before)before.copy(inverse)
  }
  function cast(fromWorld,toWorld,before,initial,tracked,maskedTarget=false){
    // Damage can change the geometry between two rounds in this same
    // step. Refresh bounds without resetting the saved missile pose.
    if(revision!==root.userData.damageRevision)rebuild()
    root.updateWorldMatrix(true,false)
    root.matrixWorld.decompose(now.p,now.q,now.s)
    // Transform each end using its own pose. Subdivide unusually large turns
    // so that a rotating surface does not cut straight through its centre.
    const steps=Math.max(1,Math.ceil(initial.q.angleTo(now.q)/.08))
    start.copy(fromWorld).applyMatrix4(before)
    let hit=null
    for(let i=1;i<=steps;i++){
      const t=i/steps
      if(i===steps)matrix.copy(root.matrixWorld).invert()
      else{
        mid.p.lerpVectors(initial.p,now.p,t)
        mid.q.slerpQuaternions(initial.q,now.q,t)
        mid.s.lerpVectors(initial.s,now.s,t)
        matrix.compose(mid.p,mid.q,mid.s).invert()
      }
      stop.lerpVectors(fromWorld,toWorld,t).applyMatrix4(matrix)
      if(!hit){
        hit=intersect(start,stop,maskedTarget)
        // The returned face follows the current mesh pose. Its time within
        // the sweep must instead be measured in the moving group's frame.
        if(hit){
          const t=(i-1+start.distanceTo(closest)/start.distanceTo(stop))/steps
          if(tracked)fraction=t
          else hit.fraction=t
        }
      }
      start.copy(stop)
    }
    return hit
  }
  function cross(fromWorld,toWorld,maskedTarget=false){
    fraction=Infinity
    const hit=cast(fromWorld,toWorld,inverse,old,true,maskedTarget)
    inverse.copy(matrix)
    old.p.copy(now.p);old.q.copy(now.q);old.s.copy(now.s)
    return hit
  }
  reset()
  // Independent short segments can cross in the same frame as the
  // tracked light. Never advance that light's saved pose or fraction here.
  function probe(from,to,before,maskedTarget=false){
    matrix.copy(before).invert().decompose(previous.p,previous.q,previous.s)
    return cast(from,to,before,previous,false,maskedTarget)
  }
  return {reset,cross,probe,get fraction(){return fraction}}
}
