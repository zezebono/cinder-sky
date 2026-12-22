// Cinder Sky's cockpit artwork is painted into the glass planes in deck.js.
// All screen space layout is in local LCD units, independent of the viewport.
import * as T from 'three'
import {felonGlass} from './felonGlass.js'
import {texture,uniform,uv,vec2,vec3,positionViewDirection,normalViewGeometry} from 'three/tsl'

const pi=Math.PI, rad=pi/180
const pad=(n,k=3)=>String(Math.round(n)).padStart(k,'0')
const heading=h=>pad((Math.round(h)+360)%360)
const base={speed:205,altitude:2600,bank:0,pitch:0,heading:0}

// A tile of invented islands. Periodic value noise, a narrow stepped shelf,
// relief shading and thin contour lines keep the coast legible at a distance.
let islands
function relief(){
  if(islands)return islands
  const n=384
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=n
  const c=canvas.getContext('2d'), image=c.createImageData(n,n)
  const heights=new Float32Array(n*n)
  let seed=987120
  function random(){
    seed=Math.imul(seed,1664525)+1013904223|0
    return (seed>>>0)/4294967296-.5
  }
  const fade=t=>t*t*(3-2*t)
  for(let f=4;f<=128;f*=2){
    const v=Float32Array.from({length:f*f},random)
    const amp=(4/f)**.81
    for(let j=0;j<n;j++){
      const y=j*f/n,k=y|0,b=fade(y-k)
      const r=k*f,s=(k+1)%f*f
      for(let i=0;i<n;i++){
        const x=i*f/n,l=x|0,a=fade(x-l),m=(l+1)%f
        heights[j*n+i]+=amp*((1-b)*(v[r+l]*(1-a)+v[r+m]*a)+b*(v[s+l]*(1-a)+v[s+m]*a))
      }
    }
  }
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const ix=j*n+i,q=ix*4,h=heights[ix]+.09
    const dx=heights[j*n+(i+1)%n]-heights[ix]
    const dy=heights[(j+1)%n*n+i]-heights[ix]
    const br=Math.max(-.26,Math.min(.56,(dx+dy)*8))
    const z=Math.max(0,h),contour=h>.03&&h%.072<.006?-12:0
    const light=78*br+contour
    let r,g,b
    if(h<-.008){
      const shoal=1/(1-16*h)
      r=7;g=17+28*shoal;b=27+38*shoal
    }else if(h<.008){
      r=104;g=167;b=136
    }else{
      r=22+z*126+light;g=56+z*78+light;b=41+z*32+light
    }
    image.data[q]=r;image.data[q+1]=g;image.data[q+2]=b;image.data[q+3]=255
  }
  c.putImageData(image,0,0)
  islands=canvas
  return canvas
}

