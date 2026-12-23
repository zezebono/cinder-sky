// Fictional arcade pulses, rendered in the same moving local frame as the jet.
// Each light keeps its own world direction when the player banks away.
import * as T from 'three'
import {createGunSight} from './gunSight.js'
import {shotTerrain,effectMaterial} from './shotTerrain.js'

const capacity=900, period=1/18, lifetime=.83, speed=860
const vector=()=>new T.Vector3()
const sat=x=>Math.min(1,Math.max(0,x))

// One dynamic batch for hot cores, tapered tails, flare and splash flecks.
// Vertex alpha lets an individual pulse die away without changing materials.
function ribbons(scene,terrainDepth){
  const max=384
  const geo=new T.BufferGeometry()
  const attribute=(name,n)=>{
    const attr=new T.BufferAttribute(new Float32Array(max*4*n),n).setUsage(T.DynamicDrawUsage)
    geo.setAttribute(name,attr)
    return attr
  }
  const pos=attribute('position',3),tint=attribute('color',4),uv=attribute('uv',2)
  const indices=new Uint16Array(max*6)
  for(let i=0;i<max;i++){
    const j=i*4
    indices.set([j,j+1,j+2,j+2,j+1,j+3],6*i)
    uv.setXY(j,0,0);uv.setXY(j+1,0,1);uv.setXY(j+2,1,0);uv.setXY(j+3,1,1)
  }
  geo.setIndex(new T.BufferAttribute(indices,1))
  const data=new Uint8Array(64*64*4)
  for(let i=0;i<64*64;i++){
    const x=(i%64-31.5)/32,y=((i>>6)-31.5)/32
    const rim=Math.max(0,1-x*x-y*y)
    data.set([255,255,255,Math.round(255*rim*rim)],i*4)
  }
  const map=new T.DataTexture(data,64,64)
  map.magFilter=map.minFilter=T.LinearFilter
  map.needsUpdate=true
  const material=effectMaterial({vertexColors:true,map,transparent:true,
    blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide,fog:false,toneMapped:false},terrainDepth)
  material.forceSinglePass=true
  const mesh=new T.Mesh(geo,material)
  mesh.name='Arcade trails'
  mesh.frustumCulled=false
  mesh.visible=false
  mesh.renderOrder=3
  scene.add(mesh)
  let count=0
  function quad(a,b,normal,r1,r2,color,alpha,tail=1){
    if(count>=max||alpha<=.001)return
    let i=count++*4
    for(let j=0;j<4;j++,i++){
      const p=j<2?a:b,d=(j%2===0?-1:1)*(j<2?r1:r2)
      pos.setXYZ(i,p.x+normal.x*d,p.y+normal.y*d,p.z+normal.z*d)
      tint.setXYZW(i,...color,alpha*(j<2?tail:1))
    }
  }
  function finish(){
    mesh.visible=count>0
    if(count){
      geo.setDrawRange(0,count*6)
      for(const a of [pos,tint]){
        a.clearUpdateRanges()
        a.addUpdateRange(0,count*4*a.itemSize)
        a.needsUpdate=true
      }
    }
    count=0
  }
  return {quad,finish}
}

