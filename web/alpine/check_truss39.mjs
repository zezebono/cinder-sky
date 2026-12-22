// Controlled drops with no aerodynamic damage, random impulses or renderer.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
const url=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(s,ctx,next){return s==='three'?{shortCircuit:true,url}:next(s,ctx)}})
const T=await import('three')
const {structure}=await import('../public/src/truss.js')
const v=(...a)=>new T.Vector3(...a)
const names='body bow rearL rearR wingL wingR tipL tipR tailL tailR flapL flapR finL finR'.split(' ')

function drop(grade,speed,hz,seconds){
  const links=new Map(names.map(k=>[k,{}]))
  const inbound=v(0,-speed,-speed*.77)
  const q=new T.Quaternion().setFromAxisAngle(v(0,0,1),Math.atan(grade))
  const local=v(.2,-1,0)
  const ground=(x,z)=>173+grade*(x-8400)
  const offset=local.clone().applyQuaternion(q)
  const h={position:v(8400,ground(8400+offset.x)-offset.y,3800),
    velocity:inbound.clone(),quaternion:q,spin:v()}
  const contact={normal:v(-grade,1,0).normalize(),local,point:offset.add(h.position),panel:'body',velocity:inbound}
  const {report,advance,sections}=structure({h,inbound,links,contact,jet:0},ground)
  const rest=sections.get('body').nodes.map(el=>el.rest.clone())
  const pieces=[]
  let early=0
  for(let i=0;i<hz*seconds;i++){
    advance(1/hz,h,(s,{pose,torn})=>{
      assert.ok(s.failed>=1&&torn.every(x=>x.free))
      assert.ok(pose.velocity.length()<=speed*2&&pose.spin.length()<=12.001)
      pieces.push(s.name)
    })
    if(i===hz-1)early=report.plastic
    assert.ok([...h.position.toArray(),...h.quaternion.toArray()].every(Number.isFinite))
  }
  assert.deepEqual(report.tears,pieces)
  const nodes=sections.get('body').nodes
  const distort=Math.max(...nodes.map((n,i)=>Math.abs(n.p.distanceTo(nodes[0].p)-rest[i].distanceTo(rest[0]))))
  return {report,h,distort,early}
}
test('distributed static load alone cannot tear or crush a resting shell',()=>{
  const {report,h}=drop(.35,0,60,2)
  assert.ok(report.hits>0&&report.plastic<1e-5)
  assert.deepEqual(report.tears,[])
  assert.ok(h.velocity.length()<.01)
})
test('a folded frame stops on an incline and retains deformation after unloading',()=>{
  const {report,h,distort,early}=drop(.35,145,60,6)
  assert.ok(report.tears.length>0&&early>1)
  assert.ok(h.velocity.length()<.1&&h.spin.length()<.1)
  assert.ok(distort>.05&&Math.abs(report.plastic-early)<.1)
})
test('fixed structural steps preserve pose, strain and broken fasteners at 30/60/120 Hz',()=>{
  const ref=drop(.15,145,120,1)
  assert.ok(ref.report.tears.length>0)
  for(const hz of [30,60]){
    const r=drop(.15,145,hz,1)
    assert.ok(r.h.position.distanceTo(ref.h.position)<1e-6)
    assert.ok(r.h.quaternion.angleTo(ref.h.quaternion)<1e-6)
    assert.deepEqual(r.report.byPart,ref.report.byPart)
    assert.deepEqual(r.report.tears,ref.report.tears)
  }
})
test('already bent spars retain their pose and local tangential velocity at the handoff',()=>{
  const q=new T.Quaternion().setFromEuler(new T.Euler(.18,-.3,.12))
  const spin=v(1.2,-.7,.81),inbound=v(22,-93,-117)
  const h={position:v(200,105,400),quaternion:q,spin}
  const left={part:{position:v(-3,.05,1)},node:{position:v(-2.85,-.12,.95),
    quaternion:new T.Quaternion().setFromAxisAngle(v(0,0,1),-.29)}}
  const links=new Map([['body',{}],['wingL',left]])
  const local=v(0,-1,0)
  const contact={normal:v(0,1,0),local,point:local.clone().applyQuaternion(q).add(h.position),
    panel:'body',velocity:inbound}
  const {sections}=structure({h,inbound,links,contact,jet:0},()=>104)
  const point=sections.get('wingL').ribs[0][0]
  const arm=v(-2.49,-.24,-.88).sub(left.part.position).applyQuaternion(left.node.quaternion)
    .add(left.node.position).applyQuaternion(q)
  assert.ok(point.p.distanceTo(h.position.clone().add(arm))<1e-8)
  assert.ok(point.velocity.distanceTo(spin.clone().cross(arm).add(inbound))<1e-8)
})
