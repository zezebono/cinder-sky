import {t} from './i18n.js'
import {airframeField} from './airframeField.js'
import {breach} from './breach.js'
import {damageCoat} from './scars.js'
import {impactClip} from './impactClip.js'
import {recess} from './recess.js'
import {pilotStation} from './station.js'
import {inspectionPass,inspectionStudio} from './inspection.js'
import {exteriorCockpit,shadowLayer} from './cockpitCull.js'
import {bayAnimation} from './bay.js'
import {optics,lightProbe} from './optics.js'
import {flightFX,animateSurfaces} from './flightFX.js'
import {wingMist} from './wingMist.js'
import {heatWake} from './heatWake.js'
import {sonicMist} from './sonicMist.js'
import {refineHood} from './sill.js'
import {airExposure,softFocus} from './airExposure.js'
import {nearLight} from './nearLight.js'
import {terrainProbe} from './terrainProbe.js'
import {cumulus,cloudFiles} from './clouds.js'
import {cabin,interior} from './cabin.js'
import {pivots} from './pivots.js'
import {asset} from './asset.js'
import {createPrism} from './prism.js'
import {createLightPanel} from './lightPanel.js'
import * as T from 'three'
import {pass,uniform} from 'three/tsl'
import {alpine,terrainFiles} from './alpine.js'
import {GLTFLoader} from '../vendor/loaders/GLTFLoader.js'

export const climates = [
  // Title, sun direction, color, illuminance, environment, background, bounce
  ['Clear skies',[.55,.65,.35],0xfff1d9,3.55,1.26,1.06,0xa8bcdb],
  ['Backlit lake',[-.233,.161,-.938],0xffe2bc,3.82,1.52,.97,0xa8bcdb],
  ['Mountain lake',[.159,.178,-.958],0xffce99,4.02,1.22,.94,0xa5b8cd],
  ['Below clouds',[-.233,.257,-.938],0xe9eefe,1.64,2.15,.93,0xc6d4e0],
  ['Sunset',[.168,.138,-.938],0xffb874,4.55,1.96,1.16,0xaa7563],
  ['Between clouds',[-.233,.761,-.638],0xfff4df,4.12,1.54,.94,0xa2bfda]
]
export const planes = [['F-22','RAPTOR','f22'],['Su-57','FELON','su57']]
export const vec = (...v)=>new T.Vector3(...v)
const options = new URLSearchParams(location.search)
const cloud=document.documentElement.dataset.cloud==='on'
const compact=cloud||document.documentElement.dataset.quick==='on'
const panorama=i=>new T.TextureLoader().loadAsync(asset('./sky/'+(i===5?'marine':i)+(cloud?'.webp':'.jpg')))
// Invert web/hosting/pack_models.py once before GLTFLoader sees the bytes.
// Integer prefix sums preserve every float bit, including authored normals.
export function unpackModel(data){
  const view=new DataView(data)
  if(view.getUint32(0)!==0x43534d31||view.getUint32(8,true)!==data.byteLength)throw Error('Invalid CSM1 model')
  const length=view.getUint32(12,true),binary=28+length
  const doc=JSON.parse(new TextDecoder().decode(new Uint8Array(data,20,length)))
  const ids=new Set()
  for(const mesh of doc.meshes)for(const p of mesh.primitives){
    ids.add(p.indices).add(p.attributes.POSITION).add(p.attributes.NORMAL).add(p.attributes.TEXCOORD_0)
  }
  ids.delete(undefined)
  for(const id of ids){
    const attr=doc.accessors[id],region=doc.bufferViews[attr.bufferView]
    const n=attr.count,channels={SCALAR:1,VEC2:2,VEC3:3}[attr.type]
    const width=attr.componentType===5123?2:4,stride=width*channels,plane=n*channels
    if(region.byteLength!==plane*width)throw Error('Invalid packed geometry')
    const start=binary+(region.byteOffset??0)
    const bytes=new Uint8Array(data,start,region.byteLength).slice()
    for(let c=0;c<channels;c++){
      let word=0
      for(let j=c*n,end=j+n,out=start+c*width;j<end;j++,out+=stride){
        const low=bytes[j]|bytes[j+plane]<<8
        if(width===2){
          word=(word+low)&65535
          view.setUint16(out,word,true)
        }else{
          word=(word+(low|bytes[j+2*plane]<<16|bytes[j+3*plane]<<24))>>>0
          view.setUint32(out,word,true)
        }
      }
    }
  }
  view.setUint32(0,0x676c5446) // glTF
  return data
}
async function inflateModel(path,packed){
  const r=await fetch(asset(path))
  if(!r.ok)throw Error('Model request '+r.status)
  const data=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  return packed?unpackModel(data):data
}

