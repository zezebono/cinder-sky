import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {test} from 'node:test'

const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(spec,ctx,next){return spec==='three'?{shortCircuit:true,url:three}:next(spec,ctx)}})
const T=await import('three')
const {createContacts}=await import('../public/src/contacts.js')
const {runner}=await import('../public/src/runner.js')
const {GLTFLoader}=await import('../public/vendor/loaders/GLTFLoader.js')
const {createRehearsal}=await import('../public/src/rehearsal.js')
const {createFlight,advanceFlight}=await import('../public/src/flight.js')
const v=(...a)=>new T.Vector3(...a)
const near=(a,b)=>assert.ok(a.distanceTo(b)<1e-5,`${a.toArray()} ≠ ${b.toArray()}`)
const plate=()=>new T.Mesh(new T.PlaneGeometry(4,4),new T.MeshBasicMaterial())
function skin(){
  const shell=new T.Group(),wing=new T.Group(),rim=new T.Group(),mesh=plate()
  wing.name='wingL'
  rim.name='Fractured metal'
  rim.add(mesh)
  wing.add(rim)
  shell.add(wing)
  return {shell,wing,rim,mesh}
}

test('gun and missile incidence follows the moving, transformed panel and its actual face winding',()=>{
  const {shell,wing,rim}=skin()
  wing.position.set(-3,.2,2)
  rim.rotation.y=.71
  wing.scale.set(1.6,.7,.86)
  shell.rotation.set(.41,-.87,.6)
  const contacts=createContacts(shell)
  const before=shell.matrixWorld.clone().invert()
  const normal=v(0,0,1).applyMatrix3(new T.Matrix3().getNormalMatrix(
    wing.matrix.clone().multiply(rim.matrix))).normalize()
  const dir=v(0,.8,0).addScaledVector(normal,-.6)
  const from=shell.localToWorld(wing.position.clone().addScaledVector(dir,-.8))
  shell.position.set(13,-7,3)
  const to=shell.localToWorld(wing.position.clone().addScaledVector(dir,1.2))
  const gun=contacts.probe(from,to,before)
  const missile=contacts.cross(from,to)
  for(const hit of [gun,missile]){
    assert.equal(hit.panel,'wingL')
    near(hit,shell.localToWorld(wing.position.clone()))
    near(hit.direction,dir)
    near(hit.normal,normal)
    assert.ok(Math.abs(hit.direction.dot(hit.normal)+.6)<1e-6)
  }
  assert.ok(Math.abs(contacts.fraction-.4)<1e-6)
  const back=contacts.cross(to,shell.localToWorld(wing.position.clone().addScaledVector(dir,-.8)))
  near(back.normal,normal.clone().negate())
  near(back.direction,dir.clone().negate())
  near(gun.normal,normal)
})

test('a rotating wing sweeps over the same world point for guns and missiles',()=>{
  const {shell,wing}=skin()
  wing.position.set(3,0,0)
  const contacts=createContacts(shell)
  const before=shell.matrixWorld.clone().invert()
  shell.rotation.y=Math.PI
  const q=v(0,0,-3)
  const gun=contacts.probe(q,q,before)
  const missile=contacts.cross(q,q)
  near(missile.direction,gun.direction)
  near(missile.normal,gun.normal)
  assert.ok(gun.direction.z>.99&&gun.normal.z<-.99)
  assert.ok(Math.abs(contacts.fraction-.5)<1e-5)
})

