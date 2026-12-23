// Bind the visible skin, canopy, internal fittings and control surfaces to
// the same moving ribs. No rotations, release order or poses are animated.
import * as T from 'three'
import {ripSkin,disposeCut,centerCut,ownCut} from './rip.js'
import {profile,structure,survivingProfile} from './truss.js'
import {drawRibs} from './skinRibs.js'
const v=(...a)=>new T.Vector3(...a)
const cache=new WeakMap(),owners=new WeakSet(),seams=new WeakMap()
const stride=19,bindings=new WeakMap()
const identity=new T.Matrix4()

// Compact each indexed part once. The intact craft shares attributes across
// partitions. A torn wing must be free to move its side of the seam alone.
function bind(mesh,part,spec,bounds){
  const source=mesh.geometry
  const p=source.attributes.position
  const saved=cache.get(source)
  if(saved&&saved.version===p.version&&saved.bounds===bounds)return saved
  const {axis,rows}=spec
  const map=new Uint32Array(p.count),index=source.index?.array
  const count=index?.length??p.count
  const unique=new Uint32Array(Math.min(p.count,count))
  const indices=new Uint32Array(count)
  let size=0
  for(let j=0;j<count;j++){
    const i=index?index[j]:j
    if(!map[i]){unique[size++]=i;map[i]=size}
    indices[j]=map[i]-1
  }
  const geometry=new T.BufferGeometry()
  geometry.setIndex(new T.BufferAttribute(size>65535?indices:new Uint16Array(indices),1))
  for(const [name,a] of Object.entries(source.attributes)){
    if(name==='position'||name==='normal')continue
    const data=new a.array.constructor(size*a.itemSize)
    let j=0
    for(let i=0;i<size;i++)for(let k=0;k<a.itemSize;k++)data[j++]=a.array[unique[i]*a.itemSize+k]
    geometry.setAttribute(name,new T.BufferAttribute(data,a.itemSize,a.normalized))
  }
  const data=new Float32Array(size*8),material=new Float32Array(size*3)
  const point=v(),n=v(),m=new T.Matrix4().compose(mesh.position.clone().add(part.position),mesh.quaternion,mesh.scale)
  const normals=new T.Matrix3().getNormalMatrix(m)
  const outer=mesh.name==='Monocoque'
  for(let i=0;i<size;i++){
    const j=unique[i]
    point.fromBufferAttribute(p,j).applyMatrix4(m)
    point.toArray(material,i*3)
    n.fromBufferAttribute(source.attributes.normal,j).applyMatrix3(normals).normalize()
    const {x,y,z}=point,d=point[axis],u=axis==='x'?y:x,w=axis==='z'?y:z
    let r=0
    const sign=Math.sign(rows[1][0]-rows[0][0])
    while(r<rows.length-2&&(d-rows[r+1][0])*sign>0)r++
    const a=rows[r],b=rows[r+1],t=(d-a[0])/(b[0]-a[0])
    const lo=a[1]+t*(b[1]-a[1]),hi=a[2]+t*(b[2]-a[2])
    const bottom=a[3]+t*(b[3]-a[3]),top=a[4]+t*(b[4]-a[4])
    const k=i*8
    data[k]=r*stride
    data[k+1]=t
    data[k+2]=(u-lo)/(hi-lo)-.5
    data[k+3]=(w-bottom)/(top-bottom)-.5
    data[k+4]=n.x;data[k+5]=n.y;data[k+6]=n.z
    // Fine folds are cosmetic. Amplitude comes from local plastic work.
    data[k+7]=outer?.055*(Math.sin(8.8*z+4.7*x+2.1*y)+.43*Math.sin(x*13-z*6)):0
  }
  // A hit may already have compacted or torn this panel in the air.
  // Its local indices cannot be welded to unrelated original GLB indices.
  const sourceIds=source.userData.sourceIndex
  const ids=sourceIds?new Int32Array(size):unique.subarray(0,size)
  if(sourceIds)for(let i=0;i<size;i++)ids[i]=sourceIds[unique[i]]
  geometry.userData.sourceIndex=ids
  const rest={geometry,data,size,material,bounds,version:p.version}
  // Keep only buffer identities, never another copy of the factory skin.
  if(index&&!sourceIds&&!bounds&&m.equals(identity)){
    rest.inputs={index}
    for(const [key,a] of Object.entries(source.attributes))rest.inputs[key]=a.array
  }
  cache.set(source,rest)
  return rest
}

