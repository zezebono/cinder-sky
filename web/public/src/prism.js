// Original arcade light effect. The panel is made from the game's own skin.
import * as T from 'three'
import {splitPatch} from './skinPatch.js'

// The same grain map serves the two trims. Keep the reflectance variation
// very fine so a distant highlight resolves to the average, without shimmer.
let grain
function satin(){
  if(grain)return grain
  const size=256,data=new Uint8Array(size*size*4)
  let seed=79
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  for(let x=0;x<size;x++){
    const brush=random()*9
    for(let y=0;y<size;y++){
      const speck=random()*26+brush
      const d=4*(x+size*y)
      data[d]=data[d+1]=data[d+2]=Math.round(219+speck)
      data[d+3]=255
    }
  }
  grain=new T.DataTexture(data,size,size)
  grain.wrapS=grain.wrapT=T.RepeatWrapping
  grain.magFilter=T.LinearFilter
  grain.minFilter=T.LinearMipmapLinearFilter
  grain.generateMipmaps=grain.needsUpdate=true
  return grain
}

// Smooth around each contour while keeping the edges of the bevel sharp.
function facets(){
  const points=[],tints=[],uv=[],indices=[],colour=new T.Color()
  function ring(loop,ink){
    colour.setHex(ink)
    const base=points.length/3
    for(const [x,y,z] of loop){
      points.push(x,y,z)
      uv.push(2*x,2*z)
      tints.push(colour.r,colour.g,colour.b)
    }
    return base
  }
  function strip(a,b,ink,end=ink){
    const lo=ring(a,ink),hi=ring(b,end)
    for(let i=0;i<a.length;i++){
      const j=(i+1)%a.length
      indices.push(lo+i,hi+i,lo+j,lo+j,hi+i,hi+j)
    }
  }
  function cap(a,p,ink){
    const lo=ring(a,ink),centre=ring([p],ink)
    for(let i=0;i<a.length;i++)indices.push(lo+i,centre,lo+(i+1)%a.length)
  }
  function mesh(material){
    const g=new T.BufferGeometry()
    g.setIndex(indices)
    g.setAttribute('position',new T.Float32BufferAttribute(points,3))
    g.setAttribute('color',new T.Float32BufferAttribute(tints,3))
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
    g.computeVertexNormals()
    const piece=new T.Mesh(g,material)
    piece.receiveShadow=true
    return piece
  }
  return {strip,cap,mesh}
}

function brushed(){
  return new T.MeshStandardMaterial({vertexColors:true,map:satin(),roughness:.47,
    metalness:.38,side:T.DoubleSide})
}

// A stylised jewel, kept separate from the paint so the moving highlight and
// the arcade ribbons can both sample the same animated object.
function jewel(){
  const node=new T.Group(),ring=facets(),crystal=facets()
  node.name='Cinder Sky jewel'
  const face=(s,h)=>Array.from({length:48},(_,i)=>{
    const t=2*Math.PI*i/48,u=Math.cos(t),v=Math.sin(t)
    return [.111*s*u*(1-.23*v*v),h,.082*s*v]
  })
  ring.strip(face(.91,-.225),face(.91,-.051),0x191f26,0x4c565e)
  ring.strip(face(.91,-.051),face(1,-.044),0x78828b,0x555e65)
  ring.strip(face(1,-.044),face(1,-.019),0x272e38,0x424b54)
  ring.strip(face(1,-.019),face(.956,-.011),0x929697,0xbabebf)
  ring.strip(face(.956,-.011),face(.825,-.011),0x606366,0x333844)
  ring.strip(face(.825,-.011),face(.792,-.017),0x9c855c,0x3d3428)
  const outer=face(.792,-.017),inner=face(.47,-.006)
  crystal.strip(outer,inner,0xd68b47,0x231b20)
  const disc=face(.407,-.005)
  crystal.strip(inner,disc,0x5f3e25,0xffda9a)
  crystal.strip(disc,face(.14,-.002),0xb77143,0x421f1e)
  crystal.cap(face(.14,-.002),[0,0,0],0x302636)
  const glass=new T.MeshStandardMaterial({vertexColors:true,roughness:.13,metalness:.43,
    emissive:0xffbc68,emissiveIntensity:0})
  const centre=new T.Object3D()
  centre.name='Cinder Sky pulse lens'
  const frame=ring.mesh(brushed())
  frame.castShadow=true
  node.add(frame,crystal.mesh(glass),centre)
  return {node,centre,glass}
}

