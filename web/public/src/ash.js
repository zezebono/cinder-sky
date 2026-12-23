// Coordinates stay in the lake's world frame until the final projection.
// Only the individual smoke cells face the eye; banking or changing the
// camera doesn't drag the trail or sparks through the scene.
import * as T from 'three'
import {createCombustion} from './combustion.js'
import {createAirFire} from './airFire.js'
import {createGroundSmoke} from './groundSmoke.js'
import {wreckField,deflect} from './wreckField.js'
const {smoothstep:fade,clamp,lerp}=T.MathUtils
const tau=Math.PI*2
const vec=()=>new T.Vector3()
const limit=1280

// Separate shear patterns for trailing flames and soot. Both use the
// same atlas as the spherical blast and steam, in two draw batches.
let atlas
function brushes(){
  if(atlas)return atlas
  const n=128,bytes=new Uint8ClampedArray(n*n*16*4),grid=new Float32Array(128*128)
  let seed=164
  for(let i=0;i<grid.length;i++){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0
    grid[i]=seed/2147483648-1
  }
  function noise(x,y){
    const i=Math.floor(x),j=Math.floor(y),k=(i+128*j)&16383
    const u=fade(x-i,0,1),v=fade(y-j,0,1)
    return lerp(lerp(grid[k],grid[(k+1)&16383],u),
      lerp(grid[(k+128)&16383],grid[(k+129)&16383],u),v)
  }
  for(let y=0;y<n*4;y++)for(let x=0;x<n*4;x++){
    const tile=Math.floor(x/n)+4*Math.floor(y/n)
    const u=(x%n+.5)*2/n-1,v=(y%n+.5)*2/n-1,r=Math.hypot(u,v)
    if(r>=.97||tile===7)continue
    let red=1,green=1,blue=1,opacity
    if(tile===6)opacity=Math.exp(-7*r*r)
    else{
      const U=u*3.1+tile*23,V=v*3.1+tile*49
      const a=U+.68*noise(U,V),b=V+.59*noise(V+114,U+12)
      let f=0
      for(let i=1;i<=16;i*=2)f+=noise(a*i,b*i)/i
      if(tile>=12){
        // Wind folds a sheet of fire over itself. Ridged noise traces
        // incandescent seams around pockets of unburnt air in the flame.
        const X=U*.78+.31*f,Y=V*1.31+.57*f+.39*noise(U*1.38,V*1.32)
        const g=noise(X,Y)+.53*noise(2*X,2*Y)+.25*noise(4*X,4*Y)+.14*noise(7*X,7*Y)
        const ridge=1-fade(Math.abs(g+.32*f),.01,.25)
        const edge=.57-r+.31*g+.23*f+.076*ridge+.056*noise(a*7,b*6)
        const t=fade(edge+.16*u+.14*ridge,-.036,.86)
        red=.26+.74*fade(t,.005,.36);green=.031+.87*t**2.19;blue=.003+.39*t**5
        opacity=fade(edge,-.064,.181)*(.37+.63*fade(g+.63*ridge,-.86,.45))
      }else if(tile>=8){
        // Lumpy soot. A displaced height difference approximates the
        // raking skylight that catches the outside of each rolling lobe.
        const grain=noise(a*8,b*8),h=noise(U*3,V*3)
        const density=.66-r+.248*f+.058*h+.041*grain
        const slope=noise(a+.32,b+.36)+.46*noise(a*2+.29,b*2+.5)
        const light=.36+.18*v+.27*(f-slope)+.12*grain+.1*h+.22*(1-fade(density,.05,.53))
        red=green=blue=.074+.83*fade(light,0,1.05)
        opacity=fade(density,-.14,.45)*(.91+.09*grain)
      }else{
        const density=.69-r+.196*f+.066*noise(U*3,V*3)
        if(tile<4){
          const light=.53+.28*v+.32*f-.22*noise(a+.35,b+.32)
          red=green=blue=.09+.88*fade(light,.04,1.16)
          opacity=fade(density,-.15,.32)
        }else{
          const hot=density+.33*f+.095*noise(U*6,V*6)
          const t=fade(hot,-.07,1.07)
          red=.39+.61*fade(t,0,.4);green=.014+.82*t**2.47;blue=.004+.43*t**5
          opacity=fade(hot,-.02,.31)*fade(density,-.06,.11)
        }
      }
    }
    const k=4*(x+4*n*y)
    bytes[k]=red*255;bytes[k+1]=green*255;bytes[k+2]=blue*255
    bytes[k+3]=255*opacity*(1-fade(r,.78,.96))
  }
  atlas=new T.DataTexture(new Uint8Array(bytes.buffer),n*4,n*4)
  atlas.magFilter=T.LinearFilter
  atlas.minFilter=T.LinearMipmapLinearFilter
  atlas.generateMipmaps=atlas.needsUpdate=true
  return atlas
}

