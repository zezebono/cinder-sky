// Exercise land manifolds from the shipped Jolt WASM, with the same
// local render coordinates and mass overrides as the detached sections.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Quaternion,Vector3} from '../public/vendor/three.core.js'
import {createFall} from '../public/src/fall.js'

const v=(...args)=>new Vector3(...args)
const ground=()=>1
async function solver(t){
  const world=await createFall()
  t.after(()=>world.dispose())
  return world
}
const plate=(world,start,velocity,spin,opts={})=>world.add(start,new Quaternion(),
  v(3,.25,.45),velocity,spin,.01,.01,{track:true,restitution:.45,mass:123,...opts})

test('the same landed piece reloads alternate ends at 30, 60 and 120 Hz',async t=>{
  let first
  for(const hz of [30,60,120]){
    const world=await solver(t)
    const h=plate(world,v(2,10,14),v(0,-30,0),v(0,0,2),{landed:true})
    assert.ok(h.landed&&Math.abs(h.mass-123)<.001)
    for(let i=0;i<hz/2;i++)world.step(1/hz,ground)
    const hits=h.impacts
    assert.equal(hits.length,3)
    assert.deepEqual(hits.map(x=>Math.sign(x.local.x)),[-1,1,-1])
    for(const hit of hits){
      assert.ok(Math.abs(hit.local.x)>2.9)
      assert.ok(Math.abs(hit.point.y-1)<.01)
      assert.ok(hit.normal.y>.97)
      assert.ok(Math.abs(hit.velocity.dot(hit.normal)+hit.speed)<.001)
      assert.ok(Math.abs(hit.localVelocity.dot(hit.localNormal)+hit.speed)<.001)
    }
    const speeds=hits.map(x=>Math.round(10*x.speed)/10)
    first??=speeds
    assert.deepEqual(speeds,first)
    assert.ok(hits[0].speed>36&&hits[1].speed>32&&hits[2].speed>10)
  }
})

test('a rotating edge can strike hard even if the centre barely moves',async t=>{
  const world=await solver(t)
  const h=plate(world,v(2,1.8,14),v(),v(0,0,4),{restitution:.35})
  world.step(.1,ground)
  const [hit]=h.impacts.splice(0)
  assert.ok(h.landed&&hit.local.x< -2.9&&hit.speed>11)
  assert.ok(hit.localNormal.x>.15)
  world.step(1,ground)
  assert.ok(h.impacts.some(next=>next.local.x>2.9&&next.speed>7))
  world.step(3,ground)
  h.impacts.length=0
  world.step(3,ground)
  assert.deepEqual(h.impacts,[])
})

test('one fast linear cast produces one load at the moving box, in world and local coordinates',async t=>{
  const world=await solver(t)
  const p=v(130.125+139.5*4000,3,100-139.5*1600)
  const h=world.add(p,new Quaternion(),v(.25,.25,.25),v(130,-400,20),v(),
    .01,.01,{track:true,restitution:.048})
  for(let i=0;i<6;i++)world.step(1/120,ground)
  assert.equal(h.impacts.length,1)
  const hit=h.impacts[0]
  assert.ok(hit.speed>399&&hit.speed<401)
  const at=p.clone().addScaledVector(hit.velocity,1.75/hit.speed)
  assert.ok(hit.point.distanceTo(at.add(hit.local))<.015)
  assert.ok(Math.abs(hit.local.y+.25)<.01)
})

test('an oblique strike resolves against the terrain normal in the pre-impact frame',async t=>{
  const world=await solver(t)
  const q=new Quaternion().setFromAxisAngle(v(0,0,1),.58)
  const slope=(x,z)=>100+.12*x-.06*z
  const h=world.add(v(18,112,8),q,v(2.15,.18,.85),v(-42,-29,12),v(),.01,.01,{track:true})
  for(let i=0;i<100&&!h.impacts.length;i++)world.step(1/120,slope)
  const [hit]=h.impacts
  assert.ok(hit&&hit.local.x< -2&&hit.local.z< -.8)
  assert.ok(Math.abs(hit.point.y-slope(hit.point.x,hit.point.z))<.02)
  assert.ok(hit.normal.dot(v(-.12,1,.06).normalize())>.999)
  assert.ok(hit.localNormal.clone().applyQuaternion(q).distanceTo(hit.normal)<.0001)
  assert.ok(hit.localVelocity.clone().applyQuaternion(q).distanceTo(hit.velocity)<.0001)
  assert.ok(hit.speed< -hit.velocity.y-4)
})

test('light contact, air collisions and water never queue structural ground impacts',async t=>{
  const world=await solver(t)
  const h=plate(world,v(2,1.4,14),v(0,-1,0),v())
  world.step(2,ground)
  assert.ok(h.landed&&!h.water)
  assert.deepEqual(h.impacts,[])
  world.clear()
  const left=plate(world,v(-4,50,14),v(30,0,0),v())
  const right=plate(world,v(4,50,14),v(-30,0,0),v())
  world.step(.1,ground)
  assert.ok(left.velocity.x<0&&right.velocity.x>0)
  assert.ok(!left.landed&&!right.landed&&!left.impacts.length&&!right.impacts.length)
  world.clear()
  const a=plate(world,v(-4,3,14),v(0,-100,0),v(),{landed:true,mass:h.mass*.32})
  const b=plate(world,v(4,3,14),v(0,-100,0),v(),{mass:h.mass*.68})
  assert.ok(Math.abs(a.mass+b.mass-h.mass)<.001)
  world.step(.1,()=>-70)
  assert.ok(a.water&&b.water&&!a.impacts.length&&!b.impacts.length)
  assert.equal(world.size,0)
})
