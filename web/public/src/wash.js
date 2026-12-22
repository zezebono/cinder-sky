// The lake is rendered in absolute metres, apart from the cockpit pass.
// Deform its reflection slopes at the point of entry, then mix aerated water
// and surface foam into that same optical pass. No screen-space ring.
import * as T from 'three'
import {If,vec2,vec3,float,uniform,mix,texture} from 'three/tsl'

// The surface spectrum is directional. Use a separate periodic field for
// broken foam so the bubbles do not inherit the wave grid at short range.
function churnMap(){
  const n=128,field=new Float32Array(n*n*4)
  let seed=4181
  for(let cells=8;cells<=n;cells*=2){
    const grid=new Float32Array(cells*cells*4)
    for(let i=0;i<grid.length;i++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0
      grid[i]=(seed/2147483648-1)*.36*(8/cells)**.65
    }
    const {smoothstep,lerp}=T.MathUtils
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const u=x*cells/n,v=y*cells/n,i=u|0,j=v|0
      const dx=smoothstep(u-i,0,1),dy=smoothstep(v-j,0,1)
      const ix=(i+1)%cells,row=j*cells,line=(j+1)%cells*cells
      for(let c=0;c<4;c++){
        const a=lerp(grid[(row+i)*4+c],grid[(row+ix)*4+c],dx)
        const b=lerp(grid[(line+i)*4+c],grid[(line+ix)*4+c],dx)
        field[(y*n+x)*4+c]+=lerp(a,b,dy)
      }
    }
  }
  const data=Uint8ClampedArray.from(field,x=>127.5+x*255)
  const map=new T.DataTexture(new Uint8Array(data.buffer),n,n)
  map.name='Entrained air'
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.generateMipmaps=true
  map.minFilter=T.LinearMipmapLinearFilter
  map.magFilter=T.LinearFilter
  map.needsUpdate=true
  return map
}

