// Two draws for the turn effects. The condensation rides on the wings while
// the two trailing ribbons retain their old positions in the moving world.
import * as T from 'three'
import {Fn,Loop,attribute,cameraPosition,cameraFar,cameraNear,positionLocal,positionView,
        texture,uniform,uv,vec2,vec3,vec4,viewportLinearDepth,modelWorldMatrixInverse,
        texture3D,screenCoordinate,float,min} from 'three/tsl'

const {smoothstep,lerp} = T.MathUtils
const tips = [[6.844,-.126,4],[7.4,-.161,4.406]]
const tint = [0xe6f4ff,0xfff6e9,0xf3f8ff,0xcbd9e8,0xffd5ae,0xecf5ff]
const dampness = [.78,.8,.98,1,.86,1]

// Tileable turbulence. Independent scales move at different rates without
// generating new textures or reading back any of the scene every frame.
function noiseTile(){
  const n=128, pixels=new Uint8Array(n*n*4)
  let seed=3139
  for(let band=0;band<3;band++){
    const g=[5,14,38][band]
    const values=Float32Array.from({length:g*g},()=>{
      seed=(Math.imul(seed,1664525)+1013904223)>>>0
      return seed/4294967296
    })
    const get=(i,j)=>values[(j%g)*g+i%g]
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const a=x*g/n,b=y*g/n,i=Math.floor(a),j=Math.floor(b)
      const p=smoothstep(a-i,0,1),q=smoothstep(b-j,0,1)
      const lo=lerp(get(i,j),get(i+1,j),p),hi=lerp(get(i,j+1),get(i+1,j+1),p)
      pixels[(y*n+x)*4+band]=Math.round(255*lerp(lo,hi,q))
    }
  }
  const map=new T.DataTexture(pixels,n,n)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.magFilter=T.LinearFilter
  map.minFilter=T.LinearMipmapLinearFilter
  map.generateMipmaps=map.needsUpdate=true
  return texture(map)
}

function layer(name,material){
  material.transparent=true
  material.depthWrite=false
  material.side=T.DoubleSide
  material.forceSinglePass=true
  material.fog=false
  const mesh=new T.Mesh(new T.BufferGeometry(),material)
  mesh.name=name
  mesh.renderOrder=5
  mesh.frustumCulled=mesh.visible=false
  return mesh
}