// bind already remapped factory indices and transformed and normalized the
// skin. Copy into independently disposable floats for the first airborne hit.
// Leave edited panels, other transforms and other formats to compact().
export function copyPreparedPanel(source,matrix){
  const rest=cache.get(source),inputs=rest?.inputs
  if(!inputs||!matrix.equals(identity)||source.userData.sourceIndex||
    source.index?.array!==inputs.index||source.index.version)return null
  const {geometry,data,size,material}=rest
  const attrs=source.attributes
  if(attrs.position?.itemSize!==3||attrs.normal?.itemSize!==3||attrs.tangent)return null
  const entries=Object.entries(attrs)
  for(const [key,a] of entries){
    if(a.version||a.isInterleavedBufferAttribute||a.array!==inputs[key])return null
    if(key==='position'||key==='normal'){
      if(!(a.array instanceof Float32Array)||a.normalized)return null
    }else{
      const saved=geometry.attributes[key]
      if(!saved||a.itemSize!==saved.itemSize||a.normalized!==saved.normalized)return null
      if(!(a.array instanceof Float32Array&&!a.normalized)&&
        !(a.array instanceof Uint16Array&&a.normalized&&!a.isFloat16BufferAttribute))return null
    }
  }
  const g=ownCut(new T.BufferGeometry())
  g.setIndex(new T.BufferAttribute(new inputs.index.constructor(geometry.index.array),1))
  g.userData.sourceIndex=new Int32Array(geometry.userData.sourceIndex)
  g.groups=source.groups.map(x=>({...x}))
  for(const [key,a] of entries){
    let out
    if(key==='position')out=material.slice()
    else if(key==='normal'){
      out=new Float32Array(size*3)
      for(let i=0,k=4;i<out.length;i+=3,k+=8){
        out[i]=data[k];out[i+1]=data[k+1];out[i+2]=data[k+2]
      }
    }else{
      out=new Float32Array(geometry.attributes[key].array)
      if(a.normalized)for(let i=0;i<out.length;i++)out[i]/=65535
    }
    const attr=new T.BufferAttribute(out,a.itemSize)
    if(key==='position'||key==='normal')attr.needsUpdate=true
    g.setAttribute(key,attr)
  }
  return g
}

// Air hits replace or mutate just the affected panels. Spread the new
// bindings over subsequent flight frames. Another strike invalidates
// the position version or the shortened section's bounds. If the ground
// arrives first, allocate() finishes the same work synchronously.
export function* prepareEdits(shell,jet){
  for(const part of shell.children){
    if(!part.visible)continue
    const bounds=part.userData.airBounds
    const spec=survivingProfile(part.name,jet,bounds)
    if(!spec)continue
    for(const mesh of part.children)if(mesh.isMesh){
      const old=cache.get(mesh.geometry)
      if(bind(mesh,part,spec,bounds)!==old)yield
    }
  }
}
export function prepareCreases(shell,jet){
  const panels=[]
  let capacity=0
  for(const part of shell.children){
    const spec=profile(part.name,jet)
    if(!spec)continue
    for(const mesh of part.children)if(mesh.isMesh){
      const {geometry}=bind(mesh,part,spec)
      if(mesh.name==='Monocoque'){
        panels.push(geometry.userData.sourceIndex)
        capacity=Math.max(capacity,mesh.geometry.attributes.position.count)
      }
    }
  }
  // Only vertices shared by factory panels can ever be welded. A cut
  // preserves these IDs and gives new edge vertices the sentinel -1.
  const count=new Uint8Array(capacity)
  for(const ids of panels)for(let i=0;i<ids.length;i++)count[ids[i]]++
  for(const ids of panels){
    const candidates=[]
    for(let i=0;i<ids.length;i++)if(count[ids[i]]>1)candidates.push(i)
    seams.set(ids,Uint32Array.from(candidates))
  }
}

function allocate(mesh,s){
  const {geometry:src,size,data,material}=bind(mesh,s.link.part,s.spec,s.link.airBounds)
  const geo=new T.BufferGeometry()
  for(const key in src.attributes)geo.setAttribute(key,src.attributes[key])
  geo.setIndex(src.index)
  geo.userData.sourceIndex=src.userData.sourceIndex
  const p=new T.BufferAttribute(new Float32Array(size*3),3).setUsage(T.DynamicDrawUsage)
  const normal=new T.BufferAttribute(new Float32Array(size*3),3).setUsage(T.DynamicDrawUsage)
  geo.setAttribute('position',p);geo.setAttribute('normal',normal)
  geo.boundingSphere=new T.Sphere(v(),20)
  // Ownership of any airborne edits passed to this falling copy.
  disposeCut(mesh)
  mesh.geometry=geo
  mesh.position.set(0,0,0);mesh.quaternion.identity();mesh.scale.setScalar(1)
  owners.add(geo)
  const a=p.array,b=normal.array
  const draw=table=>{
    drawRibs(data,table,a,b)
    p.needsUpdate=normal.needsUpdate=true
  }
  const state={draw,material,moving:true}
  bindings.set(mesh,state)
  return table=>{if(state.moving)state.draw(table)}
}
function drop(mesh){
  if(!mesh.isMesh||disposeCut(mesh))return
  // Ordinary cloned scraps also own a render object. Release its
  // listeners, leaving their shared source buffers and materials intact.
  mesh.dispose()
  const g=mesh.geometry
  if(!owners.delete(g))return
  g.setIndex(null)
  for(const name of Object.keys(g.attributes))if(name!=='position'&&name!=='normal')g.deleteAttribute(name)
  g.dispose()
  g.attributes.position.dispose()
  g.attributes.normal.dispose()
}
export function disposeCreases(group){group.traverse(drop)}

