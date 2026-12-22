import * as T from 'three'

// The normal bounding sphere of a combined console or a long sleeve can
// reach the windscreen. Bound the vertices in local height bands once,
// without splitting the geometry or adding draw calls.
function bounds(geometry){
  const p=geometry.attributes.position
  geometry.computeBoundingBox()
  const box=geometry.boundingBox
  if(p.count<=4||box.max.y===box.min.y)return [box]
  const bands=Array.from({length:16},()=>new T.Box3())
  const point=new T.Vector3(),scale=bands.length/(box.max.y-box.min.y)
  for(let i=0;i<p.count;i++){
    point.fromBufferAttribute(p,i)
    const j=Math.floor((point.y-box.min.y)*scale)
    bands[Math.min(j,bands.length-1)].expandByPoint(point)
  }
  return bands.filter(b=>!b.isEmpty())
}

// Reject only when ALL bands are outside the same plane. A triangle
// spanning two bands can otherwise cross the screen between them.
function support(bands,{x,y,z,w}){
  let far=-Infinity
  for(const {min,max} of bands){
    const d=x*(x>0?max.x:min.x)+y*(y>0?max.y:min.y)+z*(z>0?max.z:min.z)+w
    if(d>=0)return d
    far=Math.max(far,d)
  }
  return far
}

export const shadowLayer=1

// Exterior GLBs use a separate seated figure under the canopy. These
// sight lines are relative to the seat in sculpt.py. The limits are inset
// from the first exposed edges on the two models. Never mask the glazing,
// surrounding paint, sill or opaque tub that hides the lower fittings.
export function exteriorCockpit(root,su){
  const eye=new T.Vector3(),seat=new T.Vector3(0,su?.813:1.119,su?-6.594:-5.602)
  const skin=root.getObjectByName('Monocoque'),intact=skin.geometry
  const parts=[]
  root.traverse(mesh=>{
    if(!mesh.isMesh)return
    const id=mesh.userData.mesh_id||mesh.name.replaceAll('_',' ')
    if(!/^(Pilot|Interior|Cowl|Cockpit) • /.test(id)&&id!=='Details • embroidery'&&
       id!=='Tub • upholstery'&&id!=='Tub • recessed deck')return
    const behindHelmet=id==='Pilot • visor'||id.startsWith('Cowl • ')
    const behindSeat=id==='Tub • upholstery'||id==='Pilot • pleated sleeves'||
      id==='Pilot • webbing'||(su&&id==='Pilot • folded clips')
    parts.push({mesh,behindHelmet,behindSeat})
  })
  return camera=>{
    camera.getWorldPosition(eye)
    root.worldToLocal(eye).sub(seat)
    const {x,y,z}=eye,side=Math.abs(x)
    // A torn or substituted fuselage may expose the inside.
    const covered=skin.visible&&skin.geometry===intact
    const below=covered&&y<-8&&y<-2*Math.hypot(x,z)
    const aft=covered&&z>20&&y<.20*z
    const low=aft&&y<-.18*z&&side<.21*z
    const helmet=aft&&side<.02*z
    const seatBack=aft&&side<(su?.010:.003)*z
    for(const part of parts){
      const hidden=below||low||(helmet&&part.behindHelmet)||(seatBack&&part.behindSeat)
      // The sun looks through the canopy from a different direction.
      part.mesh.layers.set(hidden?shadowLayer:0)
    }
  }
}

export function cockpitCull(root){
  const parts=[]
  root.traverse(mesh=>{
    if(mesh.isMesh)parts.push({mesh,bands:bounds(mesh.geometry)})
  })
  const frustum=new T.Frustum(),matrix=new T.Matrix4()
  const local=new T.Vector4(),light=new T.Vector3()
  return (camera,sun)=>{
    camera.updateMatrixWorld()
    root.updateWorldMatrix(true,true)
    matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    frustum.setFromProjectionMatrix(matrix,camera.coordinateSystem,camera.reversedDepth)
    light.subVectors(sun.position,sun.target.position)
    for(const {mesh,bands} of parts){
      // Take each world plane into the moving part's frame. The dot
      // product remains in metres even for the millimetre-scale dashboard.
      matrix.copy(mesh.matrixWorld).transpose()
      let visible=true,shadow=mesh.castShadow
      for(const plane of frustum.planes){
        const n=plane.normal
        local.set(n.x,n.y,n.z,plane.constant).applyMatrix4(matrix)
        const far=support(bands,local)
        if(far>=-.0005)continue
        visible=false
        // A shadow travelling farther outside this plane can't reach
        // the picture. Allow for the edge of the filtered shadow map.
        if(!shadow||far<-.012&&n.dot(light)>=0){
          shadow=false
          break
        }
      }
      mesh.visible=visible||shadow
      mesh.layers.set(visible?0:shadowLayer)
    }
  }
}
