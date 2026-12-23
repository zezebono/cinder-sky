import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {gunzipSync} from 'node:zlib'

const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(spec,ctx,next){
  return spec==='three'?{shortCircuit:true,url:three}:next(spec,ctx)
}})
const T=await import('three')
const {GLTFLoader}=await import('../public/vendor/loaders/GLTFLoader.js')
const {createPrism}=await import('../public/src/prism.js')
const {createLightPanel}=await import('../public/src/lightPanel.js')

for(const [plane,jet] of ['f22','su57'].entries()){
  test(jet+' light panel samples match full-skin hits using under 1% of the triangles',async t=>{
    const loader=new GLTFLoader().register(()=>({name:'SkipImages',loadTexture:()=>Promise.resolve(new T.Texture())}))
    const bytes=gunzipSync(readFileSync(new URL('../public/models/'+jet+'.bin',import.meta.url)))
    const {scene}=await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'')
    // The gun cover has already been cut into the skin when the game fits the light.
    createPrism(scene,!!plane)
    const skin=scene.getObjectByName('Monocoque')
    const full=new T.Mesh(skin.geometry,skin.material)
    const cast=T.Raycaster.prototype.intersectObject
    const rays=t.mock.method(T.Raycaster.prototype,'intersectObject',function(sample,recursive){
      const expected=cast.call(this,full,recursive)
      const hits=cast.call(this,sample,recursive)
      assert.ok(sample.geometry.index.count*100<full.geometry.index.count)
      assert.deepEqual(hits[0].point,expected[0].point)
      return hits
    })
    assert.ok(createLightPanel(scene,!!plane))
    assert.equal(rays.mock.callCount(),5)
  })
}
