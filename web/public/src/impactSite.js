// Local changes to the alpine pass. All xz coordinates are absolute, so a
// change of camera or switching back to flight cannot drag a mark along.
import * as T from 'three'
import {If,uniform,vec2,vec3,mix,texture} from 'three/tsl'

const slot=()=>uniform(new T.Vector4(0,0,0,0))
export function impactSite(grain){
  const origin=slot(),heading=slot(),lights=[slot(),slot(),slot(),slot()]
  // Small impact-local atlas. Red accumulates skid trails and green holds
  // the current footprint of each piece, projected along the terrain.
  const n=256,data=new Uint8Array(n*n*2),marks=new T.DataTexture(data,n,n,T.RGFormat)
  marks.name='Hillside • skid and contact'
  marks.minFilter=marks.magFilter=T.LinearFilter
  marks.needsUpdate=true
  const major=new T.Vector3(),minor=new T.Vector3(),centre=slot()
  let active=null,dirty=false
  function project(item,y){
    if(item.field!==active)return
    const {h,half,core,heavy}=item,p=h.position
    const gap=p.y-y
    if(core)centre.value.set(p.x,p.z,0,1)
    if(gap>5)return
    const ox=(p.x-origin.value.x)*2+n/2,oz=(p.z-origin.value.y)*2+n/2
    if(ox<2||oz<2||ox>=n-2||oz>=n-2)return
    major.set(0,0,half.z).applyQuaternion(h.quaternion)
    minor.set(half.x,0,0).applyQuaternion(h.quaternion)
    const length=Math.hypot(major.x,major.z)
    const width=Math.hypot(minor.x,minor.z)
    const ux=length>.01?major.x/length:0,uz=length>.01?major.z/length:1
    const r=2*(length+.64),w=2*(width+.64)
    const extent=Math.ceil(Math.max(r,w))
    const opacity=1-T.MathUtils.smoothstep(gap,.65,3.72)
    const drag=opacity*(core?1:heavy?.83:.55)
    for(let j=Math.max(1,Math.floor(oz)-extent);j<=Math.min(n-2,oz+extent);j++){
      for(let i=Math.max(1,Math.floor(ox)-extent);i<=Math.min(n-2,ox+extent);i++){
        const x=i+.5-ox,z=j+.5-oz
        const a=Math.abs(x*ux+z*uz)/r,b=Math.abs(z*ux-x*uz)/w
        const d=a*a*a+b*b*b
        if(d>=1)continue
        const idx=2*(j*n+i)
        data[idx]=Math.max(data[idx],drag*241*(1-d))
        data[idx+1]=Math.max(data[idx+1],opacity*255*(1-d*d))
      }
    }
    dirty=true
  }
  function finish(){
    if(dirty){marks.needsUpdate=true;dirty=false}
  }
  function clear(){
    active=null
    centre.value.w=0
    data.fill(0)
    dirty=true
    origin.value.w=0
    for(const light of lights)light.value.w=0
  }
  function strike(site,p,drift,size){
    clear()
    active=site
    origin.value.set(p.x,p.z,0,size)
    const len=Math.hypot(drift.x,drift.z)
    heading.value.set(len>.01?drift.x/len:1,len>.01?drift.z/len:0,Math.min(22,len*.54),0)
  }
  function step(dt){
    if(!active)return
    for(let i=1;i<data.length;i+=2)data[i]=0
    dirty=true
    origin.value.z=Math.min(60,origin.value.z+dt)
    for(const light of lights)light.value.w=0
  }
  function glow(site,index,p,power,age){
    if(site!==active||index<0||!(power>0))return
    // Fracture count is independent of the terrain shader's light budget.
    // Keep the brightest current sources, including late-arriving debris.
    let dim=lights[0]
    for(const light of lights)if(light.value.w<dim.value.w)dim=light
    if(power>dim.value.w)dim.value.set(p.x,p.z,Math.min(1,age*3),power)
  }
  // Break the nearest crowns outwards instead of leaving a wall of green
  // through the fuselage. The unmodified forest outside the strike remains.
  function clearing(p){
    const nearCentre=p.sub(centre.xy).length().add(centre.w.oneMinus().mul(1e6))
    const distance=p.sub(origin.xy).length().min(nearCentre.mul(1.48))
    const wave=origin.z.mul(29).min(18).mul(origin.w)
    return distance.sub(wave).smoothstep(-6,2).oneMinus().mul(origin.z.smoothstep(0,.24)).mul(origin.w.saturate())
  }
  function shade(p,color){
    const result=color.toVar(),local=p.sub(origin.xy)
    If(origin.w.greaterThan(0).and(local.dot(local).lessThan(6400)),()=>{
      const age=origin.z,dir=heading.xy
      const cross=local.dot(vec2(dir.y.negate(),dir.x))
      const along=local.dot(dir)
      const rotated=vec2(p.x.mul(.84).add(p.y.mul(.54)),p.y.mul(.84).sub(p.x.mul(.54)))
      const rock=texture(grain,rotated.mul(.016)).level(0).toVar()
      const grit=texture(grain,p.add(rock.rg.mul(.76)).mul(.081)).level(0).toVar()
      const noise=rock.r.sub(.5).mul(2.4).add(grit.g.sub(.5).mul(1.26))
      const track=along.clamp(0,heading.z.mul(age.mul(-2.45).exp().oneMinus()))
      const distance=vec2(cross,along.sub(track)).length().toVar()
      const size=origin.w.mul(age.smoothstep(0,.26)).toVar()
      const width=track.mul(-.22).add(9).max(3.8).mul(size)
      const grooves=cross.add(rock.g.mul(.71)).mul(6.7).sin().mul(rock.r).mul(.22)
      const boundary=distance.sub(width).add(noise.mul(2.5)).add(grooves).toVar()
      const foot=texture(marks,local.div(128).add(.5)).level(0).rg.toVar()
      const drag=foot.r.mul(grit.g.add(.7)).saturate()
      const soil=boundary.smoothstep(-1.9,3.8).oneMinus().mul(size.saturate()).max(drag)
      const ash=boundary.smoothstep(-5.5,.38).oneMinus()
      const earth=mix(vec3(.034,.021,.013),vec3(.135,.091,.051),rock.g)
      const char=mix(earth,vec3(.009,.006,.005),ash.mul(.97))
      const loose=grit.b.mul(1.1).add(rock.r.mul(.70)).add(grooves.mul(.52)).add(.14).max(.29)
      const light=color.g.mul(1.28).add(.52).min(1.23)
      result.assign(mix(result,char.mul(loose).mul(light),soil))
      const flash=age.mul(-6.8).exp().mul(local.dot(local).mul(-.011).exp()).mul(.46)
      const heat=flash.toVar()
      for(const l of lights){
        const radius=p.sub(l.xy).length()
        const contact=radius.add(noise).smoothstep(.1,4.2).oneMinus().mul(l.z).mul(l.w)
        result.mulAssign(contact.mul(-.83).add(1))
        const distance=radius.div(l.w.mul(3.2).add(1.7))
        heat.addAssign(distance.mul(distance).add(.49).pow(-1.52).mul(l.w).mul(.115))
      }
      result.addAssign(vec3(1,.24,.036).mul(heat).mul(loose.mul(.69).add(.31)))
      result.mulAssign(foot.g.mul(.78).oneMinus())
    })
    return result
  }
  return {clear,step,strike,glow,shade,clearing,origin,project,finish}
}
