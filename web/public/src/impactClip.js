import * as T from 'three'
import {Fn,builtin,positionView,uniform} from 'three/tsl'

// Each piece has its own moving ground plane. Three's ClippingGroup
// includes the group id in its pipeline key. Let the plane travel with
// the draw instead, sharing one compiled shader per material and layout.
export function impactClip(renderer){
  const materials=new WeakMap()
  const plane=new T.Plane(),coeff=new T.Vector4(),normal=new T.Matrix3()
  const clip=uniform(new T.Vector4()).onObjectUpdate(({object,camera})=>{
    let group=object
    while(group&&!group.isClippingGroup)group=group.parent
    if(!group)return coeff.set(0,0,0,1)
    const view=camera.matrixWorldInverse
    plane.copy(group.clippingPlanes[0]).applyMatrix4(view,normal.getNormalMatrix(view))
    return coeff.set(-plane.normal.x,-plane.normal.y,-plane.normal.z,plane.constant)
  })
  const outside=positionView.dot(clip.xyz)
  const hardware=renderer.backend.isWebGPUBackend&&renderer.hasFeature('clip-distances')
  const vertex=Fn(builder=>{
    builder.enableHardwareClipping(1)
    builtin(builder.getClipDistance()).element(0).assign(outside.sub(clip.w).negate())
  })()
  function bind(mesh){
    if(!mesh.isMesh)return
    const src=mesh.material
    let mat=materials.get(src)
    if(!mat){
      mat=src.isNodeMaterial?src.clone():renderer.library.fromMaterial(src)
      if(hardware)mat.geometryNode=vertex
      else mat.maskNode=outside.lessThanEqual(clip.w)
      materials.set(src,mat)
      materials.set(mat,mat)
    }
    mesh.material=mat
  }
  return group=>{
    group.enabled=false
    group.traverse(bind)
  }
}
