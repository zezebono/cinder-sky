// Run with node --test web/alpine/check_splash36.mjs
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {createFlight} from '../public/src/flight.js'

const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(spec,ctx,next){
  return spec==='three'?{shortCircuit:true,url:three}:next(spec,ctx)
}})
const T=await import('three')
const {createSpray}=await import('../public/src/spray.js')
const {createWreck}=await import('../public/src/wreck.js')
const v=(...xyz)=>new T.Vector3(...xyz)
const sea=()=>-36
const player={east:60480,altitude:830,south:-25540}
const surface=()=>v(player.east,0,player.south)
function setup(){
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(40,16/9,.05,4500)
  camera.position.set(0,34-player.altitude,61)
  camera.lookAt(0,5-player.altitude,0)
  const spray=createSpray(scene,camera,sea)
  return {mesh:scene.children[0],spray}
}

// Only inspect the active range. Attributes are reused after retirement.
function inspect(mesh,altitude){
  const g=mesh.geometry,n=g.drawRange.count
  assert.ok(n>0&&n<=g.index.count&&n%6===0)
  const count=n/6*4
  for(const attr of Object.values(g.attributes)){
    assert.ok(count<=attr.count)
    assert.ok(attr.array.subarray(0,count*attr.itemSize).every(Number.isFinite))
  }
  assert.ok(g.index.array.subarray(0,n).every(index=>index<count))
  const p=g.attributes.position
  let x=0,y=0,low=Infinity
  for(let i=0;i<count;i++){
    x+=p.getX(i)
    y=Math.max(y,p.getY(i)+altitude)
    low=Math.min(low,p.getY(i)+altitude)
  }
  assert.ok(low>=-.001,'spray is below the surface')
  return {x:x/count,y,count}
}

test('Equal elapsed time gives the same spray at 30, 60 and 120 Hz',()=>{
  const samples=[30,60,120].map(hz=>{
    const {spray,mesh}=setup()
    spray.impact(surface(),v(96,-71,-60))
    const path=[]
    for(let i=1;i<=hz*3;i++){
      spray.step(1/hz,player)
      if(i%(hz/2)===0)path.push(inspect(mesh,player.altitude))
    }
    return path
  })
  for(const path of samples){
    for(const [i,{x,y,count}] of path.entries()){
      const reference=samples[0][i]
      assert.equal(count,reference.count)
      assert.ok(Math.abs(x-reference.x)<.001&&Math.abs(y-reference.y)<.001)
    }
    assert.ok(path[2].y>path[0].y&&path[2].y>path[5].y)
  }
})

test('The plume follows the incoming horizontal velocity and responds to downward speed',()=>{
  function measure(velocity){
    const {spray,mesh}=setup()
    spray.impact(surface(),velocity)
    for(let i=0;i<60;i++)spray.step(1/60,player)
    return inspect(mesh,player.altitude)
  }
  const left=measure(v(-140,-65,0)),right=measure(v(140,-65,0))
  assert.ok(left.x< -3&&right.x>3)
  assert.ok(measure(v(0,-110,0)).y>measure(v(0,-25,0)).y)
})

test('Overlapping hull and panel splashes stay inside the batch, retire and clear',()=>{
  const {spray,mesh}=setup()
  spray.impact(surface(),v(70,-70,-105))
  for(let i=0;i<300;i++){
    if(i<80&&i%5===0)spray.impact(surface().add(v(i/4,0,2)),v(-30,-54,-78),.32)
    spray.step(1/60,player)
    if(mesh.visible&&i%8===0)inspect(mesh,player.altitude)
    if(i===31)assert.ok(mesh.visible)
  }
  assert.equal(mesh.visible,false)
  assert.equal(mesh.geometry.drawRange.count,0)
  spray.impact(surface(),v(0,-62,-130))
  spray.step(.08,player)
  assert.ok(mesh.visible)
  spray.clear()
  spray.step(.08,player)
  assert.equal(mesh.visible,false)
  assert.equal(mesh.geometry.drawRange.count,0)
})

