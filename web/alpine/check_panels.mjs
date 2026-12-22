// Run from the project root: node web/alpine/check_panels.mjs [--glb] [--full] [--dense]
// Mesh-only regression: compare the game's original skin against the two new
// panels. Top and bottom are sampled independently, including occluded pieces.
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {strict as assert} from 'node:assert'
import * as T from '../public/vendor/three.core.js'
const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(spec,ctx,next){
  if(spec==='three')return {url:three,shortCircuit:true}
  return next(spec,ctx)
}})
const {sideArt}=await import('../public/src/sideArt.js')
const {createProp}=await import('../public/src/prop.js')
const flags=new Set(process.argv.slice(2))
function model(){
  const raw=readFileSync('web/public/models/su57.'+(flags.has('--glb')?'glb':'bin'))
  const data=flags.has('--glb')?raw:gunzipSync(raw)
  const end=20+data.readUInt32LE(12),doc=JSON.parse(data.toString('utf8',20,end))
  const prim=doc.meshes.find(m=>m.name==='Monocoque').primitives[0]
  function attr(idx){
    const a=doc.accessors[idx],v=doc.bufferViews[a.bufferView]
    const N={VEC4:4,VEC3:3,VEC2:2,SCALAR:1}[a.type]
    const AT={5126:Float32Array,5125:Uint32Array,5123:Uint16Array,5121:Uint8Array}[a.componentType]
    assert(!v.byteStride||v.byteStride===N*AT.BYTES_PER_ELEMENT)
    return new T.BufferAttribute(new AT(data.buffer,data.byteOffset+end+8+(v.byteOffset||0)+(a.byteOffset||0),a.count*N),N,!!a.normalized)
  }
  const g=new T.BufferGeometry()
  for(const [key,gl] of Object.entries({position:'POSITION',normal:'NORMAL',uv:'TEXCOORD_0',color:'COLOR_0'}))g.setAttribute(key,attr(prim.attributes[gl]))
  g.setIndex(attr(prim.indices))
  const mesh=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true}))
  mesh.name='Monocoque'
  return mesh
}
const root=new T.Group(),skin=model()
root.add(skin)
// Offset the sample points to avoid lying on regular tessellation edges.
const dense=flags.has('--dense')
const step=dense?.0025:.01,x0=dense?2.25031:1.70031,z0=dense?-1.24921:-4.19921
const cols=dense?408:280,rows=dense?1520:800,N=cols*rows
const make=()=>({low:new Float64Array(N).fill(Infinity),high:new Float64Array(N).fill(-Infinity),
  ink:new Float64Array(N).fill(Infinity),lid:new Float64Array(N).fill(Infinity),who:new Uint16Array(N)})
