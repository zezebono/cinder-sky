// One dynamic batch of fuel plumes. The hulls only bound the ray integrals.
// World-space orientation keeps the flame volume fixed during camera orbits.
import * as T from 'three'
import {burningFuel,visibleMetres} from './groundFire.js'

const radius=2.55,base=-.56,ceiling=6.72,capacity=8
const sides=[0,2,3,0,3,1, 4,5,7,4,7,6, 0,1,5,0,5,4, 2,6,7,2,7,3, 0,4,6,0,6,2, 1,3,7,1,7,5]
const v=(...args)=>new T.Vector3(...args)

// Trilinear vector noise sampled at four flow scales. The tiny shared field
// is periodic in all directions so neither wind nor time needs wrapping.
let field
function turbulence(){
  if(field)return field
  const n=32,values=new Uint8Array(n*n*n*4)
  let seed=8631
  for(let i=0;i<values.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    values[i]=seed>>>24
  }
  field=new T.Data3DTexture(values,n,n,n)
  field.wrapS=field.wrapT=field.wrapR=T.RepeatWrapping
  field.minFilter=field.magFilter=T.LinearFilter
  field.needsUpdate=true
  return field
}

function radiance(terrainDepth){
  const {Fn,Loop,If,attribute,
    texture3D,vec3,vec4,float,min}=T.TSL
  const mat=new T.MeshBasicNodeMaterial({name:'Burning fuel',transparent:true,
    depthWrite:false,toneMapped:false,fog:false})
  mat.fragmentNode=Fn(()=>{
    const point=attribute('gasPoint','vec4')
    const p0=point.xyz
    const eye=attribute('gasEye','vec3')
    const fuel=attribute('gasFlow','vec4')
    const dir=p0.sub(eye).normalize().toVar()
    const stretch=fuel.w
    const worldScale=dir.mul(vec3(1,stretch,1)).length().mul(fuel.z)
    const halfBox=vec3(radius,(ceiling-base)*.5,radius)
    const origin=p0.sub(vec3(0,(ceiling+base)*.5,0))
    const exit=halfBox.sub(origin.mul(dir.sign())).div(dir.abs().max(.000001)).toVar()
    // Stop *inside* the gas at the nearest piece of opaque wreckage. A
    // burning wing can occlude half a whirl without cutting a flat card.
    const extent=min(min(exit.x,exit.y),min(exit.z,visibleMetres(terrainDepth).div(worldScale))).max(0).toVar()
    const phase=fuel.x
    const wind=vec3(phase.mul(.06),phase.mul(-.71),phase.mul(-.073))
    const energy=vec3(0).toVar(),transmittance=float(1).toVar()
    const noise=p=>texture3D(turbulence(),p.div(32)).level(0).xyz.mul(2).sub(1).toVar()
    If(point.w.greaterThanEqual(0),()=>{
      const count=23
      burningFuel(p0,dir,extent.div(count).toVar(),phase,point.w,energy,transmittance,count,
        attribute('gasA','vec4'),attribute('gasB','vec3'))
    }).Else(()=>{
      const count=27,step=extent.div(count).toVar()
      Loop(count,({i})=>{
        const p=p0.add(dir.mul(float(i).add(.5).mul(step))).toVar()
        // Stretch rising eddies vertically and wind finer curls around them.
        const q=p.mul(vec3(.82,stretch.mul(.205).add(.27),.82)).add(wind).toVar()
        const billow=noise(q)
        const roll=noise(q.zxy.mul(2.17).add(billow.yzx.mul(.51)).sub(wind.zxy.mul(.33)))
        const fold=noise(q.mul(vec3(4.96,4.31,4.96)).add(billow.mul(1.68)).add(roll.mul(.72)).sub(wind.mul(.96)))
        const fine=noise(q.yzx.mul(vec3(7.9,11.5,11.5)).add(roll.zxy.mul(2.42)).add(fold.mul(.95)).sub(wind.yzx.mul(1.12)))
        const h=p.y.max(0).toVar()
        const warp=billow.xz.mul(.96).add(roll.xy.mul(.54)).add(fold.yz.mul(.25))
        const radial=p.xz.add(warp.mul(h.mul(.22).add(.31))).length().toVar()
        const core=radial.mul(.624).add(h.mul(.163))
        const current=billow.y.mul(.39).add(roll.z.mul(.31)).add(fold.x.mul(.189)).add(fine.x.mul(.093))
        const veil=fold.z.add(roll.y.mul(.77)).add(fine.y.mul(.48))
        const front=veil.abs().smoothstep(.04,.42).oneMinus()
        const hot=current.add(.596).sub(core).add(front.mul(.19)).toVar()
        const envelope=p.xz.length().smoothstep(1.91,radius).oneMinus()
          .mul(p.y.smoothstep(base,.27)).mul(h.smoothstep(5.17,ceiling).oneMinus())
        const density=hot.smoothstep(-.12,.16).mul(front.mul(1.84).add(.79)).mul(envelope).mul(step)
        const alpha=density.negate().exp().oneMinus().toVar()
        const warmth=hot.add(.037).mul(1.72).add(front.mul(.087)).saturate().toVar()
        const light=vec3(warmth.mul(2.51).add(.46),warmth.pow(2.09).mul(1.21).add(.014),
          warmth.pow(4.28).mul(.43).add(.004))
        energy.addAssign(light.mul(alpha).mul(transmittance))
        transmittance.mulAssign(alpha.oneMinus())
      })
    })
    const total=transmittance.oneMinus()
    return vec4(energy.div(total.max(.001)),total.mul(fuel.y).saturate())
  })()
  return mat
}

