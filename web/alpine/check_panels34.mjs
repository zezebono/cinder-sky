// node web/alpine/check_panels34.mjs — exercise the shipped loader and meshes, no DOM.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {test} from 'node:test'
import {gunzipSync} from 'node:zlib'

const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(spec,context,next){
  return spec==='three'?{shortCircuit:true,url:three}:next(spec,context)
}})
const T=await import('three')
const {GLTFLoader}=await import('../public/vendor/loaders/GLTFLoader.js')
const {splitAirframe}=await import('../public/src/panels.js')
const pairs=['wing','tip','flap','fin','tail','rear']
const expected=['bow','body',...pairs.flatMap(n=>[n+'L',n+'R'])].sort()
const controls={Swing_tail:'tail',Outer_flap:'flap',Fin_tab:'fin'}
const point=new T.Vector3()
const near=(a,b,name)=>assert.ok(a.distanceTo(b)<1e-5,name)

// Count directed triples per source, including any repeated triangles in the art.
function tally(bag,indices,delta){
  assert.equal(indices.length%3,0)
  for(let i=0;i<indices.length;i+=3){
    const key=indices[i]+','+indices[i+1]+','+indices[i+2]
    const n=(bag.get(key)||0)+delta
    if(n===0)bag.delete(key)
    else bag.set(key,n)
  }
}

for(const [plane,id] of ['f22','su57'].entries())for(const ext of ['glb','bin']){
  test(id+'.'+ext+' partitions the intact airframe exactly once',async t=>{
    const file=readFileSync(new URL('../public/models/'+id+'.'+ext,import.meta.url))
    const data=ext==='bin'?gunzipSync(file):file
    const loader=new GLTFLoader().register(()=>({name:'SkipImages',loadTexture:()=>Promise.resolve(new T.Texture())}))
    const {scene:root}=await loader.parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.length),'')
    const parent=new T.Group(),sources=new Map()
    parent.add(root)
    root.visible=false // Same as a cached companion. Parts are local to its current pose.
    root.position.set(210,450,-18)
    root.rotation.set(.11,-2.5,.46)
    root.traverse(m=>{
      if(!m.isMesh||!m.visible)return
      assert.ok(!sources.has(m.name))
      const indices=m.geometry.index.array.slice(),bag=new Map()
      tally(bag,indices,1)
      sources.set(m.name,{m,bag,indices})
    })
    const shell=splitAirframe(root,plane)
    assert.equal(shell.parent,parent)
    assert.ok(!shell.visible&&!root.visible)
    assert.deepEqual(shell.children.map(p=>p.name).sort(),expected)
    shell.position.copy(root.position)
    shell.quaternion.copy(root.quaternion)
    parent.updateMatrixWorld(true)
    let count=0
    for(const part of shell.children){
      const box=new T.Box3(),name=part.name
      assert.ok(part.children.length>0,name)
      for(const mesh of part.children){
        const {m,bag}=sources.get(mesh.name)
        const control=controls[m.name.slice(2)]
        if(control)assert.equal(name,control+m.name[0],m.name)
        const g=mesh.geometry,src=m.geometry
        assert.notEqual(g,src)
        assert.notEqual(g.index,src.index)
        assert.equal(mesh.material,m.material)
        for(const key in src.attributes)assert.equal(g.attributes[key],src.attributes[key],key)
        assert.ok(mesh.matrixWorld.elements.every((x,i)=>Math.abs(x-m.matrixWorld.elements[i])<1e-5),mesh.name)
        assert.ok(g.index.count>0&&g.boundingSphere.radius>0)
        const local=new T.Box3()
        for(const i of g.index.array)local.expandByPoint(point.fromBufferAttribute(g.attributes.position,i))
        near(local.min,g.boundingBox.min,name)
        near(local.max,g.boundingBox.max,name)
        near(local.getCenter(point),g.boundingSphere.center,name)
        assert.ok(Math.abs(local.getSize(point).length()/2-g.boundingSphere.radius)<1e-5,name)
        box.union(local.applyMatrix4(mesh.matrix))
        tally(bag,g.index.array,-1)
        count+=g.index.count/3
      }
      near(box.getCenter(point),new T.Vector3(),name)
      near(box.max,part.half,name)
      assert.ok(part.half.toArray().every(x=>x>.04&&x<5),name)
      if(/[LR]$/.test(name))assert.ok(part.position.x*(name.endsWith('L')?-1:1)>1,name)
      if(ext==='glb')t.diagnostic(name+' size (m) '+part.half.toArray().map(x=>(2*x).toFixed(2)).join(' × '))
    }
    for(const {m,bag,indices} of sources.values()){
      assert.deepEqual(m.geometry.index.array,indices,m.name)
      assert.equal(bag.size,0,m.name+' has missing or duplicated triangles')
    }
    assert.equal(count,Array.from(sources.values()).reduce((sum,s)=>sum+s.indices.length/3,0))
    t.diagnostic(sources.size+' meshes, '+count+' triangles, '+shell.children.length+' panels')
  })
}
