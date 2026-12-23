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
const {createAirDamage}=await import('../public/src/airDamage.js')
const v=(...a)=>new T.Vector3(...a),r=Math.PI/180
function verifyBounds(root){
  let checked=0
  root.traverse(m=>{
    if(!m.isMesh||!m.geometry.userData.sourceIndex)return
    const g=m.geometry,box=g.boundingBox?.clone(),sphere=g.boundingSphere?.clone()
    g.computeBoundingBox()
    g.computeBoundingSphere()
    assert.deepEqual(box,g.boundingBox,m.name+' box')
    assert.deepEqual(sphere,g.boundingSphere,m.name+' sphere')
    checked++
  })
  assert.ok(checked>0)
}
for(const [jet,id] of ['f22','su57'].entries()){
  for(const side of [-1,1])test(id+' cut distance follows both gun openings and the tear on wing '+side,async()=>{
    const loader=new GLTFLoader().register(()=>({name:'NoImages',loadTexture:()=>Promise.resolve(new T.Texture())}))
    const bytes=readFileSync(new URL('../public/models/'+id+'.glb',import.meta.url))
    const {scene}=await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'')
    const shell=splitAirframe(scene,jet),damage=createAirDamage()
    shell.visible=true
    const contacts=createContacts(shell),wing=shell.getObjectByName(side<0?'wingL':'wingR')
    const geometry=()=>wing.getObjectByName('Monocoque').geometry
    const original=geometry(),paint=original.attributes.color
    assert.equal(paint.itemSize,4)
    const hits=[[3.45,1.92,'gun'],[3.81,2.37,'gun'],[3.61,2.53,'missile']].map(([x,z,weapon])=>{
      const hit=contacts.cross(v(side*x,8,z),v(side*x,-8,z))
      assert.equal(hit.panel,wing.name)
      return Object.assign(hit,{weapon})
    })
    for(const [i,hit] of hits.entries()){
      const {record,fragment}=damage.strike(shell,hit,{anchor:v()},205)
      assert.ok(record.edges>0)
      if(i<2){
        const {color,position}=geometry().attributes
        const lips=[0,0],p=v()
        let band=0
        for(let j=0;j<color.count;j++){
          const a=color.getW(j)
          if(a>.62&&a<.75)band++
          if(Math.abs(a-.6)>1e-5)continue
          p.fromBufferAttribute(position,j)
          for(let k=0;k<=i;k++)if(p.distanceTo(hits[k])<.25)lips[k]++
        }
        assert.ok(lips.slice(0,i+1).every(n=>n>5))
        assert.ok(band>0)
      }else{
        assert.ok(fragment)
        // Only the new tear has matching vertices on both pieces. Check
        // shared edges well away from the missile's own puncture as well.
        const seam=new Map(),p=v()
        let shared=0,far=0
        for(const piece of [wing,fragment.frame]){
          const g=piece.getObjectByName('Monocoque').geometry
          assert.ok(!g.userData.remap)
          const {position,color}=g.attributes
          for(let j=0;j<position.count;j++){
            const key=p.fromBufferAttribute(position,j).toArray().join(',')
            if(piece===wing)seam.set(key,color.getW(j))
            else if(seam.has(key)){
              assert.ok(Math.abs(seam.get(key)-.6)<1e-5)
              assert.ok(Math.abs(color.getW(j)-.6)<1e-5)
              shared++
              if(p.distanceTo(hit)>1.1)far++
            }
          }
        }
        assert.ok(shared>5&&far>0)
      }
    }
    damage.repair(shell)
    assert.equal(geometry(),original)
    for(let j=0;j<paint.count;j++)assert.equal(paint.getW(j),1)
  })

  test(id+' airborne tears retain their own skin from contact through ground handoff and reset',async t=>{
    let seed=521
    t.mock.method(Math,'random',()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296))
    const loader=new GLTFLoader().register(()=>({name:'NoImages',loadTexture:()=>Promise.resolve(new T.Texture())}))
    const buffer=readFileSync(new URL('../public/models/'+id+'.glb',import.meta.url))
    const {scene:root}=await loader.parseAsync(buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength),'')
    const shell=splitAirframe(root,jet)
    shell.visible=true
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(),ground=()=>80
    const app={scene,camera,craft:new T.Group(),ground}
    const engine=await createWreck(app,()=>{})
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
      verifyBounds(core)
      if(cut)verifyBounds(broken)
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
    // The first hit gets a frame to prepare the skin. The second goes
    // straight to the next impact before a frame can be displayed.
    const draws=app.beforeDraw=new Set()
    const direction=aim(jet?64:63)
    for(const [i,[x,z]] of [[0,0],[-.13,.19],[.19,-.08]].entries()){
      const hit=probe(top.clone().add(v(x,0,z)),direction)
      hit.weapon='gun'
      const where=hit.clone().add(v(0,400,0))
      if(i<2){
        target.damage+=.34
        engine.shed(shell,target,hit,where)
        verifyBounds(shell)
        assert.equal(draws.size,1)
        if(!i){
          const [resume]=draws
          engine.step(1/120,player,null,null,false)
          assert.deepEqual([...draws],[resume])
          resume()
          draws.clear()
          engine.step(1/120,player,null,null,false)
          assert.equal(draws.size,1)
          for(const draw of draws)draw()
          draws.clear()
        }
      }else engine.destroy(shell,target,hit,where)
    }
    assert.deepEqual(engine.stats.airHits.map(h=>h.detached),[0,0,1])
    assert.ok(engine.stats.airHits.every(h=>h.edges>0))
    engine.clear()
    assert.equal(draws.size,0)
    assert.deepEqual(pristine.attributes.position.array,saved)
    assert.equal(engine.stats.airHits.length,0)
  })
}

test('another strike preserves Three bounds for interleaved and morph positions',()=>{
  const shell=new T.Group(),part=new T.Group(),damage=createAirDamage()
  part.name='body'
  part.box=new T.Box3(v(-7,-1,-1),v(5,2,3))
  shell.add(part)
  part.add(new T.Mesh(new T.PlaneGeometry()),new T.Mesh(new T.PlaneGeometry()))
  const hit=Object.assign(v(5,0,0),{panel:'body',weapon:'gun',normal:v(0,0,1),direction:v(0,0,-1)})
  const strike=()=>damage.strike(shell,hit,{anchor:v()},200)
  strike()
  const [a,b]=part.children.map(m=>m.geometry)
  const original=a.attributes.position
  const packed=new T.InterleavedBuffer(new Float32Array([20,0,0,0,20,1,2,3,20,0,2,1,20,2,0,1]),4)
  a.setAttribute('position',new T.InterleavedBufferAttribute(packed,3,1))
  b.morphAttributes.position=[b.attributes.position.clone().setX(0,-7)]
  strike()
  assert.equal(a.boundingBox.max.x,2)
  assert.equal(b.boundingBox.min.x,-7)
  verifyBounds(shell)
  // Return ownership to the damage system's own disposable attribute.
  a.setAttribute('position',original)
  damage.clear()
})
