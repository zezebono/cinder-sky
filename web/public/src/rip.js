// Split in the material frame so a fold cannot make the same crack cross
// the sheet several times. Interpolate at those parameters on the current
// deformed surface. The retained side continues following the live truss.
import * as T from 'three'
import {sliceGeometry} from './slice.js'
const v=(...a)=>new T.Vector3(...a)
const primer=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,metalness:.54,roughness:.49,fog:false})
const own=new WeakSet()

export function ownCut(geometry){
  own.add(geometry)
  return geometry
}

export function disposeCut(mesh){
  const g=mesh.geometry
  if(!own.delete(g))return false
  mesh.dispose()
  g.dispose()
  for(const attr of Object.values(g.attributes))attr.dispose()
  g.index?.dispose()
  return true
}

function sample(mapping,source,target){
  const {ids,count,cuts}=mapping
  for(let j=0,k=0;j<ids.length;j++,k+=3){
    const i=ids[j]
    if(i<count){
      target[k]=source[i*3];target[k+1]=source[i*3+1];target[k+2]=source[i*3+2]
    }else{
      const {a,b,t}=cuts[i-count]
      for(let l=0;l<3;l++)target[k+l]=source[a*3+l]*(1-t)+source[b*3+l]*t
    }
  }
}

// Make a folded lip, exposed rib ends and a recessed, sooty interior.
// The cap follows the actual contour of the torn surface on each frame.
export function edgeSkin(src,edges,direction,sign,depth,rest){
  const p=src.attributes.position,id=new Map()
  // Intersections are computed in doubles, then stored in float buffers.
  // Round both keys exactly as the buffer does or individual rim points
  // can miss their anchor and stick to the first-impact pose.
  // Bucket rim vertices without formatting every coordinate as text.
  // Check the full Float32 triple on collisions. As with a Map, the
  // most recently encountered duplicate is the one to use.
  const hash=(x,y,z)=>Math.imul(x*65536,73856093)^Math.imul(y*65536,19349663)^Math.imul(z*65536,83492791)
  const prev=new Int32Array(p.count)
  function include(original){
    const ids=src.userData.sourceIndex
    for(let i=0;i<p.count;i++){
      if((ids[i]>=0)!==original)continue
      const k=hash(p.getX(i),p.getY(i),p.getZ(i))
      prev[i]=id.get(k)??-1
      id.set(k,i)
    }
  }
  function locate(pt){
    const x=Math.fround(pt.x),y=Math.fround(pt.y),z=Math.fround(pt.z)
    for(let i=id.get(hash(x,y,z));i>=0;i=prev[i]){
      if(p.getX(i)===x&&p.getY(i)===y&&p.getZ(i)===z)return i
    }
  }
  include(false)
  const vertices=[],keys=new Map(),indices=new Uint32Array(edges.length*24)
  let originals=false
  const palette=Float32Array.from([0xad9c85,0x766955,0x2b2422,0x161515,0x0b0a0a].flatMap(x=>new T.Color(x).toArray()))
  function point(pt){
    if(keys.has(pt))return keys.get(pt)
    let index=locate(pt)
    if(rest&&index===undefined&&!originals){
      // A tear exactly along an existing edge reuses the original IDs.
      originals=true
      include(true)
      index=locate(pt)
    }
    const k=vertices.length*5
    const tooth=Math.sin(pt.z*28+pt.x*51+pt.y*13)
    vertices.push({index,pt,tooth})
    keys.set(pt,k)
    return k
  }
  let next=0
  for(const [a,b] of edges){
    const i=point(a),j=point(b)
    for(let k=0;k<4;k++){
      indices[next++]=i+k;indices[next++]=j+k;indices[next++]=i+k+1
      indices[next++]=i+k+1;indices[next++]=j+k;indices[next++]=j+k+1
    }
  }
  const geo=new T.BufferGeometry()
  const colors=new Float32Array(vertices.length*15)
  for(let i=0;i<colors.length;i+=15)colors.set(palette,i)
  const attr=new T.BufferAttribute(new Float32Array(colors.length),3).setUsage(T.DynamicDrawUsage)
  geo.setAttribute('position',attr)
  geo.setAttribute('color',new T.BufferAttribute(colors,3))
  geo.setIndex(new T.BufferAttribute(vertices.length*5>65535?indices:new Uint16Array(indices),1))
  geo.boundingSphere=new T.Sphere(v(),22)
  const lip=new T.Mesh(geo,primer)
  lip.name='Fractured metal'
  own.add(geo)
  // Keep the same material anchor down each fold. A later tear through
  // the retained surface carries its old edge with it, including a tear
  // running across a previous lip. A detached body's cap is static.
  let material
  if(rest){
    material=new Float32Array(attr.array.length)
    const anchor=v()
    for(let i=0;i<vertices.length;i++){
      const {index,pt}=vertices[i]
      if(index===undefined)anchor.copy(pt)
      else anchor.fromArray(rest,index*3)
      for(let k=0;k<5;k++)anchor.toArray(material,(5*i+k)*3)
    }
  }
  const center=v(),a=v(),b=v(),inside=direction.clone().multiplyScalar(sign*depth)
  function draw(){
    center.set(0,0,0)
    for(const e of vertices){
      if(e.index!==undefined)e.pt.fromBufferAttribute(p,e.index)
      center.add(e.pt)
    }
    center.divideScalar(vertices.length)
    for(let i=0;i<vertices.length;i++){
      const {pt,tooth}=vertices[i],k=5*i
      a.subVectors(center,pt)
      b.copy(pt).toArray(attr.array,k*3)
      b.addScaledVector(inside,.08+tooth*.13).addScaledVector(a,.028).toArray(attr.array,(k+1)*3)
      b.addScaledVector(inside,.41+tooth*.21).addScaledVector(a,.06).toArray(attr.array,(k+2)*3)
      b.addScaledVector(inside,.29).addScaledVector(a,.15).toArray(attr.array,(k+3)*3)
      b.copy(center).add(inside).toArray(attr.array,(k+4)*3)
    }
    attr.needsUpdate=true
    geo.computeVertexNormals()
  }
  draw()
  return {lip,draw,material}
}

