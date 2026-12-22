import * as T from 'three'
import {mix,texture,vec3,vec4} from 'three/tsl'

// A milled arch with a recessed, lightly tinted optical surface. All parts
// stay in the cockpit's coordinate system as the player looks around.
function arch(root,trim,edge){
  const base=-.251,depth=-.747
  function outline(inset){
    const path=new T.Shape()
    const x=.123-inset,t=.234-inset
    path.moveTo(-x*.833,0)
    path.bezierCurveTo(-x*1.019,.047,-x,.079,-x*.958,.121)
    path.bezierCurveTo(-x*.899,t-.029,-x*.765,t,-x*.495,t)
    path.lineTo(x*.495,t)
    path.bezierCurveTo(x*.765,t,x*.899,t-.029,x*.958,.121)
    path.bezierCurveTo(x,.079,x*1.019,.047,x*.833,0)
    return path
  }
  const outer=outline(0),inner=outline(.014)
  // Join matching arcs in reverse order, leaving the foot open.
  function band(a,b,z,d,bevel,paint){
    const contour=a.getPoints(22).concat(b.getPoints(22).reverse())
    const g=new T.ExtrudeGeometry(new T.Shape(contour),{depth:d,bevelEnabled:true,
      bevelThickness:bevel,bevelSize:bevel,bevelSegments:3})
    trim.add(g.translate(0,base,z),paint)
  }
  band(outer,inner,depth-.016,.018,.0017,0x171e29)
  band(outline(.002),outline(.0115),depth+.002,.0021,.00055,0x252c38)
  band(outline(.013),outline(.0165),depth-.009,.008,.00055,0x0f141d)
  const rim=outer.getPoints(28).map(p=>[p.x,base+p.y,depth+.002])
  edge.pipe(rim,.00075,0x455365,84)
  const lens=new T.Mesh(new T.ShapeGeometry(inner,36),new T.MeshPhysicalMaterial({
    color:0x284343,metalness:.04,specularIntensity:.62,envMapIntensity:.72,
    roughness:.225,side:T.DoubleSide,opacity:.104,transparent:true,depthWrite:false
  }))
  lens.position.set(0,base,depth-.006)
  lens.renderOrder=9
  root.add(lens)
  for(const s of [-1,1]){
    const p=(x,y,z)=>[s*x,base+y,depth+z]
    // The cutaways in the side flanges let a strip of sky show through.
    const foot=p(.137,.006,.019),toe=p(.115,.003,.022)
    const elbow=p(.123,.074,.009),joint=p(.117,.142,.003)
    trim.patch(foot,p(.13,.004,.036),p(.121,.084,.01),elbow,0x313b49)
    trim.patch(elbow,p(.121,.084,.01),p(.119,.123,.009),joint,0x2a3442)
    trim.pipe([foot,elbow,joint],.0049,0x252c38,20)
    trim.pipe([toe,p(.118,.043,.012),p(.114,.104,.006)],.0039,0x151923,16)
    trim.pipe([p(.101,.009,.018),p(.119,.053,.01),elbow],.0029,0x38414e,12)
    edge.pipe([p(.14,.005,.018),p(.127,.068,.008),p(.12,.12,.008)],.00086,0x64717d,18)
    trim.block(...p(.117,.124,.005),.012,.017,.012,0x252d38,0,0,s*.148)
    trim.block(...p(.12,.007,-.002),.046,.024,.068,0x161c26,.05,0,s*.03)
    edge.block(...p(.127,.015,.018),.024,.004,.033,0x444e5b)
    for(const z of [.008,.025])edge.screw(...p(.128,.017,z),.0027)
  }
  trim.block(0,base+.001,depth-.003,.235,.012,.065,0x151c23)
  trim.block(0,base+.008,depth+.027,.215,.004,.012,0x2a3138)
  edge.block(0,base+.009,depth+.028,.152,.001,.003,0x4a5360)
}