function tools(c){
  const green='#60fa91',ice='#72e2cb'
  const ink='#061015',white='#d1e4da',gold='#f8c55e'
  const muted='#558273'
  // Both small horizon displays use the same blue and charcoal LCD filters.
  function horizonFilter(radius){
    const field=c.createLinearGradient(0,-radius,0,radius)
    field.addColorStop(0,'#3370ad');field.addColorStop(.5,'#66b4da')
    field.addColorStop(.5,'#27303f');field.addColorStop(1,'#1d2632')
    return field
  }
  function label(s,x,y,size=13,color=white,align='center'){
    c.textAlign=align;c.fillStyle=color
    c.font='600 '+size+'px Menlo,Consolas,monospace'
    c.fillText(s,x,y)
  }
  function box(x,y,w,h,color=ink,stroke=null){
    if(color){c.fillStyle=color;c.fillRect(x,y,w,h)}
    if(stroke){c.lineWidth=1.3;c.strokeStyle=stroke;c.strokeRect(x,y,w,h)}
  }
  function line(color,width,...xy){
    c.strokeStyle=color;c.lineWidth=width;c.beginPath()
    c.moveTo(xy[0],xy[1])
    for(let i=2;i<xy.length;i+=2)c.lineTo(xy[i],xy[i+1])
    c.stroke()
  }
  function arc(x,y,r,color,width=1.6,a=0,b=2*pi){
    c.lineWidth=width;c.strokeStyle=color;c.beginPath()
    c.arc(x,y,r,a,b);c.stroke()
  }
  function clip(x,y,w,h){
    c.save();c.beginPath();c.rect(x,y,w,h);c.clip()
  }
  function marker(x,y){
    line(gold,3,x-7,y-7,x,y,x+7,y-7,x-7,y-7)
  }
  // Bank and pitch are driven by the same pose used for the exterior.
  function horizon(x,v){
    c.save();c.translate(x,0)
    clip(35,39,230,222)
    c.translate(150,151)
    c.rotate(v.bank)
    c.translate(0,v.pitch*187)
    const sky=c.createLinearGradient(0,-160,0,172)
    sky.addColorStop(0,'#0b283a')
    sky.addColorStop(.48,'#20648a')
    sky.addColorStop(.481,'#845e35')
    sky.addColorStop(1,'#2a211b')
    box(-250,-330,500,660,sky)
    line(white,2.7,-205,0,205,0)
    for(let angle=-70;angle<=70;angle+=5){
      if(!angle)continue
      const y=-rad*angle*187
      if(Math.abs(y+v.pitch*187)>132)continue
      const m=angle%10===0
      const z=m?34:19
      for(const sign of [-1,1]){
        line(white,m?1.8:1,sign*9,y,sign*z,y,sign*z,y+(m?Math.sign(angle)*4:0))
        if(m)label(Math.abs(angle),sign*48,y,12,white)
      }
    }
    c.restore()
    arc(150,151,95,white,1.8,-2.6,-.54)
    for(const a of [-60,-45,-30,-20,-10,0,10,20,30,45,60]){
      const dx=Math.sin(a*rad),dy=-Math.cos(a*rad),r=a%30?101:106
      line(white,2,150+dx*95,151+dy*95,150+dx*r,151+dy*r)
    }
    c.save();c.translate(150,151);c.rotate(v.bank);marker(0,-84);c.restore()
    for(const sign of [-1,1]){
      for(const [stroke,width] of [[ink,7],[gold,3]])
        line(stroke,width,150+sign*56,151,150+sign*25,151,150+sign*15,161,150,151)
    }
    for(const sign of [-1,1]){
      const isSpeed=sign===-1
      const value=isSpeed?v.speed:v.alt
      const offset=isSpeed?0:230
      const step=isSpeed?10:50
      box(offset+1,36,68,225,'#07141aef',muted)
      label(isSpeed?'KM/H':'M',offset+35,47,13,ice)
      clip(offset,56,70,193)
      for(let n=-6;n<=6;n++){
        const tick=Math.round(value/step)+n,y=151+(value/step-tick)*21
        const edge=offset+(isSpeed?66:4)
        line(white,1.6,edge,y,edge+sign*(tick%2?6:11),y)
        if(tick%2===0&&tick>=0)label(tick*step,offset+(isSpeed?28:40),y,13)
      }
      c.restore()
      box(offset+1,136,68,30,ink,green)
      label(Math.round(value),offset+35,152,isSpeed?22:19,green)
    }
    // Heading tape.
    clip(4,0,292,33)
    for(let k=-6;k<=6;k++){
      const h=Math.round(v.course/5)*5+k*5
      const x=150+4.1*(h-v.course)
      line(white,1.6,x,31,x,h%10?26:22)
      if(h%10===0)label(heading(h),x,12,13)
    }
    c.restore()
    box(121,2,58,27,ink,green);label(heading(v.course),150,16,19,green)
    line(muted,1.3,1,268,299,268)
    label('G '+v.g,6,285,15,green,'left')
    label('M '+v.mach,150,285,15,white)
    label((v.climb>0?'+':'')+v.climb+' M/S',294,285,14,ice,'right')
    c.restore()
  }
  // Layer the moving chart under the compass ring and fixed heading marker.
  function chart(x,v,map){
    c.save();c.translate(x,0)
    clip(3,4,294,292)
    c.translate(150,153)
    c.rotate(-v.course*rad)
    c.translate(-v.east,-v.north)
    box(v.east-238,v.north-238,476,476,map)
    box(v.east-238,v.north-238,476,476,'#00143065')
    const offset=48
    c.globalAlpha=.28
    for(let i=-5;i<=5;i++){
      const a=i*offset+Math.floor(v.east/offset)*offset
      const b=i*offset+Math.floor(v.north/offset)*offset
      line(ice,1,a,v.north-240,a,v.north+240)
      line(ice,1,v.east-240,b,v.east+240,b)
    }
    c.restore()
    arc(150,153,115,'#031011b0',23)
    const ring='#54cff3'
    arc(150,153,105,ring,1.9)
    arc(150,153,69,ring,1.3);c.setLineDash([])
    for(let h=0;h<360;h+=5){
      const a=(h-v.course)*rad,dx=Math.sin(a),dy=-Math.cos(a)
      const len=h%30===0?11:h%10===0?7:3
      line(ring,1.8,150+dx*105,153+dy*105,150+dx*(105-len),153+dy*(105-len))
      if(h%30===0){
        const text=['N','E','S','W'][h/90]||pad(h/10,2)
        label(text,150+dx*118,153+dy*118,15,h%90===0?white:green)
      }
    }
    marker(150,56)
    line(ink,7,136,166,150,135,164,166,150,160,136,166)
    line(white,3,136,166,150,135,164,166,150,160,136,166)
    box(115,3,70,24,ink,green)
    label(heading(v.course)+'°',150,16,18,green)
    box(3,4,60,20);label('MAP',33,14,13,ice)
    box(220,4,78,20);label('TRK UP',259,14,13,green)
    box(3,274,74,23);label('5 KM',40,285,14,white)
    box(105,276,90,21)
    label(pad(Math.floor(v.time/60)%100,2)+':'+pad(Math.floor(v.time)%60,2),150,286,14,green)
    box(205,274,92,23);label(Math.round(v.speed)+' KM/H',251,285,13,ice)
    c.restore()
  }
  function power(x,y,w,h,v){
    const compact=w<140
    c.save();c.translate(x,y)
    box(1,1,w-2,h-2,'#071015',muted)
    label('POWER',w/2,15,14,ice)
    line(muted,1,5,27,w-5,27)
    for(let j=0;j<2;j++){
      const value=v.power+(j?-.36:.32),cx=w*(j?.735:.265)
      const r=compact?19:49,cy=compact?60:97
      const start=pi*.8
      arc(cx,cy,r,muted,compact?3:6,start,start+pi*1.4)
      arc(cx,cy,r,green,compact?3:6,start,start+pi*1.4*value*.01)
      arc(cx,cy,r,gold,compact?3:6,start+pi*1.32,start+pi*1.4)
      for(let i=0;i<11;i++){
        const a=start+pi*.14*i
        const dx=Math.cos(a),dy=Math.sin(a)
        line(white,1.3,cx+dx*(r-3),cy+dy*(r-3),cx+dx*(r-7),cy+dy*(r-7))
      }
      const a=start+pi*1.4*value*.01,dx=Math.cos(a),dy=Math.sin(a)
      line(gold,compact?2.4:3.5,cx+dx*(r-9),cy+dy*(r-9),cx+dx*(r+5),cy+dy*(r+5))
      label(compact?Math.round(value):value.toFixed(1),cx,cy+2,compact?15:24,green)
      label(j?'R':'L',cx,cy+r-3,compact?10:14,white)
    }
    const start=compact?111:174, gap=compact?49:32
    for(const [i,key] of (compact?['PWR','LOAD','TEMP','BUS']:['LIFT','LOAD','TEMP','BUS']).entries()){
      const value=[v.power,Math.min(96,37+26*(v.g-1)),42+(v.power-50)*.34,86][i]
      const top=start+gap*i,bar=compact?w-19:w-118,left=compact?10:76
      const yy=top+(compact?11:-6)
      label(key,compact?8:15,top,compact?12:15,white,'left')
      label(Math.round(value),w-(compact?7:13),top,compact?13:16,i===1?gold:green,'right')
      box(left,yy,bar,10,'#192f33')
      for(let j=0;j<20;j++)if(j*5<value)
        box(left+j*bar/20,yy,bar/20-.95,10,i===1?gold:green)
      box(left+.85*bar,yy-3,1.4,16,white)
    }
    c.restore()
  }
  function lower(v){
    line(muted,1.4,6,30,294,30)
    label('FLIGHT',10,16,14,ice,'left')
    label('G '+v.g,290,16,15,gold,'right')
    box(8,40,284,88,ink,muted)
    for(let i=1;i<8;i++)line('#193c3a',1.3,8+i*35.5,41,8+i*35.5,127)
    for(let i=1;i<4;i++)line('#193c3a',1.3,9,40+i*22,290,40+i*22)
    for(const [series,color,mid,scale] of [[v.load,ice,115,26],[v.history,green,84,.21]]){
      c.beginPath()
      series.forEach((a,i)=>c.lineTo(10+i*4.375,mid-a*scale))
      c.strokeStyle=color;c.lineWidth=2.4;c.stroke()
      box(287,mid-series[64]*scale-3,6,6,color)
    }
    label('VS',10,154,14,ice,'left');label(v.climb+' M/S',43,154,16,green,'left')
    label('ALT '+Math.round(v.alt),288,154,16,white,'right')
    line(muted,1,8,174,292,174)
  }
  // These recessed displays use local coordinates, so the legends stay
  // registered to the machined slots while looking sideways or zooming.
  function insetDisplay(role,w,h){
    const lime='#adf16f',leaf='#92d15d',amber='#efbc65',rule='#435755',black='#080f18'
    const wash=c.createLinearGradient(0,0,0,h)
    wash.addColorStop(0,'#03070d')
    wash.addColorStop(.09,black)
    wash.addColorStop(.83,'#0a141b')
    wash.addColorStop(1,'#050a0f')
    function label(str,x,y,size,color,align='center'){
      c.font='500 '+(size*.895)+'px Menlo,monospace'
      c.textAlign=align;c.fillStyle=color;c.fillText(String(str),x,y)
    }
    function readout(v){
      const time=pad(Math.floor(v.time/60)%100,2)+':'+pad(Math.floor(v.time)%60,2)
      const entries=[['HDG',heading(v.course)+'°'],['SPD',Math.round(v.speed)],
        ['ALT',Math.round(v.alt)],['MACH',v.mach],['TIME',time]]
      for(let i=0;i<5;i++){
        const y=h*(i+.5)/5
        box(3,y-25,w-6,50,'#03070a')
        box(7,y-20,w-14,41,black)
        line('#314043',1.7,5,y+23,w-5,y+23)
        line('#121e23',1.2,6,y-22,w-6,y-22)
        box(12,y-7,4,14,i===0?amber:rule)
        label(entries[i][0],25,y,23,leaf,'left')
        label(entries[i][1],w-21,y,29,lime,'right')
        box(w-13,y-2,4,4,leaf)
      }
    }
    function airData(v){
      label('AIR DATA',16,20,18,lime,'left')
      label('FLIGHT',w-16,20,15,amber,'right')
      line(rule,2,14,36,w-14,36)
      const values=[['SPEED',Math.round(v.speed),'KM/H'],['ALT',Math.round(v.alt),'M'],
        ['CLIMB',(v.climb>0?'+':'')+v.climb,'M/S'],['MACH',v.mach,'M'],['LOAD',v.g,'G']]
      for(const [i,[name,value,unit]] of values.entries()){
        const y=55+i*32+(i>=3?9:0)
        label(name,18,y,18,leaf,'left')
        label(value,w-83,y,23,lime,'right')
        label(unit,w-65,y,16,i===4?amber:'#94ad8a','left')
        line(rule,1.8,91,y,99,y)
      }
      line(rule,1.5,14,136,w-14,136)
      line(rule,1.5,w-74,44,w-74,126)
      line(rule,1.5,w-74,146,w-74,200)
    }
    function attitude(v){
      const side=w-78,cx=(side+4)/2,cy=h/2,r=89
      clip(5,5,side-6,h-10)
      c.translate(cx,cy)
      c.rotate(v.bank)
      const strata=horizonFilter(157)
      c.translate(0,v.pitch*194)
      box(-200,-320,400,640,strata)
      line('#172733',4,-180,0,180,0)
      line('#f4f6ec',2.3,-180,0,180,0)
      for(let i=-14;i<=14;i++){
        const y=-5*i*rad*194,major=i%2===0
        if(!i||Math.abs(y+v.pitch*194)>144)continue
        for(const dir of [-1,1]){
          const end=(major?35:20)*dir
          line('#f6f9fa',major?2:1.45,dir*7,y,end,y,end,y+(major?Math.sign(i)*4:0))
          if(major)label(Math.abs(i*5),dir*51,y,13,'#f5f8fb')
        }
      }
      c.restore()
      arc(cx,cy,r,'#eaf1f8',1.5,-pi*.82,-pi*.18)
      for(const a of [-50,-40,-30,-20,-10,0,10,20,30,40,50]){
        const dx=Math.sin(rad*a),dy=-Math.cos(rad*a),len=a%30===0?9:5
        line('#f8fafc',2,cx+dx*r,cy+dy*r,cx+dx*(r+len),cy+dy*(r+len))
      }
      c.save();c.translate(cx,cy);c.rotate(v.bank)
      line(amber,3,-5,10-r,0,3-r,5,10-r,-5,10-r);c.restore()
      for(const [tint,size] of [[black,7],[amber,3.6]]){
        line(tint,size,cx-57,cy,cx-23,cy,cx-13,cy+8,cx,cy,cx+13,cy+8,cx+23,cy,cx+57,cy)
      }
      const x=(w+side)/2
      for(const [i,[name,value]] of [['HDG',heading(v.course)],['SPD',Math.round(v.speed)],['ALT',Math.round(v.alt)]].entries()){
        const y=23+68*i
        label(name,x,y,15,leaf)
        label(value,x,y+28,String(value).length>4?18:22,lime)
        if(i<2)line(rule,1.5,side+10,y+46,w-10,y+46)
      }
    }
    const paint=role==='strip'?readout:role==='miniLeft'?airData:attitude
    return v=>{
      box(0,0,w,h,wash)
      paint(v)
      box(1,1,w-2,h-2,null,'#39505b')
      line('#69797a',1.4,3,h-3,w-3,h-3)
    }
  }
  return {horizon,chart,power,lower,insetDisplay}
}

