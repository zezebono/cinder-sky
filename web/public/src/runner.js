// A scrolling arcade playfield. A game piece advances down the board
// while following a moving figure or a nearby, still-lit collectible.
// All positions used for touching and drawing are the same THREE points.
import {Vector3,Quaternion,Line3,Sphere,Ray} from 'three'

export function runner(){
  const pos=new Vector3(),previous=new Vector3(),local=new Vector3(),goal=new Vector3()
  const oldStars=[],delta=new Vector3(),board=new Quaternion(),inverse=new Quaternion()
  const ray=new Ray(),sphere=new Sphere(new Vector3()),crossing=new Vector3()
  const line=new Line3(previous,pos)
  let span,age,chosen
  function remember(stars){
    for(let i=0;i<stars.length;i++){
      const star=stars[i]
      if(!star){oldStars[i]=null;continue}
      oldStars[i]??=new Vector3()
      oldStars[i].copy(star)
    }
  }
  function start(from,rotation,gap,stars){
    pos.copy(from)
    previous.copy(from)
    board.copy(rotation)
    inverse.copy(board).invert()
    local.copy(pos).applyQuaternion(inverse)
    span=Math.max(240,gap)
    age=0
    chosen=-1
    remember(stars)
  }
  function step(dt,target,stars,size,contacts,sample,ground){
    age+=dt
    previous.copy(pos)
    // In the duel both aircraft can turn away after launch. Translate the
    // old point to the new scene origin, keeping the release axes fixed.
    if(sample)local.sub(delta.copy(sample.motion).applyQuaternion(inverse))
    if(!stars[chosen]){
      chosen=-1
      let best=sample?300:139*size
      for(let i=0;i<stars.length;i++){
        if(!stars[i])continue
        const gap=pos.distanceTo(stars[i])
        if(gap<best){best=gap;chosen=i}
      }
    }
    goal.copy(stars[chosen]||target).applyQuaternion(inverse)
    // The board only scrolls one way. Lateral motion has a finite pixel
    // budget. A figure can cross the lane faster than the sprite follows.
    const scroll=dt*(sample?640:span*.87)
    if(local.z>goal.z){
      const fraction=Math.min(1,scroll/(local.z-goal.z))
      delta.subVectors(goal,local).setZ(0).multiplyScalar(fraction)
      local.add(delta.clampLength(0,scroll*.446))
    }
    local.z-=scroll
    pos.copy(local).applyQuaternion(board)

    // Test the complete swept step, including movement of the mesh and
    // each luminous tip. Stop at the first contact, never at a timer.
    const face=contacts.cross(previous,pos)
    let first=contacts.fraction
    let tip=-1
    for(let i=0;i<stars.length;i++){
      const star=stars[i]
      if(!star)continue
      const before=oldStars[i]||star
      ray.origin.subVectors(previous,before)
      ray.direction.subVectors(pos,star).sub(ray.origin)
      const length=ray.direction.length()
      sphere.radius=size*(i===0?2.05:1.38)
      let u=0
      if(!sphere.containsPoint(ray.origin)){
        if(!length)continue
        ray.direction.normalize()
        if(!ray.intersectSphere(sphere,crossing))continue
        u=ray.origin.distanceTo(crossing)/length
      }
      if(u<=1&&u<first){first=u;tip=i}
    }
    remember(stars)
    if(sample){
      // Check the world-space segment up to the earliest contact. A
      // mountain crossed on this step can stop the shot before the target.
      const last=Math.min(1,first)
      const n=Math.max(1,Math.ceil(scroll*last/3))
      for(let i=1;i<=n;i++){
        const t=last*i/n
        line.at(t,crossing).addScaledVector(sample.motion,t-1)
        if(sample.altitude+crossing.y<=Math.max(0,ground(sample.east+crossing.x,sample.south+crossing.z))){
          pos.copy(crossing)
          return {touch:'terrain'}
        }
      }
    }
    if(tip>=0||face){
      line.at(first,crossing)
      pos.copy(crossing)
      return tip>=0?{touch:'spark',index:tip}:{touch:'mesh',face}
    }
    if(sample?age>7||local.z<goal.z-35:age>=3.45||local.z<-span*2.6)return {touch:null}
    return null
  }
  return {start,step,pos,get chosen(){return chosen}}
}
