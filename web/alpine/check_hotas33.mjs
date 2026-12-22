// node web/alpine/check_hotas33.mjs — use the shipped Three.js, without a DOM.
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {test} from 'node:test'

const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(spec,context,next){
  return spec==='three'?{shortCircuit:true,url:three}:next(spec,context)
}})
const T=await import('three')
const {crew}=await import('../public/src/crew.js')
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`)

function cockpit(second){
  const root=new T.Group()
  const update=crew(root,second)
  const find=name=>root.getObjectByName(name)
  const stick=find('Joystick'),lever=find('Dual throttle')
  function drive(input={},frames=90){
    const state={flight:true,speed:205,stickRoll:0,stickPitch:0,power:0,brake:0,...input}
    for(let i=0;i<frames;i++)update(state,1/60)
    root.updateMatrixWorld(true)
    return lever.rotation.x
  }
  return {root,find,stick,lever,drive}
}

for(const [second,model] of ['F-22','Su-57'].entries()){
  test(model+' has complete, finite cockpit geometry',t=>{
    const {root,find,stick,lever}=cockpit(!!second)
    const base=find('Stick pedestal'),quadrant=find('Throttle quadrant')
    for(const p of [base,stick,quadrant,lever])assert.ok(p?.isGroup)
    assert.equal(stick.parent,base)
    assert.equal(lever.parent,quadrant)
    assert.ok(quadrant.position.x<0)
    assert.ok(second?base.position.x===0:base.position.x>0)
    for(const [group,label] of [[stick,'Grip'],[base,'Stick pedestal'],[quadrant,'Console'],[lever,'Levers']]){
      for(const finish of ['satin graphite','turned alloy']){
        const part=find(label+' • '+finish)
        assert.ok(part?.isMesh&&part.parent===group)
      }
    }
    let triangles=0
    root.traverse(node=>{
      if(!node.isMesh)return
      const {attributes:a,index}=node.geometry
      assert.ok(a.position.count>0&&a.normal&&a.color,node.name)
      for(const attr of Object.values(a)){
        assert.equal(attr.count,a.position.count,node.name)
        assert.ok(attr.array.every(Number.isFinite),node.name)
      }
      assert.ok(index.count>0&&index.count%3===0,node.name)
      assert.ok(index.array.every(i=>i<a.position.count),node.name)
      triangles+=index.count/3
    })
    t.diagnostic(model+' crew triangles '+triangles)
  })

  test(model+' stick follows both axes and recentres with its accessories',()=>{
    const {stick,find,drive}=cockpit(!!second)
    const glove=find('Pilot glove')
    if(second){
      assert.equal(glove?.parent,stick)
      assert.equal(find('Pilot • right hand and sleeve')?.parent,glove)
    }
    drive()
    const rest=glove?.matrixWorld.clone()
    near(stick.rotation.z,0)
    near(stick.rotation.x,0)
    const input={stickRoll:1,stickPitch:-1}
    drive(input,1)
    const z=stick.rotation.z,x=stick.rotation.x
    drive(input)
    assert.ok(stick.rotation.z>z&&z>0&&stick.rotation.x<x&&x<0)
    if(glove)assert.ok(!glove.matrixWorld.equals(rest))
    drive({stickRoll:-1,stickPitch:1})
    assert.ok(stick.rotation.z<0&&stick.rotation.x>0)
    drive({bank:1,pitch:.5})
    near(stick.rotation.x,0)
    near(stick.rotation.z,0)
    if(glove)glove.matrixWorld.elements.forEach((v,i)=>near(v,rest.elements[i]))
  })

  test(model+' power and brake move both levers independently of airspeed',()=>{
    const {drive}=cockpit(!!second)
    const idle=drive()
    const first=drive({power:1},1)
    const boost=drive({power:1,speed:140})
    assert.ok(boost<first&&first<idle)
    near(drive({power:1,speed:365}),boost)
    near(drive({speed:365}),idle)
    const brake=drive({brake:1,speed:365})
    assert.ok(brake>idle)
    near(drive({brake:1,speed:140}),brake)
    near(drive(),idle)
    near(drive({flight:false,power:1}),0)
  })
}

test('The same grip and throttle fit both mounts',()=>{
  const left=cockpit(false),right=cockpit(true)
  for(const label of ['Grip','Levers','Console'])for(const finish of ['satin graphite','turned alloy']){
    const [a,b]=[left,right].map(c=>c.find(label+' • '+finish).geometry)
    assert.deepEqual(a.index.array,b.index.array)
    const p=a.attributes.position,q=b.attributes.position
    assert.equal(p.count,q.count)
    if(label!=='Grip')assert.deepEqual(p.array,q.array)
    else for(let i=0;i<p.count;i++){
      // The side stick faces the eye at a different yaw from the centre stick.
      near(p.getY(i),q.getY(i))
      near(Math.hypot(p.getX(i),p.getZ(i)),Math.hypot(q.getX(i),q.getZ(i)))
    }
  }
})