// Share only the source bytes within a scene. Paint upgrades, damage and
// moving parts need independent geometries, materials and textures.
export function modelReader(packed=false){
  const files=new Map()
  return async function readModel(i,usePacked=packed){
    const base='./models/'+planes[i][2]
    const loader=new GLTFLoader()
    if(compact && typeof DecompressionStream!=='undefined'){
      const path=base+(usePacked?'-packed.bin':'.bin')
      let file=files.get(path)
      if(!file){
        file=inflateModel(path,usePacked)
        files.set(path,file)
        // Cover a quick start or jet switch without retaining the inflated
        // buffers for the rest of the flight.
        file.then(()=>setTimeout(()=>{
          if(files.get(path)===file)files.delete(path)
        },2500),()=>files.delete(path))
      }
      try{
        return await loader.parseAsync(await file,'')
      }catch(error){
        if(files.get(path)===file)files.delete(path)
        if(usePacked)return readModel(i,false)
        if(!cloud)throw error
      }
    }
    return loader.loadAsync(asset(base+'.glb'))
  }
}

// Load the original 4K maps after the plane is already flyable. No second
// geometry download, and a failed refinement leaves the first material intact.
async function fullPaint(materials,i){
  const prefix='./models/'+planes[i][2]+'-'
  const loader=new T.TextureLoader()
  const upgrades=[['map','paint.jpg'],['normalMap','slope.png'],['roughnessMap','finish.png']]
  for(const [key,file] of upgrades){
    try{
      const map=await loader.loadAsync(asset(prefix+file))
      map.flipY=false
      map.anisotropy=8
      const old=new Set()
      for(const mat of materials){
        if(!mat[key])continue
        map.colorSpace=mat[key].colorSpace
        old.add(mat[key])
        mat[key]=map
        if(key==='roughnessMap')mat.metalnessMap=map
        mat.needsUpdate=true
      }
      for(const t of old)t.dispose()
    }catch{ /* Keep the compact map. */ }
  }
}

