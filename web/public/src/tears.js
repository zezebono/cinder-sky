// The game skin stays intact in the model cache. Build the exposed interior
// from cut edges shared by two of its index buffers, in the art's rest pose.
import * as T from 'three'
import {pivots} from './pivots.js'

const vec=(...xyz)=>new T.Vector3(...xyz)
const join=(a,b,t)=>a.clone().lerp(b,t)
const steel=new T.MeshStandardMaterial({
  side:T.DoubleSide,vertexColors:true,metalness:.47,roughness:.56,fog:false
})
const colors=new Map()
function faces(center){
  const vertices=[],paint=[]
  function triangle(a,b,c,color){
    if(!colors.has(color))colors.set(color,new T.Color(color))
    const tint=colors.get(color)
    for(const p of [a,b,c]){
      vertices.push(p.x-center.x,p.y-center.y,p.z-center.z)
      paint.push(tint.r,tint.g,tint.b)
    }
  }
  function sheet(a,b,c,d,color){
    triangle(a,b,c,color)
    triangle(c,d,a,color)
  }
  function geometry(){
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
    g.setAttribute('color',new T.Float32BufferAttribute(paint,3))
    g.computeVertexNormals()
    g.computeBoundingBox()
    g.computeBoundingSphere()
    return g
  }
  return {sheet,triangle,geometry}
}

function cuts(shell){
  const buckets=shell.children.map(p=>p.getObjectByName('Monocoque'))
  const source=buckets.find(Boolean)
  const seams=new Map()
  if(!source)return seams
  const pos=source.geometry.attributes.position
  const offset=vec().addVectors(source.position,source.parent.position)
  const transform=new T.Matrix4().compose(offset,source.quaternion,source.scale)
  const read=i=>vec().fromBufferAttribute(pos,i).applyMatrix4(transform)
  // Most triangles are nowhere near a break. Reject these with a 14-bit
  // vertex owner mask before allocating any edge records.
  const owner=new Uint16Array(pos.count)
  for(let i=0;i<buckets.length;i++){
    if(!buckets[i])continue
    for(const v of buckets[i].geometry.index.array)owner[v]|=1<<i
  }
  const pending=new Map()
  for(let i=0;i<buckets.length;i++){
    if(!buckets[i])continue
    const index=buckets[i].geometry.index.array,other=~(1<<i)
    for(let j=0;j<index.length;j++){
      const a=index[j]
      if(!(owner[a]&other))continue
      const b=index[j%3===2?j-2:j+1]
      if(!(owner[a]&owner[b]&other))continue
      const key=Math.min(a,b)*pos.count+Math.max(a,b)
      const previous=pending.get(key)
      if(previous===undefined){pending.set(key,i);continue}
      if(i===previous)continue
      const pair=i*16+previous
      if(!seams.has(pair))seams.set(pair,{a:shell.children[i],b:shell.children[previous],edges:[]})
      seams.get(pair).edges.push([read(a),read(b)])
    }
  }
  return seams
}

// Trace the top and bottom of the actual opening. Several sheets overlap
// where the wing blends into the fuselage. Their outer envelope defines
// the lips, with a recessed dark web behind the opening.
function contour({a,b,edges}){
  const names=a.name+' '+b.name
  const [u,v,n]=names.includes('fin')?['z','x','y']:
    names.includes('wing')||a.name.startsWith('rear')&&b.name.startsWith('rear')?
    ['z','y','x']:['x','y','z']
  const knots=edges.flat().map(p=>p[u]).sort((a,b)=>a-b)
  const stations=[knots[0]]
  for(const x of knots){
    const start=stations.at(-1)
    if(x-start<.048)continue
    const count=Math.ceil((x-start)/.13)
    for(let i=1;i<=count;i++)stations.push(start+(x-start)*i/count)
  }
  if(knots.at(-1)-stations.at(-1)>.006)stations.push(knots.at(-1))
  const rows=[]
  for(const x of stations){
    let low,high
    for(const [p,q] of edges){
      const t=(x-p[u])/(q[u]-p[u])
      if(!(t>=-1e-5&&t<=1.00001))continue
      const s=join(p,q,t)
      if(!low||low[v]>s[v])low=s
      if(!high||high[v]<s[v])high=s
    }
    if(!low||high[v]-low[v]<.002)continue
    rows.push({low,high,height:high[v]-low[v]})
  }
  return {rows,u,v,n}
}

