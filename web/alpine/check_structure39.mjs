// Hold the prior hit, approach and terrain fixed while varying one condition.
// Both exports go through the same simulation and rendering path as a duel.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {createFlight} from '../public/src/flight.js'
const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(spec,ctx,next){return spec==='three'?{shortCircuit:true,url:three}:next(spec,ctx)}})
const T=await import('three')
const {GLTFLoader}=await import('../public/vendor/loaders/GLTFLoader.js')
const {createWreck}=await import('../public/src/wreck.js')
const {splitAirframe}=await import('../public/src/panels.js')
const v=(...a)=>new T.Vector3(...a)
const rad=T.MathUtils.degToRad

// Read only the vertices indexed by this panel. Several parts use slices of
// the same attribute, so using all of position.array would measure a whole jet.
function radius(panel){
  const mesh=panel.getObjectByName('Monocoque')
  mesh.updateWorldMatrix(true,false)
  const {index,attributes}=mesh.geometry
  const p=v(),sum=v()
  let sq=0
  for(const i of index.array){
    p.fromBufferAttribute(attributes.position,i).applyMatrix4(mesh.matrixWorld)
    sum.add(p)
    sq+=p.lengthSq()
  }
  return Math.sqrt(sq/index.count-sum.lengthSq()/index.count**2)
}

// A still-attached seam must close even though each side is driven by its
// own set of beams. Never compare positions across detached rigid bodies.
function checkSeams(body,count){
  const seen=new Uint8Array(count),positions=new Float64Array(3*count)
  const p=v(),other=v()
  let pairs=0,maxGap=0
  body.updateWorldMatrix(true,true)
  body.traverse(mesh=>{
    if(mesh.name!=='Monocoque')return
    const {attributes,userData:{sourceIndex}}=mesh.geometry
    assert.equal(sourceIndex.length,attributes.position.count)
    for(let i=0;i<sourceIndex.length;i++){
      const id=sourceIndex[i]
      p.fromBufferAttribute(attributes.position,i).applyMatrix4(mesh.matrixWorld)
      if(seen[id]){
        pairs++
        maxGap=Math.max(maxGap,p.distanceTo(other.fromArray(positions,id*3)))
      }else{
        seen[id]=1
        p.toArray(positions,id*3)
      }
    }
  })
  assert.ok(pairs>0&&maxGap<.003,`max gap ${maxGap}m across ${pairs} shared vertices`)
}