test('dents, replacement skin, detachment and repair update active bounds without resetting missile history',()=>{
  const {shell,wing,rim,mesh}=skin()
  const contacts=createContacts(shell),identity=new T.Matrix4()
  const gun=x=>contacts.probe(v(x,0,2),v(x,0,-2),identity)
  assert.ok(gun(0))
  mesh.geometry.translate(-6,0,0)
  shell.userData.damageRevision=1
  assert.equal(gun(0),null)
  assert.ok(gun(-6))
  rim.remove(mesh)
  const replacement=plate()
  replacement.position.set(6,0,0)
  rim.add(replacement)
  shell.userData.damageRevision++
  assert.equal(gun(-6),null)
  assert.ok(gun(6))
  wing.visible=false
  assert.equal(gun(6),null)
  wing.visible=true
  shell.remove(wing)
  assert.equal(gun(6),null)
  shell.add(wing)
  shell.position.x=20
  replacement.position.set(0,0,0)
  shell.userData.damageRevision++
  assert.ok(contacts.probe(v(0,0,2),v(20,0,-2),identity))
  assert.equal(contacts.fraction,Infinity)
  const missile=contacts.cross(v(0,0,2),v(20,0,-2))
  near(missile.direction,v(0,0,-1))
  assert.equal(contacts.fraction,.5)
  delete shell.userData.damageRevision
  replacement.position.x=8
  contacts.reset()
  assert.equal(contacts.cross(v(20,0,2),v(20,0,-2)),null)
  assert.ok(contacts.cross(v(28,0,2),v(28,0,-2)))
})

test('the missile runner carries the contacted triangle and local vectors to the impact handler',()=>{
  const {shell}=skin()
  shell.position.z=-8
  const contacts=createContacts(shell),missile=runner()
  missile.start(v(),new T.Quaternion(),240,[])
  const result=missile.step(.05,shell.position,[],1,contacts)
  assert.equal(result.touch,'mesh')
  assert.equal(result.face.panel,'wingL')
  near(result.face.direction,v(0,0,-1))
  near(result.face.normal,v(0,0,1))
})