const labels=['none']
function scan(){
  const sides=[make(),make()]
  const A=new T.Vector3(),B=new T.Vector3(),C=new T.Vector3()
  root.updateMatrixWorld(true)
  root.traverseVisible(obj=>{
    if(!obj.isMesh)return
    const geo=obj.geometry,p=geo.getAttribute('position'),idx=geo.index?.array
    const painted=obj.material===skin.material,patch=painted&&obj!==skin
    const label=obj.name||obj.parent?.name||'unnamed'
    let id=labels.indexOf(label)
    if(id<0)id=labels.push(label)-1
    for(let i=0;i<(idx?.length??p.count);i+=3){
      A.fromBufferAttribute(p,idx?idx[i]:i).applyMatrix4(obj.matrixWorld)
      B.fromBufferAttribute(p,idx?idx[i+1]:i+1).applyMatrix4(obj.matrixWorld)
      C.fromBufferAttribute(p,idx?idx[i+2]:i+2).applyMatrix4(obj.matrixWorld)
      const sign=A.x+B.x+C.x>=0?1:-1,s=sides[sign<0?0:1]
      const a=A.x*sign,b=B.x*sign,c=C.x*sign
      const xMin=Math.max(0,Math.ceil((Math.min(a,b,c)-x0)/step)),xMax=Math.min(cols-1,Math.floor((Math.max(a,b,c)-x0)/step))
      if(xMin>xMax)continue
      const zMin=Math.max(0,Math.ceil((Math.min(A.z,B.z,C.z)-z0)/step)),zMax=Math.min(rows-1,Math.floor((Math.max(A.z,B.z,C.z)-z0)/step))
      if(zMin>zMax)continue
      const u=b-a,v=c-a,r=B.z-A.z,w=C.z-A.z,d=u*w-v*r
      if(Math.abs(d)<1e-15)continue
      for(let j=zMin;j<=zMax;j++){
        const z=z0+j*step-A.z
        for(let k=xMin;k<=xMax;k++){
          const x=x0+k*step-a, f=(x*w-z*v)/d,h=(z*u-x*r)/d
          if(f< -1e-9||h< -1e-9||f+h>1.000000001)continue
          const y=A.y+(B.y-A.y)*f+(C.y-A.y)*h,pos=j*cols+k
          if(!Number.isFinite(y))throw Error('Invalid vertex in '+label)
          if(y<s.low[pos])s.low[pos]=y
          if(y>s.high[pos]){s.high[pos]=y;s.who[pos]=id}
          if(painted&&y<s.ink[pos])s.ink[pos]=y
          if(patch&&y<s.lid[pos])s.lid[pos]=y
        }
      }
    }
  })
  return sides
}
const original=scan()
let props,pose
if(flags.has('--full')){
  const {makeHatch}=await import('../public/src/hatch.js')
  const all=makeHatch(root,true)
  props=all.slots.filter(item=>item.kind==='short')
  pose=t=>all.set(t)
}else{
  const parts=sideArt(root)
  props=parts.flatMap(o=>o.slots)
  pose=t=>parts.forEach(o=>o.set(t))
}
assert.equal(props.length,2)
for(const slot of props){
  const prop=createProp(slot.style)
  prop.position.fromArray(slot.position)
  prop.scale.fromArray(slot.scale)
  slot.liner.add(prop)
}
function delta(s,b,side,t){
  const sign=side==='left'?-1:1
  let maskN=0,paintMax=0,missed=0,closedMax=0,topMax=0,above=0,beyond=0,samples=0,paintOff=0
  let innerN=0,innerMax=0,innerDiff=0,innerPaint=0,rms=0
  let worst=-1,upper=-1
  for(let k=0;k<N;k++){
    if(b.low[k]===Infinity){if(s.low[k]!==Infinity)beyond++;continue}
    if(s.low[k]===Infinity){missed++;continue}
    samples++
    const rise=s.high[k]-b.high[k]
    if(rise>1e-5)above++
    if(rise>topMax){topMax=rise;upper=k}
    if(!t){
      const error=Math.abs(s.low[k]-b.low[k])
      if(error>closedMax){closedMax=error;worst=k}
      const x=x0+(k%cols)*step,z=z0+Math.floor(k/cols)*step
      if(Math.abs(x-2.752)<.17 && Math.abs(z-.64)<1.22){
        innerN++
        innerMax=Math.max(innerMax,error)
        innerPaint=Math.max(innerPaint,Math.abs(s.ink[k]-b.low[k]))
        innerDiff+=Number(error>1e-5)
        rms+=error*error
      }
      if(s.lid[k]!==Infinity){
        maskN++
        const paint=Math.abs(s.lid[k]-b.low[k])
        paintMax=Math.max(paintMax,paint)
        if(paint>1e-5)paintOff++
      }
    }
  }
  const loc=k=>k>=0?[+(sign*(x0+(k%cols)*step)).toFixed(5),+(z0+Math.floor(k/cols)*step).toFixed(5)]:undefined
  const report={side,t,samples,...(!t?{actualPanelSamples:maskN,paintMax,paintOff,innerN,innerMax,innerPaint,innerDiff,innerRms:Math.sqrt(rms/innerN),closedMaxIncludingSeams:closedMax,worstAt:loc(worst)}:{}),
    upperSurfaceRise:topMax,above,aboveAt:above?loc(upper):undefined,mesh:above?labels[s.who[upper]]:undefined,missed,beyond}
  console.log(JSON.stringify(report))
  if(above||missed||beyond||(!t&&(innerN<500||innerPaint>1e-5||paintOff||closedMax>1e-5||maskN<500))) process.exitCode=1
}
for(const t of dense?Array.from({length:11},(_,i)=>i/10):[0,.25,.5,.75,1]){
  pose(t)
  const sides=scan()
  for(let i=0;i<2;i++)delta(sides[i],original[i],i?'right':'left',t)
}