const x=v(),y=v(),z=v(),d=v(),corner=v()
const east=v(1,0,0),north=v(0,0,1)
export function createCombustion(scene,camera,terrainDepth){
  // The numerical tests import only three.core, without a GPU node library.
  if(!T.TSL)return null
  const g=new T.BufferGeometry(),index=[]
  for(let i=0;i<capacity;i++)for(const k of sides)index.push(8*i+k)
  g.setIndex(index)
  function attribute(name,n){
    const a=new T.BufferAttribute(new Float32Array(capacity*8*n),n).setUsage(T.DynamicDrawUsage)
    g.setAttribute(name,a)
    return a
  }
  const position=attribute('position',3),gas=attribute('gasPoint',4)
  const eye=attribute('gasEye',3),params=attribute('gasFlow',4)
  const first=attribute('gasA',4),last=attribute('gasB',3)
  const aLocal=v(),bLocal=v()
  function project(out,at,q,scale){
    d.subVectors(at,q.p).multiplyScalar(1/scale)
    return out.set(d.dot(x),d.dot(y),d.dot(z))
  }
  const mesh=new T.Mesh(g,radiance(terrainDepth))
  mesh.name='Ash • turbulent combustion'
  mesh.renderOrder=1.5
  mesh.visible=mesh.frustumCulled=false
  scene.add(mesh)
  let count=0
  function add(q,scale,heat,flight){
    if(count>=capacity||q.depth>680||q.depth<scale*5||heat<.033)return false
    let stretch=1
    if(flight){
      y.copy(q.flow).negate();y.y+=7
      stretch=1+Math.min(1.19,y.length()*.0057)
      if(y.lengthSq()<1e-6)y.set(0,1,0)
    }else{
      // The slipstream decays as a sliding section comes to a stop.
      y.set(.132+.039*Math.sin(q.phase)-q.flow.x*.034,1,.056+.045*Math.cos(.78*q.phase)-q.flow.z*.034)
    }
    y.normalize()
    // Carry the rolling frame from the airborne trail across vertical
    // turns. Rebuilding it from a cardinal axis can flip the whole plume.
    if(flight)x.copy(q.axis).projectOnPlane(y)
    if(!flight||x.lengthSq()<.001)x.crossVectors(y,Math.abs(y.z)>.91?east:north)
    x.normalize()
    z.crossVectors(x,y)
    d.subVectors(camera.position,q.local).multiplyScalar(1/scale)
    const ex=d.dot(x),ey=d.dot(y)/stretch,ez=d.dot(z)
    if(Math.abs(ex)<radius&&Math.abs(ez)<radius&&ey>base&&ey<ceiling)return false
    // Sample the moving obstruction in the tilted basis of this fuel plume.
    // Ground plumes have uniform scale. Airborne plumes never use the field.
    const obstacle=!flight&&q.obstacle
    if(obstacle){
      project(aLocal,obstacle.a,q,scale)
      project(bLocal,obstacle.b,q,scale)
    }
    for(let i=0;i<8;i++){
      const k=count*8+i,a=i&1?radius:-radius,b=i&2?ceiling:base,c=i&4?radius:-radius
      corner.copy(q.local).addScaledVector(x,a*scale).addScaledVector(y,b*scale*stretch).addScaledVector(z,c*scale)
      position.setXYZ(k,corner.x,corner.y,corner.z)
      gas.setXYZW(k,a,b,c,flight?-1:q.seed)
      eye.setXYZ(k,ex,ey,ez)
      params.setXYZW(k,q.phase,heat,scale,stretch)
      first.setXYZW(k,aLocal.x,aLocal.y,aLocal.z,obstacle?obstacle.radius/scale:-2)
      last.setXYZ(k,bLocal.x,bLocal.y,bLocal.z)
    }
    count++
    return true
  }
  function finish(){
    mesh.visible=count>0
    g.setDrawRange(0,count*sides.length)
    if(count)for(const a of [position,gas,eye,params,first,last])a.needsUpdate=true
    count=0
  }
  return {add,finish}
}
