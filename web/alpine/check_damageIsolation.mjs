// Two pilots can choose the same exterior as the player. Exercise the real
// pooled collision meshes and airborne cuts without a renderer or network.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'

const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(s,c,next){return s==='three'?{shortCircuit:true,url:three}:next(s,c)}})
const T=await import('three')
const {GLTFLoader}=await import('../public/vendor/loaders/GLTFLoader.js')
const {splitAirframe}=await import('../public/src/panels.js')
const {createSquad,squadPool}=await import('../public/src/squad.js')
const {createWreck}=await import('../public/src/wreck.js')

for(const [plane,jet] of ['f22','su57'].entries()){
  test(jet+' pooled contacts, damage and repairs stay local to each pilot across rematches',async()=>{
    const loader=new GLTFLoader().register(()=>({name:'NoImages',loadTexture:()=>Promise.resolve(new T.Texture())}))
    const buffer=readFileSync(new URL('../public/models/'+jet+'.glb',import.meta.url))
    const {scene:root}=await loader.parseAsync(buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength),'')
    const app={scene:new T.Scene(),camera:new T.PerspectiveCamera(),craft:new T.Group(),ground:()=>0,
      damageCoat:source=>({material:source.clone(),mark(){},cool(){}})}
    app.scene.add(root)
    const template=splitAirframe(root,plane),fleet=new Map([[plane,{shell:template}]])
    const world=await createWreck(app,()=>{}),pool=squadPool(app,()=>{})
    world.prepare(template,plane)
    const roster=Array.from({length:4},(_,slot)=>({slot,jet}))
    const panel=plane?'body':'wingL',outside=plane?'bow':'tipL'
    const skin=shell=>shell.getObjectByName(panel).getObjectByName('Monocoque')
    const {geometry,material}=skin(template),positions=geometry.attributes.position.array.slice()
    const centre=plane?[-.31,-2.37]:[-3.81,2.34],edge=plane?[0,-6.8]:[-5.3,3.25]
    const cast=(peer,[x,z])=>peer.contacts.probe(new T.Vector3(x,16,z),new T.Vector3(x,-16,z),new T.Matrix4())
    function intact(peer){
      assert.equal(skin(peer.shell).geometry,geometry)
      assert.equal(skin(peer.shell).material,material)
      assert.equal(cast(peer,centre)?.panel,panel)
      assert.equal(cast(peer,edge)?.panel,outside)
      assert.ok(!peer.shell.getObjectByName('Puncture lip'))
    }
    function strike(peer,weapon){
      const hit=cast(peer,centre),s=peer.rival
      hit.weapon=weapon
      world.shed(peer.shell,s,hit,hit.clone().add(new T.Vector3(s.east,s.altitude,s.south)))
      assert.notEqual(skin(peer.shell).geometry,geometry)
      assert.notEqual(skin(peer.shell).material,material)
      assert.ok(peer.shell.getObjectByName('Puncture lip'))
    }
    const recycled=new Map()
    for(const mode of ['teams','survival']){
      const room={mode,slot:0,size:2,roster,dead:new Set(),inbox:[],send(){}}
      const squad=createSquad(room,{},app,fleet,pool)
      const a=squad.target
      assert.ok(squad.cycle())
      const b=squad.target
      assert.notEqual(a.shell,b.shell)
      assert.notEqual(a.contacts,b.contacts)
      for(const p of [a,b]){
        assert.notEqual(p.shell,template)
        assert.notEqual(p.shell.getObjectByName(panel).box,template.getObjectByName(panel).box)
        if(recycled.has(p.slot))assert.equal(p.shell,recycled.get(p.slot))
        recycled.set(p.slot,p.shell)
        p.shell.visible=true
        intact(p)
      }
      strike(a,'missile')
      assert.equal(cast(a,edge),null)
      intact(b)
      assert.ok(!b.rival.wound)
      strike(b,'gun')
      const other=skin(b.shell)
      assert.notEqual(skin(a.shell).geometry,other.geometry)
      assert.notEqual(skin(a.shell).material,other.material)
      if(mode==='teams'){
        world.repair(a.shell)
        intact(a)
      }else{
        room.dead.add(a.slot)
        squad.retire(a.slot)
        world.destroy(a.shell,a.rival,a.rival.wound,new T.Vector3())
        assert.ok(app.scene.getObjectByName('Failing airframe'))
      }
      assert.equal(skin(b.shell),other)
      assert.equal(cast(b,edge)?.panel,outside)
      assert.equal(skin(template).geometry,geometry)
      assert.equal(skin(template).material,material)
      assert.deepEqual(geometry.attributes.position.array,positions)
      squad.close()
      world.clear()
      assert.equal(world.size,0)
      assert.equal(skin(b.shell).geometry,geometry)
      assert.equal(skin(b.shell).material,material)
    }
  })
}
