import * as T from 'three'

// A packed, tiling enamel finish. Grime belongs to the same 3D surface at
// every zoom. Fine contrasting specks soften into the rough coat in wide shots.
let texture
function paint(){
  if(texture)return texture
  const n=384,data=new Uint8ClampedArray(n*n*4)
  let seed=573385
  function rnd(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const k=(y*n+x)*4
    const brush=Math.sin((x+Math.sin(y*.09818)*.24)*2*Math.PI*97/n)
    const d=174+rnd()*64+brush*9+Math.sin(x*2*Math.PI*5/n)*6
    const a=rnd()<.008?rnd()*101-54:0
    data.set([d+a,d+a+2,d+a+3,255],k)
  }
  for(let j=0;j<306;j++){
    const x=rnd()*n,y=rnd()*n,w=Math.floor(3+rnd()**3*38),a=rnd()*Math.PI
    for(let i=0;i<w;i++){
      const k=4*((Math.floor(y+i*Math.sin(a))%n)*n+Math.floor(x+i*Math.cos(a))%n)
      const v=((j&1)?1:-1)*48*Math.sin(Math.PI*i/w)
      for(let t=0;t<3;t++)data[k+t]+=v
    }
  }
  texture=new T.DataTexture(new Uint8Array(data.buffer),n,n)
  texture.wrapS=texture.wrapT=T.RepeatWrapping
  texture.minFilter=T.LinearMipmapLinearFilter;texture.magFilter=T.LinearFilter
  texture.generateMipmaps=true;texture.anisotropy=4;texture.needsUpdate=true
  return texture
}
export function weathering(root){
  root.traverse(mesh=>{
    const m=mesh.material
    if(!mesh.isMesh||!m?.isMeshStandardMaterial||m.map||m.transparent||m.emissiveMap||!m.vertexColors)return
    const g=mesh.geometry,p=g.attributes.position
    if(g.attributes.uv)return
    const uv=new Float32Array(p.count*2)
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
      uv[2*i]=(x+.54*z)*4.3
      uv[2*i+1]=(y-.68*z)*4.3
    }
    g.setAttribute('uv',new T.BufferAttribute(uv,2))
    m.map=paint()
    m.color.multiplyScalar(1.25)
    m.roughnessMap=paint()
    m.roughness=Math.min(1,m.roughness*1.16)
    m.bumpMap=paint();m.bumpScale=.000125
  })
}

// The dashboard has its own UVs for the powder coat. Store fine surface
// relief in red and broader, rubbed areas of lower roughness in green.
// The packed data is sampled in linear light and shared by all three finishes.
function satin(){
  const size=256,data=new Uint8ClampedArray(size*size*4)
  let seed=2297
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  const phase=2*Math.PI/size
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const k=4*(j*size+i),x=phase*i,y=phase*j
    const polish=Math.sin(x*2+1.9*Math.cos(y*3))*Math.sin(y*3-x)
    const pits=(random()+random()-1)*51
    data[k]=128+pits+3*Math.sin(57*x+2*Math.cos(y))
    data[k+1]=210+19*polish+pits*.66
    data[k+3]=255
  }
  for(let i=0;i<73;i++){
    const angle=random()*Math.PI,x=random()*size,y=random()*size
    const length=4+random()**3*29
    for(let j=0;j<length;j++){
      const u=Math.floor(x+Math.cos(angle)*j+size)%size
      const v=Math.floor(y+Math.sin(angle)*j)%size
      const k=4*(u+v*size),end=Math.sin(Math.PI*j/length)
      data[k]-=44*end
      data[k+1]-=63*end
    }
  }
  const tex=new T.DataTexture(new Uint8Array(data.buffer),size,size)
  tex.wrapS=tex.wrapT=T.RepeatWrapping
  tex.generateMipmaps=true
  tex.minFilter=T.LinearMipmapLinearFilter
  tex.magFilter=T.LinearFilter
  tex.anisotropy=4
  tex.needsUpdate=true
  return tex
}

// Contact under the existing screws, dials and display lips is stamped once,
// in panel coordinates before the two side panels are rotated. The top faces
// sample a clear corner, so the shadows stay on the recessed backing only.
export function deckFinish(){
  const canvas=document.createElement('canvas')
  const w=896,h=576,top=256
  canvas.width=w*2;canvas.height=h*2
  const c=canvas.getContext('2d',{alpha:false})
  c.setTransform(2,0,0,-2,w,top*2)
  c.fillStyle='#fff';c.fillRect(-w/2,top-h,w,h)
  const contact=new T.CanvasTexture(canvas)
  contact.channel=1
  function uv(x,y,z){
    return z>12?[.01,.01]:[.5+x/w,1+(y-top)/h]
  }
  function seat(x,y,r,a){
    const outer=r*1.66
    const shadow=c.createRadialGradient(x,y,r*.54,x,y,outer)
    shadow.addColorStop(0,'rgba(0,0,0,0)')
    shadow.addColorStop(.34,'rgba(0,0,0,'+a+')')
    shadow.addColorStop(.64,'rgba(0,0,0,'+a*.38+')')
    shadow.addColorStop(1,'rgba(0,0,0,0)')
    c.fillStyle=shadow
    c.fillRect(x-outer,y-outer,2*outer,2*outer)
  }
  function recess(x,y,w,h){
    c.strokeStyle='#00000033'
    c.beginPath();c.roundRect(x-w/2,y-h/2,w,h,8)
    for(const width of [24,15,9,5,2]){
      c.lineWidth=width;c.stroke()
    }
  }
  return {grain:satin(),contact,uv,seat,recess}
}