function fracture(part,other,{rows,u,v,n},seed){
  const {sheet,triangle,geometry}=faces(part.position)
  const sign=Math.sign(other.position[n]-part.position[n])
  const move=(p,depth,height=0,shift=0)=>{
    const q=p.clone()
    q[n]+=depth*sign
    q[v]+=height
    q[u]+=shift
    return q
  }
  const rand=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296)
  // Broken folded skin, with occasional longer curls at one edge only.
  function lip(p,q,side,span){
    const d=Math.min(.20,.68*span)
    const buckled=.5+.5*Math.sin(p[u]*6.8+side*2.7)*Math.cos(p[u]*3.9+sign)
    const depth=d*(.12+.8*buckled**2+rand()**4*1.04)
    const back=move(join(p,q,.093),-d*.80)
    const crease=move(p,depth*.42,d*(rand()-.41)*.44*side)
    const rim=move(crease,depth*.58,(rand()-.47)*.62*d*side,(rand()-.5)*.055)
    return {p,back,crease,rim,inner:move(rim,-.009,-side*.013)}
  }
  function folds(x,y){
    sheet(x.p,y.p,y.back,x.back,0x343231)
    sheet(x.p,y.p,y.crease,x.crease,rand()<.3?0x5f5951:0x393939)
    sheet(x.crease,y.crease,y.rim,x.rim,rand()<.36?0x9e988a:0x625e5b)
    sheet(x.rim,y.rim,y.inner,x.inner,rand()<.56?0xb8b6a8:0x88827e)
    sheet(x.inner,y.inner,y.p,x.p,0x4b4541)
  }
  // Thin flexible runs bend around the broken web, with a short exposed
  // conductor at the free end. Keep them in the same vertex-coloured draw.
  function cable(from,reach){
    const bend=rand()-.5
    let prev
    for(let k=0;k<=6;k++){
      const t=k/6
      const p=move(from,t*reach,reach*(bend*t-.4*t*t),reach*(.21*Math.sin(t*4.2)+.3*t))
      const a=move(p,0,.012),b=move(p,.009,-.008,.01),c=move(p,-.008,-.008,-.01)
      if(prev){
        const tint=k===6?0xa96034:0x433732
        sheet(prev.a,a,b,prev.b,tint)
        sheet(prev.b,b,c,prev.c,tint)
        sheet(prev.c,c,a,prev.a,tint)
      }
      prev={a,b,c}
    }
  }
  let last,nextRib=-Infinity
  for(const {low,high,height} of rows){
    const top=lip(high,low,1,height),base=lip(low,high,-1,height)
    if(last){
      folds(last.top,top)
      folds(last.base,base)
      sheet(last.base.back,base.back,top.back,last.top.back,rand()<.7?0x1b1918:0x272422)
    }
    last={top,base}
    if(height<.088||low[u]<nextRib)continue
    nextRib=low[u]+.24+.25*rand()
    const size=Math.min(height,.48)
    // Channel ribs run into the cut. Their broken ends do not all sit at
    // the same depth. Some leave a split flange hanging out of the web.
    const heel=base.back,head=top.back
    const left=move(heel,size*(.43+.51*rand()),.011,-.015)
    const right=move(head,size*(.39+.41*rand()),-.011,(rand()-.5)*size*.46)
    const steelEnd=rand()<.2?0x8c694c:0x8a8678
    sheet(heel,head,right,left,0x49443c)
    sheet(left,right,move(right,-.006,0,.029),move(left,-.006,0,.029),steelEnd)
    if(height>.22&&rand()<.31)cable(join(left,right,.61),.18+rand()*.22)
    if(rand()<.50){
      const toe=join(left,right,.47)
      const curl=move(toe,size*.54,-.035,.035)
      triangle(toe,curl,move(toe,.04,.042,-.02),0x90887c)
      triangle(curl,move(curl,rand()*.075,.086,.043),move(toe,.04,.042,-.02),0x67564b)
    }
  }
  return geometry()
}

