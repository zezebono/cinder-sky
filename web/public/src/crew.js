// Cinder Sky, seated view. All of the close-up art is in the eye's local frame.
// Static pieces share batches, with separate transforms for the two handgrips.
import * as T from 'three'
import {hotas} from './hotas.js'

const {PI,sin,cos,pow,abs,exp}=Math, tau=2*PI
const dark=0x14171a, rubber=0x212329, basalt=0x31363a, steel=0x747e82, edge=0xa3a9a7
const ivory=0xc7c1ac, amber=0xe69234, vermilion=0xaf3b24
const palette=new Map()
function tint(hex){
  if(!palette.has(hex))palette.set(hex,new T.Color(hex))
  return palette.get(hex)
}

function batch(parent,name,roughness,metalness,map=null,frame=null){
  const pos=[],norm=[],uv=[],rgb=[],index=[]
  function vertex(x,y,z,nx,ny,nz,hex,gain=1){
    const c=tint(hex)
    pos.push(x,y,z)
    norm.push(nx,ny,nz)
    rgb.push(c.r*gain,c.g*gain,c.b*gain)
  }
  function append(g,hex){
    if(frame)g.applyMatrix4(frame)
    const p=g.attributes.position,n=g.attributes.normal,base=pos.length/3
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
      const ny=n.getY(i)
      const ao=.78+.19*ny+.036*sin(689*x+561*y-228*z)
      vertex(x,y,z,n.getX(i),ny,n.getZ(i),hex,ao)
    }
    if(g.index)for(const j of g.index.array)index.push(base+j)
    else for(let j=0;j<p.count;j++)index.push(base+j)
    g.dispose()
  }
  // A rounded edge is essential on the parts directly in front of the eye.
  function pad(x,y,z,w,h,d,hex,r=0,rx=0,ry=0,rz=0){
    let g
    if(r>0){
      g=new T.BoxGeometry(1,1,1,3,3,3)
      r=Math.min(r,w*.49,h*.49,d*.49)
      const p=g.attributes.position,n=g.attributes.normal
      for(let i=0;i<p.count;i++){
        const a=p.getX(i),b=p.getY(i),c=p.getZ(i)
        const u=abs(a)<.4?0:Math.sign(a),v=abs(b)<.4?0:Math.sign(b),t=abs(c)<.4?0:Math.sign(c)
        const l=1/Math.hypot(u,v,t)
        p.setXYZ(i,Math.sign(a)*(w/2-r)+r*u*l,Math.sign(b)*(h/2-r)+r*v*l,Math.sign(c)*(d/2-r)+r*t*l)
        n.setXYZ(i,u*l,v*l,t*l)
      }
    }else g=new T.BoxGeometry(w,h,d)
    if(rx)g.rotateX(rx)
    if(ry)g.rotateY(ry)
    if(rz)g.rotateZ(rz)
    append(g.translate(x,y,z),hex)
  }
  function disc(x,y,z,r,h,hex,sides=12,rx=0,rz=0,top=r){
    const g=new T.CylinderGeometry(top,r,h,sides)
    if(rx)g.rotateX(rx)
    if(rz)g.rotateZ(rz)
    append(g.translate(x,y,z),hex)
  }
  function cord(points,r,hex,count=12){
    const curve=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)))
    append(new T.TubeGeometry(curve,count,r,6,false),hex)
  }
  // Surface grids use smooth point normals. UV bounds are in atlas pixels,
  // with the bottom left corner at u=v=0 in the parametric surface.
  function grid(cols,rows,point,hex,rect,shade){
    const base=pos.length/3
    for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
      const u=i/cols,v=j/rows,h=.0004
      const p=point(u,v)
      const a=new T.Vector3(...point(u+h,v)).sub(new T.Vector3(...point(u-h,v)))
      const b=new T.Vector3(...point(u,v+h)).sub(new T.Vector3(...point(u,v-h)))
      const n=a.cross(b).normalize()
      const ao=shade?shade(u,v,n):.78+.19*n.y
      vertex(...p,n.x,n.y,n.z,hex,ao)
      if(rect)uv.push((rect[0]+rect[2]*u)/1024,1-(rect[1]+rect[3]*(1-v))/1024)
      if(i<cols&&j<rows){
        const q=base+j*(cols+1)+i
        index.push(q,q+1,q+cols+1,q+1,q+cols+2,q+cols+1)
      }
    }
  }
  function finish(){
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
    g.setAttribute('normal',new T.Float32BufferAttribute(norm,3))
    g.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
    if(uv.length)g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
    g.setIndex(index)
    const mesh=new T.Mesh(g,new T.MeshStandardMaterial({name,vertexColors:true,map,roughness,metalness}))
    mesh.name=name
    mesh.castShadow=mesh.receiveShadow=true
    parent.add(mesh)
  }
  return {pad,disc,cord,grid,append,finish}
}

