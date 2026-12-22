// Lake impact. Keep the sheet, entrained air and droplets in world space.
// Units inside a plume are for a unit impact. Smaller impacts scale time by
// sqrt(length) so the falling water keeps the same acceleration.
import * as T from 'three'
const {clamp,lerp,smoothstep:fade}=T.MathUtils
const vec=()=>new T.Vector3()
const tau=Math.PI*2
function random(seed){
  return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
}

let atlas
function droplets(){
  if(atlas)return atlas
  const n=96,size=4*n,data=new Uint8ClampedArray(size*size*4)
  const rand=random(33467),field=Float32Array.from({length:16384},()=>rand()-.5)
  function noise(x,y){
    const i=Math.floor(x),j=Math.floor(y),a=fade(x-i,0,1),b=fade(y-j,0,1)
    const k=i+128*j
    return lerp(lerp(field[k&16383],field[(k+1)&16383],a),
      lerp(field[(k+128)&16383],field[(k+129)&16383],a),b)
  }
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const tile=Math.floor(x/n)+4*Math.floor(y/n),k=(x+y*size)*4
    const u=2*(x%n+.5)/n-1,v=2*(y%n+.5)/n-1,r2=u*u+v*v
    const p=u*3.8+tile*31,q=v*3.8+tile*85
    const a=p+.82*noise(p,q),b=q+.81*noise(q,p)
    const f=noise(a,b)+.57*noise(2*a,2*b)+.35*noise(4*a,4*b)
    const grit=noise(8*a,8*b)*.55+.75*(rand()-.5)
    let alpha,luma=.77+.47*f+.33*grit
    if(tile<4){
      // Aerated water. Broken wisps along the outer crest.
      const radius=1-r2+.57*f+.25*grit
      alpha=fade(radius,.06,.93)*(.72+.45*grit+.32*f)
    }else if(tile<8){
      // Fine suspended mist. Its large soft edges fill only the low bow wave.
      alpha=fade(1-r2+.44*f,0,.98)*(.8+.4*f+.19*grit)
      luma=.91+.18*f
    }else if(tile<12){
      // Warp the thin curtains along their direction of travel.
      const w=p+noise(q*.4,p*.33)+.52*f
      const streak=noise(w*2,q*.4)+.69*noise(w*5,q*.57)+.37*noise(w*10,q)+grit*.4
      alpha=fade(.79-u*u+.31*f,.02,.67)*fade(.74-.48*v+streak,.13,1.13)
      luma=.76+streak*.39
    }else if(tile<15){
      const ridge=noise(a,1.15*v)+noise(a*3,1.7*v)*.65+grit*.46
      alpha=fade(1-.89*r2+.33*f,0,.95)*fade(.54+ridge,.03,.64)
      luma=.71+.59*ridge
    }else{
      alpha=Math.exp(-5*r2)
      luma=1
    }
    data[k]=data[k+1]=data[k+2]=255*luma
    data[k+3]=255*alpha*(1-fade(Math.max(Math.abs(u),Math.abs(v)),.8,.985))
  }
  atlas=new T.DataTexture(new Uint8Array(data.buffer),size,size)
  atlas.magFilter=T.LinearFilter
  atlas.minFilter=T.LinearMipmapLinearFilter
  atlas.needsUpdate=atlas.generateMipmaps=true
  return atlas
}

