// Cockpit artwork. Construction coordinates are in millimetres. Parts are
// baked into two finishes per pivot, including the tiny ribs on the caps.
import * as T from 'three'
import {toCreasedNormals} from '../vendor/utils/BufferGeometryUtils.js'
import {gauntlet} from './gauntlet.js'
const {PI,cos,sin}=Math,half=PI/2,tau=PI*2
const ink=0x101215,black=0x1d2024,coat=0x2d3034,edge=0x43474a
const alloy=0xb5bdc0,grey=0x77838a,slate=0x8396a6,red=0xc02a23

function tooling(group,batch,label){
  const frame=new T.Matrix4().makeScale(.001,.001,.001)
  const body=batch(group,label+' • satin graphite',.385,.24,null,frame)
  const metal=batch(group,label+' • turned alloy',.285,.67,null,frame)
  function at(x,y,z,rx,ry,rz,build){
    const saved=frame.clone()
    const local=new T.Matrix4().makeRotationFromEuler(new T.Euler(rx,ry,rz,'YXZ'))
    frame.multiply(local.setPosition(x,y,z))
    build()
    frame.copy(saved)
  }
  function plate(path,z,depth,bevel,color,surface=body){
    const g=new T.ExtrudeGeometry(path,{depth:depth-2*bevel,bevelEnabled:bevel>0,
      bevelThickness:bevel,bevelSize:bevel,bevelSegments:4,curveSegments:10,steps:1})
    surface.append(toCreasedNormals(g,.75).translate(0,0,z+bevel),color)
  }
  function ring(x,y,z,r,wire,color,surface=metal){
    surface.append(new T.TorusGeometry(r,wire,7,40).translate(x,y,z),color)
  }
  function finish(){body.finish();metal.finish()}
  return {body,metal,plate,ring,at,finish}
}

function groupAt(root,name,x,y,z){
  const part=new T.Group()
  part.name=name
  part.position.set(x,y,z)
  root.add(part)
  return part
}