function cards(scene,additive,max){
  const g=new T.BufferGeometry(),faces=new Uint16Array(max*6)
  function field(name,n){
    const attr=new T.BufferAttribute(new Float32Array(max*4*n),n).setUsage(T.DynamicDrawUsage)
    g.setAttribute(name,attr)
    return attr
  }
  const pos=field('position',3),ink=field('color',4),uv=field('uv',2)
  for(let i=0;i<max;i++){
    const k=4*i
    faces.set([k,k+1,k+2,k+2,k+1,k+3],i*6)
  }
  g.setIndex(new T.BufferAttribute(faces,1))
  const mesh=new T.Mesh(g,new T.MeshBasicMaterial({map:brushes(),vertexColors:true,
    fog:false,toneMapped:false,depthWrite:false,transparent:true,
    blending:additive?T.AdditiveBlending:T.NormalBlending}))
  mesh.frustumCulled=mesh.visible=false
  mesh.renderOrder=additive?2:1
  mesh.name=additive?'Ash • radiance and cinders':'Ash • clouds and flame'
  scene.add(mesh)
  let count=0
  function stamp(q,tile,w,h,a,r,g,b,alpha,offset=0){
    if(alpha<=.002||count===max)return
    const p=q.local,c=Math.cos(a),s=Math.sin(a),k=4*count++
    for(let j=0;j<4;j++){
      const u=j&1,v=j>>1,i=k+j
      const dx=(u?1:-1)*w+offset,dy=(v?1:-1)*h
      const x=c*dx-s*dy,y=s*dx+c*dy
      pos.setXYZ(i,p.x+right.x*x+up.x*y,p.y+right.y*x+up.y*y,p.z+right.z*x+up.z*y)
      ink.setXYZW(i,r,g,b,alpha)
      uv.setXY(i,((tile&3)+u)*.25,((tile>>2)+v)*.25)
    }
  }
  function finish(){
    mesh.visible=count>0
    g.setDrawRange(0,count*6)
    if(count)for(const attr of [pos,uv,ink]){
      attr.clearUpdateRanges()
      attr.addUpdateRange(0,count*4*attr.itemSize)
      attr.needsUpdate=true
    }
    count=0
  }
  return {stamp,finish}
}
const east=new T.Vector3(1,0,0),north=new T.Vector3(0,0,-1)
const right=vec(),up=vec(),back=vec()

