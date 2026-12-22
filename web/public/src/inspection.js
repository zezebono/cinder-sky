import * as T from 'three'
import {fwidth,mix,normalViewGeometry,screenUV,varying,vec3,vertexIndex} from 'three/tsl'

export function inspectionPass(value){
  if(value==='wireframe')return 'wire'
  return ['wire','clay','material'].includes(value)?value:'final'
}

// One barycentric coordinate vanishes on each edge of a triangle. Measuring
// it in pixels lets us soften subpixel edges without drawing the back of the
// aircraft through the fuselage, even at the full-airframe camera distance.
function wireMaterial(){
  const m=new T.MeshBasicNodeMaterial({name:'Inspection • wire'})
  const corner=vertexIndex.toFloat().mod(3)
  const bary=varying(vec3(0,1,2).sub(corner).abs().oneMinus().max(0))
  const pixel=fwidth(bary).max(.00001)
  const distances=bary.div(pixel)
  const nearest=distances.x.min(distances.y).min(distances.z)
  const density=pixel.x.max(pixel.y).max(pixel.z)
  const line=nearest.smoothstep(0,.78).oneMinus().div(density.mul(2.8).add(1))
  const shade=normalViewGeometry.dot(vec3(-.46,.72,.52)).mul(.34).add(.66)
  m.colorNode=mix(vec3(.012,.055,.095),vec3(.21,.77,1),line).mul(shade)
  return m
}

// Only indexed parts need a separate vertex stream for the corner IDs.
// Omit paint UVs and colours. Keep the source's live hatch draw range.
function wireGeometry(source,cache){
  if(!source.index)return source
  let geometry=cache.get(source)
  if(!geometry){
    const subset=new T.BufferGeometry()
    subset.setIndex(source.index)
    for(const name of ['position','normal'])subset.setAttribute(name,source.attributes[name])
    geometry=subset.toNonIndexed()
    geometry.drawRange=source.drawRange
    cache.set(source,geometry)
    source.addEventListener('dispose',()=>{cache.delete(source);geometry.dispose()})
  }else{
    // The crash simulation can buckle a panel without replacing its
    // geometry. Refresh only changed attributes in the existing stream.
    for(const key of ['position','normal']){
      const from=source.attributes[key],to=geometry.attributes[key]
      if(geometry.userData[key]===from.version)continue
      for(let i=0;i<source.index.count;i++){
        const j=source.index.getX(i)
        to.setXYZ(i,from.getX(j),from.getY(j),from.getZ(j))
      }
      to.needsUpdate=true
      geometry.boundingSphere=null
    }
  }
  geometry.userData.position=source.attributes.position.version
  geometry.userData.normal=source.attributes.normal.version
  return geometry
}

// The production paint samples clouds and the current panorama through its
// emissive lobe. Share the authored finish nodes without that sky term.
// In particular, later 4K refinements must replace the inspection maps too.
function studioPaint(src,cache){
  let m=cache.get(src)
  if(!m){
    m=new T.MeshPhysicalNodeMaterial()
    for(const key of ['name','side','vertexColors','color','normalScale','roughness','metalness',
      'clearcoat','clearcoatRoughness','specularIntensity','colorNode','normalNode','aoNode',
      'roughnessNode','metalnessNode','clearcoatNode','clearcoatNormalNode','clearcoatRoughnessNode']){
      m[key]=src[key]
    }
    cache.set(src,m)
  }
  for(const key of ['map','normalMap','roughnessMap','metalnessMap']){
    if(m[key]===src[key])continue
    m[key]=src[key]
    m.needsUpdate=true
  }
  return m
}

// A pair of white cards against a diffuse grey studio gives polished parts
// broad highlights independent of the selected weather or time of day.
function softboxes(pmrem){
  const room=new T.Scene()
  room.background=new T.Color(.14,.14,.14)
  const plane=new T.PlaneGeometry(1,1)
  const white=new T.MeshBasicMaterial({color:new T.Color(4,4,4)})
  for(const [x,y,z,w,h] of [[-2,3,1,5,3],[3,1,-2,1,4]]){
    const card=new T.Mesh(plane,white)
    card.position.set(x,y,z)
    card.scale.set(w,h,1)
    card.lookAt(0,0,0)
    room.add(card)
  }
  const env=pmrem.fromScene(room,0,.1,10,{size:128})
  white.dispose();plane.dispose()
  return env.texture
}

