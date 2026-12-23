import * as T from 'three'
import {prepareAirContact} from './airContact.js'
import {prepareCreases} from './buckle.js'
import {makeTears} from './tears.js'
const v=(...xyz)=>new T.Vector3(...xyz)
const clamp=T.MathUtils.clamp

// Game artwork has different seams for each jet. Use the touched triangle's
// parent when available, so that a thin fin over the fuselage can be hit.
export function fracture(shell,plane,hit){
  const sign=hit.x<0?-1:1,side=sign<0?'L':'R',other=sign<0?'R':'L'
  const x=Math.abs(hit.x),z=hit.z
  const id=hit.panel||''
  const aft=/^(rear|tail|fin)/.test(id)||!id&&z>4.4
  const out=/^(flap|tip|wing)/.test(id)||!id&&x>(plane?2.86:2.49)
  const front=id==='bow'||z< -3.8
  const zone=front?'nose':aft?'aft':out?'wing':'body'
  const root=plane?2.86:2.49
  const canopy=front&&Math.abs(z+(plane?6.65:5.53))<2.12&&hit.y>.16&&x<.94
  const anchor=front?v(sign*.47,.45,-4.35):aft?v(sign*1.25,.3,4.32):
    v(sign*(root-.12),0,clamp(z,.15,3.37))
  const loading=[]
  function weak(name,strength,bank=side){
    const part=shell.children.find(p=>p.name===name+bank&&p.visible)
    if(!part)return
    const distance=part.box.distanceToPoint(hit)
    const stress=strength*(1+Math.min(.5,distance*.073))*(id===part.name?.44:1)
    loading.push({part,strength:stress})
  }
  // The surviving member next to the impact carries the torn edge. Lose
  // smaller parts first, without automatically stripping the opposite side.
  if(aft){
    weak('tail',.11);weak('fin',.21);weak('rear',.56)
    weak('flap',.37)
    if(x>1.5||hit.y<-.32)weak('tip',.88)
  }else if(front){
    weak('flap',.42);weak('tip',.84);weak('tail',1.32,other)
  }else{
    weak('flap',.08);weak('tip',.2);weak('wing',.54)
    if(z>1.1)weak('tail',.79)
    weak('fin',1.08)
  }
  return {zone,sign,anchor,canopy,loading}
}

