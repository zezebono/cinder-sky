// Run with node --test web/alpine/check_slice40.mjs
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
const url=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(s,ctx,next){return s==='three'?{shortCircuit:true,url}:next(s,ctx)}})
const T=await import('three')
const {GLTFLoader}=await import('../public/vendor/loaders/GLTFLoader.js')
const {sliceGeometry,sliceOpening}=await import('../public/src/slice.js')
const v=(...args)=>new T.Vector3(...args)
const near=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<tol,`${a} vs ${b}`)
function area(g,check=false){
  const p=g.attributes.position,ids=g.index.array
  const a=v(),b=v(),c=v()
  let total=0
  for(let i=0;i<ids.length;i+=3){
    a.fromBufferAttribute(p,ids[i])
    b.fromBufferAttribute(p,ids[i+1])
    c.fromBufferAttribute(p,ids[i+2])
    b.sub(a).cross(c.sub(a))
    if(check)assert.ok(b.z>0)
    total+=b.length()*.5
  }
  return total
}

function checkOpening(source,distance){
  const {positive,edges}=sliceGeometry(source,distance)
  let calls=0
  const opened=sliceOpening(source,(...args)=>{calls++;return distance(...args)})
  assert.equal(calls,source.index?.count===0?0:source.attributes.position.count)
  assert.deepEqual(Object.keys(opened).sort(),['edges','positive'])
  assert.deepEqual(opened.edges,edges)
  // The rolled rim uses the point objects themselves as shared vertex IDs.
  assert.equal(new Set(opened.edges.flat()).size,new Set(edges.flat()).size)
  const kept=opened.positive
  if(!positive||positive===source)return assert.equal(kept,positive)
  assert.notEqual(kept,source)
  assert.deepEqual(kept.index.array,positive.index.array)
  assert.deepEqual(kept.groups,positive.groups)
  assert.deepEqual(kept.userData,positive.userData)
  assert.deepEqual(Object.keys(kept.attributes),Object.keys(positive.attributes))
  for(const [name,attr] of Object.entries(kept.attributes)){
    const expected=positive.attributes[name]
    assert.equal(attr.itemSize,expected.itemSize)
    assert.equal(attr.normalized,expected.normalized)
    assert.deepEqual(attr.array,expected.array)
    assert.notEqual(attr.array.buffer,source.attributes[name].array.buffer)
  }
}

test('openings match both contour directions, including coincident edges and empty material groups',()=>{
  const sheet=new T.PlaneGeometry(6,4,4,2)
  const count=sheet.attributes.position.count
  sheet.setAttribute('color',new T.Uint8BufferAttribute(Uint8Array.from({length:count*4},(_,i)=>i*17),4,true))
  sheet.setAttribute('tangent',new T.Float32BufferAttribute(Array(count).fill([1,0,0,-1]).flat(),4))
  for(let i=0;i<sheet.index.count;i+=6)sheet.addGroup(i,6,10+i)
  for(const g of [sheet,sheet.toNonIndexed()]){
    g.userData.sourceIndex=Int32Array.from({length:g.attributes.position.count},(_,i)=>100+i)
    const before=g.clone(),ids=g.userData.sourceIndex.slice()
    for(const distance of [x=>x,x=>-x,(x,y)=>x-.37*y-.25,(x,y)=>x*x+y*y-3]){
      checkOpening(g,distance)
    }
    assert.deepEqual(g.index?.array,before.index?.array)
    assert.deepEqual(g.groups,before.groups)
    assert.deepEqual(g.userData.sourceIndex,ids)
    for(const [name,attr] of Object.entries(g.attributes))assert.deepEqual(attr.array,before.attributes[name].array)
  }
})

