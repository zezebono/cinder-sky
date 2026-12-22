// A moving nozzle leak and a freely expanding fireball share the FireyJS
// turbulence volume and linear combustion palette. Flight and blast motion
// come from the game clock, not a second simulation or renderer.
import * as T from 'three'
import {acquireFlow} from '../vendor/firey/field.js'
import {palettes} from '../vendor/firey/presets.js'

const {smoothstep:fade,clamp}=T.MathUtils
const maxVolumes=6
const faces=[0,2,3,0,3,1, 4,5,7,4,7,6, 0,1,5,0,5,4, 2,6,7,2,7,3, 0,4,6,0,6,2, 1,3,7,1,7,5]
const vec=(...a)=>new T.Vector3(...a)
let flow
function material(){
  const {Fn,Loop,attribute,texture3D,vec3,vec4,float,mix,positionView,
    viewportLinearDepth,cameraNear,cameraFar}=T.TSL
  const m=new T.MeshBasicNodeMaterial({name:'Airborne fuel',transparent:true,depthWrite:false,fog:false})
  flow??=acquireFlow()
  const ramp=palettes.flame
  m.fragmentNode=Fn(()=>{
    const point=attribute('fuelCoord','vec3')
    const eye=attribute('fuelEye','vec3')
    const fire=attribute('fuelState','vec4')
    const seed=fire.x,age=fire.y,energy=fire.z,jet=fire.w
    const ray=point.sub(eye).toVar(),dir=ray.normalize().toVar()
    // March only the chord inside the ellipsoid, and stop at the first
    // opaque surface even if it lies between the entry and the hot centre.
    const projection=point.dot(dir).negate().toVar()
    const half=projection.mul(projection).add(1).sub(point.dot(point)).max(0).sqrt().toVar()
    const enter=projection.sub(half).max(0).toVar()
    const hit=viewportLinearDepth.mul(cameraFar.sub(cameraNear)).add(cameraNear)
    const stop=hit.div(positionView.z.negate().max(.01)).sub(1).mul(ray.length())
    const steps=16
    const stride=projection.add(half).min(stop).sub(enter).max(0).div(steps).toVar()
    const trans=float(1).toVar(),sum=vec3(0).toVar()
    const field=p=>texture3D(flow.map,p).level(0).xyz.sub(.5).mul(3.1).toVar()
    const edge=vec3(...ramp.edge).mul(.43),body=vec3(...ramp.body).mul(.69),core=vec3(...ramp.core)
    const rise=age.mul(jet.mul(.53).add(.25))
    Loop(steps,({i})=>{
      const p=point.add(dir.mul(enter.add(stride.mul(float(i).add(.5))))).toVar()
      const h=p.y.mul(.5).add(.5)
      const q=p.mul(vec3(.152,.157,.152)).add(vec3(seed,rise.negate(),seed.mul(.37)))
      const roll=field(q)
      const curl=field(q.zxy.mul(2.33).add(roll.yzx.mul(.086)).add(age.mul(.22)))
      const fold=field(q.yzx.mul(6.9).add(curl.zxy.mul(.097)).add(roll.mul(.17)).sub(age.mul(.37)))
      const noise=roll.y.mul(.40).add(curl.x.mul(.33)).add(fold.z.mul(.27)).toVar()
      const radial=p.length().toVar()
      // A fuel front rolls outward and goes dark in pockets. A nozzle
      // flame narrows to a ragged, wind-stretched tip instead.
      const front=radial.sub(.32).sub(age.mul(.27)).add(noise.mul(.44)).abs()
      const ball=float(.64).sub(radial.mul(.66)).sub(age.mul(.77)).sub(front.mul(.27))
      const bend=roll.xz.mul(.29).add(curl.yz.mul(.17)).mul(h.add(.23))
      const stream=float(.68).sub(p.xz.add(bend).length().mul(.95)).sub(h.mul(.69))
      const heat=mix(ball,stream,jet).add(noise.mul(.86)).add(fold.y.mul(.14)).toVar()
      const mask=radial.smoothstep(.74,.996).oneMinus()
      const gas=heat.smoothstep(-.22,.10).mul(mask).mul(stride).mul(4.9)
      const a=gas.negate().exp().oneMinus().toVar()
      // The cooler folds still absorb light, leaving streaks of soot
      // between the brighter tongues of fuel as they tear away.
      const hot=heat.mul(1.59).add(curl.z.mul(.24)).add(.108).saturate().toVar()
      const red=mix(vec3(.052,.023,.016),edge,hot.smoothstep(.0,.25))
      const light=mix(mix(red,body,hot.smoothstep(.16,.59)),core,hot.smoothstep(.58,1))
      sum.addAssign(light.mul(a).mul(trans))
      trans.mulAssign(a.oneMinus())
    })
    const alpha=trans.oneMinus()
    return vec4(sum.div(alpha.max(.001)),alpha.mul(energy).saturate())
  })()
  return m
}

