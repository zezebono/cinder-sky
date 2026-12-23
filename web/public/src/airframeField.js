// Jet-local metres, in the same rest pose as the exterior GLB. Only one
// volume is resident on the GPU, including after a hangar aircraft switch.
import {Data3DTexture,RedFormat,LinearFilter} from 'three'
import {texture3D,uniform,vec3} from 'three/tsl'
import {asset} from './asset.js'

export const grid=[160,80,220]
const length=grid[0]*grid[1]*grid[2]
async function loadField(i){
  const path='./models/'+(i?'su57':'f22')+'-sdf.bin'
  const response=await fetch(asset(path),{priority:'low'})
  if(!response.ok)throw Error('Airframe field '+response.status)
  const stream=response.body.pipeThrough(new DecompressionStream('gzip'))
  const bytes=new Uint8Array(await new Response(stream).arrayBuffer())
  if(bytes.length!==length)throw Error('Invalid airframe field')
  return bytes
}

export function airframeField(load=loadField){
  const map=new Data3DTexture(new Uint8Array(length).fill(255),...grid)
  map.name='Airframe SDF'
  map.format=RedFormat
  map.minFilter=map.magFilter=LinearFilter
  map.needsUpdate=true
  const ready=uniform(0)
  let resident=-1,selected=-1,visible=true
  const pending=new Map()
  function sync(){
    ready.value=Number(visible&&selected>=0&&resident===selected)
  }
  function select(index){
    selected=index
    sync()
  }
  function refine(){
    const i=selected
    if(i<0||i===resident)return Promise.resolve(i>=0)
    if(!pending.has(i))pending.set(i,load(i).then(bytes=>{
      if(i!==selected)return false
      map.image.data.set(bytes)
      map.needsUpdate=true
      resident=i
      sync()
      return true
    }).catch(()=>false).finally(()=>pending.delete(i)))
    return pending.get(i)
  }
  function sample(point){
    const uvw=point.add(vec3(8,3,11)).div(vec3(16,8,22))
    // Bounds include a margin beyond the largest probe on either jet.
    return texture3D(map,uvw).level(0).r.mul(255/64).sub(2)
  }
  return {select,refine,sample,ready,map,setIntact(on){visible=on;sync()}}
}
