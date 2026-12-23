import {acrylic} from './acrylic.js'
import * as T from 'three'
import {combiner} from './combiner.js'

const black=0x13181e, rubber=0x22272c, alloy=0x879298, worn=0x505960, dark=0x303942
const V=(...v)=>new T.Vector3(...v)
const {PI,sin,cos}=Math

function kit(root,roughness,metalness){
  const pos=[],normal=[],rgb=[],ix=[]
  function add(g,color){
    const off=pos.length/3,p=g.attributes.position,n=g.attributes.normal,c=new T.Color(color)
    for(let i=0;i<p.count;i++){
      const light=.44+.56*T.MathUtils.smoothstep(p.getY(i),-.66,-.182)
      pos.push(p.getX(i),p.getY(i),p.getZ(i))
      normal.push(n.getX(i),n.getY(i),n.getZ(i))
      rgb.push(c.r*light,c.g*light,c.b*light)
    }
    if(g.index)for(const i of g.index.array)ix.push(off+i)
    else for(let i=0;i<p.count;i++)ix.push(off+i)
    g.dispose()
  }
  function block(x,y,z,w,h,d,color,rx=0,ry=0,rz=0){
    add(new T.BoxGeometry(w,h,d).rotateX(rx).rotateY(ry).rotateZ(rz).translate(x,y,z),color)
  }
  function pipe(arr,r,color,steps=26){
    add(new T.TubeGeometry(new T.CatmullRomCurve3(arr.map(p=>V(...p))),steps,r,10,false),color)
  }
  function patch(a,b,c,d,color){
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute([...a,...b,...c,...d],3))
    g.setIndex([0,1,2,0,2,3]);g.computeVertexNormals()
    add(g,color)
  }
  function screw(x,y,z,r,side=0){
    const angle=side*1.5708
    add(new T.CylinderGeometry(r,r*1.16,r*.45,10).rotateZ(angle).translate(x,y,z),alloy)
    const u=r*.24
    block(x-u*side,y+(side?0:u),z,r*1.39,.0004,r*.31,rubber,0,0,angle)
  }
  function finish(){
    const g=new T.BufferGeometry()
    for(const [key,array] of [['position',pos],['normal',normal],['color',rgb]])
      g.setAttribute(key,new T.Float32BufferAttribute(array,3))
    g.setIndex(ix)
    const mesh=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,roughness,metalness,side:T.DoubleSide}))
    mesh.castShadow=mesh.receiveShadow=true
    root.add(mesh)
  }
  return {add,block,pipe,patch,screw,finish}
}

// Turning past the wing exposes the ends of both sills. Tie them into the
// rear deck and seat, sharing the two existing canopy material batches.
function aftCabin(shell,rim,su,trim,edge){
  shell.block(0,-.601,.648,1.12,.76,.091,rubber)
  shell.block(0,-.247,.665,1.18,.066,.14,trim)
  shell.block(0,-.443,.402,.399,.61,.191,black,.115)
  shell.block(0,-.086,.416,.294,.44,.143,trim,.115)
  shell.add(new T.CapsuleGeometry(.096,.244,5,20).scale(1.39,1,.64)
    .rotateX(.115).translate(0,-.101,.332),su?0x303b45:0x373a36)
  for(const s of [-1,1]){
    const seam=[[s*.561,-.216,.59],[s*.551,-.216,.646],[s*.468,-.209,.669],[0,-.209,.668]]
    shell.pipe(seam,.012,black,12)
    rim.pipe(seam.map(([x,y,z])=>[x*.958,y-.003,z-.026]),.005,edge,12)
    for(let i=0;i<4;i++)rim.screw(s*(.269+i*.074),-.214,.612,.005)
    shell.block(s*.395,-.265,.593,.163,.078,.035,dark)
    for(let i=0;i<8;i++)shell.block(s*(.335+i*.017),-.265,.575,.008,.047,.005,black)
    shell.block(s*.153,-.084,.396,.038,.408,.102,black,.115)
    rim.block(s*.154,-.078,.34,.025,.371,.012,worn,.115)
    for(const y of [-.197,-.035,.074])
      rim.add(new T.CylinderGeometry(.006,.007,.007,10).rotateX(PI/2)
        .translate(s*.154,y,.333+y*.115),alloy)
    shell.pipe([[s*.176,-.352,.324],[s*.224,-.177,.369],
      [s*.208,-.117,.46],[s*.213,-.136,.556],[s*.248,-.233,.616]],.012,black,16)
  }
}

