// node --test web/alpine/check_airContact39.mjs
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import {createFall} from '../public/src/fall.js'

const url=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(s,ctx,next){return s==='three'?{url,shortCircuit:true}:next(s,ctx)}})
const T=await import('three')
const {GLTFLoader}=await import('../public/vendor/loaders/GLTFLoader.js')
const {splitAirframe}=await import('../public/src/panels.js')
const {createAirContact,prepareAirContact}=await import('../public/src/airContact.js')
const v=(...a)=>new T.Vector3(...a)
const q=(pitch=0,roll=0)=>new T.Quaternion().setFromEuler(new T.Euler(pitch,0,roll))
const flat=()=>100
function plane(position,quaternion,velocity,spin=v()){
  return {position,quaternion,velocity,spin,landed:false,water:false}
}
function box(){
  const node=new T.Group()
  node.add(new T.Mesh(new T.BoxGeometry(2,.8,3)))
  return new Map([['body',{node}]])
}
function verify(hit,h,ground){
  assert.ok(hit&&h.landed&&!h.water)
  assert.ok(hit.fraction>=0&&hit.fraction<=1)
  const arm=hit.local.clone().applyQuaternion(h.quaternion)
  assert.ok(arm.clone().add(h.position).distanceTo(hit.point)<1e-6)
  assert.ok(h.spin.clone().cross(arm).add(h.velocity).distanceTo(hit.velocity)<1e-6)
  assert.ok(Math.abs(ground(hit.point.x,hit.point.z)-hit.point.y)<1e-6)
  assert.ok(Math.abs(hit.normal.length()-1)<1e-6)
}

// Check the reduced support set against every referenced vertex, without
// using the production voxel selection as the reference.
function oblique(t,shell,links){
  shell.updateMatrixWorld(true)
  const p=v(),vertices=[]
  for(const part of shell.children)for(const mesh of part.children){
    const {index,attributes}=mesh.geometry
    for(const id of new Set(index.array)){
      p.fromBufferAttribute(attributes.position,id).applyMatrix4(mesh.matrixWorld)
      vertices.push(p.x,p.y,p.z)
    }
  }
  const ground=(x,z)=>100+.113*x+.251*z
  const probe=createAirContact(links,ground),errors=[]
  let seed=47
  const rnd=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296)
  for(let i=0;i<260;i++){
    const pose=new T.Quaternion().setFromEuler(new T.Euler(
      (rnd()-.5)*Math.PI,rnd()*2*Math.PI,rnd()*2*Math.PI))
    const h=plane(v(0,112,0),pose,v(0,-100,0))
    probe.save(h)
    h.position.y-=12
    const hit=probe.sweep(h)
    verify(hit,h,ground)
    const n=v(-.113,1,-.251).applyQuaternion(pose.clone().invert())
    let min=Infinity
    for(let j=0;j<vertices.length;j+=3){
      min=Math.min(min,vertices[j]*n.x+vertices[j+1]*n.y+vertices[j+2]*n.z)
    }
    errors.push(Math.abs(hit.local.dot(n)-min))
  }
  errors.sort((a,b)=>a-b)
  const p95=errors[Math.floor(.95*errors.length)],peak=errors.at(-1)
  t.diagnostic('260 oblique poses, first-contact vertical error vs all vertices: p95 '+
    (1000*p95).toFixed(1)+' mm, max '+(1000*peak).toFixed(1)+' mm')
  assert.ok(p95<.015&&peak<.05)
}

