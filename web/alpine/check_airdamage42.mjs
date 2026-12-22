// Hit the same face at different angles, then let a damaged airframe
// reach solid terrain. Check ownership, both halves and the next round.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import {createFlight} from '../public/src/flight.js'
const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(s,ctx,next){return s==='three'?{shortCircuit:true,url:three}:next(s,ctx)}})
const T=await import('three')
const {GLTFLoader}=await import('../public/vendor/loaders/GLTFLoader.js')
const {splitAirframe}=await import('../public/src/panels.js')
const {createContacts}=await import('../public/src/contacts.js')
const {createWreck}=await import('../public/src/wreck.js')
const v=(...a)=>new T.Vector3(...a),r=Math.PI/180
for(const [jet,id] of ['f22','su57'].entries()){
  test(id+' airborne tears retain their own skin from contact through ground handoff and reset',async t=>{
    let seed=521
    t.mock.method(Math,'random',()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296))
    const loader=new GLTFLoader().register(()=>({name:'NoImages',loadTexture:()=>Promise.resolve(new T.Texture())}))
    const buffer=readFileSync(new URL('../public/models/'+id+'.glb',import.meta.url))
    const {scene:root}=await loader.parseAsync(buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength),'')
    const shell=splitAirframe(root,jet)
    shell.visible=true
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(),ground=()=>80
    const engine=await createWreck({scene,camera,craft:new T.Group(),ground},()=>{})
    const player=createFlight(1-jet,{altitude:142,east:150,stepCount:0,steps:[]})
    const panel=jet?'body':'wingL',owner=shell.getObjectByName(panel)
    engine.prepare(shell,jet)
    const contacts=createContacts(shell)
    const pristine=owner.getObjectByName('Monocoque').geometry
    const saved=pristine.attributes.position.array.slice()
    const probe=(at,d)=>contacts.probe(at.clone().addScaledVector(d,-16),at.clone().addScaledVector(d,16),new T.Matrix4())
    const top=probe(jet?v(-.31,0,-2.37):v(-3.81,0,2.34),v(0,-1,0))
    assert.equal(top.panel,panel)
    const aim=angle=>v(jet?.48:.7,0,-1).projectOnPlane(top.normal).normalize()
      .multiplyScalar(Math.cos(angle*r)).addScaledVector(top.normal,-Math.sin(angle*r))
    const angles=jet?[64]:[7,78]
    for(const angle of angles){
      const state=createFlight(jet,{altitude:102,speed:185,pathAngle:-.62})
      const hit=probe(top,aim(angle))
      assert.ok(hit.distanceTo(top)<.001)
      hit.weapon='missile'
      engine.destroy(shell,state,hit,hit.clone().add(v(0,102,0)))
      const [record]=engine.stats.airHits
      assert.ok(Math.abs(record.incidence-Math.sin(angle*r))<.001)
      assert.ok(record.edges>10)
      const cut=angle>45
      assert.equal(record.detached,Number(cut))
      const core=scene.getObjectByName('Failing airframe')
      const broken=scene.getObjectByName('Air fracture • '+panel)
      assert.equal(!!broken,cut)
      assert.ok(core.getObjectByName('Puncture lip'))
      assert.notEqual(core.getObjectByName(panel).getObjectByName('Monocoque').geometry,pristine)
      if(cut){
        assert.ok(!core.getObjectByName(jet?'bow':'tipL'))
        assert.ok(broken.getObjectByName('Fractured metal'))
        assert.ok(core.getObjectByName('Fractured metal'))
        assert.ok(!core.getObjectByName(panel).getObjectByName('Torn edges'))
      }
      engine.step(1/120,player,null,null,false,true)
      const offset=broken?.position.clone().sub(core.position)
      for(let i=0;i<8;i++)engine.step(1/120,player,null,null,false)
      if(broken)assert.ok(broken.position.clone().sub(core.position).distanceTo(offset)>.05)
      for(let i=0;i<100&&engine.stats.surface!=='ground';i++)engine.step(1/120,player,null,null,false)
      assert.equal(engine.stats.surface,'ground')
      const wreck=scene.getObjectByName('Impact • body')
      assert.ok(wreck)
      if(cut)assert.ok(!wreck.getObjectByName(jet?'bow':'tipL'))
      assert.ok(wreck.getObjectByName('Puncture lip'))
      for(let i=0;i<65;i++)engine.step(1/120,player,null,null,false)
      assert.ok(engine.stats.structure.plastic>0)
      for(const section of scene.children.filter(m=>m.name.startsWith('Impact •')||m===broken)){
        section.traverse(m=>{
          if(!m.isMesh)return
          assert.ok(m.geometry.attributes.position.array.every(Number.isFinite))
          assert.ok(m.geometry.attributes.normal.array.every(Number.isFinite))
        })
      }
      engine.clear()
      assert.equal(engine.size,0)
      assert.equal(owner.getObjectByName('Monocoque').geometry,pristine)
      assert.ok(!scene.getObjectByName('Puncture lip')&&!shell.getObjectByName('Fractured metal'))
      assert.ok(probe(top,aim(angle)).distanceTo(top)<.001)
    }
    const target=createFlight(jet,{altitude:400,speed:205})
    const direction=aim(jet?64:63)
    for(const [i,[x,z]] of [[0,0],[-.13,.19],[.19,-.08]].entries()){
      const hit=probe(top.clone().add(v(x,0,z)),direction)
      hit.weapon='gun'
      const where=hit.clone().add(v(0,400,0))
      if(i<2){
        target.damage+=.34
        engine.shed(shell,target,hit,where)
      }else engine.destroy(shell,target,hit,where)
    }
    assert.deepEqual(engine.stats.airHits.map(h=>h.detached),[0,0,1])
    assert.ok(engine.stats.airHits.every(h=>h.edges>0))
    engine.clear()
    assert.deepEqual(pristine.attributes.position.array,saved)
    assert.equal(engine.stats.airHits.length,0)
  })
}
