// Close-range art in the pilot's local coordinates (see model/sculpt.py).
// Build one indexed batch per finish. No changes to the imported geometry.
import {BoxGeometry,BufferGeometry,CatmullRomCurve3,Float32BufferAttribute,
  Mesh,MeshStandardMaterial,TubeGeometry,Vector3} from 'three'

function batch(roughness,metalness){
  const xyz=[],normal=[],colors=[],faces=[]
  function append(g,color){
    const start=xyz.length/3,p=g.attributes.position,n=g.attributes.normal
    for(let i=0;i<p.count;i++){
      xyz.push(p.getX(i),p.getY(i),p.getZ(i))
      normal.push(n.getX(i),n.getY(i),n.getZ(i))
      const k=(.71+.29*n.getY(i))*Math.min(1,Math.max(.36,.38+(p.getY(i)-.64)*1.36))
      colors.push(color[0]*k,color[1]*k,color[2]*k)
    }
    for(const i of g.index.array)faces.push(start+i)
    g.dispose()
  }
  function pad(mid,size,r,color,lean=0){
    const g=new BoxGeometry(1,1,1,3,3,3)
    const p=g.attributes.position,n=g.attributes.normal
    for(let i=0;i<p.count;i++){
      const a=new Vector3().fromBufferAttribute(p,i)
      const c=new Vector3(...size).multiplyScalar(.5).subScalar(r)
      c.x*=Math.sign(a.x);c.y*=Math.sign(a.y);c.z*=Math.sign(a.z)
      // The four levels of each grid are the two edge tangencies and ends.
      for(const axis of ['x','y','z'])if(Math.abs(a[axis])<.4)a[axis]=0
      a.normalize()
      n.setXYZ(i,a.x,a.y,a.z)
      c.addScaledVector(a,r)
      p.setXYZ(i,c.x,c.y,c.z)
    }
    g.rotateX(lean);g.translate(...mid)
    append(g,color)
  }
  function cord(points,r,color,steps=12){
    const spline=new CatmullRomCurve3(points.map(v=>new Vector3(...v)))
    append(new TubeGeometry(spline,steps,r,7,false),color)
  }
  function attach(root,name,second){
    const g=new BufferGeometry()
    g.setAttribute('position',new Float32BufferAttribute(xyz,3))
    g.setAttribute('normal',new Float32BufferAttribute(normal,3))
    g.setAttribute('color',new Float32BufferAttribute(colors,3))
    g.setIndex(faces)
    g.translate(0,second?-.187:.119,second?-1.894:-.902)
    const mesh=new Mesh(g,new MeshStandardMaterial({name,vertexColors:true,roughness,metalness}))
    mesh.name=name
    mesh.castShadow=mesh.receiveShadow=true
    root.add(mesh)
  }
  return {pad,cord,attach}
}