function cabin(shell,rim,su){
  const trim=su?0x303947:0x434a50, edge=su?0x4c5a68:0x657079
  aftCabin(shell,rim,su,trim,edge)
  shell.block(0,-.97,-.23,1.23,.07,1.8,black)
  if(su)shell.block(0,-.623,-.843,1.08,.677,.12,black)
  else shell.block(0,-.736,-.807,.85,.453,.1,black)
  shell.block(0,su?-.351:-.492,-.936,.6,.173,.42,rubber,-.082)
  for(const side of [-1,1]){
    const s=side
    const rail=[[.519,-.225,.64],[.527,-.229,.23],[.531,-.232,-.11],[.526,-.242,-.362],
      [.503,-.259,-.556],[.449,-.267,-.743],[.354,-.261,-.91],[.235,-.235,-1.064],[.09,-.221,-1.167],[0,-.216,-1.183]]
    // Keep the forward sill beneath the top of the new glare shield.
    const line=(dx,dy)=>rail.map(([x,y,z])=>{
      const drop=su?0:.262*T.MathUtils.smoothstep(-z,.32,1.13)
      return [s*(x+dx),y+dy-drop,z]
    })
    for(let i=0;i<rail.length-1;i++){
      function strip(x1,y1,x2,y2,c){
        const a=line(x1,y1),b=line(x2,y2)
        shell.patch(a[i],a[i+1],b[i+1],b[i],c)
      }
      strip(.024,-.76,-.024,-.051,0x22272e)
      strip(-.024,-.051,-.017,-.007,trim)
      strip(-.017,-.007,.062,.004,edge)
      strip(.062,.004,.098,-.015,dark)
      strip(.098,-.015,.185,-.083,su?0x6c7988:0x8b939f)
    }
    shell.pipe(line(.042,.009),.0115,black,48)
    shell.pipe(line(.018,.009),.007,rubber,48)
    rim.pipe(line(-.015,-.005),.0046,edge,48)
    shell.pipe(line(-.019,-.055),.0065,black)
    shell.pipe(line(-.003,-.014),.0033,worn)
    // Recessed anti-glare ledge and slotted air outlets.
    const down=su?0:.184
    shell.block(s*.232,-.245-down,-.758,.167,.058,.119,0x191e21,.125)
    shell.block(s*.232,-.215-down,-.765,.159,.006,.086,black,.135)
    for(let k=0;k<13;k++){
      const x=s*(.166+.011*k)
      shell.block(x,-.212-down,-.766,.006,.004,.072,su?0x1d2531:dark,.135)
      rim.block(x+.002,-.210-down,-.766,.0008,.0009,.069,su?0x343e4a:worn,.135)
    }
    for(let k=0;k<11;k++){
      const z=.194-.066*k,amt=Math.max(0,(-z-.255))
      const x=s*(.504-amt*amt*.37)
      const y=-.233+Math.min(0,z+.11)*.058
      rim.screw(x+s*.024,y+.002,z,.0048)
      rim.screw(x-.001*s,y-.027,z,.0045,s)
      if(k%3===1){
        shell.block(x-.004*s,y-.049,z,.024,.065,.065,dark)
        rim.block(x-.018*s,y-.051,z,.008,.044,.05,worn)
        rim.block(x-.023*s,y-.053,z,.004,.036,.035,black)
        for(const dz of [-.017,.017])rim.screw(x-.023*s,y-.036,z+dz,.004,s)
      }
    }
    for(const y of [-.352,-.368,-.381]){
      shell.pipe([[s*.493,y,.33],[s*.491,y,-.19],[s*.477,y-.004,-.425],[s*.45,y-.044,-.54]],.0068,black)
    }
    for(const z of [-.08,-.212,-.395]){
      shell.block(s*.49,-.366,z,.033,.063,.024,trim)
      rim.block(s*.471,-.366,z,.008,.052,.016,dark)
      rim.screw(s*.465,-.354,z,.004,s)
    }
    shell.block(s*.489,su?-.449:-.537,-.6,.11,.29,.139,dark)
    shell.block(s*.488,-.335,-.47,.065,.114,.112,trim)
    shell.block(s*.449,-.332,-.466,.021,.083,.097,black)
    for(let i=0;i<7;i++)rim.block(s*.435,-.364+.0102*i,-.468,.012,.003,.066,worn)
    rim.pipe([[s*.509,-.268,-.355],[s*.472,-.254,-.377],[s*.433,-.251,-.483],[s*.445,-.286,-.514],[s*.469,-.312,-.53]],.007,worn)
    for(const [x,y,z] of [[.497,-.263,-.354],[.45,-.293,-.523]]){
      shell.block(x*s,y,z,.023,.03,.041,dark)
      rim.screw((x-.013)*s,y,z,.005,s)
    }
    if(su){
      // Separate layers for the gasket, inner casting and outer windscreen lip.
      const arc=(offset,z)=>Array.from({length:32},(_,j)=>{
        const a=j/31*PI/2
        return [s*(.52+offset)*cos(a),-.247+(.579+offset)*sin(a),-.416-.289*sin(a)+z]
      })
      shell.pipe(arc(.019,-.019),.034,trim,40)
      shell.pipe(arc(.008,.004),.024,0x252d3c,40)
      rim.pipe(arc(-.009,.013),.007,worn,40)
      shell.pipe(arc(-.016,.011),.006,black,40)
      rim.pipe(arc(.012,.024),.003,edge,40)
      shell.pipe(arc(.038,-.006),.016,black,40)
      rim.pipe(arc(.032,.008),.003,rubber,40)
      for(let k=1;k<=18;k++){
        const [x,y,z]=arc(.001,.029)[Math.round(k*1.65)]
        rim.add(new T.CylinderGeometry(.0045,.0054,.0056,8).rotateX(PI/2).translate(x,y,z),0x414f60)
      }
      shell.block(s*.502,-.196,-.449,.05,.113,.083,trim)
      rim.block(s*.478,-.185,-.446,.017,.075,.066,edge)
      for(const y of [-.163,-.199])rim.screw(.465*s,y,-.449,.007,s)
      rim.block(.496*s,-.172,-.402,.029,.061,.018,dark)
      for(const y of [-.153,-.174,-.19]){
        rim.add(new T.CylinderGeometry(.0042,.005,.005,10).rotateX(PI/2).translate(.496*s,y,-.393),alloy)
      }
      const coil=[]
      for(let j=0;j<=126;j++){
        const a=j/126,t=a*22*PI
        coil.push([s*(.434+.05*a+.008*cos(t)),-.281+.121*a+.007*sin(t),-.432-.04*sin(a*PI)+.006*cos(t)])
      }
      shell.pipe(coil,.0028,black,152)
    }
  }
}

export function windscreen(root,su){
  const shell=kit(root,su?.72:.655,su?.13:.19),edges=kit(root,su?.51:.342,.49)
  cabin(shell,edges,su)
  const hud=combiner(root,su,shell,edges)
  shell.finish()
  edges.finish()
  const reflect=acrylic(root,su)
  return (state,dt,sky)=>{hud(state,dt,sky);reflect(state,sky)}
}
