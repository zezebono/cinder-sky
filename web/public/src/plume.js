// FireyJS uses one instanced volume for both outlets. Local +Y becomes the
// aircraft's +Z. At the lip the luminous diameter is ~.332 of its bounds.
import {createFire} from '../vendor/firey/fire.js'
import {FrontSide} from 'three'
import {Fn,vec3,vec4} from 'three/tsl'

import {outlets,exhaustGain} from './engines.js'

export async function plume(renderer,second){
  const {x,y,z,width,depth,height}=outlets[Number(second)]
  // The local exhaust kernel interprets a negative phase as a flat nozzle.
  // Different magnitudes prevent the two shear layers moving in unison.
  const ports=[-1,1].map(sign=>({position:[x*sign,0,0],width,depth,height,gain:1,
    phase:(sign<0?3.7:21.5)*(second?1:-1)}))
  // Both external cameras stay outside the plume. Trace from the front
  // faces only, using the 14-sample flight profile on both backends.
  const fire=await createFire({renderer,preset:'afterburner',ports,seed:1328,
    quality:'preview',particles:false,light:false})
  const root=fire.object,mesh=root.children[0],m=mesh.material
  root.rotation.x=Math.PI/2
  root.position.set(0,y,z)
  root.visible=false
  mesh.name='Afterburner ports'
  mesh.renderOrder=3
  m.side=FrontSide
  m.name='Exhaust • luminous vapour'
  // Keep the engine's own colour in scene-linear light. Let heat shimmer
  // refract the result before the shared exposure and filmic display pass.
  const volume=m.fragmentNode
  m.fragmentNode=Fn(()=>{
    const s=volume.toVar()
    const light=second?
      vec3(s.r.mul(.68),s.g.mul(.93).add(s.b.mul(.04)),s.b.mul(1.06).add(s.g.mul(.22))):
      vec3(s.b.mul(.41).add(s.r.mul(.89)),s.g.mul(.57).add(s.r.mul(.26)),
        s.b.mul(.035).add(s.r.mul(.115)).add(s.g.mul(.076)))
    // Preserve the hot compression fronts but let the background through
    // the cooler edges, especially when the two engines overlap in profile.
    const opacity=s.a.mul(s.a.smoothstep(.03,.81).mul(.43).add(.62)).min(.98)
    return vec4(light,opacity)
  })()
  const controls={intensity:0,pressure:1}
  let seconds=0,cold=true
  // Compile against the real HDR pass at zero emission on the first
  // exterior frame. No extra draw on subsequent idle or cockpit frames.
  mesh.onAfterRender=()=>{cold=false}
  function update(state,dt,fx,external){
    seconds+=dt
    // Forward speed alone keeps the nozzle warm but cannot relight the jet.
    const power=Math.max(0,(fx.accel-.05)/.95)
    const r=state.integrity?.regions
    const left=exhaustGain(r?.engineL),right=exhaustGain(r?.engineR)
    if(ports[0].gain!==left||ports[1].gain!==right){
      ports[0].gain=left
      ports[1].gain=right
      fire.setPorts(ports)
    }
    root.visible=external&&(cold||power*Math.max(left,right)>.005)
    if(!root.visible)return
    controls.intensity=power
    // p = rho * a² / gamma, normalized to the flight model's sea level.
    controls.pressure=Math.min(1,state.airDensity*state.soundSpeed**2/(1.4*101290))
    fire.set(controls)
    fire.update(seconds)
    if(cold)mesh.visible=true
  }
  return {root,update,ports}
}
