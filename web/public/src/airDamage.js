// All impact work here is in the moving aircraft frame. These constants
// describe visible game damage, not the construction of a real aircraft.
import * as T from 'three'
import {compact} from './reimpact.js'
import {copyPreparedPanel} from './buckle.js'
import {disposeCut,ownCut,edgeSkin} from './rip.js'
import {sliceGeometry} from './slice.js'
import {puncture,markCut} from './puncture.js'

const v=(...a)=>new T.Vector3(...a)
const {clamp}=T.MathUtils
const lateral=/^(wing|tip|flap)/
const tail=/^(fin|tail|rear)/
const hull=/^(body|bow)/
const loadBearing=m=>m.name==='Monocoque'||/Swing.tail|Outer.flap|Fin.tab/.test(m.name)

// Local plastic work from the previous shot only contributes if both
// impulses reach the same patch of sheet. A steep strike drives the skin
// inwards. In a glancing hit more work goes into stretching a narrow lip.
function loading(hit,history,speed){
  const {weapon,panel,normal,direction}=hit
  const missile=weapon==='missile',solid=hull.test(panel)
  const incidence=clamp(-normal.dot(direction),0,1)
  const tangent=direction.clone().projectOnPlane(normal)
  const shear=tangent.length()
  const push=normal.clone().multiplyScalar(-(.36+.64*incidence)).addScaledVector(tangent,.74).normalize()
  const range=solid?1.04:.85
  let fatigue=0
  for(const e of history){
    const d=e.at.distanceToSquared(hit)
    const alignment=.68+.32*Math.max(0,direction.dot(e.direction))
    fatigue+=e.work*alignment*Math.exp(-d/(range*range))
  }
  const work=missile?1.92*(.35+.54*incidence+.13*shear):.53*(.22+.74*incidence+.115*shear)
  const strength=solid?1.24:/^wing/.test(panel)?1.23:/^(fin|tail|flap|tip)/.test(panel)?.82:1
  const flex=clamp(speed/280,0,1.2)
  const stress=(work+fatigue)*(1+flex*.075)/strength
  const depth=(missile?.48:.11)*(.39+.61*incidence)*(1+Math.min(.5,.38*fatigue))
  const radius=(missile?1.59:.46)*(1+shear*.22+Math.min(.18,.2*fatigue))
  const hole=(missile?.49:.098)*(.55+.45*incidence)*(1+Math.min(.3,.24*fatigue))
  const record={at:hit.clone(),direction:direction.clone(),weapon,panel,incidence,depth,work,
    stress,edges:0,detached:0}
  history.push(record)
  return {record,depth,radius,hole,incidence,push,tangent,stress}
}

// Follow the span of the loaded wing or the length of the fuselage.
// The displaced crack front crosses triangle boundaries and panel joins.
// Oblique impacts rotate and shear the front in the direction of travel.
function tearField(hit,load,part){
  const {panel}=hit
  const wing=lateral.test(panel),fin=panel.startsWith('fin'),aft=panel.startsWith('rear')
  const plane=hull.test(panel),bank=panel.at(-1)
  const transverse=wing||panel.startsWith('tail')
  const key=transverse?'x':fin?'y':'z'
  const sign=transverse?(bank==='L'?-1:1):fin||aft?1:Math.sign(hit.z)||-1
  const axis=v()
  axis[key]=sign
  const {tangent,push,stress}=load
  const offset=tangent.clone().addScaledVector(push,.18).projectOnPlane(axis)
  axis.addScaledVector(offset,.29).normalize()
  const center=hit.clone().addScaledVector(push,load.depth*.51).addScaledVector(tangent,.21)
  const {min,max}=part.box
  const margin=Math.min(.31,(max[key]-min[key])*.22)
  center[key]=clamp(center[key],min[key]+margin,max[key]-margin)
  if(plane&&Math.abs(center.z)<.62)center.z=.62*sign
  const seed=hit.x*6.14+hit.z*3.7+axis.y*11
  function distance(x,y,z){
    const u=x-center.x,w=y-center.y,t=z-center.z
    const d=axis.x*u+axis.y*w+axis.z*t
    if(Math.abs(d)>.37)return d
    const a=(transverse?t:u)+w*.55
    const b=fin?t:w
    return d+(.10*Math.sin(a*4.7+seed)+.066*Math.sin(15*a-6*b)+.042*Math.sin(29*a+11*b))
  }
  const applies=name=>plane||name===panel||name.endsWith(bank)&&
    (wing&&lateral.test(name)||aft&&tail.test(name))
  function reaches(part){
    if(!applies(part.name))return false
    const {min,max}=part.userData.airBounds??part.box
    // Even the outermost corner is too far behind the hinge to bend.
    return (axis.x<0?min.x:max.x)*axis.x+(axis.y<0?min.y:max.y)*axis.y+
      (axis.z<0?min.z:max.z)*axis.z-center.dot(axis)>-.59
  }
  const hinge=axis.clone().cross(push)
  const angle=Math.min(.39,.22*stress)*hinge.length()
  hinge.normalize()
  return {axis,center,distance,applies,reaches,angle,hinge,plane}
}