const inverse=new T.Quaternion(),center=v(),u=v(),w=v(),d=v(),axis=v(),across=v(),out=v()
const transform=new T.Matrix4(),normalMatrix=new T.Matrix3()
function poseRibs(s,h,force){
  const {ribs,table,spec}=s
  inverse.copy(h.quaternion).invert()
  let change=0
  for(let i=0;i<ribs.length;i++){
    const [a,b,c,e]=ribs[i],k=i*stride
    center.copy(a.p).add(b.p).add(c.p).add(e.p).multiplyScalar(.25).sub(h.position).applyQuaternion(inverse)
    u.copy(b.p).sub(a.p).add(e.p).sub(c.p).multiplyScalar(.5).applyQuaternion(inverse)
    w.copy(c.p).sub(a.p).add(e.p).sub(b.p).multiplyScalar(.5).applyQuaternion(inverse)
    change=Math.max(change,Math.abs(center.x-table[k]),Math.abs(center.y-table[k+1]),Math.abs(center.z-table[k+2]),
      Math.abs(u.y-table[k+4]),Math.abs(w.y-table[k+7]))
    center.toArray(table,k);u.toArray(table,k+3);w.toArray(table,k+6)
    table[k+18]=Math.min(1,(a.dent+b.dent+c.dent+e.dent)*.43)
  }
  if(!force&&change<.0003)return false
  const {rows}=spec
  for(let i=0;i<ribs.length;i++){
    const k=i*stride,row=rows[i],prev=Math.max(0,i-1),next=Math.min(ribs.length-1,i+1)
    const a=rows[prev],b=rows[next]
    u.fromArray(table,k+3).multiplyScalar(1/(row[2]-row[1]))
    w.fromArray(table,k+6).multiplyScalar(1/(row[4]-row[3]))
    d.fromArray(table,next*stride).sub(center.fromArray(table,prev*stride))
    d.addScaledVector(u,.5*(a[1]+a[2]-b[1]-b[2])).addScaledVector(w,.5*(a[3]+a[4]-b[3]-b[4]))
      .multiplyScalar(1/(b[0]-a[0]))
    axis.copy(spec.axis==='x'?d:u)
    across.copy(spec.axis==='x'?u:spec.axis==='y'?d:w)
    out.copy(spec.axis==='z'?d:w)
    transform.makeBasis(axis,across,out)
    normalMatrix.getNormalMatrix(transform)
    for(let j=0;j<3;j++)center.fromArray(normalMatrix.elements,j*3).normalize().toArray(table,k+9+j*3)
  }
  return true
}
function deform(s,h){
  poseRibs(s,h,true)
  for(const draw of s.draw)draw(s.table)
}
function expose(s,skin,lost){
  const node=s.link.node
  const trim=node.getObjectByName('Torn edges')
  if(trim)trim.traverse(drop)
  skin.expose(node,lost)
  s.draw.length=s.surfaces
  node.getObjectByName('Torn edges')?.traverse(m=>{if(m.isMesh)s.draw.push(allocate(m,s))})
}

// Two adjacent partitions can skin the same vertex from different ribs.
// A shared index is one physical point until its fasteners fail. Rebuild
// the small seam list only on fracture, never across two separate bodies.
function welds(parts){
  const skins=[]
  let capacity=0
  for(const s of parts){
    const src=s.link.part.getObjectByName('Monocoque')
    if(!src)continue
    capacity=Math.max(capacity,src.geometry.attributes.position.count)
    const skin=s.link.node.getObjectByName('Monocoque')
    if(skin){
      const g=skin.geometry,ids=g.userData.sourceIndex
      skins.push({a:g.attributes.position.array,ids,candidates:seams.get(ids)})
    }
  }
  if(skins.length<2)return ()=>{}
  const count=new Uint8Array(capacity),shared=new Map()
  for(const {ids,candidates} of skins){
    if(candidates)for(let j=0;j<candidates.length;j++)count[ids[candidates[j]]]++
    else for(let i=0;i<ids.length;i++)if(ids[i]>=0)count[ids[i]]++
  }
  for(const {a,ids,candidates} of skins){
    const n=candidates?.length??ids.length
    for(let j=0;j<n;j++){
      const i=candidates?candidates[j]:j,id=ids[i]
      if(id<0||count[id]<2)continue
      if(!shared.has(id))shared.set(id,[])
      shared.get(id).push({a,i:i*3})
    }
  }
  return ()=>{
    for(const ties of shared.values()){
      let x=0,y=0,z=0
      for(const {a,i} of ties){x+=a[i];y+=a[i+1];z+=a[i+2]}
      const m=1/ties.length
      for(const {a,i} of ties){a[i]=x*m;a[i+1]=y*m;a[i+2]=z*m}
    }
  }
}

