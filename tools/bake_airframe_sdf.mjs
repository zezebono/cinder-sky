// Run "node tools/bake_airframe_sdf.mjs" to rebuild both neutral-pose fields.
// X is fastest. Byte 128 is on the surface and one step represents 1/64 m.
// The model's axes are in metres, with its nose towards negative Z.
import {readFileSync, writeFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {gunzipSync, gzipSync} from 'node:zlib'
import {fileURLToPath} from 'node:url'
import {Triangle, Vector3, Texture} from '../web/public/vendor/three.core.js'

const three=new URL('../web/public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(spec,ctx,next){
  return spec==='three'?{shortCircuit:true,url:three}:next(spec,ctx)
}})
const {GLTFLoader}=await import('../web/public/vendor/loaders/GLTFLoader.js')
const models=new URL('../web/public/models/',import.meta.url)
const size=[160,80,220], step=[1,160,160*80], low=[-8,-3,-11]
const count=size[2]*step[2],cell=.10,axis=['x','y','z']

// Bake the solid shell and the closed controls. Interior fittings and decorative
// seams introduce internal surfaces, so they do not define the silhouette.
export async function shell(jet){
  const bytes=gunzipSync(readFileSync(new URL(jet+'.bin',models)))
  const loader=new GLTFLoader().register(()=>({name:'NoImages',loadTexture:()=>Promise.resolve(new Texture())}))
  const {scene}=await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'')
  const meshes=[]
  scene.updateMatrixWorld()
  scene.traverse(mesh=>{
    if(!mesh.isMesh||!(/^(Monocoque|[LR] (Inner flap|Outer flap|Fin tab|Swing tail)|Crown glass|Titanium • edge bands|Aft • core)$/.test(mesh.userData.mesh_id)))return
    const geometry=mesh.geometry.clone().applyMatrix4(mesh.matrixWorld)
    geometry.computeBoundingBox()
    for(let i=0;i<3;i++){
      const {min,max}=geometry.boundingBox
      if(min[axis[i]]<=low[i]||max[axis[i]]>=low[i]+size[i]*cell)throw Error('Model exceeds SDF volume')
    }
    meshes.push(geometry)
  })
  if(meshes.length!==12)throw Error('Review exterior mesh selection for '+jet+': '+meshes.length)
  return meshes
}

