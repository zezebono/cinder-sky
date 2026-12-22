// Ejecta in lake-relative metres. Each plume is seeded in the tangent frame
// of the slope. The distant terrain is in a separate pass, so sample its
// height here as well for ricochets and to keep dust on the hillside.
import * as T from 'three'
const {lerp,smoothstep:fade,clamp}=T.MathUtils
const v=()=>new T.Vector3()
const tau=2*Math.PI
function random(seed){
  return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
}

let map
function brushes(){
  if(map)return map
  const n=80,size=n*4,bytes=new Uint8ClampedArray(size*size*4)
  const rand=random(3319),grid=Float32Array.from({length:16384},()=>rand()-.5)
  function noise(x,y){
    const i=Math.floor(x),j=Math.floor(y),a=fade(x-i,0,1),b=fade(y-j,0,1)
    const k=i+j*128
    return lerp(lerp(grid[k&16383],grid[(k+1)&16383],a),
      lerp(grid[(k+128)&16383],grid[(k+129)&16383],a),b)
  }
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const tile=(x/n|0)+4*(y/n|0)
    const u=2*((x%n+.5)/n)-1,w=2*((y%n+.5)/n)-1,r=u*u+w*w
    const a=tile*21+u*3.8,b=tile*29+w*3.8
    const p=a+1.1*noise(a,b),q=b+.9*noise(b,a)
    const f=noise(p,q)+.54*noise(2*p,2*q)+.31*noise(4*p,4*q)
    const grain=rand()-.5
    let alpha,shade
    if(tile<8){
      // Folded granular dust with coarse dark pockets in the denser jets.
      const body=1-r+.62*f+.16*grain
      alpha=fade(body,.05,1.14)*clamp(.78+.37*f+.32*grain,.1,1)
      shade=.76+.41*(f-noise(p+.34,q+.41))+.2*grain
    }else if(tile<12){
      // A clump sheds closely spaced, lengthwise sprays of finer grit.
      const t=7*w+f
      const streak=noise(t,u*1.4)+.64*noise(2*t,u*2.5)+grain*.48
      alpha=fade(.79-r+.6*streak,.05,.81)*fade(streak+.15,-.4,.53)
      shade=.7+.33*streak+.43*grain
    }else{
      // Faceted silhouettes. Drawn small, with a different bright face
      // rotating into view on each tumble.
      const h=Math.max(Math.abs(u+.3*w),Math.abs(w-.15*u),.84*Math.abs(u-w))
      alpha=1-fade(h+.19*f,.64,.78)
      shade=.43+.37*Number(w+.21*u>.22*f)+.23*f+.34*grain
    }
    const k=4*(x+size*y)
    bytes[k]=bytes[k+1]=bytes[k+2]=255*shade
    bytes[k+3]=255*alpha*(1-fade(Math.max(Math.abs(u),Math.abs(w)),.77,.98))
  }
  map=new T.DataTexture(new Uint8Array(bytes.buffer),size,size)
  map.name='Crushed earth'
  map.magFilter=T.LinearFilter
  map.minFilter=T.LinearMipmapLinearFilter
  map.generateMipmaps=map.needsUpdate=true
  return map
}

