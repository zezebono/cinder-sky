// Single-thread jolt-physics 1.1.2, dist/jolt-physics.wasm-compat.js (MIT).
// This module is loaded only for scenes with breakable scenery or models.
import initJolt from '../vendor/jolt.js'

const SURFACE=0,LOOSE=1
const SAMPLES=32,GRID=4.5,SPAN=(SAMPLES-1)*GRID
const MAX_PARTS=96
const MIN_IMPACT=4
let runtime

// Read the manifold while it is valid. None of the bound WASM vectors
// survive the callback. A single scratch set serves all tracked fragments.
function trackContacts(J,p,q){
  const normal=p.clone(),up=p.clone(),center=p.clone(),base=p.clone()
  const speed=p.clone(),spin=p.clone(),arm=p.clone(),velocity=p.clone()
  const local=p.clone(),point=p.clone(),inverse=q.clone()
  const copy=(to,from)=>to.set(from.GetX(),from.GetY(),from.GetZ())
  return (part,ptr,first,east,south)=>{
    const {body,half,round,radius}=part
    copy(speed,body.GetLinearVelocity())
    copy(spin,body.GetAngularVelocity())
    const tipSpeed=spin.length()*radius
    if(speed.length()+tipSpeed<MIN_IMPACT)return
    const m=J.wrapPointer(ptr,J.ContactManifold)
    copy(normal,m.mWorldSpaceNormal).multiplyScalar(first?-1:1).normalize()
    const closing=-speed.dot(normal)
    if(closing+tipSpeed<MIN_IMPACT)return
    const rot=body.GetRotation()
    inverse.set(rot.GetX(),rot.GetY(),rot.GetZ(),rot.GetW()).invert()
    up.copy(normal).applyQuaternion(inverse)
    copy(center,body.GetCenterOfMassPosition())
    copy(base,m.mBaseOffset)
    const onBody=first?m.mRelativeContactPointsOn1:m.mRelativeContactPointsOn2
    const onFloor=first?m.mRelativeContactPointsOn2:m.mRelativeContactPointsOn1
    const extent=round+Math.abs(up.x)*(half.x-round)+Math.abs(up.y)*(half.y-round)+Math.abs(up.z)*(half.z-round)
    const count=onBody.size()
    for(let i=0;i<count;i++){
      copy(arm,onBody.at(i)).add(base).sub(center)
      // A linear cast reports the point at impact but the centre before
      // the sweep. Advance it to the box support plane, including rounding.
      const gap=-arm.dot(normal)-extent
      if(gap>0&&closing>0)arm.addScaledVector(speed,-Math.min(1/120,gap/closing))
      velocity.crossVectors(spin,arm).add(speed)
      const approach=-velocity.dot(normal)
      if(approach<MIN_IMPACT||approach<(part.hit?.speed??0))continue
      local.copy(arm).applyQuaternion(inverse).clamp(part.low,half)
      copy(point,onFloor.at(i)).add(base)
      point.x+=east;point.z+=south
      // A flat face can arrive everywhere at the same speed. Its load
      // belongs at the patch centroid, not an arbitrary mesh vertex.
      const hit=part.hit
      if(hit&&approach===hit.speed&&hit.normal.dot(normal)>.999){
        const weight=1/++part.samples
        hit.point.lerp(point,weight)
        hit.local.lerp(local,weight)
        hit.velocity.lerp(velocity,weight)
        hit.localVelocity.copy(hit.velocity).applyQuaternion(inverse)
        continue
      }
      part.samples=1
      part.hit={speed:approach,local:local.clone(),point:point.clone(),
        normal:normal.clone(),velocity:velocity.clone(),localNormal:up.clone(),
        localVelocity:velocity.clone().applyQuaternion(inverse)}
    }
  }
}

function makeWorld(J){
  const config=new J.JoltSettings()
  config.mMaxBodies=1024
  config.mMaxBodyPairs=8192
  config.mMaxContactConstraints=8192
  config.mMaxWorkerThreads=0
  const pairs=new J.ObjectLayerPairFilterTable(2)
  pairs.EnableCollision(SURFACE,LOOSE)
  pairs.EnableCollision(LOOSE,LOOSE)
  const layers=new J.BroadPhaseLayerInterfaceTable(2,2)
  for(const layer of [SURFACE,LOOSE]){
    const value=new J.BroadPhaseLayer(layer)
    layers.MapObjectToBroadPhaseLayer(layer,value)
    J.destroy(value)
  }
  config.mObjectLayerPairFilter=pairs
  config.mBroadPhaseLayerInterface=layers
  config.mObjectVsBroadPhaseLayerFilter=new J.ObjectVsBroadPhaseLayerFilterTable(layers,2,pairs,2)
  const world=new J.JoltInterface(config)
  J.destroy(config) // The world owns the three filters.
  return world
}