// The wing condensation is a shallow volume bounded by the leading edge,
// rather than a stack of sheets. Clip each ray against opaque geometry so
// the tail and raised control surfaces can cut into the passing vapour.
function shoulders({erosion,offsets},clock,light,strength,airframe){
  const material=new T.MeshBasicNodeMaterial({transparent:true,depthWrite:false,fog:false})
  const profile=uniform(new T.Vector4())
  const vector=uniform(new T.Vector3())
  const balance=uniform(0)
  const count=18
  material.fragmentNode=Fn(()=>{
    const eye=modelWorldMatrixInverse.mul(vec4(cameraPosition,1)).xyz.toVar()
    const dir=positionLocal.sub(eye).normalize().toVar()
    const extents=dir.sign().mul(vec3(7.75,1.42,5.6)).add(vec3(0,.9,2))
    const d=extents.sub(positionLocal).div(dir.add(.000001))
    const hit=viewportLinearDepth.mul(cameraFar.sub(cameraNear)).add(cameraNear)
    const opaque=hit.add(positionView.z).mul(positionView.length().div(positionView.z.negate().max(.01)))
    const len=min(min(d.x,d.y),min(d.z,opaque)).max(0).toVar()
    const step=len.div(count).toVar()
    const jitter=texture(offsets,screenCoordinate.div(128)).level(0).r
    const mass=float(0).toVar(),illum=float(0).toVar()
    const backlight=dir.dot(vector).saturate().pow(4)
    const breeze=vec3(clock.mul(.052),clock.mul(.033),clock.mul(-.83))
    Loop(count,({i})=>{
      const t=float(i).add(jitter.mul(.32).add(.34)).mul(step)
      const p=positionLocal.add(dir.mul(t)).toVar()
      const x=p.x.abs().toVar()
      const u=x.sub(profile.x).div(profile.y).toVar()
      const front=profile.z.add(u.mul(profile.w))
      const v=p.z.sub(front).div(u.mul(-4.85).add(8.33)).toVar()
      const edge=u.smoothstep(-.025,.19).mul(u.smoothstep(.47,.988).oneMinus())
      const field=vec3(p.x.mul(.114),p.y.mul(.167),p.z.mul(.052)).add(breeze)
      const wind=texture3D(erosion,field).level(0).rgb.sub(.5).toVar()
      const fine=texture3D(erosion,field.mul(vec3(2.9,2.1,1.29)).add(wind.mul(.058))
        .add(vec3(.13,.51,clock.mul(-.41)))).level(0).rgb.sub(.5).toVar()
      const billow=wind.r.mul(.91).add(wind.b.mul(.67)).add(fine.r.mul(.48)).add(fine.g.mul(.24)).toVar()
      const s=v.add(billow.mul(.103)).add(u.mul(.07)).toVar()
      const crest=s.smoothstep(.016,.175).mul(s.smoothstep(.16,.80).oneMinus())
      const cap=crest.mul(edge).toVar()
      const skin=float(.32).sub(x.sub(2).mul(.082)).add(u.smoothstep(.04,.35).oneMinus().mul(.197))
      const layer=skin.add(cap.mul(strength.mul(.26).add(.12))).add(s.mul(.105))
      const height=p.y.sub(layer).add(wind.g.mul(.29)).add(fine.b.mul(.11)).toVar()
      const thickness=cap.mul(.33).add(.065).add(s.saturate().mul(.13))
      const soft=height.div(thickness).pow2().mul(-1.48).exp()
      const filaments=billow.add(wind.g.mul(.27)).add(cap.mul(.3)).sub(s.mul(.24))
        .smoothstep(-.33,.46)
      const rho=cap.mul(soft).mul(filaments).mul(p.x.sign().mul(balance).add(1)).toVar()
      if(airframe){
        // Follow the actual upper skin through the chine and wing root. The
        // analytic plume still controls lift-off and the free wake downstream.
        const gap=airframe.sample(p).toVar()
        const lift=gap.sub(cap.mul(.19)).sub(.105).add(wind.g.mul(.19)).add(fine.b.mul(.08))
        const sheet=lift.div(thickness.mul(.85)).pow2().mul(-1.6).exp()
        const attached=cap.mul(sheet).mul(filaments).mul(p.x.sign().mul(balance).add(1))
          .mul(p.y.smoothstep(-.16,.22)).mul(1.42)
        const weight=s.smoothstep(.18,.64).oneMinus().mul(.8)
        const corrected=rho.add(attached.sub(rho).mul(weight)).mul(gap.smoothstep(.012,.11))
        rho.addAssign(corrected.sub(rho).mul(airframe.ready))
      }
      const crown=height.div(thickness).mul(.24).add(wind.g.mul(.35)).add(.92)
      mass.addAssign(rho)
      illum.addAssign(crown.mul(rho))
    })
    const opacity=mass.mul(step).mul(-.81).mul(strength).exp().oneMinus().mul(.85)
    const radiance=light.mul(illum.div(mass.max(.0001))).mul(backlight.mul(.71).add(1))
    return vec4(radiance,opacity)
  })()
  const mesh=new T.Mesh(new T.BoxGeometry(15.5,2.84,11.2).translate(0,.9,2),material)
  mesh.name='Condensation • wing volume'
  mesh.renderOrder=5
  mesh.visible=false
  return {mesh,update(plane,craft,sun,fx) {
    if(plane)profile.value.set(1.87,5.52,-2.10,5.66)
    else profile.value.set(1.61,5.13,-1.68,4.7)
    mesh.quaternion.copy(craft.quaternion)
    vector.value.copy(sun.position).normalize().applyQuaternion(inverse.copy(craft.quaternion).invert())
    balance.value=fx.roll*.165
    const side=vector.value.y
    light.value.multiplyScalar(.77+.39*Math.max(0,side))
  }}
}
const inverse=new T.Quaternion()
// A sample becomes stationary relative to the sky as soon as it leaves
// the tip. Fixed-time sampling also keeps the curvature similar at 30/60 Hz.
const count=48,step=1/350
function streams(noise,clock,light){
  const material=new T.MeshBasicNodeMaterial()
  const t=uv().y
  const axis=attribute('thread','vec4')
  const eye=cameraPosition.sub(positionLocal)
  const lateral=axis.xyz.cross(eye).normalize()
  const width=t.mul(.214).add(.044).mul(t.smoothstep(.38,.98).mul(-.55).add(1))
  material.positionNode=positionLocal.add(lateral.mul(width.mul(uv().x)))
  const streak=noise.sample(vec2(uv().x.mul(.15),t.mul(2.4).sub(clock.mul(2.1))))
  const edge=uv().x.add(streak.g.sub(.5).mul(t.mul(.4).add(.11))).abs()
  const core=edge.smoothstep(0,.38).oneMinus().mul(.265)
  const veil=edge.smoothstep(.015,1).oneMinus().mul(.24)
  const breakup=streak.r.mul(.59).add(streak.g.mul(.35)).add(.43)
  const opacity=core.add(veil).mul(axis.w).mul(breakup).saturate()
  material.fragmentNode=vec4(light.mul(1.24),opacity)
  const mesh=layer('Condensation • tip wakes',material)
  const pos=new T.BufferAttribute(new Float32Array(4*count*3),3).setUsage(T.DynamicDrawUsage)
  const thread=new T.BufferAttribute(new Float32Array(4*count*4),4).setUsage(T.DynamicDrawUsage)
  const faces=[],uvs=[]
  for(let side=0;side<2;side++)for(let i=0;i<count;i++){
    uvs.push(-1,i/(count-1),1,i/(count-1))
    const n=(side*count+i)*2
    if(i)faces.push(n-2,n-1,n,n-1,n+1,n)
  }
  mesh.geometry.setIndex(faces)
  mesh.geometry.setAttribute('position',pos)
  mesh.geometry.setAttribute('thread',thread)
  mesh.geometry.setAttribute('uv',new T.Float32BufferAttribute(uvs,2))
  const histories=[-1,1].map(side=>({
    side, anchor:new T.Vector3(), prev:new T.Vector3(),
    points:Array.from({length:count},()=>({at:new T.Vector3(),weight:0})),
    line:Array.from({length:count},()=>new T.Vector3())
  }))
  const direction=new T.Vector3(),up=new T.Vector3(),out=new T.Vector3()
  let remainder=0,prior=0,valid=0
  function clear(){remainder=prior=valid=0;mesh.visible=false}
  function advance(craft,dt,motion,plane,weight,time){
    const [x,y,z]=tips[plane]
    const samples=Math.floor((dt+remainder)/step)
    const active=Math.min(count-1,valid+samples)
    const age0=dt+remainder-samples*step
    up.set(0,1,0).applyQuaternion(craft.quaternion)
    out.set(1,0,0).applyQuaternion(craft.quaternion)
    let visible=false
    for(const {side,points,anchor,prev,line} of histories){
      anchor.set(x*side,y,z).applyQuaternion(craft.quaternion)
      if(!valid)prev.copy(anchor)
      prev.sub(motion)
      for(let i=0;i<valid;i++)points[i].at.sub(motion)
      for(let i=samples-1;i>=0;i--){
        const next=points.pop()
        const fraction=1-(age0+step*i)/dt
        next.at.lerpVectors(prev,anchor,fraction)
        next.weight=lerp(prior,weight,fraction)
        points.unshift(next)
      }
      prev.copy(anchor)
      line[0].copy(anchor)
      for(let i=1;i<=active;i++){
        const p=points[i-1],u=(i-1+age0/step)/(count-1)
        const angle=u*14-time*4.1+side*1.74
        const curl=(.016+.15*u)*smoothstep(u,0,.13)
        const rise=Math.sin(Math.min(1,u*3.5)*Math.PI)*.134-u*u*.4
        const wobble=Math.sin(angle*2.4+side+time*2.2)*.24
        line[i].copy(p.at).addScaledVector(up,rise+(Math.sin(angle)+wobble)*curl)
          .addScaledVector(out,side*((Math.cos(angle)-wobble)*curl-.52*u))
      }
      for(let i=0;i<count;i++){
        const n=((side<0?0:count)+i)*2
        const p=line[Math.min(i,active)]
        direction.subVectors(line[Math.min(i+1,active)],line[Math.min(Math.max(0,i-1),active)])
        if(direction.lengthSq()<1e-6)direction.set(0,0,1)
        const opacity=i>=active?0:(i?points[i-1].weight:weight*.22)*
          (1-smoothstep(i,1,count-1))*(1-.76*i/count)
        visible ||= opacity>.004
        for(let j=n;j<=n+1;j++){
          pos.setXYZ(j,p.x,p.y,p.z)
          thread.setXYZW(j,direction.x,direction.y,direction.z,opacity)
        }
      }
    }
    mesh.visible=visible
    if(visible)pos.needsUpdate=thread.needsUpdate=true
    remainder=age0;prior=weight;valid=active
  }
  return {mesh,advance,clear}
}

