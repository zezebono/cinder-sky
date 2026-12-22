// Cinder Sky's two side panels. Closed, the visible geometry is strictly a
// partition of the original triangles, including the dark painted seams.
import * as T from 'three'
import {splitPatch} from './skinPatch.js'
import {weathering} from './patina.js'

const X=2.752,Z=.64,W=.23,L=1.425
const ink=0x141a23,shadow=0x283340,metal=0x657786,pale=0xacbecb,amber=0xd59b47

function outline(x,inset=0){
  const w=W-inset,l=L-inset,c=.074-.58*inset
  return [[-w+c,-l],[w-c,-l],[w,-l+c],[w,l-c],[w-c,l],[-w+c,l],[-w,l-c],[-w,-l+c]]
    .map(([u,v])=>[x+u,Z+v])
}

function mesh(geometry,material,name){
  const m=new T.Mesh(geometry,material)
  m.name='Cinder Sky • '+name
  m.castShadow=m.receiveShadow=true
  return m
}

// Keep the back of the door curved like its face. The lining follows the
// actual edge samples, so the opening doesn't need a raised exterior rim.
function lining(panel,edge,x){
  const p=panel.attributes.position,pts=[],colors=[],rgb=new T.Color()
  function tri(a,b,c,colour){
    pts.push(...a,...b,...c)
    rgb.setHex(colour)
    for(let i=0;i<3;i++)colors.push(rgb.r,rgb.g,rgb.b)
  }
  function quad(a,b,c,d,colour){
    tri(a,b,c,colour)
    tri(a,c,d,colour)
  }
  function strip(a,b,colour){
    for(let i=0;i<edge.length;i++){
      const j=(i+1)%edge.length
      quad(a[i],a[j],b[j],b[i],colour)
    }
  }
  function finish(label){
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(pts,3))
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    g.computeVertexNormals()
    pts.length=colors.length=0
    const part=mesh(g,new T.MeshStandardMaterial({
      side:T.DoubleSide,vertexColors:true,roughness:.47,metalness:.28
    }),label)
    weathering(part)
    return part
  }
  const band=(inset,dy,roof=false)=>edge.map(a=>[
    x+(a.x-x)*(1-inset/W),roof?dy:a.y+dy,Z+(a.z-Z)*(1-inset/L)
  ])
  const rim=band(0,0)
  strip(rim,band(.004,.013),metal)
  strip(band(.004,.013),band(0,.018),shadow)
  const v=i=>[p.getX(i),p.getY(i)+.018,p.getZ(i)]
  const idx=panel.index.array
  for(let j=0;j<idx.length;j+=3)tri(v(idx[j]),v(idx[j+1]),v(idx[j+2]),shadow)
  strip(band(.012,.019),band(.023,.022),pale)
  strip(band(.023,.022),band(.039,.022),metal)
  const back=finish('door lining')

  const lip=band(.004,.017),inner=band(.012,.029)
  strip(rim,lip,ink)
  strip(lip,inner,metal)
  const floor=band(.014,-.053,true)
  strip(inner,floor,shadow)
  for(let i=0;i<edge.length;i++)tri(floor[i],floor[(i+1)%edge.length],[x,-.053,Z],ink)
  function tile(a,b,c,d,y,tint){
    quad([x+a,y,Z+c],[x+b,y,Z+c],[x+b,y,Z+d],[x+a,y,Z+d],tint)
  }
  for(let i=0;i<7;i++){
    const z=(i-3)*.38
    tile(-.181,.181,z-.177,z+.177,-.056,metal)
    tile(-.16,.16,z-.161,z+.161,-.059,shadow)
    tile(-.12,.12,z-.133,z+.133,-.062,ink)
    for(const sign of [-1,1]){
      const u=.166*sign
      tile(u-.017,u+.017,z-.057,z+.057,-.068,i===1||i===5?amber:pale)
    }
  }
  const recess=finish('inset side lining')
  return {back,recess}
}

export function sideArt(root){
  const skin=root.getObjectByName('Monocoque')
  const seam=new T.MeshStandardMaterial({color:0x202932,roughness:.6,metalness:.16})
  return [-1,1].map(s=>{
    const x=s*X,original=skin.geometry
    const {shell,panel,edge}=splitPatch(original,outline(x),-.2,-1)
    skin.geometry=shell
    original.dispose()

    // The seam is a thin band of the same surface, not an overlay. This
    // maintains the silhouette at grazing angles and avoids depth flicker.
    const {shell:band,panel:paint}=splitPatch(panel,outline(x,.013),-.2,-1)
    const {back,recess}=lining(panel,edge,x)
    panel.dispose()
    const door=new T.Group(),liner=new T.Group()
    door.name=s<0?'Cinder Sky • port door':'Cinder Sky • starboard door'
    liner.name=door.name+' • display'
    door.add(mesh(paint,skin.material,'original paint'),mesh(band,seam,'painted seam'),back)
    root.add(door,recess,liner)
    const anchor=new T.Vector3(x+s*W,Math.min(...edge.map(p=>p.y)),Z)
    const slots=[{liner,style:'ivory',position:[x,0,Z],scale:[.705,.705,.849]}]
    function set(t){
      const swing=T.MathUtils.smoothstep(t,0,.85)
      door.rotation.z=s*1.96*swing
      door.position.copy(anchor).applyQuaternion(door.quaternion).negate().add(anchor)
      back.visible=recess.visible=swing>0
      // Keep the miniature completely out of the closed silhouette, even
      // in the transition frames of the gallery animation.
      liner.visible=t>.07
      const reveal=T.MathUtils.smoothstep(t,.07,1)
      liner.position.y=-.317*reveal
      liner.scale.y=.31+.69*reveal
    }
    set(0)
    return {slots,set}
  })
}