const limit=1800
function batch(scene){
  const g=new T.BufferGeometry()
  function field(name,n){
    const a=new T.BufferAttribute(new Float32Array(limit*4*n),n).setUsage(T.DynamicDrawUsage)
    g.setAttribute(name,a)
    return a
  }
  const pos=field('position',3),uv=field('uv',2),ink=field('color',4)
  const indices=new T.BufferAttribute(new Uint16Array(limit*6),1).setUsage(T.DynamicDrawUsage)
  g.setIndex(indices)
  const mesh=new T.Mesh(g,new T.MeshBasicMaterial({transparent:true,map:brushes(),
    fog:false,toneMapped:false,depthWrite:false,vertexColors:true,side:T.DoubleSide,forceSinglePass:true}))
  mesh.visible=mesh.frustumCulled=false
  mesh.renderOrder=3
  mesh.name='Soil • stones and sheared dust'
  scene.add(mesh)
  const depth=new Float32Array(limit),order=[]
  function card(point,across,up,origin,ground,z,tile,red,green,blue,alpha){
    const i=order.length
    if(i>=limit||alpha<.006||z<.2)return
    order.push(i)
    depth[i]=z
    for(let k=0;k<4;k++){
      const u=k&1,w=k>>1,j=i*4+k
      const x=point.x+(2*u-1)*across.x+(2*w-1)*up.x
      const y=point.y+(2*u-1)*across.y+(2*w-1)*up.y
      const south=point.z+(2*u-1)*across.z+(2*w-1)*up.z
      const h=Math.max(y,ground(x,south),0)
      pos.setXYZ(j,x-origin.x,h-origin.y,south-origin.z)
      uv.setXY(j,((tile&3)+u)*.25,((tile>>2)+w)*.25)
      const bright=tile<8?clamp(.86+(h-point.y)*.05,.57,1.26):1
      ink.setXYZW(j,red*bright,green*bright,blue*bright,alpha)
    }
  }
  function flush(){
    order.sort((a,b)=>depth[b]-depth[a])
    for(let i=0;i<order.length;i++){
      const j=4*order[i]
      indices.setXYZ(i*6,j,j+1,j+2)
      indices.setXYZ(i*6+3,j+2,j+1,j+3)
    }
    const n=order.length
    mesh.visible=n>0
    g.setDrawRange(0,6*n)
    if(n)for(const a of [pos,uv,ink,indices]){
      a.clearUpdateRanges()
      a.addUpdateRange(0,n*(a===indices?6:4*a.itemSize))
      a.needsUpdate=true
    }
    order.length=0
  }
  return {card,flush}
}

