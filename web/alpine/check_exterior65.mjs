// Exercise the actual models and door animations, including hidden ancestors.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'

const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(spec,ctx,next){
  return spec==='three'?{url:three,shortCircuit:true}:next(spec,ctx)
}})
const T=await import('three')
const {GLTFLoader}=await import('../public/vendor/loaders/GLTFLoader.js')
const {interior}=await import('../public/src/interior.js')
const {refineHood}=await import('../public/src/sill.js')
const {bayAnimation}=await import('../public/src/bay.js')
const {exteriorCockpit,shadowLayer}=await import('../public/src/cockpitCull.js')
const loader=new GLTFLoader().register(()=>({name:'NoImages',loadTexture:()=>Promise.resolve(new T.Texture())}))

for(const jet of ['f22','su57']){
  const su=jet==='su57'
  const bytes=readFileSync(new URL('../public/models/'+jet+'.glb',import.meta.url))
  const {scene:root}=await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'')
  if(su)refineHood(root)
  interior(root,su)
  const scene=new T.Scene(),craft=new T.Group()
  scene.add(craft)
  craft.add(root)
  const bay=bayAnimation(scene,craft)
  bay.bind(root,su)

  test(jet+' exterior cockpit respects camera angle, aircraft attitude and damaged skin',()=>{
    const cull=exteriorCockpit(root,su),camera=new T.PerspectiveCamera()
    const parts=new Map()
    root.traverse(m=>{if(m.isMesh)parts.set(m.userData.mesh_id||m.name.replaceAll('_',' '),m)})
    const shown=name=>parts.get(name).layers.test(camera.layers)
    const look=(x,y,z)=>{
      camera.position.set(x,y,z)
      root.localToWorld(camera.position)
      cull(camera)
      assert.ok(shown('Crown glass')&&shown('Tub • graphite')&&shown('Sill • studs'))
    }
    for(const bank of [0,1.8,Math.PI]){
      craft.rotation.set(.17,.64,bank,'YXZ')
      look(0,6,30)
      assert.ok(shown('Pilot • contoured helmet')&&shown('Interior • canvas and seals'))
      assert.ok(!shown('Pilot • pleated sleeves')&&!shown('Cowl • combiner'))
      assert.ok(parts.get('Pilot • pleated sleeves').layers.isEnabled(shadowLayer))
      look(0,-14,0)
      assert.ok(!shown('Pilot • contoured helmet')&&!shown('Interior • canvas and seals'))
      look(25,4,0)
      assert.ok([...parts.values()].every(m=>m.layers.test(camera.layers)))
    }
    craft.rotation.set(0,0,0)
    const skin=parts.get('Monocoque')
    skin.visible=false
    look(0,-14,0)
    assert.ok(shown('Pilot • contoured helmet'))
    skin.visible=true
    look(0,6,30)
    assert.ok(!shown('Pilot • visor'))
    look(0,2,-12)
    assert.ok(shown('Pilot • visor'))
  })

  test(jet+' closed doors keep the seam, open only their own lining and release one prop',()=>{
    const trims=[]
    root.traverse(o=>{if(o.name==='Rolled edge and pressed enamel')trims.push(o.geometry)})
    assert.equal(trims.length,su?4:2)
    const visible=()=>{
      const stored=[]
      root.traverseVisible(o=>{if(o.userData.cell!==undefined)stored.push(o)})
      return stored
    }
    const full=()=>trims.filter(g=>g.drawRange.count>=g.attributes.position.count).length
    const closed=()=>{
      assert.equal(visible().length,0)
      assert.equal(full(),0)
      for(const g of trims)assert.ok(g.drawRange.count>0&&g.drawRange.count%3===0)
    }
    const advance=dt=>bay.animate(dt,{view:0})
    closed()
    bay.inspect()
    advance(.61)
    assert.equal(visible().length,6)
    assert.equal(full(),trims.length)
    bay.inspect()
    advance(.61)
    closed()
    for(const kind of ['medium','short','medium','short']){
      assert.ok(bay.start(kind))
      advance(1/120)
      const leaves=su&&kind==='short'?0:2
      assert.equal(full(),leaves)
      advance(.61)
      const count=su?(kind==='short'?1:2):6
      assert.equal(visible().length,count)
      assert.equal(new Set(visible().map(m=>m.userData.cell)).size,1)
      advance(.34)
      assert.equal(visible().length,count-1)
      const free=scene.getObjectByName('Cinder Sky • arcade prop')
      assert.ok(free.visible&&free.userData.kind===kind)
      advance(1.21)
      closed()
      assert.ok(free.visible)
      advance(.6)
      assert.ok(!free.visible)
      closed()
    }
    bay.inspect()
    advance(.61)
    assert.ok(bay.start('short'))
    advance(.1)
    assert.equal(visible().length,6)
    bay.cancel()
    closed()
    bay.bind(root,su)
    closed()
  })
}
