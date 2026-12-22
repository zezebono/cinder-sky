// A short wake of hot shavings and grit behind metal scraping the hillside.
// Contacts arrive in world metres. Only the final batch uses the player origin.
import * as T from 'three'
const {clamp,smoothstep:fade,lerp}=T.MathUtils
const v=()=>new T.Vector3()
const limit=320

// One soft, tapering streak and three irregular dark chip silhouettes.
let atlas
function cuts(){
  if(atlas)return atlas
  const n=48,bytes=new Uint8ClampedArray(4*n*n*4)
  for(let y=0;y<n;y++)for(let x=0;x<4*n;x++){
    const tile=x/n|0,a=(x%n+.5)*2/n-1,b=(y+.5)*2/n-1
    const k=4*(y*4*n+x)
    let light=1,alpha
    if(!tile){
      const spread=.26+.08*a
      const r=a*a+b*b/(spread*spread)
      alpha=.94*Math.exp(-2.5*r)*(1+.79*a)+.25*Math.exp(-2*a*a-7*b*b)
    }else{
      const edge=Math.max(Math.abs(a+.23*b),Math.abs(b-.09*a*tile),.77*Math.abs(a+b))
      const seam=b+.31*Math.sin(5*a+tile)
      alpha=1-fade(edge+.055*Math.cos(11*b+tile)+.043*Math.sin(16*a+tile),.61,.81)
      light=seam>.11?.88:seam>-.04?.55:.28
    }
    bytes[k]=bytes[k+1]=bytes[k+2]=255*light
    bytes[k+3]=255*alpha*(1-fade(Math.max(Math.abs(a),Math.abs(b)),.77,.98))
  }
  atlas=new T.DataTexture(new Uint8Array(bytes.buffer),n*4,n)
  atlas.magFilter=T.LinearFilter
  atlas.minFilter=T.LinearMipmapLinearFilter
  atlas.generateMipmaps=atlas.needsUpdate=true
  return atlas
}

