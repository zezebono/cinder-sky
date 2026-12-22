// Run the game skinning and truss solve directly, stopping just before
// transfer to the loose-debris solver. No ejection impulses or effects.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
const url=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(s,ctx,next){return s==='three'?{shortCircuit:true,url}:next(s,ctx)}})
const T=await import('three')
const {GLTFLoader}=await import('../public/vendor/loaders/GLTFLoader.js')
const {splitAirframe}=await import('../public/src/panels.js')
const {buckle,disposeCreases}=await import('../public/src/buckle.js')
const {strainField}=await import('../public/src/fractureField.js')
const v=(...a)=>new T.Vector3(...a)

function load(shell,jet,wing,speed,hz){
  const links=new Map(shell.children.map(part=>[part.name,{part,node:part.clone()}]))
  const inbound=v(0,-speed,-speed*.77)
  const q=new T.Quaternion().setFromEuler(new T.Euler(wing?0:-Math.PI/4,0,wing?70*Math.PI/180:0))
  const local=wing?v(jet?-7.39:-6.85,-.1,3.11):v(0,-.19,jet?-10.55:-9.76)
  const panel=wing?'tipL':'bow'
  const offset=local.clone().applyQuaternion(q)
  const h={position:v(8400,173-offset.y,3800),velocity:inbound.clone(),quaternion:q,spin:v()}
  const contact={normal:v(0,1,0),local,point:offset.add(h.position),panel,velocity:inbound}
  const group=new T.Group(),skin={lost:new Set(),expose(){}}
  const loose=[]
  let previous,frozen,copy,passes=0
  function release(_,s,frame){
    loose.push(frame)
    if(!s.name.endsWith('-'+panel))return
    const caps=[]
    frame.traverse(m=>{if(m.name==='Fractured metal')caps.push(m)})
    if(previous){
      // The old cap follows the strip between the two fractures.
      assert.ok(caps.includes(previous)&&caps.length>=2)
      frozen=previous.geometry.attributes.position.array
      copy=frozen.slice()
    }
    previous=group.getObjectByName(panel).getObjectByName('Fractured metal')
    assert.ok(previous&&!caps.includes(previous))
    passes++
  }
  const {report,update}=buckle(group,{skin,h,inbound,links,contact,jet},()=>173,release)
  for(let i=0;i<hz/2;i++)update({h},1/hz)
  assert.ok(passes>=2)
  assert.deepEqual(frozen,copy)
  for(const node of [group,...loose]){
    node.traverse(m=>{
      if(m.isMesh)assert.ok(m.geometry.attributes.position.array.every(Number.isFinite))
    })
    disposeCreases(node)
  }
  const first=report.cuts.filter(c=>c.panel===panel)
  assert.ok(first[1].tick>first[0].tick)
  assert.ok(first[1].at[wing?0:2]-first[0].at[wing?0:2]>.5)
  assert.ok(first.every(c=>c.load>=1&&c.edges>0&&c.broken>0))
  return report.cuts
}

for(const [jet,id] of ['f22','su57'].entries()){
  test(id+' wingtip and nose can each tear twice and transfer both lips',async()=>{
    const loader=new GLTFLoader().register(()=>({name:'NoImages',loadTexture:()=>Promise.resolve(new T.Texture())}))
    const data=readFileSync(new URL('../public/models/'+id+'.glb',import.meta.url))
    const {scene}=await loader.parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'')
    const shell=splitAirframe(scene,jet)
    for(const wing of [true,false]){
      const fast=load(shell,jet,wing,125,120)
      assert.deepEqual(load(shell,jet,wing,125,30),fast)
      assert.ok(fast.some(c=>c.panel===(wing?'wingL':'body')))
    }
    const severe=load(shell,jet,false,325,60)
    assert.ok(severe.filter(c=>c.panel==='body'&&c.edges>0).length>=2)
  })
}

test('spent struts and stale plastic strain cannot advance a fracture',()=>{
  const a={rest:v(-2,0,1)},c={rest:v(-4,0,1)}
  const s={name:'wingL',spec:{axis:'x'},ribs:[[a],[c]],sliced:true}
  const bars=Array.from({length:8},()=>({owner:s,a,c,length:2,live:true,energy:.31,yielded:0}))
  const inbound=v(0,-90,0)
  const find=strainField(new Map([['wingL',s]]),bars,{gone:true},v(0,1,0),
    {h:{quaternion:new T.Quaternion()},inbound,contact:{velocity:inbound}})
  assert.ok(find(2))
  assert.equal(find(4),undefined)
  for(const bar of bars){bar.yielded=3;bar.live=false}
  assert.equal(find(4),undefined)
})