// Continuous palm section, slightly concave on the left under the head.
// Closed rings share a normal across the back seam.
function palm(b){
  const sections=[
    [ 1, 61,  0,20,20],[1,65,0,21,21],[1,69,1,20,20],
    [ 1, 90,  3,20,21],[1,112,3,20,22],[2,130,1,19,21],
    [ 1,143, -1,21,22],[-3,151,-3,25,24],[-6,159,-5,29,25],
    [-8,170, -7,32,26],[-7,184,-9,31,23],[-6,194,-11,27,19],
    [-5,201,-12,15,10],[-5,202,-12,0,0]
  ]
  const centers=new T.CatmullRomCurve3(sections.map(([x,y,z])=>new T.Vector3(x,y,z)))
  const radius=new T.CatmullRomCurve3(sections.map(a=>new T.Vector3(a[3],a[4],0)))
  const vertices=[],faces=[],n=48
  for(let j=0;j<=55;j++){
    const c=centers.getPoint(j/55),r=radius.getPoint(j/55)
    for(let i=0;i<n;i++){
      const t=tau*i/n,soft=a=>Math.sign(a)*Math.abs(a)**.81
      const x=soft(sin(t)),z=soft(cos(t))
      vertices.push(c.x+r.x*x,c.y,c.z+z*r.y+Math.min(z,0)*1.5*sin(.282*c.y))
      if(j){
        const k=(j-1)*n+i,m=(j-1)*n+(i+1)%n
        faces.push(k,m,k+n,m,m+n,k+n)
      }
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  g.setIndex(faces)
  g.computeVertexNormals()
  b.append(g,coat)
}

function stickHead(parts){
  const {body:b,metal:m,at,ring,plate}=parts
  const outline=new T.Shape()
  outline.moveTo(-31,12)
  outline.bezierCurveTo(-32,23,-26,26,-17,27)
  outline.lineTo(11,30)
  outline.bezierCurveTo(26,32,34,24,33,11)
  outline.lineTo(29,-14)
  outline.bezierCurveTo(28,-26,23,-29,12,-29)
  outline.bezierCurveTo(-4,-29,-31,-26,-31,-15)
  outline.closePath()
  at(-7,180,9,-.54,0,-.03,()=>{
    plate(outline,-34,40,5.2,coat)
    plate(outline,4.4,3.5,1.64,ink)
    plate(outline,7.5,2.9,1.32,edge)
    plate(outline,9.2,1.7,.7,coat)
    function seat(x,y,r){
      b.disc(x,y,11,r+1.1,1.7,ink,40,half)
      b.disc(x,y,12.7,r,3,black,40,half,0,r-.75)
      ring(x,y,14,r-.95,.74,edge,b)
    }
    // Red mushroom, recessed rim and silver retaining sleeve.
    seat(-17.5,14,11.3)
    m.disc(-17.5,14,15,8.6,2.1,grey,32,half)
    ring(-17.5,14,16.2,8,.9,alloy)
    b.disc(-17.5,14,17.7,7,4.1,0x95151b,32,half,0,6.6)
    b.append(new T.SphereGeometry(6.6,32,14).scale(1,1,.29).translate(-17.5,14,19.5),0xe33434)
    // Concentric fine ridges over a turned, shallow conical hat.
    seat(15.8,14.1,16.5)
    m.disc(15.8,14.1,16.8,14.5,4.1,grey,48,half)
    m.disc(15.8,14.1,21.4,14.45,5.2,0xaaaeb0,48,half,0,3.4)
    for(let i=0;i<8;i++)ring(15.8,14.1,18.94+i*.72,14.13-i*1.54,.38,0xd7d8d2)
    ring(15.8,14.1,24.2,2.8,.42,alloy)
    m.disc(15.8,14.1,24,2.55,.5,0x8a9090,32,half)
    ring(15.8,14.1,24.3,1.55,.24,alloy)
    for(let i=0;i<48;i++){
      const a=i*tau/48
      m.pad(15.8+14.45*sin(a),14.1+14.45*cos(a),16.5,.56,.58,2.7,alloy,0,0,0,-a)
    }
    // The two lower caps have different silhouettes and grip textures.
    seat(-17.1,-10.4,12.3)
    b.pad(-17.1,-10.4,17.1,15,16.4,9,black,3.7)
    for(let j=-3;j<=3;j++)
      b.pad(-17.1,-10.4+j*2.05,21.65,12.5-Math.abs(j)*.57,1.15,1.65,edge,.49)
    seat(13.8,-13.1,12.1)
    b.disc(13.8,-13.1,16,8,5,ink,24,half)
    const hat=new T.Shape()
    for(let i=0;i<4;i++){
      const a=-i*half
      const xy=(x,y)=>[cos(a)*x-sin(a)*y,sin(a)*x+cos(a)*y]
      if(!i)hat.moveTo(...xy(-4.4,9.65))
      hat.quadraticCurveTo(...xy(0,11.3),...xy(4.4,9.65));hat.lineTo(...xy(4.6,8.5))
      hat.quadraticCurveTo(...xy(4.6,4.6),...xy(8.5,4.6))
      hat.lineTo(...xy(9.65,4.4))
    }
    hat.closePath()
    at(13.8,-13.1,0,0,0,0,()=>plate(hat,17.4,5.8,.92,0x3c3f40))
    for(let i=0;i<4;i++){
      at(13.8,-13.1,0,0,0,i*half,()=>{
        for(let j=0;j<2;j++)b.pad(0,8.7-j*1.35,23.1,6.8,.64,.7,edge,.28)
      })
    }
    // Index shelf on the outer face and a small grey button.
    at(33,1,-9,0,half,0,()=>{
      b.disc(0,0,0,9.4,10,black,28,half,0,7.2)
      ring(0,0,5,6.4,.74,grey)
      b.disc(0,0,7.4,4.7,4.8,slate,24,half,0,5.3)
    })
  })
  // Side pod with a pale, grooved rocker.
  at(-23,126,1,-.67,-1.02,0,()=>{
    b.disc(0,0,-4,14,18,black,20,half,0,12)
    b.disc(0,0,6,10,4,ink,24,half)
    b.pad(0,0,11.8,13,9,8,slate,1.1)
    b.pad(0,0,16,16,10,3,0x9eacb8,.9)
    for(let x=-6;x<=6;x+=3)b.pad(x,0,17.7,1,8,.76,grey,.3)
  })
  b.pad(0,143,-29,16,31,9,black,3,.27)
  b.pad(0,143,-34,13,23,5,edge,1.6,.27)
  b.pad(-2,79,-27,11,34,6,black,1.8,.2)
  m.disc(-2,69,-27,3.4,14,grey,16,0,half)
}

function stickBase(parts,lift){
  const {body:b,metal:m,at}=parts
  b.pad(0,-16,0,127,13,151,black,5)
  b.disc(0,1+lift*.5,0,55,32+lift,black,64)
  b.disc(0,-10,0,56,4,edge,64)
  m.disc(0,15.6+lift,0,55.5,4.6,grey,64)
  m.disc(0,18+lift,0,54,1.4,alloy,64)
  b.disc(0,19+lift,0,43,2,ink,64)
  b.disc(0,20+lift,0,28,4,black,48,0,0,23)
  for(let i=0;i<10;i++){
    const a=i*tau/10
    at(0,20.1+lift,0,0,a,0,()=>{
      const stripe=new T.RingGeometry(29,42,6,1,.06,.315)
      b.append(stripe.rotateX(-half),0xeab229)
    })
    for(const r of [48,35]){
      const x=r*cos(a),z=-r*sin(a)
      m.disc(x,20.5+lift,z,1.9,1,grey,10)
      b.disc(x,21.1+lift,z,1,.3,ink,6)
    }
  }
}
function stickArt(parts){
  const {body:b,metal:m,at}=parts
  b.disc(0,25,0,19,15,black,32,0,0,12)
  m.disc(0,42,0,11,26,grey,32)
  m.disc(0,36,0,25,13,alloy,48)
  m.disc(0,42.6,0,24,.9,0xdbdfdf,48)
  for(let i=0;i<38;i++){
    const a=i*tau/38
    at(0,36,0,0,a,0,()=>m.pad(0,0,25,2.5,11,1.9,alloy,.5))
  }
  at(0,36,0,0,-.26,0,()=>{
    b.disc(0,0,26,2.75,.65,ink,18,half)
    m.disc(0,0,26.4,2,.6,grey,14,half)
    b.disc(0,0,26.83,1,.5,ink,6,half)
  })
  b.disc(0,52,0,19,4,ink,40)
  b.disc(0,56,0,24,5,black,48,0,0,28)
  b.append(new T.CylinderGeometry(43,41,5,56).scale(1,.94,.76).translate(6,61,2),black)
  b.append(new T.CylinderGeometry(41,43,2,56).scale(1,1,.76).translate(6,64,2),coat)
  palm(b)
  stickHead(parts)
}

// Rounded backs fold over the top lip. Keep the narrow left half, rolled
// edge bands, daylight between the two handles and the inboard button stack.
function throttleArt({body:b,metal:m,at,ring,plate}){
  const side=new T.Shape()
  side.moveTo(-32,78)
  side.lineTo(-32,100)
  side.bezierCurveTo(-32,132,-27,151,7,151)
  side.bezierCurveTo(31,151,39,144,39,128)
  side.lineTo(39,120)
  side.lineTo(22,119)
  side.lineTo(22,75)
  side.lineTo(-24,69)
  side.closePath()
  for(const [x,w] of [[-42,44],[12,54]]){
    b.pad(x,37,0,19,94,29,coat,2)
    b.pad(x,2,0,20.1,5,33,ink,1.5)
    b.pad(x,35,14.8,14,67,2,edge,1)
    b.pad(x,76,0,32,28,41,black,5)
    b.pad(x,66,0,24,8,37,ink,2)
    at(x,0,0,0,half,0,()=>{
      plate(side,-w/2,w,3.3,black)
      plate(side,-w/2+4.2,w-8.4,4,coat)
      for(const s of [-1,1]){
        plate(side,s*(w/2-4)-.92,1.84,.86,ink)
        plate(side,s*(w/2-2)-.81,1.62,.76,edge)
      }
    })
    b.pad(x,70,3,w-6,3,47,ink,1.1,-.08)
  }
  b.pad(-17,87,13,13,15,18,black,2)
  m.disc(-17,87,22,3,1.3,grey,12,half)
  b.disc(-17,87,22.8,1.55,.6,ink,6,half)
  b.pad(-17,78,28,4,28,6,edge,1)
  at(-65,96,1,0,-half,0,()=>{
    m.disc(0,0,1,8,4,grey,12,half)
    ring(0,0,4,5.5,1,alloy)
    m.disc(0,0,11,2.7,16,alloy,14,half)
    b.disc(0,0,21,3.1,7,black,16,half)
  })
  // Switches face the pilot across the left console.
  at(39,0,0,0,half,0,()=>{
    for(const [y,x,r] of [[134,10,11],[112,7,12],[94,3,6],[80,-2,6]]){
      b.disc(x,y,.8,r+1,2.5,ink,24,half)
      m.disc(x,y,3,r,3.1,grey,12,half)
      ring(x,y,4.8,r-1,.82,alloy)
    }
    b.disc(10,134,8,8.3,7,black,24,half)
    b.disc(10,134,12,7.1,3,edge,8,half)
    b.disc(10,134,14,4.3,1.7,grey,16,half)
    b.pad(7,112,9,17,16,11,black,2.7)
    b.pad(7,112,15,16,16,6,slate,1.8)
    for(let i=-2;i<=2;i++)
      b.pad(7+i*2.65,112,18.4,1.1,12,1.6,0xadbcc7,.48)
    for(const [y,x,col] of [[94,3,alloy],[80,-2,red]]){
      m.disc(x,y,8,2.4,9,alloy,14,half)
      b.pad(x,y,14,12,7,8,col,1.5)
      for(let i=-1;i<=1;i++)b.pad(x+i*3,y,18.2,1.4,6,1.5,col,.45)
    }
    for(const [x,y] of [[-23,85],[27,128],[-21,132]]){
      m.disc(x,y,.6,2.4,1.7,grey,12,half)
      b.disc(x,y,1.54,1.3,.46,ink,6,half)
    }
  })
}

// A single generated legend plate sits just under the hardware. Its slots
// and toggle shadows stay fixed while the two levers move.
function legends(parent){
  if(typeof document==='undefined')return
  const canvas=document.createElement('canvas')
  canvas.width=1008;canvas.height=1620
  const c=canvas.getContext('2d')
  c.scale(6,6);c.translate(84,135)
  c.fillStyle='#202429';c.fillRect(-84,-135,168,270)
  c.lineWidth=.43;c.strokeStyle='#8a918c'
  c.strokeRect(-81,-132,162,264)
  c.strokeRect(-80,86,160,43)
  const green='#b5ffc9'
  function label(text,x,z,size=4.4,col=green){
    c.textAlign='center';c.fillStyle=col;c.font='bold '+size+'px Menlo,monospace';c.fillText(text,x,z)
  }
  for(const x of [-42,12]){
    const slot=c.createLinearGradient(x-16,0,x+16,0)
    slot.addColorStop(0,'#373c40');slot.addColorStop(.17,'#07090a')
    slot.addColorStop(.82,'#080b0c');slot.addColorStop(1,'#414547')
    c.fillStyle=slot;c.fillRect(x-14,-87,28,161)
    c.strokeRect(x-14,-87,28,161)
    for(let j=0;j<=24;j++){
      const w=j%6===0?6:3
      c.fillStyle=j%6===0?green:'#7b8583'
      c.fillRect(x+16,67-6*j,w,.65)
    }
    label(x<0?'L':'R',x,-95,5)
  }
  for(const [x,z,name] of [[-63,95,'LIGHT'],[-35,95,'PANEL'],[-4,95,'DIM'],[24,95,'AUX'],
    [59,95,'MODE'],[57,-109,'DISPLAY'],[57,-61,'NIGHT'],[57,-12,'BRIGHT'],[57,39,'TRIM']]){
    label(name,x,z)
    label('ON',x,z+6,3.2,'#d1d1c8')
    label('OFF',x,z+29,3.2,'#d1d1c8')
    c.beginPath();c.arc(x,z+16,9,0,tau);c.stroke()
  }
  label('POWER',-14,-116,5,'#c6c7bc')
  label('MAX',-15,-77);label('IDLE',-15,67)
  const map=new T.CanvasTexture(canvas)
  map.colorSpace=T.SRGBColorSpace
  map.anisotropy=8
  const print=new T.Mesh(new T.PlaneGeometry(.168,.27),new T.MeshStandardMaterial({
    map,roughness:.48,metalness:.32,emissiveMap:map,emissive:0xbcffd1,emissiveIntensity:.32}))
  print.name='Throttle • engraved legends'
  print.rotation.x=-half;print.position.y=.00025;print.receiveShadow=true
  parent.add(print)
}

function throttleBase(parts,root){
  const {body:b,metal:m}=parts
  b.pad(0,-21,0,174,39,276,black,4)
  m.pad(0,-2,0,171,3.9,273,edge,1)
  b.pad(0,-34,0,176,4,278,ink,1)
  legends(root)
  for(const x of [-42,12]){
    for(const side of [-1,1]){
      b.pad(x+side*12,1.1,-6,3.3,2,163,ink,.7)
      m.pad(x+side*14,1,-6,1.3,1.65,163,grey,.45)
    }
    // The stems travel between the slot lips. A recessed bed
    // keeps the opening dark even at the fully forward lever angle.
    b.pad(x,.5,-6,21,.45,161,0x090b0c)
    for(const z of [-90,77])b.pad(x,1,z,30,3,5,ink,.9)
  }
  for(const x of [-77,77])for(const z of [-126,-91,83,125]){
    m.disc(x,1,z,3,2,grey,16)
    b.disc(x,2.1,z,1.65,.6,ink,6)
  }
  for(const [x,z,d] of [[-63,111,.23],[-35,111,-.2],[24,111,-.15],[59,111,.19],[57,-93,.22],[57,-45,-.24],[57,4,.23]]){
    m.disc(x,1.8,z,6.8,2.6,alloy,6)
    m.disc(x,4,z,5,3,grey,18)
    b.disc(x,5.8,z,3.4,1.4,ink,16)
    m.disc(x,13,z+d*8,1.8,16,alloy,14,d,0,2.5)
    m.disc(x,21,z+d*16,2.5,2,alloy,14,d,0,2.1)
  }
  for(const [x,z] of [[-4,111],[-15,-105]]){
    m.disc(x,2,z,8,3,grey,24)
    b.disc(x,6,z,6,8,black,20)
    b.disc(x,10,z,5,1.8,edge,20)
  }
  for(const x of [-78,78])for(const y of [-8,-28]){
    m.disc(x,y,137.8,3.2,1.8,grey,14,half)
    b.disc(x,y,138.85,1.35,.6,ink,6,half)
  }
  b.pad(-68,5,50,15,10,24,ink,2)
  b.pad(-68,11,50,17,7,11,slate,1)
  b.pad(57,7,55,19,8,28,black,3)
  b.pad(57,17,55,12,22,5,slate,.9,-.15)
  b.pad(57,28,53,13,6,6,slate,1)
}

export function hotas(parent,second,batch){
  const x=second?0:.378,y=second?-.612:-.433,z=second?-.457:-.36
  const lift=second?72:0
  const base=groupAt(parent,'Stick pedestal',x,y,z)
  const grip=groupAt(base,'Joystick',0,(lift+19)/1000,0)
  const fixed=tooling(base,batch,'Stick pedestal')
  if(second)fixed.body.pad(0,-100,0,121,181,185,black,12)
  stickBase(fixed,lift)
  fixed.finish()
  const handle=tooling(grip,batch,'Grip')
  handle.at(0,-19,0,0,second?-.055:-.49,0,()=>stickArt(handle))
  handle.finish()
  if(second)gauntlet(grip,-.019,.156)
  const deck=groupAt(parent,'Throttle quadrant',-.404,-.423,-.359)
  const consoleArt=tooling(deck,batch,'Console')
  throttleBase(consoleArt,deck)
  consoleArt.finish()
  const lever=groupAt(deck,'Dual throttle',0,0,0)
  const caps=tooling(lever,batch,'Levers')
  throttleArt(caps)
  caps.finish()
  return (state,dt)=>{
    const ease=(a,b)=>T.MathUtils.damp(a,b,13,dt)
    const roll=state.flight?state.stickRoll||0:0
    const pitch=state.flight?state.stickPitch||0:0
    grip.rotation.z=ease(grip.rotation.z,.137*roll)
    grip.rotation.x=ease(grip.rotation.x,.155*pitch)
    // Both handles share the game's single power input, even during a dive.
    const demand=state.flight?-.055-.38*state.power+.34*state.brake:0
    lever.rotation.x=ease(lever.rotation.x,demand)
  }
}
