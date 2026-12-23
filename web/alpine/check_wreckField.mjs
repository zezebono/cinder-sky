import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
const url=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(s,c,next){return s==='three'?{shortCircuit:true,url}:next(s,c)}})
const {Vector3,Quaternion}=await import('three')
const {wreckField,deflect}=await import('../public/src/wreckField.js')
const v=(...xyz)=>new Vector3(...xyz)
const near=(p,q)=>assert.ok(p.distanceTo(q)<1e-7)
const rib=(x,z,r)=>[{p:v(x-r,100,z)},{p:v(x+r,100,z)},{p:v(30,8888,12),gone:true}]

test('a leak follows the closest live span in world space as the wreck buckles',()=>{
  const ribs=[rib(18000,1,1),rib(18000,4,2),rib(18003,4,1),rib(18003,7,1)]
  const body={ribs,liveRibs:ribs.slice(1)}
  const leak=v(18001.5,100,4)
  const field=wreckField({body},leak)
  const {a,b}=field
  near(a,v(18000,100,4))
  near(b,v(18003,100,4))
  assert.ok(Math.abs(field.radius-.8)<1e-7)
  for(const node of ribs[2])node.p.z+=1
  assert.equal(wreckField({body},leak,field),field)
  assert.equal(field.a,a)
  assert.equal(field.b,b)
  near(b,v(18003,100,5))
  body.liveRibs=[ribs[3]]
  wreckField({body},leak,field)
  near(a,v(18003,100,7))
  near(b,a)
  body.liveRibs=[]
  assert.equal(wreckField({body},leak,field),null)
  assert.equal(wreckField({body:{ribs:[[{p:v(),gone:true}]]}},leak,field),null)
})

test('a loose wing capsule follows its longest rotated axis and stays thin',()=>{
  const h={position:v(4,5,6),quaternion:new Quaternion().setFromAxisAngle(v(0,0,1),Math.PI/2)}
  const field=wreckField({h,half:v(3,.1,1)},v(),{})
  near(field.a,v(4,2.1,6))
  near(field.b,v(4,7.9,6))
  assert.equal(field.radius,.1)
  const p=h.position.clone(),velocity=v(-1,-1,2)
  assert.ok(deflect(field,p,velocity,.04))
  near(p,v(4.14,5,6))
  assert.ok(velocity.x>=-1e-7&&velocity.z===2)
  assert.equal(wreckField({h,half:v()},p,field),null)
  assert.equal(wreckField({},p),null)
})

test('padded sides, rounded ends and collapsed spans redirect tangential flow',()=>{
  const field={a:v(-1,0,0),b:v(1,0,0),radius:.75}
  const p=v(0,0,.8),velocity=v(3,0,-2)
  assert.ok(deflect(field,p,velocity,.15))
  near(p,v(0,0,.9))
  assert.ok(velocity.z>=0&&velocity.y>0&&velocity.x===3)
  p.set(1.2,0,0)
  velocity.set(-2,1,0)
  deflect(field,p,velocity)
  near(p,v(1.75,0,0))
  assert.ok(velocity.x>=0)
  field.a.copy(field.b)
  p.copy(field.b)
  velocity.set(0,-3,0)
  deflect(field,p,velocity)
  near(p,v(1,.75,0))
  assert.ok(velocity.y>0)
  const before=velocity.clone()
  assert.equal(deflect(null,p,velocity,.3),false)
  assert.equal(deflect(field,p,velocity),false)
  near(p,v(1,.75,0))
  near(velocity,before)
})