for(const [plane,jet] of ['f22','su57'].entries()){
  test(jet+' contact-driven permanent deformation',async t=>{
    const loader=new GLTFLoader().register(()=>({name:'NoImages',loadTexture:()=>Promise.resolve(new T.Texture())}))
    const bytes=readFileSync(new URL('../public/models/'+jet+'.glb',import.meta.url))
    const {scene:root}=await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'')
    const shell=splitAirframe(root,plane)
    const intact=shell.getObjectByName('Monocoque').geometry.attributes.position
    const original=intact.array.slice()
    const scene=new T.Scene(),camera=new T.PerspectiveCamera()
    const ground=()=>137
    const world=await createWreck({scene,camera,ground,craft:new T.Group()},()=>{})
    let seed
    t.mock.method(Math,'random',()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296))
    function run({speed=240,pitch=-35,bank=0,path=-35}={}){
      seed=12345
      shell.rotation.set(rad(pitch),0,rad(bank),'YXZ')
      // Start just above contact so that a long airborne tumble or an earlier
      // fracture cannot change the condition under test.
      const box=new T.Box3().setFromObject(shell,true)
      const target=createFlight(plane,{altitude:ground()-box.min.y+.08,speed,pathAngle:rad(path)})
      const player=createFlight(1-plane,{east:80,altitude:210,stepCount:2,steps:[{motion:v()},{motion:v()}]})
      const hit=Object.assign(v(0,-.9,-.5),{panel:'body'})
      world.destroy(shell,target,hit,hit.clone().applyQuaternion(shell.quaternion).add(v(0,target.altitude,0)))
      for(let i=0;i<90;i++){
        world.advance(1/120)
        world.advance(1/120)
        world.step(1/60,player,null,null,false,true)
        if(i===7||i===89)checkSeams(scene.getObjectByName('Impact • body'),intact.count)
      }
      const record=world.stats.structure
      assert.equal(world.stats.surface,'ground')
      assert.ok(record)
      const {panel,point,normal,plastic,peak,tears,byPart,nodes,beams}=record
      assert.ok(nodes>0&&beams>0)
      assert.ok(Math.abs(point.y-ground())<.01&&normal.y>.99)
      assert.ok([plastic,peak,record.speed,...Object.values(byPart)].every(x=>Number.isFinite(x)&&x>=0))
      const wreck=scene.children.find(x=>x.visible&&x.getObjectByName('bow'))
      const bow=radius(wreck.getObjectByName('bow'))
      assert.ok(Number.isFinite(bow)&&bow>0)
      const result={panel,plastic,peak,speed:record.speed,tears:[...tears],byPart:{...byPart},bow,point:point.clone()}
      world.clear()
      assert.deepEqual(intact.array,original)
      assert.ok(!world.stats.structure)
      return result
    }

    const slow=run({speed:45}),medium=run({speed:120}),fast=run()
    await t.test('batched frames preserve skin, normals and fragments at release',async()=>{
      // Hold the exact contact fixed and sample pieces at handoff, before
      // a second rigid-body collision could fold the detached skin again.
      const {buckle,disposeCreases}=await import('../public/src/buckle.js')
      function sample(beforeDraw){
        const inbound=v(0,-174,-239),local=v(0,0,plane?-10.55:-9.76)
        const quaternion=new T.Quaternion().setFromAxisAngle(v(1,0,0),-.65)
        const point=v(0,137,0),position=point.clone().sub(local.clone().applyQuaternion(quaternion))
        const h={position,quaternion,spin:v(),velocity:inbound.clone()}
        const contact={normal:v(0,1,0),local,point,panel:'bow',velocity:inbound}
        const links=new Map(shell.children.map(part=>[part.name,{part,node:part.clone()}]))
        const skin={lost:new Set(),expose(){}}
        const group=new T.Group(),samples=[]
        function capture(root){
          const hash=createHash('sha256')
          root.traverse(m=>{
            if(!m.isMesh)return
            const {position,normal}=m.geometry.attributes
            hash.update(position.array).update(normal.array)
          })
          samples.push(hash.digest('hex'))
        }
        const release=(_,joint,frame)=>{capture(frame);disposeCreases(frame)}
        const {update,report}=buckle(group,{skin,h,links,contact,inbound,jet:plane},ground,release,{beforeDraw})
        for(let i=1;i<=60;i++){
          update({h},1/60)
          if(i%6)continue
          if(beforeDraw){
            assert.ok(beforeDraw.size<=1)
            for(const flush of beforeDraw)flush()
            beforeDraw.clear()
          }
          capture(group)
        }
        disposeCreases(group)
        assert.ok(report.cuts.length)
        return {samples,tears:report.tears}
      }
      assert.deepEqual(sample(new Set()),sample())
    })
    await t.test('increasing closing speed changes the structure and the shape of the nose',()=>{
      assert.ok([slow,medium,fast].every(x=>x.panel==='bow'))
      assert.ok(slow.speed<medium.speed&&medium.speed<fast.speed)
      assert.ok(slow.plastic<medium.plastic&&medium.plastic<fast.plastic)
      // Rigid motion alone cannot change the radius of gyration.
      assert.ok(Math.abs(fast.bow-slow.bow)>.01)
    })
    await t.test('a grazing hit leaves less plastic deformation than a dive at the same airspeed',()=>{
      const shallow=run({path:-6})
      assert.equal(shallow.panel,fast.panel)
      assert.ok(shallow.speed<fast.speed&&shallow.plastic<fast.plastic)
    })
    await t.test('opposite bank transfers the first strike and damage to the other wing',()=>{
      const left=run({bank:74,pitch:-6}),right=run({bank:-74,pitch:-6})
      assert.equal(left.panel,'tipL')
      assert.equal(right.panel,'tipR')
      assert.ok(left.point.x<0&&right.point.x>0)
      const wing=(entry,side)=>['wing','tip','flap'].reduce((n,p)=>n+(entry.byPart[p+side]??0),0)
      assert.ok(wing(left,'L')>wing(left,'R'))
      assert.ok(wing(right,'R')>wing(right,'L'))
      assert.ok(left.tears.some(name=>name.endsWith('L')))
      assert.ok(right.tears.some(name=>name.endsWith('R')))
      assert.notDeepEqual(left.tears.sort(),right.tears.sort())
      const gentle=run({bank:74,pitch:-6,speed:45})
      assert.equal(gentle.panel,left.panel)
      assert.ok(gentle.tears.length<left.tears.length)
    })
  })
}
