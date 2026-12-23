// Local skin damage in the airframe frame. A grazing hit stretches the
// opening along the incoming tangent. Both sides of a UV or panel seam
// evaluate the same displacement and refine the same physical edges.
import * as T from 'three'
import {sliceOpening} from './slice.js'
import {ownCut,disposeCut} from './rip.js'
const v=(...xyz)=>new T.Vector3(...xyz)
const steel=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,
  metalness:.62,roughness:.56,fog:false})

// Both opaque aircraft skins reserve COLOR_0.a = 1. scars.js decodes
// the nearest contour, keeping previous strikes on overlapping patches.
export function markCut(paint,i,d,width){
  if(d<width)paint.setW(i,Math.min(paint.getW(i),.6+.4*d/width))
}

// Match the rolled rim's position, normal and RGB layout for compilation.
export function punctureSample(){
  const g=new T.PlaneGeometry()
  g.deleteAttribute('uv')
  g.setAttribute('color',new T.Float32BufferAttribute(12,3))
  return new T.Mesh(g,steel)
}

// Opposite bits mark the six half spaces outside the current operation.
// Reject whole triangles on the same side before subdividing or ray tests.
function outside(p,from,to,pad){
  const low=v().copy(from).min(to).addScalar(-pad)
  const high=v().copy(from).max(to).addScalar(pad)
  const classify=(x,y,z)=>(x<low.x?1:x>high.x?2:0)|(y<low.y?4:y>high.y?8:0)|(z<low.z?16:z>high.z?32:0)
  const code=new Uint8Array(p.count)
  for(let i=0;i<p.count;i++){
    code[i]=classify(p.getX(i),p.getY(i),p.getZ(i))
  }
  return {code,classify}
}

// A small impact can fall entirely inside one large triangle. Refine
// only nearby edges, independently of their facing or triangle order.
// Shared midpoints are interpolated once in each attribute channel.
function refine(src,hit,reach,width,step){
  const {position:p}=src.attributes
  const count=p.count,ix=src.index?.array
  const {code,classify}=outside(p,hit,hit,reach)
  const splits=[],cache=new Map(),indices=[],groups=[]
  const a=v(),b=v()
  const flags=i=>i<count?code[i]:splits[i-count].code
  function read(i,out){
    return i<count?out.fromBufferAttribute(p,i):out.copy(splits[i-count].point)
  }
  function length(i,j){
    if(flags(i)&flags(j))return 0
    read(i,a);read(j,b)
    const len=a.distanceToSquared(b)
    if(len<=step*step)return 0
    const d=a.lerp(b,.5).distanceToSquared(hit)
    // Grow the target edge length smoothly outside the torn rim.
    if(d>width*width+len*2.8||d>2*reach*reach+len*.5)return 0
    return len
  }
  function mid(i,j){
    const key=Math.min(i,j)*4294967296+Math.max(i,j)
    const used=cache.get(key)
    if(used!==undefined)return used
    const id=count+splits.length
    const pt=read(i,a).lerp(read(j,b),.5).clone()
    splits.push({i,j,point:pt,code:classify(pt.x,pt.y,pt.z)})
    cache.set(key,id)
    return id
  }
  function triangle(i,j,k){
    if(flags(i)&flags(j)&flags(k)){indices.push(i,j,k);return}
    const x=length(i,j),y=length(j,k),z=length(k,i)
    if(!x&&!y&&!z){indices.push(i,j,k);return}
    if(x>=y&&x>=z){
      const m=mid(i,j)
      triangle(i,m,k);triangle(m,j,k)
    }else if(y>=z){
      const m=mid(j,k)
      triangle(j,m,i);triangle(m,k,i)
    }else{
      const m=mid(k,i)
      triangle(k,m,j);triangle(m,i,j)
    }
  }
  // Keep distant triangles in the source buffer. Record where each run
  // belongs relative to the small list of indices near the impact.
  const runs=[]
  let kept=0
  function retain(start,end){
    if(start===end)return
    runs.push({start,end,after:indices.length})
    kept+=end-start
  }
  const parts=src.groups.length?src.groups:[{start:0,count:ix?.length??count}]
  for(const group of parts){
    const start=kept+indices.length,end=group.start+group.count
    let run=group.start
    for(let i=group.start;i<end;i+=3){
      const j=ix?ix[i]:i,k=ix?ix[i+1]:i+1,l=ix?ix[i+2]:i+2
      if(code[j]&code[k]&code[l])continue
      retain(run,i)
      triangle(j,k,l)
      run=i+3
    }
    retain(run,end)
    if(src.groups.length)groups.push({start,count:kept+indices.length-start,materialIndex:group.materialIndex})
  }
  if(!splits.length)return src
  const g=new T.BufferGeometry()
  // The final midpoint is referenced, so the maximum index is known.
  // Three reserves 65535 for primitive restart.
  const Index=count+splits.length>65535?T.Uint32BufferAttribute:T.Uint16BufferAttribute
  const index=new Index(kept+indices.length,1)
  let readAt=0,writeAt=0
  for(const {start,end,after} of runs){
    while(readAt<after)index.array[writeAt++]=indices[readAt++]
    if(ix)index.array.set(ix.subarray(start,end),writeAt)
    else for(let i=start;i<end;i++)index.array[writeAt+i-start]=i
    writeAt+=end-start
  }
  while(readAt<indices.length)index.array[writeAt++]=indices[readAt++]
  g.setIndex(index)
  g.groups=groups
  const mapping=new Int32Array(count+splits.length).fill(-1)
  if(src.userData.sourceIndex)mapping.set(src.userData.sourceIndex)
  else for(let i=0;i<count;i++)mapping[i]=i
  g.userData.sourceIndex=mapping
  for(const [name,attr] of Object.entries(src.attributes)){
    const n=attr.itemSize
    const out=new T.BufferAttribute(new attr.array.constructor(mapping.length*n),n,attr.normalized)
    out.array.set(attr.array)
    for(let k=0;k<splits.length;k++){
      const {i,j}=splits[k]
      for(let c=0;c<n;c++)out.setComponent(k+count,c,(out.getComponent(i,c)+out.getComponent(j,c))*.5)
      if(name==='normal'||name==='tangent'){
        a.fromBufferAttribute(out,k+count).normalize()
        out.setXYZ(k+count,a.x,a.y,a.z)
      }
    }
    g.setAttribute(name,out)
  }
  return g
}