// Bend the loaded band before separating the two sides. Use one field
// for adjoining meshes and any rims left behind by earlier strikes.
function bend(mesh,field){
  const {axis,center,angle,hinge}=field
  if(angle<.001)return
  const {position:p,normal:n}=mesh.geometry.attributes
  const pt=v(),dir=v(),q=new T.Quaternion()
  for(let i=0;i<p.count;i++){
    pt.fromBufferAttribute(p,i).sub(center)
    const station=pt.dot(axis)
    if(station<-.58)continue
    q.setFromAxisAngle(hinge,angle*T.MathUtils.smoothstep(station,-.58,.49))
    pt.applyQuaternion(q).add(center)
    p.setXYZ(i,pt.x,pt.y,pt.z)
    if(n){
      dir.fromBufferAttribute(n,i).applyQuaternion(q)
      n.setXYZ(i,dir.x,dir.y,dir.z)
    }
  }
  p.needsUpdate=true
  if(n)n.needsUpdate=true
}

// Three's sphere starts with the same box we need for the airframe.
// Reuse its center but still measure the farthest actual vertex.
function updateBounds(g){
  g.computeBoundingBox()
  const p=g.attributes.position
  if(!p||p.itemSize!==3||p.isInterleavedBufferAttribute||p.normalized||
    !(p.array instanceof Float32Array)||p.count*3!==p.array.length||g.morphAttributes.position){
    g.computeBoundingSphere()
    return
  }
  const sphere=g.boundingSphere??=new T.Sphere()
  const {x,y,z}=g.boundingBox.getCenter(sphere.center),a=p.array
  let max=0
  for(let i=0;i<a.length;i+=3){
    const dx=x-a[i],dy=y-a[i+1],dz=z-a[i+2]
    max=Math.max(max,dx*dx+dy*dy+dz*dz)
  }
  sphere.radius=Math.sqrt(max)
}

// Sample both sides in the frame that was actually sliced. The crack is
// corrugated, so evaluating its analytic field at an interpolated crossing
// could miss the edge. Pin every new crossing to zero before the panels bend.
function paintTear(g,distance,width){
  const {position:p,color}=g.attributes
  const {ids,count}=g.userData.remap
  delete g.userData.remap
  if(!width)return // Disconnected islands can separate without cutting any skin.
  for(let i=0;i<p.count;i++){
    const d=ids[i]>=count?0:Math.abs(distance(p.getX(i),p.getY(i),p.getZ(i)))
    markCut(color,i,d,width)
  }
}

function release(parts,field,record){
  const {applies,axis,center,distance,plane}=field
  const frame=new T.Group(),bounds=new T.Box3(),cut=[]
  frame.name='Air fracture • '+record.panel
  let edges=0
  for(const part of parts){
    if(!applies(part.name))continue
    for(const m of part.children){
      if(!m.isMesh)continue
      const coat=m.geometry.attributes.color?.itemSize===4&&m.material.name.startsWith('Skin.')
      const result=sliceGeometry(m.geometry,distance,0,coat)
      if(result.positive)cut.push({part,m,coat,...result})
      if(loadBearing(m))edges+=result.edges.length
    }
  }
  if(!edges){
    for(const section of cut)if(section.negative){
      section.negative.dispose();section.positive.dispose()
    }
    return
  }
  for(const {part,m,coat,positive,negative,edges} of cut){
    if(!negative){
      frame.add(m)
      m.position.setScalar(0)
    }else{
      if(coat){
        const width=edges.length?(plane?.24:.16):0
        paintTear(negative,distance,width)
        paintTear(positive,distance,width)
      }
      const outer=new T.Mesh(ownCut(positive),m.material)
      outer.name=m.name
      outer.castShadow=m.castShadow;outer.receiveShadow=m.receiveShadow
      frame.add(outer)
      disposeCut(m)
      m.geometry=ownCut(negative)
      if(edges.length&&loadBearing(m)){
        const depth=plane?.34:.14
        const {lip}=edgeSkin(negative,edges,axis,-1,depth)
        lip.userData.panel=part.name
        part.add(lip)
        frame.add(edgeSkin(positive,edges,axis,1,depth).lip)
      }
    }
    part.userData.sheared=true
  }
  for(const part of parts){
    if(!applies(part.name))continue
    for(const m of part.children)if(m.isMesh)bend(m,field)
    if(!part.children.some(m=>m.isMesh&&loadBearing(m))){
      // No detached fittings can hover beyond a missing support.
      for(const m of [...part.children])if(m.isMesh){
        frame.add(m);m.position.setScalar(0)
      }
      part.visible=false
    }
  }
  for(const m of frame.children){
    bend(m,field)
    updateBounds(m.geometry)
    bounds.union(m.geometry.boundingBox)
  }
  const offset=bounds.getCenter(v()),half=bounds.getSize(v()).multiplyScalar(.5).clampScalar(.055,13)
  for(const m of frame.children)m.position.copy(offset).negate()
  record.edges+=edges
  record.detached=1
  record.cut=center.toArray()
  record.axis=axis.toArray()
  return {frame,half,offset,axis}
}

