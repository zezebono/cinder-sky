import * as T from 'three'

// The entire accessory rides on the grip. All dimensions are in the local
// grip space, with the forearm coming back toward the pilot along +Z.
function twill(){
  const n=128, pixels=new Uint8ClampedArray(n*n*4)
  let seed=32784
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    seed=(1664525*seed+1013904223)>>>0
    const yarn=((i+2*j)&7)<3, warp=(((i-j)&3)===0)
    const v=(yarn?172:226)+(warp?-16:8)+(seed/4294967296-.5)*37
    pixels.set([v,v,v,255],4*(i+j*n))
  }
  const map=new T.DataTexture(new Uint8Array(pixels.buffer),n,n)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.magFilter=T.LinearFilter
  map.minFilter=T.LinearMipmapLinearFilter
  map.anisotropy=4
  map.generateMipmaps=map.needsUpdate=true
  return map
}

const {sin,cos,exp,PI,abs,pow}=Math
const ridge=(s,d)=>exp(-(s*s)/(d*d))
const soft=x=>Math.sign(x)*pow(abs(x),.84)
const tau=2*PI

export function gauntlet(stick,lift,cy){
  const group=new T.Group()
  group.name='Pilot glove'
  const positions=[],colors=[],uv=[],triangles=[]
  const pigment=new T.Color()
  // Wrap seam positions in each sweep so neighbouring triangles share normals.
  function sweep(rows,cols,sample,color,scale=1){
    const base=positions.length/3
    for(let j=0;j<=rows;j++){
      for(let i=0;i<cols;i++){
        const p=sample(tau*i/cols,j/rows)
        const light=p[3]??1
        positions.push(p[0],p[1],p[2])
        pigment.setHex(color).multiplyScalar(light)
        colors.push(pigment.r,pigment.g,pigment.b)
        uv.push(i*scale/cols,p[2]*14+p[1]*2.2)
        if(j){
          const a=base+(j-1)*cols+i,b=base+(j-1)*cols+(i+1)%cols
          triangles.push(a,a+cols,b,b,a+cols,b+cols)
        }
      }
    }
  }
  // The individual rings of the glove describe knuckles, the thumb saddle,
  // the hollow below the thumb, the heel of the hand and a folded wrist.
  // Each station stores [depth, horizontal centre, height, span, thickness].
  function profile(rings){
    const xy=new T.CatmullRomCurve3(rings.map(([z,x,y])=>new T.Vector3(x,y+lift,z)),false,'catmullrom',.45)
    const radii=new T.CatmullRomCurve3(rings.map(r=>new T.Vector3(r[3],r[4],0)),false,'catmullrom',.42)
    const centre=new T.Vector3(),radiiAt=new T.Vector3()
    let last
    return (a,t,bump=0)=>{
      if(t!==last){xy.getPoint(t,centre);radii.getPoint(t,radiiAt);last=t}
      const s=soft(sin(a)),c=soft(cos(a))
      const x=centre.x+s*(radiiAt.x+bump)
      return [x,centre.y+c*(radiiAt.y+bump)-.011*s*c,centre.z]
    }
  }
  const palm=profile([
    [-.059,.011,.109,.001,.001],[-.053,.012,.108,.027,.024],
    [-.039,.015,.109,.049,.039],[-.013,.016,.11,.058,.043],
    [.013,.021,.11,.059,.044],[.033,.024,.106,.056,.042],
    [.048,.03,.104,.053,.038],[.062,.043,.104,.049,.037],
    [.079,.059,.106,.043,.036],[.098,.074,.109,.041,.035],
    [.115,.087,.111,.041,.035],[.136,.099,.114,.044,.037]
  ])
  function glove(a,t,r=0){
    const lateral=sin(a),up=cos(a)
    const bend=t-.023*sin(2*a)
    const crease=ridge(bend-.678,.019)+.66*ridge(bend-.716,.014)
    const fold=.0016*sin(33*t+4*lateral)*ridge(t-.64,.24)
    const web=ridge(lateral+.54,.37)*ridge(t-.54-.13*up,.042)
    const knuckle=ridge(t-.395-.03*up,.156)*ridge(lateral-.89,.43)
    const gathered=ridge(t-.79-.075*lateral,.021)+.7*ridge(t-.856-.061*lateral,.017)
    const p=palm(a,t,r+fold-.0026*crease+.0012*cos(4*a+3*t)-.005*web
      +.004*knuckle*cos(12*up-.6)-.0021*gathered)
    const contact=ridge(p[0],.039)*ridge(p[2]-.044,.026)*Math.max(0,up)
    p[3]=(.73+.29*up)*(1-.29*crease)*(.88+.12*sin(a+2*t))
      *(1-.57*contact)*(1-.57*web)*(1-.26*gathered)*(1+.16*knuckle*cos(12*up-.6))
    return p
  }
  sweep(74,60,glove,0x384557,4)
  // Bundled finger pads wrap around the far side of the handle. Taper both
  // ends into the palm, leaving a shallow compressed seam between fingers.
  for(let i=0;i<4;i++){
    const y=cy-.037-.019*i
    sweep(24,14,(a,t)=>{
      const theta=t*3.73-.56,r=.012*pow(sin(t*PI),.29)
      const width=.037-.0016*i+r*sin(a)
      return [.002+width*cos(theta),y+.009*sin(theta)-.009*t+r*cos(a),
        -.003-width*sin(theta),.69+.18*cos(a)]
    },0x303c4e,1)
  }
  // Wrapped thumb below the grip head, with the knuckle fading into the web.
  const thumb=profile([
    [.012,-.027,.125,.003,.003],[.026,-.036,.125,.012,.011],
    [.041,-.032,.126,.016,.014],[.052,-.02,.122,.018,.017],
    [.06,-.005,.114,.021,.019],[.064,.014,.107,.026,.021],
    [.07,.03,.106,.025,.019],[.079,.049,.104,.005,.01]
  ])
  sweep(48,24,(a,t)=>{
    const crease=ridge(t-.473-.02*sin(a),.026)+.48*ridge(t-.538,.023)
    const p=thumb(a,t,-.0022*crease)
    p[3]=(.85+.13*cos(a))*(1-.44*crease)*(1-.58*ridge(t-.354,.185))
    return p
  },0x3b4758,2)
  // A tapered goatskin insert with raised rolled edges and stitch channels.
  const insert=(u,v)=>{
    const a=-.13+.55*v+(.24+.06*sin(PI*v))*u
    const t=.336+.581*v+.017*u
    const seam=ridge(abs(u)-.78,.082),edge=ridge(abs(u)-.972,.07)
    const p=glove(a,t,.00132+.00047*edge-.00022*seam)
    p[3]*=(1-.54*edge)*(1-.63*seam)
    return p
  }
  function patch(rows,cols,fn,color){
    const base=positions.length/3
    for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
      const p=fn(i*2/cols-1,j/rows)
      positions.push(p[0],p[1],p[2])
      pigment.setHex(color).multiplyScalar(p[3])
      colors.push(pigment.r,pigment.g,pigment.b)
      uv.push(.5*i/cols,2*j/rows)
      if(j&&i){
        const k=base+j*(cols+1)+i
        triangles.push(k,k-1,k-cols-1,k-1,k-cols-2,k-cols-1)
      }
    }
  }
  patch(84,30,insert,0x626f85)
  for(const side of [-1,1])for(let i=0;i<25;i++){
    patch(2,2,(u,v)=>{
      const p=insert(.78*side+.044*u,(i+.67*v)/25)
      p[1]+=.00053
      p[3]=.74+.18*cos(PI*u)
      return p
    },0xb2b8ae)
  }
  const sleeve=profile([
    [.104,.078,.111,.04,.034],[.113,.086,.113,.049,.042],
    [.13,.097,.115,.051,.044],[.153,.111,.12,.054,.049],
    [.181,.128,.123,.062,.06],[.203,.141,.121,.065,.064],
    [.244,.16,.124,.067,.064],[.317,.197,.128,.079,.071],
    [.41,.229,.122,.087,.08],[.49,.254,.095,.086,.08]
  ])
  function uniform(a,t,lift=0){
    const s=sin(a),c=cos(a)
    const z=t+.049*sin(2*a+.51)+.074*s
    const fold=.005*ridge(z-.405,.032)-.006*ridge(z-.46,.023)+.004*ridge(z-.504,.03)
      -.006*ridge(z-.56,.028)+.003*sin(32*t+5*c)*sin(4*a+1.4)*ridge(t-.59,.32)
    const piping=.0013*ridge(abs(a-.1)-.81,.029)
    const p=sleeve(a,t,lift+fold+piping)
    p[3]=(.74+.25*c)*(.87+fold*27)*(.95+.05*sin(9*a+5*t))
    return p
  }
  sweep(72,52,uniform,0x46505a,5)
  // Matte leather wrist strap with a narrow canvas binding on each side.
  sweep(22,90,(a,t)=>{
    const edge=ridge(t-.08,.048)+ridge(t-.92,.048)
    const ribs=sin(36*a+2.7*t)
    const p=uniform(a,.094+.201*t+.025*sin(a),.0028+.0013*edge+.00044*ribs)
    p[3]*=(1+.92*edge)*(.91+.08*ribs)
    return p
  },0x30394a,4)
  // Bound edge of the elastic and a narrow sun-facing piped seam.
  for(const end of [.113,.276]){
    sweep(4,86,(a,t)=>{
      const p=uniform(a,end+.016*t+.025*sin(a),.0044+.00063*sin(PI*t))
      p[3]*=.85+.34*sin(PI*t)
      return p
    },end>.2?0xa39170:0x596573,4)
  }
  patch(69,8,(u,v)=>{
    const p=uniform(.44+.026*u+.34*v,.31+.55*v,.0013+.0008*cos(u*PI*.5))
    p[3]*=.78+.3*cos(PI*u)
    return p
  },0x9e9174)
  const g=new T.BufferGeometry()
  for(const [name,values,n] of [['position',positions,3],['color',colors,3],['uv',uv,2]])
    g.setAttribute(name,new T.Float32BufferAttribute(values,n))
  g.setIndex(triangles)
  g.computeVertexNormals()
  const map=twill()
  const cloth=new T.MeshStandardMaterial({name:'Pilot • twill',map,bumpMap:map,bumpScale:.00008,
    vertexColors:true,roughness:.84,metalness:.02,side:T.DoubleSide})
  const mesh=new T.Mesh(g,cloth)
  mesh.name='Pilot • right hand and sleeve'
  mesh.castShadow=mesh.receiveShadow=true
  group.add(mesh)
  stick.add(group)
  return group
}