const built=new WeakSet()
export function interior(root,second){
  if(built.has(root))return
  built.add(root)
  const cloth=batch(.79,.026),alloy=batch(.427,.34)
  const lining=second?[.068,.089,.11]:[.069,.072,.065]
  const graphite=[.034,.041,.046],rubber=[.012,.014,.016]
  const edge=[.205,.225,.232],brass=[.391,.247,.105],slate=[.099,.122,.141]
  const canvas=second?[.104,.131,.143]:[.141,.136,.104]
  const seat=[.052,.055,.046]

  // A stepped upholstered crown with piping and a ribbed shelf behind it.
  cloth.pad([0,1.227,-4.322],[.406,.084,.235],.032,seat,.105)
  cloth.pad([0,1.208,-4.43],[.346,.119,.093],.031,canvas,.105)
  cloth.cord([[-.171,1.185,-4.456],[-.153,1.246,-4.459],[0,1.258,-4.462],
    [.153,1.246,-4.459],[.171,1.185,-4.456]],.006,lining,20)
  cloth.pad([0,1.144,-3.978],[.443,.069,.345],.021,graphite,.12)
  for(let k=0;k<6;k++)alloy.pad([0,1.195-.006*k,-4.125+.044*k],
    [.378,.017,.02],.005,k===0?slate:lining,.12)

  // A second layer inside the far sill stays visible through the windshield.
  const rail=second?
    [[.363,.579,-5.75],[.423,.564,-5.44],[.463,.58,-5.09],[.474,.62,-4.76],
     [.465,.699,-4.39],[.429,.8,-4.11],[.374,.923,-3.87]]:
    [[.299,.765,-5.75],[.376,.783,-5.44],[.421,.804,-5.09],[.438,.83,-4.76],
     [.44,.857,-4.39],[.424,.879,-4.11],[.401,.895,-3.87]]
  for(const side of [-1,1]){
    const p=(x,y,z)=>[x*side,y,z]
    const line=(dx,dy)=>rail.map(([x,y,z])=>p(x+dx,y+dy,z))
    cloth.cord(line(0,-.014),.043,rubber,30)
    cloth.cord(line(.004,.018),.02,lining,30)
    alloy.cord(line(.013,.036),.0065,slate,30)
    // Close the visible ends and return the trim into the dark sidewall.
    for(const [x,y,z] of [rail[0],rail[rail.length-1]]){
      cloth.pad(p(x,y-.011,z),[.089,.105,.058],.015,graphite)
    }
    for(let i=1;i<rail.length;i++){
      const [x,y,z]=rail[i], [a,b,c]=rail[i-1]
      cloth.pad(p((x+a)*.5+(i===1?-.012:.018),(y+b)*.5-.062,(z+c)*.5),
        [.083,.094,Math.hypot(z-c,y-b)+.014],.012,rubber,-Math.atan2(y-b,z-c))
    }
    for(const [x,y,z] of rail.slice(1,-1)){
      alloy.pad(p(x,y+.018,z),[.061,.046,.045],.008,slate)
      alloy.pad(p(x,y+.043,z),[.043,.009,.026],.003,edge)
    }
    // Rounded side cheeks, hardware, cushion seams and rails at three depths.
    cloth.pad(p(.282,1.005,-4.329),[.094,.308,.2],.038,lining,.185)
    alloy.pad(p(.296,1.088,-4.271),[.056,.307,.092],.015,slate,.22)
    alloy.pad(p(.324,1.09,-4.272),[.017,.252,.049],.007,graphite,.22)
    for(let i=0;i<3;i++)alloy.pad(p(.335,1.001+i*.087,-4.293+i*.019),
      [.012,.026,.029],.005,i===1?brass:edge)
    alloy.pad(p(.264,1.181,-4.346),[.048,.084,.146],.012,graphite,.131)
    for(let i=0;i<3;i++)alloy.pad(p(.289,1.171+i*.017,-4.354),
      [.006,.008,.072],.002,i===2?edge:slate,.115)
    // Bundled, gently sagging leads with a pale line visible against the seat.
    for(let i=0;i<3;i++){
      const x=.276+i*.015
      cloth.cord([p(.268,1.176,-4.282),p(x,1.194-i*.014,-4.204),
        p(x+.025,1.154-i*.014,-4.094),p(x+.039,1.046-i*.016,-4.01),
        p(x+.021,.982,-3.951),p(.245,.919,-3.872)],.009,i===1?canvas:rubber,18)
    }
    // Webbing over the pilot's shoulders. A narrow seam catches the sky rim.
    const harness=[p(.148,.96,-4.51),p(.149,1.003,-4.644),p(.205,.972,-4.793),
      p(.208,.92,-4.91),p(.17,.804,-4.971)]
    cloth.cord(harness,.027,canvas)
    cloth.cord(harness.map(([x,y,z])=>[x+.018*side,y+.019,z]),.004,lining)
    alloy.pad(p(.208,.953,-4.87),[.068,.045,.047],.009,edge,-.485)
    cloth.pad(p(.208,.96,-4.876),[.047,.045,.052],.009,seat,-.485)
    cloth.cord([p(.159,1.081,-4.711),p(.204,1.034,-4.674),p(.216,.987,-4.601),
      p(.217,.946,-4.536),p(.219,.972,-4.412)],.0085,rubber)
    // Coaming lip, side gussets and layered return on the front hood.
    const y0=second?.636:.787,z0=second?-5.495:-5.407
    cloth.pad(p(.298,y0+.014,z0+.018),[.082,.152,.187],.021,graphite,-.19)
    alloy.pad(p(.321,y0+.016,z0+.039),[.044,.081,.106],.012,slate,-.17)
    cloth.cord([p(.328,y0+.027,z0+.077),p(.28,y0+.085,z0+.039),
      p(.181,y0+.127,z0+.021),p(0,y0+.136,z0+.011)],.013,lining)
    for(let k=0;k<3;k++)alloy.pad(p(.239,y0+.104+k*.004,z0-.062*k),
      [.047,.013,.021],.004,slate)
  }
  cloth.attach(root,'Interior • canvas and seals',second)
  alloy.attach(root,'Interior • edging and fittings',second)
}
