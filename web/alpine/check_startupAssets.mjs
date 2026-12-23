import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {gunzipSync} from 'node:zlib'
import {registerHooks} from 'node:module'

const paths={three:'three.webgpu.js','three/tsl':'three.tsl.js','three/webgpu':'three.webgpu.js'}
registerHooks({resolve(spec,ctx,next){
  return paths[spec]?{shortCircuit:true,url:new URL('../public/vendor/'+paths[spec],import.meta.url).href}:next(spec,ctx)
}})
const {decodeRelief}=await import('../public/src/alpine.js')

test('every relief code preserves elevation, forest density and radar RGBA rounding',()=>{
  const rgba=new Uint8ClampedArray(65536*4),greens=rgba.slice(),expected=rgba.slice()
  const elevations=new Float32Array(65536),density=new Uint8Array(65536)
  for(let i=0;i<65536;i++){
    const k=i*4,y=elevations[i]=i/8-128,rim=y>0&&y<14
    rgba[k]=i>>8
    rgba[k+1]=i&255
    greens[k]=density[i]=(i*17)&255
    expected[k]=rim?137:49
    expected[k+1]=rim?255:187
    expected[k+2]=rim?173:111
    expected[k+3]=y<0?0:rim?196:52+Math.min(103,y*.115)+(y%240<12?24:0)
  }
  const {field,fir,peak}=decodeRelief(rgba,greens)
  assert.deepEqual(field,elevations)
  assert.deepEqual(fir,density)
  assert.equal(peak,elevations.at(-1))
  assert.deepEqual(rgba,expected)
})

// Parse the real compact meshes. Only the browser image decoder is stubbed.
globalThis.document={documentElement:{dataset:{quick:'on'}}}
globalThis.location={search:''}
globalThis.self=globalThis
globalThis.createImageBitmap=async()=>({width:1,height:1})
const {modelReader,unpackModel}=await import('../public/src/render.js')
const realFetch=globalThis.fetch
for(const [i,jet] of ['f22','su57'].entries()){
  test(jet+' hosted geometry restores the entire original GLB byte for byte',async t=>{
    const source=readFileSync(new URL('../public/models/'+jet+'.bin',import.meta.url))
    const packed=execFileSync('python3',['-c',
      'import sys, pack_models; sys.stdout.buffer.write(pack_models.pack_model(sys.stdin.buffer.read()))'],
      {input:source,cwd:new URL('../hosting/',import.meta.url),maxBuffer:8*1024*1024})
    assert.ok(packed.length<source.length*.65)
    const bytes=gunzipSync(packed)
    const glb=unpackModel(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength))
    assert.ok(Buffer.from(glb).equals(gunzipSync(source)))
    t.mock.timers.enable({apis:['setTimeout']})
    const requests=[]
    const base='./models/'+jet,optimized=base+'-packed.bin',original=base+'.bin'
    t.mock.method(globalThis,'fetch',(src,...args)=>{
      if(src!==optimized&&src!==original)return realFetch(src,...args)
      requests.push(src)
      // A stale response with the wrong header must retry the original URL.
      return new Response(requests.length===1?packed:source)
    })
    const load=modelReader(true)
    const [player,partner]=await Promise.all([load(i),load(i)])
    assert.deepEqual(requests,[optimized])
    assert.notEqual(player.scene.getObjectByProperty('isMesh',true).geometry,
      partner.scene.getObjectByProperty('isMesh',true).geometry)
    await modelReader(true)(i)
    assert.deepEqual(requests,[optimized,optimized,original])
  })
  test(jet+' shares source bytes briefly, isolates meshes and retries failed loads',async t=>{
    t.mock.timers.enable({apis:['setTimeout']})
    let requests=0
    t.mock.method(globalThis,'fetch',(src,...args)=>{
      if(src!=='./models/'+jet+'.bin')return realFetch(src,...args)
      if(++requests===1)return new Response(null,{status:503})
      return new Response(readFileSync(new URL('../public/models/'+jet+'.bin',import.meta.url)))
    })
    const load=modelReader()
    await assert.rejects(load(i),/503/)
    const [pilot,partner]=await Promise.all([load(i),load(i)])
    assert.equal(requests,2)
    const a=pilot.scene.getObjectByProperty('isMesh',true)
    const b=partner.scene.getObjectByProperty('isMesh',true)
    assert.notEqual(a,b)
    assert.notEqual(a.material,b.material)
    assert.notEqual(a.geometry.attributes.position.array.buffer,b.geometry.attributes.position.array.buffer)
    await load(i)
    assert.equal(requests,2)
    t.mock.timers.tick(5000)
    await load(i)
    assert.equal(requests,3)
    await modelReader()(i)
    assert.equal(requests,4)
  })
}
