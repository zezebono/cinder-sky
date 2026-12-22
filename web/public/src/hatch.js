// Cut each pair of moving panels from the artwork itself. Keep the original UVs,
// paint, vertex tint and smooth normals at every intersection, including seams.
import * as T from 'three'
import {bellyLayout} from './bellyLayout.js'
import {weathering} from './patina.js'
import {sideArt} from './sideArt.js'

function partition(mesh,config){
  const {w,a,b,ceiling,outer}=config
  const g=mesh.geometry, attrs=Object.entries(g.attributes)
  const points=g.attributes.position, indices=g.index.array
  const keep=[], doors=[[],[]], verts=[], rim=[[],[]]
  const base=points.count
  function at(i,axis){
    return i<base?points.getComponent(i,axis):verts[i-base].point[axis]
  }
  function edge(p,q,t){
    if(t<1e-7)return p
    if(t>1-1e-7)return q
    const point=[0,1,2].map(k=>at(p,k)*(1-t)+at(q,k)*t)
    return base+verts.push({p,q,t,point})-1
  }
  const slope=config.inset/w
  const coordinate=(i,axis)=>axis<3?at(i,axis):slope*at(i,0)+(axis===3?1:-1)*at(i,2)
  function split(poly,axis,value,sign){
    const inner=[],outside=[]
    let p=poly[poly.length-1],u=sign*(coordinate(p,axis)-value)
    for(const q of poly){
      const v=sign*(coordinate(q,axis)-value)
      if(u*v<0){
        const n=edge(p,q,u/(u-v))
        inner.push(n);outside.push(n)
      }
      if(v<=0)inner.push(q)
      if(v>=0)outside.push(q)
      p=q;u=v
    }
    return [inner,outside]
  }
  function fan(poly,out){
    for(let k=2;k<poly.length;k++)out.push(poly[0],poly[k-1],poly[k])
  }
  const bounds=[[0,w,1],[0,-w,-1],[2,a,-1],[2,b,1],[1,ceiling,1]]
  // Paired sloping cuts meet on the centre seam, so each moving
  // trapezoid keeps the longer free edge when viewed from either side.
  if(slope)bounds.push([3,b,1],[3,a,-1],[4,-a,1],[4,-b,-1])
  const axes=[[0,0],...bounds.filter(p=>p[0]!==1)]
  for(let k=0;k<indices.length;k+=3){
    const p=indices[k],q=indices[k+1],r=indices[k+2]
    const x=points.getX(p),y=points.getX(q),z=points.getX(r)
    if(Math.min(x,y,z)>=w||Math.max(x,y,z)<=-w||
       Math.min(points.getZ(p),points.getZ(q),points.getZ(r))>=b||
       Math.max(points.getZ(p),points.getZ(q),points.getZ(r))<=a||
       Math.min(points.getY(p),points.getY(q),points.getY(r))>=ceiling){
      keep.push(p,q,r);continue
    }
    let poly=[p,q,r]
    for(const plane of bounds){
      const [inside,outside]=split(poly,...plane)
      fan(outside,keep)
      poly=inside
      if(poly.length<3)break
    }
    // There is also a buried shell under the original F-22 paint. Excise
    // that portion with the opening, but only articulate the outside layer.
    if(poly.length<3||poly.every(v=>at(v,1)>outer))continue
    const halves=split(poly,0,0,1)
    halves.forEach((half,j)=>{
      if(half.length<3)return
      fan(half,doors[j])
      for(let m=0;m<half.length;m++){
        const u=half[m],v=half[(m+1)%half.length]
        if(u===v)continue
        for(const [axis,limit,sign] of axes){
          if(Math.abs(coordinate(u,axis)-limit)>1e-5||Math.abs(coordinate(v,axis)-limit)>1e-5)continue
          const xyz=id=>[at(id,0),at(id,1),at(id,2)]
          rim[j].push([xyz(u),xyz(v),axis,limit,sign])
          break
        }
      }
    })
  }
  const slices=doors.map(()=>new T.BufferGeometry())
  for(const [key,src] of attrs){
    const n=src.itemSize
    const data=new src.array.constructor((base+verts.length)*n)
    data.set(src.array)
    for(let i=0;i<verts.length;i++){
      const {p,q,t}=verts[i]
      for(let j=0;j<n;j++)data[(base+i)*n+j]=data[p*n+j]*(1-t)+data[q*n+j]*t
    }
    const extended=new T.BufferAttribute(data,n,src.normalized)
    g.setAttribute(key,extended)
    for(const s of slices)s.setAttribute(key,extended)
  }
  g.setIndex(keep)
  return slices.map((slice,i)=>{
    slice.setIndex(doors[i])
    const skin=new T.Mesh(slice,mesh.material)
    skin.name='Split satin '+i
    skin.castShadow=skin.receiveShadow=true
    return {skin,edges:rim[i]}
  })
}

