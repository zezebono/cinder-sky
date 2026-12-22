// Local skin damage in the airframe frame. A grazing hit stretches the
// opening along the incoming tangent. Both sides of a UV or panel seam
// evaluate the same displacement and refine the same physical edges.
import * as T from 'three'
import {sliceGeometry} from './slice.js'
import {ownCut,disposeCut} from './rip.js'
const v=(...xyz)=>new T.Vector3(...xyz)
const steel=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,
  metalness:.62,roughness:.56,fog:false})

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
  const parts=src.groups.length?src.groups:[{start:0,count:ix?.length??count}]
  for(const group of parts){
    const start=indices.length
    for(let i=group.start;i<group.start+group.count;i+=3)
      triangle(ix?ix[i]:i,ix?ix[i+1]:i+1,ix?ix[i+2]:i+2)
    if(src.groups.length)groups.push({start,count:indices.length-start,materialIndex:group.materialIndex})
  }
  if(!splits.length)return src
  const g=new T.BufferGeometry()
  g.setIndex(indices)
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

function fold(g,displace){
  const {position,normal}=g.attributes
  const p=v(),n=v()
  for(let i=0;i<position.count;i++){
    p.fromBufferAttribute(position,i)
    if(normal)n.fromBufferAttribute(normal,i)
    if(!displace(p,normal?n:null))continue
    position.setXYZ(i,p.x,p.y,p.z)
    if(normal)normal.setXYZ(i,n.x,n.y,n.z)
  }
  position.needsUpdate=true
  if(normal)normal.needsUpdate=true
  g.computeBoundingBox()
  g.computeBoundingSphere()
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

export function puncture(meshes,hit,{depth,radius,hole,incidence}){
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
  const reach=Math.max(along,hole*stretch*1.75)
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
      const cut=sliceGeometry(refined,field)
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
    fold(next,displace)
  }
  return {rims,edges}
}
