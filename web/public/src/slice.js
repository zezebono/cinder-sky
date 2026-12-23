// Split a deformed, indexed triangle surface by a vertex-sampled scalar
// field. The field can be wavy or oblique. Only crossing edges need an
// interpolated vertex. Adjacent faces reuse it, preserving the original
// UV splits, normals and winding. The caller owns both outputs on a cut;
// when one side is empty, the other reuses the untouched source geometry.
import {BufferGeometry,BufferAttribute,Vector3} from 'three'

function half(capacity){
  return {indices:new Uint32Array(capacity),size:0,groups:[]}
}
function tri(side,a,b,c){
  if(side.size===side.indices.length){
    // Only a near-tangent or very corrugated cut can need more indices
    // on one side than the original skin had on both sides together.
    const larger=new Uint32Array(side.size*2)
    larger.set(side.indices)
    side.indices=larger
  }
  const t=side.indices
  t[side.size++]=a;t[side.size++]=b;t[side.size++]=c
}
function output(source,side,cuts,bindings){
  if(!side.size)return null
  const geo=new BufferGeometry()
  const count=source.attributes.position.count
  const compact=new Int32Array(count+cuts.length).fill(-1)
  const ids=new Uint32Array(Math.min(compact.length,side.size))
  const {indices,size}=side
  let length=0
  for(let i=0;i<size;i++){
    const id=indices[i]
    if(compact[id]<0){compact[id]=length;ids[length++]=id}
    indices[i]=compact[id]
  }
  const Index=length<65536?Uint16Array:Uint32Array
  geo.setIndex(new BufferAttribute(new Index(indices.subarray(0,size)),1))
  geo.groups=side.groups
  const mapping=new Int32Array(length),src=source.userData.sourceIndex
  for(let i=0;i<length;i++)mapping[i]=ids[i]>=count?-1:src?src[ids[i]]:ids[i]
  geo.userData.sourceIndex=mapping
  // The deformation solver can rebind the new skin to the surviving ribs.
  // Original IDs address the compact input. Higher IDs address cuts[id-count].
  if(bindings)geo.userData.remap={ids:ids.subarray(0,length),count,cuts}
  for(const [name,attr] of Object.entries(source.attributes)){
    const n=attr.itemSize,values=attr.array
    const stride=attr.isInterleavedBufferAttribute?attr.data.stride:n
    const offset=attr.isInterleavedBufferAttribute?attr.offset:0
    const array=new values.constructor(length*n)
    const target=new BufferAttribute(array,n,attr.normalized)
    for(let i=0;i<length;i++){
      const id=ids[i]
      if(id<count){
        const from=id*stride+offset,to=i*n
        if(n===3){
          array[to]=values[from];array[to+1]=values[from+1];array[to+2]=values[from+2]
        }else if(n===2){
          array[to]=values[from];array[to+1]=values[from+1]
        }else for(let k=0;k<n;k++)array[to+k]=values[from+k]
      }else{
        const {a,b,t}=cuts[id-count]
        for(let k=0;k<n;k++){
          const x=attr.getComponent(a,k),y=attr.getComponent(b,k)
          target.setComponent(i,k,x+t*(y-x))
        }
        if(name==='normal'||name==='tangent'){
          const x=target.getX(i),y=target.getY(i),z=target.getZ(i)
          const d=Math.hypot(x,y,z)
          if(d>1e-9)target.setXYZ(i,x/d,y/d,z/d)
          else target.setXYZ(i,attr.getX(a),attr.getY(a),attr.getZ(a))
        }
      }
    }
    geo.setAttribute(name,target)
  }
  return geo
}

export function sliceGeometry(geometry,distance,center=0,bindings=false,rest=null){
  return splitSurface(geometry,distance,center,bindings,rest,true)
}

// A puncture keeps the surrounding sheet and the contour, never the plug.
export function sliceOpening(geometry,distance){
  return splitSurface(geometry,distance,0,false,null,false)
}

