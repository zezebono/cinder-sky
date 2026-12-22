// Long ripples carry the terrain reflection. Shorter waves break up the
// sun path, becoming a distribution of slopes once they are subpixel.
import * as T from 'three'
import {Fn, If, vec2, vec3, vec4, float, mix, uniform, texture, screenUV,
        positionWorld, cameraPosition, cameraViewMatrix, cameraProjectionMatrix} from 'three/tsl'

// Periodic harmonic field. RG stores a slope, B the crest field and A
// a longer wavelength envelope. The waves run mostly along the valley.
const size=256
function spectrum(){
  const field=new Float32Array(size*size*4),s=new Float32Array(size)
  let seed=413756
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  for(let i=0;i<size;i++)s[i]=Math.sin(i*2*Math.PI/size)
  for(let i=0;i<96;i++){
    const patch=i<24
    const k=patch?1+random()*6:10+random()*39
    const theta=(random()-.5)*(patch?Math.PI:1.97)+1.22
    const dx=Math.round(k*Math.cos(theta)),dz=Math.round(k*Math.sin(theta))
    const phase=Math.floor(random()*size)
    for(let z=0;z<size;z++)for(let x=0;x<size;x++){
      const f=(x*dx+z*dz+phase)&255,j=(z*size+x)*4
      if(patch)field[j+3]+=s[f]*.046
      else{
        const slope=s[(f+64)&255]*.039/k
        field[j]+=slope*dx
        field[j+1]+=slope*dz
        field[j+2]+=s[f]*.028
      }
    }
  }
  const data=Uint8Array.from(field,x=>Math.max(0,Math.min(255,Math.round(x*255+127.5))))
  const tile=new T.DataTexture(data,size,size)
  tile.name='Lake ripple spectrum'
  tile.wrapS=tile.wrapT=T.RepeatWrapping
  tile.generateMipmaps=true
  tile.minFilter=T.LinearMipmapLinearFilter
  tile.magFilter=T.LinearFilter
  tile.needsUpdate=true
  return tile
}