// The mask is evaluated on the glass, separately from the LCD refresh.
// Let light rake across the left pane as the camera moves over the stick.
function coating(material,tile,role,illumination){
  const angle=normalViewGeometry.dot(positionViewDirection).abs()
  const p=uv().add(vec2(positionViewDirection.x.mul(-.16),angle.sub(.8).mul(.65)))
  function spot(x,y,w,h,feather){
    return p.sub(vec2(x,y)).div(vec2(w,h)).length().smoothstep(1-feather,1).oneMinus()
  }
  const haze=vec3(.017,.028,.036).mul(angle.oneMinus().add(.24))
  let shine=haze
  if(role==='left'){
    const patch=spot(.034,.16,.55,.53,.22)
    shine=shine.add(vec3(.108,.058,.023).mul(patch))
      .add(vec3(.052,.09,.074).mul(spot(.036,.98,.159,.22,.42)))
  }else if(role==='miniRight'){
    shine=shine.add(vec3(.163,.168,.193).mul(spot(.7,.73,1.08,1.08,.9)))
  }else if(role==='right'){
    shine=shine.add(vec3(.041,.034,.022).mul(spot(.16,.86,.26,.5,.58)))
  }
  material.emissiveNode=texture(tile).rgb.mul(material.emissiveIntensity).add(shine.mul(illumination))
}

