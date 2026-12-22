import * as T from 'three'

// Borrow just the cut exterior from the collision mesh. The camera,
// animated controls, bay doors and cockpit stay on the detailed player rig.
export function playerSkin(craft){
  const group=new T.Group()
  group.name='Damaged exterior'
  let original=null
  function clear(){
    if(original)original.visible=true
    original=null
    for(const mesh of group.children)mesh.dispose()
    group.clear()
    group.removeFromParent()
  }
  function update(shell,integrity){
    clear()
    original=craft.children[0]?.getObjectByName('Monocoque')
    if(!original)return
    integrity.missing=[]
    for(const panel of shell.children){
      if(!panel.visible){integrity.missing.push(panel.name);continue}
      for(const part of panel.children){
        if(!part.isMesh||!['Monocoque','Puncture lip','Fractured metal'].includes(part.name))continue
        const mesh=new T.Mesh(part.geometry,part.material)
        part.updateMatrix()
        panel.updateMatrix()
        mesh.matrix.multiplyMatrices(panel.matrix,part.matrix)
        mesh.matrixAutoUpdate=false
        mesh.castShadow=original.castShadow
        mesh.receiveShadow=original.receiveShadow
        group.add(mesh)
      }
    }
    if(group.children.length){
      original.visible=false
      craft.add(group)
    }
  }
  return {update,clear}
}