// One bespoke print sheet: engraved legends, a folded island chart, an
// embroidered flight patch and a ripstop swatch. All pixels are generated here.
function sheet(second){
  if(typeof document==='undefined')return null
  const paper=document.createElement('canvas')
  paper.width=paper.height=1024
  const ctx=paper.getContext('2d')
  function block(x,y,w,h,color){ctx.fillStyle=color;ctx.fillRect(x,y,w,h)}
  function line(path,color,width=1){
    ctx.beginPath();ctx.moveTo(...path[0])
    for(const p of path.slice(1))ctx.lineTo(...p)
    ctx.lineWidth=width;ctx.strokeStyle=color;ctx.stroke()
  }
  function text(label,x,y,size,color='#c1c4b9'){
    ctx.fillStyle=color;ctx.font='600 '+size+'px Menlo,monospace'
    ctx.textAlign='center';ctx.fillText(label,x,y)
  }
  const legends=second?
    [['СВЯЗЬ','ЗВУК','ФОНАРЬ','ВОЗДУХ','ШКАЛА','СВЕТ'],['СВЕТ','ПАНЕЛЬ','ЧАСЫ','ТОН','ЯРК','ЦВЕТ']]:
    [['INTERCOM','VOLUME','CANOPY','VENT','TRIM','LIGHT'],['FLOOD','PANEL','CLOCK','AUX','BRT','DIM']]
  block(0,0,1024,1024,'#17191b')
  for(let j=0;j<2;j++){
    const x=j*256
    for(let k=0;k<6;k++){
      const y=10+k*168
      block(x+4,y,248,162,second?(k%2?'#2a4c60':'#416579'):k%2?'#292d2f':'#33383a')
      block(x+5,y,246,1,'#7c8586')
      block(x+6,y+160,244,1,'#111617')
      line([[x+22,y+39],[x+22,y+22],[x+71,y+22]],'#acaea2',1.4)
      line([[x+186,y+22],[x+235,y+22],[x+235,y+39]],'#acaea2',1.4)
      text(legends[j][k],x+128,y+27,16)
      for(let f=0;f<3;f++){
        const u=x+49+79*f,v=y+82
        const radial=ctx.createRadialGradient(u,v,2,u,v,38)
        radial.addColorStop(0,'#020609');radial.addColorStop(1,'#04070b00')
        block(u-38,v-38,76,76,radial)
        for(let a=-8;a<=8;a++){
          const s=.29*a,dx=sin(s),dy=-cos(s)
          line([[u+30*dx,v+30*dy],[u+(a%4?33:36)*dx,v+(a%4?33:36)*dy]],'#afb0a7',a%4?1:2)
        }
        text((second?['Л','ОБЩ','П']:['L','MAIN','R'])[f],u,y+143,13)
      }
    }
  }
  // A hand-painted coastal sketch; it has no geographic or navigation data.
  block(512,0,512,440,'#d7d3b9')
  block(528,55,480,350,'#8dacae')
  for(const [x,y,r] of [[592,148,68],[831,249,109],[910,129,33],[671,328,35]]){
    for(let f=0;f<4;f++){
      const shape=[]
      for(let i=0;i<=63;i++){
        const a=tau*i/63
        const h=(.86+.18*sin(5*a+3)+.09*sin(17*a)+.18*cos(3*a))*(1-.2*f)
        shape.push([x+cos(a)*r*h*1.18,y+sin(a)*r*h])
      }
      line(shape,'#63756a',1.25)
      ctx.fillStyle=['#cec69b','#a3ad80','#939873','#b3a57f'][f]
      ctx.fill()
    }
  }
  for(let k=0;k<12;k++){
    block(528+k*42,55,.8,350,'#35464682');block(528,55+k*31,480,.8,'#35464682')
  }
  line([[622,298],[706,215],[892,176],[959,102]],'#885c44',3)
  block(528,16,480,32,'#36454a')
  text('CINDER SKY /   ISLANDS         07',766,40,21,'#ddd8b9')
  text('SOUTHERN COAST                    SHEET B',766,427,16,'#465150')
  block(765,55,3,350,'#1d34242c');block(769,55,2,350,'#fff9cf90')
  block(512,448,512,176,'#252e2b')
  text('R A I N L I N E',768,520,43)
  text(second?'57     /     NORTH':'22     /     SOUTH',768,581,31,'#bda678')
  for(let i=0;i<27;i++)for(const y of [462,608])block(530+18*i,y,10,2,'#b5a882')
  block(512,630,512,394,'#e2e1da')
  for(let k=0;k<512;k++){
    block(512+k,630,1,394,k%16?'#20242510':'#10111226')
    if(k<394)block(512,630+k,512,1,k%16?'#2024250b':'#2b303228')
  }
  const pixels=ctx.getImageData(0,0,1024,1024)
  let seed=57
  for(let i=0;i<pixels.data.length;i+=4){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0
    const t=((seed>>>24)/255-.5)*(i>630*4096?28:10)
    for(let k=0;k<3;k++)pixels.data[i+k]+=t
  }
  ctx.putImageData(pixels,0,0)
  const texture=new T.CanvasTexture(paper)
  texture.colorSpace=T.SRGBColorSpace
  texture.anisotropy=8
  return texture
}