function panel(role,width,height,su,illumination){
  const canvas=document.createElement('canvas')
  const inset=!su&&(role==='strip'||role.startsWith('mini'))
  const H=role==='strip'?300:role.startsWith('mini')?(su?156:216):role==='lower'?188:role==='standby'?172:300
  const W=H*width/height
  const scale=su?1.6:inset?1.18:role==='center'?1.42:1.12
  canvas.width=Math.round(W*scale);canvas.height=Math.round(H*scale)
  const c=canvas.getContext('2d',{alpha:false})
  c.scale(canvas.width/W,canvas.height/H)
  c.textBaseline='middle'
  const d=su?null:tools(c),map=role==='center'?c.createPattern(relief(),'repeat'):null
  const wide=su?felonGlass(c,role,W,H):null
  const insetPaint=inset?d.insetDisplay(role,W,H):null
  // The two panorama planes share one continuous vertical glass reflection.
  const glass=c.createLinearGradient(0,0,su?0:W*.47,H)
  glass.addColorStop(0,'#91c7f019')
  glass.addColorStop(.47,'#7db3c508')
  glass.addColorStop(.6,'#00152202')
  glass.addColorStop(1,'#00050c2b')
  const tile=new T.CanvasTexture(canvas)
  tile.name='Cinder Sky · '+role
  tile.colorSpace=T.SRGBColorSpace
  tile.anisotropy=2
  const Screen=su?T.MeshStandardNodeMaterial:T.MeshStandardMaterial
  const material=new Screen({
    name:tile.name,color:0x080a0c,emissive:0xffffff,emissiveMap:tile,
    emissiveIntensity:role==='miniRight'?.93:inset||role==='standby'?.85:.98,
    roughness:su?.245:.33,metalness:su?.64:.84,envMapIntensity:su?.63:.45
  })
  if(su)coating(material,tile,role,illumination)
  let lastReadings=''
  function draw(v){
    // Do not upload another copy of an unchanged high-resolution readout.
    if(insetPaint||wide){
      const common=[Math.round(v.speed),Math.round(v.alt)]
      const key=(wide?[...common,v.bank,v.pitch,v.course,v.power,Math.floor(v.time)]:
        role==='miniRight'?[...common,v.bank,v.pitch,heading(v.course)]:
        role==='strip'?[...common,v.mach,heading(v.course),Math.floor(v.time)]:
        [...common,v.mach,v.climb,v.g]).join('|')
      if(key===lastReadings)return
      lastReadings=key
    }else{
      c.fillStyle='#03090c';c.fillRect(0,0,W,H)
    }
    if(wide)wide(v)
    else if(insetPaint)insetPaint(v)
    else if(role==='left')d.horizon(0,v)
    else if(role==='right')d.power(0,0,W,H,v)
    else if(role==='center')d.chart((W-300)/2,v,map)
    else if(role==='lower')d.lower(v)
    c.fillStyle=glass;c.fillRect(0,0,W,H)
    tile.needsUpdate=true
  }
  return {material,draw,fast:role==='miniRight'}
}