// Sample the same two fuselage cross sections that carry the visible skin.
// A severed corner can still be present for skinning a cut edge, but must
// not pull a fuel leak off the surviving ribs.
export function bodyAnchor(body,local,out){
  const {ribs,spec:{rows}}=body
  const live=body.liveRibs??ribs
  if(!live.length)return false
  let a=ribs.indexOf(live[0]),b=a
  for(const rib of live){
    b=ribs.indexOf(rib)
    if(rows[b][0]>=local.z)break
    a=b
  }
  const t=a===b?0:T.MathUtils.clamp((local.z-rows[a][0])/(rows[b][0]-rows[a][0]),0,1)
  out.setScalar(0)
  let total=0
  for(let i=0;i<(a===b?1:2);i++){
    const j=i?b:a
    const [,left,right,bottom,top]=rows[j]
    const u=T.MathUtils.clamp((local.x-left)/(right-left),0,1)
    const w=T.MathUtils.clamp((local.y-bottom)/(top-bottom),0,1)
    for(let k=0;k<4;k++){
      const node=ribs[j][k]
      if(node.gone)continue
      const weight=(i?t:1-t)*(k&1?u:1-u)*(k&2?w:1-w)
      out.addScaledVector(node.p,weight)
      total+=weight
    }
  }
  if(!total)return false
  out.divideScalar(total)
  return true
}

export function buckle(group,item,ground,release,{clipWreck,beforeDraw}={}){
  const {skin}=item
  const {advance,sections,report}=structure(item,ground)
  for(const s of sections.values()){
    const {node}=s.link
    group.add(node)
    node.position.set(0,0,0);node.quaternion.identity()
    s.table=new Float64Array(s.ribs.length*stride)
    s.pending=new Float64Array(s.table.length)
    s.draw=node.children.filter(m=>m.isMesh).map(m=>allocate(m,s))
    s.surfaces=s.draw.length
    expose(s,skin,skin.lost)
  }
  let weld,first=true
  function flush(){
    for(const s of sections.values())if(!s.free&&s.dirty){
      for(const draw of s.draw)draw(s.pending)
      s.dirty=false
    }
    weld()
  }
  function update(chunk,dt){
    if(chunk.sleeping)return
    let refresh=first
    first=false
    advance(dt,chunk.h,(joint,{torn,pose,split})=>{
      refresh=true
      if(split){
        for(const s of split.active)deform(s,split.base)
        // The split still refers to the old set, including parts about
        // to detach. Several joint failures can precede one visible seam.
        weld??=welds(split.active)
        weld()
        const {frame,half}=ripSkin(split,pose,bindings,drop)
        joint.half=half
        weld=null
        release(chunk,joint,frame,pose)
        return
      }
      const rest=new Set([...skin.lost,...sections.keys()])
      for(const s of torn){
        skin.lost.add(s.name)
        rest.delete(s.name)
      }
      const frame=new T.Group()
      for(const s of torn){
        // Rebuilding a full factory seam would bridge an existing cut
        // and discard the callbacks that hold its folded edge in place.
        if(!s.sliced)expose(s,skin,rest)
        deform(s,pose)
        frame.add(s.link.node)
      }
      for(const s of sections.values())if(!s.free&&!s.sliced)expose(s,skin,skin.lost)
      welds(torn)()
      weld=null
      if(torn.some(s=>s.sliced))joint.half=centerCut(frame,pose)
      release(chunk,joint,frame,pose)
    })
    if(refresh)clipWreck?.(group)
    weld??=welds([...sections.values()].filter(s=>!s.free))
    // Physics, cuts and detached pieces above always use the exact pose
    // at separation. Only the surviving skin can wait until a frame is
    // drawn. A partly stationary seam still needs the last welded pose.
    let moved=false,still=false
    for(const s of sections.values())if(!s.free){
      s.changed=poseRibs(s,chunk.h,refresh)
      if(s.changed)moved=true
      else still=true
    }
    if(!moved)return
    if(still&&beforeDraw?.has(flush))flush()
    for(const s of sections.values())if(!s.free&&s.changed){
      s.pending.set(s.table)
      s.dirty=true
    }
    if(beforeDraw)beforeDraw.add(flush)
    else flush()
  }
  return {update,report,body:sections.get('body'),flush}
}
