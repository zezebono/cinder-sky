import * as T from 'three'
import {screened} from './pursuit.js'

// The terrain and lake are a separate background pass. Test each visible
// fragment against its range so a shot or a drifting trail can clear a
// ridge independently of the jet that launched it.
export function clipProjectile(material,terrainDepth){
  material.maskNode=T.TSL.positionView.length().lessThan(terrainDepth.mul(100000))
  return material
}

export function effectMaterial(options,terrainDepth){
  if(!terrainDepth)return new T.MeshBasicMaterial(options)
  return clipProjectile(new T.MeshBasicNodeMaterial(options),terrainDepth)
}

export function glowMaterial(options,terrainDepth){
  if(!terrainDepth)return new T.SpriteMaterial(options)
  return clipProjectile(new T.SpriteNodeMaterial(options),terrainDepth)
}

// Compile dormant effects without showing them or advancing their clocks.
export function warmEffects(prepareMaterials,...objects){
  if(!prepareMaterials)return
  const samples=new T.Group()
  for(const o of objects){
    const sample=o.isSprite?new T.Sprite(o.material):new T.Mesh(o.geometry,o.material)
    sample.frustumCulled=false
    samples.add(sample)
  }
  prepareMaterials(samples)
}

// Both seekers and collision tests start at the last projectile position
// expressed in the current player-relative frame. The mesh contact solver
// separately needs the original endpoints in their respective frames.
export function shotTerrain(){
  const from=new T.Vector3(),origin={east:0,altitude:0,south:0}
  function begin(s,previous,motion=s.motion){
    from.copy(previous).sub(motion)
    origin.east=s.east+from.x
    origin.altitude=s.altitude+from.y
    origin.south=s.south+from.z
  }
  function masked(ground,aim){
    return screened(ground,origin,aim.x-from.x,aim.y-from.y,aim.z-from.z)
  }
  function touches(ground,dx,dy,dz,t){
    return origin.altitude+dy*t<=Math.max(0,ground(origin.east+dx*t,origin.south+dz*t))
  }
  function impact(ground,to,limit=1){
    const dx=to.x-from.x,dy=to.y-from.y,dz=to.z-from.z
    let low=0,high=Math.min(1,limit)
    if(touches(ground,dx,dy,dz,0))return 0
    if(ground.screened){
      // The grid query checks the whole segment, including sub-metre
      // crests. Test its endpoint separately for water and exact contact.
      if(!touches(ground,dx,dy,dz,high)&&!ground.screened(origin,dx*high,dy*high,dz*high))return Infinity
    }else{
      // Procedural surfaces expose no cells. Bracket the first crossing
      // at half-metre intervals along the actual horizontal trajectory.
      const n=Math.max(1,Math.ceil(2*high*Math.hypot(dx,dz)))
      let i=1
      while(i<=n&&!touches(ground,dx,dy,dz,high*i/n))i++
      if(i>n)return Infinity
      low=high*(i-1)/n
      high*=i/n
    }
    // Only an impact needs refinement. Probe prefixes so that a valley
    // beyond a narrow crest cannot lead the search to a later obstacle.
    for(let i=0;i<24;i++){
      const mid=(low+high)*.5
      if(touches(ground,dx,dy,dz,mid)||ground.screened?.(origin,dx*mid,dy*mid,dz*mid))high=mid
      else low=mid
    }
    return high
  }
  return {begin,from,masked,impact}
}