export function ripSkin(split,pose,bindings,drop){
  const {base,active,applies,axis,distance,record}=split
  const frame=new T.Group()
  frame.name='Detached skin'
  const root=new T.Group()
  root.position.copy(base.position).sub(pose.position).applyQuaternion(pose.quaternion.clone().invert())
  root.quaternion.copy(pose.quaternion).invert().multiply(base.quaternion)
  frame.add(root)
  let edgeCount=0
  for(const s of active){
    if(!applies(s))continue
    const {node}=s.link
    // When the last supporting rib goes, the whole remaining section
    // belongs to the loose body, including any older torn edges.
    if(s.free){
      node.traverse(m=>{if(bindings.has(m))bindings.get(m).moving=false})
      root.add(node)
      continue
    }
    const output=new T.Group()
    output.name=s.name+' • sheared'
    const list=[]
    node.traverse(m=>{if(m.isMesh&&bindings.has(m))list.push(m)})
    for(const mesh of list){
      const state=bindings.get(mesh)
      const {material}=state
      const source=mesh.geometry
      const {negative,positive,edges}=sliceGeometry(source,distance,0,true,material)
      if(!positive)continue
      s.sliced=true
      if(!negative){
        state.moving=false
        output.add(mesh)
        continue
      }
      own.add(positive);own.add(negative)
      const part=new T.Mesh(positive,mesh.material)
      part.name=mesh.name
      part.castShadow=mesh.castShadow;part.receiveShadow=mesh.receiveShadow
      output.add(part)
      const mapping=negative.userData.remap
      delete positive.userData.remap
      delete negative.userData.remap
      const rest=new Float32Array(mapping.ids.length*3)
      sample(mapping,material,rest)
      const old=state.draw,prev=source.attributes,next=negative.attributes
      const previousPosition=prev.position.array,previousNormal=prev.normal.array
      if(edges.length&&mesh.name==='Monocoque'){
        edgeCount+=edges.length
        const depth=Math.abs(axis.x)>.7?.22:.45
        output.add(edgeSkin(positive,edges,axis,1,depth).lip)
        const cap=edgeSkin(negative,edges,axis,-1,depth,rest)
        const rim={material:cap.material,draw:cap.draw,moving:true}
        bindings.set(cap.lip,rim)
        s.draw.push(table=>{if(rim.moving)rim.draw(table)})
        node.add(cap.lip)
      }
      drop(mesh)
      mesh.geometry=negative
      negative.boundingSphere=new T.Sphere(v(),22)
      next.position.setUsage(T.DynamicDrawUsage)
      next.normal.setUsage(T.DynamicDrawUsage)
      state.material=rest
      state.draw=table=>{
        old(table)
        sample(mapping,previousPosition,next.position.array)
        sample(mapping,previousNormal,next.normal.array)
        next.position.needsUpdate=next.normal.needsUpdate=true
      }
    }
    if(output.children.length)root.add(output)
  }
  record.edges=edgeCount
  return {frame,half:centerCut(frame,pose)}
}

// Even an ordinary mount failure can release only the remnant of a
// previously sliced part. Base the collider and its velocity on that
// remnant instead of using the original panel's full dimensions.
export function centerCut(frame,pose){
  frame.updateMatrixWorld(true)
  const box=new T.Box3().setFromObject(frame,true)
  const center=box.getCenter(v())
  const half=box.getSize(v()).multiplyScalar(.5).clampScalar(.08,10)
  for(const root of frame.children)root.position.sub(center)
  center.applyQuaternion(pose.quaternion)
  pose.position.add(center)
  pose.velocity.add(v().crossVectors(pose.spin,center))
  return half
}
