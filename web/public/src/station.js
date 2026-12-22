import {weathering} from './patina.js'
import {instrumentPose} from './maneuvers.js'
// The pilot set is built lazily. Its origin is the eye, so that the near
// surfaces retain depth and parallax independent of the exterior LOD.
import * as T from 'three'
import {deck} from './deck.js'
import {crew} from './crew.js'
import {cockpitCull} from './cockpitCull.js'
import {displays} from './displays.js'
import {windscreen} from './windscreen.js'

function build(parent,su){
  const root=new T.Group()
  root.name=su?'Panoramic flight deck':'Recessed flight deck'
  const instruments=displays(su)
  deck(root,su,instruments.surface)
  const controls=crew(root,su)
  // Only rigid parts and LCDs. The canopy and HUD have their own shaders.
  const cull=cockpitCull(root)
  const glass=windscreen(root,su)
  // A narrow band of light through the side window sweeps across the
  // lower rail. Keep this fill on the Su cockpit so it can't light the other set.
  let shaft
  if(su){
    shaft=new T.SpotLight(0xffedcb,0,1.95,.157,.46,1)
    shaft.position.set(-.47,.13,-.165)
    shaft.target.position.set(-.31,-.655,-.62)
    root.add(shaft,shaft.target)
  }
  weathering(root)
  parent.add(root)
  return {root,cull,step(state,dt,sky){
    const strength=su?([1,.59,.54,.09,.27,.41][sky]??.4)*
      (.67+.33*Math.cos(state.heading+state.bank*2.1)):0
    if(shaft){
      shaft.intensity=strength*20
      shaft.target.position.x=-.31+.11*Math.sin(state.bank+state.heading)
      shaft.target.position.y=-.655+.11*Math.sin(state.pitch*2)
    }
    instruments.update(state,dt,strength)
    controls(state,dt)
    glass(state,dt,sky)
  }}
}

export function pilotStation(scene,craft,sun){
  const sets=[],holder=new T.Group()
  let current
  // Wide, soft return from the sky behind the pilot. The small cool light
  // lower on the console keeps shadows between the keys readable at dusk.
  const warm=new T.Color(0xffad64)
  const bounce=new T.PointLight(0xe0edff,.64,1.91,1.18)
  bounce.position.set(-.175,.254,.136)
  const wash=new T.PointLight(0x92e7fb,.044,1.15,1.35)
  wash.position.set(.06,-.307,-.351)
  holder.add(bounce,wash)
  scene.add(holder)
  holder.visible=false
  function switchPass(inside){
    const sh=sun.shadow,side=inside?1.65:12
    Object.assign(sh.camera,{left:-side,right:side,bottom:-side,top:side,
      near:inside?26:5,far:inside?32:55})
    sh.camera.updateProjectionMatrix()
    sh.normalBias=inside?.0025:.014
    sh.bias=inside?-.00012:-.00017
    sh.radius=inside?3.4:2.65
    holder.visible=inside
  }
  function pose(state,dt,plane,sky){
    const active=state.view===4&&plane!==undefined
    if(active!==holder.visible)switchPass(active)
    if(!active)return
    const set=sets[plane]??=build(holder,plane===1)
    current=set
    for(const part of sets)if(part)part.root.visible=part===set
    bounce.intensity=[.43,.63,.76,.78,.26,.62][sky]??.59
    if(plane===1)bounce.intensity*=sky===0?1.85:1.14
    bounce.color.set(sky===4?0xffc29d:sky===1?0xffefdb:0xe0edff)
    wash.intensity=sky===4?.061:.026
    if(plane===1)wash.intensity=sky===4?.041:sky===0?.078:.046
    if(state.flight&&state.burst?.glow){
      const pulse=state.burst.glow
      bounce.color.lerp(warm,pulse*.23)
      bounce.intensity*=1+pulse*.21
    }
    holder.quaternion.copy(craft.quaternion)
    set.step(instrumentPose(state),dt,sky)
  }
  return {pose,cull(camera){if(holder.visible)current.cull(camera,sun)},get active(){return holder.visible},
    get root(){return holder.visible?current?.root:null}}
}