function seat(side,second,cloth,metal,print){
  const suit=second?0x384855:0x72765a
  const seam=second?0x323d47:0x4b513e
  const piping=second?0x798485:0x9c9c7c
  const belt=second?0x303940:0x363b30
  const s=side
  cloth.pad(s*.252,-.591,-.076,.067,.194,.5,basalt,.032)
  cloth.pad(s*.279,-.501,-.072,.035,.044,.394,rubber,.013)
  metal.pad(s*.29,-.52,-.152,.027,.073,.212,steel,.007)
  cloth.pad(s*.135,-.7,-.118,.269,.126,.536,0x222827,.043)
  cloth.pad(s*.163,-.715,-.479,.163,.39,.16,seam,.063,.101)
  // Irregular folds gather at the bent knee. The darker crotch and outer
  // seat edges stay shaded even if the sky is very bright.
  const fold=(p)=>exp(-p*p)
  function leg(a,t,lift=0){
    const cap=Math.sqrt(Math.max(.003,1-pow(Math.max(0,(t-.799)/.2),2)))
    const sa=sin(a),ca=cos(a),wave=.019*sin(3*a+.75*s)+.016*sa*s
    const f=t+wave,scrunch=.085*fold((f-.542)/.025)-.079*fold((f-.573)/.018)
        +.054*fold((t-.677+.018*sin(4*a))/.018)-.078*fold((t-.703-.014*sa)/.016)
        +.034*sin(35*t+5*sa)*sin(19*t+1.2)*sin(8*a+s*.19)
    const roll=1+scrunch+.011*sin(24*a+16*t)
    const x=s*(.109+.059*t)
    const y=-.596+.045*t+.007*sin(4*t)+.005*s
    return [x+sa*((.12-.022*t)*cap*roll+lift),
      y+ca*((.134-.032*t)*cap*roll+lift),.045-.58*t]
  }
  print.grid(58,80,(u,v)=>leg(tau*(u-.5),v*.997),suit,[515,635,503,382],
    (u,v,n)=>(.53+.38*n.y)*(.46+.54*v)*(.72+.28*abs(sin(u*7+.7)))*(.87+.13*sin(17*u+23*v)))
  const track=(fn,count=20)=>Array.from({length:count+1},(_,i)=>fn(i/count))
  for(const a of [-.95,.98]){
    cloth.cord(track(v=>leg(a,v*.92,.0018),34),.0024,seam,40)
    cloth.cord(track(v=>leg(a+.034,v*.92,.0022),34),.0008,piping,40)
  }
  for(const t of [.21,.586]){
    const strap=(u,v)=>leg((u-.5)*3.92,t+.052*v,.006)
    cloth.grid(42,5,strap,belt)
    for(const h of [.072,.94])cloth.cord(track(k=>strap(k,h),32),.00085,piping,32)
    const [x,y,z]=leg(s*.381,t+.026,.011)
    metal.pad(x,y,z,.048,.011,.041,steel,.004,0,0,-s*.38)
    cloth.pad(x,y+.004,z,.038,.011,.031,belt,.003,0,0,-s*.38)
  }
  const pocket=(u,v,h)=>leg((u-.5)*1.47+s*.073,.269+.285*v,h)
  cloth.grid(22,17,(u,v)=>pocket(u,v,.007),seam)
  for(const f of [0,1]){
    cloth.cord(track(k=>pocket(f,k,.008)),.00135,piping,26)
    cloth.cord(track(k=>pocket(k,f,.008)),.00135,piping,26)
  }
  if(s<0){
    print.grid(20,18,(u,v)=>pocket(.052+u*.896,.073+.849*v,.012),0xe1dfd4,[514,2,508,435])
    for(const v of [.083,.91]){
      cloth.grid(18,2,(x,y)=>pocket(x,v+.04*y,.014),belt)
    }
  }else{
    print.grid(20,8,(u,v)=>pocket(.097+u*.806,.548+v*.35,.013),0xeeeeea,[515,449,506,174])
    for(let i=0;i<2;i++)cloth.cord(track(k=>pocket(k,.465+i*.046,.009)),.0021,belt,22)
    const [x,y,z]=pocket(.73,.465,.016)
    metal.pad(x,y,z,.014,.008,.031,steel,.002,0,0,-.31)
    metal.pad(x+.001,y+.003,z+.012,.009,.006,.023,basalt,.002,.33,0,-.35)
  }
  const knee=(u,v,h)=>leg((u-.5)*2.03,.74+.172*v+.03*sin(PI*u),
    h+.0034*pow(sin(PI*u)*sin(PI*v),2)+.0015*fold((v-.21-.071*sin(6*u))/.087))
  cloth.grid(30,16,(u,v)=>knee(u,v,.002),suit)
  for(const y of [.006,.97])cloth.cord(track(k=>knee(k,y,.003)),.0017,seam,30)
  for(const x of [.01,.99])cloth.cord(track(k=>knee(x,k,.003)),.0017,seam,22)
  for(let i=0;i<18;i++){
    const f=i/18
    cloth.cord([knee(f,.04,.003),knee(f+.03,.04,.003)],.00059,piping,2)
  }
  for(let i=0;i<3;i++){
    const band=(u,v)=>knee(.31+.38*u,.574+.084*i+.029*v,.003)
    cloth.grid(16,1,band,seam)
  }
}

