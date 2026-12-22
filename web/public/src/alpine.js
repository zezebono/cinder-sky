// All coordinates in lake-relative metres. The terrain clip rings and
// atmosphere are descended from the Tailfin-inspired Cinder Sky far pass.
import * as T from 'three'
import {Fn, Discard, vec2, vec3, vec4, uniform, texture, mix, max, screenUV,
        positionLocal, positionWorld, cameraPosition} from 'three/tsl'
import {asset} from './asset.js'
import {impactSite} from './impactSite.js'
import {createWash} from './wash.js'
import {lake} from './lake.js'
import {firs} from './firs.js'

const N=2048, step=9, span=N*step, mask=N-1, row=1408
const chart=p=>p.div(span).add(vec2(.5,row/N))
const {lerp,smoothstep}=T.MathUtils
const sample=(data,x,z)=>{
  const ix=Math.floor(x),iz=Math.floor(z)
  const left=ix&mask,right=(ix+1)&mask,north=(iz&mask)*N,south=((iz+1)&mask)*N
  return lerp(lerp(data[north+left],data[north+right],x-ix),
              lerp(data[south+left],data[south+right],x-ix),z-iz)
}
const address=(x,z)=>((Math.floor(z/step+row)&mask)*N+(Math.floor(x/step+N/2)&mask))
function sampler(dem,biome){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=N
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  ctx.drawImage(biome,0,0,N,N)
  const greens=ctx.getImageData(0,0,N,N).data
  ctx.drawImage(dem,0,0)
  const bitmap=ctx.getImageData(0,0,N,N),rgba=bitmap.data
  const field=new Float32Array(N*N),fir=new Uint8Array(N*N)
  for(let i=0;i<field.length;i++){
    const k=i*4, y=field[i]=(rgba[k]*256+rgba[k+1])*.125-128
    fir[i]=greens[k]
    const rim=y>0&&y<14
    rgba[k]=rim?137:49
    rgba[k+1]=rim?255:187
    rgba[k+2]=rim?173:111
    rgba[k+3]=y<0?0:rim?196:52+Math.min(103,y*.115)+(y%240<12?24:0)
  }
  ctx.putImageData(bitmap,0,0)
  const ground=(x,z)=>sample(field,x/step+N/2-.5,z/step+row-.5)
  // Maximum of all bilinear cells crossed by a swept hull. Even the
  // highest interpolated point cannot exceed the highest cell corner.
  ground.ceiling=(x,z,r)=>{
    const x0=Math.floor((x-r)/step+N/2-.5),x1=Math.ceil((x+r)/step+N/2-.5)
    const z0=Math.floor((z-r)/step+row-.5),z1=Math.ceil((z+r)/step+row-.5)
    let top=0
    for(let j=z0;j<=z1;j++){
      const base=(j&mask)*N
      for(let i=x0;i<=x1;i++)top=Math.max(top,field[base+(i&mask)])
    }
    return top
  }
  const forestAt=(x,z)=>fir[address(x,z)]/255
  function drawMap(c,east,south,scale){
    const repeat=span*scale,px=((east+span*.5)%span+span)%span*scale
    const py=((south+row*step)%span+span)%span*scale
    for(let y=-py+Math.floor((py-252)/repeat)*repeat;y<252;y+=repeat)
      for(let x=-px+Math.floor((px-252)/repeat)*repeat;x<252;x+=repeat)
        c.drawImage(canvas,x,y,repeat,repeat)
  }
  return {field,ground,forestAt,drawMap}
}

