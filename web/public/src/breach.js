// Cut the flight model only after its working doors are installed. The
// cached intact mesh stays available for restart and aircraft changes.
import * as T from 'three'
import {splitPatch} from './skinPatch.js'

export function breach(geometry,second,side){
  const center=new T.Vector3((second?4.9:4.45)*side,0,3.33)
  const outline=Array.from({length:14},(_,i)=>{
    const a=i*Math.PI/7
    return [center.x+.73*Math.cos(a)+.19*Math.sin(a),center.z+.405*Math.sin(a)]
  })
  const {edge,shell,panel}=splitPatch(geometry,outline,0)
  panel.dispose()
  if(edge.length<12)throw Error('Incomplete upper wing surface')
  center.y=edge.reduce((s,p)=>s+p.y,0)/edge.length
  const points=[],colors=[]
  function tri(a,b,c,color){
    const tint=new T.Color(color)
    for(const p of [a,b,c]){
      points.push(p.x,p.y,p.z)
      colors.push(tint.r,tint.g,tint.b)
    }
  }
  const plate=(a,b,c,d,ink)=>{tri(a,b,c,ink);tri(c,d,a,ink)}
  const floor=center.clone().add(new T.Vector3(0,-.09,0))
  const folded=edge.map((p,i)=>{
    const ripple=Math.sin(6.7*i)*Math.cos(i*13.27)
    const t=.04+.092*Math.abs(ripple)
    const lip=p.clone().lerp(center,t)
    lip.y+=.018+ripple*.033
    const torn=lip.clone().lerp(center,.052+.23*Math.abs(Math.cos(i*41)))
    torn.y+=(i%9===1?.135:.024)*Math.sin(i*1.26)
    const back=lip.clone().lerp(center,.093)
    back.y=p.y-.072
    return {p,lip,torn,back}
  })
  for(let i=0;i<edge.length;i++){
    const a=folded[i],b=folded[(i+1)%edge.length]
    plate(a.p,b.p,b.lip,a.lip,i%3?0x4f4136:0x706153)
    plate(a.lip,b.lip,b.back,a.back,i%4?0x28211d:0x3a3027)
    tri(a.back,b.back,floor,0x100e0d)
    if(i%6!==0)tri(a.lip,b.lip,a.torn,i%3?0x847262:0xc9ba9c)
    if(i%11===0){
      const tab=a.lip.clone().lerp(center,.14)
      tab.y+=.085
      tab.z+=.09
      tri(a.lip,b.lip,tab,0x92877c)
    }
  }
  // Two interrupted ribs visible just below the ruptured sheet.
  for(const drift of [-.28,.21]){
    const y=center.y-.05-drift*side*.075
    const point=(z,x=0,dy=0)=>new T.Vector3(center.x+drift+x,y+dy,center.z+z)
    for(const [start,stop] of [[-.25,-.08],[.047,.24]]){
      plate(point(start),point(stop),point(stop,.033,.017),point(start,.047),0x897f6d)
      plate(point(start),point(stop),point(stop,0,-.04),point(start,0,-.04),0x4c3f33)
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(points,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  g.computeVertexNormals()
  const rim=new T.Mesh(g,new T.MeshStandardMaterial({side:T.DoubleSide,vertexColors:true,metalness:.57,roughness:.52}))
  rim.name='Ruptured alloy'
  return {shell,rim,center}
}