function paint(c,v){
  const cx=320,cy=214
  c.clearRect(0,0,640,430)
  c.lineWidth=1.67
  c.strokeStyle=c.fillStyle='#ffffff'
  c.textBaseline='middle'
  c.lineJoin='round'
  c.lineCap='round'
  const text=(str,x,y,size=14,align='center')=>{
    c.font='500 '+size+'px Menlo,monospace'
    c.textAlign=align;c.fillText(String(str),x,y)
  }
  function line(...a){
    c.beginPath();c.moveTo(a[0],a[1])
    for(let j=2;j<a.length;j+=2)c.lineTo(a[j],a[j+1])
    c.stroke()
  }
  // Graduations move past the stationary headings and readouts.
  const heading=(-v.heading*180/Math.PI+360)%360
  for(let i=-5;i<=5;i++){
    const value=Math.floor(heading)+i, x=cx+19*(value-heading)
    if(Math.abs(x-cx)>98)continue
    line(x,53,x,value%5===0?46:50)
    if(value%5===0&&Math.abs(cx-x)>29)text(String((value+360)%360).padStart(3,'0'),x,34,13)
  }
  text(String(Math.round(heading)%360).padStart(3,'0'),cx,32,19)
  line(cx-5,42,cx,47,cx+5,42)
  for(const s of [-1,1]){
    const x=cx+s*181,a=x+s*55
    const value=s<0?v.speed*3.6:v.altitude,unit=s<0?10:50
    line(x-s*12,59,x,59,x,371,x-s*12,371)
    for(let j=-10;j<=10;j++){
      const y=cy-((j+Math.floor(value/unit))-value/unit)*11
      line(x+s*5,y,x+s*((j+Math.floor(value/unit))%5?10:16),y)
    }
    for(const y of [101,171,256,326])line(x,y,x-s*6,y)
    text(s<0?'KM/H':'ALT',a,cy-23,14)
    line(x+s*21,cy,x+s*32,cy-12,x+s*92,cy-12,x+s*92,cy+12,x+s*32,cy+12,x+s*21,cy)
    text(Math.round(value),x+s*60,cy+.5,18)
  }
  c.save()
  c.beginPath();c.rect(194,84,252,256);c.clip()
  c.translate(cx,cy)
  c.rotate(v.bank)
  const cs=Math.cos(v.bank),sn=Math.sin(v.bank)
  for(let i=-80;i<=80;i+=5){
    const offset=v.pitch-i*Math.PI/180
    if(Math.abs(offset)>.32)continue
    const y=645*Math.tan(offset)
    if(Math.abs(y)>142)continue
    c.setLineDash(i<0?[5.5,5]:[])
    for(const s of [-1,1]){
      line(s*44,y,s*(i?85:105),y)
      if(i){
        line(s*85,y,s*85,y+Math.sign(i)*5)
        // Skip an entire label as its envelope crosses the optical frame.
        const x=s*101,dx=Math.abs(x*cs-y*sn),dy=x*sn+y*cs
        if(Math.abs(dy)<114 && dx<112-Math.max(0,-dy-51)*.44)text(i,x,y,11)
      }
    }
  }
  c.restore()
  c.lineWidth=2
  line(cx-25,cy,cx-16,cy,cx-11,cy+6,cx-6,cy)
  line(cx+6,cy,cx+11,cy+6,cx+16,cy,cx+25,cy)
  c.beginPath();c.arc(cx,cy,5,0,Math.PI*2);c.stroke()
  line(cx,cy-5,cx,cy-11)
}

export function opticalReadout(map,spread=0,glow=.57){
  // Upload one line mask. Its mip levels provide both a narrow shadow on
  // bright cloud and a much wider, low-energy bloom on dark backgrounds.
  // The smaller projected readout needs slightly coarser levels.
  const mask=texture(map)
  const ink=mask.a.mul(1.25).saturate()
  const shoulder=mask.level(1.7+spread).a.mul(1.98).saturate()
  const bloom=mask.level(3.55+spread).a.mul(glow).saturate()
  const shade=mix(vec3(.22,.96,.52),vec3(.006,.055,.052),shoulder.mul(4).saturate())
  const phosphor=mix(shade,vec3(.29,1,.515),ink.smoothstep(.02,.93))
  const material=new T.MeshBasicNodeMaterial({name:'Cinder Sky • optical readout',
    transparent:true,depthWrite:false,toneMapped:false})
  material.colorNode=vec4(phosphor,ink.add(shoulder.mul(.865)).add(bloom).saturate())
  return material
}

export function flightGlass(root,trim,edge){
  arch(root,trim,edge)
  const canvas=document.createElement('canvas')
  canvas.width=800;canvas.height=538
  const c=canvas.getContext('2d')
  c.scale(canvas.width/640,canvas.height/430)
  const map=new T.CanvasTexture(canvas)
  const material=opticalReadout(map)
  const group=new T.Mesh(new T.PlaneGeometry(.357,.24),material)
  group.renderOrder=13
  root.add(group)
  let last='',remaining=0,mode
  return (v,dt)=>{
    if(v.flight!==mode){
      mode=v.flight
      group.position.set(0,mode?-.118:-.117,mode?-.59:-.708)
      group.scale.setScalar(mode?1:.624)
    }
    remaining-=dt
    if(remaining>1e-6)return
    const key=[v.speed,v.altitude,v.heading,v.pitch,v.bank].join('|')
    if(key===last)return
    last=key
    remaining=1/30+Math.max(-1/60,remaining)
    paint(c,v)
    map.needsUpdate=true
  }
}