for(const [index,name] of ['f22','su57'].entries()){
  test(name+' first touch follows the visible nose, wing, tail, belly and fin',async t=>{
    const loader=new GLTFLoader().register(()=>({name:'Skip',loadTexture:()=>Promise.resolve(new T.Texture())}))
    const b=readFileSync(new URL('../public/models/'+name+'.glb',import.meta.url))
    const {scene:root}=await loader.parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'')
    const shell=splitAirframe(root,index)
    prepareAirContact(shell)
    const links=new Map(shell.children.map(node=>[node.name,{node:node.clone()}]))
    oblique(t,shell,links)
    const probe=createAirContact(links,flat)
    function drop(pitch,roll,pattern){
      const h=plane(v(930125.25,112,-124543.25),q(pitch,roll),v(0,-400,0))
      probe.save(h)
      h.position.y-=16
      const hit=probe.sweep(h)
      verify(hit,h,flat)
      assert.match(hit.panel,pattern)
      assert.ok(Math.abs(112-hit.fraction*16-h.position.y)<.001)
      return hit
    }
    drop(-1,0,/^bow$/)
    drop(1,0,/^(tail|rear)/)
    drop(0,0,/^body$/)
    drop(0,Math.PI,/^fin/)
    assert.ok(drop(0,-1,/^tipR$/).local.x>6)
    const full=drop(0,1,/^tipL$/)
    assert.ok(full.local.x< -6)
    links.delete('tipL')
    links.delete('flapL')
    const clipped=drop(0,1,/^(wing|tail)L$/)
    assert.ok(clipped.fraction>full.fraction+.08)
  })
}

test('the swept skin catches a ridge even when both endpoints clear it',()=>{
  const ground=(x,z)=>100+.1*x+Math.max(0,16-2*Math.abs(z))
  const probe=createAirContact(box(),ground)
  const h=plane(v(0,113,18),q(),v(0,0,-480))
  probe.save(h)
  h.position.z=-18
  const hit=probe.sweep(h)
  verify(hit,h,ground)
  assert.ok(hit.normal.distanceTo(v(-.1,1,2).normalize())<1e-6)
  assert.ok(hit.point.z>0&&hit.fraction<.5)
})

test('a rotating tip can strike even when the centre does not move',()=>{
  const links=box()
  const probe=createAirContact(links,flat)
  links.get('body').node.position.x=-9
  const h=plane(v(0,109.7,0),q(0,Math.PI/3),v(),v(0,0,3))
  probe.save(h)
  h.quaternion.copy(q(0,2*Math.PI/3))
  const hit=probe.sweep(h)
  verify(hit,h,flat)
  assert.ok(hit.fraction>0&&hit.fraction<.5)
  assert.ok(hit.velocity.dot(hit.normal)<-1)
})

test('Jolt cannot catch an empty corner of the bounding box before the skin',async t=>{
  const world=await createFall()
  t.after(()=>world.dispose())
  const probe=createAirContact(box(),flat)
  const h=world.add(v(0,107,0),q(),v(2,6,4),v(0,-120,0),v())
  for(let i=0;i<4;i++){
    probe.save(h)
    world.step(1/60,flat)
    assert.ok(!h.landed&&h.velocity.y< -119)
    const hit=probe.sweep(h)
    if(i<3)assert.equal(hit,null)
    else verify(hit,h,flat)
  }
  assert.ok(Math.abs(h.position.y-100.4)<1e-5)
  assert.equal(world.size,0)
  assert.equal(probe.sweep(h),null)
})

test('lake contact survives both open water and a fast shore crossing',async t=>{
  const world=await createFall()
  t.after(()=>world.dispose())
  const sea=()=>-2
  const probe=createAirContact(box(),sea)
  const h=world.add(v(0,7,0),q(),v(2,1,4),v(0,-120,0),v())
  for(let i=0;i<6&&!h.landed;i++){
    probe.save(h)
    world.step(1/60,sea)
    assert.equal(probe.sweep(h),null)
  }
  assert.ok(h.landed&&h.water&&h.entry)
  assert.equal(world.size,0)
  const slope=x=>-.10*x
  const shore=createAirContact(box(),slope)
  const fast=world.add(v(-1,4.6,0),q(),v(2,1,4),v(180,-335,0),v())
  shore.save(fast)
  world.step(1/30,slope)
  assert.equal(shore.sweep(fast),null)
  assert.ok(fast.landed&&fast.water&&fast.entry.y>0)
  assert.ok(fast.position.x>0&&fast.position.y===0)
  assert.equal(world.size,0)
})
