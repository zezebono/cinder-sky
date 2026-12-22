// Run with node --test web/alpine/check_tears35.mjs
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {gunzipSync} from 'node:zlib'

const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(spec,context,next){
  return spec==='three'?{shortCircuit:true,url:three}:next(spec,context)
}})
const T=await import('three')
const {GLTFLoader}=await import('../public/vendor/loaders/GLTFLoader.js')
const {splitAirframe}=await import('../public/src/panels.js')
const {makeTears}=await import('../public/src/tears.js')
const v=()=>new T.Vector3()
const tag='Torn edges'
const getPart=(shell,id)=>shell.children.find(p=>p.name===id)

for(const [plane,id] of ['f22','su57'].entries())for(const ext of ['glb','bin']){
  test(id+'.'+ext+' exposed metal follows adjacent panels and is reusable',async t=>{
    const file=readFileSync(new URL('../public/models/'+id+'.'+ext,import.meta.url))
    const data=ext==='bin'?gunzipSync(file):file
    const loader=new GLTFLoader().register(()=>({name:'SkipImages',loadTexture:()=>Promise.resolve(new T.Texture())}))
    const {scene:root}=await loader.parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.length),'')
    const shell=splitAirframe(root,plane)
    shell.position.set(-510,980.6,-28)
    shell.rotation.set(-.28,-1.7,1.32)
    const parts=shell.children.map(p=>p.name)
    const sources=shell.children.flatMap(part=>part.children.map(mesh=>{
      const g=mesh.geometry
      return {mesh,g,index:g.index.array.slice(),position:g.attributes.position,paint:mesh.material}
    }))
    const time=performance.now()
    const decorate=makeTears(shell,plane)
    t.diagnostic('preparation '+(performance.now()-time).toFixed(2)+' ms')
    let triangles=0,material
    const links=new Set()
    for(const part of shell.children){
      const detached=new Set(parts.filter(name=>name!==part.name))
      decorate(part,new Set())()
      assert.equal(part.getObjectByName(tag),undefined)
      const undo=decorate(part,detached)
      const trim=part.getObjectByName(tag)
      assert.ok(trim?.children.length,part.name)
      const clone=part.clone()
      const clean=decorate(clone,detached)
      assert.equal(clone.children.filter(c=>c.name===tag).length,1)
      for(const mesh of trim.children){
        const otherName=mesh.name.replace(/^Break at /,'')
        const other=getPart(shell,otherName)
        assert.ok(other&&part!==other)
        links.add(part.name+'>'+otherName)
        const g=mesh.geometry
        material??=mesh.material
        assert.equal(mesh.material,material)
        assert.equal(clone.getObjectByName(mesh.name).geometry,g)
        const bounds=g.boundingBox.clone().translate(part.position)
        assert.ok(part.box.intersectsBox(bounds),mesh.name)
        assert.ok(other.box.clone().expandByScalar(.11).intersectsBox(bounds),mesh.name)
        const {position,normal,color}=g.attributes
        assert.equal(position.count,normal.count)
        assert.equal(position.count,color.count)
        assert.ok(position.count%3===0)
        triangles+=position.count/3
        const p=v()
        for(let i=0;i<position.count;i++){
          assert.ok(Math.abs(p.fromBufferAttribute(normal,i).lengthSq()-1)<1e-5)
          assert.ok(p.fromBufferAttribute(color,i).lengthSq()<3)
          p.fromBufferAttribute(position,i).add(part.position)
          assert.ok(part.box.distanceToPoint(p)<.52,mesh.name)
          assert.ok(other.box.distanceToPoint(p)<.55,mesh.name)
        }
      }
      clean()
      assert.equal(clone.getObjectByName(tag),undefined)
      assert.equal(part.getObjectByName(tag),trim)
      undo();undo()
      assert.equal(part.getObjectByName(tag),undefined)
    }
    for(const pair of links)assert.ok(links.has(pair.split('>').reverse().join('>')),pair)
    for(const key of ['body>wingL','wingR>tipR','tipL>flapL','body>finR','finR>rearR','rearL>tailL','body>rearL','rearR>rearL','body>bow'])assert.ok(links.has(key))
    assert.ok(triangles>8000&&triangles<36000)
    t.diagnostic(links.size+' sides, '+triangles+' triangles when all parts are separated')
    const body=getPart(shell,'body')
    const old=decorate(body,new Set(['wingR']))
    const current=decorate(body,new Set(['wingL']))
    old()
    assert.deepEqual(body.getObjectByName(tag).children.map(m=>m.name),['Break at wingL'])
    current()
    for(const {mesh,g,index,position,paint} of sources){
      assert.equal(mesh.geometry,g)
      assert.deepEqual(g.index.array,index)
      assert.equal(g.attributes.position,position)
      assert.equal(mesh.material,paint)
    }
  })
}
