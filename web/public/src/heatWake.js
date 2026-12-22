import * as T from 'three'
import {
  Fn, cameraPosition, modelWorldMatrixInverse, positionLocal, screenUV, texture3D,
  uniform, uv, vec3, vec4, viewportTexture
} from 'three/tsl'

// The canopy and both streams sample the same snapshot, after the luminous
// cores. ViewportTextureNode keys its copy by render context and base texture.
export const flightFrame=viewportTexture()
flightFrame.value.minFilter=flightFrame.value.magFilter=T.LinearFilter

// Trilinear vector noise. All three octaves advect through one 128 KiB tile.
function flowField(){
  const n=32, data=new Uint8Array(n*n*n*4)
  let seed=93191
  for(let i=0;i<data.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    data[i]=seed>>>24
  }
  const tex=new T.Data3DTexture(data,n,n,n)
  tex.wrapS=tex.wrapT=tex.wrapR=T.RepeatWrapping
  tex.minFilter=tex.magFilter=T.LinearFilter
  tex.needsUpdate=true
  return tex
}

export function heatWake(scene,craft,camera){
  const field=flowField(), phase=uniform(0), power=uniform(0)
  const focal=uniform(new T.Vector2())
  const material=new T.MeshBasicNodeMaterial({
    name:'Refracted air',transparent:true,depthTest:true,depthWrite:false,
    side:T.FrontSide,fog:false
  })
  material.fragmentNode=Fn(()=>{
    const eye=modelWorldMatrixInverse.mul(vec4(cameraPosition,1)).xyz.toVar()
    const ray=positionLocal.sub(eye).normalize().toVar()
    // Integrate a tapered wake as overlapping ellipsoids. The hull is only
    // a pixel bound, so turning the camera cannot expose a rectangle.
    function lobe(z,sx,sy,sz){
      const scale=vec3(1/sx,1/sy,1/sz)
      const dir=ray.mul(scale).normalize()
      const start=positionLocal.sub(vec3(0,0,z)).mul(scale)
      const p=start.sub(dir.mul(dir.dot(start).min(0)))
      return p.dot(p).smoothstep(.015,1).oneMinus()
    }
    const near=lobe(1.27,.97,.84,1.34)
    const middle=lobe(3.04,1.13,1.05,2.74)
    const far=lobe(5.83,1.45,1.37,3.06)
    const amount=near.mul(.84).add(middle.mul(.75)).add(far.mul(.42)).saturate()

    // A regularized closest point keeps the flow continuous when the lens
    // looks straight down the wake. Each stream has a different tile origin.
    const w=ray.mul(vec3(1,1,.15))
    const travel=vec3(0,0,2.8).sub(positionLocal).dot(w).div(ray.dot(w)).max(0)
    const p=positionLocal.add(ray.mul(travel)).toVar()
    const sample=coord=>texture3D(field,coord.add(uv().x)).level(0).xyz.mul(2).sub(1).toVar()
    const eddy=sample(p.mul(vec3(.109,.137,.071)).sub(vec3(0,0,phase.mul(3))))
    const curl=sample(p.zyx.mul(vec3(.163,.326,.284)).add(eddy.yzx.mul(.043))
      .sub(vec3(phase.mul(6),0,0)))
    const fine=sample(p.xzy.mul(vec3(.57,.29,.65)).add(curl.zxy.mul(.036))
      .sub(vec3(0,phase.mul(8),0)))
    const bend=eddy.mul(.79).add(curl.mul(.71)).add(fine.mul(.38))
    const density=amount.mul(eddy.z.mul(.31).add(.94)).saturate().mul(power).toVar()
    const offset=bend.xy.mul(focal).mul(.104).mul(density).div(eye.distance(p).max(10))
    const image=flightFrame.sample(screenUV.add(offset).clamp(.0005,.9995)).rgb
    // Retain a little moving contrast when the sky is almost uniform.
    const air=image.mul(curl.z.mul(.032).add(1))
    return vec4(air,density.smoothstep(0,.38).mul(.89))
  })()

  const group=new T.Group()
  group.name='Heat shimmer'
  group.visible=false
  scene.add(group)
  for(const seed of [0,.431]){
    const hull=new T.BoxGeometry(3.04,2.9,9.1).translate(0,0,4.43)
    hull.attributes.uv.array.fill(seed)
    const volume=new T.Mesh(hull,material)
    volume.renderOrder=4.5
    group.add(volume)
  }
  return (state,dt,motion,plane,sky,fx)=>{
    const boost=T.MathUtils.clamp(fx.boost,0,1)
    group.visible=state.flight&&(state.view===0||state.view===1)&&boost>.01
    if(!group.visible)return
    group.position.copy(craft.position)
    group.quaternion.copy(craft.quaternion)
    for(let i=0;i<2;i++){
      group.children[i].position.set((plane?1.52:.795)*(i*2-1),-.12,plane?7.80:7.23)
    }
    power.value=boost*(.94+.14*(fx.shock||0))
    phase.value=(phase.value+dt*(.066+.059*boost))%1
    const m=camera.projectionMatrix.elements
    focal.value.set(m[0]*.5,m[5]*.5)
  }
}