// A shared dynamic draw. Curtains use the actual edges of two neighbouring
// arcs. Only fine spray and the tiny beads are turned towards the viewer.
const capacity=4096
function drawBatch(scene){
  const geometry=new T.BufferGeometry()
  function buffer(name,n){
    const attr=new T.BufferAttribute(new Float32Array(capacity*4*n),n).setUsage(T.DynamicDrawUsage)
    geometry.setAttribute(name,attr)
    return attr
  }
  const pos=buffer('position',3),uv=buffer('uv',2),color=buffer('color',4)
  const index=new T.BufferAttribute(new Uint16Array(capacity*6),1).setUsage(T.DynamicDrawUsage)
  geometry.setIndex(index)
  const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial({vertexColors:true,map:droplets(),
    fog:false,toneMapped:false,transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true}))
  mesh.visible=mesh.frustumCulled=false
  mesh.renderOrder=5
  mesh.name='Lake • falling spray'
  scene.add(mesh)
  const depth=new Float32Array(capacity),order=[]
  const back=vec(),eye=vec()
  let light=1,warm=0,dusk=0
  const sun=scene.children.find(m=>m.isDirectionalLight)
  function begin(camera){
    eye.copy(camera.position)
    back.set(0,0,1).applyQuaternion(camera.quaternion)
    light=clamp(.72+.21*(scene.environmentIntensity??1),.61,1.06)
    warm=sun?clamp(sun.color.r-sun.color.b,0,.85):0
    // Low sun rims the higher droplets. Most light in the spray's base
    // is scattered sky light, which falls off at dusk.
    dusk=fade(warm,.64,.84)
    light*=1-.4*dusk
  }
  function quad(a,b,c,d,tile,tint,alpha){
    const i=order.length
    if(alpha<.008||i>=capacity)return
    const z=(eye.x-a.x)*back.x+(eye.y-a.y)*back.y+(eye.z-a.z)*back.z
    if(z<.2)return
    depth[i]=z
    order.push(i)
    const k=i*4,u=(tile&3)*.25,v=(tile>>2)*.25
    pos.setXYZ(k,a.x,a.y,a.z);pos.setXYZ(k+1,b.x,b.y,b.z)
    pos.setXYZ(k+2,c.x,c.y,c.z);pos.setXYZ(k+3,d.x,d.y,d.z)
    uv.setXY(k,u,v);uv.setXY(k+1,u+.25,v)
    uv.setXY(k+2,u,v+.25);uv.setXY(k+3,u+.25,v+.25)
    const l=tint*light
    const rim=dusk*fade(tint,.45,1.1)
    const red=l*(.55+.22*fade(tint,.28,1.1)+warm*.09+.48*rim+.095*dusk)
    const blue=l*(1.026-warm*.08-.23*rim)
    for(let j=k;j<k+4;j++)color.setXYZW(j,red,l*(.84+.035*rim),blue,alpha)
  }
  function flush(){
    order.sort((a,b)=>depth[b]-depth[a])
    for(let i=0;i<order.length;i++){
      const k=order[i]*4
      index.setXYZ(i*6,k,k+1,k+2)
      index.setXYZ(i*6+3,k+2,k+1,k+3)
    }
    const n=order.length
    geometry.setDrawRange(0,n*6)
    mesh.visible=n>0
    if(n)for(const attr of [pos,color,uv,index]){
      attr.clearUpdateRanges()
      attr.addUpdateRange(0,n*(attr===index?6:4*attr.itemSize))
      attr.needsUpdate=true
    }
    order.length=0
  }
  return {begin,quad,flush}
}

// Analytic gravity plus velocity-proportional drag, also used at sheet edges
// so a falling curtain never becomes a rigid painted spike.
function arc(out,origin,seed,age,s){
  const k=seed.drag,t=(1-Math.exp(-k*age))/k
  return out.set(origin.x+s*(seed.x+seed.vx*t),origin.y+s*(seed.h+seed.vy*t+9.81*(t-age)/k),
    origin.z+s*(seed.z+seed.vz*t))
}