// Find the back skin directly beneath the contact. A thin wing bends less
// than a thick fuselage and its far face need not open with the front one.
function behind(meshes,hit,n,limit){
  const ray=new T.Ray(hit,n.clone().negate()),q=v(),a=v(),b=v(),c=v()
  let depth=limit
  for(const mesh of meshes){
    if(mesh.name==='Puncture lip')continue
    const g=mesh.geometry,p=g.attributes.position,ix=g.index?.array
    if(!ray.intersectsBox(g.boundingBox))continue
    const {code}=outside(p,hit,ray.at(depth,q),.0001)
    const count=ix?.length??p.count
    for(let i=0;i<count;i+=3){
      const j=ix?ix[i]:i,k=ix?ix[i+1]:i+1,l=ix?ix[i+2]:i+2
      if(code[j]&code[k]&code[l])continue
      a.fromBufferAttribute(p,j)
      b.fromBufferAttribute(p,k)
      c.fromBufferAttribute(p,l)
      if(!ray.intersectTriangle(a,b,c,false,q))continue
      const d=q.distanceTo(hit)
      if(d>.012&&d<depth)depth=d
    }
  }
  return depth
}

function fold(g,displace,hit,limitSq){
  const {position,normal}=g.attributes
  const p=v(),n=v()
  for(let i=0;i<position.count;i++){
    p.fromBufferAttribute(position,i)
    if(p.distanceToSquared(hit)>limitSq)continue
    if(normal)n.fromBufferAttribute(normal,i)
    if(!displace(p,normal?n:null))continue
    position.setXYZ(i,p.x,p.y,p.z)
    if(normal)normal.setXYZ(i,n.x,n.y,n.z)
  }
  position.needsUpdate=true
  if(normal)normal.needsUpdate=true
}

// Roll the sheared edge inward. Leave the centre open so that later
// traces can physically pass through the missing sheet.
function rolled(edges,displace,hit,n,u,w,hole,thickness){
  const points=new Map(),positions=[],index=[],colors=[]
  const tones=[0x98938d,0xc4b4a0,0x55453b,0x171414,0x090909].map(t=>new T.Color(t))
  const p=v(),radial=v(),d=v()
  const drop=Math.min(thickness*.29,hole*.92)
  function edge(pt){
    if(points.has(pt))return points.get(pt)
    const id=positions.length/3
    points.set(pt,id)
    d.subVectors(pt,hit)
    const phase=Math.atan2(d.dot(w),d.dot(u))
    const tooth=.65*Math.sin(phase*11)+.35*Math.cos(phase*23)
    radial.copy(d).projectOnPlane(n).normalize()
    p.set(Math.fround(pt.x),Math.fround(pt.y),Math.fround(pt.z))
    displace(p)
    for(const [i,color] of tones.entries()){
      positions.push(p.x,p.y,p.z)
      colors.push(color.r,color.g,color.b)
      if(i===0)p.addScaledVector(radial,-hole*.065).addScaledVector(n,drop*(.085+.07*tooth))
      if(i===1)p.addScaledVector(radial,-hole*(.085+.04*tooth)).addScaledVector(n,-drop*.18)
      if(i===2)p.addScaledVector(radial,-hole*.055).addScaledVector(n,-drop*(.29+tooth*.18))
      if(i===3)p.addScaledVector(radial,hole*.08).addScaledVector(n,-drop*(.49+tooth*.22))
    }
    return id
  }
  for(const pair of edges){
    const i=edge(pair[0]),j=edge(pair[1])
    for(let k=0;k<4;k++)index.push(i+k,j+k,i+k+1,i+k+1,j+k,j+k+1)
  }
  const g=ownCut(new T.BufferGeometry())
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  g.setIndex(index)
  g.userData.sourceIndex=new Int32Array(positions.length/3).fill(-1)
  g.computeVertexNormals()
  g.computeBoundingBox();g.computeBoundingSphere()
  const mesh=new T.Mesh(g,steel)
  mesh.name='Puncture lip'
  return mesh
}

