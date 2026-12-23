// A small enamel cover and an inset amber motif on the Cinder Sky artwork.
import * as T from 'three'
import {splitPatch} from './skinPatch.js'
import {weathering} from './patina.js'

const Z=.89,W=.242,L=.428
function outline(X,inset=0){
  const w=W-inset,l=L-inset,a=.09-.55*inset,b=.044-.55*inset
  return [[-w+a,-l],[w-b,-l],[w,-l+b],[w,l-b],[w-b,l],[-w+a,l],[-w,l-a],[-w,-l+a]]
    .map(([u,v])=>[X+u,Z+v])
}
function mesh(name,geometry,material){
  const object=new T.Mesh(geometry,material)
  object.name='Cinder Sky • '+name
  object.castShadow=object.receiveShadow=true
  return object
}
// The cut rim follows the original vertex heights. Only the narrow inlay
// inside uses a planar surface, fitted to the local slope of the paint.
function relief(){
  const points=[],colours=[],rgb=new T.Color()
  function tri(a,b,c,tint){
    points.push(...a,...b,...c)
    rgb.setHex(tint)
    for(let j=0;j<3;j++)colours.push(rgb.r,rgb.g,rgb.b)
  }
  function strip(a,b,tint){
    for(let i=0;i<a.length;i++){
      const j=(i+1)%a.length
      tri(a[i],a[j],b[j],tint)
      tri(a[i],b[j],b[i],tint)
    }
  }
  function cap(ring,centre,tint){
    for(let i=0;i<ring.length;i++)tri(ring[i],centre,ring[(i+1)%ring.length],tint)
  }
  function finish(name,gloss=false){
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(points,3))
    g.setAttribute('color',new T.Float32BufferAttribute(colours,3))
    g.computeVertexNormals()
    const material=new T.MeshStandardMaterial({side:T.DoubleSide,vertexColors:true,
      roughness:gloss?.18:.44,metalness:gloss?.33:.39})
    const item=mesh(name,g,material)
    if(!gloss)weathering(item)
    return item
  }
  return {strip,cap,finish}
}

// All five rays keep their paint-frame X and Z inside the cover. Reject
// triangles entirely outside that rectangle once, then raycast the original
// vertices in their original order so overlapping skins give the same hit.
function panelSample(geometry,X,c,s){
  const p=geometry.attributes.position,index=geometry.index.array,near=[]
  const across=i=>c*p.getX(i)-s*p.getY(i)
  for(let i=0;i<index.length;i+=3){
    const a=index[i],b=index[i+1],d=index[i+2]
    const za=p.getZ(a),zb=p.getZ(b),zd=p.getZ(d)
    if(Math.max(za,zb,zd)<Z-L||Math.min(za,zb,zd)>Z+L)continue
    const xa=across(a),xb=across(b),xd=across(d)
    if(Math.max(xa,xb,xd)<X-W||Math.min(xa,xb,xd)>X+W)continue
    near.push(a,b,d)
  }
  return new T.BufferGeometry().setAttribute('position',p).setIndex(near)
}