for(const water of [true,false]){
  test('Jolt first contact over '+(water?'water clips a sinking hull and triggers one splash':'land triggers no spray'),async()=>{
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(),events=[],sounds=[]
    const wash={impact(p,velocity,scale){events.push({p:p.clone(),velocity:velocity.clone(),scale})},fire(){},clear(){}}
    const app={scene,camera,craft:new T.Group(),ground:water?sea:()=>12,wash}
    const engine=await createWreck(app,s=>sounds.push(s))
    const s=createFlight(1,{altitude:55,east:27,south:-74})
    const state=createFlight(0,{altitude:180,stepCount:1,steps:[{motion:v()}]})
    const tick=()=>engine.step(1/60,state,null,null,true)
    engine.destroy(new T.Group(),s,v(),v(s.east,s.altitude,s.south))
    const body=scene.getObjectByName('Failing airframe'),spray=scene.getObjectByName('Lake • falling spray')
    for(let i=0;i<360&&engine.stats.surface==='air';i++){
      assert.equal(events.length,0)
      assert.ok(!spray.visible)
      tick()
    }
    assert.equal(engine.stats.surface,water?'water':'ground')
    assert.deepEqual(sounds,water?['splash']:['impact','ground'])
    if(water){
      assert.equal(events.length,1)
      assert.equal(events[0].p.y,0)
      assert.ok(events[0].velocity.y<0&&events[0].velocity.z<0&&events[0].scale>.5)
      assert.ok(body.visible)
      const before=body.position.clone(),plane=body.clippingPlanes[0]
      assert.equal(plane.distanceToPoint(v(0,-state.altitude,0)),0)
      for(let i=0;i<10;i++)tick()
      assert.ok(body.visible&&body.position.y<before.y&&body.position.z<before.z)
      assert.ok(plane.distanceToPoint(body.position)<0)
      assert.ok(spray.visible)
      inspect(spray,state.altitude)
    }
    for(let i=0;i<35;i++)tick()
    assert.ok(!body.visible)
    assert.equal(spray.visible,water)
    for(let i=0;i<(water?300:540);i++)tick()
    assert.equal(events.length,water?1:0)
    assert.equal(sounds.length,water?1:2)
    assert.equal(spray.visible,false)
    assert.equal(engine.tracking,false)
    assert.equal(engine.size,0)
    engine.clear()
    assert.equal(engine.stats.surface,'none')
  })
}

test('Fire follows the strongest moving source, quenches to mist and leaves no residual lights or cards',async()=>{
  const {createAsh}=await import('../public/src/ash.js')
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(48,16/9,.05,4500)
  camera.position.set(0,9,44)
  const ash=createAsh(scene,camera,sea)
  const light=scene.children.find(x=>x.isPointLight)
  const clouds=scene.children.find(x=>x.material?.blending===T.NormalBlending)
  const empty=()=>{
    assert.equal(light.intensity,0)
    for(const m of scene.children.filter(x=>x.isMesh)){
      assert.equal(m.geometry.drawRange.count,0)
      assert.equal(m.visible,false)
    }
  }
  const origin={east:3000,south:-411,altitude:0}
  const point=v(origin.east,10,origin.south)
  for(let i=0;i<40;i++){
    point.x+=.13
    point.y-=.16
    ash.trail(point,1/60,.98,'hot')
    ash.trail(point.clone().add(v(0,0,-1)),1/60,.24,'faint')
    ash.step(1/60,origin)
    assert.ok(light.intensity>0&&Number.isFinite(light.intensity))
    assert.ok(light.position.distanceTo(point.clone().sub(v(origin.east,0,origin.south)))<1e-6)
  }
  ash.quench(point,point.clone().setY(0),v(18,0,0))
  ash.step(1/60,origin)
  assert.ok(clouds.visible&&clouds.geometry.drawRange.count>0)
  assert.equal(light.intensity,0)
  for(let i=0;i<240;i++)ash.step(1/60,origin)
  empty()
  ash.burst(point,5,'air',v())
  ash.step(1/60,origin)
  assert.ok(light.intensity>0)
  ash.clear()
  empty()
})

test('A secondary skin tear sheds small pieces in stages and emergency reset removes them',async()=>{
  const scene=new T.Scene(),camera=new T.PerspectiveCamera()
  const engine=await createWreck({scene,camera,craft:new T.Group(),ground:sea},()=>{})
  const wing=new T.Group(),shell=new T.Group()
  wing.name='wingL'
  wing.position.set(-3.5,0,1)
  wing.half=v(1,.3,1)
  wing.box=new T.Box3().setFromCenterAndSize(wing.position,wing.half)
  shell.add(wing)
  const s=createFlight(0,{altitude:850})
  const state=createFlight(1,{east:70,altitude:900,stepCount:1,steps:[{motion:v()}]})
  const local=wing.position.clone()
  local.panel=wing.name
  engine.destroy(shell,s,local,local.clone().add(v(s.east,s.altitude,s.south)))
  const step=()=>engine.step(1/60,state,null,null,true)
  for(let i=0;i<120&&!engine.stats.separated;i++)step()
  assert.equal(engine.stats.separated,1)
  const count=engine.stats.released
  for(let i=0;i<5;i++)step()
  assert.equal(engine.stats.released,count)
  for(let i=0;i<18;i++)step()
  assert.equal(engine.stats.released,count+2)
  for(let i=0;i<48;i++)step()
  assert.equal(engine.stats.released,count+4)
  engine.clear()
  assert.equal(engine.size,0)
  assert.equal(scene.getObjectByName('Crumpled skin'),undefined)
})
