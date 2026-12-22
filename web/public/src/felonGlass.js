// Original Cinder Sky glass art. Draw in panel space so the wedges, dial
// ticks and typography remain registered when the player pans the view.
const tau=Math.PI*2
const gold='#ffe3a1', ivory='#eadcae', mint='#68dc9c', lineGreen='#4dbf8b'
const dark='#0d1b1e', cyan='#b8e2e1', coral='#e59179'
const pad=(n,size=2)=>String(Math.round(n)).padStart(size,'0')
const heading=v=>pad((Math.round(v.course)%360+360)%360,3)
const clock=v=>pad(Math.floor(v.time/60)%100)+':'+pad(Math.floor(v.time)%60)

export function felonGlass(c,role,w,h){
  const large=role==='left'||role==='right'
  const width=large?406:role==='miniRight'?257:300,height=large?300:role==='miniRight'?156:172
  function block(x,y,w,h,color){
    c.fillStyle=color
    c.fillRect(x,y,w,h)
  }
  function rect(x,y,w,h,color,size=1.25){
    c.lineWidth=size;c.strokeStyle=color;c.strokeRect(x,y,w,h)
  }
  function text(s,x,y,size=11,color=mint,align='center'){
    c.fillStyle=color;c.font='500 '+size+'px Menlo,monospace'
    c.textAlign=align;c.fillText(s,x,y)
  }
  function path(color,size,...xy){
    c.beginPath();c.moveTo(xy[0],xy[1])
    for(let i=2;i<xy.length;i+=2)c.lineTo(xy[i],xy[i+1])
    c.strokeStyle=color;c.lineWidth=size;c.stroke()
  }
  function ring(x,y,r,color,size=1.6,start=0,end=tau){
    c.beginPath();c.arc(x,y,r,start,end)
    c.strokeStyle=color;c.lineWidth=size;c.stroke()
  }
  function capsule(s,x,y,len=34,color=gold){
    block(x-len/2,y-7,len,14,dark)
    rect(x-len/2,y-7,len,14,color)
    text(s,x,y,11,color)
  }
  function ticks(x,y,r,start,span,count,major,ink,weight=1.2){
    c.beginPath()
    for(let i=0;i<=count;i++){
      const a=start+span*i/count,u=Math.cos(a),v=Math.sin(a)
      const inner=r-(i%major?3:7)
      c.moveTo(x+u*inner,y+v*inner);c.lineTo(x+u*r,y+v*r)
    }
    c.strokeStyle=ink;c.lineWidth=weight;c.stroke()
  }

  function dial(v){
    const x=212,y=151
    block(0,0,width,height,'#0d1e23')
    text('RL   57',8,12,10,mint,'left')
    text('ПОЛЁТ',85,12,9,ivory)
    text('КУРС',138,12,9,ivory)
    text('М '+v.mach,397,12,11,mint,'right')
    text('Н '+Math.round(v.alt),397,26,10,mint,'right')
    capsule(heading(v),x,20,31)
    capsule(clock(v),134,32,44)
    c.save();c.translate(x,y);c.scale(.993,1.16);c.translate(-x,-y)
    ring(x,y,108,gold,1.65)
    ring(x,y,71,gold,2)
    ring(x,y,35,gold,1.8)
    ring(x,y,3,gold,1.9)
    const start=-Math.PI/2-v.course*tau/360
    ticks(x,y,79,start,tau,72,6,gold,1.5)
    for(let n=0;n<12;n++){
      const a=start+n*tau/12
      text(pad(n*3),x+91*Math.cos(a),y+91*Math.sin(a),12,gold)
    }
    c.restore()
    // Compact flight log in the free corner, away from the moving dial.
    text('RL   02',12,205,9,ivory,'left')
    path(ivory,1,12,214,79,214)
    rect(10,225,86,60,lineGreen)
    for(const [i,[key,n]] of [['КМ/Ч',Math.round(v.speed)],['М',Math.round(v.alt)],['КУРС',heading(v)+'°'],['ВРЕМЯ',clock(v)]].entries()){
      text(key,15,234+14*i,9,mint,'left')
      text(n,90,234+14*i,10,mint,'right')
    }
    text('G  '+v.g,386,286,10,lineGreen,'right')
  }

  function horizon(v,x,y,r){
    c.save();c.translate(x,y);c.rotate(v.bank)
    c.beginPath();c.arc(0,0,r,0,tau);c.clip()
    const delta=v.pitch*r*1.66
    c.translate(0,delta)
    block(-r,-3*r,2*r,3*r,cyan)
    block(-r,0,2*r,3*r,coral)
    path('#f6f2d9',2,-r,0,r,0)
    for(let i=-10;i<=10;i++){
      if(!i)continue
      const a=i*r*.155
      if(Math.abs(a+delta)>r)continue
      const span=(i%2?.19:.36)*r
      path(i<0?'#619c9e':'#fce0c5',1.35,-span,a,span,a)
    }
    c.restore()
    ring(x,y,r,'#e5efd5',1.3)
    path('#fff6d1',2.3,x-r*.76,y,x-10,y,x,y+5,x+10,y,x+r*.76,y)
    ticks(x,y,r+11,-2.55,1.96,12,3,lineGreen)
  }

  function gauge(x,y,r,value,limit,caption){
    const arc=tau*.74,start=tau*.38
    ring(x,y,r,lineGreen,1.25)
    ticks(x,y,r-2,start,arc,24,6,mint)
    const a=start+arc*Math.min(1,Math.max(0,value/limit))
    path(ivory,1.7,x,y,x+(r-6)*Math.cos(a),y+(r-6)*Math.sin(a))
    ring(x,y,2,ivory,1.5)
    text(caption,x,y+r*.53,9,mint)
  }
  function chart(x,y,n,limit,caption){
    const scale=Math.min(1,Math.max(0,n/limit))
    text(caption,x+26,y-24,10,ivory)
    capsule(Math.round(n),x+26,y-9,40,ivory)
    path(mint,1.5,x,y,x,y+76,x+53,y+76)
    c.beginPath()
    for(let i=0;i<=10;i++){
      const top=y+76-i*7.6
      c.moveTo(x,top);c.lineTo(x+(i%5?4:8),top)
    }
    c.lineWidth=1;c.strokeStyle=mint;c.stroke()
    c.beginPath();c.moveTo(x+4,y+72)
    c.quadraticCurveTo(x+31,y+45,x+35,y+5)
    c.strokeStyle=lineGreen;c.lineWidth=1.4;c.stroke()
    const led=y+73-66*scale
    path(ivory,2,x-5,led,x+15,led)
    text('0',x+47,y+68,9,mint)
  }
  function schematic(v){
    // A stylised airframe and a pair of animated level strips.
    const x=300
    path(mint,1.7,x-66,211,x-15,201,x-8,191,x+8,191,x+15,201,x+66,211,x+14,211,x+7,220,x-7,220,x-14,211,x-66,211)
    path(mint,1.5,x,189,x,215)
    for(const s of [-1,1]){
      const px=x+s*56
      rect(px-4,231,8,35,lineGreen)
      const fill=29*v.power/100
      block(px-2,264-fill,4,fill,mint)
      path(mint,1.6,x+39*s,225,x+28*s,257)
      for(const d of [0,1,2])block(x+s*(10+d*4)-3,229+d*12,6,7,d===0?ivory:mint)
      text(pad(v.power)+'%',px,280,10,mint)
    }
    text('RL 57',x,279,11,mint)
  }
  function overview(v){
    block(0,0,width,height,'#0b1c20')
    path(lineGreen,1.55,1,48,405,48)
    path(lineGreen,1.55,202,2,202,298)
    path(lineGreen,1.55,202,176,405,176)
    text('ПОЛЁТ',17,12,9,mint,'left')
    text('Высота и скорость',90,25,11.5,ivory)
    text('Н '+Math.round(v.alt)+' м',17,39,10,lineGreen,'left')
    text('БОРТ',218,12,9,mint,'left')
    text('Обзор систем',265,25,11.5,ivory)
    text(clock(v),218,39,10,lineGreen,'left')
    rect(337,16,60,18,'#cd9166')
    text('RL  57',367,25,10,'#f2b387')
    horizon(v,107,112,46)
    capsule(heading(v),107,62,35)
    for(const s of [-1,1]){
      const x=s<0?40:174
      path(lineGreen,1.4,x,80,x,151)
      for(let i=0;i<=8;i++)path(mint,1.2,x,80+i*8.8,x+(i%4?4:8)*s,80+i*8.8)
      capsule(Math.round(s<0?v.speed:v.alt),s<0?27:178,113,41)
    }
    gauge(65,193,23,v.g,5,'G')
    gauge(149,193,23,v.mach,2,'M')
    gauge(107,251,32,v.power,100,'PWR')
    chart(240,88,v.speed,1600,'КМ/Ч')
    chart(322,88,v.alt,8000,'М')
    schematic(v)
  }
  function auxiliary(v){
    block(0,0,width,height,'#17232c')
    horizon(v,128,81,66)
    text(Math.round(v.speed),9,17,17,ivory,'left')
    text(Math.round(v.alt),248,17,17,ivory,'right')
    text('КМ/Ч',9,36,12,cyan,'left')
    text('М',248,36,12,cyan,'right')
    text('G '+v.g,9,138,13,mint,'left')
    text(heading(v)+'°',248,138,15,mint,'right')
  }
  function standby(v){
    block(0,0,width,height,'#101d27')
    rect(2,2,296,168,lineGreen,1.8)
    path(lineGreen,1.8,150,2,150,170)
    path(lineGreen,1.8,2,85,298,85)
    for(const [i, [label,value]] of [['КУРС',heading(v)+'°'],['ВРЕМЯ',clock(v)],['КМ/Ч',Math.round(v.speed)],['М',Math.round(v.alt)]].entries()){
      const x=75+(i%2)*150,y=22+Math.floor(i/2)*85
      text(label,x,y,17,mint)
      text(value,x,y+34,26,ivory)
    }
  }
  const paint={left:dial,right:overview,miniRight:auxiliary,standby}[role]
  return v=>{
    c.save()
    c.scale(w/width,h/height)
    c.lineJoin='round';c.textBaseline='middle'
    paint(v)
    c.restore()
  }
}
