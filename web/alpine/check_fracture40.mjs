// Move one rounded ridge under the same panel of the same GLB. The
// trajectories, cuts, cap vertices and released bodies are all live.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import {createFlight} from '../public/src/flight.js'
const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(spec,ctx,next){return spec==='three'?{shortCircuit:true,url:three}:next(spec,ctx)}})
const T=await import('three')
const {GLTFLoader}=await import('../public/vendor/loaders/GLTFLoader.js')
const {createWreck}=await import('../public/src/wreck.js')
const {splitAirframe}=await import('../public/src/panels.js')
const v=(...args)=>new T.Vector3(...args)
for(const [plane,jet] of ['f22','su57'].entries()){
  test(jet+' material failure follows concentrated work inside a single panel',async t=>{
    const loader=new GLTFLoader().register(()=>({name:'NoImages',loadTexture:()=>Promise.resolve(new T.Texture())}))
    const buffer=readFileSync(new URL('../public/models/'+jet+'.glb',import.meta.url))
    const {scene:root}=await loader.parseAsync(buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength),'')
    const shell=splitAirframe(root,plane)
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(),base=82
    const ground=(x,z)=>base+1.8*Math.exp(-.5*((plane?z:x)**2/1.18**2+(plane?x:z)**2/2.02**2))
    const world=await createWreck({scene,craft:new T.Group(),camera,ground},()=>{})
    world.prepare(shell,plane)
    const axis=plane?2:0
    const panel=plane?'body':'wingL'
    const points=plane?[-2.2,.3,2.4]:[3,3.55,4]
    const indices=shell.getObjectByName(panel).getObjectByName('Monocoque').geometry.index
    const intact=indices.array.slice(),positions=[]
    let seed
    t.mock.method(Math,'random',()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296))
    for(const [ridge,speed] of [[points[0],45],...points.map(p=>[p,165])]){
     const D=Math.PI/180
     shell.rotation.set(3*D,0,(plane?7:13)*D,'YXZ')
     const east=plane?0:ridge,south=speed*Math.cos(-80*D)*.147-(plane?ridge:2.36)
     const hit=Object.assign(v(.1,0,-4.26),{panel:'bow'})
     const altitude=base+1.8-new T.Box3().setFromObject(shell,true).min.y+(10-speed*Math.sin(-80*D))*.147
     const target=createFlight(plane,{east,south,altitude,speed,pathAngle:-80*D})
     const player=createFlight(1-plane,{altitude:base,stepCount:0,steps:[]})
     seed=99017
     world.destroy(shell,target,hit,hit.clone().applyQuaternion(shell.quaternion).add(v(east,altitude,south)))
     for(let i=0;i<50;i++)world.step(1/120,player,null,null,false)
     const rec=world.stats.structure
     assert.equal(rec.panel,panel)
     if(speed===45){
       assert.ok(rec.plastic>0)
       assert.equal(rec.cuts.length,0)
     }else{
       const split=rec.cuts.find(c=>c.panel===panel)
       assert.ok(split&&split.broken>0&&split.edges>30)
       positions.push(plane?split.at[axis]:-split.at[axis])
       const kept=scene.getObjectByName('Impact • body')
       const shard=scene.getObjectByName('Detached skin')
       assert.ok(kept&&shard)
       for(const part of [kept.getObjectByName(panel),shard.getObjectByName(panel+' • sheared')]){
         const cap=part.getObjectByName('Fractured metal')
         assert.ok(cap&&cap.geometry.index.count>0)
         const g=part.getObjectByName('Monocoque').geometry
         assert.ok(g.userData.sourceIndex.includes(-1))
         assert.ok(g.attributes.position.array.every(Number.isFinite))
         assert.ok(cap.geometry.attributes.position.array.every(Number.isFinite))
       }
       const relative=()=>shard.getWorldPosition(v()).sub(kept.getWorldPosition(v()))
       const before=relative()
       for(let i=0;i<22;i++)world.step(1/120,player,null,null,false)
       assert.ok(relative().distanceTo(before)>.01)
     }
     world.clear()
     assert.deepEqual(indices.array,intact)
     assert.ok(!scene.getObjectByName('Fractured metal')&&world.size===0)
    }
    assert.ok(positions[0]+.12<positions[1]&&positions[1]+.12<positions[2])
    t.diagnostic(jet+' tear locations, metres: '+positions.map(n=>n.toFixed(3)).join(', '))
  })
}