export function createSoil(scene,camera,ground){
  const plumes=[],draw=batch(scene),sun=scene.children.find(o=>o.isDirectionalLight)
  const eye=v(),origin=v(),back=v(),right=v(),up=v(),key=v()
  const point=v(),velocity=v(),width=v(),height=v(),offset=v()
  let sequence=3,warm=0
  const wake=[]

  // Use the closed form for linear drag so clods follow the same arcs on
  // uneven frames. Find their first ground crossing between samples on a
  // fixed clock. Only the larger stones have enough energy for a skip.
  function arc(a,t,s){
    const decay=Math.exp(-a.drag*t),travel=(1-decay)/a.drag
    point.copy(a.start).addScaledVector(a.speed,s*travel)
    point.y+=9.81*s*(travel-t)/a.drag
    velocity.copy(a.speed).multiplyScalar(decay)
    velocity.y-=9.81*travel
    return point.y<Math.max(0,ground(point.x,point.z))
  }
  function fly(a,t,s){
    while(a.checked<t){
      const from=a.checked
      a.checked+=.05
      if(!arc(a,a.checked,s))continue
      let low=from,high=a.checked
      for(let i=0;i<5;i++){
        const mid=.5*(low+high)
        if(arc(a,mid,s))high=mid
        else low=mid
      }
      arc(a,high,s)
      a.checked=Infinity
      a.stop=high
      const {x,z}=point,y=ground(x,z)
      if(y<=0||a.kind!=='clod'||a.radius<.136)break
      const n=v().set(ground(x-1,z)-ground(x+1,z),2,ground(x,z-1)-ground(x,z+1)).normalize()
      const down=-velocity.dot(n)
      if(down<2)break
      const speed=velocity.clone().projectOnPlane(n).multiplyScalar(.43).addScaledVector(n,.26*down)
      a.skip={start:v().set(x,y+.02*s,z),speed,drag:a.drag,checked:0,stop:Infinity}
    }
    if(t>=a.stop)return !!a.skip&&fly(a.skip,t-a.stop,s)
    return !arc(a,t,s)
  }

  function impact(p,inbound,normal,size=1){
    if(!(size>0))return
    const s=clamp(size,.1,1.4),small=s<.5
    if(plumes.length>=8){
      const least=plumes.reduce((a,b)=>a.s<=b.s?a:b)
      if(least.s>s)return
      plumes.splice(plumes.indexOf(least),1)
    }
    const rand=random(++sequence*1877),clock=Math.sqrt(s)
    const center=v().copy(p)
    center.y=Math.max(0,ground(p.x,p.z))
    const forward=inbound.clone().projectOnPlane(normal)
    const drift=clamp(forward.length()*.16,0,22)
    const punch=clamp(.67+Math.abs(normal.dot(inbound))*.004,.73,1.22)
    if(forward.lengthSq()<.001)forward.set(0,0,-1).projectOnPlane(normal)
    forward.normalize()
    const side=v().crossVectors(forward,normal).normalize()
    const parts=[]
    plumes.push({center,s,clock,parts,age:0})
    // The fan is a set of related jets. Its fastest pebbles leave first.
    // The dust between them loses velocity much sooner and is lifted by
    // hot air. A tangential hit leaves a longer groove down the slope.
    const count=small?6:17
    for(let i=0;i<count;i++){
      const angle=i*2.4+rand()*.71,track=drift*(rand()-.19)*.58
      const along=drift*(.42+.78*rand()),cross=rand()*3-1.5
      const tall=i%3===0,spread=tall?6+rand()*11:14+rand()*19
      const rise=(tall?19+rand()*13:5+rand()*12)*punch
      const lag=Math.max(0,track)*.013+rand()*.027
      const release=center.clone().addScaledVector(forward,track*s).addScaledVector(side,cross*s)
      release.y=ground(release.x,release.z)+.12*s
      if(release.y<0)continue
      function seed(kind,t,radial,lift,delay,drag,radius,life){
        const speed=forward.clone().multiplyScalar(along+Math.cos(t)*radial)
          .addScaledVector(side,Math.sin(t)*radial).addScaledVector(normal,lift)
        parts.push({kind,start:release,speed,delay:lag+delay,drag,radius,life,checked:0,stop:Infinity,
          tile:rand()*4|0,phase:rand()*tau,tone:.72+.55*rand()})
      }
      for(let j=0;j<(small?7:20);j++){
        const r=rand()**3
        seed('clod',angle+(rand()-.5)*.54,spread*(.71+rand()*.73),
          rise*(.68+.78*rand()),rand()*.16,.48+.48*rand(),.039+.205*r,2.95+rand())
      }
      for(let j=0;j<(small?2:7);j++){
        const fraction=.47+rand()*.69
        seed('grit',angle+(rand()-.5)*.32,spread*fraction,
          rise*fraction,.19*rand(),1.24+.53*rand(),.32+.69*rand(),.51+.56*rand())
      }
      for(let j=0;j<(small?3:8);j++){
        const low=j%2===0
        seed(low?'sheet':'dust',angle+(rand()-.5)*.88,
          spread*(low?1.13+rand()*.57:.42+rand()*.84),
          low?1+rand()*5:rise*(.41+.58*rand()),rand()**2*.46,
          low?1.38+rand()*.92:1.68+rand()*.8,2.3+rand()*2.27,
          low?2.11+rand()*2.43:2.6+rand()*2.73)
      }
    }
  }

  function render(plume){
    const {center,s,parts,clock}=plume,time=plume.age/clock
    const distance=eye.distanceTo(center)
    if(distance>1400*s)return
    // The camera pass has no depth for ridges in the landscape pass.
    if(distance>95)for(let i=1;i<16;i++){
      const t=i/16
      if(ground(lerp(eye.x,center.x,t),lerp(eye.z,center.z,t))>lerp(eye.y,center.y+10*s,t))return
    }
    const visibility=1-fade(distance/s,490,1400)
    for(const a of parts){
      const t=time-a.delay
      if(t<=0||t>=a.life)continue
      const rock=a.kind==='clod',grit=a.kind==='grit',low=a.kind==='sheet'
      if(rock||grit){
        if(!fly(a,t,s))continue
      }else{
        const travel=(1-Math.exp(-a.drag*t))/a.drag
        point.copy(a.start).addScaledVector(a.speed,s*travel)
        const gust=1-Math.exp(-.94*t)
        point.x+=s*t*(1.7+.94*Math.sin(a.phase+t))
        point.z+=s*t*.96*Math.cos(a.phase+t*.72)
        point.y+=s*gust*(low?.51:1.94+.65*Math.sin(t*2+a.phase))
        const floor=ground(point.x,point.z)
        const base=low?.56+travel*1.7:.58+travel*2.6
        if(low)point.y=floor+s*base
        else point.y=Math.max(point.y,floor+s*base)
        if(point.y<=0)continue
      }
      const z=-offset.subVectors(point,eye).dot(back)
      if(z<=.3)continue
      let w,h,angle,tile,red,green,blue
      let alpha=visibility*fade(t,0,.048)*(1-fade(t/a.life,.32,1))
      const hot=1-fade(time,.03,.51)
      const sunlit=clamp(.45+offset.subVectors(point,center).dot(key)/(.1+s*32),0,1)
      const tone=a.tone*(.83+.36*sunlit)
      if(rock||grit){
        const dx=velocity.dot(right),dy=velocity.dot(up),speed=Math.hypot(dx,dy)
        const r=a.radius*s
        angle=Math.atan2(dy,dx)
        if(rock){
          const turn=a.phase*7+t*13
          angle+=Math.cos(turn)*.58
          w=r+.005*speed*s;h=r*(.63+.34*Math.sin(turn))
          const light=(.12+.19*sunlit+.067*Math.sin(turn))*tone
          tile=12+a.tile
          red=light+.23*hot;green=light*.78+.083*hot;blue=light*.54
        }else{
          w=r*(.96+t)+.074*speed*s;h=r*(.36+t)
          tile=8+a.tile
          red=(.245+.28*hot)*tone;green=.153*tone;blue=.082*tone
          alpha*=.87
        }
      }else{
        const radius=s*a.radius*(.49+.87*(1-Math.exp(-5*t))+.67*t)
        w=radius*(low?1.51:1.13)
        h=radius*(low?.51:.96)
        angle=low?Math.atan2(-right.y,up.y)+Math.sin(a.phase)*.14:a.phase+t*.41
        tile=(low?0:4)+a.tile
        const d=(.25+.15*sunlit+.09*fade(t,0,3))*tone
        red=d+.38*hot;green=d*.72+.12*hot;blue=d*.48
        // Dilute rapidly as the front broadens. A much thinner residue
        // can continue moving through the wreckage without hiding it.
        alpha*=(low?.31:.235)*(.038+.50*Math.exp(-2.21*t))*fade(z,radius*.92,radius*3.4)
      }
      const cos=Math.cos(angle),sin=Math.sin(angle)
      width.copy(right).multiplyScalar(cos*w).addScaledVector(up,sin*w)
      height.copy(up).multiplyScalar(cos*h).addScaledVector(right,-sin*h)
      draw.card(point,width,height,origin,ground,z,tile,red,green*(1-.17*warm),blue*(1-.27*warm),alpha)
    }
  }

  // A sliding keel scrapes a shallow ribbon of earth from the actual
  // contact path, long after the initial column has started to rise.
  function scuff(p,speed,n){
    const rand=random(++sequence*7919)
    const side=v().crossVectors(speed,n).normalize()
    for(const sign of [-1,1]){
      if(wake.length>=64)wake.shift()
      const pos=p.clone().addScaledVector(side,sign*(.6+.84*rand()))
      const flow=speed.clone().multiplyScalar(.1+.09*rand()).addScaledVector(side,sign*(1.8+rand()*3))
      wake.push({pos,flow,age:0,lifetime:.85+rand()*.85,size:.58+.54*rand(),tile:rand()*4|0})
    }
  }
  function step(dt,player){
    if(!plumes.length&&!wake.length)return
    origin.set(player.east,player.altitude,player.south)
    eye.copy(origin).add(camera.position)
    right.set(1,0,0).applyQuaternion(camera.quaternion)
    up.set(0,1,0).applyQuaternion(camera.quaternion)
    back.set(0,0,1).applyQuaternion(camera.quaternion)
    key.copy(sun?.position??up).normalize()
    warm=sun?clamp(sun.color.r-sun.color.b,0,.87):0
    for(let i=plumes.length-1;i>=0;i--){
      const p=plumes[i]
      p.age+=dt
      if(p.age>=5.95*p.clock)plumes.splice(i,1)
      else render(p)
    }
    for(let i=wake.length-1;i>=0;i--){
      const puff=wake[i],t=puff.age+=dt
      if(t>=puff.lifetime){wake.splice(i,1);continue}
      point.copy(puff.pos).addScaledVector(puff.flow,(1-Math.exp(-3*t))/3)
      const floor=ground(point.x,point.z)
      if(floor<=0)continue
      point.y=floor+.16+.81*t
      const z=-offset.subVectors(point,eye).dot(back)
      if(z<=0||z>280)continue
      const r=puff.size*(.54+1.9*t)
      width.copy(right).multiplyScalar(1.57*r)
      height.copy(up).multiplyScalar(r*.73)
      const alpha=fade(t,0,.063)*(1-fade(t/puff.lifetime,.08,1))*.35
      draw.card(point,width,height,origin,ground,z,puff.tile,.22,.145,.083,alpha)
    }
    draw.flush()
  }
  function clear(){plumes.length=wake.length=0;draw.flush()}
  return {impact,step,clear,scuff}
}
