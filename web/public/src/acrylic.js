import * as T from 'three'

// Gentle variation confined to the curved, optically thin outer canopy.
// The two reflected instrument clusters follow the glass, not the viewport.
function reflectedLight(su){
  const cv=document.createElement('canvas')
  cv.width=3072;cv.height=1024
  const c=cv.getContext('2d')
  let seed=61278
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  const span=cv.width/(2*Math.PI)
  const x=cv.width*.75,y=cv.height/1.27
  for(const s of [-1,1]){
    c.save()
    c.translate(x+s*span*.987,y-94)
    c.scale(s,1);c.rotate(-.237)
    c.transform(1,0,-.295,1,0,0)
    c.filter='blur(2px)'
    c.fillStyle='#1d3044'
    c.fillRect(-119,-31,371,128)
    for(const k of [0,1]){
      const l=-95+167*k
      c.strokeStyle='#719dad';c.lineWidth=3
      c.strokeRect(l,-21,123,91)
      for(let j=0;j<8;j++){
        c.fillStyle='#bbcfca'
        c.fillRect(l+8+j*14,-34,8,8)
        c.fillRect(l+8+j*14,74,8,8)
        c.fillRect(l-13,j*11-18,6,6)
      }
    c.strokeStyle='#94ebce'
      if(k){
        for(let r=11;r<48;r+=13){
          c.beginPath();c.arc(l+57,27,r,0,Math.PI*2);c.stroke()
        }
      }else{
        for(let j=0;j<6;j++){
          c.fillStyle=j<2?'#8df8de':'#a5cad5'
          c.fillRect(l+10,12*j-11,26+60*rand(),3)
        }
      }
    }
    c.restore()
    const shine=c.createLinearGradient(x+s*140,0,x+s*785,0)
    shine.addColorStop(0,'#dfecff00')
    shine.addColorStop(.59,su?'#bfdcff21':'#ffdaa223')
    shine.addColorStop(1,'#c4defb00')
    c.strokeStyle=shine;c.lineWidth=6
    c.beginPath()
    c.moveTo(x+s*180,y-22)
    c.quadraticCurveTo(x+s*524,y-149,x+s*808,y-520)
    c.stroke()
  }
  c.lineCap='round'
  for(let i=0;i<3900;i++){
    const u=x-852+rand()*1704,v=y-633+rand()*750
    const alpha=.07+rand()*.41
    c.fillStyle='rgba(230,244,255,'+alpha+')'
    const r=.3+rand()**4*1.65
    c.fillRect(u,v,r,r)
    if(i%6===0){
      c.strokeStyle='rgba(238,247,255,'+alpha*.53+')'
      c.lineWidth=.28+rand()*.68
      c.beginPath();c.moveTo(u,v)
      const d=5+rand()**3*60
      c.quadraticCurveTo(u+(y-v)*.00063*d,v-(x-u)*.0007*d,u+(y-v)*.00125*d,v-(x-u)*.00149*d)
      c.stroke()
    }
  }
  {
    // Forward left glints are painted in canopy coordinates. A narrow field
    // of tiny pale flecks follows the shell as the eye moves past it.
    const X=x+(su?291:239),Y=y-11
    const bloom=c.createRadialGradient(X,Y,0,X,Y,249)
    bloom.addColorStop(0,'#c4e7ff2a')
    bloom.addColorStop(.64,'#c2def411')
    bloom.addColorStop(1,'#b4cce800')
    c.fillStyle=bloom;c.fillRect(X-249,Y-249,498,498)
    for(let i=0;i<4100;i++){
      const u=rand()*480-240,v=rand()*438-219
      const a=Math.max(0,1-(u*u+v*v)/48600)
      if(!a)continue
      const k=.12+.8*rand()**2
      c.fillStyle='rgba(216,236,255,'+(a*k)+')'
      const size=.35+.76*rand()**4
      c.fillRect(X+u,Y+v,size,size)
      if(i%29===0){
        const len=2+rand()**3*21
        const dx=(rand()*.84-.7)*len
        c.strokeStyle='rgba(206,232,255,'+a*(.13+rand()*.51)+')'
        c.lineWidth=.21+rand()*.44
        c.beginPath();c.moveTo(X+u,Y+v)
        c.quadraticCurveTo(X+u+dx*.6,Y+v+len*.52,X+u+dx,Y+v+len);c.stroke()
      }
    }
  }
  const tex=new T.CanvasTexture(cv)
  tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4
  return tex
}

export function acrylic(root,su){
  const dome=new T.SphereGeometry(1.6,96,64,0,Math.PI*2,0,Math.PI*.635)
  const glass=new T.Mesh(dome,new T.MeshPhysicalMaterial({
    side:T.BackSide,transparent:true,depthWrite:false,color:su?0x959e9f:0xb09a68,
    roughness:.175,metalness:.14,opacity:.063,envMapIntensity:.56
  }))
  glass.renderOrder=6
  const ghosts=new T.Mesh(dome,new T.MeshBasicMaterial({side:T.BackSide,map:reflectedLight(su),
    transparent:true,depthWrite:false,opacity:.115,toneMapped:false,blending:T.AdditiveBlending}))
  ghosts.renderOrder=7
  root.add(glass,ghosts)
  return (state,sky)=>{
    ghosts.material.opacity=(state.flight?.285:.168)*(.87+.16*Math.cos(state.heading*1.8+state.bank*2.1))
    ghosts.rotation.z=state.bank*.009
    ghosts.rotation.y=state.pitch*.012
  }
}