test('openings retain the original no-cut behavior for empty, tangent and degenerate sheets',()=>{
  const g=new T.PlaneGeometry(2,2,2,2)
  for(const d of [()=>1,()=>-1,()=>0,x=>x*1e-8,x=>x-1,x=>x+1])checkOpening(g,d)
  assert.equal(sliceOpening(g,()=>0).positive,g)
  assert.deepEqual(sliceOpening(g,()=>-1),{positive:null,edges:[]})
  const flat=new T.BufferGeometry()
  flat.setAttribute('position',new T.Float32BufferAttribute([1,0,0, 2,0,0, 1,1,0, -1,0,0],3))
  // The only negative vertex is unreferenced, repeated, or on a line.
  for(const index of [[],[0,1,2],[0,1,2,3,3,0],[0,1,2,0,1,3],[0,1,3]]){
    flat.setIndex(index)
    checkOpening(flat,x=>x)
    checkOpening(flat,x=>-x)
  }
  checkOpening(new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute([],3)),x=>x)
})

test('split within triangles preserves winding, area, custom channels and original IDs on both sides',()=>{
  const src=new T.PlaneGeometry(2,2)
  const p=src.attributes.position
  const material=[],tint=[]
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i)
    material.push(x*2,y*.5,x+y,x-y)
    tint.push((x+1)*127.5,(y+1)*127.5,255,255)
  }
  src.userData.sourceIndex=new Uint32Array([14,12,15,9])
  src.setAttribute('deformed',new T.Float32BufferAttribute(material,4))
  src.setAttribute('color',new T.Uint8BufferAttribute(tint,4,true))
  src.addGroup(0,3,2)
  src.addGroup(3,3,4)
  const x=.325
  let calls=0
  const {negative,positive,edges}=sliceGeometry(src,(_,y,z,i)=>{calls++;return p.getX(i)},x)
  assert.equal(calls,p.count)
  assert.equal(edges.length,2)
  assert.equal(new Set(edges.flat()).size,3)
  for(const [a,b] of edges){
    near(a.x,x);near(b.x,x)
    assert.ok(b.y<a.y)
  }
  near(area(negative,true),2*(1+x))
  near(area(positive,true),2*(1-x))
  for(const part of [negative,positive]){
    assert.equal(part.userData.remap,undefined)
    const {attributes:{position,uv,normal,color,deformed},userData:{sourceIndex}}=part
    assert.ok(part.index.count===9&&position.count===5)
    assert.equal(new Set(part.index.array).size,position.count)
    assert.equal(sourceIndex.filter(id=>id===-1).length,3)
    assert.deepEqual(part.groups.map(g=>g.materialIndex),[2,4])
    assert.equal(part.groups[1].start,part.groups[0].count)
    for(let i=0;i<position.count;i++){
      const {x,y}=v().fromBufferAttribute(position,i)
      near(uv.getX(i),.5+.5*x);near(uv.getY(i),.5+.5*y)
      near(color.getX(i),uv.getX(i),1/255)
      near(color.getY(i),uv.getY(i),1/255)
      near(deformed.getX(i),x*2);near(deformed.getY(i),y*.5)
      near(deformed.getZ(i),x+y);near(deformed.getW(i),x-y)
      near(v().fromBufferAttribute(normal,i).length(),1)
      if(sourceIndex[i]>=0)assert.ok(src.userData.sourceIndex.includes(sourceIndex[i]))
    }
    assert.notEqual(part.attributes.position.array.buffer,p.array.buffer)
  }
  assert.notEqual(negative.attributes.position.array.buffer,positive.attributes.position.array.buffer)
  near(area(src,true),4)
})

test('optional deformation binding retains an exact map to the input mesh, even for subsequent cuts',()=>{
  const rest=new T.PlaneGeometry(6,4,7,6)
  const first=sliceGeometry(rest,(x,y)=>x-.2*y,.4,true)
  const second=sliceGeometry(first.negative,(x,y)=>y+.3*x,0,true)
  for(const [source,{positive,negative}] of [[rest,first],[first.negative,second]]){
    const p=source.attributes.position
    assert.equal(positive.userData.remap.cuts,negative.userData.remap.cuts)
    for(const piece of [positive,negative]){
      const {ids,count,cuts}=piece.userData.remap
      assert.equal(ids.length,piece.attributes.position.count)
      assert.equal(count,p.count)
      for(const [i,id] of ids.entries()){
        const q=v().fromBufferAttribute(piece.attributes.position,i)
        if(id<count)near(q.distanceTo(v().fromBufferAttribute(p,id)),0)
        else{
          const {a,b,t}=cuts[id-count]
          const predicted=v().fromBufferAttribute(p,a).lerp(v().fromBufferAttribute(p,b),t)
          near(q.distanceTo(predicted),0)
          assert.equal(piece.userData.sourceIndex[i],-1)
        }
      }
    }
  }
})

