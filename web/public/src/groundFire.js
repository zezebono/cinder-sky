// Burning fuel on the wreck and the soot it sheds use the same periodic
// FireyJS flow field as the jets. The field is sampled in metres, with
// material moving faster at the hot base than in the cooling upper plume.
import * as T from 'three'
import {acquireFlow} from '../vendor/firey/field.js'
import {palettes} from '../vendor/firey/presets.js'

let field
export function fixedFlow(p){
  field??=acquireFlow()
  return T.TSL.texture3D(field.map,p).level(0).sub(.5).mul(3.25).toVar()
}

// Opaque aircraft and the distant landscape are drawn in separate passes.
// Both limits below are distances along the ray from its entry point.
export function visibleMetres(terrainDepth){
  const {positionView,viewportLinearDepth,cameraNear,cameraFar}=T.TSL
  const range=positionView.length()
  const depth=viewportLinearDepth.mul(cameraFar.sub(cameraNear)).add(cameraNear)
  const solid=depth.add(positionView.z).mul(range.div(positionView.z.negate().max(.01)))
  return terrainDepth?solid.min(terrainDepth.mul(100000).sub(range)):solid
}

// Capsule endpoints share the space of the ray. A negative radius disables
// the holdout for plumes without a surviving piece of metal.
export function metalGap(p,a,b){
  const axis=b.sub(a.xyz),offset=p.sub(a.xyz)
  const t=offset.dot(axis).div(axis.dot(axis).max(.000001)).saturate()
  return offset.sub(axis.mul(t)).length().sub(a.w)
}

export function burningFuel(start,dir,step,phase,seed,energy,trans,count,a,b){
  const {vec3,float,mix,Loop}=T.TSL
  const ramp=palettes.flame
  const edge=vec3(...ramp.edge).mul(.54),body=vec3(...ramp.body).mul(.79),white=vec3(...ramp.core)
  const time=phase.mul(1/3.7)
  const offset=vec3(seed,time.mul(-.38),seed.mul(.69))
  Loop(count,({i})=>{
    const p=start.add(dir.mul(float(i).add(.5).mul(step))).toVar()
    const h=p.y.max(0).toVar()
    const travel=h.mul(.32).add(1).sqrt().sub(1)
    const q=vec3(p.x.mul(.123),travel.mul(.67),p.z.mul(.123)).add(offset).toVar()
    const roll=fixedFlow(q)
    const curl=fixedFlow(q.mul(vec3(2.18,1.87,2.18)).add(roll.yzx.mul(.083)))
    const fold=fixedFlow(q.mul(vec3(5.28,3.22,5.28)).add(roll.zxy.mul(.16)).add(curl.xyz.mul(.081)))
    const fine=fixedFlow(q.mul(vec3(10.96,5.17,10.96)).add(curl.yzx.mul(.19)).add(fold.yzx.mul(.082)))
    // Separate filaments rise from the broad pool. Break the hottest
    // layer along its folds, leaving cooler opaque seams between tongues.
    const sway=roll.xz.mul(.76).add(curl.xy.mul(.34)).add(fold.yz.mul(.14))
    const radial=p.xz.add(sway.mul(h.mul(.24).add(.48))).length().toVar()
    const current=roll.y.mul(.35).add(curl.z.mul(.25)).add(fold.x.mul(.18)).add(fine.z.mul(.087))
    const veil=curl.w.add(fold.w.mul(.76)).add(fine.y.mul(.26))
    const rim=veil.abs().smoothstep(.018,.39).oneMinus()
    const fuel=float(.87).sub(radial.mul(.54)).sub(h.mul(.163)).add(current).toVar()
    const envelope=p.xz.length().smoothstep(1.85,2.55).oneMinus()
      .mul(p.y.smoothstep(-.56,.18)).mul(h.smoothstep(5.47,6.72).oneMinus())
    const gap=metalGap(p,a,b).toVar()
    const contact=gap.smoothstep(.02,.54).oneMinus()
    const heat=fuel.add(rim.mul(.196)).sub(roll.w.abs().mul(.15))
      .add(contact.mul(rim.mul(.18).add(.082))).toVar()
    const flame=heat.smoothstep(-.07,.25).mul(rim.mul(1.8).add(.74))
    const soot=fuel.smoothstep(-.42,.13).mul(h.smoothstep(.66,3.59)).mul(.92)
    const optical=flame.add(soot).mul(envelope).mul(gap.smoothstep(-.035,.12)).mul(step)
    const alpha=optical.negate().exp().oneMinus().toVar()
    const k=heat.mul(1.07).add(rim.mul(.13)).add(.033).saturate().toVar()
    const ember=mix(vec3(.019,.014,.013),edge,k.smoothstep(.02,.28))
    const light=mix(mix(ember,body,k.smoothstep(.2,.64)),white,k.smoothstep(.64,1))
    energy.addAssign(light.mul(alpha).mul(trans))
    trans.mulAssign(alpha.oneMinus())
  })
}