export function wingMist(scene,craft,clouds,sun,airframe=null){
  const clock=uniform(0),strength=uniform(0),light=uniform(new T.Color())
  const noise=noiseTile()
  const roots=shoulders(clouds,clock,light,strength,airframe)
  const trails=streams(noise,clock,light)
  const group=new T.Group()
  group.name='Cinder Sky • wing mist'
  group.add(roots.mesh,trails.mesh)
  scene.add(group)
  const previous=new T.Quaternion()
  let last=-1,rest=1
  return function update(state,dt,motion,plane,sky,fx){
    const show=state.flight&&(state.view===0||state.view===1)
    // A camera/attitude reset or a new take must not draw a streak from
    // the old wingtips through the newly levelled aircraft.
    if(!show||plane!==last||dt>.12||state.elapsed<clock.value||
       Math.abs(craft.quaternion.dot(previous))<.945){
      trails.clear()
      last=plane
      rest=1
    }
    previous.copy(craft.quaternion)
    group.visible=show
    if(!show)return
    clock.value=state.elapsed
    light.value.setHex(tint[sky])
    const pull=fx.pull
    const turn=Math.max(smoothstep(pull,.222,.96),.54*smoothstep(Math.abs(fx.pitch),.27,.98))
    const onset=Math.max(Math.abs(fx.pitch),Math.abs(fx.roll))
    strength.value=turn*(.61+onset*.56)*dampness[sky]*(1-fx.shock*.63)
    roots.mesh.visible=strength.value>.005
    roots.update(plane,craft,sun,fx)
    const weight=smoothstep(pull,.21,.98)*dampness[sky]*(.71+onset*.21)
    rest=weight>.004?0:rest+dt
    if(rest>count*step){trails.clear();return}
    if(dt>0&&dt<=.12&&motion)trails.advance(craft,dt,motion,plane,weight,clock.value)
  }
}
