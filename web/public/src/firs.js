// A moving set of world-space stands. The same roots drive the visible
// crowns, their lake reflections and the sun/contact shadows on the ground.
import * as T from 'three'
import {Fn,Discard,vec2,vec3,vec4,mix,texture,attribute,positionGeometry,
        positionWorld,cameraPosition} from 'three/tsl'

function noise(seed){
  return ()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296
}

// Paint a tiny z-buffer of actual branch whorls once. Each occupied pixel
// carries its view-relative normal, needle brightness and coverage. The
// branches can catch sunlight from either side even as the camera banks.
function crowns(){
  const random=noise(35052),pixels=new Uint8ClampedArray(1024*256*4)
  const depth=new Float32Array(128*256)
  for(let tree=0;tree<8;++tree){
    depth.fill(-100)
    const lean=random()*10-5
    function spray(x,y,z,r,nx,ny,light){
      const rx=r,ry=r*.73
      for(let b=Math.ceil(y-ry);b<=y+ry;b++){
        if(b<1||b>=255)continue
        const dy=(b-y)/ry
        for(let a=Math.ceil(x-rx);a<=x+rx;a++){
          if(a<1||a>=127)continue
          const dx=(a-x)/rx,t=1-dx*dx-dy*dy
          if(t<random()*.26-.13)continue
          const d=z+r*Math.sqrt(Math.max(0,t)),i=b*128+a
          if(d<=depth[i])continue
          depth[i]=d
          const j=4*(b*1024+tree*128+a)
          pixels[j]=128+nx*73+dx*52
          pixels[j+1]=128+ny*76+dy*69
          pixels[j+2]=light*(162+random()*86)
          pixels[j+3]=255
        }
      }
    }
    for(let y=1;y<253;++y) spray(64+lean*y/250,y,0,2.4-.006*y,.03,.07,.42)
    const low=24+random()*50,spread=36+random()*15
    for(let y=low;y<244;y+=5+random()*6){
      const scale=(246-y)/(246-low),phase=random()*6.28
      const radius=spread*Math.pow(scale,.77)*(.76+random()*.29)
      for(let j=0;j<6;++j){
        if(random()<.18*scale)continue
        const angle=j*1.047+phase+random()*.57
        const dx=Math.cos(angle),dz=Math.sin(angle)
        const length=radius*(.53+.65*random()),fall=length*(random()*.34+.24)
        const tone=.69+random()*.29
        for(let i=0;i<=length;i+=1.45){
          const v=i/length
          const x=64+lean*y/250+dx*i,z=dz*i
          const h=y-v*fall+(1.4-scale)*v*v*7
          const size=(2.1+5.7*scale)*(1-.61*v)
          const lit=tone*(.65+v*.5)
          spray(x,h,z,size,dx,.38,lit)
          for(let side=-1;side<=1;side+=2){
            const spur=size*(1.37*random()+.36)
            spray(x+side*dz*spur,h+random()*size,z-side*dx*spur,
              size*(.3+random()*.47),.61*dx+.39*side*dz,.56,lit*1.11)
            spray(x+side*dz*spur*1.34,h+size*(random()*1.7-.38),z-side*dx*spur*1.28,
              size*.31,.5*dx+.5*side*dz,.65,lit*1.21)
          }
        }
      }
    }
  }
  const atlas=new T.DataTexture(new Uint8Array(pixels.buffer),1024,256)
  atlas.generateMipmaps=true
  atlas.minFilter=T.LinearMipmapLinearFilter
  atlas.magFilter=T.LinearFilter
  atlas.needsUpdate=true
  return atlas
}

const size=512,steps=58,ring=16
const wrap=n=>(n%ring+ring)%ring

// Stamps are prepared only when the light moves. The red clipmap scrolls
// in whole tiles, including the shadows of trees just outside each tile.
function cast(light){
  const slope=Math.max(.23,light.y)
  return Array.from({length:10},(_,i)=>{
    const height=4+i*1.56
    const x=-height*light.x/slope,z=-height*light.z/slope
    const width=.21*height,span=Math.ceil(Math.max(Math.abs(x),Math.abs(z))+width)
    const stamp=[]
    let lo=0,hi=0,top=0,bottom=0
    for(let v=-span;v<=span;v++)for(let u=-span;u<=span;u++){
      const s=Math.min(.98,Math.max(.2,(u*x+v*z)/(x*x+z*z+.001)))
      const d=Math.hypot(u-s*x,v-s*z)
      const reach=width*(1.18-.93*s)
      const shade=Math.max(1-d/(reach+.63),.87-Math.hypot(u,v)/(width+.7))
      if(shade>0){
        stamp.push(u+v*2048,Math.min(255,shade*394))
        lo=Math.min(lo,u);hi=Math.max(hi,u)
        top=Math.min(top,v);bottom=Math.max(bottom,v)
      }
    }
    return {list:new Int32Array(stamp),lo,hi,top,bottom}
  })
}

