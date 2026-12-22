// Exercise both unmodified exported flight models against the game logic.
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createFlight} from '../public/src/flight.js'
const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(spec,ctx,next){return spec==='three'?{shortCircuit:true,url:three}:next(spec,ctx)}})
const T=await import('three')
const {GLTFLoader}=await import('../public/vendor/loaders/GLTFLoader.js')
const {splitAirframe}=await import('../public/src/panels.js')
const {breach}=await import('../public/src/breach.js')
const {fracture}=await import('../public/src/rupture.js')
const {createWreck}=await import('../public/src/wreck.js')
const {createContacts}=await import('../public/src/contacts.js')
const v=(...xyz)=>new T.Vector3(...xyz)
for(const [plane,name] of ['f22','su57'].entries()){
  const loader=new GLTFLoader().register(()=>({name:'SkipImages',loadTexture:()=>Promise.resolve(new T.Texture())}))
  const buffer=readFileSync(new URL('../public/models/'+name+'.glb',import.meta.url))
  const {scene:root}=await loader.parseAsync(buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength),'')
  const shell=splitAirframe(root,plane)
  shell.visible=true
  test(name+' upper skin openings are local and reversible',()=>{
    const mesh=root.getObjectByName('Monocoque')
    const src=mesh.geometry,index=src.index.array.slice()
    for(const side of [-1,1]){
      const {shell:cut,rim,center}=breach(src,plane===1,side)
      assert.ok(rim.geometry.attributes.position.count>300)
      const probe=new T.Raycaster(v(center.x,5,center.z),v(0,-1,0))
      assert.ok(probe.intersectObject(mesh).length>0)
      const damaged=new T.Mesh(cut,mesh.material)
      assert.equal(probe.intersectObject(damaged).length,0)
      probe.ray.origin.x*=-1
      assert.ok(probe.intersectObject(damaged).length>0)
      assert.deepEqual(src.index.array,index)
    }
  })
  test(name+' location of swept hit determines the failure and cannot mirror to the far wing',()=>{
    const contact=createContacts(shell)
    for(const sign of [-1,1]){
      const x=sign*3.42
      const hit=contact.cross(v(x,5,2.75),v(x,-5,2.75))
      assert.equal(hit.panel,'wing'+(sign===1?'R':'L'))
      const plan=fracture(shell,plane,hit)
      assert.equal(plan.zone,'wing')
      assert.ok(plan.loading.length>2)
      assert.ok(plan.loading.every(weak=>Math.sign(weak.part.position.x)===sign))
      assert.equal(plan.canopy,false)
    }
    assert.equal(fracture(shell,plane,v(0,1,-5.91)).canopy,true)
    assert.equal(fracture(shell,plane,v(.28,-.37,-5.91)).canopy,false)
    assert.equal(fracture(shell,plane,v(-.57,-.28,6.4)).zone,'aft')
  })
  test(name+' first frame stays at contact, wing breaks in stages, damaged copies cannot affect the original',async()=>{
    const app={scene:new T.Scene(),camera:new T.PerspectiveCamera(),craft:new T.Group(),ground:()=>0}
    const engine=await createWreck(app,()=>{})
    const s=createFlight(plane,{altitude:370,east:36,south:-120})
    const state=createFlight(1-plane,{altitude:830,stepCount:1,steps:[{motion:v()}]})
    const hit=Object.assign(v(-3.6,.08,1.84),{panel:'wingL'})
    engine.destroy(shell,s,hit,v(s.east,s.altitude,s.south).add(hit))
    engine.step(1/60,state,null,null,true,true)
    const core=app.scene.getObjectByName('Failing airframe')
    assert.ok(core.position.distanceTo(v(36,-460,-120))<.0001)
    assert.equal(core.children.length,14)
    assert.equal(engine.stats.separated,0)
    const events=[]
    for(let i=0;i<120;i++){
      const previous=core.children.length
      engine.step(1/60,state,null,null,true)
      if(core.children.length<previous)events.push(i)
    }
    assert.ok(events.length>=3)
    assert.equal(core.getObjectByName('wingL'),undefined)
    assert.ok(core.getObjectByName('wingR'))
    assert.ok(core.getObjectByName('body').getObjectByName('Torn edges'))
    assert.equal(shell.getObjectByName('Torn edges'),undefined)
    assert.ok(core.position.y< -470 && core.position.z< -390)
    assert.ok(core.quaternion.angleTo(new T.Quaternion())>.26)
    engine.clear()
    assert.equal(engine.size,0)
    assert.equal(app.scene.getObjectByName('Failing airframe'),undefined)
    assert.equal(shell.children.length,14)
  })
}