export function createLightPanel(root,second=false){
  const skin=root.getObjectByName('Monocoque')
  if(!skin)return null
  // The lower port cheeks have different slopes. Work in a local paint
  // frame so the seam stays even across the much rounder second model.
  const roll=second?.96:.605
  const X=second?-.59:-1.174
  const c=Math.cos(roll),s=Math.sin(roll)
  const xyz=(x,y,z)=>[c*x+s*y,c*y-s*x,z]
  const old=skin.geometry
  const sample=new T.Mesh(panelSample(old,X,c,s),skin.material)
  const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(s,c,0))
  function yAt(u,v){
    ray.ray.origin.set(...xyz(X+u,-5,Z+v))
    const p=ray.intersectObject(sample,false)[0].point
    return s*p.x+c*p.y
  }
  const y=yAt(0,0)
  const dx=(yAt(.15,0)-yAt(-.15,0))/.3,dz=(yAt(0,.25)-yAt(0,-.25))/.5
  const at=(u,v,d)=>xyz(X+u,y+u*dx+v*dz+d,Z+v)
  const {shell,panel,edge}=splitPatch(old,outline(X),y,-1,roll)
  const {shell:seam,panel:paint}=splitPatch(panel,outline(X,.009),y,-1,roll)
  // The visible seam is part of the original skin, never a raised decal.
  skin.geometry=shell
  old.dispose()
  panel.dispose()
  const anchor=new T.Object3D(),lid=new T.Group()
  anchor.name='Cinder Sky • amber centre'
  anchor.position.set(...xyz(X,y,Z))
  lid.name='Cinder Sky • lower port enamel'
  lid.add(mesh('enamel face',paint,skin.material),mesh('graphite line',seam,
    new T.MeshStandardMaterial({color:0x252d35,roughness:.58,metalness:.24})))
  const lining=relief(),well=relief(),amber=relief()
  function band(inset,d,flat=false){
    return edge.map(p=>{
      const u=(p.x-X)*(1-inset/W),v=(p.z-Z)*(1-inset/L)
      return flat?at(u,v,d):xyz(X+u,p.y+d,Z+v)
    })
  }
  const rim=band(0,0),depth=second?.137:.128
  lining.strip(rim,band(.003,.011),0x454d57)
  lining.strip(band(.003,.011),band(.014,.016),0xb6c1c8)
  lining.strip(band(.014,.016),band(.034,.018),0x4e5c69)
  lining.strip(band(.034,.018),band(.04,.014),0x758997)
  lining.cap(band(.04,.014),at(0,0,.026),0x313945)
  const back=lining.finish('folded enamel edge')
  lid.add(back)
  well.strip(rim,band(.005,.021),0x171c25)
  well.strip(band(.005,.021),band(.018,.025),0x74808a)
  well.strip(band(.018,.025),band(.026,.032),0x404d5c)
  well.strip(band(.026,.032),band(.038,depth,true),0x1b2530)
  well.cap(band(.038,depth,true),at(0,0,depth),0x0e131c)
  // Faceted, elongated kite with two thin stripes of brushed gold.
  const kite=(s,d)=>[[0,-.317],[.145,-.063],[.145,.117],[0,.307],[-.145,.117],[-.145,-.063]]
    .map(([u,v])=>at(u*s,v*s,d))
  well.strip(kite(1,depth),kite(.945,.098),0x39404d)
  well.strip(kite(.945,.098),kite(.90,.095),0xcd9752)
  well.strip(kite(.90,.095),kite(.758,.095),0x172029)
  well.strip(kite(.758,.095),kite(.70,.086),0x9a652f)
  amber.strip(kite(.70,.086),kite(.57,.069),0x683a1a)
  amber.strip(kite(.57,.069),kite(.47,.065),0xcc7728)
  amber.cap(kite(.47,.065),at(0,0,.045),0x332014)
  const base=well.finish('ink and gilt'),jewel=amber.finish('amber inlay',true)
  jewel.material.emissive.setHex(0xff9028)
  skin.add(anchor,lid,base,jewel)
  // Fit the rotation to the straight edge of the paint, including its
  // longitudinal slope. Keep the swing outside the curved surface.
  const inner=edge.filter(p=>Math.abs(p.x-X-W)<1e-6)
  const slope=(inner.at(-1).y-inner[0].y)/(inner.at(-1).z-inner[0].z)
  const axis=new T.Vector3(...xyz(0,slope,1)).normalize()
  // The rounded cheek needs a little extra clearance along the crease.
  const clearance=second?.008:.0005
  const pivot=new T.Vector3(...xyz(X+W+clearance,Math.min(...inner.map(p=>p.y-(p.z-Z)*slope)),Z))
  function set(open,glow){
    const t=T.MathUtils.clamp(open,0,1)
    lid.quaternion.setFromAxisAngle(axis,1.58*t)
    lid.position.copy(pivot).applyQuaternion(lid.quaternion).negate().add(pivot)
    back.visible=base.visible=jewel.visible=t>0
    jewel.material.emissiveIntensity=3.8*T.MathUtils.clamp(glow,0,1)*t
  }
  set(0,0)
  return {anchor,set}
}
