// Run with node web/alpine/check_contact31.mjs. No browser or model files.
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {test} from 'node:test'

const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(spec,context,next){
  return spec==='three'?{shortCircuit:true,url:three}:next(spec,context)
}})
const T=await import('three')
const {createContacts}=await import('../public/src/contacts.js')
const {runner}=await import('../public/src/runner.js')
const v=(...values)=>new T.Vector3(...values)
const near=(p,q)=>assert.ok(p&&p.distanceTo(q)<1e-5,`${p?.toArray()} != ${q.toArray()}`)
const box=()=>new T.Mesh(new T.BoxGeometry(2,2,2),new T.MeshBasicMaterial())

test('Nested faces work from both sides and respect visibility, translation, scale and reset',()=>{
  const root=new T.Group(),sub=new T.Group()
  sub.add(new T.Mesh(new T.PlaneGeometry(2,2),new T.MeshBasicMaterial()))
  root.add(sub)
  sub.position.set(3,1,2)
  sub.rotation.y=Math.PI/2
  const c=createContacts(root)
  near(c.cross(v(0,1,2),v(5,1,2)),v(3,1,2))
  near(c.cross(v(5,1,2),v(0,1,2)),v(3,1,2))
  assert.equal(c.cross(v(0,1,2),v(2.99,1,2)),null)
  assert.equal(c.cross(v(0,2.02,2),v(5,2.02,2)),null)
  sub.visible=false
  assert.equal(c.cross(v(0,1,2),v(5,1,2)),null)
  sub.visible=true
  root.position.x=-6
  near(c.cross(v(0,1,2),v(0,1,2)),v(-3,1,2))
  assert.equal(c.fraction,.5)
  assert.equal(c.cross(v(0,1,2),v(0,1,2)),null)
  assert.equal(c.fraction,Infinity)
  root.position.x=0
  c.reset()
  root.scale.set(2,1,1)
  near(c.cross(v(4,1,2),v(4,1,2)),v(6,1,2))
})

test('Nearest face wins, including across a half-turn',()=>{
  const root=new T.Group(),block=box()
  root.add(block)
  const c=createContacts(root)
  near(c.cross(v(-8,0,0),v(8,0,0)),v(-1,0,0))
  near(c.cross(v(8,0,0),v(-8,0,0)),v(1,0,0))
  root.rotation.y=Math.PI
  assert.equal(c.cross(v(2,0,0),v(2,0,0)),null)
  root.rotation.y=0
  block.position.set(2,0,0)
  const orbit=createContacts(root)
  root.rotation.y=Math.PI
  assert.ok(orbit.cross(v(0,0,-2),v(0,0,-2)))
})

test('Crossing the empty half of a triangle bounding box is not a touch',()=>{
  const pos=new T.Float32BufferAttribute([-1,-1,0,1,-1,0,-1,1,0],3)
  const geometry=new T.BufferGeometry().setAttribute('position',pos)
  const c=createContacts(new T.Mesh(geometry,new T.MeshBasicMaterial()))
  assert.equal(c.cross(v(.8,.8,2),v(.8,.8,-2)),null)
  near(c.cross(v(-.8,-.8,2),v(-.8,-.8,-2)),v(-.8,-.8,0))
})

test('a new index range after a hit uses the right face, batch and material',()=>{
  for(const Index of [T.Uint16BufferAttribute,T.Uint32BufferAttribute]){
    const g=new T.BufferGeometry()
    const offset=Index===T.Uint32BufferAttribute?65536:3
    const positions=new Float32Array((offset+3)*3)
    positions.set([-1,-1,0,1,-1,0,0,1,0])
    positions.set([7,-1,0,9,-1,0,8,1,0],offset*3)
    g.setAttribute('position',new T.BufferAttribute(positions,3))
    const ids=Array.from({length:128},()=>[0,1,2]).flat()
    g.setIndex(new Index([...ids,offset,offset+1,offset+2,...ids],1))
    const mats=[new T.MeshBasicMaterial(),new T.MeshBasicMaterial()]
    g.addGroup(0,387,0)
    g.addGroup(387,384,1)
    g.setDrawRange(0,384)
    const mesh=new T.Mesh(g,mats),c=createContacts(mesh),before=new T.Matrix4()
    const probe=x=>c.probe(v(x,0,2),v(x,0,-2),before)
    near(probe(0),v())
    assert.equal(probe(8),null)
    g.setDrawRange(384,387)
    mesh.userData.damageRevision=1
    mats[1].visible=false
    assert.equal(probe(0),null)
    near(probe(8),v(8,0,0))
    mats[1].visible=true
    near(probe(0),v())
  }
})

