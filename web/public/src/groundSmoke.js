// The hot part of the column is a depth-sorted set of drifting volumes.
// Small and distant wisps stay in the existing inexpensive sprite batch.
import * as T from 'three'
import {fixedFlow,visibleMetres,metalGap} from './groundFire.js'

const capacity=40
const {smoothstep:fade}=T.MathUtils

function smokeMaterial(sun,terrainDepth){
  const {Fn,Loop,attribute,cameraPosition,positionGeometry,vec3,vec4,float,mix}=T.TSL
  const m=new T.MeshBasicNodeMaterial({name:'Soot in sunlight',transparent:true,
    depthWrite:false,toneMapped:false,fog:false})
  const bound=attribute('sootBound','vec4'),state=attribute('sootState','vec4')
  const first=attribute('sootA','vec4'),last=attribute('sootB','vec4')
  m.positionNode=bound.xyz.add(positionGeometry.mul(bound.w))
  m.fragmentNode=Fn(()=>{
    const age=state.x,seed=state.y,opacity=state.z,heat=state.w
    const dir=bound.xyz.sub(cameraPosition).add(positionGeometry.mul(bound.w)).normalize().toVar()
    // Intersect the sphere inside each box, clipping the far end of the
    // chord to metal, rocks and trees before integrating optical depth.
    const mid=positionGeometry.dot(dir).negate().toVar()
    const half=mid.mul(mid).add(1).sub(positionGeometry.dot(positionGeometry)).max(0).sqrt()
    const begin=mid.sub(half).max(0).toVar()
    const end=mid.add(half).min(visibleMetres(terrainDepth).div(bound.w))
    const slices=7
    const step=end.sub(begin).max(0).div(slices).toVar()
    const energy=vec3(0).toVar(),trans=float(1).toVar()
    const offset=vec3(seed,age.mul(-.091),seed.mul(.57))
    Loop(slices,({i})=>{
      const p=positionGeometry.add(dir.mul(begin.add(step.mul(float(i).add(.5))))).toVar()
      const q=p.mul(.197).add(offset)
      const roll=fixedFlow(q)
      const curl=fixedFlow(q.zxy.mul(2.31).add(roll.xyz.mul(.13)).sub(age.mul(.044)))
      const fine=fixedFlow(q.yzx.mul(6.07).add(curl.wxy.mul(.113)).add(roll.zxy.mul(.21)))
      const edge=p.add(roll.yzx.mul(.32)).add(curl.xyz.mul(.121)).add(fine.xyz.mul(.045)).toVar()
      const clouds=roll.w.mul(.28).add(curl.w.mul(.20)).add(fine.z.mul(.12))
      const d=edge.length().sub(clouds).toVar()
      const mass=d.smoothstep(.39,.82).oneMinus().mul(p.length().smoothstep(.72,1).oneMinus())
        .mul(clouds.mul(1.53).add(.85).max(0))
      const gap=metalGap(p.mul(bound.w),first,last.xyz)
      const open=mix(1,gap.smoothstep(.015,.39),last.w)
      const alpha=mass.mul(open).mul(step).mul(opacity).mul(-2.82).exp().oneMinus().toVar()
      // Skylight wraps the cap. Toward the light, the remaining soot
      // between this sample and the edge of the billow casts a soft shadow.
      const face=edge.dot(sun.xyz).add(curl.x.mul(.4)).add(fine.y.mul(.24))
      const cover=face.mul(face).add(.57).sub(d.mul(d)).max(0).sqrt().sub(face).max(0)
      const lit=cover.mul(-3.7).exp().mul(sun.w)
      const tint=vec3(.006,.005,.005).add(vec3(.255,.24,.216).mul(lit))
        .add(vec3(.022,.026,.031).mul(p.y.add(roll.x).mul(.56).add(.54).saturate()))
      const fire=heat.mul(p.y.mul(-.72).add(.49).saturate()).mul(curl.w.add(.82).max(0))
      const light=mix(tint,vec3(.108,.116,.122),age.smoothstep(2,6.4))
        .add(vec3(.49,.10,.021).mul(fire))
      energy.addAssign(light.mul(trans).mul(alpha))
      trans.mulAssign(alpha.oneMinus())
    })
    const a=trans.oneMinus()
    return vec4(energy.div(a.max(.001)),a)
  })()
  return m
}

export function createGroundSmoke(scene,terrainDepth){
  if(!T.TSL)return null
  const sun=scene.children.find(m=>m.isDirectionalLight)
  const direction=T.TSL.uniform(new T.Vector4(.6,.8,0,.75))
  const geometry=new T.InstancedBufferGeometry().copy(new T.BoxGeometry(2,2,2))
  function buffer(name){
    const a=new T.InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(T.DynamicDrawUsage)
    geometry.setAttribute(name,a)
    return a
  }
  const bound=buffer('sootBound'),state=buffer('sootState')
  const first=buffer('sootA'),last=buffer('sootB')
  const mesh=new T.Mesh(geometry,smokeMaterial(direction,terrainDepth))
  mesh.name='Ash • rolling smoke'
  mesh.frustumCulled=mesh.visible=false
  mesh.renderOrder=1.75
  geometry.instanceCount=0
  scene.add(mesh)
  let used=0
  function add(q,radius,opacity){
    if(used>=capacity||q.age>=4.7||q.depth>325||q.depth<radius*1.5)return
    const scale=radius*(.98+.16*q.strength)
    const strength=opacity*fade(q.age,.17,.54)*(1-fade(q.age,2.63,4.7))*
      (1-fade(q.depth,216,325))*fade(q.depth,scale*1.44,scale*2.9)
    if(strength<.012)return
    const p=q.local
    bound.setXYZW(used,p.x,p.y,p.z,scale)
    state.setXYZW(used,q.age,q.phase,strength,q.heat*(1-fade(q.age,.18,.86)))
    // Young soot wraps around the source. Older billows drift independently.
    if(q.obstacle&&q.age<1.3){
      const {a,b,radius}=q.obstacle
      first.setXYZW(used,a.x-q.p.x,a.y-q.p.y,a.z-q.p.z,radius)
      last.setXYZW(used,b.x-q.p.x,b.y-q.p.y,b.z-q.p.z,1-fade(q.age,.52,1.3))
    }else last.setXYZW(used,0,0,0,0)
    used++
  }
  function finish(){
    mesh.visible=used>0
    geometry.instanceCount=used
    if(used){
      if(sun){
        const p=sun.position,l=Math.max(.001,p.length())
        direction.value.set(p.x/l,p.y/l,p.z/l,Math.min(1,sun.intensity*.29))
      }
      bound.needsUpdate=state.needsUpdate=true
      first.needsUpdate=last.needsUpdate=true
    }
    used=0
  }
  return {add,finish,available:()=>used<capacity}
}
