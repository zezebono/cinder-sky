// Local ductile failure in the material frame. Accumulate permanent work
// in individual rails and diagonals. Nothing is pre-split at these points.
import {Vector3,MathUtils} from 'three'
const {clamp}=MathUtils
const vec=()=>new Vector3()

// Interpolated irregularity is continuous across triangles and sections.
// Anchor at zero so the front passes through the work concentration.
function edgeNoise(t,seed){
  const i=Math.floor(t),f=t-i
  const a=Math.imul(i^seed,0x21f0aaad),b=Math.imul((i+1)^seed,0x21f0aaad)
  const x=Math.imul(a^(a>>>15),0x735a2d97),y=Math.imul(b^(b>>>15),0x735a2d97)
  return (x+(y-x)*f*f*(3-2*f))/2147483648
}

export function strainField(sections,members,patch,normal,item){
  const regions=[],up=normal.clone().applyQuaternion(item.h.quaternion.clone().invert())
  const load=item.inbound.clone().normalize().applyQuaternion(item.h.quaternion.clone().invert())
  const drive=Math.max(0,-item.contact.velocity.dot(normal))
  for(const s of sections.values()){
    const name=s.name
    if(!/^(wing|tip|body|bow|rear)/.test(name))continue
    const lateral=s.spec.axis==='x'
    const primary=s===patch.section
    const bars=members.filter(b=>b.owner===s&&!b.joint&&!b.hoop)
    const at=vec(),arms=[]
    for(const b of bars){
      const {a,c}=b
      const mid=vec().lerpVectors(a.rest,c.rest,.5)
      const hit=a===patch||c===patch
      // A material point inside the contact patch carries concentrated
      // shear. Away from it the work is spread along the strained member.
      if(hit)mid.lerp(patch.rest,.86)
      const scale=hit?2.8:1
      arms.push({b,mid,scale})
    }
    regions.push({s,lateral,primary,arms,at})
  }
  function locate(region,tick){
    const {s,lateral,arms,at}=region
    const primary=region.primary&&!patch.gone
    let sum=0,weight=0,highest=0,hot,active=0,fresh=false
    for(const arm of arms){
      const {b,scale}=arm
      const work=b.energy
      if(!b.live||work<=0)continue
      if(b.yielded>=tick-2)fresh=true
      // Emphasise the most highly strained members without allowing
      // a single collapsed short strut to sever the whole airframe.
      const k=scale*Math.min(work,.31)
      if(k>highest){highest=k;hot=arm}
      sum+=k
      if(k>.018)active++
    }
    if(!fresh||!hot||active<4)return null
    const span=lateral?1.16:1.95
    const coord=s.spec.axis
    let local=0,lean=0
    at.set(0,0,0)
    for(const arm of arms){
      const {b,scale,mid}=arm
      if(!b.live||b.energy<=0)continue
      const delta=(mid[coord]-hot.mid[coord])/span
      const shear=scale*Math.min(b.energy,.31)/(1+delta*delta)
      const k=shear*(.15+Math.min(b.energy,.28))
      local+=shear
      weight+=k
      at.addScaledVector(mid,k)
      lean+=k*(b.c.rest[coord]-b.a.rest[coord])*(b.c.rest.y-b.a.rest.y)/(b.length*b.length)
    }
    if(weight<1e-8)return null
    at.divideScalar(weight)
    // Fuse contact pressure with the distributed work, never a rib index.
    if(primary)at.lerp(patch.rest,Math.min(.59,drive/216))
    // A thin end hit loads the last few metres in bending. The fracture
    // moves inboard as load transfers from the patch to the inner spars.
    // After a cut, only intact spans may carry bending loads. The old
    // outer ribs can still exist for skinning but have no mass or strain.
    const ribs=s.liveRibs??s.ribs
    if(ribs.length<2)return null
    const first=ribs[0][0].rest[coord],spanVector=ribs.at(-1)[0].rest[coord]-first
    const fraction=(at[coord]-first)/spanVector
    const edge=clamp(Math.abs(2*fraction-1),0,1)
    at[coord]+=(first+spanVector*.5-at[coord])*(primary?.36:.21)*edge**5
    const toughness=lateral?.79:s.name==='body'?2.14:s.name==='bow'?3.24:1.9
    const intensity=(local*.8+sum*.2)/toughness
    return {s,lateral,primary,at,intensity,tilt:lean/weight}
  }
  function candidate(tick){
    let best
    for(const r of regions){
      if(r.s.free)continue
      const value=locate(r,tick)
      if(!value)continue
      const ratio=value.intensity*(value.primary?clamp(.24+drive/180,.32,1.16):.84)
      if(r.s.peakLoad===undefined||ratio>r.s.peakLoad)r.s.peakLoad=ratio
      if(ratio>=1&&(!best||ratio>best.ratio))best={...value,ratio}
    }
    if(!best)return
    const {s,lateral,at,tilt}=best
    const sign=lateral?Math.sign(at.x):Math.sign(at.z)||-1
    const dx=clamp(.17*load.x-.18*up.x+tilt*.42,-.24,.24)
    const dz=clamp(.14*load.z+.12*up.z+tilt*.46,-.21,.21)
    const dy=clamp(tilt*.7+.13*up.y,-.29,.29)
    const axis=vec().set(lateral?sign:dx,dy,lateral?dz:sign).normalize().clone()
    const origin=at.clone()
    // Sample a slightly meandering tear front in rest coordinates. Using
    // the same scalar field on both faces also matches seams and UV splits.
    const seed=(Math.round((origin.x*11+origin.y*23+origin.z*7+tilt)*13091))|0
    const drift=t=>edgeNoise(t*1.51,seed)*.120+edgeNoise(t*5.1,seed^631)*.081+edgeNoise(t*13.5,seed^1923)*.054
    const zero=drift(0)
    function distance(x,y,z){
      const a=x-origin.x,b=y-origin.y,c=z-origin.z
      const u=lateral?c:a
      const d=a*axis.x+b*axis.y+c*axis.z
      if(Math.abs(d)>.62)return d
      const lip=(lateral?.74:1)*(drift(u+b*.57)-zero)+.038*Math.sin(u*21-b*14)
      return d+lip*clamp((.62-Math.abs(d))*4,0,1)
    }
    return {s,axis,origin,lateral,sign,distance,load:best.ratio}
  }
  return candidate
}