// Work on compact copies in a common coordinate frame. Keep the original
// reusable GLB parts intact for reset, including their shared attributes.
function copyPart(part){
  const original={children:[...part.children],visible:part.visible}
  part.clear()
  for(const source of original.children){
    if(!source.isMesh)continue
    const m=source.clone()
    source.updateMatrix()
    const matrix=new T.Matrix4().makeTranslation(...part.position.toArray()).multiply(source.matrix)
    m.geometry=copyPreparedPanel(source.geometry,matrix)??compact(source.geometry,matrix)
    m.position.copy(part.position).negate()
    m.scale.setScalar(1);m.quaternion.identity()
    m.userData.panel=part.name
    part.add(m)
  }
  return original
}

export function createAirDamage(){
  const live=new Map()
  function strike(shell,hit,plan,speed){
    let state=live.get(shell)
    if(!state){
      state={saved:new Map(),history:[]}
      live.set(shell,state)
    }
    const {saved,history}=state
    const owner=shell.children.find(p=>p.name===hit.panel&&p.visible)
    if(!owner)return
    const load=loading(hit,history,speed)
    const field=tearField(hit,load,owner)
    const split=load.stress>=1
    const parts=new Map(),meshes=[]
    for(const part of shell.children){
      if(!part.visible)continue
      const near=part===owner||part.box.distanceToPoint(hit)<load.radius*1.85
      if(!near&&!(split&&field.reaches(part)))continue
      if(!saved.has(part))saved.set(part,copyPart(part))
      parts.set(part.name,part)
      if(near)for(const m of part.children)if(m.isMesh)meshes.push(m)
    }
    const {rims,edges}=puncture(meshes,hit,load,{deferBounds:true})
    for(const m of rims)(parts.get(m.userData.panel)??owner).add(m)
    load.record.edges=edges
    for(const m of meshes)if(!m.geometry.attributes.position.count){
      disposeCut(m);m.removeFromParent()
    }
    const fragment=split?release([...parts.values()],field,load.record):null
    for(const part of parts.values()){
      const box=new T.Box3()
      for(const mesh of part.children)if(mesh.isMesh){
        mesh.position.copy(part.position).negate()
        updateBounds(mesh.geometry)
        box.union(mesh.geometry.boundingBox)
      }
      if(part.userData.sheared)part.userData.airBounds=box
    }
    // The new hole and contour supersede the old list of whole-panel
    // releases, including the smoke and burn anchor on the moving body.
    plan.loading=[]
    plan.anchor.copy(hit).addScaledVector(load.push,load.depth*.5)
    if(fragment)plan.anchor.addScaledVector(fragment.axis,-.38)
    shell.userData.damageRevision=(shell.userData.damageRevision??0)+1
    return {fragment,record:load.record,push:load.push}
  }
  // After a fatal hit the falling copy takes ownership of the live skin.
  // A normal reset disposes it instead. Never share it with the next round.
  function repair(shell,transfer=false){
    const state=live.get(shell)
    if(!state)return
    for(const [part,saved] of state.saved){
      if(!transfer||!part.visible)for(const m of part.children)if(m.isMesh)disposeCut(m)
      part.clear()
      part.add(...saved.children)
      part.visible=saved.visible
      delete part.userData.sheared
      delete part.userData.airBounds
    }
    shell.userData.damageRevision++
    live.delete(shell)
  }
  return {strike,repair,clear(){for(const shell of live.keys())repair(shell)}}
}
