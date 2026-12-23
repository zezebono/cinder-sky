import {t} from './i18n.js'
import {supportsTouch} from './controlSettings.js'
// Cinder Sky's screen-space instruments. All coordinates refer to a 1080-high
// flight frame, except for the separately scaled, touch-safe corner groups.
import {instrumentPose} from './maneuvers.js'
import {createSquadHUD,callSign} from './squadHud.js'
const DEG=180/Math.PI, TAU=2*Math.PI
const ink='#6dff89', hot='#b2ffb9', ice='#79faff', shade='rgba(0,30,17,.78)'
const wrap=n=>(n%360+360)%360
const pad=(n,k=2)=>String(n).padStart(k,'0')
const ranges=[10,5,2,1]
const bayText={idle:'RDY',opening:'OPN',open:'OPEN',release:'OUT',closing:'CLS'}
// Top views of the game's GLBs, baked by web/alpine/draw_icons.py.
const silhouettes=[
  { // f22
    skin:new Path2D('M1.3 48.5 5 50.2 8.5 48.7 8.5 53.7 17.8 64 30 60.4 29.7 51.9 20.4 43.5 20.3 40.4 40.3 34.7 45.9 28.9 45.9 22 14.5 -6.8 12.9 -25.6 5.8 -32.2 4.3 -53.3 2.8 -58.7 0 -64 -2.8 -58.7 -4.3 -53.3 -5.8 -32.2 -12.9 -25.6 -14.5 -6.8 -45.9 22 -45.9 28.9 -40.3 34.7 -20.3 40.4 -20.4 43.5 -29.7 51.9 -30 60.4 -17.8 64 -8.5 53.7 -8.5 48.7 -5 50.2 -1.3 48.5 0 53.7Z'),
    body:new Path2D('M1.8 47 10.5 47 14.4 42 18.7 10.8 13.1 -11.4 6.3 -27.4 4.4 -52.4 0 -64 -4.4 -52.4 -6.3 -27.4 -13.1 -11.4 -18.7 10.8 -14.4 42 -10.5 47 -1.8 47 0 53.7Z'),
    ridge:new Path2D('M3.6 28.3 5.7 28.3 9.1 25 9.8 20.4 4 -39.9 2.6 -46.2 0 -49.7 -2.6 -46.2 -4 -39.9 -9.8 20.4 -9.1 25 -5.7 28.3 -3.6 28.3 0 25Z'),
    glass:new Path2D('M2.7 -27.1 3.7 -34.1 2.7 -42.2 0 -46.2 -2.7 -42.2 -3.7 -34.1 -2.7 -27.1 0 -23.9Z'),
    fins:new Path2D('M12.8 24 11.1 37.8 12.8 52.8 20.4 43.2 20.4 34.1ZM-12.8 24 -11.1 37.8 -12.8 52.8 -20.4 43.2 -20.4 34.1Z'),
    flaps:new Path2D('M17.9 41.1 40.3 34.7 43.8 31.3 43.8 27.9 40.3 29.4 17.9 27.2ZM-17.9 41.1 -40.3 34.7 -43.8 31.3 -43.8 27.9 -40.3 29.4 -17.9 27.2Z'),
    aft:new Path2D('M1.1 44.5 1.5 48.6 5 50.2 8.6 48.6 10.7 43.7ZM-1.1 44.5 -1.5 48.6 -5 50.2 -8.6 48.6 -10.7 43.7Z'),
  },
  { // su57
    skin:new Path2D('M3.1 56.3 5 47 7 53.6 12.5 53.7 14.5 46 16 57 32.1 54.6 33.7 49.3 24 39.9 44.6 36.9 47.8 33.2 47.8 28.1 42.2 21.4 21.4 0.5 17 -15.5 7 -25.7 4 -50.3 0 -64 -4 -50.3 -7 -25.7 -17 -15.5 -21.4 0.5 -42.2 21.4 -47.8 28.1 -47.8 33.2 -44.6 36.9 -24 39.9 -33.7 49.3 -32.1 54.6 -16 57 -14.5 46 -12.5 53.7 -7 53.6 -5 47 -3.1 56.3 0 64Z'),
    body:new Path2D('M4.8 47.8 13.7 45.5 22.6 39 21.5 0.7 17 -15.5 6.5 -26.6 4 -50.3 0 -64 -4 -50.3 -6.5 -26.6 -17 -15.5 -21.5 0.7 -22.6 39 -13.7 45.5 -4.8 47.8 0 64Z'),
    ridge:new Path2D('M-3.1 -48.5 -5.8 -25.4 -7.2 -23.3 -5.1 -18 -5.8 19.8 -3.2 29.2 0 32.3 3.2 29.2 5.8 19.8 5.1 -18 7.2 -23.3 5.8 -25.4 3.1 -48.5 0 -54.9Z'),
    glass:new Path2D('M2.7 -31.3 3.7 -39.1 2.7 -45.6 0 -48.6 -2.7 -45.6 -3.7 -39.1 -2.7 -31.3 0 -27.8Z'),
    fins:new Path2D('M15.6 25.9 13.9 35.5 15.6 52.1 21.6 47.8 21.6 41.8ZM-15.6 25.9 -13.9 35.5 -15.6 52.1 -21.6 47.8 -21.6 41.8Z'),
    flaps:new Path2D('M19.4 40.6 44.5 37 45.6 32.8 19.4 27.7ZM-19.4 40.6 -44.5 37 -45.6 32.8 -19.4 27.7Z'),
    aft:new Path2D('M6 53.3 12.5 53.7 14.5 41.7 5.1 41.7ZM-14.5 41.7 -12.5 53.7 -6 53.3 -5.1 41.7Z'),
  }
]

