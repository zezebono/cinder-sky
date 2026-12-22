// A small, linear mask for the artwork already unwrapped in model/finish.py.
// Red: inset ink. Green: worn high edge. Blue: differences in the satin film.
// Use the same UVs on the movable parts so the paint stays attached to them.
import {bellyLayout} from './bellyLayout.js'
import {CanvasTexture} from 'three'
const sheets=[]
export function enamel(second){
  if(sheets[+second])return sheets[+second]
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=2048
  const c=canvas.getContext('2d',{alpha:false})
  c.fillStyle='#000'
  c.fillRect(0,0,2048,2048)
  function line(points,width,ink,close=false,dashes=[]){
    c.beginPath()
    points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y))
    if(close)c.closePath()
    c.lineWidth=width
    c.setLineDash(dashes)
    c.strokeStyle=ink
    c.stroke()
  }
  function fill(points,ink){
    c.beginPath()
    points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y))
    c.closePath()
    c.fillStyle=ink
    c.fill()
  }
  function joint(points,amount=1,closed=false){
    line(points,.038,'rgba(102,0,0,'+amount*.31+')',closed)
    line(points.map(([x,y])=>[x+.009,y+.009]),.009,'rgba(0,171,12,'+amount+')',closed)
    line(points,.012,'rgba(240,0,0,'+amount+')',closed)
    if(amount>.65)line(points.map(([x,y])=>[x-.032,y-.029]),.015,'#ac0000',closed,[.015,.073])
  }
  function insert(x,y,w,h,d=.044,power=.69,tone='#000054'){
    const k=Math.min(w*.39,h*.39,d)
    const p=[[x,y+k],[x+k,y],[x+w-k,y],[x+w,y+k],[x+w,y+h-k],[x+w-k,y+h],[x+k,y+h],[x,y+h-k]]
    fill(p,tone)
    joint(p,power,true)
  }
  function tag(x,y,k){
    c.fillStyle='#640000'
    c.fillRect(x,y,k,.046)
    c.fillStyle='#00cb30'
    c.fillRect(x+.014,y+.009,k*.5,.017)
    for(let i=0;i<3;i++){
      c.fillStyle='#a00000'
      c.fillRect(x,y+.074+i*.023,k*(1-i*.13),.011)
    }
  }
  for(const low of [0,1]){
    c.setTransform(96,0,0,96,96*(.23+low*8),1056)
    // A fine double border with intermittent paint drag over the swept field.
    const lead=x=>second?1.049*(x-1.314)-2.762:.916*(x-1.066)-2.33
    const end=second?7.18:6.62
    const edge=[[2.62,lead(2.62)+.34],[end,lead(end)+.34],[end,second?4.78:4.02]]
    line(edge,.067,'#001b74')
    joint(edge,.78)
    line([[2.72,lead(2.72)+.47],[5.61,lead(5.61)+.47]],.021,'#bc0000',false,[.102,.06])
    const cuts=[2.63,3.13,3.99,4.87,5.63,end]
    for(let k=1;k<cuts.length;k++){
      const a=cuts[k-1],b=cuts[k]
      const bound=x=>second?5.48-.11*x:6.12-.291*x
      const p=[[a,lead(a)+.39],[b,lead(b)+.39],[b,bound(b)-.18],[b-.12,bound(b)-.06],[a,bound(a)-.06]]
      fill(p,k%2?'#000059':'#000020')
      joint(p,.4+(k%3)*.09,true)
      if(k===5)continue
      const y=lead(b)+.58
      insert(a+.083,y,b-a-.17,k===2?.56:.22,.063,.6)
      tag(a+.11,y+.037,.114)
      joint([[a+.05,bound(a)-.29],[b-.07,bound(b)-.29]],.72)
    }
    if(low){
      for(const {a,b,w,inset} of bellyLayout(second)){
        const outline=[[0,a],[w,a+inset],[w,b-inset],[0,b],[0,a]]
        joint(outline,.98)
        line(outline,.025,'#8a0000')
        line([[w-.04,a+inset+.065],[w-.04,b-inset-.065]],.014,'#00d752')
        const step=(b-a-2*inset-.16)/5
        for(let k=0;k<5;k++){
          const y=a+inset+.08+k*step
          insert(.069,y,w-.148,step-.055,.06,.46,k%2?'#070035':'#00002b')
          if(k===1||k===4)tag(w-.36,y+.14,.124)
          insert(w+.109,y+.12,.157,step*.51,.041,.71)
        }
      }
      joint([[.008,-7.71],[.276,-7.67],[.499,-7.47],[.74,-6.36],[.769,-5.31],[.91,-4.68],[.91,-4.27],[.69,-4.11],[0,-4.11]],.95)
      for(let i=0;i<5;i++){
        const y=-7.25+i*.61
        joint([[.014,y],[.31,y+.013],[.368,y+.08],[.67+i*.035,y+.09]],.63)
        if(i%2)tag(.43,y+.179,.09)
      }
      joint([[.242,-7.56],[.382,-6.88],[.405,-4.11]],.66)
      insert(.96,-5.76,.197,1.26,.063,.62)
      continue
    }
    // Dorsal panel groups. Preset values are paint artwork, in atlas units.
    for(const [x,y,w,h] of [[.065,-3.39,.255,.67],[.42,-2.19,.468,.53],[.936,-1.31,.429,.784],
      [.113,.113,.35,.37],[.6,1.19,.53,.61],[.184,2.72,.288,1.61],[.93,2.52,.535,.62],
      [1.71,-.812,.448,.573],[1.85,2.63,.52,.77],[1.83,3.532,.309,.379]]){
      insert(x,y,w,h,.075,.82)
      tag(x+.047,y+.051,w*.33)
    }
    for(const [x,y] of [[.43,-2.61],[1.48,.64],[1.71,2.815],[2.71,2.26],[.532,4.93]]){
      const chevron=[[x-.133,y+.096],[x,y-.096],[x+.133,y+.096]]
      line(chevron,.032,'#bd0000')
      line(chevron.map(([a,b])=>[a,b+.063]),.025,'#00d735')
    }
    // Two narrow pale strips and a tapered silver wedge near each shoulder.
    for(const [x,y] of [[.065,-3.79],[.59,1.87],[2.08,2.29],[1.71,-1.65]]){
      insert(x,y,.258,.073,.012,.87,'#00cf94')
    }
    if(!second){
      fill([[.52,3.82],[.886,3.65],[1.077,5.73],[.735,5.89]],'#67003d')
      joint([[0,5.66],[.28,5.66],[.378,5.56],[.569,5.66],[1.142,5.45],[1.361,5.53],[1.68,5.498]],1)
    }
  }
  // Higher-density cheeks on both sides of the cockpit.
  for(const side of [0,1]){
    c.setTransform(246,0,0,201,1552,side*1024+8.65*201)
    const y=second?-6.93:-6.32
    if(!second){
      const path=[[1.045,-7.49],[.928,-7.298],[.934,-6.974],[1.131,-6.868],[1.126,-7.44]]
      line(path,.042,'#c80000',true)
      joint(path,.9,true)
      line([[.934,-7.176],[1.126,-7.121]],.026,'#b90000')
    }
    joint([[1.512,y+.354],[1.245,y+.52],[1.161,y+1.11],[1.51,y+1.413]],.68)
    tag(1.235,y+.703,.117)
  }
  const tex=new CanvasTexture(canvas)
  tex.name='Cinder Sky • edge ink and satin variation'
  tex.flipY=false
  tex.anisotropy=8
  sheets[+second]=tex
  return tex
}
