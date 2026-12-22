import {MeshPhysicalNodeMaterial,Vector3} from 'three'
import {mix,vertexColor,positionLocal,vec3} from 'three/tsl'

// The inset and the surrounding satin trim share a draw call. Only the
// inset uses the darkest swatch (linear red .004, next swatch >= .008).
export function recess(o,mat,second){
  if(mat.name!=='Undercut • satin trim')return
  const {position:p,normal:n,color:c}=o.geometry.attributes
  if(!c||!n)return
  const average=new Vector3(),v=new Vector3()
  const inset=[]
  // The exported triangle fans have separate normals at every edge.
  // Mirror before averaging so both halves retain the same soft lighting.
  for(let i=0;i<c.count;i++){
    if(c.getX(i)>.005)continue
    inset.push(i)
    v.fromBufferAttribute(n,i)
    v.x*=Math.sign(p.getX(i))
    average.add(v)
  }
  if(!inset.length)return
  average.normalize()
  for(const i of inset){
    const x=p.getX(i), y=p.getY(i)
    n.setXYZ(i,average.x*Math.sign(x),average.y,average.z)
    // A little bounced sky on the lower edge and a much darker centre.
    const dx=Math.abs(x)-(second?1.633:1.119)
    const dy=y+(second?.519:.362)
    const edge=Math.min(1,Math.hypot(dx*1.55,dy*2.55))
    const shade=.39+edge*(.59-dy*.87)
    c.setXYZ(i,c.getX(i)*shade,c.getY(i)*shade,c.getZ(i)*shade)
  }
  n.needsUpdate=c.needsUpdate=true
  const m=new MeshPhysicalNodeMaterial({name:mat.name,side:mat.side,vertexColors:true})
  const velvet=vertexColor().r.smoothstep(.006,.0078).oneMinus()
  m.roughnessNode=mix(mat.roughness,.97,velvet)
  m.metalnessNode=mix(mat.metalness,0,velvet)
  m.specularIntensityNode=mix(1,.057,velvet)
  // A broad gradient under the lower lip gives the black swatch a
  // little depth, without reintroducing the triangular specular jump.
  const floor=positionLocal.y.negate().smoothstep(second?.46:.27,second?.93:.74)
  const outer=positionLocal.x.abs().smoothstep(second?1.24:.76,second?2.04:1.57)
  m.emissiveNode=vec3(.052,.063,.078).mul(velvet).mul(floor)
    .mul(outer.mul(.74).add(.26)).mul(second?1:.57)
  o.material=m
}