export function lake({wash,clouds,light,key,sky,clock,atmosphere,depthAt,mirror,shadowAt}){
  const material=new T.MeshBasicNodeMaterial({toneMapped:false,side:T.BackSide,fog:false,depthWrite:false})
  const tile=spectrum()
  const sample=(p,span,footprint)=>texture(tile,p.div(span)).level(footprint.mul(size/span).max(1).log2())
  // The mirror camera keeps a right-handed basis so terrain culling
  // remains unchanged. Undo its vertical inversion at the lookup.
  const reflected=uv=>texture(mirror,vec2(uv.x,uv.y.oneMinus()).clamp(.001,.999)).level(0)
  const pixel=uniform(.0006)
  material.onBeforeRender=(renderer,scene,camera)=>{
    pixel.value=2*Math.tan(camera.fov*Math.PI/360)/renderer.domElement.height
  }
  material.fragmentNode=Fn(()=>{
    const ray=positionWorld.sub(cameraPosition).normalize().toVar()
    const height=cameraPosition.y.max(1)
    const horizon=ray.y.mul(ray.y).sub(height.mul(2/6371000))
    const result=vec4(0,0,0,1).toVar()
    If(ray.y.lessThan(0).and(horizon.greaterThan(0)),()=>{
      const t=height.mul(2).div(horizon.sqrt().sub(ray.y)).toVar()
      const p=cameraPosition.xz.add(ray.xz.mul(t)).toVar()
      const depth=depthAt(p).max(0).toVar()
      const direct=shadowAt(p).mul(clouds.shadow(vec3(p.x,0,p.y))).mul(depth.smoothstep(0,1.2)).toVar()
      const down=ray.y.negate()
      const footprint=t.mul(pixel).div(down.max(.04).sqrt()).toVar()
      const gust=sample(p.add(clock.mul(vec2(-2.9,5.6))),2160,footprint).toVar()
      const warped=p.add(gust.rg.sub(.5).mul(11))
      const long=sample(warped.add(clock.mul(vec2(-1.78,-4.2))),478,footprint).toVar()
      const mid=sample(p.add(long.a.mul(3.5)).add(clock.mul(vec2(.71,-2.1))),119,footprint).toVar()
      const fine=sample(p.yx.add(clock.mul(vec2(-.78,-.27))),28,footprint).toVar()
      const wind=gust.a.mul(.70).add(long.a.mul(.45)).add(.38)
        .mul(depth.smoothstep(.25,5).mul(.32).add(.68)).toVar()
      const slope=long.rg.sub(.5).mul(.092).add(mid.rg.sub(.5).mul(.143))
        .add(fine.gr.sub(.5).mul(.173)).mul(wind).toVar()
      const state=wash.perturb(p,slope,footprint,mid,fine)
      const n=vec3(slope.x,1,slope.y).normalize().toVar()
      const bounce=ray.reflect(n).toVar()
      const incidence=ray.negate().dot(n).saturate()
      const fresnel=incidence.oneMinus().pow(4.72).mul(.887).add(.022)

      // Reproject the perturbed ray in the actual camera basis, including
      // bank. The shorter the path from the water to the reflected object,
      // the less that reflection moves. Keep trunks anchored to the shore.
      const flat=reflected(screenUV).toVar()
      const lever=t.div(flat.a.mul(100000).max(1)).oneMinus().saturate()
      const delta=bounce.mul(vec3(1,-1,1)).sub(ray)
      const perturb=cameraViewMatrix.mul(vec4(delta,0)).xyz.toVar()
      const forward=cameraViewMatrix.mul(vec4(ray,0)).z.negate()
      const focal=vec2(cameraProjectionMatrix.element(0).x,cameraProjectionMatrix.element(1).y)
      const offset=perturb.xy.mul(focal).mul(vec2(.5,-.5)).add(screenUV.sub(.5).mul(perturb.z))
        .div(forward.sub(perturb.z).max(.45)).mul(lever).mul(.44).clamp(-.095,.095).toVar()
      const rippled=reflected(screenUV.add(offset))
      const echo=reflected(screenUV.add(offset.mul(.56)))
      const image=rippled.mul(.67).add(echo.mul(.24)).add(flat.mul(.09)).toVar()
      const base=image.rgb.min(1.8)
      const reflectance=mix(base,clouds.reflection(bounce,base,1.72).min(1.8),image.a.smoothstep(.89,.99))

      // View through the lake to a gravel bed. Light warms the first few
      // metres, then red disappears first, leaving a deep blue-green core.
      const column=depth.mul(down.mul(-.38).add(1.38)).toVar()
      const shoal=column.mul(-.069).exp()
      const bed=column.mul(-.39).exp().mul(depth.smoothstep(-.18,.45))
      const gravel=sample(p,68,footprint).b.mul(.94).add(gust.b.mul(.6)).add(.24)
      const caustic=mid.b.add(fine.b).sub(1).abs().mul(-14).exp()
      const deep=vec3(.004,.042,.052).mul(gust.a.mul(.34).add(.83))
      const shallows=mix(deep,vec3(.021,.18,.142),shoal)
      const pebbles=vec3(.217,.19,.114).mul(gravel).mul(caustic.mul(direct).mul(.82).add(.88))
      const lighting=sky.mul(.43).add(key.mul(light.y.mul(.8).add(.26)).mul(direct))
      const water=mix(shallows,pebbles,bed).mul(lighting)

      // Integrate the small, unresolved slopes into the solar lobe. Wide
      // variations in wind speed keep calm stretches between glitter bands.
      const required=light.xz.sub(ray.xz).div(light.y.add(down).max(.04))
      const diff=required.sub(slope)
      const variance=footprint.smoothstep(.1,2.3).mul(.00156)
        .add(footprint.smoothstep(2,12).mul(.00124)).add(.00041)
        .mul(wind.mul(wind).add(.21)).toVar()
      const radius=diff.dot(diff).div(variance).toVar()
      const lobe=radius.negate().exp().add(radius.mul(-.135).exp().mul(.022)).div(variance)
      const sparkle=lobe.mul(float(.0036).add(down.oneMinus().pow(5).mul(.029)))
        .mul(direct).mul(direct)
      // The planar pass already includes haze along the reflected ray.
      const lit=atmosphere(water.add(key.mul(sparkle)),ray,t,0)
      const color=wash.shadeLake(p,slope,ray,mix(lit,reflectance,fresnel),lighting,state)
      result.assign(vec4(color,t.mul(.00001).saturate()))
    }).Else(()=>{
      result.assign(vec4(clouds.sky(ray),1))
    })
    return result
  })()
  return material
}