// Run both gameplay paths through rehearsal, the shipped mesh and the
// debris world. Only the display controls and texture loads are stubbed.
for(const [jet,name] of ['f22','su57'].entries()){
  test(name+' counterfire leaves the player flying, with persistent restrictions until restart',async()=>{
    const loader=new GLTFLoader().register(()=>({name:'NoImages',loadTexture:()=>Promise.resolve(new T.Texture())}))
    const roots=await Promise.all(['f22','su57'].map(async model=>{
      const bytes=readFileSync(new URL('../public/models/'+model+'.glb',import.meta.url))
      return (await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'')).scene
    }))
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(45,16/9,.05,8000),craft=new T.Group()
    scene.add(...roots,craft)
    craft.add(roots[jet].clone())
    const hud={dataset:new Proxy({},{set(o,k,v){o[k]=String(v);return true}})},dt=1/60,ground=()=>0
    const start=()=>createFlight(jet,{flight:true,steps:[],stepCount:1,burst:{traces:[]}})
    const pilot=start()
    const app={scene,camera,craft,ground,companion:async i=>roots[i],plane:jet,lightPanel:{set(){},anchor:craft}}
    const elements={hud,pilot,practice:{getAttribute(){},setAttribute(){}},flare:{dataset:{}}}
    const game=createRehearsal(app,new URLSearchParams('defend'),elements,()=>{},()=>{})
    function tick(stick={}){
      const before=v(pilot.east,pilot.altitude,pilot.south)
      advanceFlight(pilot,stick,dt,ground)
      const motion=v(pilot.east,pilot.altitude,pilot.south).sub(before)
      craft.rotation.set(pilot.pitch+.013,pilot.heading,pilot.bank,'YXZ')
      pilot.steps[0]={...pilot,motion}
      game.step(pilot,dt,motion,'medium')
    }
    await game.toggle(true)
    tick()
    assert.equal(hud.dataset.physics,'jolt')
    let warned=false
    for(let i=0;i<140;i++){
      tick()
      if(!+hud.dataset.returnShots&&hud.dataset.incoming==='true')warned=true
    }
    assert.ok(warned)
    assert.ok(+hud.dataset.received>0&&pilot.damage>0&&pilot.damage<1)
    assert.ok(hud.dataset.limits&&hud.dataset.regions)
    assert.equal(pilot.integrity.hits.length,+hud.dataset.received)
    assert.equal(craft.getObjectByName('Monocoque').visible,false)
    const altitude=pilot.altitude
    for(let i=0;i<60;i++)tick({pitch:1})
    assert.ok(pilot.altitude>altitude+15)
    assert.equal(pilot.integrity.down,false)
    game.reset()
    assert.equal(pilot.damage,0)
    assert.equal(pilot.integrity,null)
    assert.equal(craft.getObjectByName('Monocoque').visible,true)
    assert.equal(hud.dataset.limits+hud.dataset.regions,'')
    Object.assign(pilot,start())
    for(let i=0;i<150;i++)tick({roll:1})
    assert.equal(+hud.dataset.received,0)
    assert.equal(pilot.damage,0)
    await game.toggle(false)
    assert.equal(hud.dataset.focus,'off')
  })
  test(name+' traces leave a real hole, the fatal round stays a gun hit, and reset restores the missile target',async()=>{
    const loader=new GLTFLoader().register(()=>({name:'NoImages',loadTexture:()=>Promise.resolve(new T.Texture())}))
    const bytes=readFileSync(new URL('../public/models/'+name+'.glb',import.meta.url))
    const {scene:root}=await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'')
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(45,16/9,.05,8000),craft=new T.Group()
    scene.add(root)
    const hud={dataset:{}},controls={practice:{getAttribute(){},setAttribute(){}},hud,flare:{dataset:{}}}
    const proxy=root.clone()
    const app={scene,camera,craft,ground:()=>-40,companion:async i=>i===jet?root:proxy,plane:1-jet,
      lightPanel:{set(){},anchor:craft},bay:{cutToLight(p){p.set(0,0,0);return true}}}
    const player=createFlight(1-jet,{stepCount:1,flight:true,steps:[],burst:{traces:[]}})
    const game=createRehearsal(app,new URLSearchParams('drill=gun'),{...controls,pilot:player},()=>{},()=>{})
    const dt=1/120,motion=v(0,0,-player.speed*dt)
    function frame(...traces){
      player.burst.traces=traces
      player.south+=motion.z
      player.steps[0]={...player,motion}
      game.step(player,dt,motion,'medium')
    }
    await game.toggle(true)
    frame()
    const shell=scene.getObjectByName('Airframe • separable panels')
    const contacts=createContacts(shell)
    function shoot(z){
      const last=shell.localToWorld(v(.4,4,z))
      const point=shell.localToWorld(v(.4,-4,z))
      return {swept:true,age:.1,last,point}
    }
    function surface(){
      const {last,point}=shoot(2.5)
      const p=contacts.probe(last,point,shell.matrixWorld.clone().invert())
      return p?shell.worldToLocal(p).y:-Infinity
    }
    const top=surface()
    assert.ok(Number.isFinite(top))
    frame(shoot(2.5))
    const initial=Number(hud.dataset.loss)
    assert.ok(initial>0&&initial<100)
    assert.ok(surface()<top-.1)
    frame(shoot(-2.5),shoot(0))
    assert.ok(hud.dataset.loss>initial&&hud.dataset.loss<100)
    assert.equal(game.intermission,false)
    for(const z of [1.1,-1.1,1.7,-1.7])if(!game.intermission)frame(shoot(z))
    assert.equal(hud.dataset.loss,100)
    const hits=hud.dataset.airHits.split(',')
    assert.ok(hits.length>=4)
    for(const hit of hits)assert.match(hit,/^gun@body\/[\d.]+\/[\d.]+#[1-9]/)
    game.reset()
    frame()
    assert.equal(hud.dataset.airHits,'')
    assert.ok(Math.abs(surface()-top)<1e-5)
    game.beginRound()
    for(let i=0;i<240&&!hud.dataset.airHits;i++)frame()
    assert.ok(hud.dataset.loss>0)
    assert.equal(hud.dataset.contact,'mesh')
    assert.equal(hud.dataset.focus,game.intermission?'destroyed':'hit')
    if(!game.intermission){
      const prior=hud.dataset.loss
      for(let i=0;i<160;i++)frame()
      assert.equal(hud.dataset.loss,prior)
      assert.equal(game.busy,false)
      assert.equal(hud.dataset.hits,0)
    }
    assert.match(hud.dataset.airHits,/^missile@\w+\/[\d.]+\/[\d.]+#[1-9]/)
    game.reset()
    assert.equal(hud.dataset.debris,0)
  })
}