// Swinging controls have closed ends and separate vertex buffers. Locate
// each broken pivot on the nearest real surface on both sides of the gap.
function anchor(part,point){
  let min=Infinity
  const result=vec(),p=vec()
  for(const mesh of part.children){
    if(!mesh.isMesh)continue
    const g=mesh.geometry
    const offset=vec().addVectors(mesh.position,part.position)
    for(const i of g.index.array){
      p.fromBufferAttribute(g.attributes.position,i).multiply(mesh.scale).applyQuaternion(mesh.quaternion).add(offset)
      const d=point.distanceToSquared(p)
      if(d<min){min=d;result.copy(p)}
    }
  }
  return result
}
function hinges(base,end,pivot,tail){
  const [p,axis]=pivot
  const main=faces(base.position),loose=faces(end.position)
  const radius=tail?.105:.048
  function breakPin({sheet,triangle},start,stop){
    const normal=stop.clone().sub(start).normalize()
    const a=vec().crossVectors(normal,Math.abs(normal.y)>.92?vec(1,0,0):vec(0,1,0)).normalize()
    const b=vec().crossVectors(normal,a)
    const shoulder=start.clone().addScaledVector(normal,-radius*.6)
    const tip=join(start,stop,.65).addScaledVector(normal,radius)
    const steps=8
    let previous
    for(let i=0;i<=steps;i++){
      const angle=Math.PI*2*i/steps
      const dir=vec().addScaledVector(a,Math.cos(angle)).addScaledVector(b,Math.sin(angle))
      const root=shoulder.clone().addScaledVector(dir,radius)
      const lip=tip.clone().addScaledVector(dir,radius*.84).addScaledVector(normal,radius*.53*Math.sin(3*angle))
      const inside=join(lip,tip,.23)
      if(previous){
        sheet(previous.root,root,lip,previous.lip,i%3?0x383531:0x665b50)
        sheet(previous.lip,lip,inside,previous.inside,0xafa598)
        triangle(previous.inside,inside,shoulder,0x211d19)
      }
      previous={root,lip,inside}
    }
  }
  for(const distance of tail?[0]:[.24,1.02,1.68]){
    const point=vec(...p).addScaledVector(vec(...axis),distance*Math.sign(p[0]))
    const a=anchor(base,point),b=anchor(end,point)
    if(a.distanceToSquared(b)<1e-6)continue
    breakPin(main,a,b)
    breakPin(loose,b,a)
  }
  return [main.geometry(),loose.geometry()]
}

// Prepare once alongside the practice model. Clone only the render objects,
// even across repeated rounds. Detached is a Set of parts no longer joined
// to the decorated piece, not a list of every part that happens to be flying.
export function makeTears(shell,plane){
  const catalog=new Map()
  function save(part,other,geometry){
    if(!geometry.attributes.position.count)return
    if(!catalog.has(part.name))catalog.set(part.name,new Map())
    catalog.get(part.name).set(other.name,geometry)
  }
  for(const [id,seam] of cuts(shell)){
    const {a,b}=seam
    const section=contour(seam)
    save(a,b,fracture(a,b,section,id*139))
    save(b,a,fracture(b,a,section,id*181))
  }
  for(const side of ['L','R'])for(const tail of [false,true]){
    const base=shell.getObjectByName((tail?'rear':'tip')+side)
    const end=shell.getObjectByName((tail?'tail':'flap')+side)
    if(!base||!end)continue
    const pivot=pivots[plane?'su57':'f22'][side+(tail?' Swing tail':' Outer flap')]
    const [socket,pin]=hinges(base,end,pivot,tail)
    save(base,end,socket)
    save(end,base,pin)
  }
  return function decorate(part,detached){
    part.getObjectByName('Torn edges')?.removeFromParent()
    const trim=new T.Group()
    trim.name='Torn edges'
    for(const [other,geometry] of catalog.get(part.name)??[]){
      if(!detached.has(other))continue
      const mesh=new T.Mesh(geometry,steel)
      mesh.name='Break at '+other
      trim.add(mesh)
    }
    if(trim.children.length)part.add(trim)
    return ()=>trim.removeFromParent()
  }
}