const slot=()=>uniform(new T.Vector4(0,0,0,0))
export function createWash(){
  const churn=churnMap()
  const pool=slot(),direction=slot(),lamp=slot(),trail=slot(),chips=[slot(),slot(),slot()]
  let next=0
  function clear(){
    for(const u of [pool,lamp,...chips])u.value.w=0
    next=0
  }
  function step(dt){
    lamp.value.w*=Math.exp(-dt*15)
    if(lamp.value.w<.002)lamp.value.w=0
    for(const u of [pool,...chips]){
      const e=u.value
      if(e.w&& (e.z+=dt)>(u===pool?10:3.6))e.w=0
    }
  }
  function impact(p,vel,size){
    const speed=Math.max(.001,Math.hypot(vel.x,vel.z))
    if(size<.55){
      chips[next++%chips.length].value.set(p.x,p.z,0,size)
      return
    }
    pool.value.set(p.x,p.z,0,size)
    const glancing=speed/(speed+Math.abs(vel.y)+.01)
    direction.value.set(vel.x/speed,speed>.001?vel.z/speed:-1,glancing,Math.min(17,speed*.114))
  }
  function fire(p,vel,k){
    if(p.y<0||p.y>150)return
    lamp.value.set(p.x,p.z,p.y,k)
    const length=Math.max(1,Math.hypot(vel.x,vel.z))
    trail.value.set(-vel.x/length,-vel.z/length,Math.min(21,length*.122),-vel.y/length)
  }

  function perturb(p,slope,footprint,mid,fine){
    const foamAt=(pos,span)=>texture(churn,pos.div(span)).level(footprint.mul(128/span).max(1).log2()).toVar()
    const white=float(0).toVar(),shade=float(0).toVar(),deep=float(0).toVar()
    const a=pool,delta=p.sub(a.xy)
    If(a.w.greaterThan(0).and(delta.dot(delta).lessThan(14400)),()=>{
      const t=a.z
      const axis=direction.xy
      const along=delta.dot(axis)
      const across=delta.dot(vec2(axis.y.negate(),axis.x))
      const shift=t.mul(-2.1).exp().oneMinus().mul(direction.w)
      const length=direction.z.mul(1.24).add(.94)
      // A short trough opens first. The wake stretches ahead, breaks up
      // with the short ripples and loses its attached shape as it ages.
      const aspect=mix(length,1.03,t.smoothstep(.93,6.7))
      const offset=along.sub(shift.mul(.65)).div(aspect)
      const uv=vec2(across,offset).div(a.w.max(.1)).toVar()
      const advect=uv.add(mid.rg.sub(.5).mul(.58)).sub(vec2(t.mul(.63),t.mul(.28))).toVar()
      const coarse=foamAt(advect,43)
      const twisted=advect.add(coarse.rg.sub(.5).mul(3.2)).toVar()
      const roll=foamAt(vec2(twisted.x.add(twisted.y.mul(.46)),twisted.y.sub(twisted.x.mul(.46))).sub(t.mul(.18)),17)
      const speck=foamAt(twisted.add(roll.rg.sub(.5).mul(.81)).add(t.mul(.26)),5.2)
      const r=uv.length().max(.01).toVar()
      const growth=t.add(.066).sqrt().sub(.257)
      const radius=growth.mul(12.8).add(t.mul(1.3)).add(.45).toVar()
      const chop=coarse.b.sub(.5).mul(5).add(roll.r.sub(.5).mul(1.65)).add(fine.g.sub(.5).mul(.41))
      const warped=r.add(chop.mul(t.smoothstep(0,.46))).toVar()
      const d=warped.sub(radius).toVar()
      const ring=d.abs().mul(-.46).exp()
      const wake=warped.div(radius.mul(.72).add(1)).smoothstep(.26,1.37).oneMinus()
      const inside=d.smoothstep(-1,1).oneMinus().mul(wake)
      const unrest=t.smoothstep(1.8,9.8).oneMinus()
      const collapse=t.smoothstep(.31,1.85).mul(t.smoothstep(2,5).oneMinus())
      const radial=delta.sub(axis.mul(shift.mul(.65))).div(r.add(.65))
      // Outgoing crest and trailing shorter dispersive waves.
      const width=t.mul(.39).add(.87)
      const phase=d.div(width)
      const front=phase.sin().mul(phase.abs().mul(-.66).exp())
      const following=d.mul(.79).sub(t.mul(3.1)).sin().mul(inside).mul(.21)
      slope.addAssign(radial.mul(front.add(following)).mul(.34).mul(unrest))
      slope.addAssign(roll.rg.sub(.5).mul(inside).mul(unrest).mul(.43))
      const air=inside.mul(.69).add(ring.mul(.22))
      deep.assign(air.mul(unrest).mul(t.smoothstep(0,.41)))
      const turbulence=coarse.a.mul(.46).add(roll.b.mul(.62)).add(speck.r.mul(.44))
          .add(fine.r.mul(.12)).add(speck.a.mul(.22)).sub(.93)
      const streaks=across.abs().div(shift.mul(.36).add(1.6)).smoothstep(.24,1).oneMinus()
        .mul(along.smoothstep(-3,1)).mul(along.sub(shift).smoothstep(0,6).oneMinus())
      // Freshly aerated water rises in lobes, then clears from the centre
      // as the sheet collapses. Only the first bow crease is continuous.
      const well=warped.div(radius.add(.5)).smoothstep(.04,.52).oneMinus().mul(t.smoothstep(.72,2.88))
      const boil=inside.mul(.56).add(ring.mul(.31)).add(streaks.mul(.16))
        .add(inside.mul(collapse).mul(.078)).sub(well.mul(.32)).mul(unrest)
      const bubbles=boil.add(turbulence).smoothstep(.23,.77)
      const froth=bubbles.mul(boil.mul(2.17).saturate()).mul(speck.b.mul(.58).add(.48))
      const bow=r.smoothstep(.42,2.6).oneMinus().mul(t.smoothstep(.02,.28).oneMinus())
      white.assign(froth.mul(t.smoothstep(0,.095)).mul(unrest).max(bow))
      const shadow=uv.add(vec2(1.8,1.3)).length().div(radius.mul(.61).add(4))
      shade.assign(shadow.smoothstep(.16,1.24).oneMinus().mul(t.smoothstep(.03,.42))
        .mul(t.smoothstep(.97,3.5).oneMinus()).mul(.74))
    })
    for(const e of chips){
      const xy=p.sub(e.xy)
      If(e.w.greaterThan(0).and(xy.dot(xy).lessThan(400)),()=>{
        const r=xy.length().add(.01)
        const wave=r.sub(e.z.add(.02).sqrt().mul(5.2).mul(e.w.add(.38)))
        const k=wave.abs().mul(-1.6).exp().mul(e.z.smoothstep(.41,3.46).oneMinus())
        slope.addAssign(xy.div(r).mul(wave.mul(3.72).sin()).mul(k).mul(.24))
        white.addAssign(k.mul(fine.g).mul(.42))
      })
    }
    return {white,shade,deep}
  }
  // A virtual source below the water stretches between the two hottest
  // regions in the reflected ray. Wind breaks it into moving coruscations.
  function shadeLake(p,slope,ray,color,lighting,state){
    const rgb=color.toVar()
    const {white,shade,deep}=state
    If(lamp.w.greaterThan(.001),()=>{
      const down=ray.y.negate().max(.035)
      const h=lamp.z
      const projected=p.add(ray.xz.mul(h.div(down))).sub(lamp.xy)
      const spread=h.mul(.063).add(.9)
      const bend=projected.add(slope.mul(h.add(2)).mul(1.9).div(down.max(.25)))
      const tangent=trail.xy.add(ray.xz.mul(trail.w).div(down))
      const distance=bend.dot(tangent).div(tangent.dot(tangent).max(.01)).clamp(0,trail.z)
      const residual=bend.sub(tangent.mul(distance))
      const radius=residual.dot(residual).div(spread.mul(spread))
      const flash=radius.mul(-.42).exp().mul(.67).add(radius.mul(-.033).exp().mul(.15))
      const falloff=h.mul(.022).add(1).pow(-1.57).mul(h.smoothstep(90,150).oneMinus())
      const glint=flash.mul(lamp.w).mul(falloff).mul(down.mul(-.41).add(1))
      rgb.addAssign(vec3(1.8,.41,.062).mul(glint))
    })
    const foamLight=lighting.mul(.61).add(vec3(.21,.26,.29))
    const foam=foamLight.mul(vec3(.86,.95,1.02))
    const sea=mix(rgb,vec3(.054,.228,.227).mul(foamLight),deep.mul(.9))
    return mix(sea,foam,white.saturate()).mul(shade.oneMinus())
  }
  return {impact,fire,step,clear,perturb,shadeLake}
}