export async function createFall(){
  const J=await(runtime??=initJolt())
  const world=makeWorld(J),system=world.GetPhysicsSystem(),bodies=system.GetBodyInterface()
  const location=new J.RVec3(),rotation=new J.Quat(),v=new J.Vec3()
  const linear=new J.Vec3(),angular=new J.Vec3()
  v.Set(0,-9.81,0)
  system.SetGravity(v)
  let east=0,south=0,disposed=false,frame=0
  const parts=new Map(),tiles=new Map()
  // Contact callbacks must not call back into the locked world. Only record
  // the static contact, then resolve water effects once the step has finished.
  let capture
  const listener=new J.ContactListenerJS()
  listener.OnContactValidate=(a,b)=>{
    const left=parts.get(a),right=parts.get(b)
    // A swept skin test owns the first land contact of the falling jet.
    // Do not let its simplified box bounce and overwrite the incoming
    // momentum. Collisions with debris and the lake are still physical.
    if((!right&&left?.handle.sweepLand)||(!left&&right?.handle.sweepLand)){
      return J.ValidateResult_RejectAllContactsForThisBodyPair
    }
    return J.ValidateResult_AcceptAllContactsForThisBodyPair
  }
  listener.OnContactAdded=listener.OnContactPersisted=(a,b,ptr)=>{
    const left=parts.get(a),right=parts.get(b)
    if(left&&right)return
    const part=left??right
    if(!part)return
    part.contact=true
    if(part.handle.impacts)capture(part,ptr,!!left,east,south)
  }
  listener.OnContactRemoved=()=>{}
  system.SetContactListener(listener)

  function insert(config,activation){
    const body=bodies.CreateBody(config)
    J.destroy(config)
    if(!J.getPointer(body))throw Error('Debris world is full')
    bodies.AddBody(body.GetID(),activation)
    return body
  }
  function drop(body){
    const id=body.GetID()
    bodies.RemoveBody(id)
    bodies.DestroyBody(id)
  }

  // Use terrain patches only where fragments can touch them. Adjacent
  // patches share the last height sample. The grid follows the relief image,
  // with one extra sample between successive texel centres.
  function buildTile(x,z,ground){
    const field=new J.HeightFieldShapeSettings()
    field.mScale.Set(GRID,1,GRID)
    field.mSampleCount=SAMPLES
    field.mBlockSize=4
    field.mBitsPerSample=8
    const buffer=field.mHeightSamples
    buffer.resize(SAMPLES*SAMPLES)
    const data=new Float32Array(J.HEAPF32.buffer,J.getPointer(buffer.data()),SAMPLES*SAMPLES)
    for(let j=0;j<SAMPLES;j++)for(let i=0;i<SAMPLES;i++){
      data[j*SAMPLES+i]=Math.max(0,ground(x+i*GRID,z+j*GRID))
    }
    const result=field.Create()
    if(!result.IsValid()){
      result.Clear();J.destroy(field)
      throw Error('Invalid terrain heights')
    }
    location.Set(x-east,0,z-south)
    rotation.Set(0,0,0,1)
    const config=new J.BodyCreationSettings(result.Get(),location,rotation,J.EMotionType_Static,SURFACE)
    result.Clear()
    J.destroy(field)
    config.mFriction=.88
    return insert(config,J.EActivation_DontActivate)
  }
  function cover(part,dt,ground){
    const {x,y,z}=part.handle.position
    const margin=part.radius+520*dt+2
    if(y>Math.max(0,ground(x,z))+margin+90)return
    for(let i=Math.floor((x-margin)/SPAN);i<=Math.floor((x+margin)/SPAN);i++)
      for(let j=Math.floor((z-margin)/SPAN);j<=Math.floor((z+margin)/SPAN);j++){
        const key=i+','+j
        let tile=tiles.get(key)
        if(!tile){
          tile={body:buildTile(i*SPAN,j*SPAN,ground)}
          tiles.set(key,tile)
        }
        tile.seen=frame
      }
  }

  function add(p,q,half,speed,spin,drag=.075,angular=.14,surface){
    if(disposed||parts.size>=MAX_PARTS)throw Error('No debris slot available')
    // The small, local Jolt world retains float precision on long flights.
    if(!parts.size){
      east=Math.round(p.x)
      south=Math.round(p.z)
    }
    const x=Math.max(.045,half.x),y=Math.max(.045,half.y),z=Math.max(.045,half.z)
    v.Set(x,y,z)
    const round=Math.min(.035,.4*Math.min(x,y,z))
    const shape=new J.BoxShape(v,round)
    location.Set(p.x-east,p.y,p.z-south)
    rotation.Set(q.x,q.y,q.z,q.w)
    const config=new J.BodyCreationSettings(shape,location,rotation,J.EMotionType_Dynamic,LOOSE)
    config.mMotionQuality=J.EMotionQuality_LinearCast
    config.mLinearDamping=drag
    config.mAngularDamping=angular
    config.mFriction=surface?.friction??.77
    config.mRestitution=surface?.restitution??.21
    if(Number.isFinite(surface?.mass)&&surface.mass>0){
      config.mOverrideMassProperties=J.EOverrideMassProperties_CalculateInertia
      config.mMassPropertiesOverride.mMass=surface.mass
    }
    config.mMaxLinearVelocity=520
    config.mMaxAngularVelocity=18
    config.mLinearVelocity.Set(speed.x,speed.y,speed.z)
    config.mAngularVelocity.Set(spin.x,spin.y,spin.z)
    const body=insert(config,J.EActivation_Activate)
    const ptr=J.getPointer(body)
    function remove(){
      if(parts.get(ptr)?.handle!==handle)return
      parts.delete(ptr)
      drop(body)
      if(!parts.size)clearTiles()
    }
    const handle={position:p.clone(),quaternion:q.clone(),velocity:speed.clone(),spin:spin.clone(),
      landed:surface?.landed===true,water:false,remove,
      turn(spin){
        if(parts.get(ptr)?.handle!==handle||handle.landed)return
        v.Set(spin.x,spin.y,spin.z)
        bodies.SetAngularVelocity(body.GetID(),v)
      }}
    const part={body,handle,radius:Math.hypot(x,y,z),contact:false}
    if(surface?.track){
      capture??=trackContacts(J,p,q)
      handle.impacts=[]
      handle.mass=1/body.GetMotionProperties().GetInverseMass()
      part.half=p.clone().set(x,y,z)
      part.low=part.half.clone().negate()
      part.round=round
    }
    parts.set(ptr,part)
    return handle
  }
  function step(dt,ground){
    if(!(dt>0)||!Number.isFinite(dt)||parts.size===0)return
    const n=Math.ceil(dt*60),t=dt/n
    for(let i=0;i<n;i++){
      frame++
      for(const part of parts.values())cover(part,t,ground)
      for(const [key,tile] of tiles)if(tile.seen!==frame){
        tiles.delete(key)
        drop(tile.body)
      }
      world.Step(t,Math.ceil(t*120))
      for(const part of parts.values()){
        const {body,handle,contact,hit}=part
        part.contact=false
        bodies.GetPositionAndRotation(body.GetID(),location,rotation)
        const {position:p,quaternion:q}=handle
        bodies.GetLinearAndAngularVelocity(body.GetID(),linear,angular)
        handle.velocity.set(linear.GetX(),linear.GetY(),linear.GetZ())
        handle.spin.set(angular.GetX(),angular.GetY(),angular.GetZ())
        p.set(east+location.GetX(),location.GetY(),south+location.GetZ())
        q.set(rotation.GetX(),rotation.GetY(),rotation.GetZ(),rotation.GetW())
        if(contact&&(!handle.landed||handle.impacts)){
          handle.landed=true
          handle.water=ground(p.x,p.z)<=0
          if(handle.water){
            // Preserve first-contact body height for rendering the part
            // through the waterline as its remaining momentum dissipates.
            handle.entry=p.clone()
            p.y=0
            handle.remove()
          }
        }
        if(handle.impacts){
          // A cast can continue resolving a single hit over successive
          // substeps. Only charge that patch once, but let another edge
          // strike even while the body remains in contact with the ground.
          const prev=part.prev
          if(!hit)part.prev=null
          else if(!handle.water&&ground(hit.point.x,hit.point.z)>0&&
            (!prev||hit.local.distanceToSquared(prev.local)>Math.max(.64,(1.2*part.radius)**2)||
              hit.speed>prev.speed*1.4)){
            handle.impacts.push(hit)
            part.prev=hit
          }
          part.hit=null
        }
      }
    }
  }
  function clearTiles(){
    for(const tile of tiles.values())drop(tile.body)
    tiles.clear()
  }
  function clear(){
    for(const part of parts.values())part.handle.remove()
    clearTiles()
  }
  function dispose(){
    if(disposed)return
    clear()
    J.destroy(world)
    for(const item of [location,rotation,v,linear,angular,listener])J.destroy(item)
    disposed=true
  }
  return {add,step,clear,dispose,get size(){return parts.size}}
}