export function createBurst(app,onShot,onOpen){
  const {scene,craft,camera,ground}=app
  const stock=[capacity,capacity],held=new Set(),queued=new Set()
  const pool=Array.from({length:32},()=>({age:2,last:vector(),point:vector(),cursor:vector(),dir:vector(),hit:false}))
  const trace=shotTerrain()
  const {quad,finish}=ribbons(scene,app.terrainDepth)
  const center=vector(),normal=vector(),line=vector(),tail=vector(),head=vector()
  const right=vector(),up=vector(),origin=vector(),start=vector(),end=vector()
  const updateSight=createGunSight(speed,lifetime),aim=vector()
  const fire=[1,.32,.048],hot=[1,.91,.62],mist=[.66,.84,1],sand=[.89,.56,.31]
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  let open=false,cool=0,glow=0,slot=0,seed=913
  function random(){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return seed/4294967296
  }
  function press(id){
    // Overlapping taps share one opening shot. Remember their sources so
    // disconnecting a controller cannot erase a keyboard or touch tap.
    if(!held.size||queued.size)queued.add(id)
    held.add(id)
  }
  function release(id){held.delete(id)}
  function cancel(id){
    held.delete(id)
    queued.delete(id)
  }
  function stop(){
    held.clear()
    queued.clear()
  }
  function reset(refill=true){
    stop()
    if(refill)stock.fill(capacity)
    open=false
    glow=cool=0
    updateSight.reset()
    app.prism?.reset()
    for(const p of pool)p.age=2
    finish()
  }
  function emit(state,plane){
    const p=pool[slot++%pool.length]
    p.age=0;p.hit=false
    p.point.copy(origin)
    const spread=state.burst.cue.mode==='aligned'?.58:1
    p.dir.set((random()-.5)*.014*spread,(random()-.5)*.010*spread,0)
      .applyQuaternion(craft.quaternion).add(aim).normalize()
    p.tint=random()
    glow=1
    stock[plane]--
    onShot(state.view===4,stock[plane])
  }
  function halo(point,w,h,ink,strength){
    start.copy(point).addScaledVector(up,-h)
    end.copy(point).addScaledVector(up,h)
    quad(start,end,right,w,w,ink,strength)
  }
  function streak(a,b,radius,ink,alpha,tip=1){
    line.subVectors(b,a)
    normal.subVectors(a,camera.position).cross(line)
    if(normal.lengthSq()<1e-7)normal.copy(right)
    else normal.normalize()
    quad(a,b,normal,radius*.48,radius*tip,ink,alpha,.23)
  }
  function impact(p){
    const t=p.age/.38
    const fade=(1-t)**2
    const color=p.water?mist:sand
    const scale=p.water?1:.63
    center.copy(p.point)
    center.y+=t*3*scale
    halo(center,2+5*t,(1+6*t)*scale,color,fade*.44)
    for(let i=0;i<6;i++){
      const phase=i*2.4+p.tint*9,dx=Math.cos(phase),dz=Math.sin(phase)
      const arc=scale*(3+Math.abs(dx)*5)*t*(1.45-t)
      tail.copy(p.point).addScaledVector(right,dx*t*3)
      head.copy(p.point).addScaledVector(right,dx*t*8)
      tail.y+=arc*.46
      head.y+=arc*(1.8+dz)
      streak(tail,head,.69+t*.55,color,fade*.93)
    }
  }
  function advance(state,dt,motion){
    if(!state.flight)return
    for(const p of pool){
      p.swept=false
      if(p.age>1)continue
      p.last.copy(p.point)
      p.age+=dt
      p.point.sub(motion)
      if(p.hit){
        if(p.age>=.38)p.age=2
        continue
      }
      if(p.age>=lifetime){p.age=2;continue}
      p.swept=true
      // Keep the original time scale for the encounter's moving-mesh
      // substeps. Only the rendered endpoint stops at the surface.
      p.cursor.copy(p.last)
      p.travel=dt*speed
      p.point.addScaledVector(p.dir,p.travel)
      trace.begin(state,p.last,motion)
      p.impactAt=trace.impact(ground,p.point)
      if(p.impactAt<=1){
        p.point.lerpVectors(trace.from,p.point,p.impactAt)
        const surface=ground(state.east+p.point.x,state.south+p.point.z)
        p.hit=true;p.water=surface<=0;p.age=0
      }
    }
    state.burst={traces:pool,glow}
  }
  // The encounter has now resolved old contacts and sampled this frame's
  // rival. Calculate the sight before spawning any new pulses.
  function step(state,dt,plane,motion){
    if(!state.flight)return
    if(state.surrendered||state.boundary?.expired)stop()
    // Standalone simulations supply motion here. The live game advances
    // separately so the encounter can resolve collisions between stages.
    if(motion)advance(state,dt,motion)
    right.set(1,0,0).applyQuaternion(camera.quaternion)
    up.set(0,1,0).applyQuaternion(camera.quaternion)
    // The moving hatch only affects the origin of newly emitted lights.
    const prism=app.prism
    glow=Math.max(0,glow-dt*13)
    cool-=dt
    // Latch taps that begin and end between frames. A held key uses only
    // simulation time, independent of host keyboard auto-repeat.
    const requested=!state.integrity?.down&&stock[plane]>0&&(queued.size>0||held.size>0)
    if(prism&&requested&&!open)onOpen?.()
    open=requested||glow>0
    const ready=!prism||prism.animate(open,dt)
    if(prism)prism.centre.getWorldPosition(origin)
    else origin.set(1.34,.34,-3.45).applyQuaternion(craft.quaternion)
    const b=state.burst
    b.remaining=stock[plane]
    b.firing=ready&&requested
    b.glow=glow
    camera.updateMatrixWorld()
    b.cue=updateSight(state,origin,craft.quaternion,camera,dt,aim)
    if(requested&&ready){
      if(queued.size)cool=0
      while(cool<=0&&stock[plane]){
        emit(state,plane)
        cool+=period
        if(!held.size)break
      }
    }else cool=Math.max(0,cool)
    if(queued.size&&(ready||!stock[plane]))queued.clear()
    b.remaining=stock[plane]
    b.firing=ready&&held.size>0&&stock[plane]>0&&!state.integrity?.down
    b.glow=glow
    if(!b.remaining){b.cue.mode='off';b.cue.visible=false}
    const light=glow*(reduced.matches?.39:1)
    prism?.light(light)
    if(light>0&&state.view!==4&&state.view!==2&&!prism){
      center.copy(origin).addScaledVector(pool[(slot-1)%pool.length].dir,.35)
      halo(center,1.28,1.09,fire,light*.49)
      halo(center,.46,.35,hot,light)
      halo(center,2.38,.096,fire,light*.65)
    }else if(light>0&&state.view!==4&&state.view!==2){
      const scale=.38+.62*sat(origin.distanceTo(camera.position)/24)
      // Move just the bloom towards the eye, along the view ray, so it
      // stays centred and the raised rim can't slice the highlight in half.
      center.subVectors(camera.position,origin).normalize().multiplyScalar(.28).add(origin)
      halo(center,.84*scale,.66*scale,fire,light*.59)
      halo(center,.265*scale,.188*scale,hot,light)
      halo(center,1.32*scale,.063*scale,fire,light*.61)
      // Short luminous afterimage on the lens between rendered frames.
      end.set(0,0,-(.24+.55*glow)).applyQuaternion(craft.quaternion).add(origin)
      streak(end,origin,.105*scale,fire,light*.82)
      streak(end,origin,.044*scale,hot,light)
    }
    for(const p of pool){
      if(p.age>1)continue
      if(p.hit){impact(p);continue}
      const alpha=sat((lifetime-p.age)*4.4)
      const distance=p.point.distanceTo(camera.position)
      const width=Math.min(.079,distance*.0025)+distance*.00212
      head.copy(p.point).addScaledVector(p.dir,6)
      tail.copy(p.point).addScaledVector(p.dir,-Math.min(21+p.tint*11,p.age*640))
      // In first person the flare would cover the glass. Show only
      // the retreating streak, which remains in the same world position.
      if(state.view===4||state.view===2){
        const trim=sat((12-tail.distanceTo(camera.position))/12)
        tail.lerp(head,trim*.68)
      }
      streak(tail,head,width*3.6,fire,alpha*.45)
      streak(tail,head,width*1.4,fire,alpha*.97)
      start.lerpVectors(tail,head,.52)
      streak(start,head,width*.71,hot,alpha*1.37)
      center.lerpVectors(start,head,.77)
      halo(center,width*.91,width*.91,hot,alpha*.92)
    }
    finish()
  }
  return {press,release,cancel,stop,reset,advance,step}
}