export function createPrism(root,second=false){
  const skin=root.getObjectByName('Monocoque')
  if(!skin)return null
  // Keep the same artwork on both skins. Offset the second patch onto a
  // continuous sheet and keep the recessed art inside its thinner shell.
  const offset=second?.36:0, depth=second?.112:.26
  const x=1.46,z=-3.45+offset
  const ray=new T.Raycaster(new T.Vector3(x,5,z),new T.Vector3(0,-1,0))
  skin.updateWorldMatrix(true,false)
  const sample=ray.intersectObject(skin,false)[0]
  if(!sample)return null
  const y=sample.point.y
  const outline=[[1.3,-3.65],[1.57,-3.65],[1.64,-3.57],[1.64,-3.21],[1.58,-3.125],[1.3,-3.125]]
    .map(([u,v])=>[u,v+offset])
  const old=skin.geometry
  const {shell,panel,edge}=splitPatch(old,outline,y)
  skin.geometry=shell
  old.dispose()
  const lid=new T.Group(),outer=new T.Mesh(panel,skin.material)
  lid.name='Cinder Sky flush panel'
  outer.castShadow=outer.receiveShadow=true
  lid.add(outer)
  // The outer material and its UVs, vertex occlusion and normals are the
  // ones on the original skin. A thin crease is the only mark at rest.
  const midpoint=new T.Vector3(x,y,z+.06)
  const band=(scale,depth)=>edge.map(p=>[
    midpoint.x+scale*(p.x-midpoint.x),
    midpoint.y+scale*(p.y-midpoint.y)-depth,
    midpoint.z+scale*(p.z-midpoint.z)])
  const border=facets()
  border.strip(band(1.012,-.0014),band(1,-.0014),0x383d42,0x22292d)
  border.strip(band(1,-.0014),band(1,.015),0x383d40,0x26292f)
  const metal=brushed()
  const well=facets()
  well.strip(band(1,.015),band(.95,.02),0x696d6b,0x464a51)
  well.strip(band(.95,.02),band(.95,.034),0x282d37)
  well.strip(band(.95,.034),band(.91,.035),0x676e76)
  well.strip(band(.91,.035),band(.89,depth),0x343943,0x0b1016)
  well.cap(band(.89,depth),[x,y-depth,z],0x0b1016)
  const inside=facets()
  inside.strip(band(1,-.0004),band(.991,.011),0x393d45,0x767b81)
  inside.strip(band(.991,.011),band(.94,.014),0xaeb2b4,0x505760)
  inside.strip(band(.94,.014),band(.88,.014),0x3a414a)
  inside.strip(band(.88,.014),band(.85,.008),0x7e8386,0x3f474e)
  inside.cap(band(.85,.008),[x,y-.015,z+.06],0x30363c)
  const lining=inside.mesh(metal)
  lid.add(lining)
  const {node,centre,glass}=jewel()
  const recess=well.mesh(metal)
  const marker=new T.Object3D()
  marker.name='Cinder Sky panel centre'
  marker.position.set(x,y,z)
  skin.add(marker,border.mesh(metal),recess,node,lid)
  const anchor=edge[0],axis=new T.Vector3().subVectors(edge.find(p=>
    Math.abs(p.x-outline[5][0])<.0001 && Math.abs(p.z-outline[5][1])<.0001)||
    new T.Vector3(anchor.x,anchor.y,outline[5][1]),anchor).normalize()
  const smooth=(a,b,t)=>T.MathUtils.smoothstep(t,a,b)
  let progress=0
  function pose(){
    const opening=smooth(0,.56,progress),reveal=smooth(.52,1,progress)
    lid.quaternion.setFromAxisAngle(axis,opening*1.39)
    lid.position.copy(anchor).applyQuaternion(lid.quaternion).negate().add(anchor)
    recess.visible=lining.visible=node.visible=progress>0
    if(second){
      node.position.set(x,y-.046+reveal*.118,z)
      node.rotation.set(-.58*reveal,0,-.05)
      node.scale.y=.28+.37*reveal
    }else{
      node.position.set(x,y-.157+reveal*.249,z)
      node.rotation.set(-.76*reveal,0,-.22)
    }
  }
  function animate(active,dt){
    const next=T.MathUtils.clamp(progress+dt*(active?1/.18:-1/.24),0,1)
    if(next!==progress){progress=next;pose()}
    return progress===1
  }
  function reset(){
    progress=0
    glass.emissiveIntensity=0
    metal.emissive.setRGB(0,0,0)
    pose()
  }
  reset()
  return {centre,marker,animate,reset,light:amount=>{
    glass.emissiveIntensity=amount*3.4
    metal.emissive.setRGB(.16*amount,.046*amount,.009*amount)
  }}
}