function board(center,stars=[],offset=0){
  const block=new T.Group(),sprite=runner(),piece=box()
  piece.position.x=offset
  block.add(piece)
  block.position.copy(center)
  const contacts=createContacts(block)
  sprite.start(v(),new T.Quaternion(),240,stars)
  const tick=dt=>sprite.step(dt,block.position,stars,1,contacts)
  return {block,sprite,tick}
}

// Replay identical inputs to the half-second mark, then move only the box.
function movingBox(fps,speed){
  const {block,sprite,tick}=board(v(0,0,-160))
  const path=[]
  for(let i=1;i<=4*fps;i++){
    block.position.x=speed*Math.max(0,i/fps-.5)
    const result=tick(1/fps)
    path.push(sprite.pos.clone())
    if(result)return {path,touch:result.touch}
  }
  assert.fail('Sprite never finished')
}

for(const fps of [30,60,120])test('Changing only box motion mid-run changes contact at '+fps+' Hz',()=>{
  const slow=movingBox(fps,12),fast=movingBox(fps,240)
  assert.deepEqual(slow.path.slice(0,fps/2),fast.path.slice(0,fps/2))
  assert.notDeepEqual(slow.path[fps/2+1],fast.path[fps/2+1])
  assert.equal(slow.touch,'mesh')
  assert.ok(slow.path.at(-1).x>2)
  assert.ok(Math.abs(slow.path.at(-1).z+159)<1e-5)
  assert.equal(fast.touch,null)
  assert.ok(fast.path.at(-1).z<-161)
})

test('A tiny clearance past a box must remain a miss',()=>{
  // Keep the exact same path and shift only the mesh relative to its pivot.
  for(const [x,touch] of [[.97,'mesh'],[1.03,null]]){
    const {tick}=board(v(0,0,-100),[],x)
    let result
    for(let i=0;i<240&&!result;i++)result=tick(1/60)
    assert.equal(result.touch,touch)
  }
})

test('A live star changes the path; removing it before overlap restores the box',()=>{
  for(const remove of [false,true]){
    const stars=[null,v(10,0,-125)]
    const {sprite,tick}=board(v(0,0,-160),stars)
    for(let i=0;i<24;i++)assert.equal(tick(1/60),null)
    assert.equal(sprite.chosen,1)
    assert.ok(sprite.pos.x>0)
    if(remove)stars[1]=null
    let result
    for(let i=0;i<180&&!result;i++)result=tick(1/60)
    if(remove){
      assert.equal(sprite.chosen,-1)
      assert.equal(result.touch,'mesh')
    }else{
      assert.deepEqual(result,{touch:'spark',index:1})
      assert.ok(Math.abs(sprite.pos.distanceTo(stars[1])-1.38)<1e-5)
    }
  }
})

test('A moving bright point may cross between samples without touching at either endpoint',()=>{
  const stars=[null,v(6,0,-2.61)]
  const {sprite,tick}=board(v(0,0,-160),stars)
  stars[1].x=-6
  assert.deepEqual(tick(.025),{touch:'spark',index:1})
  assert.ok(sprite.pos.z<0&&sprite.pos.z>-5.22)
  assert.ok(sprite.pos.distanceTo(stars[1])>1.38)
})

test('A single large step stops at the first surface, whether a star or box',()=>{
  for(const [z,touch,stop] of [[-8.9,'spark',-6.85],[-9.2,'mesh',-7]]){
    const {sprite,tick}=board(v(0,0,-8),[v(0,0,z)])
    assert.equal(tick(.05).touch,touch)
    near(sprite.pos,v(0,0,stop))
  }
})

test('A moving face and a star are ordered by touch time, not final face position',()=>{
  // The box starts four units away and recedes another four during the step.
  const distance=240*.87*.05
  const boxContact=distance*4/(distance-4)
  for(const [z,touch,stop] of [[-9.05,'mesh',-boxContact],[-8.25,'spark',-6.2]]){
    const {block,sprite,tick}=board(v(0,0,-5),[v(0,0,z)])
    block.position.z=-9
    assert.equal(tick(.05).touch,touch)
    near(sprite.pos,v(0,0,stop))
  }
})

test('An invisible box does not produce a contact when crossed',()=>{
  const {block,tick}=board(v(0,0,-80))
  block.visible=false
  let result
  for(let i=0;i<240&&!result;i++)result=tick(1/60)
  assert.equal(result.touch,null)
})