// A light-space sweep from the previous skyline, computed only on a weather
// change. Store the actual occluder altitude for the fuselage and a filtered
// penumbra at the surface for water, trees and rock.
function shadows(field){
  const heights=new Float32Array(N*N)
  const pixels=new Uint8Array(N*N*4)
  const map=new T.DataTexture(pixels,N,N,T.RGBAFormat)
  map.magFilter=map.minFilter=T.LinearFilter
  map.wrapS=map.wrapT=T.RepeatWrapping
  let previous=''
  const update=sun=>{
    const id=[sun.x,sun.y,sun.z].map(x=>x.toFixed(3)).join('/')
    if(id===previous)return
    previous=id
    // Each preset is north or east dominant. Rotate the scan for the east sun.
    const swap=Math.abs(sun.x)>Math.abs(sun.z)
    const axis=swap?sun.x:sun.z
    const dir=axis<0?1:-1
    const lateral=(swap?sun.z:sun.x)/Math.abs(axis)
    const delta=lateral>0?1:-1,amount=Math.abs(lateral)
    const fall=step*sun.y/Math.abs(axis)
    let a=new Float32Array(N),b=new Float32Array(N)
    for(let j=-N;j<N;j++){
      const v=(dir>0?j:-1-j)&mask
      for(let i=0;i<N;i++){
        const k=swap?i*N+v:v*N+i
        const h=lerp(a[i],a[(i+delta)&mask],amount)-fall
        const base=Math.max(0,field[k])
        b[i]=Math.max(base,h)
        if(j>=0){
          heights[k]=h
          const code=Math.max(0,Math.round(h*8))
          pixels[4*k]=Math.round(255*(1-smoothstep(h-base,.38,9)))
          pixels[4*k+1]=code>>8
          pixels[4*k+2]=code&255
          pixels[4*k+3]=255
        }
      }
      const temp=a;a=b;b=temp
    }
    map.needsUpdate=true
  }
  return {update,map,shade:p=>smoothstep(p.y-sample(heights,p.x/step+N/2-.5,p.z/step+row-.5),-19,12)}
}
// Each ring shares its boundary with every second vertex of the next
// ring. Snap in world space, morph the outer strip onto the coarser grid.
// All nine rings render in a single draw, independent of the flight path.
function rings(){
  const H=128, stride=H*2+1
  const points=new Float32Array(stride*stride*9*3)
  const faces=new Uint32Array((256*256*9-128*128*8)*6)
  let cursor=0,index=0
  for(let j=0;j<9;j++){
    const cell=4<<j,base=cursor/3
    for(let z=-H;z<=H;z++)for(let x=-H;x<=H;x++){
      points[cursor++]=x*cell;points[cursor++]=cell;points[cursor++]=z*cell
      if(z===H||x===H)continue
      if(j&&x>=-H/2&&z>=-H/2&&x<H/2&&z<H/2)continue
      const i=base+(z+H)*stride+x+H
      faces[index++]=i;faces[index++]=i+stride;faces[index++]=i+1
      faces[index++]=i+stride;faces[index++]=i+stride+1;faces[index++]=i+1
    }
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.BufferAttribute(points,3))
  geometry.setIndex(new T.BufferAttribute(faces,1))
  return geometry
}