export function createSpray(scene,camera,ground){
  const batch=drawBatch(scene),plumes=[]
  const right=vec(),up=vec(),width=vec(),height=vec(),eye=vec(),sun=vec(),origin=vec()
  const a=vec(),b=vec(),c=vec(),d=vec(),point=vec(),next=vec(),along=vec()
  const key=scene.children.find(m=>m.isDirectionalLight)
  let counter=132
  function impact(position,incoming,scale=1){
    if(!(scale>0))return
    const rand=random(++counter*1307),s=clamp(scale,.1,1.4)
    const speed=Math.hypot(incoming.x,incoming.z)
    const dx=speed?incoming.x/speed:0,dz=speed?incoming.z/speed:-1
    const force=clamp(.68+Math.abs(incoming.y)*.0041,.77,1.095)
    const drive=clamp(speed*.069,0,12)
    const parts=[],sheets=[]
    const plume={at:position.clone(),s,age:0,parts,sheets,time:Math.sqrt(s)}
    plume.at.y=0
    if(plumes.length>=6){
      const smallest=plumes.reduce((a,b)=>a.s<=b.s?a:b)
      if(smallest.s>s)return
      plumes.splice(plumes.indexOf(smallest),1)
    }
    plumes.push(plume)
    const fraction=s<.5?.2:1
    // The long axis follows the entering body. Faster, shallower strikes
    // displace water farther down the track with an asymmetric bow fan.
    function seed(angle,out,lift,delay,drift,drag,track,spread){
      const vx=out*Math.cos(angle)+drift,vz=out*Math.sin(angle)
      return {x:track*dx-spread*dz,z:track*dz+spread*dx,h:.06,
        vx:dx*vx-dz*vz,vy:lift*force,vz:dz*vx+dx*vz,
        drag,delay,phase:rand(),tone:.79+.29*rand(),tile:rand()*4|0}
    }
    const count=s<.5?7:19,offset=rand()*tau
    for(let i=0;i<count;i++){
      const angle=offset+i*2.4+(rand()-.5)*.63
      const low=i%3===0,base=low?18+rand()*11:4+rand()*12
      const lift=low?7+rand()*8:(i%4===1?29+rand()*6:16+rand()*12)
      const spread=rand()*2.5-1.25,track=(rand()-.29)*drive*.79
      const delay=(i%4===0?0:.027*rand()+Math.max(track,0)*.017)
      const width=.19+rand()*.72,drag=1.23+rand()*.37
      const drift=drive*(.58+.67*rand())
      const ribs=[]
      for(let j=0;j<5;j++){
        const f=j/4-.5
        const theta=angle+width*f
        const rib=seed(theta,base*(1+.13*rand()),lift*(.81+.24*rand()),delay,drift,drag,track,spread)
        ribs.push(rib)
        if(j>0)sheets.push([ribs[j-1],rib])
      }
      for(let j=0;j<(s<.5?24:55);j++){
        const atom=j%5===0,bead=j%5===1||j%5===2
        const theta=angle+(rand()-.5)*width*1.5
        const lag=rand()*.37
        const radial=atom?.39+rand()*.68:bead?1.03+rand()*.83:.84+rand()*.39
        const vy=lift*(atom?.34+rand()*.68:bead?.73+rand()*.56:.75+rand()*.39)
        const p=seed(theta,base*radial,vy,delay+lag*(bead?.43:1),drift,
          drag+(rand()-.5)*.42,track+rand()*1.7-.85,spread+rand()-.5)
        p.kind=bead?'bead':atom?'foam':'lace'
        p.radius=bead?.024+rand()*.071:atom?1.17+rand()*1.67:.38+rand()*.92
        p.life=bead?3.6:atom?1.36+.73*rand():1.29+rand()*1.18
        parts.push(p)
      }
    }
    // Fine rain shears away from the main curtain and outlives the froth.
    for(let j=0;j<327*fraction;j++){
      const theta=rand()*tau,radial=rand()**.75
      const p=seed(theta,3+radial*23,10+rand()*23-6*radial,rand()*.52,
        drive*(.46+.47*rand()),.91+rand()*.56,drive*(rand()-.24),rand()*4-2)
      p.kind='bead';p.radius=.017+rand()*.042;p.life=3.8
      parts.push(p)
    }
    for(let j=0;j<101*fraction;j++){
      const theta=rand()*tau,lag=rand()**1.7
      const p=seed(theta,5+rand()*20,3+rand()*12,.12*rand()+lag,drive*(.34+rand()),1.82,
        drive*rand()*1.13,rand()*3-1.5)
      p.kind='mist';p.radius=2.6+rand()*3.6;p.life=2.2+rand()*1.25
      parts.push(p)
    }
  }

  function card(p,w,h,angle,tile,luma,alpha){
    if(alpha<.008)return
    const cs=Math.cos(angle),sn=Math.sin(angle)
    width.copy(right).multiplyScalar(cs*w).addScaledVector(up,sn*w)
    height.copy(up).multiplyScalar(cs*h).addScaledVector(right,-sn*h)
    const lift=Math.abs(width.y)+Math.abs(height.y)
    if(lift>p.y-origin.y){
      const k=Math.max(0,(p.y-origin.y)/lift)
      height.multiplyScalar(k);width.y*=k
      alpha*=fade(k,0,.57)
    }
    batch.quad(a.copy(p).sub(width).sub(height),b.copy(p).add(width).sub(height),
      c.copy(p).sub(width).add(height),d.copy(p).add(width).add(height),tile,luma,alpha)
  }

  function draw(plume){
    const {s,at,parts,sheets}=plume,t=plume.age/plume.time
    const distance=eye.distanceTo(at)
    if(distance>1500*s||distance<.5)return
    if(ground&&distance>100){
      for(let i=1;i<12;i++){
        const f=i/12
        if(ground(lerp(eye.x,at.x,f),lerp(eye.z,at.z,f))>lerp(eye.y,20*s,f))return
      }
    }
    const visibility=1-fade(distance/s,620,1500)
    origin.set(at.x-eye.x+camera.position.x,camera.position.y-eye.y,at.z-eye.z+camera.position.z)
    if(t<1.29)for(const [l,r] of sheets){
      const age=t-l.delay
      if(age<=0)continue
      const alpha=.81*visibility*(1-fade(age,.27,1.16))
      // The crest moves first. As the emission stops the lower edge
      // catches up, tears into lace and turns to the ballistic beads below.
      const tail=Math.max(0,age-.51)
      arc(a,origin,l,tail,s);arc(b,origin,r,tail,s)
      arc(c,origin,l,age,s);arc(d,origin,r,age,s)
      const crest=(Math.min(c.y,d.y)-origin.y)/s
      if(crest<=0)continue
      const luma=.49+clamp(crest/16,0,.53)
      batch.quad(a,b,c,d,8+l.tile,luma,alpha*fade(crest,0,1.1))
    }
    for(const p of parts){
      const age=t-p.delay
      if(age<=0||age>=p.life)continue
      const mist=p.kind==='mist',bead=p.kind==='bead'
      arc(point,origin,p,age,s)
      if(mist){
        point.y=origin.y+s*(.21+(p.vy*.24+.63)*(1-Math.exp(-age*4)))
        point.x+=s*age*(.71+1.36*p.phase)
      }
      const y=(point.y-origin.y)/s
      if(y<=0)continue
      const alpha=visibility*fade(age,0,.085)*(1-fade(age/p.life,.39,1))
      const side=clamp(((point.x-origin.x)*sun.x+(point.z-origin.z)*sun.z)/s,-8,8)
      const light=(.45+.62*fade(y,0,13)+.026*side)*p.tone
      const w=p.radius*s
      if(mist){
        const size=w*(.54+age*.45)
        card(point,size*1.44,size*.82,p.phase-.5,p.tile+4,light,.102*alpha)
      }else if(p.kind==='foam'){
        const size=w*(.68+age*.65)
        card(point,size,size*1.15,tau*p.phase+.23*age,p.tile,light,.44*alpha)
      }else{
        arc(next,origin,p,age+.022,s)
        along.subVectors(next,point)
        const dx=along.dot(right),dy=along.dot(up)
        const angle=Math.atan2(-dx,dy),span=Math.hypot(dx,dy)
        if(bead){
          const flash=fade(Math.cos(12*age+tau*p.phase),.76,1)
          card(point,w,w+.37*span,angle,15,light+.66*flash+.15,.86*alpha)
        }else{
          // Aerated strands lose coherence near the apex and break
          // into vertical veils as the individual drops start to fall.
          const veil=fade(age,.42,.96)
          const size=w*(.62+age*.35),stretch=1.18*size+span*2.19
          if(veil<1)card(point,size,stretch,angle,p.tile%3+12,light+.09,.48*alpha*(1-veil))
          if(veil>0){
            const thin=.19+.44*fade(y,0,8)
            const tilt=.37*along.dot(right)/(.33+Math.abs(dy))
            card(point,size*1.61,stretch*1.67,-tilt,p.tile,light,.37*thin*alpha*veil)
            card(point,size*.52,stretch*2.24,-tilt*.83,p.tile+8,light,.26*thin*alpha*veil)
          }
        }
      }
    }
  }
  function step(dt,player){
    if(!plumes.length)return
    batch.begin(camera)
    right.set(1,0,0).applyQuaternion(camera.quaternion)
    up.set(0,1,0).applyQuaternion(camera.quaternion)
    eye.set(player.east,player.altitude,player.south).add(camera.position)
    sun.copy(key?.position??up).normalize()
    for(let i=plumes.length-1;i>=0;i--){
      const plume=plumes[i]
      plume.age+=dt
      if(plume.age>=4.5*plume.time)plumes.splice(i,1)
      else draw(plume)
    }
    batch.flush()
  }
  function clear(){
    plumes.length=0
    batch.flush()
  }
  return {impact,step,clear}
}
