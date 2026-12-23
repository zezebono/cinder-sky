import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {registerHooks} from 'node:module'
import {DoubleSide, Raycaster, Vector3, Texture} from '../public/vendor/three.core.js'

const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(spec,ctx,next){
  return spec==='three'?{shortCircuit:true,url:three}:next(spec,ctx)
}})
const {GLTFLoader}=await import('../public/vendor/loaders/GLTFLoader.js')
const models=new URL('../public/models/',import.meta.url)

for(const jet of ['f22','su57']){
  test(jet+' signed distances agree with the full GLB, including thin wing surfaces',async t=>{
    const bytes=gunzipSync(readFileSync(new URL(jet+'-sdf.bin',models)))
    assert.equal(bytes.length,160*80*220)
    const at=(x,y,z)=>(bytes[x+160*(y+80*z)]-128)/64
    // One cell of travel can change distance by 6.4 steps plus rounding.
    let worst=0
    for(let i=0;i<bytes.length;i++){
      if(i%160)worst=Math.max(worst,Math.abs(bytes[i]-bytes[i-1]))
      if(Math.floor(i/160)%80)worst=Math.max(worst,Math.abs(bytes[i]-bytes[i-160]))
      if(i>=12800)worst=Math.max(worst,Math.abs(bytes[i]-bytes[i-12800]))
    }
    assert.ok(worst<=7,'Distance discontinuity at a seam or inlet')
    assert.ok(at(80,30,28)<-.20,'Inside the nose')
    assert.equal(at(80,79,30),127/64,'Exterior saturation')
    // Raycast the full-resolution GLB independently of the compact bake.
    const loader=new GLTFLoader().register(()=>({name:'NoImages',loadTexture:()=>Promise.resolve(new Texture())}))
    const file=readFileSync(new URL(jet+'.glb',models))
    const {scene}=await loader.parseAsync(file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength),'')
    const surfaces=[]
    scene.updateMatrixWorld()
    scene.traverse(mesh=>{
      if(mesh.isMesh&&['Monocoque','Crown glass'].includes(mesh.userData.mesh_id)){
        mesh.material.side=DoubleSide
        surfaces.push(mesh)
      }
    })
    assert.equal(surfaces.length,2)
    let error=0
    for(const [x,z] of [[80,25],[80,50],[50,125],[110,125],[108,145],[122,142],[128,140]]){
      const cast=new Raycaster(new Vector3(x/10-7.95,5,z/10-10.95),new Vector3(0,-1,0))
      const [hit]=cast.intersectObjects(surfaces,false)
      assert.ok(hit)
      const y=Math.ceil((hit.point.y+2.95)*10)
      const above=at(x,y,z),below=at(x,y-1,z)
      assert.ok(above>=0&&below<=0&&above>below,'Surface sign at '+[x,y,z]+': '+[above,below])
      const zero=(y-above/(above-below))/10-2.95
      error=Math.max(error,Math.abs(zero-hit.point.y))
    }
    t.diagnostic('Maximum vertical error over seven surface probes '+(error*1000).toFixed(2)+' mm')
    assert.ok(error<.02)
  })
}
