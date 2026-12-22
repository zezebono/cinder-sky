import {Vector3} from 'three'

// The HUD and newly emitted arcade pulses use one direction for this frame.
// Neither the aircraft controls nor pulses already in flight are steered.
export function createGunSight(speed,lifetime){
  const axis=new Vector3(),point=new Vector3(),offset=new Vector3(),travel=new Vector3()
  const steady=new Vector3(),path=new Vector3(),adjust=new Vector3(),aim=new Vector3()
  const cue={mode:'off',visible:false,x:.5,y:.5,arc:0,error:0}
  const trim=new Vector3()
  let lastView=-1
  function reset(){lastView=-1}
  function update(state,origin,quaternion,camera,dt=0,direction){
    cue.mode='off'
    cue.visible=false
    cue.arc=cue.error=0
    const b=state.burst,p=state.focus
    axis.set(0,0,-1).applyQuaternion(quaternion)
    direction?.copy(axis)
    if(!state.flight||!b?.remaining||state.integrity?.down||state.watching||
       state.damage>=1||![0,2,4].includes(state.view)||(state.view===4&&state.panelView>.76)){
      reset()
      return cue
    }
    // Chase view follows the flight path. Soften short excursions of the
    // nose above/below it. First-person cameras already ride with the nose.
    const assist=dt>0&&Number.isFinite(state.pathAngle)&&Number.isFinite(state.heading)
    if(lastView!==state.view||!assist||dt>.15){steady.copy(axis);trim.set(0,0,0)}
    else steady.lerp(axis,-Math.expm1(-dt/.15)).normalize()
    lastView=state.view
    aim.copy(axis)
    if(assist&&state.view===0){
      const a=state.pathAngle+.013,h=state.heading,c=Math.cos(a)
      path.set(-Math.sin(h)*c,Math.sin(a),-Math.cos(h)*c)
      aim.copy(steady).lerp(path,.56).normalize()
    }
    let mode='manual',time=0,depth=0
    if(p?.rival&&!p.off&&!p.covered&&!p.behind&&p.phase!=='destroyed'&&p.phase!=='hidden'){
      offset.set(p.dx,p.dy,p.dz).sub(origin)
      depth=offset.dot(axis)
      travel.set(p.vx,p.vy,p.vz)
      time=depth/(speed-travel.dot(axis))
      if(depth>12&&depth>.92*offset.length()&&time>0&&time<lifetime){
        mode='tracking'
        if(assist){
          // Ease toward the box only near the centre of the sight. This
          // fades continuously with error, without any lock or snap.
          adjust.copy(offset).addScaledVector(travel,time).normalize().sub(aim)
          const weight=.9/(1+(adjust.length()/.072)**2)
          if(state.view===0)aim.addScaledVector(adjust,weight).normalize()
          else{
            // With the camera fixed to the nose, ease the adjustment
            // itself to avoid a sudden reversal as the box crosses it.
            trim.lerp(adjust.multiplyScalar(weight),-Math.expm1(-dt/.128))
            aim.add(trim).normalize()
          }
        }
      }
    }
    if(mode==='manual')trim.set(0,0,0)
    if(mode==='manual'&&!b.firing&&!b.glow)return cue
    // Bound assistance during hard breaks, even when a target crosses us.
    adjust.subVectors(aim,axis)
    const amount=adjust.length()
    if(amount>.075)adjust.setLength(.075+.04*Math.tanh((amount-.075)/.04))
    aim.copy(axis).add(adjust).normalize()
    if(mode==='tracking'){
      // Reproject the actual firing direction onto the target depth plane.
      time=depth/(speed*aim.dot(axis)-travel.dot(axis))
      if(!(time>0&&time<lifetime))return cue
      point.copy(aim).multiplyScalar(time*speed).addScaledVector(travel,-time)
      cue.error=point.distanceTo(offset)
      cue.arc=time/lifetime
      if(cue.error<2.8)mode='aligned'
      point.add(origin)
    }else point.copy(origin).addScaledVector(aim,360)
    point.project(camera)
    if(!(point.z>=-1&&point.z<=1&&Math.abs(point.x)<.94&&Math.abs(point.y)<.91))return cue
    direction?.copy(aim)
    cue.x=.5+point.x*.5
    cue.y=.5-point.y*.5
    cue.visible=true
    cue.mode=mode
    return cue
  }
  update.reset=reset
  return update
}