export async function createScene(canvas,start) {
  const renderer=new T.WebGPURenderer({canvas,antialias:true,alpha:false,
    powerPreference:'high-performance',forceWebGL:options.get('gpu')==='gl'})
  const readModel=modelReader(start?.duel&&document.documentElement.hasAttribute('data-packed'))
  const init=renderer.init(),tiles=terrainFiles()
  // Start the airframes once terrain bytes are available. This keeps
  // offscreen shader compilation concurrent with model transfers.
  const staged=start?.duel&&compact&&typeof DecompressionStream!=='undefined'
  const initialModel=staged?tiles.then(()=>readModel(start.jet)):start&&readModel(start.jet)
  const initialSky=start&&panorama(start.sky)
  const fields=cloudFiles()
  // Keep errors observed while the renderer starts up.
  const flightFiles=Promise.all([initialModel,initialSky])
  flightFiles.catch(()=>{})
  tiles.catch(()=>{})
  fields.catch(()=>{})
  await init
  const backend=renderer.backend.isWebGPUBackend?'WebGPU':'WebGL 2'
  const requested=options.get('lighting')
  const lighting=Math.min(backend==='WebGPU'?5:3,/^[0-5]$/.test(requested)?Number(requested):5)
  renderer.toneMapping=T.ACESFilmicToneMapping
  renderer.toneMappingExposure=.96
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFShadowMap
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(26,1,.045,4500)
  const craft=new T.Group(), sun=new T.DirectionalLight(), fill=new T.HemisphereLight()
  scene.add(craft,sun,fill)
  sun.castShadow=true
  sun.shadow.camera.layers.enable(shadowLayer)
  Object.assign(sun.shadow.camera,{left:-12,right:12,bottom:-12,top:12,near:5,far:55})
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.mapSize.setScalar(2048)
  sun.shadow.bias=-.00017
  sun.shadow.normalBias=.014
  sun.shadow.radius=2.65
  const rim=new T.DirectionalLight(0xddebff,.64)
  rim.position.set(1.2,.88,1)
  scene.add(rim)
  const resize=()=>{
    const w=canvas.clientWidth,h=canvas.clientHeight
    const ratio=Math.min(devicePixelRatio,2,Math.sqrt(2250000/(w*h)))
    renderer.setPixelRatio(ratio)
    renderer.setSize(w,h,false)
    camera.aspect=w/h
    camera.updateProjectionMatrix()
  }
  window.addEventListener('resize',resize);resize()

  // Submit the sky convolution as soon as the GPU and panorama are ready.
  // It can run while we build the terrain and load the aircraft.
  const pmrem=new T.PMREMGenerator(renderer)
  const firstLight=initialSky?.then(pano=>lightProbe(pano,pmrem,start.sky))
  firstLight?.catch(()=>{})
  const companions=new Map()
  if(staged)tiles.then(()=>Promise.all([companion(start.jet),companion(1-start.jet)])).catch(()=>{})
  const clouds=await cumulus(renderer,camera,sun,fields)
  if(options.get('volume')==='0')clouds.toggle()
  start?.progress?.(t('Lighting mountains and water…'))
  const range=await alpine(renderer,camera,sun,clouds,tiles)
  const probe=lighting>=4?terrainProbe(renderer,range.terrainData,lighting>=5):null
  const field=backend==='WebGPU'&&options.get('sdf')!=='0'&&typeof DecompressionStream!=='undefined'?airframeField():null
  const surface=optics(clouds,lighting>=2?range.background:null,probe,lighting>=3?field:null)
  const models=new Map(),paintSets=new Map()
  const prisms=new Map(),lights=new Map()
  // Independent copies of the compact exterior artwork. No interior pass,
  // moving panels or 4K upgrades on a distant character in the HUD rehearsal.
  function companion(i){
    if(!companions.has(i))companions.set(i,readModel(i).then(({scene:root})=>{
      root.name='Cinder Sky • rehearsal partner'
      root.traverse(o=>{
        if(!o.isMesh)return
        o.material.fog=false
        o.castShadow=o.receiveShadow=false
      })
      root.visible=false
      scene.add(root)
      return root
    }).catch(e=>{companions.delete(i);throw e}))
    return companions.get(i)
  }
  // Populate the offscreen terrain targets while the jets are in transit.
  // The first visible frame uses the real camera and the same shadow map.
  if(staged){
    sun.position.set(...climates[start.sky][1]).normalize().multiplyScalar(29)
    range.draw(start.sky)
  }
  const [firstModel,firstSky]=await flightFiles
  let preloadedLight=await firstLight
  let running=false
  const refinements=[]
  function refine(){
    running=true
    for(const [i,materials] of paintSets){
      paintSets.delete(i)
      refinements.push(fullPaint(materials,i))
    }
    return Promise.all([field?.refine(),clouds.refine(),...refinements])
  }
  let chosen,active,skyIndex,exterior
  const moving=new WeakMap(),wounds=new WeakMap()
  function dressWing(root,s,dt){
    let wound=wounds.get(root)
    const damaged=s.flight&&s.damage>0&&(!s.integrity||s.integrity.preview)
    if(!wound&&!damaged)return
    if(!wound){
      const metal=[]
      root.traverse(m=>{
        if(m.isMesh&&m.material.name.startsWith('Skin.'))metal.push([m,m.material])
      })
      if(!metal.length)return
      const skin=root.getObjectByName('Monocoque')
      wound={metal,coat:damageCoat(metal[0][1],true),amount:0,
        skin,original:skin.geometry,cuts:new Map()}
      wounds.set(root,wound)
    }
    const {metal,coat}=wound
    const amount=damaged?s.damage:0
    if(wound.amount!==amount||wound.side!==s.damageSide){
      wound.amount=amount;wound.side=s.damageSide;wound.age=0
      const k=s.damageSide||1
      for(const cut of wound.cuts.values())cut.rim.visible=false
      wound.skin.geometry=wound.original
      if(amount){
        if(!wound.cuts.has(k)){
          const cut=breach(wound.original,active===1,k)
          const mat=new T.MeshStandardNodeMaterial()
          mat.vertexColors=true;mat.side=T.DoubleSide
          mat.metalness=.57;mat.roughness=.56
          mat.positionNode=coat.rimPosition
          cut.rim.material.dispose()
          cut.rim.material=mat
          root.add(cut.rim)
          wound.cuts.set(k,cut)
        }
        const {shell,rim,center}=wound.cuts.get(k)
        rim.visible=true
        wound.skin.geometry=shell
        coat.mark(center,center.clone().add(vec(.59*k,0,.61)),1.12+amount*1.16,amount,k)
      }
      for(const [mesh,src] of metal){
        // Late texture refinement may have replaced the compact maps.
        for(const key of ['map','normalMap','roughnessMap','metalnessMap'])coat.material[key]=src[key]
        mesh.material=amount?coat.material:src
      }
    }
    if(amount)coat.cool(.52*Math.exp(-(wound.age+=dt)*.46))
  }
  const bay=bayAnimation(scene,craft,range.background.a)
  const station=pilotStation(scene,craft,sun)
  // Each cockpit adds a different set of lights to the scene. Only revisit
  // small, view-dependent samples when entering a new light configuration.
  const viewSamples=[]
  let lightSet=-1
  const fx=flightFX()
  const air=[wingMist(scene,craft,clouds,sun,field),heatWake(scene,craft,camera),sonicMist(scene,craft,clouds,field)]
  // Animate independent objects around the local pivots of the original game art.
  // The rest pose remains directly editable in Blender.
  function pose(state,dt,motion){
    clouds.move(state,dt,motion)
    range.pose(state,dt)
    exposure.step(state,dt,motion)
    surface.pose(state,dt,fx,craft.children[0])
    bay.animate(dt,state,motion)
    station.pose(state,dt,active,skyIndex)
    const root=craft.children[0]
    field?.setIntact(!(state.flight&&(state.integrity?.missing?.length||state.integrity?.down||state.damage>.02)))
    dressWing(root,state,dt)
    const surfaces=moving.get(root)
    animateSurfaces(surfaces,fx,state.flight,dt)
    for(const {object,part,side} of surfaces)if(part===1){
      const missing=state.integrity?.missing
      const cut=state.integrity?.preview||!state.integrity
      object.visible=!(state.flight&&state.damage>0&&(cut?state.damageSide===side:
        missing?.includes(side<0?'flapL':'flapR')))
    }
    for(const effect of air)effect(state,dt,motion,active,skyIndex,fx)
  }
  async function aircraft(i,current){
    chosen=i
    if(!models.has(i)) models.set(i,(start?.jet===i?Promise.resolve(firstModel):readModel(i)).then(async({scene:root})=>{
      if(i===1)refineHood(root)
      interior(root,i===1)
      const paints=new Map(), surfaces=[]
      moving.set(root,surfaces)
      root.traverse(o=>{
        if(!o.isMesh)return
        const mat=o.material
        cabin(o,mat,i===1)
        recess(o,mat,i===1)
        const pivot=pivots[planes[i][2]][o.userData.mesh_id||o.name.replaceAll('_',' ')]
        if(pivot){
          const [p,n,part,side]=pivot
          surfaces.push({object:o,point:vec(...p),axis:vec(...n).normalize(),part,side,angle:0,velocity:0})
        }
        o.castShadow=!mat.transparent
        o.receiveShadow=true
        for(const t of [mat.map,mat.normalMap,mat.roughnessMap,mat.metalnessMap]){
          if(t) t.anisotropy=8
        }
        if(mat.name==='Canopy'){
          o.material=surface.canopy(i)
          o.castShadow=false
          o.renderOrder=4
        }else if(mat.name==='Cowl glass'){
          mat.roughness=.415
          mat.clearcoat=.06
          mat.metalness=.034
          mat.opacity=.24
          mat.depthWrite=false
          o.renderOrder=2
        }else if(mat.name.startsWith('Titanium')){
          o.material=surface.bands(mat,i===1)
        }else if(['Satin tungsten','Inset steel','Inlaid metal'].includes(mat.name)){
          o.material=surface.trim(mat)
        }else if(mat.name==='Core'){
          o.material=surface.inset(mat,i)
        }else if(i===1 && mat.name==='Pale blue sill'){
          mat.color.setRGB(.326,.401,.49)
          mat.metalness=.197
          mat.roughness=.385
        }else if(i===1 && mat.name==='Seal'){
          mat.color.setRGB(.042,.057,.079)
          mat.metalness=.18
          mat.roughness=.57
        }else if(mat.name==='Graphite sill'){
          mat.roughness=.48
          mat.metalness=.38
        }else if(mat.name.startsWith('Skin.')){
          if(!paints.has(mat))paints.set(mat,surface.paint(mat,i))
          o.material=paints.get(mat)
        }
      })
      await surface.rearLight(renderer,root,i===1)
      prisms.set(i,createPrism(root,i===1))
      lights.set(i,createLightPanel(root,i===1))
      if(cloud){
        paintSets.set(i,[...paints.values()])
        if(running)setTimeout(refine,250)
      }
      return root
    }).catch(error=>{models.delete(i);throw error}))
    const root=await models.get(i)
    // The model can stay cached even if its room was left during loading.
    if(chosen!==i||current&&!current())return false
    bay.bind(root,i===1)
    craft.clear()
    craft.add(root)
    exterior=exteriorCockpit(root,i===1)
    active=i
    field?.select(i)
    if(running)field?.refine()
    return true
  }

  // Keep the existing studio probes for aircraft paint. The far pass now
  // draws the visible environment, including the entire curved horizon.
  const focus=uniform(0)
  const outside=uniform(0),lens=uniform(0)
  const exposure=airExposure(range.background,camera,outside)
  scene.backgroundNode=clouds.composite(exposure.image,focus)
  const frame=pass(scene,camera,{resolveDepthBuffer:lighting>=1})
  // Compile against the HDR pass, including its actual lights, fog,
  // depth and MSAA. Never leave an alternate target bound between frames.
  // Avoid compiling every optional damage pass in the same flight frame.
  // Three.js can still compile a material on demand before its warmup.
  const warmups=[]
  function warmNext(){
    compile(warmups.shift())
    if(warmups.length)requestAnimationFrame(warmNext)
  }
  function prepareMaterials(group,perView=false){
    if(perView)viewSamples.push({group,views:new Set([lightSet])})
    if(!staged)return compile(group)
    warmups.push(group)
    if(warmups.length===1)requestAnimationFrame(warmNext)
  }
  function compile(group){
    const previous=renderer.getRenderTarget()
    try{
      renderer.setRenderTarget(frame.renderTarget)
      renderer.compileAsync(group,camera,scene).catch(error=>console.warn('Material warmup',error))
    }finally{renderer.setRenderTarget(previous)}
  }
  // Warmup and photo capture may each draw more than once in a frame.
  frame.updateBeforeType=T.NodeUpdateType.RENDER
  const focused=softFocus(frame.getTextureNode(),lens)
  const near=lighting>=1?nearLight(frame,focused,camera,sun,lighting>=3):null
  const pipeline=new T.RenderPipeline(renderer,near?.image??focused)
  let soft=options.get('soft')!=='0'
  let previous, request=0,preloaded=firstSky
  async function weather(i,current) {
    const id=++request
    if(skyIndex===i)return true
    const pano=start?.sky===i&&preloaded?preloaded:await panorama(i)
    const prepared=pano===preloaded?preloadedLight:null
    if(pano===preloaded)preloaded=preloadedLight=null
    if (id!==request||current&&!current()){pano.dispose();prepared?.dispose();return false}
    pano.colorSpace=T.SRGBColorSpace
    pano.wrapS=T.RepeatWrapping
    const env=prepared??lightProbe(pano,pmrem,i)
    const [,dir,color,key,ambient,,bounce]=climates[i]
    // Match the gentle wash of skylight on distant surfaces. Keep
    // it negligible at the near camera and warmer near sunset.
    scene.fog=new T.FogExp2([0xcadced,0xb8cee2,0xb3c8e6,0xa2b5cc,0xf3ceb4,0xacc7ed][i],i===3?.0052:.00345)
    scene.environment=env.texture
    scene.environmentIntensity=ambient
    fill.color.set(i===4?0xffe0d1:0xdcecff)
    fill.groundColor.set(bounce)
    fill.intensity=i===3?1.06:i===4?.34:.625
    sun.color.set(color);sun.intensity=key
    sun.position.set(...dir).normalize().multiplyScalar(29)
    surface.update(pano,sun,i)
    rim.color.set(i===4?0xffd1bc:0xd2e3ff)
    rim.intensity=i===0?.215:i===3?.95:i===4?.52:.61
    previous?.pano.dispose();previous?.env.dispose()
    previous={pano,env}
    skyIndex=i
    return true
  }
  function syncLight(){if(previous)surface.update(previous.pano,sun,skyIndex)}
  let inspection='final',studio
  function setInspection(pass){
    inspection=inspectionPass(pass)
    return inspection
  }
  const beforeDraw=new Set()
  function draw(blur=0,cut=false){
    for(const flush of beforeDraw)flush()
    beforeDraw.clear()
    station.cull(camera)
    if(craft.visible)exterior?.(camera)
    if(inspection!=='final'){
      const root=station.root||(craft.visible?craft:null)
      const subjects=root?[root]:scene.children.filter(o=>o.visible&&o.userData.wreckage)
      if(subjects.length){
        studio??=inspectionStudio(renderer,camera,pmrem)
        return studio.draw(inspection,subjects,active,station.active)
      }
    }
    // The distant sky falls out of focus while zooming in on the cockpit.
    focus.value=blur || T.MathUtils.smoothstep(25-camera.fov,0,11)*1.57
    const valleyLight=range.draw(skyIndex)
    const {fog,shade}=clouds.prepare()
    probe?.update(craft.visible&&!station.active,fog,skyIndex,cut)
    scene.fog.density=(skyIndex===3?.0052:.00345)+fog*.039
    const key=sun.intensity,env=scene.environmentIntensity,hemi=fill.intensity,edge=rim.intensity
    if(station.active){scene.environmentIntensity*=.77; fill.intensity*=.87; rim.intensity*=.64}
    // Let moving cloud cover cool the bounce as well as the direct light.
    if(!station.active) {
      scene.environmentIntensity*=.81-.22*shade
      rim.intensity*=.65-.32*shade
      fill.intensity*=.82
    }
    sun.intensity=key*(1-shade)*(.09+.91*valleyLight)
    surface.shadow((1-shade)*(.09+.91*valleyLight),craft.quaternion)
    // The cockpit contains real 3D instrument screens and transparent HUD
    // glass. In this view move the filter to the terrain/sky pass alone.
    const amount=soft?.26:0
    outside.value=station.active?amount:0
    lens.value=station.active?0:amount
    camera.updateMatrixWorld()
    near?.update(station.active,craft)
    try{pipeline.render()}finally{
      sun.intensity=key
      scene.environmentIntensity=env
      fill.intensity=hemi
      rim.intensity=edge
    }
    // Wait for the render pass to update the light list for this view.
    const next=station.active?active:-1
    if(next!==lightSet){
      lightSet=next
      for(const sample of viewSamples)if(!sample.views.has(next)){
        sample.views.add(next)
        prepareMaterials(sample.group.clone())
      }
    }
  }
  return {field,lighting,terrainDepth:range.background.a,damageCoat,prepareMaterials,clipWreck:impactClip(renderer),site:range.site,wash:range.wash,ground:range.ground,drawMap:range.drawMap,scene,renderer,backend,camera,craft,bay,fx,draw,pose,aircraft,weather,refine,syncLight,toggleClouds:clouds.toggle,
    beforeDraw,setInspection,get inspection(){return inspection},
    get soft(){return soft},set soft(enabled){soft=enabled},
    get plane(){return active},get sky(){return skyIndex},get prism(){return prisms.get(active)},
    companion,get lightPanel(){return lights.get(active)},
    get lightDetail(){return !!lights.get(active)&&options.get('flare')==='close'},
    get detail(){return this.lightDetail||!!prisms.get(active)&&options.get('prism')==='close'}}
}