export function firs({scene,site,ground,light,key,sky,clouds,atmosphere,bend,forestAt,visibility}){
  const atlas=crowns(),mask=new Uint8Array(2048*2048)
  const shade=new T.DataTexture(mask,2048,2048,T.RedFormat)
  shade.wrapS=shade.wrapT=T.RepeatWrapping
  shade.generateMipmaps=true
  shade.minFilter=T.LinearMipmapLinearFilter
  shade.magFilter=T.LinearFilter
  const occlusion=p=>texture(shade,p.div(4096)).r.mul(
    p.sub(cameraPosition.xz).length().smoothstep(1230,1720).oneMinus())

  const leaves=new T.MeshBasicNodeMaterial({toneMapped:false,fog:false,side:T.DoubleSide})
  const root=attribute('firRoot','vec4')
  const right=dir=>vec2(dir.y.negate(),dir.x)
  leaves.positionNode=Fn(()=>{
    const delta=root.xyz.sub(cameraPosition)
    const axis=delta.xz.div(delta.xz.length().max(.01))
    const range=delta.length()
    // Keep a sparse fringe of treetops against distant shorelines.
    // Stagger the fade by tree, so a uniform boundary never sweeps past.
    const delay=root.w.mul(8.272).fract()
    const reach=delay.mul(delay).mul(1550)
    const crushed=site.clearing(root.xz).toVar()
    // Ease nearby billboard crowns below the lens, including on a steep approach.
    const near=delta.xz.length().smoothstep(4,19)
    const room=mix(near,1,delta.y.abs().smoothstep(22,41))
    const h=root.w.mul(range.sub(reach).smoothstep(1590,2180).oneMinus()).mul(crushed.mul(-.85).add(1)).mul(room)
    const width=h.mul(root.w.mul(9.27).fract().mul(.11).add(.442))
    // At steep angles let each crown spread across its footprint rather
    // than becoming a thin line when the camera flies over the trunk.
    const top=delta.y.div(range.max(1)).pow2()
    const outward=root.xz.sub(site.origin.xy)
    const fallen=outward.div(outward.length().max(.1)).mul(crushed).mul(root.w.mul(.5)).mul(positionGeometry.y)
    const xz=root.xz.add(fallen).add(right(axis).mul(positionGeometry.x.mul(width)))
      .add(axis.mul(top.mul(width).mul(positionGeometry.y.sub(.44))))
    return vec3(xz.x,root.y.sub(bend(delta.xz)).add(positionGeometry.y.mul(h)),xz.y)
  })()
  leaves.fragmentNode=Fn(()=>{
    const variant=root.w.mul(1.176).fract().mul(8).floor()
    const tile=vec2(positionGeometry.x.add(.5).add(variant).div(8),positionGeometry.y)
    const sample=texture(atlas,tile).toVar()
    Discard(sample.a.lessThan(.345))
    const leaf=sample.rgb.div(sample.a.max(.1)).toVar()
    const delta=positionWorld.sub(cameraPosition),range=delta.length().toVar()
    const axis=root.xz.sub(cameraPosition.xz).normalize()
    const n=leaf.rg.mul(2).sub(1)
    const nz=n.dot(n).oneMinus().saturate().sqrt()
    const lit=light.xz.dot(right(axis)).mul(n.x).add(light.y.mul(n.y))
      .sub(light.xz.dot(axis).mul(nz)).saturate()
    const through=light.xz.dot(axis).saturate().pow(3).mul(nz.oneMinus())
    const sun=key.mul(visibility(root.xz)).mul(clouds.shadow(positionWorld))
    const tip=positionGeometry.y
    const direct=lit.mul(1.5).add(through.mul(tip).mul(1.15))
    const ambient=sky.mul(tip.mul(.35).add(.22)).mul(n.y.mul(.27).add(.92))
    const tint=root.w.mul(3.173).fract().mul(.72).add(tip.mul(.28))
    const albedo=mix(vec3(.022,.045,.026),vec3(.068,.093,.031),tint)
      .mul(leaf.b.mul(1.48)).mul(tip.mul(.6).add(.62))
    const rgb=albedo.mul(ambient.add(sun.mul(direct)))
    return vec4(atmosphere(rgb,delta.normalize(),range,positionWorld.y),range.mul(.00001).saturate())
  })()

  const plots=[]
  function plot(i,j){
    const index=wrap(i)+ring*wrap(j)
    if(!plots[index]){
      const geometry=new T.InstancedBufferGeometry()
      geometry.setAttribute('position',new T.Float32BufferAttribute([-.5,0,0,.5,0,0,.5,1,0,-.5,1,0],3))
      geometry.setIndex([0,1,2,0,2,3])
      geometry.setAttribute('firRoot',new T.InstancedBufferAttribute(new Float32Array(steps*steps*4),4))
      geometry.boundingSphere=new T.Sphere()
      const mesh=new T.Mesh(geometry,leaves)
      mesh.name='Fir stand'
      mesh.renderOrder=1
      scene.add(mesh)
      plots[index]=mesh
    }
    return plots[index]
  }
  const {smoothstep}=T.MathUtils
  function plant(i,j){
    const tree=plot(i,j),data=tree.userData
    if(data.i===i&&data.j===j)return
    data.i=i;data.j=j
    const buffer=tree.geometry.attributes.firRoot
    const rng=noise(Math.imul(i,73856093)^Math.imul(j,19349663)^31983)
    let count=0,low=Infinity,high=-Infinity
    for(let b=0;b<steps;b++)for(let a=0;a<steps;a++){
      const x=(i+(a+rng())/steps)*size,z=(j+(b+rng())/steps)*size
      const y=ground(x,z)
      if(y<.75)continue
      const density=forestAt(x,z)*smoothstep(y,.75,4.5)
      if(density<=rng())continue
      const height=(12+17*rng()+5*rng())*(.74+density*.26)
      buffer.setXYZW(count++,x,y-2,z,height)
      low=Math.min(low,y);high=Math.max(high,y)
    }
    tree.geometry.instanceCount=count
    tree.visible=!!count
    if(!count)return
    buffer.needsUpdate=true
    const sphere=tree.geometry.boundingSphere
    sphere.center.set((i+.5)*size,(low+high)*.5+15,(j+.5)*size)
    sphere.radius=Math.hypot(size*.71+20,(high-low)*.5+25)
  }

  function cover(i,j,stamps){
    const x0=i*256,z0=j*256,x1=x0+255,z1=z0+255
    const base=(x0&2047)+(z0&2047)*2048,max=stamps[9]
    for(let row=base;row<base+256*2048;row+=2048)mask.fill(0,row,row+256)
    for(let b=j-1;b<=j+1;b++)for(let a=i-1;a<=i+1;a++){
      const geo=plot(a,b).geometry,roots=geo.attributes.firRoot.array
      for(let k=0;k<geo.instanceCount*4;k+=4){
        const x=Math.floor(roots[k]*.5),z=Math.floor(roots[k+2]*.5)
        if(x<x0-max.hi||x>x1-max.lo||z<z0-max.bottom||z>z1-max.top)continue
        const {list}=stamps[Math.min(9,Math.round((roots[k+3]-8)/3.12))]
        const center=(x-x0)+(z-z0)*2048
        for(let l=0;l<list.length;l+=2){
          const uv=center+list[l]
          // Only 8 bits of x and 8 bits of z fit in this tile.
          if(uv&~(255*2048+255))continue
          const q=base+uv
          mask[q]=Math.max(mask[q],list[l+1])
        }
      }
    }
  }
  let cx,cz,stamps
  const last=new T.Vector3()
  function update(x,z){
    const nx=Math.round(x/size),nz=Math.round(z/size)
    const changed=!stamps||last.distanceToSquared(light.value)>1e-6
    if(!changed&&cx===nx&&cz===nz)return
    if(changed){
      last.copy(light.value)
      stamps=cast(last)
    }
    for(let j=nz-ring/2;j<nz+ring/2;++j)for(let i=nx-ring/2;i<nx+ring/2;++i)plant(i,j)
    for(let j=nz-4;j<nz+4;++j)for(let i=nx-4;i<nx+4;++i){
      if(changed||i<cx-4||i>=cx+4||j<cz-4||j>=cz+4)cover(i,j,stamps)
    }
    shade.needsUpdate=true
    cx=nx;cz=nz
  }
  return {update,occlusion}
}