export function displays(second){
  const panels=[]
  const illumination=second?uniform(1):null
  const v={east:155,north:203,time:0,history:new Float32Array(65),load:new Float32Array(65)}
  let remaining=0,trace=0
  function sample(state){
    v.speed=3.6*state.speed
    v.alt=state.altitude
    v.course=(-state.heading/rad+360)%360
    v.bank=state.bank;v.pitch=state.pitch
    v.climb=Math.round(Math.sin(state.pathAngle??v.pitch)*state.speed)
    v.g=(state.normalG??1).toFixed(1)
    v.mach=(state.mach??state.speed/340).toFixed(2)
    v.power=Math.min(99.2,Math.max(21,state.speed*.265+9))
  }
  sample(base)
  function surface(role,width,height,paintWidth=width){
    const lcd=panel(role,paintWidth*.001,height*.001,second,illumination)
    panels.push(lcd)
    const glass=new T.Mesh(new T.PlaneGeometry(width,height),lcd.material)
    glass.name='Instrument • '+role
    // Sample flight data on schedule, but paint/upload only when the
    // panel actually draws. Hidden updates collapse into one fresh image.
    lcd.dirty=true
    glass.onBeforeRender=()=>{
      if(!lcd.dirty)return
      lcd.draw(v)
      lcd.dirty=false
    }
    return glass
  }
  function update(state,dt=0,strength=1){
    if(illumination)illumination.value=strength
    // Keep the small attitude window fluid. Update larger glass at 20 Hz.
    if(state.flight){
      v.time=state.elapsed??(v.time+dt)
      const step=state.speed*Math.cos(state.pathAngle??state.pitch)*dt*.01
      v.east=(v.east-Math.sin(state.heading)*step+384)%384
      v.north=(v.north-Math.cos(state.heading)*step+384)%384
    }
    trace+=dt;remaining-=dt
    if(remaining>0){
      if(state.flight){
        sample(state)
        for(const lcd of panels)if(lcd.fast)lcd.dirty=true
      }
      return
    }
    remaining=Math.max(-.05,remaining)+.05
    // In a static gallery pose the glass can keep its current GPU texture.
    if(!state.flight&&v.alt===state.altitude&&v.speed===3.6*state.speed&&
       v.bank===state.bank&&v.pitch===state.pitch&&v.course===(-state.heading/rad+360)%360)return
    sample(state)
    if(trace>=.2){
      v.history.copyWithin(0,1)
      v.history[64]=v.climb
      v.load.copyWithin(0,1)
      v.load[64]=v.g-1
      trace%=.2
    }
    for(const lcd of panels)lcd.dirty=true
  }
  return {surface,update}
}
