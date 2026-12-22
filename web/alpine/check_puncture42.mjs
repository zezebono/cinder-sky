// node --test web/alpine/check_puncture42.mjs
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
const url=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(s,c,next){return s==='three'?{shortCircuit:true,url}:next(s,c)}})
const T=await import('three')
const {GLTFLoader}=await import('../public/vendor/loaders/GLTFLoader.js')
const {puncture}=await import('../public/src/puncture.js')
const {ownCut,disposeCut}=await import('../public/src/rip.js')
const v=(...a)=>new T.Vector3(...a)
const settings={depth:.105,radius:.48,hole:.086,incidence:1}
const plate=g=>{
  const m=new T.Mesh(ownCut(g),new T.MeshBasicMaterial({side:T.DoubleSide}))
  m.name='Monocoque'
  return m
}
const strike=(at,dir=v(0,0,-1),n=v(0,0,1))=>Object.assign(at,{
  panel:'wingL',normal:n,direction:dir.normalize(),weapon:'gun'
})
function check(g){
  const p=g.attributes.position
  assert.ok(g.index.array.every(i=>i<p.count))
  assert.equal(p.count,g.userData.sourceIndex.length)
  for(const a of Object.values(g.attributes)){
    assert.equal(a.count,p.count)
    assert.ok(a.array.every(Number.isFinite))
  }
}

test('a gun strike within a single coarse triangle removes sheet and folds the actual edge',()=>{
  const g=new T.PlaneGeometry(6,5)
  g.userData.sourceIndex=new Int32Array([300,790,498,253])
  const m=plate(g)
  const hit=strike(v(.87,.43,0))
  const ray=new T.Raycaster(hit.clone().setZ(1),v(0,0,-1))
  assert.equal(ray.intersectObject(m).length,1)
  const {rims,edges}=puncture([m],hit,settings)
  assert.ok(edges>15)
  assert.equal(rims[0].userData.panel,hit.panel)
  assert.equal(ray.intersectObjects([m,...rims]).length,0)
  assert.ok(m.geometry.boundingBox.min.z<-.06)
  assert.ok(m.geometry.userData.sourceIndex.includes(-1))
  const tags=new Set(m.geometry.userData.sourceIndex)
  for(const id of [300,790,498,253])assert.ok(tags.has(id))
  const {position:p,uv}=m.geometry.attributes
  const coords=new Set()
  for(let i=0;i<p.count;i++){
    assert.ok(Math.abs(p.getX(i)/6+.5-uv.getX(i))<1e-5)
    assert.ok(Math.abs(p.getY(i)/5+.5-uv.getY(i))<1e-5)
    coords.add(v().fromBufferAttribute(p,i).toArray().join(','))
  }
  const rim=rims[0].geometry.attributes.position
  for(let i=0;i<rim.count;i+=5)assert.ok(coords.has(v().fromBufferAttribute(rim,i).toArray().join(',')))
  for(const piece of [m,...rims]){
    check(piece.geometry)
    assert.ok(disposeCut(piece))
    assert.ok(!disposeCut(piece))
  }
})

test('oblique openings rotate with the trace and leave the opposite thin sheet intact',()=>{
  for(const dir of [v(.98,0,-.2),v(0,-.98,-.2)]){
    const a=plate(new T.PlaneGeometry(4,3,30,12))
    const b=plate(new T.PlaneGeometry(4,3,30,12).rotateY(Math.PI).translate(0,0,-.067))
    const {rims}=puncture([a,b],strike(v(),dir),{...settings,incidence:.2})
    assert.equal(rims.length,1)
    const bounds=rims[0].geometry.boundingBox
    const size=bounds.getSize(v())
    assert.ok(bounds.min.z>-.067)
    assert.ok(dir.x?size.x>1.6*size.y:size.y>1.6*size.x)
    assert.ok(Math.abs(b.geometry.boundingBox.max.z+.067)<1e-6)
    assert.ok(Math.abs(b.geometry.boundingBox.min.z+.067)<1e-6)
    assert.ok(new T.Raycaster(v(0,0,1),v(0,0,-1)).intersectObject(b).length)
  }
})

test('a puncture crossing two panels preserves shared positions and old tears',()=>{
  const a=plate(new T.PlaneGeometry(2,4).translate(-1,0,0))
  const b=plate(new T.PlaneGeometry(2,4).translate(1,0,0))
  a.userData.panel='body'
  b.userData.panel='wingR'
  const {rims}=puncture([a,b],strike(v(0,.22,0)),settings)
  assert.deepEqual(rims.map(m=>m.userData.panel),['body','wingR'])
  const seam=m=>{
    const p=m.geometry.attributes.position,r=[]
    for(let i=0;i<p.count;i++)if(!p.getX(i))r.push([p.getY(i),p.getZ(i)])
    return r.sort((a,b)=>a[0]-b[0])
  }
  assert.ok(seam(a).length>4)
  assert.deepEqual(seam(a),seam(b))
  const next=new T.Raycaster(v(.17,.22,.8),v(0,0,-1)).intersectObject(b)[0]
  const more=puncture([a,b,...rims],strike(next.point,v(0,0,-1),next.face.normal),settings)
  assert.ok(more.edges>0)
  for(const m of [a,b,...rims,...more.rims])check(m.geometry)
})

for(const id of ['f22','su57']){
  test(id+' GLB wing is opened without touching the opposite wing',async t=>{
    const loader=new GLTFLoader().register(()=>({name:'NoImages',loadTexture:()=>Promise.resolve(new T.Texture())}))
    const bytes=readFileSync(new URL('../public/models/'+id+'.glb',import.meta.url))
    const {scene}=await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'')
    scene.updateMatrixWorld(true)
    const src=scene.getObjectByName('Monocoque')
    const m=plate(src.geometry.clone().applyMatrix4(src.matrixWorld))
    const ray=new T.Raycaster(v(-3.65,3,2.45),v(0,-1,0))
    const opposite=new T.Raycaster(v(3.65,3,2.45),v(0,-1,0))
    const first=ray.intersectObject(m)[0],right=opposite.intersectObject(m)[0]
    assert.ok(first&&right)
    const n=first.face.normal
    if(n.y<0)n.negate()
    const hit=strike(first.point,ray.ray.direction,n)
    const before=m.geometry.index.count
    const time=performance.now()
    const {rims,edges}=puncture([m],hit,{...settings,incidence:n.y})
    const ms=performance.now()-time
    assert.ok(edges>5)
    const next=ray.intersectObjects([m,...rims])
    assert.ok(!next.length||next[0].distance>first.distance+.01)
    assert.equal(opposite.intersectObject(m)[0].distance,right.distance)
    assert.ok(m.geometry.index.count<before*1.1)
    check(m.geometry)
    t.diagnostic('rim '+edges+' edges, '+(m.geometry.index.count-before)/3+' added triangles, '+ms.toFixed(2)+' ms for whole GLB')
  })
}
