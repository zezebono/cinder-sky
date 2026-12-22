// State for the arcade animation. Run once on the simulation clock, even when
// the HUD is hidden. No view change, photo capture or redraw can fire a cue.
import * as T from 'three'
const {smoothstep,damp,clamp}=T.MathUtils
export const sonicSpeed=340

export function flightFX(){
  let armed,age
  const fx={reset,step}
  function reset(){
    armed=true;age=10
    Object.assign(fx,{boost:0,pull:0,shock:0,progress:0,crossed:false,supersonic:false,
      roll:0,pitch:0,accel:0,kick:0})
  }
  reset()
  function step(state,dt,throttle,roll,pitch){
    const sound=state.soundSpeed??sonicSpeed
    fx.supersonic=state.speed>=sound
    fx.crossed=armed&&fx.supersonic
    if(fx.crossed){age=0;armed=false}
    else age+=dt
    if(state.speed<sound*.91&&age>1.15)armed=true
    fx.progress=clamp(age/.78,0,1)
    fx.shock=smoothstep(age,0,.12)*(1-smoothstep(age,.16,.78))
    fx.kick=Math.exp(-age*7)*Math.sin(age*29)
    fx.accel=damp(fx.accel,state.power??(throttle?1:0),throttle?4.5:6.2,dt)
    // The glow leads the acceleration. The wake hangs in the air a little longer.
    fx.boost=fx.accel*.62+smoothstep(state.speed,215,358)*.38
    const bank=state.bank/1.24, tilt=state.pitch/.58
    const pressure=smoothstep(state.dynamicPressure??23000,2000,23500)
    const load=pressure*Math.max(smoothstep(Math.abs((state.normalG??1)-1),.4,6.4),
      smoothstep(Math.abs(state.aoa??0),.12,.38),.42*Math.abs(roll-bank))
    fx.pull=damp(fx.pull,clamp(load,0,1),load>fx.pull?8:4.7,dt)
    // Keep the two sides visibly opposed throughout a held turn. The
    // difference between input and attitude gives an initial stroke and
    // a shorter counterstroke as the player lets go.
    fx.roll=clamp(.80*roll+.49*(roll-bank),-1.18,1.18)
    fx.pitch=clamp(.73*pitch+.46*(pitch-tilt),-1.12,1.12)
  }
  return fx
}

// One visual response per pair of meshes. The outside panel leads the
// inboard one, followed by the larger tail. Limit combined inputs so a
// diagonal turn cannot fold the skin over itself.
const surfaces=[
  {roll:.306,pitch:.177,travel:.405,rate:20,damping:.82},
  {roll:.439,pitch:.114,travel:.535,rate:26,damping:.76},
  {roll:.269,pitch:.297,travel:.338,rate:17,damping:.84},
  {roll:-.15,pitch:0,travel:.182,rate:15,damping:.88}
]
for(const s of surfaces){
  s.decay=s.damping*s.rate
  s.frequency=Math.sqrt(s.rate*s.rate-s.decay*s.decay)
}

// The outer panel's leading seam sweeps back and then forward near the
// tip. A single straight hinge exposes sky through the bend. Keep the
// visible trailing edge rigid and flex the narrow strip beside the seam.
function outerSeal({object,axis,point}){
  const g=object.geometry,p=g.attributes.position
  const ribs=new Map(),key=i=>Math.round(p.getX(i)*1000)
  for(let i=0;i<p.count;i++){
    const id=key(i)
    ribs.set(id,Math.min(ribs.get(id)??Infinity,p.getZ(i)))
  }
  // Inverse rotation of each local hinge offset through Rodrigues' formula.
  // Two relative morphs keep this on the GPU and leave the rest mesh intact.
  const a=new T.BufferAttribute(new Float32Array(3*p.count),3)
  const b=new T.BufferAttribute(new Float32Array(3*p.count),3)
  for(let i=0;i<p.count;i++){
    const front=ribs.get(key(i))
    const z=point.z+(p.getX(i)-point.x)*axis.z/axis.x
    const d=Math.max(0,front-z)*(1-smoothstep(p.getZ(i)-front,.04,.49))
    a.setXYZ(i,-d*axis.y,d*axis.x,0)
    b.setXYZ(i,d*axis.x*axis.z,d*axis.y*axis.z,d*(axis.z*axis.z-1))
  }
  g.morphTargetsRelative=true
  g.morphAttributes.position=[a,b]
  object.updateMorphTargets()
  return object.morphTargetInfluences
}
export function animateSurfaces(joints,fx,flight,dt){
  if(!joints)return
  for(const joint of joints){
    const {object,point,axis,side,part}=joint
    const {roll,pitch,travel,rate,decay,frequency}=surfaces[part]
    const swing=(part===3?1:side)*roll*fx.roll
    const target=clamp(swing-pitch*fx.pitch+(part===0?.024*fx.pull:0),-travel,travel)
    // Exact damped spring step with a small amount of settling on reversals.
    const fall=Math.exp(-decay*dt), c=fall*Math.cos(frequency*dt)
    const s=fall*Math.sin(frequency*dt)/frequency
    const diff=joint.angle-target,v=joint.velocity
    joint.angle=flight?target+diff*c+(v+decay*diff)*s:0
    joint.velocity=flight?v*c-(v*decay+rate*rate*diff)*s:0
    object.quaternion.setFromAxisAngle(axis,joint.angle)
    object.position.copy(point).applyQuaternion(object.quaternion).negate().add(point)
    if(part===1){
      const seal=joint.seal??=outerSeal(joint)
      seal[0]=Math.sin(joint.angle)
      seal[1]=1-Math.cos(joint.angle)
    }
  }
}