// The embossing, rolled edges, painted lines and cloth-covered cords all
// share the same weathered finish. One draw for each moving part.
const black=[.012,.016,.022],shadow=[.045,.051,.06],iron=[.112,.132,.154]
const bright=[.604,.636,.648],seal=[.057,.07,.089],ochre=[.71,.293,.041]
const shade=(c,value)=>c.map(v=>v*value)
function batch(parent,name){
  const pos=[],rgb=[]
  function tri(a,b,c,A,B=A,C=A){
    pos.push(...a,...b,...c)
    rgb.push(...A,...B,...C)
  }
  function quad(a,b,c,d,A,B=A,C=A,D=A){
    tri(a,b,c,A,B,C);tri(a,c,d,A,C,D)
  }
  function block(x,y,z,w,h,d,color){
    const v=[]
    for(let i=0;i<8;i++)v.push([x+((i&1)-.5)*w,y+(((i>>1)&1)-.5)*h,z+((i>>2)-.5)*d])
    const low=shade(color,.52)
    for(const [a,b,c,d] of [[0,1,5,4],[2,6,7,3],[0,4,6,2],[1,3,7,5],[0,2,3,1],[4,5,7,6]]){
      quad(v[a],v[b],v[c],v[d],v[a][1]===v[c][1]?color:low)
    }
  }
  // Nested polygons are joined by sloping rims; inner stops supply the soft
  // band of occlusion beneath the lip. Negative heights face down.
  function press(x,y,z,w,d,cut,profile){
    let last
    for(const [inset,h,tint] of profile){
      const a=w/2-inset,b=d/2-inset,r=Math.min(a*.86,b*.86,Math.max(.002,cut-inset*.45))
      const ring=[[-a+r,-b],[a-r,-b],[a,-b+r],[a,b-r],[a-r,b],[-a+r,b],[-a,b-r],[-a,-b+r]]
        .map(([i,j])=>[x+i,y+h,z+j])
      if(last){
        for(let i=0;i<8;i++){
          const j=(i+1)%8
          quad(last[i],last[j],ring[j],ring[i],tint)
        }
      }
      last=ring
    }
    const tint=profile.at(-1)[2]
    for(let i=0;i<8;i++)tri(last[i],last[(i+1)%8],[x,y+profile.at(-1)[1],z],tint,tint,shade(tint,1.39))
  }
  function stud(x,y,z,r,d=-1){
    for(let i=0;i<8;i++){
      const polar=(j,s,h)=>[x+r*s*Math.cos(j*Math.PI/4),y+d*h,z+r*s*Math.sin(j*Math.PI/4)]
      quad(polar(i,1,0),polar(i+1,1,0),polar(i+1,.69,.002),polar(i,.69,.002),black)
      tri(polar(i,.69,.002),polar(i+1,.69,.002),[x,y+d*.004,z],i%4?bright:iron)
    }
  }
  // Thin curves set at several depths break up the planar highlights.
  function cord(points,r,tint){
    const path=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)))
    const tube=new T.TubeGeometry(path,points.length*3,r,7,false)
    const verts=tube.attributes.position,indices=tube.index.array
    for(const i of indices){
      const azimuth=i%8
      pos.push(verts.getX(i),verts.getY(i),verts.getZ(i))
      rgb.push(...shade(tint,.8+.2*Math.sin(azimuth*.8976)))
    }
    tube.dispose()
  }
  // Only warp the ornamental relief. The rim sampled from the existing
  // artwork already follows the cut, including its curved lower surface.
  function fit({a,b,w,inset}){
    const start=pos.length
    return ()=>{
      if(!inset)return
      for(let i=start;i<pos.length;i+=3){
        const shorten=inset*Math.abs(pos[i])/w
        pos[i+2]+=shorten*(1-2*(pos[i+2]-a)/(b-a))
      }
    }
  }
  function finish(occlusion){
    if(occlusion){
      for(let i=0;i<pos.length;i+=3){
        const a=occlusion(pos[i],pos[i+1],pos[i+2])
        rgb[i]*=a;rgb[i+1]*=a;rgb[i+2]*=a
      }
    }
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
    g.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
    g.computeVertexNormals()
    const material=new T.MeshStandardMaterial({side:T.DoubleSide,vertexColors:true,metalness:.25,roughness:.466})
    const mesh=new T.Mesh(g,material)
    mesh.name=name
    mesh.castShadow=mesh.receiveShadow=true
    weathering(mesh)
    parent.add(mesh)
    return mesh
  }
  return {quad,block,press,stud,cord,fit,finish,get count(){return pos.length/3}}
}

