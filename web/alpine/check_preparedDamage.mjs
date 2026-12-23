// Prepared factory panels and the general airborne path must produce the
// same mutable skin, including after another hit, separation and repair.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'

const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(s,c,next){return s==='three'?{shortCircuit:true,url:three}:next(s,c)}})
const T=await import('three')
const {GLTFLoader}=await import('../public/vendor/loaders/GLTFLoader.js')
const {splitAirframe}=await import('../public/src/panels.js')
const {prepareCreases,prepareEdits,copyPreparedPanel}=await import('../public/src/buckle.js')
const {compact}=await import('../public/src/reimpact.js')
const {disposeCut}=await import('../public/src/rip.js')
const {createContacts}=await import('../public/src/contacts.js')
const {fracture}=await import('../public/src/rupture.js')
const {createAirDamage}=await import('../public/src/airDamage.js')
const identity=new T.Matrix4(),v=(...a)=>new T.Vector3(...a)

function skin(g){
  const attr=a=>a&&[a.itemSize,a.normalized,a.version,a.array]
  return [attr(g.index),g.userData.sourceIndex,g.groups,
    Object.entries(g.attributes).map(([key,a])=>[key,attr(a)])]
}
function shape(root){
  const state=[]
  root?.traverse(o=>state.push([o.name,o.visible,o.position,o.quaternion.toArray(),o.scale,
    o.userData.airBounds,o.userData.sheared,o.isMesh&&skin(o.geometry)]))
  return state
}
async function load(id,jet,packed=false){
  const loader=new GLTFLoader().register(()=>({name:'NoImages',loadTexture:()=>Promise.resolve(new T.Texture())}))
  const file=readFileSync(new URL('../public/models/'+id+(packed?'.bin':'.glb'),import.meta.url))
  const buf=packed?gunzipSync(file):file
  const {scene}=await loader.parseAsync(buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength),'')
  const shell=splitAirframe(scene,jet)
  shell.visible=true
  return shell
}
for(const [jet,id] of ['f22','su57'].entries()){
  test(id+' prepared copies match compact and own all their buffers',async()=>{
    const shell=await load(id,jet)
    prepareCreases(shell,jet)
    const types=new Set()
    for(const part of shell.children)for(const mesh of part.children){
      const src=mesh.geometry
      mesh.updateMatrix()
      const m=new T.Matrix4().makeTranslation(...part.position.toArray()).multiply(mesh.matrix)
      const a=copyPreparedPanel(src,m),b=copyPreparedPanel(src,m),reference=compact(src,m)
      assert.ok(a&&b,part.name+' '+mesh.name)
      assert.deepEqual(skin(a),skin(reference))
      types.add(a.index.array.constructor)
      for(const key of Object.keys(src.attributes)){
        const buf=a.attributes[key].array.buffer
        assert.notEqual(buf,src.attributes[key].array.buffer)
        assert.notEqual(buf,b.attributes[key].array.buffer)
        a.attributes[key].array.fill(0)
      }
      assert.notEqual(a.index.array.buffer,src.index.array.buffer)
      a.index.array.fill(0)
      a.userData.sourceIndex.fill(-1)
      const owner=new T.Mesh(a)
      assert.ok(disposeCut(owner))
      assert.ok(!disposeCut(owner))
      assert.ok(!disposeCut(mesh))
      assert.deepEqual(skin(b),skin(reference))
      assert.deepEqual(skin(copyPreparedPanel(src,m)),skin(reference))
    }
    assert.deepEqual(types,new Set([Uint16Array,Uint32Array]))
  })
  test(id+'.bin prepared and cold strikes match through deformation, re-hit and repair',async()=>{
    const cold=await load(id,jet,true),warm=await load(id,jet,true)
    prepareCreases(warm,jet)
    for(const part of warm.children)for(const mesh of part.children){
      assert.ok(copyPreparedPanel(mesh.geometry,identity))
    }
    const [x,z]=jet?[-.31,-2.37]:[-3.81,2.34]
    const top=createContacts(cold).probe(v(x,16,z),v(x,-16,z),identity)
    const damage=createAirDamage()
    const original=s=>s.getObjectByName(top.panel).getObjectByName('Monocoque').geometry
    const factory=original(warm)
    const strike=(shell,weapon)=>{
      const p=Object.assign(top.clone(),{panel:top.panel,normal:top.normal.clone(),weapon,direction:top.normal.clone().negate()})
      const plan=fracture(shell,jet,p)
      const {fragment,push,record}=damage.strike(shell,p,plan,207)
      return [record,push,plan.anchor,shape(shell),shape(fragment?.frame)]
    }
    for(const weapon of ['gun','gun','missile']){
      const expected=strike(cold,weapon),actual=strike(warm,weapon)
      assert.deepEqual(actual,expected)
      assert.equal(actual[0].detached,Number(weapon==='missile'))
      assert.notEqual(original(warm),factory)
      assert.ok([...prepareEdits(warm,jet)].length)
      assert.equal(copyPreparedPanel(original(warm),identity),null)
    }
    for(const shell of [cold,warm])damage.repair(shell)
    assert.equal(original(warm),factory)
    assert.deepEqual(shape(warm),shape(cold))
    assert.deepEqual(skin(copyPreparedPanel(factory,identity)),skin(compact(factory,identity)))
  })
}

test('groups are private and only untouched, identity-space inputs qualify',()=>{
  const setup=(before=()=>{})=>{
    const g=new T.PlaneGeometry(),part=new T.Group(),shell=new T.Group()
    part.name='body'
    part.add(new T.Mesh(g))
    shell.add(part)
    before(g,part)
    prepareCreases(shell,0)
    return g
  }
  const src=setup()
  src.addGroup(0,3,2);src.addGroup(3,3,1)
  const a=copyPreparedPanel(src,identity)
  assert.deepEqual(skin(a),skin(compact(src,identity)))
  a.groups[0].materialIndex=4
  assert.equal(src.groups[0].materialIndex,2)
  assert.equal(copyPreparedPanel(new T.PlaneGeometry(),identity),null)
  assert.equal(copyPreparedPanel(src,new T.Matrix4().makeRotationX(.1)),null)
  assert.equal(copyPreparedPanel(setup((g,p)=>p.position.x=1),identity),null)
  assert.equal(copyPreparedPanel(setup(g=>g.computeTangents()),identity),null)
  const packed=setup(g=>g.setAttribute('color',new T.Uint8BufferAttribute(12,3,true)))
  assert.equal(copyPreparedPanel(packed,identity),null)
  assert.equal(copyPreparedPanel(setup(g=>g.setIndex(null)),identity),null)
  assert.equal(copyPreparedPanel(setup(g=>g.userData.sourceIndex=Int32Array.of(3,4,1,-1)),identity),null)
  for(const key of ['index','position','normal','uv']){
    const g=setup(),attr=key==='index'?g.index:g.attributes[key]
    attr.needsUpdate=true
    assert.equal(copyPreparedPanel(g,identity),null)
    const other=setup(),buf=key==='index'?other.index:other.attributes[key]
    buf.array=buf.array.slice()
    assert.equal(copyPreparedPanel(other,identity),null)
  }
})