export function damageArt(app){
  const catalogs=new WeakMap(),live=new Map()
  const preparedCockpits=new WeakSet()
  function paint(shell){
    const source=shell.getObjectByName('Monocoque')?.material
    return {layer:source&&app.damageCoat?.(source),refs:0}
  }
  function prepare(shell,plane){
    if(!catalogs.has(shell)){
      const names=new Set(shell.children.map(x=>x.name))
      prepareCreases(shell,plane)
      prepareAirContact(shell)
      const decorate=names.has('body')?makeTears(shell,plane):()=>()=>{}
      const coat=paint(shell)
      catalogs.set(shell,{decorate,names,paints:[coat]})
      if(app.prepareMaterials&&coat.layer){
        const group=new T.ClippingGroup(),seen=new Set()
        group.clippingPlanes=[new T.Plane(v(0,1,0),1e6)]
        for(const part of shell.children)for(const m of part.children){
          if(!m.isMesh)continue
          const mat=m.material.name.startsWith('Skin.')?coat.layer.material:m.material
          if(seen.has(mat))continue
          seen.add(mat)
          const sample=new T.Mesh(m.geometry,mat)
          sample.frustumCulled=false
          group.add(sample)
        }
        // Surviving hits keep the original coat without the wreck shader.
        // The pilot's replacement skin receives shadows, the rival's does not.
        // Intact panels use the GLB's normalized colors. Cut panels expand
        // their colors to floats. Compile the latter on a tiny placeholder.
        const skin=shell.getObjectByName('Monocoque').geometry
        const cut=new T.PlaneGeometry()
        cut.setAttribute('color',new T.Float32BufferAttribute(16,4))
        // A hit before ground contact leaves a cut panel on the wreck.
        const torn=new T.Mesh(cut,coat.layer.material)
        torn.frustumCulled=false
        group.add(torn)
        app.clipWreck(group)
        for(const geometry of [skin,cut])for(const shadow of [false,true]){
          const sample=new T.Mesh(geometry,coat.layer.material)
          sample.receiveShadow=sample.castShadow=shadow
          sample.frustumCulled=false
          group.add(sample)
        }
        // A damaged fuselage may expose glazing hidden behind the helmet.
        // Wait for the active sky and lights before compiling these passes.
        const root=app.craft?.children[0]
        if(root&&!preparedCockpits.has(root)){
          preparedCockpits.add(root)
          root.traverse(mesh=>{
            if(!mesh.isMesh||!['Visor','Cowl glass'].includes(mesh.material.name))return
            const sample=new T.Mesh(mesh.geometry,mesh.material)
            sample.receiveShadow=mesh.receiveShadow
            sample.frustumCulled=false
            group.add(sample)
          })
        }
        app.prepareMaterials(group)
      }
    }
    return catalogs.get(shell)
  }
  function acquire(shell,plane,hit,plan,amount,previous){
    const cat=prepare(shell,plane)
    let coat=cat.paints.find(x=>!x.refs)
    if(!coat){
      coat=paint(shell)
      cat.paints.push(coat)
    }
    const wing=plan.zone==='wing'||plan.zone==='body'
    const radius=amount===1?2.45:.52+amount*.76
    const site=amount===1?plan.anchor:hit
    coat.layer?.mark(hit,site,radius,wing?amount:amount*.22,plan.sign,previous)
    coat.layer?.cool(1)
    function apply(part){
      if(coat.layer)for(const m of part.children){
        if(m.isMesh&&m.material.name.startsWith('Skin.'))m.material=coat.layer.material
      }
    }
    const lost=new Set(shell.children.filter(p=>!p.visible).map(p=>p.name))
    // A severed surface has its own new contour. The original full-length
    // factory seam would bridge portions of the skin already lost in flight.
    const expose=(part,missing=lost)=>part.userData.sheared?()=>{}:cat.decorate(part,missing)
    return {coat,apply,lost,expose,solo:part=>expose(part,cat.names)}
  }
  function repair(shell){
    const result=live.get(shell)
    if(!result)return
    live.delete(shell)
    for(const remove of result.cleanup)remove()
    for(const [mesh,mat] of result.pristine)mesh.material=mat
    result.skin.coat.refs--
  }
  function wound(shell,s,hit,plan){
    repair(shell)
    const skin=acquire(shell,s.plane,hit,plan,s.damage,s.wound)
    const pristine=[],cleanup=[]
    for(const part of shell.children)if(part.visible){
      for(const mesh of part.children)if(mesh.isMesh)pristine.push([mesh,mesh.material])
      skin.apply(part)
      cleanup.push(skin.expose(part))
    }
    skin.coat.refs++
    live.set(shell,{pristine,cleanup,skin,age:0})
    return skin
  }
  function step(dt){
    for(const result of live.values())result.skin.coat.layer?.cool(.61*Math.exp(-(result.age+=dt)*.64))
  }
  function clear(){for(const shell of live.keys())repair(shell)}
  return {prepare,acquire,repair,wound,step,clear}
}

// bent scraps of dark primer, a peeled lip, and glints of bare alloy
export function makeScraps(){
  const coating=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,
    roughness:.54,metalness:.62,fog:false})
  return Array.from({length:13},(_,i)=>{
    const g=new T.BufferGeometry(),points=[],rgb=[]
    const w=.056+(i*5%13)*.012,h=.11+(i*7%13)*.031
    function tri(a,b,c,tone){
      points.push(...a,...b,...c)
      const color=new T.Color(tone)
      for(let j=0;j<3;j++)rgb.push(color.r,color.g,color.b)
    }
    function edge(t){
      const u=Math.sin(43*t+i*6)*.3,z=h*(2*t-1)
      return [[-w*(.6+u),u*w,z],[u*w,.12*w,z],[w*(.81-u),w*(t+.18),z+u*h*.49]]
    }
    let last=edge(0)
    for(let j=1;j<=5;j++){
      const row=edge(j/5)
      tri(last[0],row[0],row[1],0x463e38)
      tri(last[0],row[1],last[1],0x332d29)
      tri(last[1],row[1],row[2],j===5?0xcbbaa5:0x6e6b66)
      tri(last[1],row[2],last[2],i%3?0x544d44:0xa9a69e)
      last=row
    }
    g.setAttribute('position',new T.Float32BufferAttribute(points,3))
    g.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
    g.computeVertexNormals()
    const mesh=new T.Mesh(g,coating)
    mesh.name='Crumpled skin'
    mesh.half=v(w*.61,w*.32,h*.59)
    return mesh
  })
}
