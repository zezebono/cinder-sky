// The dashboard is drawn in local artwork units. All stationary parts share
// a single transform and one indexed mesh for each kind of finish.
import * as T from 'three'
import {attribute} from 'three/tsl'
import {deckFinish} from './patina.js'

let grain
function powder(){
  if(grain)return grain
  let seed=94302
  const size=192,bytes=new Uint8Array(size*size*4)
  for(let i=0;i<bytes.length;i+=4){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0
    const v=seed>>>24
    const n=(v<3?137:v>252?255:189+(v>>2))
    bytes.set([n,n,n,255],i)
  }
  grain=new T.DataTexture(bytes,size,size)
  grain.wrapS=grain.wrapT=T.RepeatWrapping
  grain.magFilter=T.LinearFilter
  grain.minFilter=T.LinearMipmapLinearFilter
  grain.generateMipmaps=true
  grain.needsUpdate=true
  return grain
}

function batch(group,name,material){
  const p=[],n=[],c=[],uv=[],uv1=[],faces=[]
  function vertex(point,normal,tint,u,v,contact){
    p.push(...point);n.push(...normal);c.push(...tint)
    uv.push(u,v)
    if(contact)uv1.push(...contact)
    return p.length/3-1
  }
  function quad(i,j,k,l){faces.push(i,j,k);if(l!==i)faces.push(i,k,l)}
  function finish(){
    const g=new T.BufferGeometry()
    for(const [label,values,size] of [['position',p,3],['normal',n,3],['color',c,3],['uv',uv,2]]){
      g.setAttribute(label,new T.Float32BufferAttribute(values,size))
    }
    if(uv1.length)g.setAttribute('uv1',new T.Float32BufferAttribute(uv1,2))
    g.setIndex(faces)
    const m=new T.Mesh(g,material)
    m.name=name
    m.receiveShadow=!material.isMeshBasicMaterial
    m.castShadow=m.receiveShadow&&!material.alphaTest
    group.add(m)
  }
  return {vertex,quad,finish}
}

// One atlas for the engraved legends and markings, including small dials.
function printSheet(){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=1024
  const ctx=canvas.getContext('2d'),glyphs=new Map()
  ctx.textAlign='center';ctx.textBaseline='middle'
  ctx.fillStyle='#fff';ctx.font='bold 31px Helvetica Neue, Helvetica, Arial, sans-serif'
  let x=0,y=0
  function tile(str){
    if(!glyphs.has(str)){
      const w=Math.ceil(ctx.measureText(str).width)+6,h=38
      if(x+w+8>1024){x=0;y+=h+6}
      ctx.fillText(str,x+w/2,y+h/2+1)
      glyphs.set(str,[x/1024,1-(y+h)/1024,(x+w)/1024,1-y/1024,w/h])
      x+=w+8
    }
    return glyphs.get(str)
  }
  const map=new T.CanvasTexture(canvas)
  map.anisotropy=4
  return {tile,map}
}