export function terrainFiles(){
  const loader=new T.TextureLoader()
  return Promise.all(['relief.png','biome.webp','grain.webp'].map(s=>loader.loadAsync(asset('./alpine/'+s))))
}
export async function alpine(renderer,camera,sun,clouds,files=terrainFiles()){
  const [dem,biome,grain]=await files
  const {field,ground,forestAt,drawMap}=sampler(dem.image,biome.image)
  const shadow=shadows(field)
  for(const t of [dem,biome,grain]){
    t.flipY=false
    t.wrapS=t.wrapT=T.RepeatWrapping
  }
  dem.generateMipmaps=false
  dem.minFilter=dem.magFilter=T.LinearFilter
  grain.anisotropy=4
  const scene=new T.Scene(),view=new T.PerspectiveCamera(40,1,1,140000)
  const inverted=new T.PerspectiveCamera()
  const target=()=>new T.RenderTarget(4,4,{type:T.HalfFloatType,depthBuffer:true,
    minFilter:T.LinearFilter,magFilter:T.LinearFilter,generateMipmaps:false})
  const frame=target(),mirror=target()
  frame.texture.name='Range • radiance and range'
  mirror.texture.name='Lake • reflected ridges and forest'
  clouds.terrain(frame.texture)
  const light=uniform(new T.Vector3()),key=uniform(new T.Color()),sky=uniform(new T.Color())
  const fog=uniform(new T.Color()),density=uniform(0),clock=uniform(0),glow=uniform(0)
  const height=uv=>texture(dem,uv).level(0).rg.dot(vec2(8160,31.875)).sub(128)
  const depthAt=p=>height(chart(p)).negate()
  const bend=p=>p.dot(p).mul(.5/6371000)
  const visibility=p=>texture(shadow.map,chart(p)).level(0).r
  // Estimate the illuminated fraction along the line of sight. A pale
  // sunlit opening can sit behind a deep blue shadow on the next ridge.
  const lightPath=Fn(([ray,distance])=>{
    const eye=vec3(cameraPosition.x,cameraPosition.y.abs(),cameraPosition.z)
    const reach=distance.min(11300)
    const dir=vec3(ray.x,ray.y.mul(cameraPosition.y.sign()),ray.z)
    const tap=t=>{
      const p=eye.add(dir.mul(reach.mul(t)))
      const skyline=texture(shadow.map,chart(p.xz)).level(0).gb.dot(vec2(8160,31.875))
      return p.y.sub(skyline).smoothstep(-130,45)
    }
    return tap(.13).add(tap(.3)).add(tap(.47)).add(tap(.66)).add(tap(.84)).mul(.2)
  })
  const atmosphere=Fn(([rgb,ray,distance,y])=>{
    const forward=ray.dot(light).saturate().toVar()
    const lowAir=cameraPosition.y.abs().add(y).max(0).mul(-1/3750).exp()
    const optical=distance.mul(density).mul(lowAir.mul(.88).add(.12)).toVar()
    const path=lightPath(ray,distance).toVar()
    const silver=forward.pow(7).mul(.125).add(forward.pow(37).mul(.52)).add(forward.pow(172).mul(.47))
    const mist=fog.mul(path.mul(.39).add(.61)).add(key.mul(silver.mul(glow)).mul(path.mul(.80).add(.20)))
    const air=optical.mul(forward.pow(12).mul(glow).mul(.61).add(1)).negate().exp().oneMinus()
    return mix(rgb,mist,air)
  })
  const site=impactSite(grain)
  const forest=firs({scene,site,ground,light,key,sky,clouds,atmosphere,bend,forestAt,visibility})
  const land=new T.MeshBasicNodeMaterial({toneMapped:false,fog:false})
  land.positionNode=Fn(()=>{
    const cell=positionLocal.y
    const grid=positionLocal.xz.div(cell)
    const radius=max(grid.x.abs(),grid.y.abs())
    const origin=cameraPosition.xz.div(cell).floor()
    const tile=grid.add(origin)
    const snapped=tile.mul(.5).floor().mul(2)
    const p=mix(tile,snapped,radius.smoothstep(94,127)).mul(cell).toVar()
    const h=height(chart(p)).toVar()
    return vec3(p.x,h.sub(bend(p.sub(cameraPosition.xz))),p.y)
  })()
  land.fragmentNode=Fn(()=>{
    const w=positionWorld
    const displacement=w.sub(cameraPosition).toVar()
    const altitude=w.y.add(bend(displacement.xz)).toVar()
    const uv=chart(w.xz).toVar()
    const dist=displacement.length().toVar()
    const ray=displacement.normalize().toVar()
    const dx=vec2(1/N,0),dz=vec2(0,1/N)
    const x=height(uv.sub(dx)).sub(height(uv.add(dx)))
    const z=height(uv.sub(dz)).sub(height(uv.add(dz)))
    const n=vec3(x.mul(.5/step),1,z.mul(.5/step)).normalize().toVar()
    const b=texture(biome,uv).rgb.toVar()
    const cover=b.r.toVar()
    // Triplanar granite, with much finer grain for the shoreline. The two
    // vertical projections prevent stretching on steep concave walls.
    const planes=n.abs().pow(4)
    const weight=planes.div(planes.x.add(planes.y).add(planes.z)).toVar()
    const strata=vec3(w.x,w.y.mul(1.35).add(w.x.mul(.19)).sub(w.z.mul(.23)),w.z).mul(1/395).toVar()
    const a=texture(grain,strata.zy).rgb.mul(weight.x)
    const c=texture(grain,strata.xy).rgb.mul(weight.z)
    const top=texture(grain,strata.xz).rgb.toVar()
    const face=a.add(c).add(top.mul(weight.y)).toVar()
    const fine=texture(grain,w.xz.add(w.y.mul(vec2(.52,.83))).mul(1/81)).rgb.toVar()
    const macro=texture(grain,w.xz.mul(.00097).add(w.y.mul(.00053))).rgb.toVar()
    const chip=face.r.sub(.5).mul(.92).add(fine.r.sub(.5).mul(.51)).toVar()
    const moss=b.b.sub(.5).add(macro.g.sub(.5).mul(.74)).add(chip.mul(.36)).toVar()
    const slope=n.y.add(moss.mul(.128)).add(chip.mul(.115)).toVar()
    const meadow=mix(vec3(.115,.105,.051),vec3(.076,.102,.035),moss.mul(2).add(.48).saturate())
    const cliff=mix(vec3(.046,.054,.067),vec3(.30,.265,.22),
      b.g.mul(.55).add(moss.mul(.70)).add(macro.r.mul(.53)).saturate())
    const vein=texture(grain,vec2(w.x.add(w.z.mul(.43)),w.y.mul(.39).add(w.z.mul(.09))).mul(1/270)).r
    const grit=chip.mul(.99).add(face.g.mul(.4)).add(vein.sub(.5).mul(.81)).add(.79).max(.28)
    const rock=cliff.mul(grit)
    const band=altitude.add(chip.mul(163)).add(moss.mul(198)).toVar()
    const snow=band.smoothstep(1470,1970).mul(slope.add(b.g.oneMinus().mul(.27)).smoothstep(.58,.98))
    const green=slope.smoothstep(.70,.93).mul(band.smoothstep(990,1540).oneMinus())
    const stone=mix(rock,meadow.mul(face.g.mul(.91).add(.55)),green)
    const close=dist.smoothstep(950,2400).oneMinus()
    const crowns=top.b.mul(1.25).add(fine.b.mul(.6)).add(macro.b.mul(.41)).toVar()
    const pine=mix(vec3(.011,.024,.018),vec3(.055,.071,.029),moss.add(.42).saturate())
      .mul(crowns.sub(.18).max(.21)).mul(close.mul(.23).add(1))
    const forestWeight=cover.mul(1.41).add(top.b.sub(.58).mul(.47)).saturate().mul(altitude.smoothstep(1,8))
    const forestFloor=mix(stone,pine,forestWeight)
    const sand=vec3(.256,.218,.154).mul(fine.g.mul(.92).add(.56)).mul(altitude.smoothstep(0,2).mul(.55).add(.45))
    const bank=mix(sand,forestFloor,altitude.add(chip.mul(4)).smoothstep(.2,4))
    const color=mix(bank,vec3(.83,.88,.92).mul(face.g.mul(.3).add(.85)),snow)
    const direct=n.dot(light).add(chip.mul(.68)).saturate()
    const cloud=clouds.shadow(w).toVar()
    const sunlit=visibility(w.xz).mul(cloud).toVar()
    const contact=forest.occlusion(w.xz).toVar()
    const bounced=sky.mul(n.y.mul(.27).add(.19)).mul(b.g.mul(.72).add(.58))
      .mul(cloud.mul(.32).add(.68)).mul(contact.mul(-.43).add(1))
    const diffuse=key.mul(direct.mul(1.72)).mul(sunlit).mul(contact.mul(-.92).add(1))
    const final=site.shade(w.xz,color.mul(bounced.add(diffuse)))
    Discard(altitude.lessThan(0))
    return vec4(atmosphere(final,ray,dist,altitude),dist.mul(.00001).saturate())
  })()
  const terrain=new T.Mesh(rings(),land)
  terrain.frustumCulled=false
  scene.add(terrain)
  const wash=createWash()
  const water=lake({wash,clouds,light,key,sky,clock,atmosphere,depthAt,mirror:mirror.texture,shadowAt:visibility})
  const clear=new T.MeshBasicNodeMaterial({toneMapped:false,side:T.BackSide,fog:false,depthWrite:false})
  clear.fragmentNode=Fn(()=>vec4(clouds.sky(positionWorld.sub(cameraPosition).normalize()),1))()
  const dome=new T.Mesh(new T.SphereGeometry(105000,32,20),water)
  dome.frustumCulled=false
  dome.renderOrder=4
  scene.add(dome)
  const location=new T.Vector3(0,500,0)
  function pose(state,dt){
    location.set(state.east,state.altitude,state.south)
    clock.value+=dt
    wash.step(dt)
  }
  function draw(index){
    view.position.copy(location).add(camera.position)
    view.quaternion.copy(camera.quaternion)
    view.aspect=camera.aspect
    view.fov=camera.fov
    view.updateProjectionMatrix()
    light.value.copy(sun.position).normalize()
    shadow.update(light.value)
    key.value.copy(sun.color).multiplyScalar(sun.intensity/3.55)
    sky.value.setHex([0xd3e5ff,0xc2d2e8,0xc0d4ec,0xb1c2db,0xb59ebb,0xc9e3ff][index])
    fog.value.setHex([0xa9c9df,0xbac4cc,0xb2a59f,0xa1b5c9,0xd49180,0xa4c9ea][index])
    density.value=[.000054,.000104,.000070,.000161,.000086,.000079][index]
    glow.value=[.35,.68,.79,.07,.91,.38][index]
    const {width:w,height:h}=renderer.domElement
    frame.setSize(w,h)
    const ratio=Math.min(.53,Math.sqrt(413000/(w*h)))
    mirror.setSize(Math.round(w*ratio),Math.round(h*ratio))
    forest.update(view.position.x,view.position.z)
    clouds.illuminate(index,view.position)
    const prev=renderer.getRenderTarget()
    try{
      // Reflect the camera and invert the vertical projection in lake.js.
      // Retaining a right-handed camera keeps front-face culling consistent.
      inverted.copy(view)
      inverted.position.y*=-1
      inverted.quaternion.x*=-1
      inverted.quaternion.z*=-1
      dome.position.copy(inverted.position)
      dome.material=clear
      renderer.setRenderTarget(mirror)
      renderer.render(scene,inverted)
      dome.position.copy(view.position)
      dome.material=water
      renderer.setRenderTarget(frame)
      renderer.render(scene,view)
    }finally{renderer.setRenderTarget(prev)}
    return shadow.shade(location)
  }
  const terrainData={location,light,key,sky,fog,density,visibility,
    heightAt:p=>height(chart(p)),cover:p=>texture(biome,chart(p)).level(2).r}
  return {site,wash,ground,drawMap,pose,draw,terrainData,background:texture(frame.texture,screenUV)}
}
