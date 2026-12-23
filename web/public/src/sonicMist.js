// A brief three-dimensional condensation collar. Reuse the tiling cloud
// erosion volume and integrate the curved shell along each viewing ray.
import * as T from 'three'
import {Fn, Loop, vec2, vec3, vec4, float, cameraPosition, modelWorldMatrixInverse,
        positionLocal, positionView, viewportLinearDepth, cameraFar, cameraNear, min, texture, texture3D, screenCoordinate, uniform} from 'three/tsl'

export function sonicMist(scene,craft,{erosion,offsets},airframe=null){
  const axis=uniform(0)
  const strength=uniform(0), age=uniform(0), light=uniform(new T.Color())
  const tail=uniform(new T.Vector4())
  const material=new T.MeshBasicNodeMaterial({transparent:true,depthWrite:false,fog:false})
  // Set the entry point just inside a conservative volume. Use a slightly
  // incomplete ring to retain the shape of the tail when viewed from aft.
  material.fragmentNode=Fn(()=>{
    const eye=modelWorldMatrixInverse.mul(vec4(cameraPosition,1)).xyz
    const dir=positionLocal.sub(eye).normalize().toVar()
    const distance=dir.sign().mul(vec3(8,7,5.4)).sub(positionLocal).div(dir.add(.00001))
    const hit=viewportLinearDepth.mul(cameraFar.sub(cameraNear)).add(cameraNear)
    const scale=vec3(tail.x,tail.y,age.mul(.38).add(.9))
    const metres=hit.add(positionView.z).mul(positionView.length().div(positionView.z.negate().max(.01)))
    const rayLength=min(min(distance.x,distance.y),min(distance.z,metres.div(dir.mul(scale).length()))).max(0).toVar()
    const jitter=texture(offsets,screenCoordinate.div(128)).level(0).r
    const sum=float(0).toVar(),lit=float(0).toVar()
    const steps=26
    const offset=vec3(0,0,age.mul(2.65))
    Loop(steps,({i})=>{
      const t=float(i).add(jitter.mul(.28).add(.36)).mul(rayLength).div(steps)
      const p=positionLocal.add(dir.mul(t)).toVar()
      const wave=texture3D(erosion,p.mul(vec3(.077,.077,.052)).sub(offset.mul(.22))).level(0).rgb.sub(.5).toVar()
      const fine=texture3D(erosion,p.yzx.mul(.23).add(wave.mul(.087)).sub(offset.yzx)).level(0).r.sub(.5)
      const noise=wave.x.mul(.86).add(wave.y.mul(.54)).add(fine.mul(.32)).toVar()
      const r=p.xy.mul(vec2(1,1.16)).length()
      const chord=r.sub(1.41).mul(1.47).add(noise.mul(.97))
      const d=p.z.add(3.48).sub(chord).toVar()
      const edge=d.smoothstep(-.57,.13).mul(d.smoothstep(.22,2.83).oneMinus())
      const mask=r.smoothstep(.69,2.66).mul(r.add(noise).smoothstep(3.79,6.69).oneMinus())
        .mul(p.z.smoothstep(3.62,5.24).oneMinus())
      const portion=edge.mul(mask).mul(noise.mul(1.45).add(.59).saturate()).toVar()
      if(airframe){
        // Convert the expanding, travelling shell back to jet-local metres.
        // Keep a thin clear layer on the metal and a denser band just outside.
        const gap=airframe.sample(p.mul(scale).add(vec3(0,0,axis))).toVar()
        const band=gap.add(noise.mul(.16)).smoothstep(.18,.79).oneMinus()
        const contact=gap.smoothstep(.025,.195).mul(band.mul(.52).add(1))
        portion.mulAssign(contact.sub(1).mul(airframe.ready).add(1))
      }
      sum.addAssign(portion)
      lit.addAssign(portion.mul(wave.z.mul(.49).add(p.y.mul(.077)).add(.95)))
    })
    // Keep the view of the tail clear even when the ray enters the volume
    // just in front of an inset. Fade this holdout at grazing angles.
    const aft=dir.z.negate().smoothstep(.36,.92)
    const xy=positionLocal.xy.add(dir.xy.mul(tail.z.sub(positionLocal.z).div(dir.z.min(-.05))))
    const radius=xy.mul(tail.xy).add(vec2(0,.12)).div(vec2(tail.w,.89)).length()
    const clear=radius.smoothstep(.93,1.53).oneMinus().mul(aft)
    const opacity=sum.mul(rayLength).mul(-.68/steps).exp().oneMinus().mul(strength)
    const side=lit.div(sum.max(.0001)).clamp(.47,1.42)
    return vec4(light.mul(side),opacity.mul(clear.oneMinus()))
  })()
  const cone=new T.Mesh(new T.BoxGeometry(16,14,10.8),material)
  cone.name='Transonic condensation'
  cone.visible=false;cone.renderOrder=2.5
  scene.add(cone)
  const center=new T.Vector3()
  return (state,dt,motion,plane,sky,fx)=>{
    cone.visible=state.flight&&(state.view===0||state.view===1)&&fx.shock>.001
    if(!cone.visible)return
    age.value=fx.progress
    strength.value=fx.shock*[.68,.72,.77,.72,.58,.74][sky]
    light.value.setHex([0xf3f9ff,0xfffaf3,0xf2f8ff,0xcfdbea,0xffdfc3,0xf5fbff][sky])
    light.value.multiplyScalar(sky===3?1.10:1.44)
    const growth=.67+.37*T.MathUtils.smoothstep(fx.progress,0,.23)+.28*fx.progress
    cone.quaternion.copy(craft.quaternion)
    cone.scale.set(growth*(plane?1.07:1),growth,.9+.38*fx.progress)
    const z=(plane?.59:.16)+fx.progress*4.8
    axis.value=z
    cone.position.copy(center.set(0,0,z).applyQuaternion(craft.quaternion))
    tail.value.set(cone.scale.x,cone.scale.y,((plane?7.8:7.23)-z)/cone.scale.z,plane?2.49:1.89)
  }
}
