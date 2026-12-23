import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {registerHooks} from 'node:module'
import {gzipSync} from 'node:zlib'

const paths={three:'three.webgpu.js','three/tsl':'three.tsl.js','three/webgpu':'three.webgpu.js'}
registerHooks({resolve(spec,ctx,next){
  return paths[spec]?{shortCircuit:true,url:new URL('../public/vendor/'+paths[spec],import.meta.url).href}:next(spec,ctx)
}})
const {TextureLoader}=await import('three')
const {terrainFiles,decodeRelief,terrainGround}=await import('../public/src/alpine.js')
globalThis.document={documentElement:{hasAttribute:name=>name==='data-packed'}}

test('hosted terrain reproduces every original RGBA byte and the narrow sightline ridge',async t=>{
  const packed=execFileSync('python3',['-B','-c',`
from pathlib import Path
import sys
from web.hosting.pack_terrain import pack_terrain
png = Path('web/public/alpine/relief.png').read_bytes()
media = {'alpine/relief.png': png}
pack_terrain(media)
assert media['alpine/relief.png'] is png
sys.stdout.buffer.write(media['alpine/relief-packed.bin'])
`],{cwd:new URL('../../',import.meta.url),maxBuffer:8*1024*1024})
  assert.ok(packed.length<3200000)
  const request=t.mock.method(globalThis,'fetch',async()=>new Response(packed))
  t.mock.method(TextureLoader.prototype,'loadAsync',async url=>url)
  const [texture,biome,grain]=await terrainFiles()
  assert.equal(request.mock.calls[0].arguments[0],'./alpine/relief-packed.bin')
  assert.equal(biome,'./alpine/biome.webp')
  assert.equal(grain,'./alpine/grain.webp')
  assert.ok(texture.isDataTexture)
  const {width,height,data}=texture.image
  assert.equal(width,2048)
  assert.equal(height,2048)
  // SHA-256 of the original relief.png, independently decoded as RGBA8.
  assert.equal(createHash('sha256').update(data).digest('hex'),
    '11b9d8c029b092dbbed3b496cf20ed3e6f6178b9798a4566100a0a6a5e4d6425')
  const {field,peak}=decodeRelief(new Uint8ClampedArray(data),data)
  assert.equal(terrainGround(field,peak)(2164.5,-2308.5),1114.375)
})

test('other routes, unsupported browsers and damaged transfers load the original PNG',async t=>{
  t.mock.method(TextureLoader.prototype,'loadAsync',async url=>url)
  const request=t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:404}))
  const check=async()=>assert.equal((await terrainFiles())[0],'./alpine/relief.png')
  const attr=t.mock.method(document.documentElement,'hasAttribute',()=>false)
  await check()
  attr.mock.restore()
  const stream=globalThis.DecompressionStream
  globalThis.DecompressionStream=undefined
  try{await check()}finally{globalThis.DecompressionStream=stream}
  assert.equal(request.mock.callCount(),0)
  await check()
  for(const body of [new Uint8Array(10),gzipSync('DEM1'),gzipSync(new Uint8Array(4+2*2048*2048))]){
    request.mock.mockImplementation(async()=>new Response(body))
    await check()
  }
  assert.equal(request.mock.callCount(),4)
})
