// Extract pieces once from the existing game art. Index buffers partition
// triangles; the original vertex/UV buffers and compact paint stay shared.
import * as T from 'three'
const vec=()=>new T.Vector3()
function classify(name,x,y,z,su){
  const side=x<0?'L':'R',span=Math.abs(x)
  if(name.includes('Swing tail'))return 'tail'+side
  if(name.includes('Fin tab')||z>3.1&&y>(su?.69:.84)&&span>1.55)return 'fin'+side
  if(name.includes('Outer flap'))return 'flap'+side
  if(span>(su?4.74:4.32))return 'tip'+side
  if(span>(su?2.86:2.49))return 'wing'+side
  if(z>4.4)return 'rear'+side
  if(z<-3.8)return 'bow'
  return 'body'
}
export function splitAirframe(root,plane){
  const parts=new Map(),p=vec(),centre=vec(),local=new T.Matrix4()
  const shell=new T.Group()
  shell.name='Airframe • separable panels'
  root.updateMatrixWorld(true)
  const inverse=root.matrixWorld.clone().invert()
  root.traverse(source=>{
    if(!source.isMesh||!source.visible)return
    const g=source.geometry,attr=g.attributes.position,idx=g.index
    local.multiplyMatrices(inverse,source.matrixWorld)
    const name=source.userData.mesh_id||source.name.replaceAll('_',' ')
    const buckets=new Map()
    for(let k=0;k<(idx?.count??attr.count);k+=3){
      centre.set(0,0,0)
      for(let j=0;j<3;j++)centre.add(p.fromBufferAttribute(attr,idx?idx.getX(k+j):k+j))
      centre.multiplyScalar(1/3).applyMatrix4(local)
      const id=classify(name,centre.x,centre.y,centre.z,plane===1)
      let indices=buckets.get(id)
      if(!indices){indices=[];buckets.set(id,indices)}
      for(let j=0;j<3;j++)indices.push(idx?idx.getX(k+j):k+j)
    }
    for(const [id,indices] of buckets){
      let part=parts.get(id)
      if(!part){
        part=new T.Group()
        part.name=id
        part.box=new T.Box3()
        parts.set(id,part);shell.add(part)
      }
      const geo=new T.BufferGeometry()
      for(const key in g.attributes)geo.setAttribute(key,g.attributes[key])
      geo.setIndex(indices)
      const box=new T.Box3()
      for(const i of indices)box.expandByPoint(p.fromBufferAttribute(attr,i))
      geo.boundingSphere=box.getBoundingSphere(new T.Sphere())
      geo.boundingBox=box
      part.box.union(box.clone().applyMatrix4(local))
      const mesh=new T.Mesh(geo,source.material)
      mesh.name=source.name
      local.decompose(mesh.position,mesh.quaternion,mesh.scale)
      part.add(mesh)
    }
  })
  for(const part of parts.values()){
    const mid=part.box.getCenter(vec())
    part.position.copy(mid)
    for(const mesh of part.children)mesh.position.sub(mid)
    part.half=part.box.getSize(vec()).multiplyScalar(.5)
  }
  shell.visible=false
  root.visible=false
  root.parent?.add(shell)
  return shell
}