export function inspectionStudio(renderer,camera,pmrem){
  const scene=new T.Scene(),parts=new T.Group()
  const key=new T.DirectionalLight(0xffffff,3.5)
  const rim=new T.DirectionalLight(0xffffff,2.1)
  const fill=new T.HemisphereLight(0xffffff,0x999999,1.13)
  scene.add(parts,key,rim,fill)
  key.shadow.mapSize.setScalar(2048)
  key.shadow.bias=-.00014
  key.shadow.radius=2
  const falloff=screenUV.sub(.5).length().smoothstep(.08,.76)
  const grey=mix(vec3(.22,.23,.25),vec3(.061,.068,.08),falloff)
  const dark=mix(vec3(.005,.014,.024),vec3(.002,.004,.008),falloff)
  const glass=[0xa37036,0x6392af].map(color=>new T.MeshPhysicalMaterial({
    name:'Inspection • canopy',color,transparent:true,depthWrite:false,opacity:.32,
    metalness:.21,roughness:.16,clearcoat:1,clearcoatRoughness:.14
  }))
  const stream=new WeakMap(),proxies=new WeakMap(),paint=new WeakMap()
  const overrides={wire:new Map(),clay:new Map()}
  let environment
  function material(src,mode,plane){
    if(mode==='material'){
      if(src.name==='Canopy')return glass[plane]
      if(src.isMeshPhysicalNodeMaterial&&src.name.startsWith('Skin.'))return studioPaint(src,paint)
      return src
    }
    const cache=overrides[mode]
    const id=src.positionNode?src:src.side
    if(!cache.has(id)){
      const m=mode==='wire'?wireMaterial():new T.MeshStandardNodeMaterial({
        name:'Inspection • clay',color:0xbebbb5,roughness:.81
      })
      m.side=src.side
      m.positionNode=src.positionNode??null
      cache.set(id,m)
    }
    return cache.get(id)
  }
  // Mirror just the active model's visible meshes after culling and pose.
  // The original scene, its child order and its materials stay untouched.
  function draw(mode,subjects,plane,inside){
    const wire=mode==='wire'
    scene.backgroundNode=wire?dark:grey
    if(mode==='material')environment??=softboxes(pmrem)
    scene.environment=mode==='material'?environment:null
    key.position.set(-.64,.91,.57).applyQuaternion(camera.quaternion).setLength(29)
    rim.position.set(.68,.47,-.95).applyQuaternion(camera.quaternion)
    key.castShadow=!wire
    const span=inside?1.65:12
    Object.assign(key.shadow.camera,{left:-span,right:span,top:span,bottom:-span,near:29-span*2,far:29+span*2})
    key.shadow.camera.updateProjectionMatrix()
    key.shadow.normalBias=inside?.002:.013
    for(const mesh of parts.children)mesh.visible=false
    function mirror(source){
      if(!source.isMesh||!source.layers.test(camera.layers))return
      const src=source.material
      if(!src.visible||src.blending===T.AdditiveBlending||src.name==='Exhaust • luminous vapour')return
      // The inside of the windscreen is a full-screen reflection proxy.
      if(mode!=='material'&&(src.alphaTest||src.name==='Cinder Sky • optical readout'||
        src.transparent&&src.side===T.BackSide))return
      let proxy=proxies.get(source)
      if(!proxy){
        proxy=new T.Mesh(source.geometry,src)
        proxy.name=source.name
        proxy.matrixAutoUpdate=false
        proxy.matrixWorldAutoUpdate=false
        parts.add(proxy)
        proxies.set(source,proxy)
      }
      proxy.visible=true
      proxy.matrixWorld.copy(source.matrixWorld)
      proxy.geometry=wire?wireGeometry(source.geometry,stream):source.geometry
      proxy.material=material(src,mode,plane)
      // LCD textures are drawn lazily at the moment each panel is seen.
      proxy.onBeforeRender=mode==='material'?source.onBeforeRender:T.Mesh.prototype.onBeforeRender
      proxy.renderOrder=source.renderOrder
      proxy.receiveShadow=!wire
      proxy.castShadow=!wire&&!proxy.material.transparent
    }
    for(const root of subjects){
      root.updateWorldMatrix(true,true)
      root.traverseVisible(mirror)
    }
    renderer.render(scene,camera)
  }
  return {draw}
}