export function createAirFire(scene,camera){
  if(!T.TSL)return null
  const g=new T.BufferGeometry(),index=[]
  for(let i=0;i<maxVolumes;i++)for(const j of faces)index.push(i*8+j)
  g.setIndex(index)
  function attr(name,n){
    const a=new T.BufferAttribute(new Float32Array(maxVolumes*8*n),n).setUsage(T.DynamicDrawUsage)
    g.setAttribute(name,a)
    return a
  }
  const xyz=attr('position',3),local=attr('fuelCoord',3),eye=attr('fuelEye',3),data=attr('fuelState',4)
  const mesh=new T.Mesh(g,material())
  mesh.name='Ash • air fire'
  mesh.frustumCulled=mesh.visible=false
  mesh.renderOrder=1.6
  scene.add(mesh)
  const center=vec(),x=vec(),y=vec(),z=vec(),p=vec()
  let used=0
  function add(width,length,seed,age,power,jet){
    if(used===maxVolumes||power<.012)return false
    p.subVectors(camera.position,center)
    const ex=p.dot(x)/width,ey=p.dot(y)/length,ez=p.dot(z)/width
    if(Math.max(Math.abs(ex),Math.abs(ey),Math.abs(ez))<=1)return false
    for(let k=0;k<8;k++){
      const i=used*8+k,a=k&1?1:-1,b=k&2?1:-1,c=k&4?1:-1
      p.copy(center).addScaledVector(x,a*width).addScaledVector(y,b*length).addScaledVector(z,c*width)
      xyz.setXYZ(i,p.x,p.y,p.z)
      local.setXYZ(i,a,b,c)
      eye.setXYZ(i,ex,ey,ez)
      data.setXYZW(i,seed,age,power,jet)
    }
    used++
    return true
  }
  function burst(q,alpha){
    if(q.land||q.depth>q.size*230)return false
    const age=q.age/q.life
    const radius=q.size*(.25+1.29*(1-Math.exp(-age*6))+.37*age)
    const power=alpha*(1-fade(age,.52,1))*fade(q.depth,radius*1.05,radius*1.8)*(1-fade(q.depth/q.size,155,230))
    center.copy(q.local)
    x.set(1,0,0);y.set(0,1,0);z.set(0,0,1)
    return add(radius,radius*(.87+.24*age),q.phase,age,power,0)
  }
  function engine(q,alpha){
    if(q.depth>480)return false
    y.copy(q.flow).negate()
    const speed=y.length()
    if(speed<1)return false
    y.y+=12
    if(y.lengthSq()<.01)y.set(0,1,0)
    y.normalize()
    x.copy(q.axis).projectOnPlane(y)
    if(x.lengthSq()<.001)return false
    x.normalize()
    z.crossVectors(x,y)
    const length=(.82+3.22*q.size)*(.6+.53*clamp(speed/260,0,1))
    center.copy(q.local).addScaledVector(y,.79*length)
    const width=.58+.73*q.size
    return add(width,length,q.seed,q.seconds,alpha*(1-fade(q.depth,340,480)),1)
  }
  function finish(){
    g.setDrawRange(0,used*faces.length)
    mesh.visible=used>0
    if(used)for(const a of [xyz,local,eye,data])a.needsUpdate=true
    used=0
  }
  return {burst,engine,finish}
}