function splitSurface(geometry,distance,center,bindings,rest,both){
  function result(positive,negative,edges=[]){
    return both?{positive,negative,edges}:{positive,edges}
  }
  const p=geometry.attributes.position,index=geometry.index?.array
  const count=p.count,size=index?.length??count
  if(!size)return result(null,null)
  const field=new Float64Array(count)
  let pos=false,neg=false
  for(let i=0;i<count;i++){
    // A truss tear samples the material frame. Do not also read the
    // deformed surface until an actual crossing needs its coordinates.
    const d=(rest?distance(rest[i*3],rest[i*3+1],rest[i*3+2]):
      distance(p.getX(i),p.getY(i),p.getZ(i),i))-center
    field[i]=Math.abs(d)<1e-7?0:d
    if(field[i]>0)pos=true
    if(field[i]<0)neg=true
  }
  if(!neg)return result(geometry,null)
  if(!pos)return result(null,geometry)

  // A triangle clips to at most two triangles on either side. IDs >=
  // count address the small shared contour table until final compaction.
  const plus=half(size),minus=both?half(size):null
  const edges=[],cuts=[],split=new Map(),onPlane=new Map(),vertices=new Map()
  // Unused vertices and collapsed faces alone cannot make a real cut.
  let hasNegative=false
  const key=(a,b)=>a<b?a*count+b:b*count+a
  function intersection(a,b){
    const k=key(a,b)
    const existing=split.get(k)
    if(existing!==undefined)return existing
    const t=field[a]/(field[a]-field[b])
    const id=count+cuts.length
    cuts.push({a,b,t})
    split.set(k,id)
    return id
  }
  function point(i){
    let v=vertices.get(i)
    if(!v){
      v=new Vector3()
      if(i<count)v.fromBufferAttribute(p,i)
      else{
        const {a,b,t}=cuts[i-count]
        v.fromBufferAttribute(p,a).lerp(new Vector3().fromBufferAttribute(p,b),t)
      }
      vertices.set(i,v)
    }
    return v
  }
  function segment(a,b){
    const x=point(a),y=point(b)
    if(x.distanceToSquared(y)>1e-16)edges.push([x,y])
  }
  // A cut may align exactly with an edge. Only emit it when the two
  // adjacent faces are on opposite sides. Tangent contacts leave no rim.
  function zeroEdge(a,b,side){
    const k=key(a,b),prev=onPlane.get(k)
    // A discarded negative face still contributes its edge orientation.
    if(prev===undefined)onPlane.set(k,side)
    else if(prev!==side&&prev!==true){
      if(side===plus)segment(a,b)
      else segment(b,a)
      onPlane.set(k,true)
    }
  }
  const ids=new Uint32Array(3),hi=new Uint32Array(4),lo=both?new Uint32Array(4):null
  const origin=new Vector3(),ab=new Vector3(),ac=new Vector3()
  function clip(start,end){
    for(let i=start;i<end;i+=3){
      const a=index?index[i]:i,b=index?index[i+1]:i+1,c=index?index[i+2]:i+2
      if(a===b||a===c||b===c)continue
      const x=field[a],y=field[b],z=field[c]
      if(x>=0&&y>=0&&z>=0||x<=0&&y<=0&&z<=0){
        const side=x<0||y<0||z<0?minus:plus
        if(side===minus)hasNegative=true
        if(side)tri(side,a,b,c)
        if(x===0&&y===0)zeroEdge(a,b,side)
        if(y===0&&z===0)zeroEdge(b,c,side)
        if(z===0&&x===0)zeroEdge(c,a,side)
        continue
      }
      // Folded triangles can collapse to a line. They have no cut face
      // and must not produce spurious strips of exposed metal.
      origin.fromBufferAttribute(p,a)
      ab.fromBufferAttribute(p,b).sub(origin)
      ac.fromBufferAttribute(p,c).sub(origin)
      if(ab.cross(ac).lengthSq()<1e-24)continue
      ids[0]=a;ids[1]=b;ids[2]=c
      let h=0,l=0,from,to
      for(let k=0;k<3;k++){
        const u=ids[k],v=ids[(k+1)%3],du=field[u],dv=field[v]
        if(du>=0)hi[h++]=u
        if(lo&&du<=0)lo[l++]=u
        if(du===0){
          if(dv<0)from=u
          else to=u
        }else if(du*dv<0){
          const mid=intersection(u,v)
          hi[h++]=mid
          if(lo)lo[l++]=mid
          if(du>0)from=mid
          else to=mid
        }
      }
      tri(plus,hi[0],hi[1],hi[2])
      if(h===4)tri(plus,hi[0],hi[2],hi[3])
      hasNegative=true
      if(minus){
        tri(minus,lo[0],lo[1],lo[2])
        if(l===4)tri(minus,lo[0],lo[2],lo[3])
      }
      segment(from,to)
    }
  }
  if(geometry.groups.length){
    for(const group of geometry.groups){
      const {start,count,materialIndex}=group,a=plus.size,b=minus?.size
      clip(start,start+count)
      if(plus.size>a)plus.groups.push({start:a,count:plus.size-a,materialIndex})
      if(minus&&minus.size>b)minus.groups.push({start:b,count:minus.size-b,materialIndex})
    }
  }else clip(0,size)
  if(!plus.size||!hasNegative)return result(plus.size?geometry:null,hasNegative?geometry:null)
  return result(output(geometry,plus,cuts,bindings),minus&&output(geometry,minus,cuts,bindings),edges)
}