test('a collapsed triangle across the fracture cannot become a ribbon or a false edge',()=>{
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute([-1,0,0, 1,0,0, 1,1,0, -1,1,0, 0,1,0],3))
  g.setIndex([0,1,2,2,3,4])
  const {positive,negative,edges}=sliceGeometry(g,x=>x,.1)
  assert.equal(edges.length,1)
  near(area(positive,true)+area(negative,true),1)
})

test('cuts through existing vertices and coincident edges are free of duplicate rims and tiny faces',()=>{
  const g=new T.PlaneGeometry(2,2,2,2)
  for(const d of [x=>x,(x,y)=>x+y,(x,y)=>x-y,(x,y)=>x+.3*y]){
    const {negative,positive,edges}=sliceGeometry(g,d)
    near(area(positive,true),2);near(area(negative,true),2)
    const seen=new Set()
    for(const [a,b] of edges){
      near(d(a.x,a.y),0);near(d(b.x,b.y),0)
      assert.ok(a.distanceToSquared(b)>0)
      const key=[a.toArray().join(','),b.toArray().join(',')].sort().join('|')
      assert.ok(!seen.has(key));seen.add(key)
    }
    assert.ok(seen.size>=2)
  }
  const keep=sliceGeometry(g,()=>1)
  assert.equal(keep.positive,g)
  assert.equal(keep.negative,null)
  const tangent=sliceGeometry(g,x=>x,1)
  assert.equal(tangent.negative,g)
  assert.equal(tangent.positive,null)
  assert.deepEqual(tangent.edges,[])
})

test('bent tear path crosses the middle of the same surface at different coordinates and permits later cuts',()=>{
  const g=new T.PlaneGeometry(6,3,80,40)
  const path=(x,y,z)=>x+.19*Math.cos(y*5)+.09*Math.sin(y*21)
  const left=sliceGeometry(g,path,-1.2)
  const right=sliceGeometry(g,path,.9)
  assert.ok(left.edges.length>40&&right.edges.length>40)
  assert.ok(left.edges.every(([a,b])=>a.x<0&&b.x<0))
  assert.ok(right.edges.every(([a,b])=>a.x>0&&b.x>0))
  const {negative,positive}=sliceGeometry(left.positive,path,.9)
  near(area(positive,true),area(right.positive,true),1e-5)
  near(area(left.negative,true)+area(positive,true)+area(negative,true),area(g,true),1e-5)
})

for(const jet of ['f22','su57']){
  test(jet+' non-planar through-fuselage cut reuses the original skin only as input',async t=>{
    const loader=new GLTFLoader().register(()=>({name:'NoImages',loadTexture:()=>Promise.resolve(new T.Texture())}))
    const bytes=readFileSync(new URL('../public/models/'+jet+'.glb',import.meta.url))
    const {scene}=await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'')
    const g=scene.getObjectByName('Monocoque').geometry
    const coords=g.attributes.position.array.slice(),index=g.index.array.slice()
    const start=performance.now()
    const {positive,negative,edges}=sliceGeometry(g,(x,y,z)=>z+.18*Math.sin(17*x)+.063*y,-1.1)
    t.diagnostic(`${g.index.count/3} triangles, ${edges.length} cut segments, ${(performance.now()-start).toFixed(2)}ms`)
    assert.ok(edges.length>12)
    near(area(positive)+area(negative),area(g),1e-3)
    for(const out of [positive,negative]){
      assert.ok(out.index.count<g.index.count)
      assert.ok(out.userData.sourceIndex.includes(-1))
      for(const [k,a] of Object.entries(out.attributes)){
        assert.equal(a.count,out.attributes.position.count)
        assert.ok(a.array.every(Number.isFinite))
        assert.notEqual(a.array.buffer,g.attributes[k].array.buffer)
      }
    }
    assert.deepEqual(g.attributes.position.array,coords)
    assert.deepEqual(g.index.array,index)
  })
}
