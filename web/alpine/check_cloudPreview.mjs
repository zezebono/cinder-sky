import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {registerHooks} from 'node:module'

const paths={three:'three.webgpu.js','three/tsl':'three.tsl.js','three/webgpu':'three.webgpu.js'}
registerHooks({resolve(spec,ctx,next){
  return paths[spec]?{shortCircuit:true,url:new URL('../public/vendor/'+paths[spec],import.meta.url).href}:next(spec,ctx)
}})
const T=await import('three')
const {cloudFiles}=await import('../public/src/clouds.js')

test('hosted cloud previews cover every slice, refine in place and fall back per atlas',async t=>{
  // Build from the real atlases. Feed decoded RGB rows through a canvas
  // stand-in so the test needs no browser, GPU or third-party PNG decoder.
  const pixels=execFileSync('python3',['-B','-c',`
from pack_clouds import pack_clouds, PACKED_CLOUDS, VOLUMES, rgb_rows
from pathlib import Path
import sys
media = {f'sky/{name}.png': Path('../public/sky', name+'.png').read_bytes() for name in VOLUMES}
pack_clouds(media)
assert sum(len(media[name]) for name in PACKED_CLOUDS) <= 350*1024
for name, (size, depth) in VOLUMES.items():
    for suffix, factor in [('', 1), ('-preview', 2)]:
        png = media[f'sky/{name}{suffix}.png']
        for row in rgb_rows(png, size*8//factor, size*depth//(8*factor*factor)):
            sys.stdout.buffer.write(row)
`],{cwd:new URL('../hosting/',import.meta.url),maxBuffer:8*1024*1024})
  const images=new Map()
  let cursor=0
  for(const [name,n,d] of [['volume',128,64],['erosion',96,96]]){
    for(const factor of [1,2]){
      const width=8*n/factor,height=n*d/(8*factor*factor)
      const data=new Uint8ClampedArray(width*height*4)
      for(let i=0;i<data.length;i+=4){
        data[i]=pixels[cursor++]
        data[i+1]=pixels[cursor++]
        data[i+2]=pixels[cursor++]
        data[i+3]=255
      }
      images.set('./sky/'+name+(factor===1?'':'-preview')+'.png',{width,height,data})
    }
  }
  assert.equal(cursor,pixels.length)
  let packed=false
  globalThis.document={
    documentElement:{hasAttribute:key=>packed&&key==='data-packed'},
    createElement:()=>({getContext(){
      let source
      return {drawImage(image){source=image},getImageData(){return source}}
    }})
  }
  const requests=[],blocked=new Set()
  t.mock.method(T.TextureLoader.prototype,'loadAsync',async url=>{
    requests.push(url)
    if(blocked.has(url))throw Error('Offline')
    return new T.Texture(images.get(url))
  })
  const original=await cloudFiles()
  packed=true
  requests.length=0
  const preview=await cloudFiles()
  assert.deepEqual(requests,['./sky/volume-preview.png','./sky/erosion-preview.png'])
  for(const key of ['field','erosion']){
    const a=preview[key].image,b=original[key].image
    assert.deepEqual([a.width,a.height,a.depth],[b.width,b.height,b.depth])
    let difference=0
    for(let i=0;i<a.data.length;i+=4){
      if(a.data[i+3]!==255)assert.fail('Missing voxel at '+i)
      for(let c=0;c<3;c++)difference+=Math.abs(a.data[i+c]-b.data[i+c])
    }
    const mean=difference/(a.data.length*.75)
    assert.ok(mean>0&&mean<(key==='field'?6:13),'Unexpected '+key+' preview error '+mean)
  }
  const first=preview.field,noise=preview.erosion,version=noise.version
  const fallback=noise.image.data.slice()
  blocked.add('./sky/erosion.png')
  await Promise.all([preview.refine(),preview.refine()])
  assert.equal(requests.length,4)
  assert.equal(preview.field,first)
  assert.deepEqual(first.image.data,original.field.image.data)
  assert.deepEqual(noise.image.data,fallback)
  blocked.clear()
  await preview.refine()
  assert.equal(preview.erosion,noise)
  assert.equal(noise.version,version+1)
  assert.deepEqual(noise.image.data,original.erosion.image.data)
  blocked.add('./sky/volume-preview.png')
  const partial=await cloudFiles()
  assert.deepEqual(partial.field.image.data,original.field.image.data)
  assert.ok(!Buffer.from(partial.erosion.image.data).equals(original.erosion.image.data))
})