export function createScrape(scene,camera,ground){
  const g=new T.BufferGeometry()
  function field(name,n){
    const a=new T.BufferAttribute(new Float32Array(limit*4*n),n).setUsage(T.DynamicDrawUsage)
    g.setAttribute(name,a)
    return a
  }
  const pos=field('position',3),uv=field('uv',2),ink=field('color',4)
  const faces=new Uint16Array(limit*6)
  for(let i=0;i<limit;i++){
    const k=4*i
    faces.set([k,k+1,k+2,k+2,k+1,k+3],6*i)
  }
  g.setIndex(new T.BufferAttribute(faces,1))
  g.setDrawRange(0,0)
  const mesh=new T.Mesh(g,new T.MeshBasicMaterial({map:cuts(),vertexColors:true,
    transparent:true,depthWrite:false,fog:false,toneMapped:false,side:T.DoubleSide,forceSinglePass:true}))
  mesh.name='Skid • shavings and grit'
  mesh.renderOrder=2.5 // behind the cloud of displaced soil
  mesh.visible=mesh.frustumCulled=false
  scene.add(mesh)
  const particles=Array.from({length:limit},()=>({p:v(),velocity:v()}))
  const axis=v(),lateral=v(),normal=v(),origin=v(),eye=v(),back=v(),right=v(),up=v(),delta=v()
  const along=v(),across=v()
  let count=0,carry=0,seed=3271
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)

  // Integrate rubbed distance. A patch of rough ground produces a small
  // correlated packet, including chips already part way down the track.
  function drag(p,velocity,n,strength,dt){
    if(!(strength>0&&dt>0)||ground(p.x,p.z)<=0)return
    normal.copy(n).normalize()
    axis.copy(velocity).projectOnPlane(normal)
    const speed=axis.length()
    if(speed<1.6)return
    axis.multiplyScalar(1/speed)
    lateral.crossVectors(axis,normal)
    const k=clamp(strength,0,1)*fade(speed,1.6,6)
    const rate=Math.min(speed,43)*1.96*k*dt
    const total=carry+rate
    for(let i=1;i<=total&&count<limit;i++){
      const f=clamp((i-carry)/rate,0,1),advance=(1-f)*dt
      const shear=(rand()-.5)*1.04,hot=rand()<.69*fade(speed,2,12)
      const size=2+(rand()*3|0)
      for(let j=0;j<size&&count<limit;j++){
        const bit=particles[count],spark=hot&&j<2
        bit.p.copy(p).addScaledVector(axis,-advance*speed-.08-rand()*.26)
          .addScaledVector(lateral,shear+(rand()-.5)*.31)
        const floor=ground(bit.p.x,bit.p.z)
        if(floor<=0)continue
        bit.p.y=floor+.047
        const travel=Math.min(speed,46)*(.03+rand()*.44)-(spark?3:1)
        bit.velocity.copy(axis).multiplyScalar(travel)
          .addScaledVector(lateral,shear*(5+rand()*7)+(rand()-.5)*2)
          .addScaledVector(normal,.59+rand()*(spark?2.82:2.26))
        bit.age=-f*dt
        bit.life=spark?.24+.31*rand():.45+.45*rand()
        bit.tile=spark?0:1+(rand()*3|0)
        bit.radius=spark?.059+rand()*.051:.025+rand()**2*.075
        bit.angle=rand()*6.28
        bit.spin=(rand()-.5)*46
        bit.tone=.64+rand()*.36
        count++
      }
    }
    carry=total-Math.floor(total)
  }

  function move(bit,h){
    const {p,velocity:w}=bit
    w.multiplyScalar(Math.exp(-h*(bit.tile?1.37:2.8)))
    w.y-=9.81*h
    p.addScaledVector(w,h)
    const y=ground(p.x,p.z)
    if(y<=0)return false
    if(p.y<y+.035){
      p.y=y+.035
      normal.set(ground(p.x-.5,p.z)-ground(p.x+.5,p.z),1,
        ground(p.x,p.z-.5)-ground(p.x,p.z+.5)).normalize()
      const strike=Math.max(0,-w.dot(normal))
      // Lose the normal component quickly. Keep just enough for a short
      // skip, followed by a damped slide along the changing local slope.
      w.projectOnPlane(normal).multiplyScalar(Math.exp(-h*8-strike*.11))
      if(strike>1)w.addScaledVector(normal,.22*strike)
    }
    return true
  }
  function step(dt,player){
    if(!count)return
    origin.set(player.east,player.altitude,player.south)
    eye.copy(origin).add(camera.position)
    back.set(0,0,1).applyQuaternion(camera.quaternion)
    right.set(1,0,0).applyQuaternion(camera.quaternion)
    up.set(0,1,0).applyQuaternion(camera.quaternion)
    let used=0
    for(let i=count-1;i>=0;i--){
      const bit=particles[i],{p,velocity:w,tile}=bit
      bit.age+=dt
      let remaining=Math.min(bit.age,dt)
      let live=bit.age<bit.life
      while(live&&remaining>0){
        const h=Math.min(remaining,1/120)
        live=move(bit,h)
        remaining-=h
      }
      if(!live){particles[i]=particles[--count];particles[count]=bit;continue}
      const depth=-delta.subVectors(p,eye).dot(back)
      if(depth<.4||depth>480)continue
      const t=bit.age/bit.life
      const alpha=bit.tone*(1-fade(t,.35,1))*(1-fade(depth,120,480))
      if(alpha<.01)continue
      // A foreground ridge is in a separate depth pass.
      let hidden=false
      for(let k=1;k<7;k++){
        const a=k/7
        if(ground(lerp(eye.x,p.x,a),lerp(eye.z,p.z,a))>lerp(eye.y,p.y,a)+.13){hidden=true;break}
      }
      if(hidden)continue
      const dx=w.dot(right),dy=w.dot(up),roll=bit.angle+bit.spin*bit.age
      const angle=tile?roll:Math.atan2(dy,dx),c=Math.cos(angle),s=Math.sin(angle)
      const width=tile?bit.radius:bit.radius*(.69+.31*bit.tone)
      const span=tile?width*(.86+.41*Math.sin(roll)):.041+Math.hypot(dx,dy)*.021
      along.copy(right).multiplyScalar(c*span).addScaledVector(up,s*span)
      across.copy(up).multiplyScalar(c*width).addScaledVector(right,-s*width)
      const heat=1-fade(t,.01,.85)
      const metal=tile===1
      const value=metal?.119+.27*fade(Math.cos(roll),.88,1):.16*bit.tone
      const r=tile?value:.19+1.81*heat
      const green=tile?value*(metal?.95:.68):.024+.83*heat*heat
      const blue=tile?value*(metal?.9:.41):.005+.29*heat**4
      for(let j=0;j<4;j++){
        const u=j&1,l=j>>1,k=used*4+j
        delta.copy(p).addScaledVector(along,2*u-1).addScaledVector(across,2*l-1)
        delta.y=Math.max(delta.y,ground(delta.x,delta.z)+.01)
        delta.sub(origin)
        pos.setXYZ(k,delta.x,delta.y,delta.z)
        uv.setXY(k,(tile+u)*.25,l)
        ink.setXYZW(k,r,green,blue,alpha)
      }
      used++
    }
    mesh.visible=used>0
    g.setDrawRange(0,used*6)
    if(used)for(const a of [pos,uv,ink]){
      a.clearUpdateRanges()
      a.addUpdateRange(0,used*4*a.itemSize)
      a.needsUpdate=true
    }
  }
  function clear(){
    count=carry=0
    mesh.visible=false
    g.setDrawRange(0,0)
  }
  return {drag,step,clear}
}