// Same scale and Z centre as draw_icons.py. Nose/body boundaries follow the
// GLB panels. The mirrored masks follow the two different tail and fin roots.
const faultMasks=[
  {
    scale:6.70682,center:-.31348,
    nose:new Path2D('M-17 -66H17V-23.4H-17Z'),
    body:new Path2D('M-16.7 -23.4H16.7V17.5H3.7V31.6H-3.7V17.5H-16.7Z'),
    wing:new Path2D('M16.7 -12H50V40.4H20.4L16.7 29Z'),
    tail:new Path2D('M12.8 24L16.7 29 20.4 40.4H34V66H8.5V48.7L11.8 31.6Z'),
    engine:new Path2D('M3.7 17.5H16.7V29L12.8 24 11.8 31.6 8.5 48.7V66H0V31.6H3.7Z')
  },{
    scale:6.45552,center:-.734,
    nose:new Path2D('M-19 -66H19V-19.8H-19Z'),
    body:new Path2D('M-18.5 -19.8H18.5V19.6H3.6V33.1H-3.6V19.6H-18.5Z'),
    wing:new Path2D('M18.5 -16H50V39.9H24L18.5 31Z'),
    tail:new Path2D('M15.6 25.9L18.5 31 24 39.9H36V60H14.5L14.3 33.1Z'),
    engine:new Path2D('M3.6 19.6H18.5V31L15.6 25.9 14.3 33.1 14.5 60V66H0V33.1H3.6Z')
  }
]
const faultLabels=[['roll','ROLL'],['pitch','PITCH'],['yaw','YAW'],['thrust','THR'],['drag','DRAG']]
const alertRed='#ff655d'
const edgeAmber='#ffdc82'
const lockBreak={terrain:'MASKED',turn:'TURN',accel:'SPEED',brake:'BRAKE',extend:'BREAK AWAY',range:'RANGE',angle:'ANGLE',evade:'EVADE',sight:'SIGHT'}
const located=p=>p?.rival&&!p.covered&&p.phase!=='hidden'&&p.phase!=='destroyed'&&p.phase!=='pending'
const echoLifetime=2