export function bake(meshes){
  const dist=new Float32Array(count).fill(4),qx=new Float32Array(count),qy=new Float32Array(count),qz=new Float32Array(count)
  const crossings=axis.map(()=>new Int16Array(count))
  const a=new Vector3(),b=new Vector3(),c=new Vector3(),p=new Vector3(),q=new Vector3()
  const triangle=new Triangle(a,b,c)
  const min=new Int32Array(3),max=new Int32Array(3)
  // Rasterize the triangle onto all three orthogonal grids. Store oriented
  // crossings between adjacent samples, with tiny deterministic subpixel
  // offsets to avoid double counting shared triangle edges.
  function raster(i){
    const j=(i+1)%3,k=(i+2)%3
    const I=axis[i],J=axis[j],K=axis[k]
    const u=b[J]-a[J],v=c[J]-a[J],w=b[K]-a[K],h=c[K]-a[K]
    const det=u*h-w*v
    if(Math.abs(det)<1e-12)return
    for(let z=min[k]+1;z<max[k];z++)for(let y=min[j]+1;y<max[j];y++){
      const dy=low[j]+(y+.5)*cell+1.7e-7-a[J],dz=low[k]+(z+.5)*cell+3.9e-7-a[K]
      const s=(h*dy-v*dz)/det,t=(u*dz-w*dy)/det
      if(s<0||t<0||s+t>1)continue
      const x=Math.round((a[I]+s*(b[I]-a[I])+t*(c[I]-a[I])-low[i])/cell)
      crossings[i][x*step[i]+y*step[j]+z*step[k]]+=Math.sign(det)
    }
  }
  for(const g of meshes){
    const pos=g.attributes.position,idx=g.index.array
    for(let t=0;t<idx.length;t+=3){
      a.fromBufferAttribute(pos,idx[t])
      b.fromBufferAttribute(pos,idx[t+1])
      c.fromBufferAttribute(pos,idx[t+2])
      for(let i=0;i<3;i++){
        const key=axis[i]
        min[i]=Math.max(0,Math.ceil((Math.min(a[key],b[key],c[key])-low[i])/cell-2))
        max[i]=Math.min(size[i]-1,Math.floor((Math.max(a[key],b[key],c[key])-low[i])/cell+1))
      }
      for(let i=0;i<3;i++)raster(i)
      for(let z=min[2];z<=max[2];z++)for(let y=min[1];y<=max[1];y++)for(let x=min[0];x<=max[0];x++){
        const n=z*step[2]+y*step[1]+x
        p.set(low[0]+(x+.5)*cell,low[1]+(y+.5)*cell,low[2]+(z+.5)*cell)
        triangle.closestPointToPoint(p,q)
        const d=p.distanceToSquared(q)
        if(d<dist[n]){dist[n]=d;qx[n]=q.x;qy[n]=q.y;qz[n]=q.z}
      }
    }
  }
  // Vote along six rays. Interiors of overlapping components have winding
  // greater than one. A single open seam cannot reverse the majority.
  const votes=new Uint8Array(count)
  for(let i=0;i<3;i++){
    const j=(i+1)%3,k=(i+2)%3
    for(let z=0;z<size[k];z++)for(let y=0;y<size[j];y++){
      let winding=0,n=z*step[k]+y*step[j]
      for(let x=0;x<size[i];x++,n+=step[i]){
        winding-=crossings[i][n]
        if(winding>0)votes[n]++
      }
      winding=0
      for(let x=0;x<size[i];x++){
        n-=step[i]
        if(winding>0)votes[n]++
        winding+=crossings[i][n]
      }
    }
  }
  // The inlet and nozzle mouths are open. Where a winding boundary crosses
  // a gap wider than a cell, close it with virtual samples on the separating
  // face. This avoids sign jumps far from the nearest actual triangle.
  for(let n=0;n<count;n++){
    if(votes[n]<3)continue
    const point=[n%size[0],Math.floor(n/step[1])%size[1],Math.floor(n/step[2])]
    for(let i=0;i<3;i++)for(const dir of [1,-1]){
      const m=n+dir*step[i]
      if(votes[m]>=3||Math.sqrt(dist[n])+Math.sqrt(dist[m])<=cell+1e-6)continue
      const offset=Math.max(0,Math.min(cell,(cell+Math.sqrt(dist[n])-Math.sqrt(dist[m]))*.5))
      for(const t of [m,n]){
        const d=t===n?offset:cell-offset
        if(d*d>=dist[t])continue
        dist[t]=d*d
        qx[t]=low[0]+(point[0]+.5)*cell+(i===0?offset*dir:0)
        qy[t]=low[1]+(point[1]+.5)*cell+(i===1?offset*dir:0)
        qz[t]=low[2]+(point[2]+.5)*cell+(i===2?offset*dir:0)
      }
    }
  }
  // Propagate nearest surface coordinates in eight sweep directions. Squared
  // Euclidean distances avoid the axis bias of adding grid steps.
  function consider(n,other,x,y,z){
    if(dist[other]>=dist[n])return
    const dx=qx[other]-x,dy=qy[other]-y,dz=qz[other]-z
    const d=dx*dx+dy*dy+dz*dz
    if(d<dist[n]){
      dist[n]=d;qx[n]=qx[other];qy[n]=qy[other];qz[n]=qz[other]
    }
  }
  for(const dx of [1,-1])for(const dy of [1,-1])for(const dz of [1,-1]){
    for(let k=0;k<size[2];k++)for(let j=0;j<size[1];j++)for(let i=0;i<size[0];i++){
      const xi=dx>0?i:size[0]-1-i, yi=dy>0?j:size[1]-1-j,zi=dz>0?k:size[2]-1-k
      const n=xi+yi*step[1]+zi*step[2]
      if(dist[n]<=cell*cell)continue
      const x=low[0]+cell*(xi+.5),y=low[1]+cell*(yi+.5),z=low[2]+cell*(zi+.5)
      if(i)consider(n,n-dx,x,y,z)
      if(j)consider(n,n-dy*step[1],x,y,z)
      if(k)consider(n,n-dz*step[2],x,y,z)
    }
  }
  const data=Buffer.alloc(count)
  for(let n=0;n<count;n++){
    const d=Math.sqrt(dist[n])*(votes[n]>=3?-1:1)
    data[n]=Math.max(0,Math.min(255,Math.round(128+64*d)))
  }
  return data
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  for(const jet of ['f22','su57']){
    const data=bake(await shell(jet))
    const bytes=gzipSync(data,{level:9})
    writeFileSync(new URL(jet+'-sdf.bin',models),bytes)
    console.log(jet,data.length,'voxels,',bytes.length,'bytes gzipped')
  }
}