export function deck(parent,second,surface){
  const group=new T.Group()
  group.name=second?'Cinder Sky • panoramic deck':'Cinder Sky • graphite deck'
  group.position.set(0,-.45,-.662)
  group.rotation.x=-.17
  group.scale.setScalar(.001)
  parent.add(group)
  const atlas=printSheet()
  const finish=second?deckFinish():null
  function lit(roughness,metalness,relief,contact=false){
    const m=new T.MeshStandardMaterial({vertexColors:true,map:powder(),roughness,metalness})
    if(finish){
      m.bumpMap=m.roughnessMap=finish.grain
      m.roughness=Math.min(1,roughness*1.21)
      m.bumpScale=relief
      if(contact)m.aoMap=finish.contact
    }
    return m
  }
  const housing=batch(group,'Powder coat',lit(.58,.29,.000052,true))
  const shell=batch(group,'Moulded rubber',lit(.81,.067,.000033))
  const hardware=batch(group,'Machined rims',lit(.37,.58,.000019))
  // The numbered cap faces and indicators share a draw call. Reserve a
  // vertex channel for the backlight fraction, so only the lamps stay bright.
  function lenses(){
    if(!second)return new T.MeshBasicMaterial({vertexColors:true})
    const material=new T.MeshStandardNodeMaterial({roughness:.57,metalness:.11})
    const tint=attribute('color','vec3'), power=attribute('uv','vec2').x
    material.colorNode=tint.mul(power.oneMinus())
    material.emissiveNode=tint.mul(power)
    return material
  }
  const lights=batch(group,'Indicator lenses',lenses())
  const print=batch(group,'Engraved legends',new T.MeshBasicMaterial({
    map:atlas.map,alphaTest:.24,vertexColors:true
  }))

  const colors=new Map()
  const blk=0x0c1013,rubber=0x181d20,steel=0x6a777c,alum=0xb0b5b1
  const iron=0x323c42,slate=0x424f55,grey=0x58626a,ivory=0xc8c6ae
  const paint=second?0x579bb9:0x32393c,shelf=second?0x477e9f:0x242b2f
  const marks=second?0xc2cbd4:0xb6c1bd
  const graphite=0x353e51, keyGrey=0x737d8d, pearl=0xbfcbd7, well=0x0c111c
  const ceramic=0xbecfd3
  const warm=0xe99637,orange=0xa34923,lime=0x89efa4
  function shade(hex,k){
    if(!colors.has(hex))colors.set(hex,new T.Color(hex).toArray())
    const col=colors.get(hex)
    return [col[0]*k,col[1]*k,col[2]*k]
  }

  // Tilt the left and right pods independently towards the pilot.
  let axis=0,off=0,angle=0,ca=1,sa=0
  function pod(x=0,a=0,d=0){axis=x;angle=a;ca=Math.cos(a);sa=Math.sin(a);off=d}
  function pos(x,y,z){return [axis+ca*(x-axis)+sa*z,y,off+ca*z-sa*(x-axis)]}
  function vertex(dst,x,y,z,nx,ny,nz,color,k=1,u,v){
    const f=Math.min(1,Math.max(.47,.84+y*.00084))
    return dst.vertex(pos(x,y,z),[nx*ca+nz*sa,ny,-nx*sa+nz*ca],
      shade(color,dst===lights||dst===print?1:k*f),u??(x+.34*z)/89,v??(y-.27*z)/89,
      finish&&dst===housing?finish.uv(x,y,z):null)
  }
  function label(x,y,z,str,height=6,color=marks,limit=90,icon){
    const ratio=atlas.tile(str)[4]
    const [u,v,U,V]=atlas.tile(icon??str)
    const a=Math.min(height*ratio,limit)*.5,b=height*.5
    const i=vertex(print,x-a,y-b,z,0,0,1,color,1,u,v)
    vertex(print,x+a,y-b,z,0,0,1,color,1,U,v)
    vertex(print,x+a,y+b,z,0,0,1,color,1,U,V)
    vertex(print,x-a,y+b,z,0,0,1,color,1,u,V)
    print.quad(i,i+1,i+2,i+3)
  }
  // XY tick marks, driver slots and tiny inset index lines.
  function bar(dst,x,y,z,w,h,color,a=0,backlight=1){
    const dx=Math.cos(a)*w*.5,dy=Math.sin(a)*w*.5
    const ex=-Math.sin(a)*h*.5,ey=Math.cos(a)*h*.5
    const light=second&&dst===lights?backlight:undefined
    const i=vertex(dst,x-dx-ex,y-dy-ey,z,0,0,1,color,1,light)
    vertex(dst,x+dx-ex,y+dy-ey,z,0,0,1,color,1,light)
    vertex(dst,x+dx+ex,y+dy+ey,z,0,0,1,color,1,light)
    vertex(dst,x-dx+ex,y-dy+ey,z,0,0,1,color,1,light)
    dst.quad(i,i+1,i+2,i+3)
  }
  // Perimeter cross section [inset, elevation, outward normal, forward
  // normal, linear brightness]. Share each corner with its straight edge.
  function shape(dst,x,y,w,h,r,color,profile,cap=true,steps=2){
    const round=w===h&&r===w*.5
    const count=round?steps*4:(steps+1)*4
    let first
    for(const [j,[inset,z,radial,front,tint]] of profile.entries()){
      for(let i=0;i<count;i++){
        const corner=Math.floor(i/(steps+1))
        const a=(round?i/steps:corner+i%(steps+1)/steps)*Math.PI*.5
        const nx=Math.cos(a),ny=Math.sin(a)
        const R=Math.max(.075,r-inset)
        const X=x+(corner===1||corner===2?-1:1)*(w/2-r)+nx*R
        const Y=y+(corner>1?-1:1)*(h/2-r)+ny*R
        const idx=vertex(dst,X,Y,z,nx*radial,ny*radial,front,color,tint)
        if(i===0)first=idx
      }
      if(j)for(let i=0;i<count;i++){
        const u=first+i,v=first+(i+1)%count
        dst.quad(u-count,v-count,v,u)
      }
    }
    if(cap)for(let i=2;i<count;i++)dst.quad(first,first+i-1,first+i,first)
  }
  function plate(dst,x,y,z,w,h,depth,r,color,b=.9,steps=2){
    const v=z+depth
    b=Math.min(r*.85,depth*.8,b)
    shape(dst,x,y,w,h,r,color,[
      [0,z,1,0,.41],[0,v-b,1,0,.87],[b*.32,v-b*.24,.66,.75,1.31],[b,v,0,1,1]
    ],true,steps)
  }
  function rail(x,y,z,w,h,r,t,d,color){
    const b=Math.min(1.6,t*.23)
    shape(housing,x,y,w,h,r,color,[
      [0,z,1,0,.47],[0,z+d-b,1,0,.84],[b,z+d,0,1,1.13],
      [t-b,z+d,0,1,.96],[t,z+d-b,-1,0,.55],[t,z,-1,0,.21]
    ],false,3)
  }
  function screw(x,y,z,r=2.7){
    finish?.seat(x,y,r,.5)
    const a=Math.sin(x*43+y)*2.47
    shape(hardware,x,y,r*2,r*2,r,steel,[
      [0,z,0,1,.16],[r*.18,z+.35,.66,.75,.76],[r*.31,z+.72,0,1,1.6]
    ],true,3)
    bar(shell,x,y,z+.78,r*1.15,.62,blk,a)
    bar(shell,x,y,z+.8,r*.82,.59,blk,a+Math.PI*.5)
  }
  function four(x,y,z,w,h,r=2.7){
    for(const u of [-1,1])for(const v of [-1,1])screw(x+u*w/2,y+v*h/2,z,r)
  }
  function dial(x,y,z,r,setting=0,color=rubber){
    finish?.seat(x,y,r+1,.78)
    const d=2*r
    plate(hardware,x,y,z,d+3,d+3,2.1,r+1.5,steel,1,6)
    shape(housing,x,y,d,d,r,color,[
      [0,z+1,1,0,.45],[0,z+r,1,0,.94],[r*.12,z+r+1,0,1,1.6],
      [r*.29,z+r+1,0,1,.79],[r*.34,z+r+.42,0,1,1.32]
    ],true,6)
    for(let k=0;k<16;k++){
      const a=k*Math.PI/8,C=Math.cos(a),S=Math.sin(a)
      bar(hardware,x+C*r*.854,y+S*r*.854,z+r+1.15,r*.205,.83,k%4?slate:alum,a)
      if(k>1&&k<15){
        const b=(k-8)*.39+Math.PI/2
        bar(housing,x+Math.cos(b)*(r+4.85),y+Math.sin(b)*(r+4.85),z+.18,k%3?1.9:3.7,1.03,marks,b)
      }
    }
    bar(hardware,x+Math.cos(setting)*r*.48,y+Math.sin(setting)*r*.48,z+r+1.21,r*.94,2.3,ivory,setting)
  }
  function lamp(x,y,z,color,w=9){
    plate(shell,x,y,z,w+3,6.7,1.8,1.6,blk,.55,1)
    bar(lights,x,y,z+2,w,3.7,color)
    bar(lights,x,y+.82,z+2.08,w*.85,.58,0xffefcd)
  }
  function key(x,y,z,w,h,color,str){
    plate(shell,x,y,z,w+2,h+2,1.73,2.2,blk,.6,1)
    plate(housing,x,y,z+1.5,w,h,3.8,1.9,color,1.25,1)
    if(str){
      // Keep the extents of each engraved tile, including the narrow
      // side keys, and print a quiet inward-facing index on the bezel.
      const index=second&&z===21?(Math.abs(x)>305?(x<0?'›':'‹'):y>0?'Y':'Λ'):null
      const ink=index?0x9ba69f:color===ivory||color===ceramic?0x19252b:marks
      label(x,y,z+5.45,str,Math.min(6.5,h*.75),ink,w-2,index)
    }
  }
  function screen(role,x,y,w,h,sideCount,topCount,small=false){
    const rim=small?8:23,W=w+rim*2,H=h+rim*2
    finish?.recess(x,y,W,H)
    const keyTone=second?0x232a30:ivory
    plate(shell,x,y,0,W+5,H+5,9,9,blk,2)
    rail(x,y,7,W,H,rim+4,rim,14,second?0x141d26:0x282f33)
    rail(x,y,10,w+8,h+8,7,4,5.3,blk)
    function lcd(id,X,width,paintWidth=width){
      const glass=surface(id,width,h,paintWidth)
      glass.position.set(...pos(X,y,13.75))
      glass.rotation.y=angle
      group.add(glass)
    }
    if(role==='panorama'){
      // Retain the full extent of both paintings behind the shared rim.
      // The two banks of switches sit between the panes, not over the pixels.
      const bridge=25
      lcd('left',-(w+bridge)/4,(w-bridge)/2,w/2)
      lcd('right',(w+bridge)/4,(w-bridge)/2,w/2)
      plate(shell,0,y,11,bridge+.8,h+3,9,3,blk,1.1)
      plate(housing,0,y,19,bridge-2,h-1,3,2,0x19232c,.7)
      bar(hardware,0,y,22.1,.73,h-6,grey)
      for(const sign of [-1,1])for(let i=0;i<12;i++){
        const cx=sign*6,cy=y+(i-5.5)*17.55
        key(cx,cy,22.2,8.7,13.5,rubber,'')
        for(const d of [-1,1])bar(lights,cx,cy+d*1.5,27.72,4.1,1.22,0x98aca7,-sign*d*.77,.22)
      }
    }else lcd(role,x,w)
    if(small)return
    four(x,y,21.2,W-12,H-12,3.3)
    // A few broken glints on the outer edges, where the finish has rubbed
    // through. Use very short, low-contrast segments instead of a bright rim.
    for(let j=0;j<32;j++){
      const s=j%2?1:-1, t=.414*Math.sin(27.55*j+1.8)
      const span=.82+4.1*Math.pow(Math.sin(1.171*j),4)
      const tint=j%7?grey:steel
      bar(hardware,x+t*W,y+s*(H*.5-2.3),21.14,span,.62,tint)
      bar(hardware,x+s*(W*.5-2.3),y+t*H,21.14,.56,span*.86,tint)
    }
    const rows=['A','B','C','D','E','F','G','H','I','J']
    for(const s of [-1,1]){
      for(let k=0;k<sideCount;k++){
        const v=y+(k-(sideCount-1)*.5)*(h-15)/sideCount
        const X=x+s*(w*.5+12.7)
        key(X,v,21,10.8,13.3,keyTone,second?String(k+1):'')
        if(!second)bar(shell,X,v+3.7,26.48,6,.95,grey)
      }
      for(let k=0;k<topCount;k++){
        const X=x+(k-(topCount-1)*.5)*(w-14)/topCount,v=y+s*(h*.5+12.7)
        key(X,v,21,13.1,10.3,keyTone,second?rows[k%10]:String(k+1))
      }
    }
    for(const s of [-1,1]){
      const X=x+s*(w/2+9.6)
      dial(X,y-h/2-9.7,21.2,6,1.13+s*.67,grey)
      if(s>0)lamp(X,y+h/2+9.3,21.2,lime,6)
      else label(X,y+h/2+9.3,21.5,'BRT',5.3,ivory,14)
    }
  }

  // Full-depth recess behind the displays. The central bridge projects
  // farther toward the glass than either of the little side overhangs.
  if(!second){
    plate(housing,0,-35,-22,274,510,23,13,paint,3.4)
    screen('center',0,-42,205,183,5,5)
    screen('lower',0,-225,144,72,4,5)

    // Graphite keyboard bridge. Split the moulding into the front surround,
    // dark sockets and satin concave keytops so the highlights move separately.
    function cap(x,y,w,h,text,size=6.1,tone=keyGrey){
      plate(shell,x,y,14,w+3,h+3,1.4,2.2,well,.65,2)
      shape(housing,x,y,w,h,2.1,tone,[
        [0,15,1,0,.3],[.16,18.2,1,0,.65],[.52,19,.71,.71,1.36],
        [1.06,19.31,.21,.98,1.16],[1.86,19.12,0,1,.85]
      ])
      label(x,y,19.44,text,size,pearl,w-1.7)
    }
    function wheel(s,y){
      const x=111*s
      plate(shell,x,y,14,18,37,1.8,3,well)
      // Serrations follow a cylinder, including the roll-off at both ends.
      for(let k=-8;k<=8;k++){
        const a=k*.132,d=Math.cos(a)
        const Y=y+Math.sin(a)*18,Z=12.9+11*d
        bar(shell,x,Y,Z,12.6,d*2.46,0x323b4e)
        bar(hardware,x,Y+.42*d,Z+.1,12.3,.88*d,0x828da1)
      }
      label(x,y+21,14.43,'+',6,marks)
      label(x,y-21,14.43,'−',6,marks)
    }
    plate(shell,0,151,1,256,144,9,6,blk,1.8)
    plate(housing,0,151,8,252,141,6,4,graphite,1.6)
    plate(shell,0,209,14,246,4,1,1.6,0x1b2231)
    const head=['PAGE','MAP','LOG','TIME','VIEW','ALT','DATA','SKY','AUX']
    for(let i=0;i<head.length;i++)cap((i-4)*23,199,16.7,14.4,head[i],5.4)
    for(const s of [-1,1]){
      for(const y of [111,163])wheel(s,y)
      label(s*99,162,14.42,s>0?'L':'V',5.6)
      label(s*99,111,14.42,s>0?'B':'S',5.6)
      cap(113*s,199,10,14.6,s<0?'−':'+',10)
      screw(120*s,85,14.15,2)
      screw(120*s,186,14.15,2)
    }
    plate(shell,-55,178,14,67,15,1.2,2,well)
    label(-55,178,15.37,'RL   02    •    NAV',8.5,0xb4d87d,60)
    const rows=['1','2','3','4','5','6','7','8','9','CLR','0','ENT']
    for(let i=0;i<4;i++)for(let j=0;j<3;j++){
      const str=rows[i*3+j]
      cap(-78+j*23,158-i*20,16.7,15.8,str,str.length===1?12.5:6)
    }
    for(let i=0;i<5;i++){
      const y=178-i*20
      plate(shell,-10,y,14,16,16,2,8,well,.7,5)
      plate(hardware,-10,y,15,14,14,4.6,7,0x808a9c,1.45,5)
      for(const s of [-1,1])bar(lights,-9.36,y+s*1.4,19.78,4.4,.93,pearl,-s*.67)
    }
    plate(shell,40,138,14,79,103,1.6,2.8,blk)
    const glass=surface('strip',76,100)
    glass.position.set(40,138,15.85)
    group.add(glass)
    for(let k=1;k<5;k++){
      const y=88+k*20
      plate(housing,40,y,15.65,77.2,3.6,2.42,1.3,graphite,.63)
      bar(hardware,40,y+1.16,18.27,75.2,.53,grey)
    }
    for(const [i,txt] of ['A','B','C','+','−'].entries())cap(90,178-i*20,11.4,15.2,txt,7.2,0x596779)
    for(const s of [-1,1]){
      pod(s*137,-s*.206)
      plate(housing,s*245,-95,-51,214,289,52,11,paint,3)
      plate(housing,s*198,136,-47,128,160,47.6,11,0x1c2230,2)
      plate(shell,s*198,205,-7,128,16,7,2,0x10141d,1)
      // Matte rebates beneath the lip and a thin contrasting edge on the pod.
      for(let j=0;j<6;j++)bar(shell,s*(149+j*19),200,.5,3,10,0x151a23)
      bar(hardware,s*198,164,2.1,93,.72,0x48515d)
      screen(s<0?'left':'right',s*245,-49,149,149,5,5)
      screen(s<0?'miniLeft':'miniRight',s*198,121,96,72,0,0,true)

      // Recessed upper shoulders. The blue-black recesses frame two exposed
      // stepped dials, with radial scratches catching the light on the lip.
      const x=s*211
      plate(shell,x,185,1,58,34,2,8,well,1.2)
      plate(hardware,x,185,3,26,26,3.5,13,0x38425a,1.3,7)
      // A turned collar with polished highlights and an inset graphite face.
      shape(hardware,x,185,24,24,12,0x606b7d,[
        [0,6,1,0,.32],[0,10,.9,.43,.84],[.8,11,.25,.97,1.6],
        [2,11,0,1,.68],[2.6,12,.91,.42,.36],[2.7,19,.97,.21,1.14],
        [3.9,20,0,1,1.4],[5.4,19.7,-.17,.97,.16]
      ],true,8)
      for(let j=0;j<18;j++){
        const a=j*Math.PI/9
        bar(hardware,x+7.73*Math.cos(a),185+7.73*Math.sin(a),20.1,1.2,.65,0x8c9397,a)
      }
      plate(shell,x,185,19.8,12.5,12.5,1.6,6.25,0x202637,.48,6)
      bar(hardware,x+s*2,188,21.49,1.25,4.1,steel,s*.52)
      plate(housing,s*161,181,1,28,14,3,2.5,0x141927)
      for(let k=0;k<5;k++)bar(hardware,s*161,176.8+2.1*k,4.1,23.5,.7,0x353f4d)
      for(const u of [146,249])screw(s*u,198,1.1,2.35)
      for(let k=0;k<4;k++)key(s*(162+k*24),66.5,4,11.4,10.7,grey,'')
      for(const u of [143,253])dial(s*u,65,3.8,6,1.6,grey)
      plate(housing,s*387,-97,-56,72,154,62,7,shelf,1)
      four(s*387,-97,6.2,61,139)
      for(let k=0;k<3;k++){
        const y=-38-k*51
        dial(s*387,y,8,12.7,s*1.7+k*.3,k===2?grey:rubber)
        label(s*387,y+19,7.7,['DIM','AUX','PANEL'][k],6.4)
      }
      lowerShelf(s,234,-191)
    }
  }else{
    plate(housing,0,-58,-34,687,406,34.6,9,shelf,2.8)
    screen('panorama',0,-32,606,224,12,27)
    for(const s of [-1,1]){
      pod(s*332,-s*.233,9)
      sideStrip(s,379)
      pod()
      lowerShelf(s,213,-215)
      plate(housing,201*s,143,-22,189,83,22,7,paint,1.8)
      four(201*s,143,.15,176,68)
      dial(272*s,144,2,11,1.66+s*.7,rubber)
      lamp(272*s,124,3,s===1?lime:warm,9.4)
      label(272*s,165,1.1,s===1?'ТОН':'СВЕТ',6.2)
    }
    // Secondary attitude pane and a compact bank of colour-coded legends.
    screen('miniRight',185,146,94,57,0,0,true)
    annunciator(-185,145)
    plate(shell,0,160,-33,218,115,40,8,blk,2)
    plate(housing,0,159,5,211,110,6,6,0x1c2633,1.9)
    plate(shell,0,163,8,179,62,4,5,well,1.2)
    screen('standby',0,163,76,43.65,0,0,true)
    const padKey=(x,y,i)=>{
      // The visor covers half of each corner cap. Keep the mouldings, but
      // finish them as unprinted blanks so no partial digits show through.
      const blank=y===198&&Math.abs(x)===80
      finish.seat(x,y,5.4,.56)
      key(x,y,12,11.9,9.3,blank?graphite:0x435769,'')
      bar(lights,x,y,17.51,10.2,7.8,blank?graphite:i%7===3?0x273844:0x344957,0,.075)
      bar(lights,x,y+3.1,17.58,9.6,.64,blank?graphite:0x849eaa,0,.08)
      label(x,y,17.65,blank?'\u2007':String(i%10),6.3,pearl,8.7)
    }
    for(let i=0;i<11;i++){
      padKey((i-5)*16,198,i)
      padKey((i-5)*16,125,11+i)
      padKey((i-5)*16,112.5,22+i)
    }
    for(const s of [-1,1]){
      dial(s*91,162,11.5,9.1,1.37+s*.5,slate)
      for(let i=0;i<4;i++)for(let j=0;j<2;j++)padKey(s*(56+15*j),183-i*13.4,i+j*5)
      for(const y of [113,196])screw(97*s,y,11.24,2.7)
    }
    plate(housing,0,-215,0,203,77,8,6,paint,1.5)
    four(0,-215,8.2,192,65)
    for(let k=0;k<5;k++){
      const x=(k-2)*34
      label(x,-195,8.26,['ДЕНЬ','ЦВЕТ','ТЕСТ','СВЕТ','НОЧЬ'][k],6.2)
      if(k===2)key(x,-218,8.3,22,23,rubber,'I')
      else{
        plate(hardware,x,-218,8,21,21,3,10.5,steel,1.2,4)
        plate(shell,x,-218,11,14,14,6,7,rubber,1.7,4)
        plate(hardware,x,-218,17,10,10,8,5.0,k%2?alum:0xd4a844,1.5,4)
        bar(shell,x,-218,25.2,7.9,1.2,blk,1.9-.15*k)
      }
    }
  }
  function annunciator(x,y){
    finish?.recess(x,y,120,62)
    plate(housing,x,y,0,120,62,9,6,0x557f93,1.5)
    four(x,y,9.14,111,51,2)
    const txt=['ВРЕМЯ','СВЕТ','ЗВУК','ВИД','НЕБО','КАРТА']
    for(let i=0;i<6;i++){
      const u=x+(i%3-1)*35,v=y+(i<3?9:-9)
      plate(shell,u,v,9,33,16,3,1.7,blk,.9,1)
      const color=i===1?0xa16a44:i===3?0x74948d:0x151e2a
      bar(lights,u,v,12.2,29,11.7,color)
      label(u,v,12.38,txt[i],6.6,color===0x151e2a?0xadc48d:blk,27)
    }
  }
  function sideStrip(s,a){
    const x=s*a
    plate(housing,x,-44,-55,78,296,62,9,shelf,2)
    four(x,-44,7.2,65,280)
    for(const [i,str] of (second?['ЯРК','ШКАЛА','ТОН']:['PANEL','SCALE','TONE']).entries()){
      const y=58-63*i
      plate(housing,x,y,7,63,61,4,4,paint,1)
      label(x,y+21,11.2,str,7)
      dial(x,y-3,11.34,13,1.74-s*(i-.42),i===2?grey:rubber)
      lamp(x-17,y-21,11.5,i===1?lime:0x413323,5.3)
      label(x+11,y-21,11.5,'01   02',5.8)
    }
    plate(shell,x,-134,7,58,50,7,5,rubber)
    for(let j=0;j<7;j++){
      bar(shell,x,-116-j*6,14.22,46,4,blk)
      bar(hardware,x,-116.8-j*6,14.36,45,.76,grey)
    }
  }
  function lowerShelf(s,x,y){
    x*=s
    plate(housing,x,y,0,204,77,6,7,shelf,1.5)
    four(x,y,6.2,192,65)
    for(let i=-1;i<=1;i++){
      const u=x+58*i
      label(u,y+28,6.2,(second?['ЯРК','РЕЖИМ','МАСШТ']:['DIM','MODE','RANGE'])[i+1],6.5)
      if(i===s){
        plate(shell,u,y-4,6,46,41,4,6,rubber)
        key(u,y-3,10.2,29,24,orange,'AUX')
        for(const j of [-1,1])plate(hardware,u+j*22,y-3,11,3,40,9,1.4,steel,.8)
      }else{
        dial(u,y-6,6.3,14,1.06+i*.9,i===0?slate:rubber)
      }
    }
  }

  // Swept visor built from a rounded cross section and stepped shoulders.
  // Rolled corners catch the sky without a sharp seam at the silhouette.
  pod()
  const hood=second?
    [[0,219,32],[72,218,30],[87,203,27],[288,199,31],[304,189,40],[337,149,48],[360,116,54],[421,108,65],[447,83,68],[467,12,71]]:
    [[0,222,34],[117,222,34],[132,220,36],[145,223,42],[227,223,48],[240,221,51],
      [250,216,54],[257,208,56],[264,196,58],[282,145,63],[307,80,67],[336,18,79],
      [368,-4,96],[392,-19,103],[426,-29,104],[453,-76,93]]
  const spans=hood.slice(1).reverse().map(([x,y,z])=>[-x,y,z]).concat(hood)
  const path=[
    [-54,-124,0,-1,.29],[-46,-121,.18,-.98,.42],[-22,-120,.77,-.63,.84],
    [3,-91,.96,-.28,1.03],[6,-42,1,.04,1.08],[5,-12,.97,.26,1.08],
    [3,-4,.79,.61,1.08],[0,-1,.42,.91,1.16],[-4,0,0,1,.94],
    [-8,-1,-.42,.91,.77],[-11,-4,-.84,.54,.46],[-12,-12,-1,0,.38],
    [-13,-76,-1,0,.33]
  ]
  for(let i=0;i<spans.length;i++){
    const [x,y,z]=spans[i],L=spans[Math.max(0,i-1)],R=spans[Math.min(spans.length-1,i+1)]
    for(let j=0;j<path.length;j++){
      const [dy,dz,ny,nz,k]=path[j]
      const dir=new T.Vector3(-((R[1]-L[1])*ny+(R[2]-L[2])*nz)/(R[0]-L[0]),ny,nz).normalize()
      const g=vertex(shell,x,y+dy,z+dz,dir.x,dir.y,dir.z,second?0x254355:0x222c3f,k)
      const stride=path.length
      if(i&&j)shell.quad(g-stride-1,g-stride,g,g-1)
    }
  }
  // The backplate follows the same swept outline at the corners. Fill
  // the whole footwell behind it for oblique and downward views.
  for(let i=0;i<spans.length;i++){
    const [x,y,z]=spans[i]
    const top=vertex(shell,x,y-7,z-63,0,0,1,rubber,.45)
    vertex(shell,x,-480,-52,0,0,1,rubber,.24)
    if(i)shell.quad(top-2,top-1,top+1,top)
  }
  for(const s of [-1,1]){
    const x=s*(second?61:131)
    plate(hardware,x,217,30,24,8,12,3,iron)
    screw(x,217,42.2,3.1)
    // Small engraved alloy inventory plate at the upper shoulder.
    const u=s*(second?328:281)
    const z=second?39:51,v=second?119:97
    plate(housing,u,v,z-22,39,26,22,4,shelf)
    label(u,v+4,z+.25,'RL   07',6.1,marks)
    for(let k=0;k<12;k++)bar(shell,u+(k-5.5)*2.24,v-4,z+.32,k%3?.94:1.8,5.7,blk)
  }
  for(const dst of [housing,shell,hardware,lights,print])dst.finish()
  return group
}