export function createHUD(canvas) {
  const c=canvas.getContext('2d')
  const squad=createSquadHUD(canvas,c,label,stroke)
  const mapButton=document.getElementById('hudRange')
  const coarse=matchMedia('(pointer:coarse)')
  const stock=[{},{}],track=[]
  const fixes=new Map()
  let generation,roster,tiltMode,menuBottom=0
  let kind='medium'
  let time,distance,x,y,phase,zoom,flash,width,height,scale,ratio,touch,corner,inset,bottom,side
  function reset(){
    squad.sync(null)
    fixes.clear()
    time=distance=x=y=zoom=flash=0
    track.length=0
    for(const item of stock)Object.assign(item,{medium:80,short:40})
    phase='idle'
    canvas.dataset.range=ranges[zoom]
    canvas.dataset.stock=120
    canvas.dataset.medium=80
    canvas.dataset.short=40
    canvas.dataset.kind=kind
  }
  reset()
  function range(){
    zoom=(zoom+1)%ranges.length
    canvas.dataset.range=ranges[zoom]
  }
  function resize(){
    width=innerWidth;height=innerHeight;touch=supportsTouch(coarse);ratio=devicePixelRatio
    tiltMode=document.body?.dataset?.tilt
    const pixel=Math.min(ratio,2,Math.sqrt(2250000/(width*height)))
    canvas.width=Math.round(width*pixel)
    canvas.height=Math.round(height*pixel)
    scale=Math.min(width/1280,height/1080)
    corner=Math.min(width/660,height/720,Math.max(.53,scale))
    inset=Math.min(width*.05,height*.093)
    bottom=height-Math.max(touch?65:0,Math.min(width*.055,height*.05))
    if(tiltMode){
      // The touch strip can grow to three rows on narrow phones. Read the
      // actual layout on changes only, including the device's safe inset.
      const bar=document.getElementById('pilotControls')?.getBoundingClientRect()
      if(bar?.height)bottom=Math.min(bottom,bar.top-6)
      menuBottom=document.getElementById('hudMenu')?.getBoundingClientRect().bottom??0
    }
    side=Math.min(300*corner,height*.285,width*.315)
    if(mapButton)Object.assign(mapButton.style,{position:'absolute',left:inset+'px',
      top:(bottom-side)+'px',width:side+'px',height:side+'px'})
  }
  // Two passes keep thin strokes legible over snow, sun and dark metal.
  function stroke(color=ink,w=2,path){
    c.strokeStyle=shade;c.lineWidth=w+2.4
    if(path)c.stroke(path);else c.stroke()
    c.strokeStyle=color;c.lineWidth=w
    if(path)c.stroke(path);else c.stroke()
  }
  function label(str,x,y,size=24,align='center',color=ink){
    c.font='500 '+size+'px "Helvetica Neue", Arial, sans-serif'
    c.textAlign=align;c.lineWidth=Math.max(2.55,size*.122)
    if(typeof str==='string')str=t(str)
    c.strokeStyle=shade;c.strokeText(str,x,y)
    c.fillStyle=color;c.fillText(str,x,y)
  }
  function line(x1,y1,x2,y2){c.moveTo(x1,y1);c.lineTo(x2,y2)}
  function clock(left,top,k,focus){
    c.save();c.translate(left,top);c.scale(k,k)
    const t=Math.floor(time*100)
    label('TIME',0,0,24,'left')
    label(pad(Math.floor(t/6000))+"′"+pad(Math.floor(t/100)%60)+'″'+pad(t%100),95,0,25,'left',hot)
    label(focus?'TGT':'DIST',0,32,24,'left')
    const d=located(focus)?focus.distance+' M':'—'
    label(focus?d:(distance/1000).toFixed(2)+' KM',95,32,24,'left',hot)
    c.restore()
  }
  function missileContact(m,heading,unit,k,mx,my,show,secondary=false){
    if(!m?.active)return
    const cos=Math.cos(heading),sin=Math.sin(heading)
    const dx=unit*(m.dx*cos-m.dz*sin),dy=unit*(m.dz*cos+m.dx*sin)
    // The contact pip stays at true scale. If it leaves the map, intersect
    // its bearing with the rectangular bezel, as the compass is off-centre.
    const f=Math.min(1,144/Math.abs(dx),(dy>0?101:187)/Math.abs(dy))
    const x=f*dx,y=f*dy
    const angle=heading+Math.atan2(m.vx,-m.vz)
    // Extra inbound weapons stay at their radar positions. Only the closest
    // one gets a large callout and the corresponding time-to-impact alert.
    if(secondary){
      c.save();c.translate(x,y);c.rotate(angle);c.scale(k,k)
      c.beginPath();line(0,-8,0,12)
      c.moveTo(-5,-1);c.lineTo(0,-10);c.lineTo(5,-1)
      stroke('#ffcf49',3.7)
      c.restore()
      return
    }
    // Keep the larger symbol off the player and the rival. On a wide map
    // the whole approach can be less than ten pixels. Fan out the callout
    // and use a thin leader back to the actual pip in that case.
    const radius=17*k
    const limit=(v,a,b)=>Math.max(a+radius,Math.min(b-radius,v))
    // A constant scale for the callout keeps it advancing monotonically
    // as the range closes, including the 1 km and 2 km zoom levels.
    let px=limit(x,-150,150)
    const py=limit(y*Math.max(1,ranges[zoom]*.54),-149,107)
    const clearance=a=>Math.min(Math.hypot(a,py)-17-radius,
      show?Math.hypot(a-mx,py-my)-42*k:Infinity)
    const spread=Math.max(0,Math.min(1,1-clearance(px)/(44*k)))
    if(spread>0){
      const dir=Math.cos(angle)>=0?1:-1
      const offset=46*k*spread*spread*(3-2*spread)
      // Prefer the same flank as the missile crosses the aircraft.
      for(const sign of [dir,-dir,2*dir,-2*dir]){
        px=limit(x+sign*offset,-150,150)
        if(clearance(px)>=0)break
      }
    }
    const color=m.status==='passed'?'#c4e8ee':'#ffcf49'
    c.save()
    if(Math.hypot(px-x,py-y)>3){
      c.beginPath();line(x,y,px,py);stroke(color,1.8*k)
      c.beginPath();c.arc(x,y,3.4*k,0,TAU)
      c.fillStyle=color;c.fill();c.strokeStyle='#3d1706';c.lineWidth=1.6;c.stroke()
    }
    if(f<1){
      c.save();c.translate(x,y);c.rotate(Math.atan2(x,-y))
      c.beginPath();c.moveTo(-7,7);c.lineTo(0,0);c.lineTo(7,7);stroke(color,3)
      c.restore()
    }
    c.translate(px,py);c.rotate(angle);c.scale(k,k)
    c.beginPath();line(0,8,0,16);stroke(color,3)
    c.beginPath()
    c.moveTo(0,-15);c.lineTo(5,-3);c.lineTo(5,3)
    c.lineTo(9,9);c.lineTo(0,6);c.lineTo(-9,9);c.lineTo(-5,3);c.lineTo(-5,-3)
    c.closePath();c.fillStyle=color;c.fill()
    c.strokeStyle='#341203';c.lineWidth=5;c.stroke()
    c.strokeStyle='#fff7d6';c.lineWidth=1.7;c.stroke()
    c.restore()
  }
  // Only a visible observation may move a radar fix. Store world positions,
  // so turning our jet or switching targets never moves a hidden aircraft.
  function remember(key,contact){
    if(!Number.isFinite(contact.dx)||!Number.isFinite(contact.dz))return
    let fix=fixes.get(key)
    if(!fix)fixes.set(key,fix={})
    fix.east=x+contact.dx
    fix.south=y+contact.dz
    fix.time=time
  }
  function observe(cue){
    const group=cue?.squad
    if(group!==roster||generation!==cue?.trackGeneration||!cue?.rival||cue.phase==='destroyed'){
      fixes.clear()
      generation=cue?.trackGeneration
      roster=group
    }
    if(!cue?.rival||cue.phase==='destroyed')return
    if(group){
      for(const jet of group.contacts)if(!jet.covered)remember(jet.slot,jet)
    }else if(located(cue))remember(cue.rival,cue)
  }
  function compass(left,bottom,side,state){
    const {heading,east,south,drawMap}=state
    // The practice companion and the path use the same game map.
    const r=side/300, unit=144/(ranges[zoom]*1000)
    c.save();c.translate(left,bottom-side);c.scale(r,r)
    c.beginPath();c.rect(0,0,300,300)
    c.fillStyle='rgba(2,40,24,.41)';c.fill()
    stroke('#6bea88',1.6)
    c.clip()
    c.translate(150,193)
    if(drawMap){
      c.save()
      c.rotate(heading)
      drawMap(c,east,south,unit)
      c.restore()
    }
    c.beginPath()
    for(const rad of [36,72,144]){c.moveTo(rad,0);c.arc(0,0,rad,0,TAU)}
    line(-150,0,150,0);line(0,-193,0,107)
    line(0,0,-140,-193);line(0,0,140,-193)
    c.strokeStyle='#69fd8294';c.lineWidth=1.45;c.stroke()
    c.save();c.rotate(heading)
    const boundary=state.boundary
    if(boundary&&Math.abs(boundary.margin)*unit<248){
      // Keep the perimeter at terrain scale, even where radar contacts
      // are spread apart for readability. The map bezel clips the box.
      const a=boundary.arena
      c.beginPath()
      c.rect((a.west-east)*unit,(a.north-south)*unit,(a.east-a.west)*unit,(a.south-a.north)*unit)
      c.setLineDash([12,6])
      stroke(boundary.outside?alertRed:boundary.warning?edgeAmber:'#ffdc8299',2.5)
      c.setLineDash([])
    }
    c.beginPath()
    for(let i=0;i<36;i++){
      line(0,-144,0,i%3===0?-135:-140)
      c.rotate(TAU/36)
    }
    c.strokeStyle='#85ff9eca';c.stroke()
    c.beginPath();c.moveTo(0,0)
    for(let i=track.length-1;i>=0;i--){
      const point=track[i]
      c.lineTo((point.x-x)*unit,(point.y-y)*unit)
    }
    c.setLineDash([6,5]);stroke(ice,2.6);c.setLineDash([])
    // Departure point, only while it's on this part of the path display.
    if(Math.hypot(x,y)*unit>28&&Math.hypot(x,y)*unit<240){
      c.save();c.translate(-x*unit,-y*unit);c.rotate(-heading)
      c.beginPath();c.moveTo(0,-7);c.lineTo(7,0);c.lineTo(0,7);c.lineTo(-7,0)
      c.closePath();stroke(ice,2.4);c.restore()
    }
    c.restore()
    const cue=state.focus
    const show=located(cue)
    const k=Math.min(1.35,Math.max(.9,.57/r))
    const cos=Math.cos(heading),sin=Math.sin(heading)
    function radarPoint(contact){
      // Same map rotation as the terrain. Expand the innermost ring so
      // nearby contacts still move without hiding under the player icon.
      const dx=unit*(contact.dx*cos-contact.dz*sin),dy=unit*(contact.dz*cos+contact.dx*sin)
      const length=Math.hypot(dx,dy)
      const ux=length?dx/length:0,uy=length?dy/length:-1
      const margin=32*k
      const limit=Math.min(144,(150-margin)/Math.abs(ux),(uy>0?107-margin:193-margin)/Math.abs(uy))
      const radius=Math.min(limit,Math.max(length,21+21*k+.36*length))
      return {x:ux*radius,y:uy*radius,edge:length>limit}
    }
    function echo(key){
      const fix=fixes.get(key)
      if(!fix)return
      const age=time-fix.time
      if(age<0||age>=echoLifetime)return
      const point=radarPoint({dx:fix.east-east,dz:fix.south-south})
      c.save()
      c.translate(point.x,point.y);c.scale(k,k)
      c.globalAlpha=.83*(1-age/echoLifetime)
      c.beginPath()
      c.setLineDash([5,4])
      c.arc(0,0,11,0,TAU)
      stroke('#ffbc82',2.8)
      c.restore()
    }
    const {x:mx,y:my,edge}=show?radarPoint(cue):{x:0,y:0}
    for(let i=0;i<4;i++){
      const a=heading+i*Math.PI/2
      const dx=Math.sin(a),dy=-Math.cos(a)
      let length=dy>0?Math.min(126,92/dy):126
      if(show&&Math.hypot(dx*length-mx,dy*length-my)<34*k)
        length=Math.hypot(mx,my)-34*k
      if(length<34)continue
      label('NESW'[i],dx*length,dy*length,r<.5?25:20,'center',i===0?hot:ink)
    }
    const glow=c.createRadialGradient(0,2,0,0,2,33)
    glow.addColorStop(0,'#75ff75b3');glow.addColorStop(1,'#63ff6900')
    c.fillStyle=glow;c.fillRect(-33,-31,66,66)
    c.beginPath();c.moveTo(0,-16);c.lineTo(10,13);c.lineTo(0,8);c.lineTo(-10,13);c.closePath()
    c.fillStyle=hot;c.fill();c.strokeStyle=ink;c.lineWidth=2;c.stroke()
    const shift=show&&mx>10&&my<-126
    label(ranges[zoom]+' KM',shift?-136:136,-170,r<.5?25:20,shift?'left':'right',hot)
    if(cue?.rival&&!show&&cue.phase!=='destroyed')echo(cue.squad?.target??cue.rival)
    if(cue?.squad)squad.radar(cue.squad,radarPoint,heading,k,mx,my,echo)
    if(show){
      // Heading and bearing are independent. The plane faces the way the
      // rival is moving. The outer chevron points beyond the map frame.
      c.save();c.translate(mx,my);c.scale(k,k)
      const locked=cue.locked??(cue.phase==='locked')
      c.save();c.rotate(heading-(cue.yaw??heading))
      c.beginPath()
      c.moveTo(0,-15);c.lineTo(4,-5);c.lineTo(14,5);c.lineTo(14,9)
      c.lineTo(4,6);c.lineTo(6,13);c.lineTo(0,10);c.lineTo(-6,13)
      c.lineTo(-4,6);c.lineTo(-14,9);c.lineTo(-14,5);c.lineTo(-4,-5)
      c.closePath()
      c.fillStyle=locked?'#ff382e':'#ff753b';c.fill()
      c.strokeStyle='#340e0a';c.lineWidth=5;c.stroke()
      c.strokeStyle='#fff0cf';c.lineWidth=1.8;c.stroke()
      c.restore()
      if(locked){
        c.beginPath()
        for(const x of [-19,19])for(const y of [-19,19]){
          c.moveTo(.48*x,y);c.lineTo(x,y);c.lineTo(x,.48*y)
        }
        stroke('#ff5d48',3.4)
      }
      if(edge){
        c.rotate(Math.atan2(mx,-my))
        c.beginPath();c.moveTo(-9,-22);c.lineTo(0,-29);c.lineTo(9,-22)
        stroke('#ffbb61',4)
      }
      c.restore()
    }
    const primary=cue?.missile
    if(cue?.squad?.threats){
      for(const m of cue.squad.threats){
        if(!m.active||primary?.active&&m.dx===primary.dx&&m.dz===primary.dz)continue
        missileContact(m,heading,unit,k,mx,my,show,true)
      }
    }
    missileContact(primary,heading,unit,k,mx,my,show)
    c.restore()
  }
  function faults(plane,{regions,hits,limits},small){
    const mask=faultMasks[plane],skin=silhouettes[plane].skin
    for(const region in regions){
      const loss=regions[region]
      if(!(loss>0))continue
      const area=mask[region.replace(/[LR]$/,'')]
      if(!area)continue
      c.save()
      if(region.endsWith('L'))c.scale(-1,1)
      c.clip(area)
      c.fillStyle='rgba(241,22,36,'+(.69+.31*loss)+')'
      c.fill(skin)
      c.lineWidth=small?3:2.4;c.strokeStyle=alertRed;c.stroke(skin)
      c.restore()
    }
    // Locate the actual strikes separately from the affected surfaces.
    // A contact at the very edge still needs a visible centre.
    for(const hit of hits){
      const x=hit.x*mask.scale,y=(hit.z-mask.center)*mask.scale
      const r=(small?5.5:4)+hit.severity*1.6
      c.beginPath();c.arc(x,y,r,0,TAU)
      c.fillStyle='#ff261e';c.fill()
      c.lineWidth=1.8;c.strokeStyle='#390d14';c.stroke()
      c.beginPath();c.arc(x,y,r*.47,0,TAU)
      c.fillStyle='#fff0d5';c.fill()
    }
    // Severity bars read out actual penalties, not the health of the part.
    let y=51
    for(const [axis,text] of faultLabels){
      const loss=limits[axis]
      if(!(loss>0))continue
      label(text,-111,y,small?22:20,'right','#ff9b86')
      c.fillStyle='#380d13cc';c.fillRect(-106,y-8,38,16)
      for(let i=0;i<3;i++){
        c.fillStyle=3*loss>i?alertRed:'#985a55'
        c.fillRect(-104+i*12,y-6,10,12)
      }
      y-=26
    }
  }
  function status(right,bottom,k,plane,burst,light,state){
    c.save();c.translate(right,bottom);c.scale(k,k)
    const active=flash>0?'#efffff':hot
    function row(name,value,y,color=ink){
      label(name,-147,y,25,'left',color)
      label(value,0,y,26,'right',color)
    }
    const gun=burst?.remaining??900, firing=burst?.firing||burst?.glow>0
    const tone=gun===0?'#ff9370':gun<100?'#ffd486':firing?'#fff5c2':ink
    row('GUN',pad(gun,3),-354,tone)
    const {medium,short}=stock[plane]
    row('MRM',pad(medium),-321,!medium?'#ff9370':kind==='medium'?active:ink)
    row('SRM',pad(short),-288,!short?'#ff9370':kind==='short'?active:ink)
    if(light){
      const text=light.phase==='idle'?(light.ready?t('RDY'):'—'):light.phase==='glow'?'✦':light.cool.toFixed(1)
      row('FLR',text+' '+light.count,-247,light.ready?hot:light.phase==='idle'?'#b8c9c3':'#ffd795')
    }
    const marker=firing?-354:kind==='short'?-288:-321
    c.beginPath();c.moveTo(-168,marker-7);c.lineTo(-157,marker);c.lineTo(-168,marker+7)
    stroke(firing?tone:active,3)
    row('BAY',bayText[phase],-198,phase==='idle'?ink:ice)
    row('DMG',Math.round(state.damage*100)+'%',-165,state.damage?alertRed:ink)
    c.translate(-73,-71)
    const shape=silhouettes[plane],small=k<.64
    const glow=c.createRadialGradient(0,3,0,0,3,68)
    glow.addColorStop(0,flash>0?'#88fffca0':'#57ff7966');glow.addColorStop(1,'#40ff8100')
    c.fillStyle=glow;c.fillRect(-68,-65,136,136)
    c.fillStyle='#07351fcc';c.fill(shape.skin)
    c.save()
    c.clip(shape.skin)
    c.fillStyle='#63ff885c';c.fill(shape.body)
    c.fillStyle='#082b23ca';c.fill(shape.aft);c.fill(shape.ridge)
    c.fillStyle='#78ff9680';c.fill(shape.fins);c.fill(shape.flaps)
    c.fillStyle=flash>0?ice:hot;c.fill(shape.glass)
    c.strokeStyle='#89ffa9db';c.lineWidth=small?1.6:1.25
    c.stroke(shape.fins);c.stroke(shape.ridge)
    if(!small){c.stroke(shape.flaps);c.stroke(shape.aft);c.stroke(shape.body)}
    c.restore()
    stroke(flash>0?active:ink,small?2.5:2,shape.skin)
    if(state.damage&&state.integrity)faults(plane,state.integrity,small)
    c.restore()
  }
  function ribbon(course,y){
    c.save();c.translate(0,y)
    c.beginPath()
    for(let n=Math.floor(course)-16;n<=course+16;n++){
      const x=(n-course)*13
      if(Math.abs(x)>203)continue
      line(x,22,x,n%5?15:8)
      if(n%(width<600?10:5)===0&&Math.abs(x)>51)
        label(pad(wrap(n),3),x,-11,width<600?25:21)
    }
    line(-7,5,0,13);line(0,13,7,5)
    stroke(ink,2)
    label(pad(Math.round(course)%360,3),0,-16,29,'center',hot)
    c.restore()
  }
  function gauge(s,value,offset,compact){
    const step=s<0?10:50
    c.save();c.translate(s*offset,0)
    c.beginPath()
    if(!compact){
      line(0,-142,0,142)
      for(let i=-8;i<=9;i++){
        const n=Math.floor(value/step)+i
        const y=(value/step-n)*17
        if(Math.abs(y)>142||n<0)continue
        line(0,y,-s*(n%5===0?19:9),y)
        if(n%5===0&&Math.abs(y)<130)label(n*step,-s*26,y,21,s<0?'left':'right')
      }
    }
    stroke(ink,2.15)
    c.beginPath();c.moveTo(s*7,0);c.lineTo(s*26,-21);c.lineTo(s*142,-21)
    c.lineTo(s*142,21);c.lineTo(s*26,21);c.lineTo(s*7,0)
    c.fillStyle='rgba(1,43,24,.22)';c.fill()
    stroke(ink,2.35)
    label(s<0?'SPEED':'ALT',s*83,-41,24)
    label(Math.round(value),s*83,1,32,'center',hot)
    c.restore()
  }
  function ladder(state,forward){
    c.save()
    c.rotate(state.screenRoll)
    const extent=forward?191:126
    const pitch=state.pitch
    for(let n=-90;n<=90;n+=5){
      const dy=(pitch*DEG-n)*(forward?17:14)
      if(Math.abs(dy)>extent)continue
      c.globalAlpha=Math.min(1,(extent-Math.abs(dy))/25)
      c.beginPath()
      const end=n===0?154:102
      for(const s of [-1,1]){
        line(s*50,dy,s*end,dy)
        if(n){
          c.lineTo(s*end,dy+Math.sign(n)*9)
          label(n,s*(end+28),dy,22)
        }
      }
      if(n<0)c.setLineDash([10,6])
      stroke(ink,2)
      c.setLineDash([])
    }
    c.restore()
    if(state.burst?.cue?.visible)return
    c.beginPath()
    if(forward){
      c.arc(0,0,12,0,TAU);line(-37,0,-12,0);line(12,0,37,0);line(0,-25,0,-12)
    }else{
      c.moveTo(-30,3);c.lineTo(0,-11);c.lineTo(30,3)
      line(-30,3,30,3);line(0,-11,0,20)
    }
    stroke(hot,2.8)
  }
  function arenaWarning({boundary:b,heading,focus}){
    if(!b||b.expired||!b.warning&&!b.nearCeiling)return
    const h=b.warning&&b.nearCeiling?80:42
    const k=Math.min(width/610,height/690,Math.max(.55,corner))
    const tone=b.outside?alertRed:edgeAmber
    // Leave the central missile alert and the lock line above the scope
    // free. Touch controls occupy two rows across the bottom of the screen.
    c.save()
    if(width<height){
      const top=Math.min(bottom-side-58*corner,height*.695-32*Math.max(.61,corner))-h*k
      // A centred rival can displace the missile warning below the sight.
      const blocked=top<.57*height+45&&alertHeight(focus)===.57
      c.translate(inset,blocked?.57*height-21-h*k:top)
    }else if(touch||width<=720||height<510)
      c.translate(width-inset-300*k,Math.max(57,height*.12))
    else c.translate(width/2-150*k,height*.84-h*k/2)
    c.scale(k,k)
    c.fillStyle='rgba(16,20,23,.62)'
    c.fillRect(0,0,300,h)
    c.beginPath()
    for(const x of [0,300])line(x,0,x,h)
    stroke(tone,2.6)
    c.translate(0,21)
    if(b.warning){
      // Rotate world north into the same heading-up frame as the scope,
      // including its heading reversal during an inverted loop.
      c.save();c.translate(24,0);c.rotate(heading-b.bearing)
      c.beginPath()
      line(0,13,0,-13);c.moveTo(-10,-3);c.lineTo(0,-13);c.lineTo(10,-3)
      stroke(tone,3.8);c.restore()
      label(b.outside?'RETURN':'ARENA EDGE',47,0,22,'left',tone)
      label(b.outside?Math.ceil(b.remaining)+' s':Math.round(b.margin)+' M',287,0,24,'right',tone)
      c.translate(0,38)
    }
    if(b.nearCeiling){
      c.beginPath();line(12,-10,36,-10)
      c.moveTo(15,0);c.lineTo(24,9);c.lineTo(33,0)
      stroke(edgeAmber,3)
      label('CEILING',47,0,22,'left',edgeAmber)
      label(b.arena.ceiling+' M',287,0,24,'right',edgeAmber)
    }
    c.restore()
  }
  function alertHeight(p){
    const top=width/height<1.12?.26:.21
    // Keep the initial head-on lock box and its labels readable.
    if(located(p)&&!p.off&&Math.abs(p.x-.5)*width<Math.max(120,135*scale)&&Math.abs(p.y-top)*height<Math.max(62,95*scale))return .57
    return top
  }
  function hostile(p){
    const acquiring=p.enemyLock==='acquiring',lost=p.enemyLock==='lost'
    const locked=p.enemyLock==='locked'
    if(!acquiring&&!lost&&!locked)return
    const m=p.missile
    const color=lost?ice:locked?alertRed:'#ffdc82'
    const text=lost?'LOCK BROKEN':locked?'ENEMY LOCK':'TRACKING'
    const reason=lost?lockBreak[p.enemyReason]:''
    // The pilot painting us can be different from our selected target.
    const visible=p.squad?p.squad.painter&&!p.squad.painter.covered:located(p)
    const hint=locked&&p.onTail&&visible?(p.brakeHint?(touch?t('Brake hard'):t('E  BRAKE')):(touch?t('TURN HARD'):t('A / D  TURN HARD'))):''
    const secondary=m?.active||m?.hold>0||['missed','decoy','hit'].includes(p.phase)
    c.save()
    if(secondary){
      // Lock and launch are independent: breaking the pursuer's lock does
      // not silence a missile that is still physically approaching.
      c.translate(inset,bottom-side-17*corner)
      c.scale(Math.min(corner,side/283),Math.min(corner,side/283))
      label(text,0,0,21,'left',color)
      if(reason)label(reason,283,0,17,'right',color)
      if(hint&&m?.status!=='tracking')label(hint,0,-27,20,'left',hot)
    }else{
      const k=Math.max(.61,Math.min(1.15,scale))
      c.translate(width*.5,height*alertHeight(p))
      c.scale(k,k)
      const end=reason||hint?42:acquiring?31:21
      c.fillStyle='rgba(16,20,23,.54)'
      c.fillRect(-115,-21,230,end+21)
      c.beginPath()
      for(const s of [-1,1]){
        c.moveTo(s*102,-20);c.lineTo(s*114,-20);c.lineTo(s*114,end-1);c.lineTo(s*102,end-1)
      }
      stroke(color,2.6)
      label(text,0,0,25,'center',color)
      if(acquiring){
        c.fillStyle='#ffdc8242';c.fillRect(-94,18,188,4)
        c.fillStyle=color;c.fillRect(-94,18,188*Math.min(1,Math.max(0,p.enemyProgress)),4)
      }
      if(reason||hint)label(reason||hint,0,26,19,'center','#e9ffff')
    }
    c.restore()
  }
  function warning(m,p){
    if(!m||m.status==='idle')return
    const active=m.status==='tracking'
    if(active&&m.time==null||!active&&!m.hold)return
    const ready=active&&m.time<=1.55&&m.time>=.98
    const color=active?(ready?'#ffdf83':alertRed):m.status==='hit'?alertRed:ice
    const text=active?(ready?'BREAK':'MISSILE'):({
      passed:'EVADED',hit:'HIT',flare:'DECOY',terrain:'CLEAR',expired:'CLEAR'
    })[m.status]
    c.save()
    const k=Math.max(.61,Math.min(1.15,scale))
    c.translate(width*.5,height*alertHeight(p))
    c.scale(k,k)
    if(!active)c.globalAlpha=Math.min(1,m.hold*3.2)
    c.fillStyle='rgba(16,20,23,.54)'
    c.fillRect(-87,-21,174,active?66:42)
    c.beginPath()
    for(const side of [-1,1]){
      line(86*side,-20,86*side,active?43:20)
      line(86*side,-20,74*side,-20)
      line(86*side,active?43:20,74*side,active?43:20)
    }
    stroke(color,2.6)
    label(text,0,0,26,'center',color)
    if(active)label(Math.round(m.gap)+' M   '+m.time.toFixed(1)+' s',0,27,19,'center','#fff6dd')
    if(active&&m.seeking===false&&m.time>.15)
      label('MSL LOCK LOST',0,61,19,'center','#ffdf83')
    c.restore()
  }
  // The inner ring follows the moving gun cue. The outer sweep encodes
  // the fraction of tracer life needed to reach the rival.
  function gunScale(){return Math.max(.46,Math.min(height/1080,width/800))}
  function gunCircle(g){
    if(!g?.visible)return
    const manual=g.mode==='manual',aligned=g.mode==='aligned'
    const tone=manual?'#fff1ae':aligned?'#ff685d':ink
    const r=manual?24:43,k=gunScale()
    c.save()
    c.translate(width*g.x,height*g.y)
    c.scale(k,k)
    c.beginPath()
    c.arc(0,0,r,0,TAU)
    for(let i=0;i<4;i++){
      line(0,-r,0,-r+(manual?5:9))
      c.rotate(TAU/4)
    }
    stroke(tone,Math.max(1.9,1.2/k))
    if(!manual){
      c.beginPath()
      c.arc(0,0,r+5,-TAU/4,TAU*(g.arc-.25))
      stroke(tone,Math.max(2.8,1.7/k))
    }
    c.beginPath()
    c.arc(0,0,aligned?3.8:2.8,0,TAU)
    c.fillStyle=tone
    c.lineWidth=2.5;c.strokeStyle=shade;c.stroke();c.fill()
    c.restore()
  }
  function partner(p,g){
    if(!p)return
    const w=width,h=height,k=Math.max(.6,Math.min(1.2,scale))
    const locked=p.locked, finding=p.tracking==='focus'
    const playing=p.phase==='outbound',done=p.phase==='destroyed',hit=p.phase==='hit'
    const escaped=p.phase==='decoy'||p.phase==='missed'
    const tone=locked?'#ff7360':finding||escaped||p.lost?'#ffe494':done?ice:hot
    const name=p.rival==='su57'?'SU-57':'F-22'
    const kind=p.kind==='short'?'SRM':'MRM'
    const status=!p.rival?'LOADING':hit?'HIT':p.lost?'LOCK LOST':({hidden:'—',edge:'VIEW',far:'OUT OF RANGE',
      outside:'OFF CENTER',locked:'TGT LOCK',focus:'•••',outbound:'IN FLIGHT',destroyed:'CLEAR',
      decoy:'FLARE',missed:'MISS'})[p.phase]||''
    c.save()
    c.translate(inset,Math.max(24,h*.061))
    c.scale(corner,corner)
    label(kind,0,65,24,'left',ink)
    label(p.rival?p.limit+' M':'···',95,65,24,'left',hot)
    label(status,0,97,23,'left',tone)
    if(p.damage&&located(p))label(name+'  '+t('DMG')+' '+Math.round(p.damage*100)+'%',0,161,22,'left','#ffbd80')
    if(p.hits)label(t('KILL')+'    '+pad(p.hits),0,129,23,'left',ice)
    if(p.incoming&&!done&&p.missile?.status!=='tracking')label('INCOMING',0,193,25,'left',alertRed)
    c.restore()
    if(!done){hostile(p);warning(p.missile,p)}
    if(done||(hit||escaped)&&!p.missile?.active&&!p.missile?.hold){
      // Hold the result above the action, then fade before the next pass.
      const hold=done?2.7:1.25
      if(p.after>.08&&p.after<hold){
        c.save()
        c.globalAlpha=Math.min(1,(p.after-.08)*8,(hold-p.after)*2.3)
        c.translate(w*.5,h*(w/h<1.1?.264:.184))
        c.scale(k,k)
        const message=done?'TARGET DESTROYED':hit?'TARGET HIT':p.phase==='decoy'?'DECOY HIT':'MISS'
        const lineStart=done?148:118
        c.beginPath()
        line(-lineStart-42,0,-lineStart,0);line(lineStart,0,lineStart+42,0)
        const ink=done||hit?ice:'#ffe494'
        stroke(ink,2.8)
        label(message,0,0,25,'center',ink)
        c.restore()
      }
      if(done)return
    }
    if(!located(p))return
    c.save()
    let x=p.x*w,y=p.y*h
    if(p.off){
      let dx=x-w*.5,dy=y-h*.5
      if(Math.abs(dx)+Math.abs(dy)<.001)dx=1
      const f=Math.min(w*.43/Math.abs(dx),h*.33/Math.abs(dy))
      c.translate(w*.5+f*dx,h*.5+f*dy)
      c.scale(k,k);c.rotate(Math.atan2(dy,dx))
      c.beginPath();c.moveTo(-13,-12);c.lineTo(10,0);c.lineTo(-13,12);stroke(tone,3.2)
      c.restore();return
    }
    const size=Math.min(57,Math.max(17,p.size*h/k+5))
    c.translate(x,y);c.scale(k,k)
    c.beginPath()
    const near=g?.visible&&g.mode!=='manual'&&Math.hypot(x-w*g.x,y-h*g.y)<(size+110)*k
    if(playing||near){
      for(const dx of [-size,size])for(const dy of [-size,size]){
        c.moveTo(dx*.57,dy);c.lineTo(dx,dy);c.lineTo(dx,dy*.57)
      }
    }else c.rect(-size,-size,2*size,2*size)
    stroke(tone,2.25)
    if(!near&&(locked||finding)){
      const s=size*(1.33-.4*p.progress)
      c.beginPath();c.moveTo(0,-s);c.lineTo(s,0);c.lineTo(0,s);c.lineTo(-s,0);c.closePath()
      stroke(tone,2.15)
      if(finding){
        c.beginPath();c.arc(0,0,size*1.55,-TAU/4,TAU*(p.progress-.25));stroke(tone,2)
      }
    }
    // Keep range and lock text clear of the moving ring.
    const clearance=near?Math.max(size+10,56*gunScale()/k+6):size+10
    const flip=x+(clearance+97)*k>w||near&&w*g.x>x+2&&x>(clearance+97)*k
    const tx=(flip?-1:1)*clearance,align=flip?'right':'left'
    label(String(p.distance),tx,-3,22,align,hot)
    label(name,tx,20,21,align,hot)
    if(p.squad&&p.squad.target>=0)label(callSign(p.squad.target,p.squad.mode),tx,43,20,align,'#ffb190')
    if(locked||p.lost)label(locked?'LOCK':'LOST',near?tx:0,near?-25:-size-13,18,near?align:'center',tone)
    c.restore()
  }
  function paint(state,plane){
    if(width!==innerWidth||height!==innerHeight||ratio!==devicePixelRatio||
      touch!==supportsTouch(coarse)||tiltMode!==document.body?.dataset?.tilt)resize()
    const w=width,h=height,compact=w/h<1.1
    c.setTransform(canvas.width/w,0,0,canvas.height/h,0,0)
    c.clearRect(0,0,w,h)
    c.lineJoin='round';c.textBaseline='middle'
    const down=state.integrity?.down||state.damage>=1
    if(!state.impact&&(down||!state.watching||state.damage))
      status(w-inset,bottom,Math.min(corner,side/225),plane,state.burst,state.light,state)
    if(down){
      c.save()
      c.translate(w*.5,h*(state.impact?.15:.28));c.scale(corner,corner)
      label('AIRCRAFT LOST',0,0,36,'center',alertRed)
      if(state.impact){
        const cause=state.impact.water?'WATER IMPACT':'TERRAIN IMPACT'
        label(cause,0,38,21,'center','#ffe9ce')
      }else if(!touch)label('L   /   RESTART',0,42,24,'center',hot)
      c.restore()
      return
    }
    if(state.watching){
      c.save()
      c.translate(inset,Math.max(24,h*.061));c.scale(corner,corner)
      label('TARGET DESTROYED',0,0,24,'left',ice)
      label('O   /   RETURN TO FLIGHT',0,33,19,'left',ink)
      c.restore()
      return
    }
    if(state.stalled||state.speed<state.stallSpeed*1.15){
      const stalled=state.stalled,tone=stalled?alertRed:'#ffdc82'
      c.save()
      c.translate(w*.5,h*.695)
      const k=Math.min(w/356,Math.max(.61,corner))
      c.scale(k,k)
      c.globalAlpha=stalled?.88+.12*Math.cos(time*8):1
      c.fillStyle='rgba(9,15,20,.50)'
      c.fillRect(-148,-21,296,65)
      c.beginPath()
      line(-148,-21,-148,44);line(148,-21,148,44)
      stroke(tone,3)
      label(stalled?'STALL':'LOW SPEED',0,-1,26,'center',tone)
      const key=touch?t('Boost'):'SHIFT'
      label(stalled?key+'  /  '+Math.ceil(state.stallSpeed*1.16*3.6)+' KM/H':Math.round(state.speed*3.6)+' KM/H',0,26,19,'center',hot)
      c.restore()
    }
    const forward=state.view===2,chase=state.view===0
    const center=forward?.5:chase?.373:.45
    const k=Math.min(w/920,Math.max(scale,Math.min(.56,h/820)))
    const offset=Math.min(w*.5/k-175,compact?256:chase?394:350)
    if(state.focus?.squad)squad.paint(state.focus,w,h,corner,touch,
      state.view===4?null:{center:center*h,scale:k,offset:offset*k,compact},menuBottom)
    clock(inset,Math.max(24,h*.061),corner,state.focus)
    const attitude=instrumentPose(state)
    compass(inset,bottom,side,attitude)
    const sight=state.burst?.cue
    // The cockpit's glass has its own moving instruments in 3D.
    if(state.view===4){
      // With the glass out of frame, show only the small view-centre cue.
      if(state.panelView>.76){
        c.save();c.translate(w/2,h/2);c.scale(corner,corner)
        c.globalAlpha=Math.min(1,(state.panelView-.76)/.24)
        c.beginPath();c.moveTo(0,-25);c.lineTo(-36,10);c.lineTo(36,10);c.closePath()
        line(0,-25,0,42);stroke(ink,2.7)
        c.restore()
      }
      arenaWarning(attitude)
      partner(state.focus,sight)
      gunCircle(sight)
      return
    }
    c.save();c.translate(w/2,h*center);c.scale(k,k)
    gauge(-1,state.speed*3.6,offset,compact||!(chase||forward))
    gauge(1,state.altitude,offset,compact||!(chase||forward))
    if(chase||forward){
      const top=(Math.max(62*corner,compact?h*.187:h*.112)-h*center)/k
      ribbon(wrap(-attitude.heading*DEG),top)
      // The chase camera sees the aircraft in profile over the top.
      // Keep its silhouette clear and show the pitch arc under the heading.
      if(chase&&state.maneuver?.loop){
        const arc=Math.min(360,Math.round(state.maneuver.alpha*DEG))
        label(t('LOOP')+' '+pad(arc,3)+'°',0,top+52,22,'center',hot)
      }else ladder(forward?attitude:state,forward)
    }
    c.restore()
    arenaWarning(attitude)
    partner(state.focus,sight)
    gunCircle(sight)
  }
  function update(state,dt,plane,currentPhase,visible=true){
    squad.sync(state.focus?.squad)
    if(state.elapsed<time)fixes.clear()
    time=state.elapsed??(time+dt)
    distance=state.travelled
    x=state.east
    y=state.south
    observe(state.focus)
    if(!track.length||time-track[track.length-1].t>=.15){
      track.push({x,y,t:time})
      if(track.length>240)track.shift()
    }
    flash=Math.max(0,flash-dt)
    if(phase!==currentPhase&&currentPhase==='release'){
      stock[plane][kind]=Math.max(0,stock[plane][kind]-1);flash=.25
    }
    phase=currentPhase
    const {medium,short}=stock[plane]
    if(canvas.dataset.stock!==String(medium+short))canvas.dataset.stock=medium+short
    if(canvas.dataset.medium!==String(medium))canvas.dataset.medium=medium
    if(canvas.dataset.short!==String(short))canvas.dataset.short=short
    const gun=String(state.burst?.remaining??900),active=String(!!state.burst?.firing)
    if(canvas.dataset.gun!==gun)canvas.dataset.gun=gun
    if(canvas.dataset.firing!==active)canvas.dataset.firing=active
    canvas.dataset.stalled=String(!!state.stalled)
    canvas.dataset.stallSpeed=String(Math.round((state.stallSpeed??0)*3.6))
    canvas.dataset.impact=state.impact?(state.impact.water?'water':'ground'):'none'
    const g=state.burst?.cue,mode=g?.mode??'off'
    if(canvas.dataset.gunSight!==mode)canvas.dataset.gunSight=mode
    if(g?.visible){
      canvas.dataset.gunX=g.x.toFixed(5)
      canvas.dataset.gunY=g.y.toFixed(5)
      canvas.dataset.gunArc=g.arc.toFixed(4)
      canvas.dataset.gunError=g.error.toFixed(2)
    }else if(canvas.dataset.gunX){
      for(const key of ['gunX','gunY','gunArc','gunError'])delete canvas.dataset[key]
    }
    if(visible)paint(state,plane)
  }
  function switchKind(){
    kind=kind==='medium'?'short':'medium'
    canvas.dataset.kind=kind
    flash=0
  }
  return {reset,range,update,switchKind,get kind(){return kind},hasStock:plane=>stock[plane][kind]>0}
}