export function puncture(meshes,hit,{depth,radius,hole,incidence},{deferBounds=false}={}){
  const rims=[]
  let edges=0
  if(!(radius>0))return {rims,edges}
  const n=hit.normal.clone().normalize()
  const u=hit.direction.clone().projectOnPlane(n)
  if(u.lengthSq()<1e-8)u.set(Math.abs(n.x)<.9?1:0,0,Math.abs(n.x)<.9?0:1).projectOnPlane(n)
  u.normalize()
  const w=v().crossVectors(n,u).normalize()
  const graze=1-T.MathUtils.clamp(incidence,0,1)
  const stretch=1+graze*1.57
  const along=radius*(1+.63*graze)
  // The sampled opening extends at most (sqrt(2) + .27) hole lengths
  // along the stretched axis. Use a slightly larger sphere for rejection.
  const opening=hole*stretch*1.75
  const reach=Math.max(along,opening)
  const near=meshes.filter(m=>{
    const g=m.geometry
    if(!g.boundingBox)g.computeBoundingBox()
    return !g.boundingBox.isEmpty()&&g.boundingBox.distanceToPoint(hit)<reach
  })
  const thickness=behind(near,hit,n,radius)
  const across=Math.min(radius*.72,thickness*.9)
  const wall=Math.min(.73*hole,thickness*.54)
  const amount=Math.min(depth,across*.51)
  const bend=n.clone().multiplyScalar(-amount).addScaledVector(u,amount*graze*.78)
  const r=v(),grad=v(),phase=hit.x*17+hit.y*21-hit.z*7
  function field(x,y,z){
    r.set(x-hit.x,y-hit.y,z-hit.z)
    if(r.lengthSq()>opening*opening)return hole
    const a=r.dot(u)/stretch-hole*.27*graze,b=r.dot(w),c=r.dot(n)
    const q=a*a+b*b+(c*hole/wall)**2
    if(q>hole*hole*2)return hole
    const angle=Math.atan2(b,a)
    const jag=.11*Math.sin(7*angle+phase)+.08*Math.sin(13*angle-phase)+.056*Math.cos(19*angle)
    return Math.sqrt(q)-hole*(1+jag)
  }
  function displace(p,normal){
    r.subVectors(p,hit)
    const x=r.dot(u),y=r.dot(w),z=r.dot(n)
    const f=1-(x/along)**2-(y/radius)**2-(z/across)**2
    if(f<=0)return false
    const ripple=x*12+y*18+phase
    const g=.95+.05*Math.sin(ripple)
    p.addScaledVector(bend,f*f*f*g)
    if(normal){
      // Rank-one deformation gradient. Preserve the original smooth
      // normals in the unaffected parts of the triangle mesh.
      grad.copy(u).multiplyScalar(x/(along*along)).addScaledVector(w,y/(radius*radius))
        .addScaledVector(n,z/(across*across)).multiplyScalar(-6*f*f*g)
      const wave=.05*f*f*f*Math.cos(ripple)
      grad.addScaledVector(u,12*wave).addScaledVector(w,18*wave)
      normal.addScaledVector(grad,-bend.dot(normal)/Math.max(.18,1+grad.dot(bend))).normalize()
    }
    return true
  }
  for(const mesh of near){
    const src=mesh.geometry
    const refined=refine(src,hit,reach,hole*stretch*1.45,Math.max(.012,hole*.32,radius*.031))
    let next=refined
    if(hole>0){
      // Encode the signed contour on the local copy BEFORE clipping. The
      // slicer's own interpolation puts zero at the lip even across UV seams.
      const paint=refined.attributes.color
      const coat=paint?.itemSize===4&&mesh.material.name.startsWith('Skin.')
      const cut=sliceOpening(refined,coat?(x,y,z,i)=>{
        const d=field(x,y,z)
        markCut(paint,i,d,hole)
        return d
      }:field)
      if(coat&&cut.positive===src)paint.needsUpdate=true
      next=cut.positive
      if(!next){
        next=new T.BufferGeometry()
        next.setAttribute('position',new T.Float32BufferAttribute([],3))
        next.setIndex([])
        next.userData.sourceIndex=new Int32Array()
      }
      if(cut.edges.length&&mesh.name!=='Puncture lip'){
        const rim=rolled(cut.edges,displace,hit,n,u,w,hole,thickness)
        rim.userData.panel=mesh.userData.panel??hit.panel
        rims.push(rim)
        edges+=cut.edges.length
      }
    }
    if(next!==src){
      disposeCut(mesh)
      mesh.geometry=ownCut(next)
    }
    // The long axis encloses the entire dent. Avoid reading normals
    // and projecting most of a large panel into the dent's local frame.
    fold(next,displace,hit,along*along+1e-9)
    // Air damage refreshes both bounds after any further bending or separation.
    if(!deferBounds){
      next.computeBoundingBox()
      next.computeBoundingSphere()
    }
  }
  return {rims,edges}
}