function consoleSide(s,second,metal,trim,print){
  const x=.423*s,y=-.457
  const caseColor=second?0x527e99:basalt
  metal.pad(x,-.664,-.19,.219,.394,.65,dark,.01)
  metal.pad(x,y-.012,-.19,.212,.022,.65,caseColor,.006)
  metal.pad(s*.452,-.592,-.566,.179,.251,.139,dark,.009)
  metal.pad(s*.479,-.46,-.558,.119,.025,.135,caseColor,.007,.46)
  for(const dx of [-.036,.036])for(const dz of [-.044,.044]){
    metal.disc(s*.479+dx,-.447-.445*dz,-.552+.895*dz,.004,.003,edge,10,.46)
  }
  for(let i=0;i<3;i++){
    const dx=(i-1)*.028
    trim.pad(s*.479+dx,-.445,-.551,.024,.009,.053,dark,.003,.46)
    trim.pad(s*.479+dx,-.437,-.547,.019,.013,.034,i===0?basalt:i===1&&s<0?vermilion:rubber,.004,.55)
    metal.pad(s*.479+dx,-.427,-.552,.012,.001,.004,i===1?ivory:steel,0,.55)
  }
  print.grid(1,1,(u,v)=>[x+(u-.5)*.186,y,.117-.626*v],0xffffff,[s<0?3:259,4,250,1016])
  for(const t of [-1,1]){
    metal.pad(x+t*.099,y-.001,-.196,.012,.008,.63,steel,.003)
    metal.pad(x+t*.095,y+.003,-.196,.005,.004,.63,basalt)
  }
  trim.cord([[s*.534,-.397,-.612],[s*.53,-.402,-.55],[s*.529,-.396,-.32],
    [s*.534,-.408,-.07],[s*.536,-.393,.082]],.008,rubber,24)
  // Short flexible loom along the outer sill, with a ribbed cuff.
  const end=s<0?-.503:-.521
  metal.pad(s*.525,-.389,end,.049,.089,.062,caseColor,.007)
  metal.pad(s*.519,-.39,end+.033,.04,.074,.006,basalt,.002)
  for(let i=0;i<5;i++){
    const z=end+.039+i*.005
    metal.disc(s*.516,-.367,z,.016,.0044,i%2?dark:steel,16,PI/2)
  }
  const arc=[0,1,2,3,4,5].map(k=>[s*(.516-.009*sin(k)), -.367-.034*k/5+.014*sin(PI*k/5),end+.063+.031*k])
  trim.cord(arc,.0115,rubber,26)
  const coil=Array.from({length:92},(_,k)=>{
    const t=k/91
    return [s*(.516-.009*sin(t*5))+.012*cos(t*24*PI),-.367-.034*t+.014*sin(PI*t)+.012*sin(t*24*PI),end+.063+.155*t]
  })
  trim.cord(coil,.0028,basalt,104)
  for(let i=0;i<3;i++)metal.disc(s*.525,-.4,end+.218+.005*i,.014,.004,i===1?edge:basalt,14,PI/2)
  for(let k=0;k<6;k++){
    const z=-.461+.1035*k
    for(const a of [-1,1]){
      metal.disc(x+a*.084,y+.001,z-.041,.0043,.003,steel,8)
      metal.pad(x+a*.084,y+.003,z-.041,.0016,.001,.006,dark)
    }
    metal.pad(x,y+.001,z+.05,.186,.002,.003,rubber)
    for(let j=-1;j<=1;j++){
      const h=x+j*.059
      if(s<0&&k<3)continue
      if(s>0&&!second&&k<=2&&j!==s)continue
      if((k+j+3+s)%3===0){
        trim.disc(h,y+.003,z,.021,.006,dark,18)
        metal.disc(h,y+.013,z,.017,.017,caseColor,12,0,0,.014)
        trim.disc(h,y+.024,z,.014,.006,rubber,16)
        const a=1.72*(k+j)
        metal.pad(h+.006*sin(a),y+.027,z+.006*cos(a),.002,.001,.013,ivory,0,0,a)
      }else if((k+j+3+s)%3===1){
        trim.pad(h,y+.003,z,.033,.006,.042,dark,.002)
        trim.pad(h,y+.009,z,.028,.013,.035,(k===1&&s===1)?amber:basalt,.003,.18*s)
        metal.pad(h,y+.017,z-.009,.019,.002,.003,ivory)
        for(const side of [-1,1])metal.pad(h+side*.019,y+.007,z,.002,.015,.046,steel)
      }else{
        trim.disc(h,y+.002,z,.013,.004,dark,10)
        metal.disc(h,y+.006,z,.0095,.005,steel,6)
        metal.disc(h,y+.015,z+.003,.003,.018,edge,8,.33)
        trim.disc(h,y+.026,z+.007,.005,.011,k===2?amber:ivory,10,.33)
      }
    }
  }
}

export function crew(parent,second){
  const trim=batch(parent,'Crew • shades and seals',.68,.09)
  const metal=batch(parent,'Crew • console hardware',.394,.5)
  const cloth=batch(parent,'Crew • seams and harness',.85,.02)
  const print=batch(parent,'Crew • textile and engraving',.765,.035,sheet(second))
  // Footwell returns in deep shadow behind the lower shelf.
  trim.pad(0,-.813,-.695,.97,.295,.069,0x101315,.012)
  for(let i=0;i<8;i++)trim.pad(0,-.691-i*.017,-.654,.193,.009,.022,rubber,.003,-.31)
  for(const side of [-1,1]){
    trim.pad(side*.258,-.774,-.621,.095,.22,.098,dark,.016)
    seat(side,second,cloth,metal,print)
    consoleSide(side,second,metal,trim,print)
  }
  const advance=hotas(parent,second,batch)
  for(const b of [trim,metal,cloth,print])b.finish()
  return advance
}
