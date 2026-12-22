// Extract a paint-matched panel from an indexed surface. The outline is
// counterclockwise in XZ. Facing chooses the upper (+1) or lower (-1) skin.
// Coordinates stay in the original local frame so procedural paint, UV
// seams and smooth normals remain continuous when the panel is at rest.
import {BufferAttribute,BufferGeometry,Vector3} from 'three'

// An optional roll puts the clipping plane tangent to a sloping flank.
// Only the clip coordinates and returned rim use that frame. All output
// attributes, including paint and positions, come from the untouched mesh.
export function splitPatch(geometry,outline,topY,facing=1,roll=0){
  const src=geometry.attributes.position,idx=geometry.index.array
  const pos=roll?new BufferAttribute(new Float64Array(src.count*3),3):src
  if(roll){
    const c=Math.cos(roll),s=Math.sin(roll)
    for(let i=0;i<src.count;i++){
      const x=src.getX(i),y=src.getY(i)
      pos.setXYZ(i,c*x-s*y,s*x+c*y,src.getZ(i))
    }
  }
  const xs=outline.map(p=>p[0]),zs=outline.map(p=>p[1])
  const x0=Math.min(...xs),x1=Math.max(...xs),z0=Math.min(...zs),z1=Math.max(...zs)
  const height=Math.max(x1-x0,z1-z0)*.65
  const planes=outline.map(([x,z],i)=>{
    const [u,v]=outline[(i+1)%outline.length]
    const dx=u-x,dz=v-z
    return {x,z,dx,dz,dist:p=>dx*(p.z-z)-dz*(p.x-x)}
  })
  const shellIndices=new Uint32Array(idx.length)
  let count=0
  const extra=[],panelVertices=[],panelIndices=[],outside=[],boundary=[],cut=[]
  function vertex(i){
    return {i,x:pos.getX(i),y:pos.getY(i),z:pos.getZ(i)}
  }
  function intersection(a,b,t){
    return {a,b,t,x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t}
  }
  function index(p,vertices,key){
    if(p[key]===undefined){
      p[key]=(vertices===extra?pos.count:0)+vertices.length
      vertices.push(p)
    }
    return p[key]
  }
  function add(loop,isPanel){
    if(loop.length<3)return
    const verts=isPanel?panelVertices:extra, key=isPanel?'panel':'shell'
    const triangles=isPanel?panelIndices:outside
    const ids=loop.map(p=>!isPanel && p.i!==undefined?p.i:index(p,verts,key))
    for(let j=2;j<ids.length;j++)triangles.push(ids[0],ids[j-1],ids[j])
  }
  // Reject the great majority of triangles without allocating anything.
  for(let i=0;i<idx.length;i+=3){
    const a=idx[i],b=idx[i+1],c=idx[i+2]
    const ax=pos.getX(a),bx=pos.getX(b),cx=pos.getX(c)
    const az=pos.getZ(a),bz=pos.getZ(b),cz=pos.getZ(c)
    if(Math.max(ax,bx,cx)<x0||Math.min(ax,bx,cx)>x1||
       Math.max(az,bz,cz)<z0||Math.min(az,bz,cz)>z1||
       facing*((bx-ax)*(cz-az)-(bz-az)*(cx-ax))>=0||
       Math.max(pos.getY(a),pos.getY(b),pos.getY(c))<topY-height||
       Math.min(pos.getY(a),pos.getY(b),pos.getY(c))>topY+height){
      shellIndices[count++]=a;shellIndices[count++]=b;shellIndices[count++]=c
      continue
    }
    let loop=[vertex(a),vertex(b),vertex(c)]
    const pieces=[]
    for(const {dist} of planes){
      const inside=[],removed=[]
      let prev=loop[loop.length-1],d=dist(prev)
      for(const p of loop){
        const h=dist(p)
        if(d*h<0){
          const point=intersection(prev,p,d/(d-h))
          inside.push(point);removed.push(point)
        }
        if(h>=0)inside.push(p)
        if(h<=0)removed.push(p)
        d=h;prev=p
      }
      if(removed.length>=3)pieces.push(removed)
      loop=inside
      if(loop.length<3)break
    }
    if(loop.length<3){
      shellIndices[count++]=a;shellIndices[count++]=b;shellIndices[count++]=c
      continue
    }
    for(const piece of pieces)add(piece,false)
    cut.push(loop)
  }

  // The art can contain overlapping skins. Keep the outermost faces in
  // the moving patch, without dragging a second layer along underneath.
  function covers(loop,p){
    let a=loop[loop.length-1]
    for(const b of loop){
      if(facing*((b.x-a.x)*(p.z-a.z)-(b.z-a.z)*(p.x-a.x))>1e-10)return false
      a=b
    }
    return true
  }
  for(const loop of cut){
    const mid=new Vector3()
    for(const p of loop)mid.add(p)
    mid.multiplyScalar(1/loop.length)
    if(cut.some(other=>{
      if(other===loop||!covers(other,mid))return false
      const [a,b,c]=other
      const normal=new Vector3().subVectors(b,a).cross(new Vector3().subVectors(c,a))
      return facing*normal.y>0 && normal.dot(new Vector3().subVectors(a,mid))>1e-6*Math.abs(normal.y)
    }))continue
    add(loop,true)
    for(const p of loop){
      for(let i=0;i<planes.length;i++){
        const {x,z,dx,dz,dist}=planes[i]
        if(Math.abs(dist(p))>1e-8)continue
        const t=((p.x-x)*dx+(p.z-z)*dz)/(dx*dx+dz*dz)
        const order=(i+t+planes.length+1e-7)%planes.length
        boundary.push({order,point:new Vector3(p.x,p.y,p.z)})
        break
      }
    }
  }
  const edge=[]
  for(const {point} of boundary.sort((a,b)=>a.order-b.order)){
    if(!edge.length||edge[edge.length-1].distanceToSquared(point)>1e-12)edge.push(point)
  }

  // Interpolate each source channel at the same edge fractions, including
  // normalized byte colours. Existing buffers are never modified.
  function build(vertices,original){
    const g=new BufferGeometry()
    for(const [name,attr] of Object.entries(geometry.attributes)){
      const n=attr.itemSize,Type=attr.array.constructor
      const out=new BufferAttribute(new Type((original+vertices.length)*n),n,attr.normalized)
      if(original){
        if(!attr.isInterleavedBufferAttribute)out.array.set(attr.array)
        else for(let i=0;i<original;i++){
          const start=i*attr.data.stride+attr.offset
          for(let k=0;k<n;k++)out.array[i*n+k]=attr.array[start+k]
        }
      }
      function value(p,k){
        if(p.i!==undefined)return attr.getComponent(p.i,k)
        return (1-p.t)*value(p.a,k)+p.t*value(p.b,k)
      }
      for(let i=0;i<vertices.length;i++){
        for(let k=0;k<n;k++)out.setComponent(original+i,k,value(vertices[i],k))
      }
      g.setAttribute(name,out)
    }
    return g
  }
  const shell=build(extra,pos.count),panel=build(panelVertices,0)
  const all=new Uint32Array(count+outside.length)
  all.set(shellIndices.subarray(0,count));all.set(outside,count)
  shell.setIndex(new BufferAttribute(all,1))
  panel.setIndex(panelIndices)
  return {shell,panel,edge}
}