export function createAsh(scene,camera,ground,lighting=0,terrainDepth){
  const paint=cards(scene,false,2*limit),glow=cards(scene,true,768)
  // One persistent, unshadowed lamp follows the brightest burning source.
  const light=new T.PointLight(0xff7830,0,38,2)
  light.name='Ash • reflected firelight'
  scene.add(light)
  const spill=lighting>=3
  const orange=new T.Color(0xff7026),hotCore=new T.Color(0xffdc98)
  const flames=createCombustion(scene,camera,terrainDepth)
  const air=createAirFire(scene,camera)
  const smoke=createGroundSmoke(scene,terrainDepth)
  const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
  const pool=Array.from({length:limit},()=>({p:vec(),v:vec(),local:vec(),flow:vec()}))
  const crosswind=vec(),normal=vec(),swirl=vec()
  const visible=[],sources=[],fires=[],delta=vec(),sample=vec(),eye=vec()
  let count=0,next=0,tick=0,seed=497,energy=0
  function rand(){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return seed/4294967296
  }
  function emit(kind,position,size,life){
    const q=pool[count<limit?count++:next++%limit]
    q.kind=kind;q.size=size;q.life=life;q.age=0;q.opacity=1;q.heat=0
    q.p.copy(position);q.v.set(0,0,0);q.flow.set(0,0,0)
    q.obstacle=null
    q.spin=rand()*1.8-.9;q.angle=tau*rand();q.tile=rand()*4|0
    q.phase=rand();q.check=0;q.clear=true
    return q
  }
  function lamp(position,strength,heat=0,reach=34){
    if(strength<=energy)return
    energy=strength
    light.position.copy(position)
    if(spill){
      light.color.copy(orange).lerp(hotCore,heat)
      light.distance=reach
    }
  }
  // Sample in distance, including between successive simulation steps.
  // The timeout also feeds a smouldering stationary wreck at a bounded rate.
  function trail(position,dt,intensity,id,engine=false){
    if(dt<=0||intensity<=0)return
    const k=clamp(intensity,0,1)
    let source=sources.find(s=>s.tick!==tick&&
      (id!=null?s.id===id:s.p.distanceToSquared(position)<900))
    if(!source){
      source={id,p:position.clone(),fraction:1,phase:rand()*tau,flow:vec(),axis:vec(),local:vec(),check:0,clear:true}
      source.engine=engine
      source.seed=source.phase/tau
      source.seconds=0
      sources.push(source)
    }
    source.tick=tick
    source.seconds+=dt
    const length=delta.subVectors(position,source.p).length()
    if(length>35){source.p.copy(position);source.fraction=1;delta.set(0,0,0)}
    // Continuously transport the transverse axes as the fuselage rotates.
    // Successive puffs share a rolling core, then peel apart in the slipstream.
    const speed=delta.length()/dt
    source.flow.copy(delta).multiplyScalar(1/dt)
    normal.copy(source.flow).normalize()
    if(speed<.01)normal.set(0,-1,0)
    source.axis.addScaledVector(normal,-source.axis.dot(normal))
    if(source.axis.lengthSq()<.02){
      source.axis.crossVectors(normal,Math.abs(normal.z)>.82?east:north)
    }
    source.axis.normalize()
    crosswind.crossVectors(normal,source.axis)
    const partial=k<.35
    const rate=Math.max(dt*(10+17*k),delta.length()/(partial?3.1:2.35))
    const total=source.fraction+rate
    source.phase+=dt*(7.1+Math.min(1,speed*.006)*4)
    const wave=source.phase
    const flicker=.82+.164*Math.sin(wave)+.104*Math.sin(2.17*wave+.78)+.063*Math.sin(4.9*wave)
    source.heat=(engine?fade(k,.29,.72):fade(k,.29,.93))*flicker
    source.size=k
    for(let i=1;i<=total;i++){
      const t=(i-source.fraction)/rate
      sample.copy(source.p).addScaledVector(delta,t)
      const turn=2.13*wave+2*rand()+(rand()<.5?0:Math.PI)
      const lobe=(.46+.54*rand())*(.63+.52*k)
      swirl.copy(source.axis).multiplyScalar(Math.sin(turn)).addScaledVector(crosswind,Math.cos(turn))
      const width=(engine?.61:1)*(.71+1.92*k)*(.58+.48*rand()+.24*flicker)
      const q=emit('wake',sample,width,1.1+1.55*k+.47*rand())
      q.age=-dt*t
      q.volume=source.volume??!!flames
      q.flow.copy(source.flow)
      q.p.addScaledVector(swirl,lobe*.43)
      q.v.copy(q.flow).multiplyScalar(.081+.115*rand())
      q.v.addScaledVector(swirl,lobe*(6+rand()*16))
      q.v.y+=2.4*rand()
      q.opacity=(.18+.81*k)*(.78+.22*rand())*(engine?.63:1)
      q.heat=fade(k,.29,.9)*flicker*(.49+.58*rand())
      if(q.heat>.16&&rand()<.78*q.heat){
        const ember=emit('ember',sample,.023+.042*rand(),.13+rand()*.44)
        ember.age=-dt*t
        ember.v.copy(q.flow).multiplyScalar(.32+.44*rand()).addScaledVector(swirl,16+24*rand())
        ember.v.y+=rand()*23-10
        ember.opacity=.58+.4*rand()
      }
    }
    source.p.copy(position);source.fraction=total-Math.floor(total)
    if(spill){
      // Put the luminous gas just outside the moving tear. An emitter
      // buried inside a closed panel contributes no direct light to it.
      sample.copy(position).addScaledVector(normal,-.74*k)
      sample.y+=.55*k
      lamp(sample,337*fade(k,.22,1)*(reduced?.matches?.84:flicker),.09)
    }else lamp(position,207*fade(k,.22,1)*flicker)
  }
  function quench(from,to,drift){
    // The last hot wake is several metres aft of the first water contact.
    // Carry mist along that actual segment while the main spray rises.
    for(let i=0;i<10;i++){
      const t=(i+rand())/10
      const p=sample.lerpVectors(from,to,t)
      p.y=Math.max(.65,p.y*.82)+rand()*.68
      const q=emit('steam',p,1.6+rand()*2.4,.33+.39*rand())
      q.v.copy(drift).multiplyScalar(.17+.16*t)
      q.v.y=2.4+rand()*6.7
      q.age=.026*rand()
      q.opacity=.58+.36*rand()
    }
  }
  // A flame is tied to a hot piece of metal, but each rising fold and
  // column of smoke stays in the air when the metal bounces or slides.
  function fire(position,dt,intensity,id,item){
    if(!(dt>0&&intensity>0))return 0
    const k=clamp(intensity,0,1)
    let source=fires.find(f=>f.tick!==tick&&(id!=null?f.id===id:f.p.distanceToSquared(position)<16))
    if(!source){
      const seed=rand()
      source={id,p:position.clone(),local:vec(),flow:vec(),seed,phase:seed*tau,gas:1,smoke:1,parcel:0}
      fires.push(source)
    }
    source.tick=tick
    source.obstacle=item?wreckField(item,position,source.obstacle):null
    const hot=fade(k,.29,.81),size=.21+.99*k
    const clock=source.phase+=dt*3.7
    const pulse=.91+.103*Math.sin(clock*2.4)+.077*Math.sin(clock*4.18)+.046*Math.cos(clock*7.67)
    source.heat=hot*pulse
    const radiance=k*hot*(reduced?.matches?.89:pulse)
    source.size=size
    delta.subVectors(position,source.p)
    if(delta.lengthSq()>100){source.p.copy(position);delta.set(0,0,0)}
    source.flow.lerp(normal.copy(delta).multiplyScalar(1/dt).clampLength(0,24),1-Math.exp(-dt*13))
    const rate=dt*(2.4+8.6*k)
    const total=source.smoke+rate
    for(let i=1;i<=total;i++){
      const f=(i-source.smoke)/rate
      sample.copy(source.p).addScaledVector(delta,f)
      const s=emit('soot',sample,(.52+1.22*k)*(.71+.5*rand()),4.4+1.52*k+rand()*2.7)
      s.age=-dt*f
      s.strength=k
      s.billows=k>.38&&source.parcel++%3===0
      s.p.x+=size*(rand()-.5)*1.71
      s.p.z+=size*(rand()-.5)*1.71
      s.p.y+=.36*size
      s.opacity=fade(k,0,.24)*(.076+.71*k)*(.75+.25*rand())
      s.heat=source.heat
      // Correlate neighbouring cells, then allow them to roll outwards
      // and lose buoyancy as they entrain the cooler air above the wreck.
      s.v.set(Math.sin(clock*.84)*1.65,1.4+3.65*k*pulse,Math.cos(1.17*clock)*1.55)
      s.v.addScaledVector(normal.copy(delta).multiplyScalar(1/dt).clampLength(0,9),.5)
      s.flow.set(3.6+.64*Math.sin(clock*.47),1.67+3.54*k+rand(),1.11+.71*Math.cos(.64*clock))
      s.obstacle=source.obstacle
      deflect(s.obstacle,s.p,s.v,.29*size)
    }
    source.smoke=total-Math.floor(total)
    if(hot){
      const flux=dt*(8+17*k)
      const n=source.gas+flux
      for(let i=1;i<=n;i++){
        const f=(i-source.gas)/flux
        sample.copy(source.p).addScaledVector(delta,f)
        const angle=rand()*tau,reach=size*(.27+rand()*1.17)
        sample.x+=Math.cos(angle)*reach
        sample.z+=Math.sin(angle)*reach
        const q=emit('tongue',sample,size*(.76+.68*rand()),(.27+.28*rand())*(.55+.57*k))
        q.age=-dt*f
        q.volume=source.volume??!!flames
        q.heat=source.heat
        q.v.set(.81+.97*Math.sin(clock*2.06)-Math.cos(angle),pulse*(4+5.6*rand())*size,
          .43+.91*Math.cos(clock)-Math.sin(angle))
        q.p.y+=q.size*.54
        deflect(source.obstacle,q.p,q.v,.10*size)
        if(rand()<hot*(.18+.28*fade(pulse,.78,1.08))){
          const spark=emit('ember',sample,.023+.035*rand(),.65+rand()*.82)
          spark.age=q.age
          spark.v.set(2+Math.cos(angle)*4,6+9*rand(),.87+Math.sin(angle)*4)
        }
      }
      source.gas=n-Math.floor(n)
      sample.copy(position);sample.y+=1.15*size
      if(spill)lamp(sample,264*radiance,.035,16+15*k)
      else lamp(sample,146*k*source.heat)
    }
    source.p.copy(position)
    return radiance
  }
  function burst(position,size,kind='air',drift){
    const r=clamp(size,1,24),land=kind==='ground'
    const small=r<5,n=land?(small?4:10):(small?9:20)
    const flash=emit('flash',position,r,small?.26:land?.33:.49)
    flash.land=land
    if(drift)flash.flow.copy(drift)
    // Lobes have different centres, rise times and rotation. The longer
    // ejecta streamers carry little pockets of smoke beyond the hot core.
    for(let i=0;i<n;i++){
      const a=rand()*tau,u=rand(),s=r*(.45+.72*rand())
      const q=emit('bloom',position,s,
        small?.46+rand()*.58:land?.85+rand()*.96:1.66+rand()*1.53)
      const speed=r*(.6+2.84*u)
      const rise=r*(land?.47+rand()*1.6:rand()*3-1.1)
      q.v.set(Math.cos(a)*speed,rise,Math.sin(a)*speed)
      if(drift){
        const carry=.34+.21*q.phase
        q.v.x+=drift.x*carry;q.v.z+=drift.z*carry
      }
      q.age=-rand()*.09
      q.heat=.64+.35*rand()
      if(i%4===0){
        for(let j=1;j<=6;j++){
          const w=emit('wisp',position,r*(.34-.035*j),.91+rand()*.8)
          w.v.copy(q.v).multiplyScalar(1+.36*j)
          w.age=-.011*j
          w.opacity=.45+.19*rand()
        }
      }
    }
    for(let i=0;i<(small?18:56);i++){
      const a=rand()*tau,speed=r*(1.4+4.6*rand())
      const q=emit('ember',position,.07+.22*rand(),.47+1.11*rand())
      q.v.set(Math.cos(a)*speed,(land?rand():rand()*2-1)*speed,Math.sin(a)*speed)
      q.size*=small?.34:.58
      if(drift){
        const carry=.39+.24*q.phase
        q.v.x+=drift.x*carry;q.v.z+=drift.z*carry
      }
    }
  }
  // The landscape uses a separate render target. Check lines of sight
  // periodically so falling smoke does not show through a nearer ridge.
  function occluded(q,position=q.p){
    if(!ground)return false
    if(q.check>0)return !q.clear
    q.check=.1+q.phase*.1;q.clear=true
    const steps=Math.min(42,Math.ceil(q.depth/41))
    for(let i=1;i<steps;i++){
      const t=i/steps
      if(ground(lerp(eye.x,position.x,t),lerp(eye.z,position.z,t))>lerp(eye.y,position.y,t)){
        q.clear=false
        break
      }
    }
    return !q.clear
  }
  function draw(q){
    const t=q.age,u=t/q.life,s=q.size,a=q.angle+t*q.spin
    const visibility=fade(q.depth,Math.max(1,s*.9),Math.max(4,s*3.7))*(1-fade(q.depth,2200,4150))
    const alpha=visibility*q.opacity*(1-fade(u,.29,1))
    if(q.kind==='flash'){
      const volume=!q.land&&air?.burst(q,alpha*(reduced?.matches?.48:1))
      const flash=alpha*(1-fade(t,.015,.153))*(reduced?.matches?.19:1)
      glow.stamp(q,6,s*2.12,s*1.96,0,1,.22,.025,alpha*.23)
      glow.stamp(q,4+(q.tile&1),s*.99,s*.88,a,1.72,1.4,.74,flash*(volume?.48:1))
      glow.stamp(q,6,s*.52,s*.61,0,2,1.35,.69,flash*.72)
    }else if(q.kind==='ember'){
      const dx=q.v.dot(right),dy=q.v.dot(up)
      const w=s+(.009+.007*q.phase)*Math.hypot(dx,dy),angle=Math.atan2(dy,dx)
      const h=Math.max(s,q.depth*.00052)
      const heat=1-fade(u,.02,.71)
      glow.stamp(q,6,w*.29,h,angle,2.68,.08+1.06*heat,.011+.14*heat,alpha)
      glow.stamp(q,6,w*.42,h*3,angle,1,.22,.015,alpha*.32)
    }else if(q.kind==='tongue'){
      const height=1+.6*fade(u,0,.49)-.86*fade(u,.53,1)
      const w=s*(.93+.22*Math.sin(a+t*9)-.34*u)
      const angle=Math.atan2(q.v.dot(up),q.v.dot(right))+.28*Math.sin(a+9*t)
      const fire=alpha*q.heat*fade(t,0,.058)*(q.volume ? .014 : 1)*(reduced?.matches?.77:1)
      const hot=1-fade(u,.09,.77)
      paint.stamp(q,12+q.tile,s*1.61*height,w,angle,1.49,.44+.74*hot,.3+.65*hot,fire)
      glow.stamp(q,12+((q.tile+1)&3),s*1.23*height,w*.77,angle+.29*q.spin,
        1.6,.34+.68*hot,.19+.28*hot,fire*.42,-w*.24)
    }else if(q.kind==='soot'){
      const radius=s*(.71+1.26*(1-Math.exp(-t*1.73))+.56*t)
      // The camera can pass through the upper column during the orbit.
      // Fade oversized foreground wisps by their angular size.
      const body=alpha*fade(t,.047,.38)*fade(q.depth,radius*1.1,radius*4.3)
      const volume=smoke&&q.strength>.38&&smoke.available()
      if(volume&&q.billows)smoke.add(q,radius,body)
      const density=volume?.21+.79*Math.max(fade(q.depth,216,325),fade(t,2.63,4.7)):1
      const opacity=body*density
      const lit=q.heat*(1-fade(t,.08,.58))
      const grey=.038+.047*q.phase+.2*fade(u,.14,.94)
      const roll=a*.54+.31*Math.sin(q.angle+t*2.44)
      paint.stamp(q,8+q.tile,radius*1.23,radius,roll,grey+.6*lit,grey+.113*lit,grey*(1+.11*u),opacity)
      // A cooler translucent curl catches light outside the opaque core.
      paint.stamp(q,8+((q.tile+1)&3),radius*1.13,radius*.84,-roll*1.37,
        grey*2.17,grey*2.24,grey*2.4,opacity*.43,radius*.69)
    }else if(q.kind==='wake'){
      const dx=q.flow.dot(right),dy=q.flow.dot(up)
      const slip=clamp(Math.hypot(dx,dy)/132,0,1)
      const angle=Math.atan2(dy-3,dx)+.49*q.spin+.37*Math.sin(q.angle+t*13)
      const duration=(.082+.057*(1-slip))*(.51+q.phase*.8)
      const burn=q.heat*(1-fade(t,.006,duration))
      // Cool the centre of the smoke rapidly. Illuminated lower folds of
      // soot occlude the fire and open up into a blue-grey veil downstream.
      const roll=a+.61*Math.sin(q.phase*6+t*3.6)
      const radius=s*(.78+1.39*(1-Math.exp(-6*t))+.66*t)
      const grey=.045+.19*fade(u,.12,.89)+.046*q.phase
      const coal=(.04+.52*q.heat)*(1-fade(t,.04,.16))
      const shade=grey+.22*coal
      paint.stamp(q,8+q.tile,radius*(1.11+.27*q.phase),radius,roll,
        shade,grey+.068*coal,grey*(1+.22*u),alpha*(.49+.51*fade(t,.01,.079)))
      if(t>.052&&u<.86&&q.opacity>.32){
        const thin=alpha*.39*fade(t,.052,.24)*(1-fade(u,.54,.86))
        paint.stamp(q,8+((q.tile+1)&3),radius*1.53,radius*1.27,-roll*.74,
          grey*1.62,grey*1.66,grey*1.73,thin,radius*.39)
      }
      if(burn>.012){
        const w=s*(.81+.34*slip+.39*q.phase)
        const h=s*(.85+.37*burn+.15*(1-slip))
        const light=visibility*burn*(q.volume ? .21+.71*fade(t,.052,.115) : 1)*(reduced?.matches?.78:1)
        paint.stamp(q,12+q.tile,w,h,angle,1.18,.53+.61*burn,.63,light*.98,-.22*w)
        glow.stamp(q,6,w*1.11,h*1.32,angle,1,.15,.012,light*.087,-.26*w)
        // A second, narrower fold shears off the edge of the plume.
        const tip=light*fade(t,.012,.044)
        paint.stamp(q,12+((q.tile+2)&3),w*.82,h*.62,angle+.61*q.spin,1.17,.56,.29,tip,-w*.66)
        glow.stamp(q,12+((q.tile+1)&3),w*.74,h*.59,angle-.16,1.6,1.15,.78,
          light*.61*(1-fade(t,.003,.057)),-.24*w)
      }
    }else{
      const radius=s*(.38+.76*(1-Math.exp(-7*t))+.61*t)
      if(q.kind==='steam'){
        const warm=(1-fade(t,.015,.25))*(1-q.phase)
        paint.stamp(q,q.tile,radius,radius*.87,a,.63+warm*.53,.71,.78-warm*.25,alpha*.83)
      }else{
        const burn=q.heat*(1-fade(t,.047,.47*(.52+.76*q.phase)))
        const soot=alpha*fade(t,0,.19)
        const grey=.067+.113*u+.061*q.phase
        paint.stamp(q,8+q.tile,radius*1.19,radius,a,grey+.26*burn,grey+.043*burn,grey*1.04,soot*.96)
        if(burn>.01){
          const w=radius*(.59+.44*burn)
          paint.stamp(q,4+(q.tile&1),w,w*.93,-a*1.42,1.33,.46+.64*burn,.86,alpha*burn)
          glow.stamp(q,6,w*1.44,w*1.21,a,1,.17,.021,alpha*burn*.15)
        }
      }
    }
  }
  // Anchor a small, bright core at the moving tear itself. Unlike a
  // distance-sampled puff it cannot slip behind the shell on a long frame.
  function ignition(q){
    if(q.heat<.03)return
    q.check=0
    delta.subVectors(q.p,eye)
    q.depth=-delta.dot(back)
    if(q.depth<2||q.depth>2800||occluded(q))return
    q.local.copy(delta).add(camera.position)
    const wave=q.phase,flame=q.heat*(reduced?.matches?.74:1)
    q.volume=q.engine?air?.engine(q,flame):flames?.add(q,.69+.53*q.size,flame,true)
    const angle=Math.atan2(q.flow.dot(up)-5,q.flow.dot(right))
    const w=.74+1.57*q.size,h=.5+.87*q.size
    for(let i=0;i<3;i++){
      const phase=wave+i*tau/3
      const lift=Math.sin(phase)*.36+Math.sin(2.7*phase)*.18
      const scale=.77+.27*Math.cos(1.7*phase)
      const l=w*scale
      const alpha=flame*(q.volume ? .15 : 1)*(.61+.24*Math.cos(phase))
      glow.stamp(q,12+i,l,h*scale,angle+lift,2.09,1.63,.88,alpha,-l*.5)
    }
    glow.stamp(q,6,w*1.63,h*1.69,angle,1,.27,.041,flame*.25,-.47*w)
  }
  function hearth(q){
    if(q.heat<.02)return
    q.check=0
    delta.subVectors(q.p,eye)
    q.depth=-delta.dot(back)
    if(q.depth<2||q.depth>2800||occluded(q))return
    q.local.copy(delta).add(camera.position)
    const heat=q.heat*(reduced?.matches?.73:1)
    const s=q.size
    q.volume=flames?.add(q,s,heat,false)
    const rise=Math.atan2(up.y,right.y)
    for(let i=0;i<3;i++){
      const phase=q.phase*2.7+i*2.12
      const l=s*(1.35+.37*Math.cos(phase))
      glow.stamp(q,12+i,l,.95*s,rise+.51*Math.sin(phase),1.9,1.41,.69,
        heat*(q.volume ? .15 : 1)*(.58+.19*Math.sin(phase)),l*.41)
    }
    glow.stamp(q,6,s*3.21,s*3.54,rise,1,.19,.02,heat*.23,s*.59)
  }
  function step(dt,player){
    for(let i=sources.length-1;i>=0;i--)if(sources[i].tick!==tick)sources.splice(i,1)
    for(let i=fires.length-1;i>=0;i--)if(fires[i].tick!==tick)fires.splice(i,1)
    tick++
    if(!count){light.intensity=energy=0;air?.finish();smoke?.finish();return}
    right.set(1,0,0).applyQuaternion(camera.quaternion)
    up.set(0,1,0).applyQuaternion(camera.quaternion)
    back.set(0,0,1).applyQuaternion(camera.quaternion)
    eye.set(player.east,player.altitude,player.south).add(camera.position)
    const slope=1/camera.projectionMatrix.elements[5]
    for(let i=count-1;i>=0;i--){
      const q=pool[i]
      q.age+=dt
      if(q.age<0)continue
      if(q.age>=q.life){
        pool[i]=pool[--count];pool[count]=q
        continue
      }
      if(q.kind==='flash'){
        // The centre and its light share the same decelerating drift.
        // Keep q.p at the hit so drift never compounds across frames.
        const t=q.age,r=q.size,u=t/q.life
        sample.copy(q.p).addScaledVector(q.flow,.45*(1-Math.exp(-3.36*t))/3.36)
        if(q.land)sample.y=q.p.y
        else q.check=0
        sample.y+=r*((q.land?.18:.10)+.52*fade(u,0,.76))
        if(spill){
          // A hot brief core gives way to a wider orange fireball. Track
          // the same decelerating ejecta as the bloom cards, in world space.
          const hot=reduced?.matches?0:1-fade(t,.014,.12)
          const after=1-fade(u,.16,1)
          const energyScale=after*(15+hot*26)
          lamp(sample,Math.min(4100,r*r*energyScale),hot*.76,Math.min(84,20+6*r))
        }else lamp(q.land?q.p:sample,8*q.size*q.size*(1-fade(q.age,.025,.55)))
      }
      else if(q.kind==='soot'){
        const h=Math.min(dt,q.age)
        q.p.addScaledVector(q.v,h)
        q.v.multiplyScalar(Math.exp(-h*.82))
        q.p.y+=q.flow.y*h
        const breeze=(1-Math.exp(-q.age*.53))*h
        q.p.x+=breeze*(q.flow.x+1.93*Math.cos(q.angle+q.age*1.84))
        q.p.z+=breeze*(q.flow.z+1.79*Math.sin(q.angle+q.age*1.33))
      }else if(q.kind==='tongue'){
        q.p.addScaledVector(q.v,Math.min(dt,q.age))
      }else{
        const spark=q.kind==='ember'
        const h=Math.min(dt,q.age)
        q.p.addScaledVector(q.v,h)
        q.v.multiplyScalar(Math.exp(-h*(spark?.89:3.36)))
        if(spark)q.v.y-=h*9.81
        else{
          const lift=2.25+q.phase*2.11
          const curl=1.7*fade(q.age,.04,.77)
          q.p.y+=h*(lift+curl*Math.sin(q.angle+q.age*2.5))
          q.p.x+=h*(1.62+Math.sin(q.p.z*.127+q.age)*.81+curl*Math.sin(q.spin+q.age*2))
          q.p.z+=h*(.71*Math.cos(q.p.x*.139+q.age)+curl*Math.cos(q.angle-q.age*2.2))
        }
        if(ground&&q.p.y+q.size<ground(q.p.x,q.p.z))q.age=q.life
      }
      q.check-=dt
      const position=q.kind==='flash'&&!q.land?sample:q.p
      delta.subVectors(position,eye)
      q.depth=-delta.dot(back)
      const pad=q.size*(q.kind==='wake'?6:q.kind==='soot'?10:4)
      if(q.depth<.3||q.depth>4150||
         Math.abs(delta.dot(up))>q.depth*slope+pad||
         Math.abs(delta.dot(right))>q.depth*slope*camera.aspect+pad||occluded(q,position))continue
      q.local.copy(delta).add(camera.position)
      visible.push(q)
    }
    if(energy)light.position.sub(eye).add(camera.position)
    light.intensity=energy*(reduced?.matches?.4:1)
    energy=0
    visible.sort((a,b)=>b.depth-a.depth)
    for(const q of visible)draw(q)
    visible.length=0
    for(const source of sources)ignition(source)
    for(const source of fires)hearth(source)
    paint.finish()
    glow.finish()
    flames?.finish()
    air?.finish()
    smoke?.finish()
  }
  function clear(){
    count=next=tick=energy=sources.length=fires.length=visible.length=0
    light.intensity=0
    paint.finish()
    glow.finish()
    flames?.finish()
    air?.finish()
    smoke?.finish()
  }
  return {trail,fire,burst,quench,step,clear}
}
