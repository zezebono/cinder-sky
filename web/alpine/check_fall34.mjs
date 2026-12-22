// node web/alpine/check_fall34.mjs
// Run the same single-thread WASM and Three.js math classes as the browser.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Quaternion,Vector3} from '../public/vendor/three.core.js'
import {createFall} from '../public/src/fall.js'

const v=(...args)=>new Vector3(...args)
const sea=()=>-70
async function solver(t){
  const world=await createFall()
  t.after(()=>world.dispose())
  return world
}
const part=(world,p,speed=v(),spin=v(),half=v(.25,.25,.25))=>
  world.add(p,new Quaternion(),half,speed,spin)

test('unpowered drift, tumble and gravity match at 30, 60 and 120 Hz',async t=>{
  const world=await solver(t)
  const start=v(930000.125,1250,-185000.5)
  let reference
  for(const hz of [30,60,120]){
    const piece=part(world,start,v(190,0,-27),v(.3,.5,1))
    for(let i=0;i<hz;i++)world.step(1/hz,sea)
    const {position,quaternion}=piece
    assert.ok(position.x-start.x>180&&position.x-start.x<190)
    assert.ok(start.y-position.y>4.7&&start.y-position.y<4.95)
    assert.ok(start.z-position.z>25&&start.z-position.z<27)
    assert.ok(Math.abs(quaternion.length()-1)<1e-5)
    assert.ok(quaternion.angleTo(new Quaternion())>.8)
    assert.equal(piece.landed,false)
    if(reference){
      assert.ok(position.distanceTo(reference.position)<1e-3)
      assert.ok(quaternion.angleTo(reference.quaternion)<1e-3)
    }
    reference=piece
    world.clear()
  }
})

test('airborne bodies collide with one another without triggering terrain effects',async t=>{
  const world=await solver(t)
  const left=part(world,v(-.9,1020,88),v(20,0,0))
  const right=part(world,v(.9,1020,88),v(-20,0,0))
  world.step(1/30,sea)
  assert.ok(left.position.x>-.4&&right.position.x<.4)
  world.step(1/6,sea)
  assert.ok(left.position.x<-.7&&right.position.x>.7)
  assert.equal(left.landed||right.landed,false)
})

test('a thin fast shard cannot tunnel through a dry height field during a long frame',async t=>{
  const world=await solver(t)
  const shard=part(world,v(90,3,80),v(15,-500,35),v(4,2,1),v(.045,.045,.045))
  world.step(.065,()=>1)
  assert.equal(shard.landed,true)
  assert.equal(shard.water,false)
  assert.ok(shard.position.y>=1)
  assert.equal(world.size,1)
})

test('rotating debris crosses a tile boundary, bounces and settles on the slope',async t=>{
  const world=await solver(t)
  const ground=(x,z)=>25+.035*(x-140)-.025*(z+140)
  const piece=part(world,v(132,35,-134),v(55,-32,-30),v(1,2,3))
  let crossed=false
  for(let i=0;i<900;i++){
    world.step(1/60,ground)
    const {x,y,z}=piece.position
    if(x>139.5&&z< -139.5&&!piece.landed)crossed=true
    assert.ok(y>=ground(x,z)-.02)
  }
  const {x,y,z}=piece.position
  assert.ok(crossed&&piece.landed&&!piece.water)
  assert.ok(Math.abs(y-ground(x,z)-.25)<.03)
})

test('sea hits stop at water level, release the body and retain the last pose',async t=>{
  const world=await solver(t)
  const piece=part(world,v(18,1250,42),v(-200,-40,30),v(3,1,2))
  let frames=0
  while(!piece.landed&&frames<1200){
    world.step(1/60,sea)
    frames++
  }
  assert.ok(frames/60>15.9&&frames/60<16.2)
  assert.ok(piece.landed&&piece.water)
  assert.equal(piece.position.y,0)
  assert.equal(world.size,0)
  const pose=piece.position.clone()
  world.step(.1,sea)
  assert.deepEqual(piece.position,pose)
  t.diagnostic('Time to water from 1,250 m at an initial vertical speed of −40 m/s was '+(frames/60).toFixed(2)+' s')
})

test('successive 50-piece bursts release their slots and tolerate stale handles',async t=>{
  const world=await solver(t)
  const ground=(x,z)=>16+4*Math.sin(x/32)*Math.cos(z/24)
  let stale
  for(let wave=0;wave<5;wave++){
    const pieces=Array.from({length:50},(_,i)=>part(world,
      v(100000*wave+33*(i%10),32,-90000*wave+40*Math.floor(i/10)),
      v(45,-36,-10),v(4,2,1)))
    stale?.remove()
    assert.equal(world.size,50)
    for(let i=0;i<60;i++)world.step(1/60,ground)
    for(const {position:{x,y,z},landed,water} of pieces){
      assert.ok(landed&&!water&&y>=ground(x,z)-.1)
    }
    stale=pieces[0]
    stale.remove()
    stale.remove()
    assert.equal(world.size,49)
    world.clear()
    assert.equal(world.size,0)
  }
})
