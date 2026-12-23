// Use the production collision listener, triangle partitions and GLBs.
// The only prescribed motion is the start pose and speed of the drop.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(s,ctx,next){return s==='three'?{shortCircuit:true,url:three}:next(s,ctx)}})
const T=await import('three')
const {GLTFLoader}=await import('../public/vendor/loaders/GLTFLoader.js')
const {createFall}=await import('../public/src/fall.js')
const {splitAirframe}=await import('../public/src/panels.js')
const {disposeCreases}=await import('../public/src/buckle.js')
const {compact,metalSurface,proxyScale,reimpact}=await import('../public/src/reimpact.js')
const v=(...a)=>new T.Vector3(...a)
const base=82,ground=()=>base,rad=Math.PI/180

test('compact preserves panel IDs, normalized colors and strided UVs without sharing mutable arrays',()=>{
  const source=new T.BufferGeometry()
  source.setAttribute('position',new T.Float32BufferAttribute([
    0,1,2, 3,4,5, 6,7,8, 9,10,11
  ],3))
  source.setAttribute('color',new T.Uint16BufferAttribute([
    0,65535,1,2, 256,32767,65534,512, 9,17,25,33, 13,27,41,55
  ],4,true))
  const uv=new T.InterleavedBuffer(new Float32Array([99,0,1,99,2,3,99,4,5,99,6,7]),3)
  source.setAttribute('uv',new T.InterleavedBufferAttribute(uv,2,1))
  source.setIndex([3,0,2,2,0,3])
  source.addGroup(0,6,2)
  source.userData.sourceIndex=new Int32Array([800,520,7,-1])
  const transformed=compact(source,new T.Matrix4().makeTranslation(3,0,0))
  assert.deepEqual([...transformed.index.array],[0,1,2,2,1,0])
  assert.deepEqual(transformed.groups,source.groups)
  assert.deepEqual([...transformed.userData.sourceIndex],[-1,800,7])
  assert.deepEqual([...transformed.attributes.position.array],[12,10,11,3,1,2,9,7,8])
  assert.deepEqual([...transformed.attributes.uv.array],[6,7,0,1,4,5])
  const color=source.attributes.color
  const expected=[3,0,2].flatMap(i=>[0,1,2,3].map(c=>Math.fround(color.getComponent(i,c))))
  assert.deepEqual([...transformed.attributes.color.array],expected)
  const second=compact(transformed,new T.Matrix4())
  second.userData.sourceIndex[0]=1
  second.attributes.position.setX(0,80)
  second.groups[0].count=3
  assert.equal(transformed.userData.sourceIndex[0],-1)
  assert.equal(transformed.attributes.position.getX(0),12)
  assert.equal(source.attributes.position.getX(3),9)
  assert.equal(transformed.groups[0].count,6)
})

// Check shape independently of rigid translation and rotation.
function extent(node){
  const p=node.getObjectByName('Monocoque').geometry.attributes.position
  const x=v(),sum=v()
  let sq=0
  for(let i=0;i<p.count;i++){
    x.fromBufferAttribute(p,i)
    sum.add(x)
    sq+=x.lengthSq()
  }
  return sq/p.count-sum.lengthSq()/(p.count*p.count)
}

async function drop(part,speed){
  const physics=await createFall()
  const half=part.half.clone()
  const q=new T.Quaternion().setFromEuler(new T.Euler(-9*rad,0,32*rad,'YXZ'))
  const pos=v(51,base+half.length()+speed*.11,44)
  const velocity=v(4,-speed,1)
  const h=physics.add(pos,q,half.clone().multiplyScalar(proxyScale),velocity,v(),.55,metalSurface.angular,metalSurface)
  const first={h,node:part.clone(),half,label:part.name}
  const parts=[first],cuts=[],dents=[]
  let latest=0,cutOnChild=false
  try{
    for(let i=0;i<300;i++){
      physics.step(1/120,ground)
      for(const item of parts.slice()){
        const {h}=item
        if(!h.impacts.length)continue
        const result=reimpact(item,physics)
        if(!result)continue
        latest=i
        const {child,depth,edges}=result
        assert.ok(Number.isFinite(depth)&&depth>0)
        assert.equal(item.h.impacts.length,0)
        assert.ok(item.h.landed)
        if(!child){
          dents.push(extent(item.node))
          continue
        }
        cutOnChild||=item!==first
        cuts.push(i)
        parts.push(child)
        assert.ok(edges>0&&child.h.landed)
        assert.ok(child.node.getObjectByName('Fractured metal'))
        assert.ok(child.node.getObjectByName('Monocoque'))
        assert.ok(item.node.getObjectByName('Monocoque'))
        assert.ok(Math.abs(h.mass-item.h.mass-child.h.mass)<h.mass*1e-5)
        const after=item.h.velocity.clone().multiplyScalar(item.h.mass/h.mass)
          .addScaledVector(child.h.velocity,child.h.mass/h.mass)
        assert.ok(after.distanceTo(h.velocity)<.001)
      }
    }
    const total=parts.reduce((m,p)=>m+p.h.mass,0)
    assert.ok(Math.abs(h.mass-total)<h.mass*1e-5)
    assert.ok(latest<270,'resting contacts should not keep damaging the skin')
    assert.equal(physics.size,parts.length)
    for(const item of parts)item.node.traverse(m=>{
      if(!m.isMesh)return
      const {position,normal}=m.geometry.attributes
      assert.ok(position.array.every(Number.isFinite))
      assert.ok(normal.array.every(Number.isFinite))
    })
    return {cuts,dents,cutOnChild}
  }finally{
    for(const item of parts)disposeCreases(item.node)
    physics.dispose()
  }
}

for(const [plane,id] of ['f22','su57'].entries()){
  test(id+' detached section bends, tears again and passes motion to its descendants',async t=>{
    const loader=new GLTFLoader().register(()=>({name:'NoImages',loadTexture:()=>Promise.resolve(new T.Texture())}))
    const data=readFileSync(new URL('../public/models/'+id+'.glb',import.meta.url))
    const {scene}=await loader.parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'')
    const part=splitAirframe(scene,plane).getObjectByName(plane?'body':'wingL')
    const {attributes,index}=part.getObjectByName('Monocoque').geometry
    const pristine=attributes.position.array.slice(),indices=index.array.slice()
    const slow=await drop(part,14)
    assert.equal(slow.cuts.length,0)
    assert.ok(slow.dents.length>1&&Math.abs(slow.dents[0]-slow.dents.at(-1))>.00001)
    const fast=await drop(part,115)
    t.diagnostic(JSON.stringify({dents:slow.dents,cuts:fast.cuts,cutOnChild:fast.cutOnChild}))
    assert.ok(fast.cuts.length>=2&&fast.cuts[1]>fast.cuts[0])
    assert.ok(fast.cutOnChild)
    assert.deepEqual(attributes.position.array,pristine)
    assert.deepEqual(index.array,indices)
  })
}
