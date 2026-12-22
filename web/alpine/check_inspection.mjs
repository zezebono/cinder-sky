import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {test} from 'node:test'

registerHooks({resolve(spec,ctx,next){
  if(spec!=='three'&&spec!=='three/tsl')return next(spec,ctx)
  const file=spec==='three'?'three.webgpu.js':'three.tsl.js'
  return {url:new URL('../public/vendor/'+file,import.meta.url).href,shortCircuit:true}
}})
const T=await import('three')
const {vec3}=await import('three/tsl')
const {inspectionPass,inspectionStudio}=await import('../public/src/inspection.js')

// Exercise the real Three.js scene and node materials without a GPU.
function setup(){
  const camera=new T.PerspectiveCamera()
  const environment=new T.Texture()
  const result={probes:0,environment}
  const renderer={render(scene,eye){
    assert.equal(eye,camera)
    result.scene=scene
    result.shown=[]
    scene.traverseVisible(m=>{
      if(!m.isMesh)return
      m.onBeforeRender()
      result.shown.push(m)
    })
  }}
  const pmrem={fromScene(){result.probes++;return {texture:environment}}}
  const studio=inspectionStudio(renderer,camera,pmrem)
  result.draw=(mode,root,plane,inside)=>studio.draw(mode,[root],plane,inside)
  result.drawParts=studio.draw
  return result
}

test('Pass names default to the normal game render',()=>{
  for(const mode of ['wire','clay','material','final'])assert.equal(inspectionPass(mode),mode)
  assert.equal(inspectionPass('wireframe'),'wire')
  for(const value of [null,undefined,'unknown','constructor'])assert.equal(inspectionPass(value),'final')
})

test('Visible triangle corners follow a moving door, current draw range and replacement geometry',()=>{
  const studio=setup(),root=new T.Group(),door=new T.Group()
  root.add(door)
  const shell=new T.PlaneGeometry(2,3)
  const panel=new T.Mesh(shell,new T.MeshStandardMaterial({side:T.DoubleSide}))
  const dark=new T.Mesh(shell),flare=new T.Mesh(shell,new T.MeshBasicMaterial({blending:T.AdditiveBlending}))
  dark.layers.set(1)
  door.add(panel,dark,flare)
  const original=panel.material
  root.rotation.y=.7
  shell.setDrawRange(0,3)
  studio.draw('wire',root,0,false)
  assert.equal(studio.shown.length,1)
  const [proxy]=studio.shown,wire=proxy.geometry
  assert.notEqual(proxy,panel)
  assert.equal(proxy.material.side,T.DoubleSide)
  assert.ok(proxy.material.colorNode)
  assert.equal(wire.index,null)
  assert.equal(wire.attributes.position.count,shell.index.count)
  for(let i=0;i<shell.index.count;i++){
    const at=(g,k)=>new T.Vector3().fromBufferAttribute(g.attributes.position,k)
    assert.deepEqual(at(wire,i),at(shell,shell.index.getX(i)))
  }
  assert.equal(wire.drawRange.count,3)
  door.rotation.z=.63
  shell.setDrawRange(0,Infinity)
  studio.draw('wire',root,0,false)
  assert.equal(studio.shown[0].geometry,wire)
  assert.equal(wire.drawRange.count,Infinity)
  assert.deepEqual(proxy.matrixWorld,panel.matrixWorld)
  assert.equal(panel.geometry,shell)
  assert.equal(panel.material,original)
  assert.equal(panel.parent,door)
  door.visible=false
  studio.draw('wire',root,0,false)
  assert.equal(studio.shown.length,0)
  door.visible=true
  panel.geometry=new T.BoxGeometry()
  studio.draw('wire',root,0,false)
  assert.equal(proxy.geometry.attributes.position.count,panel.geometry.index.count)
  studio.draw('clay',root,0,false)
  assert.equal(proxy.geometry,panel.geometry)
  assert.equal(proxy.material.map,null)
  assert.ok(proxy.material.isMeshStandardNodeMaterial)
  assert.equal(studio.probes,0)
})

test('Studio paint follows late maps and retains finish nodes without the sky reflection',()=>{
  const studio=setup()
  const skin=new T.MeshPhysicalNodeMaterial({name:'Skin.f22.Satin',map:new T.Texture()})
  skin.colorNode=vec3(.28,.29,.31)
  skin.emissiveNode=vec3(.2,.3,.5)
  const model=new T.Mesh(new T.BoxGeometry(),skin)
  const canopy=new T.Mesh(new T.SphereGeometry(),new T.MeshBasicNodeMaterial({name:'Canopy'}))
  model.add(canopy)
  studio.draw('material',model,0,false)
  const [proxy,glass]=studio.shown
  const coat=proxy.material,shade=glass.material.color.clone()
  assert.equal(studio.scene.environment,studio.environment)
  assert.notEqual(coat,skin)
  assert.equal(coat.colorNode,skin.colorNode)
  assert.equal(coat.emissiveNode,null)
  assert.ok(skin.emissiveNode)
  assert.ok(glass.material.transparent)
  assert.equal(coat.map,skin.map)
  skin.map=new T.Texture()
  studio.draw('material',model,1,false)
  assert.equal(coat.map,skin.map)
  assert.ok(!glass.material.color.equals(shade))
  assert.equal(studio.probes,1)
  studio.draw('clay',model,1,false)
  assert.equal(studio.scene.environment,null)
  assert.ok(!glass.material.transparent)
  assert.equal(model.material,skin)
})

test('Switching to the cockpit draws only its meshes and updates LCDs when textured',()=>{
  const studio=setup(),panel=new T.Mesh(new T.PlaneGeometry())
  const deck=new T.Group()
  const dome=new T.Mesh(new T.SphereGeometry(),new T.MeshPhysicalMaterial({transparent:true,side:T.BackSide}))
  let ticks=0
  panel.onBeforeRender=()=>ticks++
  deck.add(panel,dome)
  studio.draw('material',new T.Mesh(new T.BoxGeometry()),0,false)
  for(const pass of ['wire','clay']){
    studio.draw(pass,deck,1,true)
    assert.equal(studio.shown.length,1)
    assert.equal(ticks,0)
  }
  studio.draw('material',deck,1,true)
  assert.equal(studio.shown.length,2)
  assert.equal(ticks,1)
})

test('Wreckage follows detached surfaces and live vertex deformation',()=>{
  const studio=setup()
  const body=new T.Mesh(new T.BoxGeometry()),tip=new T.Mesh(new T.PlaneGeometry())
  const draw=()=>studio.drawParts('wire',[body,tip],0,false)
  draw()
  assert.equal(studio.shown.length,2)
  const stream=studio.shown[1].geometry
  const v=tip.geometry.attributes.position
  v.setZ(tip.geometry.index.getX(0),.2)
  v.needsUpdate=true
  tip.position.x=1
  body.visible=false
  draw()
  assert.equal(studio.shown.length,1)
  assert.equal(studio.shown[0].geometry,stream)
  assert.equal(stream.attributes.position.getZ(0),Math.fround(.2))
  assert.deepEqual(studio.shown[0].matrixWorld,tip.matrixWorld)
})