export function makeHatch(root,second){
  const cells=bellyLayout(second).map(cfg=>makeCell(root,second,cfg))
  if(second)cells.push(...sideArt(root))
  const slots=cells.flatMap((cell,index)=>cell.slots.map(item=>({
    ...item,cell:index,kind:item.style==='ivory'?'short':'medium'
  })))
  return {
    slots,
    set(t,selected=-1,rest=0){
      // Gallery inspection reveals the full set. The arcade animation
      // highlights just one group without snapping the other lids shut.
      cells.forEach((cell,i)=>{
        const u=selected<0||selected===i?t:rest
        cell.set(u-(i?.085:0)*Math.sin(Math.PI*u))
      })
    }
  }
}

function makeCell(root,second,cfg){
  const {w,a,b,y,ceiling,arc}=cfg
  const center=(a+b)*.5,len=b-a
  const mesh=root.getObjectByName('Monocoque')
  const panels=partition(mesh,cfg)
  const liner=new T.Group()
  liner.name='Recess '+center
  root.add(liner)
  const pocket=batch(liner,'Painted recess')
  const coat=second?[.327,.38,.443]:[.434,.444,.443]
  const slate=second?[.076,.097,.129]:[.075,.083,.093]
  const rim=second?[.338,.401,.468]:[.545,.548,.532]
  const roof=ceiling-.002
  pocket.block(0,ceiling+.018,center,2*w+.01,.04,len+.01,black)
  pocket.block(0,roof-.023,center,.057,.051,len,iron)
  pocket.block(0,roof-.052,center,.026,.009,len-.12,seal)
  const hinges=panels.map(({skin,edges},j)=>{
    const s=j*2-1
    const pivot=new T.Group(),panel=new T.Group()
    pivot.position.set(s*w,y,center)
    panel.position.copy(pivot.position).negate()
    panel.add(skin);pivot.add(panel);root.add(pivot)
    const trim=batch(panel,'Rolled edge and pressed enamel')
    const h=y+(second?.042:.065)
    for(const [p,q,axis,limit,sign] of edges){
      const middle=axis===0&&limit===0
      const raised=(p,v)=>[p[0],v,p[2]]
      if(!middle){
        const wall=(lo,hi,c1,c2)=>pocket.quad(lo?raised(p,lo):p,lo?raised(q,lo):q,
          raised(q,hi),raised(p,hi),c1,c1,c2,c2)
        wall(null,y+.045,iron,coat)
        wall(y+.045,y+.073,seal,black)
        wall(y+.073,y+.327,slate,shade(slate,.68))
        wall(y+.327,ceiling,shade(slate,.68),black)
      }
      // Roll the edge inward following the actual thickness of the cut.
      const d=axis===2?(limit===a?1:-1):middle?s:-s
      function inset(p,shift){
        const t=p.slice()
        if(axis<3)t[axis]+=d*shift
        else{
          const slope=cfg.inset/w,step=sign*shift/Math.hypot(slope,1)
          t[0]-=step*slope
          t[2]-=step*(axis===3?1:-1)
        }
        t[1]-=.0037
        return t
      }
      const end=middle?.0046:.0092
      trim.quad(inset(p,0),inset(q,0),inset(q,end),inset(p,end),seal)
      const bevel=(p,t,delta)=>{
        const a=inset(p,delta)
        a[1]+=(h-a[1])*t
        return a
      }
      let r=inset(p,0),v=inset(q,0)
      const profile=middle?[[.09,.003,seal],[.15,.006,coat],[.28,.008,iron],[.53,.009,black],
        [.64,.006,slate],[.87,.005,coat],[1,0,rim]]:[[.29,.004,iron],[.72,.004,slate],[1,0,rim]]
      for(const [frac,offset,c] of profile){
        const l=bevel(p,frac,offset),u=bevel(q,frac,offset)
        trim.quad(r,v,u,l,c,c,shade(c,.74),shade(c,.74))
        r=l;v=u
      }
    }
    // The seam and bevel are exposed when shut. Everything appended
    // below is on the inside of this leaf, in the same vertex buffer.
    const rimCount=trim.count
    const fitTrim=trim.fit(cfg),fitPocket=pocket.fit(cfg)
    trim.quad([0,h,a],[s*w,h,a],[s*w,h,b],[0,h,b],slate)
    const bands=second?[0,.105,.29,.51,.689,.885,1]:[0,.151,.377,.605,.816,1]
    const mid=s*w*.50
    for(let k=1;k<bands.length;k++){
      const z=a+.068+(bands[k-1]+bands[k])*(len-.136)*.5
      const cell=(bands[k]-bands[k-1])*(len-.136)
      const enamel=shade(coat,.94+.08*Math.cos(k*7+j*4))
      trim.press(mid,h,z,w-.122,cell-.032,second?.037:.104,[
        [0,0,seal],[.008,.016,iron],[.022,.042,rim],[.051,.042,enamel],
        [.064,.019,slate],[.069,.011,shadow],[.082,.012,shade(enamel,second?.66:.62)]])
      if((k+j)%3===1){
        const c=s*(w*.5-.029)
        trim.block(c,h+.015,z-.029,.101,.005,.159,shadow)
        for(const [i,length] of [.063,.052,.069,.054].entries()){
          trim.block(c,h+.019,z-.071+i*.019,length,.003,.007,bright)
        }
        trim.block(c,h+.019,z+.018,.074,.003,.016,ochre)
      }else{
        const n=second?2:3
        for(let i=0;i<n;i++){
          const q=mid+s*(i-(n-1)*.5)*(second?.072:.092)
          trim.press(q,h+.012,z,.043,cell-.291,.016,[[0,0,slate],[.01,.016,shade(enamel,.84)]])
        }
      }
      trim.block(mid,h+.029,z-cell/2,w-.16,.036,.019,rim)
      for(const side of [-1,1]){
        const q=mid+s*side*(w/2-.099)
        for(const offset of [-.21,.21])trim.stud(q,h+.043,z+offset*cell,.012,1)
      }
    }
    for(const f of [.032,w-.032]){
      trim.block(s*f,h+.015,center,.049,.032,len-.203,coat)
      trim.block(s*f,h+.031,center,.029,.005,len-.228,rim)
      for(let k=0;k<23;k++)trim.stud(s*f,h+.034,a+.148+k*(len-.296)/22,.0105,1)
    }
    // Small groups and empty spans read at different viewing distances.
    for(const f of [.29,.635,.789]){
      const z=a+len*f
      trim.block(s*.038,h+.035,z,.054,.016,.077,shadow)
      trim.block(s*.038,h+.045,z,.041,.01,.029,f===.635?ochre:bright)
    }
    const cells=second?7:6
    const dz=(len-.24)/cells
    for(let i=0;i<cells;i++){
      const z=a+.12+(i+.5)*dz
      const tint=shade(slate,.81+.14*Math.cos(i*.672+j))
      pocket.press(s*w*.5,roof,z,w-.112,dz-.046,second?.046:.078,[
        [0,0,shadow],[.011,-.021,iron],[.026,-.033,coat],[.036,-.033,tint],
        [.05,-.009,shadow],[.067,-.008,shade(tint,.64)]])
      if(i%3===j){
        for(let n=-2;n<=2;n++){
          pocket.block(s*w*.5,roof-.012,z+n*.053,w-.305,.015,.034,black)
          pocket.block(s*w*.5,roof-.023,z+n*.053+.013,w-.315,.011,.008,tint)
        }
      }else if((i+2*j)%4===1){
        pocket.press(s*w*.5,roof-.009,z,w-.265,dz-.173,.031,[
          [0,0,black],[.013,-.018,iron],[.03,-.035,slate]])
        for(const k of [-1,1]){
          const c=s*w*.5+k*(w-.38)*.5
          pocket.block(c,roof-.046,z,.028,.016,dz-.239,coat)
          pocket.stud(c,roof-.055,z+.074,.012)
        }
        pocket.block(s*w*.5,roof-.047,z,.099,.012,.033,black)
      }else{
        pocket.press(s*w*.5,roof-.009,z,w-.281,dz-.23,.022,[
          [0,0,black],[.014,-.013,iron],[.02,-.016,shade(coat,.56)]])
        pocket.block(s*w*.5,roof-.029,z-.039,.15,.012,.054,shadow)
        pocket.block(s*w*.5,roof-.037,z-.039,.102,.004,.009,coat)
      }
      // Raised two-tone patches interrupt the dark bands on each long wall.
      if((i+j)%3!==2){
        const front=(i+j)%2===0
        const q=z+(front?.024:-.051),span=front?.184:.24
        pocket.block(s*(w-.028),y+.138,q,.069,.14,span+.023,shadow)
        pocket.block(s*(w-.055),y+.137,q,.056,.114,span,front?slate:coat)
        pocket.block(s*(w-.084),y+.147,q,.012,.049,span-.058,seal)
        pocket.block(s*(w-.078),y+.095,q,.024,.03,span-.025,rim)
        for(const offset of [-1,1])pocket.stud(s*(w-.071),y+.078,q+offset*(span*.5-.04),.009)
      }
    }
    for(let i=0;i<=cells;i++){
      const z=a+.12+i*dz
      pocket.block(s*(w-.021),y+.275,z,.051,ceiling-y-.061,.044,iron)
      pocket.block(s*(w-.046),y+.267,z,.019,.366,.023,coat)
      pocket.block(s*(w-.02),y+.083,z,.052,.043,.087,rim)
      pocket.block(s*(w-.048),y+.091,z,.018,.019,.045,seal)
      pocket.block(s*w*.5,roof-.022,z,w-.084,.041,.031,iron)
      pocket.block(s*w*.5,roof-.046,z,w-.084,.009,.019,coat)
      for(const f of [.091,w-.078])pocket.stud(s*f,roof-.053,z,.016)
    }
    // Loose sweeps of color, with wrapped silver bands at the corners.
    for(let i=0;i<3;i++){
      const at=w-.095-.029*i
      const sweep=(f,dx,dy)=>[s*(at+dx),y+.273+.025*i+dy,a+len*f]
      const line=[sweep(.02,.027,-.133),sweep(.087,0,-.066),sweep(.161,0,0),sweep(.41,0,0),
        sweep(.58,0,-.047),sweep(.725,0,0),sweep(.87,0,.019),sweep(.954,.028,.119),sweep(.98,.05,.119)]
      pocket.cord(line,i===0?.016:.011,[seal,second?bright:[.415,.231,.083],iron][i])
    }
    for(const f of [.176,.344,.569,.743,.849]){
      const z=a+f*len
      const c=y+.299+(f===.569?-.047:f===.849?.017:0)
      pocket.block(s*(w-.116),c,z,.116,.09,.034,coat)
      pocket.block(s*(w-.116),c-.048,z,.091,.01,.029,iron)
      pocket.stud(s*(w-.116),c-.054,z,.011)
    }
    for(const f of [.048,w-.224]){
      const c=s*f
      pocket.cord([[c,roof-.084,a+.028],[c,roof-.066,a+.341],[c,roof-.065,center],
        [c,roof-.068,b-.29],[c,roof-.089,b-.028]],.013,f===.048?slate:iron)
    }
    for(const edge of [a,b]){
      const z=edge+(edge===a?.031:-.031)
      pocket.block(s*w*.46,y+.208,z,w*.84,.067,.078,slate)
      pocket.block(s*w*.46,y+.177,z,w*.84,.014,.074,rim)
      pocket.block(s*w*.46,y+.077,z,w*.84,.047,.065,iron)
      for(let k=0;k<6;k++)pocket.stud(s*(.063+k*(w-.208)/5),y+.05,z,.014)
    }
    fitTrim();fitPocket()
    const lining=trim.finish().geometry
    return (t,offset)=>{
      pivot.rotation.z=s*arc*(t-s*offset)
      lining.setDrawRange(0,t>0?Infinity:rimCount)
    }
  })
  const smooth=T.MathUtils.smoothstep
  const ink=pocket.finish((u,v,z)=>{
    const deep=smooth(v,y+.13,roof)
    const middle=1-smooth(Math.abs(u),.035,.178)
    const end=1-smooth(Math.min(z-a,b-z),.012,.245)
    return (1-.32*deep)*(1-.42*deep*middle)*(1-.37*end)
  }).material
  const slots=cfg.row.map(([x,seat,dz,size,length,style])=>({
    liner,style,position:[x,seat,center+dz],scale:[size,size,length]
  }))
  return {slots,set(t){
    const offset=.025*Math.sin(Math.PI*t)
    for(const move of hinges)move(t,offset)
    liner.visible=t>0
    // Darken the deep surfaces as the opening shrinks.
    ink.color.setScalar(.26+.99*Math.sqrt(Math.max(0,t)))
  }}
}
