import * as T from 'three'
import {flightGlass,opticalReadout} from './flightGlass.js'

// A luminous, original flight display painted on a separate combiner. Both
// the markings and the secondary reflection are attached to the optics.
function flightData(ctx,s){
  const c=ctx
  c.clearRect(0,0,512,512)
  c.strokeStyle=c.fillStyle='#ffffff'
  c.lineWidth=2.7
  c.lineCap='round'
  c.lineJoin='round'
  c.font='500 20px Menlo, monospace'
  c.textAlign='center';c.textBaseline='middle'
  const text=(str,x,y)=>c.fillText(String(str),x,y)
  function path(...a){c.beginPath();c.moveTo(a[0],a[1]);for(let k=2;k<a.length;k+=2)c.lineTo(a[k],a[k+1]);c.stroke()}
  c.save()
  const hdg=(-s.heading*180/Math.PI+360)%360
  const cy=177
  c.beginPath();c.rect(99,34,314,67);c.clip()
  for(let i=-6;i<=6;i++){
    const deg=Math.floor(hdg)+i
    const x=256+28*(deg-hdg)
    const major=deg%5===0
    path(x,83,x,major?66:74)
    if(major&&Math.abs(x-256)<136)text(String((deg+360)%360).padStart(3,'0'),x,51)
  }
  c.restore()
  path(246,103,256,88,266,103)
  c.save()
  c.beginPath();c.rect(121,108,270,254);c.clip()
  c.translate(256,cy);c.rotate(s.bank)
  for(let i=-90;i<=90;i+=5){
    const a=s.pitch-i*Math.PI/180
    if(Math.abs(a)>.4)continue
    const y=2.48*512*Math.tan(a)
    if(y< -240||y>300)continue
    const span=i?72:130
    c.setLineDash(i<0?[11,8]:[])
    for(const d of [-1,1]){
      path(d*23,y,d*span,y,d*span,y+Math.sign(i)*8)
      // Leave a complete glyph or none as the ladder rotates out of view.
      const dx=d*96*Math.cos(s.bank)-y*Math.sin(s.bank)
      const dy=cy+d*96*Math.sin(s.bank)+y*Math.cos(s.bank)
      if(i&&Math.abs(dx)<114&&dy>129&&dy<339)text(i,d*96,y)
    }
  }
  c.restore()
  const speed=s.speed*3.6,alt=s.altitude
  for(const side of [-1,1]){
    const x=256+side*142,full=side<0?speed:alt,unit=side<0?10:50
    const v=full/unit
    c.lineWidth=2.7
    path(x,120,x,360)
    for(let i=-6;i<=6;i++){
      const y=231+(v-Math.floor(v)-i)*20
      if(y<118||y>356||Math.abs(y-231)<21)continue
      const number=i+Math.floor(v)
      const major=number%5===0
      path(x,y,x+side*(major?16:8),y)
      if(major&&Math.abs(y-231)>31)text(number*unit,x+side*48,y)
    }
    c.strokeRect(x+(side<0?-74:-3),215,77,32)
    text(Math.round(full),x+side*35,232)
  }
  c.lineWidth=3
  path(208,cy+35,237,cy+35,249,cy+42,256,cy+35,263,cy+42,275,cy+35,304,cy+35)
  path(256,cy+19,256,cy+28)
  c.lineWidth=2.5
  c.beginPath();c.arc(256,377,53,Math.PI*.18,Math.PI*.82);c.stroke()
  for(let deg=-60;deg<=60;deg+=15){
    const a=deg*Math.PI/180,k=deg%30===0?66:60
    path(256+53*Math.sin(a),377+53*Math.cos(a),256+k*Math.sin(a),377+k*Math.cos(a))
  }
  c.save();c.translate(256,377);c.rotate(s.bank)
  path(-6,44,0,51,6,44);c.restore()
  text('M '+(s.mach??s.speed/340).toFixed(2),112,388)
  text((s.normalG??1).toFixed(1)+' G',399,388)
  text('NAV',110,421)
}

export function combiner(root,su,trim,edge){
  if(!su)return flightGlass(root,trim,edge)
  const lens=new T.Group()
  lens.position.set(0,-.205,-.745)
  lens.rotation.x=-.055
  const w=.163,h=.253
  const shape=new T.Shape()
  shape.moveTo(-.107,0)
  shape.bezierCurveTo(-.156,.035,-.191,.171,-.116,.226)
  shape.lineTo(-.093,h)
  shape.lineTo(.093,h)
  shape.lineTo(.116,.226)
  shape.bezierCurveTo(.191,.171,.156,.035,.107,0)
  shape.closePath()
  const glass=new T.Mesh(new T.ShapeGeometry(shape,24),new T.MeshPhysicalMaterial({
    roughness:.225,color:0x284343,specularIntensity:.62,envMapIntensity:.72,
    metalness:.04,side:T.DoubleSide,transparent:true,opacity:.135,depthWrite:false
  }))
  glass.renderOrder=9
  lens.add(glass)
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=512
  const ctx=canvas.getContext('2d'),map=new T.CanvasTexture(canvas)
  const lit=opticalReadout(map,.22,.395)
  const screen=new T.Mesh(new T.PlaneGeometry(2*w*.96,h*.937),lit)
  screen.position.set(0,h*.497,.0045);screen.renderOrder=11
  const echo=new T.Mesh(screen.geometry,new T.MeshBasicMaterial({map,transparent:true,depthWrite:false,toneMapped:false,
    color:0x94efc0,opacity:.035,blending:T.AdditiveBlending}))
  echo.position.set(.0013,h*.5,-.0086);echo.renderOrder=10
  lens.add(screen,echo)
  root.add(lens)
  const path=shape.getPoints(25).map(p=>[p.x,p.y-.205,-.745-p.y*.055])
  edge.pipe(path.map(([x,y,z])=>[x,y-.001,z+.002]),.001,0x91b1b3,84)
  for(const s of [-1,1]){
    const x=w*s
    const side=[ [s*.095,-.212,-.718],[s*.129,-.177,-.727],[s*.155,-.125,-.74],[s*.164,-.073,-.749] ]
    trim.pipe(side,.0095,0x1e262d,22)
    edge.pipe(side.map(([x,y,z])=>[x+s*.007,y,z-.013]),.0055,0x8b999e,22)
    trim.block(s*.163,-.082,-.749,.014,.036,.027,0x323940,0,0,-s*.08)
    edge.add(new T.CylinderGeometry(.004,.004,.004,10).rotateX(Math.PI/2).translate(s*.163,-.082,-.734),0x8b999e)
    trim.block(x*.8,-.201,-.73,.034,.047,.097,0x262b2e,0,0,s*.087)
    edge.block(x*.82,-.179,-.723,.019,.028,.064,0x464c51,.022,0,s*.18)
    for(const z of [-.704,-.727,-.745])edge.screw(x*.82,-.164,z,.004)
  }
  trim.block(0,-.217,-.734,w*1.82,.034,.105,0x182127)
  edge.block(0,-.197,-.705,w*1.56,.006,.018,0x363f40)
  let delay=0,last=''
  return (state,dt)=>{
    delay-=dt
    if(delay>1e-6)return
    const key=[state.speed,state.altitude,state.heading,state.pitch,state.bank].join('|')
    if(last===key)return
    last=key;delay=1/30+Math.max(-1/60,delay)
    flightData(ctx,state)
    map.needsUpdate=true
  }
}
