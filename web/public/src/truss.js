// A reduced-order crush model in world metres. Four rails along each
// section, hoop bracing across each rib, shear diagonals between ribs.
// The dimensions describe the render models. Stiffness, mass ratios and
// plastic strain limits are game material parameters, not aircraft data.
import * as T from 'three'
import {strainField} from './fractureField.js'
const {clamp}=T.MathUtils
const v=(...a)=>new T.Vector3(...a)
const step=1/240

// Rows are [station, left, right, bottom, top] in section coordinates.
// Varying section widths let a narrow nose or wing tip yield locally.
export function profile(name,su){
  const side=name.endsWith('L')?-1:1
  const w=su?2.86:2.49,t=su?4.74:4.32
  const span=su?7.39:6.85,fin=su?2.18:3.04
  const y=su?-.1:0
  const map=(axis,mass,rows,parent=null,tough=1)=>({axis,mass,rows,parent,tough})
  const id=name.slice(-1)
  if(name==='body')return map('z',42,[
    [-3.8,-1.68,1.68,-.7,.69],[-2.05,-w,w,-.8,.73],[0,-w,w,-.99,.85],
    [2.28,-w,w,-.81,.77],[4.39,-w,w,-.68,.65]])
  if(name==='bow')return map('z',15,[
    [su?-10.55:-9.76,-.21,.21,-.19,.19],[-8.24,-.67,.67,-.42,.46],
    [-6.65,-.87,.87,-.56,su?1.25:1.13],[-5.32,-1.24,1.24,-.63,su?1.01:1.51],
    [-3.8,-1.68,1.68,-.7,.69]],'body',2.6)
  if(name.startsWith('rear'))return map('z',10,[
    [4.39,0,w*side,-.68,.65],[5.87,.29*side,w*.93*side,-.74,.72],
    [su?8.36:7.54,.32*side,w*.88*side,-.55,.5]],'body',1.62)
  if(name.startsWith('fin'))return map('y',1.4,[
    [.61,1.75*side,2.07*side,3.92,6.79],
    [fin*.64,2.16*side,2.46*side,4.91,7.03],
    [fin,2.82*side,3.09*side,5.91,7.21]],'rear'+id,.81)
  const flat=(mass,rows,parent,tough)=>map('x',mass,rows.map(([x,a,b,r])=>[x*side,y-r,y+r,a,b]),parent,tough)
  if(name.startsWith('wing'))return flat(5.5,[[w,su?-1.85:-.88,5.32,.24],
    [(w+t)/2,.02,5.14,.21],[t,.9,4.81,.16]],'body',1.24)
  if(name.startsWith('tip'))return flat(2.5,[[t,.9,4.81,.16],
    [(span+t)/2,1.94,4.58,.127],[span,3.11,4.51,.093]],'wing'+id,.92)
  if(name.startsWith('flap'))return flat(.45,[[t+.28,4.1,5.27,.069],
    [span-.41,3.97,4.54,.06]],'tip'+id,.65)
  if(name.startsWith('tail'))return flat(2.22,[[su?2.53:1.58,5.16,7.18,.16],
    [su?3.65:3.1,5.88,8.15,.13],[su?5.15:4.37,6.9,su?8:9.07,.09]],'rear'+id,.79)
}

function ring(spec,row){
  const [d,a,b,c,e]=row
  const pos=(u,w)=>spec.axis==='x'?v(d,u,w):spec.axis==='y'?v(u,d,w):v(u,w,d)
  return [pos(a,c),pos(b,c),pos(a,e),pos(b,e)]
}

// The falling shell can arrive with the outer part of a spar missing.
// End this truss at the surviving skin, including a new interpolated end
// rib, so the missing span contributes neither mass nor terrain contacts.
function shorten(spec,box){
  if(!box||box.isEmpty())return
  const {axis,rows}=spec
  const start=rows[0][0],span=rows.at(-1)[0]-start
  const a=(box.min[axis]-start)/span,b=(box.max[axis]-start)/span
  const lo=clamp(Math.min(a,b),0,.96),hi=clamp(Math.max(a,b),lo+.04,1)
  if(lo===0&&hi===1)return
  const fractions=rows.map(row=>(row[0]-start)/span)
  function rib(t){
    const j=Math.max(1,fractions.findIndex(f=>f>=t))
    const u=(t-fractions[j-1])/(fractions[j]-fractions[j-1])
    return rows[j-1].map((x,k)=>x+(rows[j][k]-x)*u)
  }
  spec.rows=[rib(lo),...rows.filter((_,j)=>fractions[j]>lo+.024&&fractions[j]<hi-.024),rib(hi)]
  spec.mass*=hi-lo
}

export function survivingProfile(name,jet,bounds){
  const spec=profile(name,jet)
  if(spec)shorten(spec,bounds)
  return spec
}

const diff=v(),edge=v(),lift=v(),axis=v()
const basis=new T.Matrix4()
function attitude(section,q){
  const r=section.baseRibs??section.ribs
  if(!r.length)return
  const first=r[0],last=r.at(-1)
  const x=axis.set(0,0,0),y=lift.set(0,0,0),z=edge.set(0,0,0)
  for(let i=0;i<4;i++)z.add(last[i].p).sub(first[i].p)
  for(const loop of r)x.add(loop[1].p).sub(loop[0].p).add(loop[3].p).sub(loop[2].p)
  // With just one rib left, the second transverse edge still supplies
  // the missing axis. Removed ribs must not steer a surviving fragment.
  if(r.length===1){
    y.subVectors(first[2].p,first[0].p).add(first[3].p).sub(first[1].p)
    z.crossVectors(x,y)
    if(section.spec.axis==='x')z.multiplyScalar(Math.sign(section.spec.rows[0][0]))
    if(section.spec.axis==='y')z.multiplyScalar(-Math.sign(section.spec.rows[0][1]))
    if(section.name==='rearL')z.negate()
  }
  if(section.spec.axis==='x'){
    y.copy(x)
    x.copy(z).multiplyScalar(Math.sign(section.spec.rows[0][0]))
    z.crossVectors(x,y)
  }else if(section.spec.axis==='y'){
    x.multiplyScalar(Math.sign(section.spec.rows[0][1]))
    y.copy(z)
    z.crossVectors(x,y)
  }else if(section.name==='rearL')x.negate()
  y.crossVectors(z,x)
  if(y.lengthSq()<1e-9||z.lengthSq()<1e-9)return
  y.normalize();z.normalize();x.crossVectors(y,z)
  q.setFromRotationMatrix(basis.makeBasis(x,y,z)).normalize()
}

// One constraint solve per distance, compliant XPBD with a multiplier
// accumulated only inside the fixed substep. Capture trial strain before
// convergence so that a stiff member still has a measurable yield load.
function constrain(b){
  const {a,c}=b
  const x=c.p.x-a.p.x,y=c.p.y-a.p.y,z=c.p.z-a.p.z
  const length=Math.sqrt(x*x+y*y+z*z)
  if(length<1e-7)return
  const error=length-b.rest
  if(Math.abs(error)>Math.abs(b.trial))b.trial=error
  const force=(error-b.compliance*b.lambda)/(a.inv+c.inv+b.compliance)
  b.lambda+=force
  const m=force/length,ia=a.inv*m,ic=c.inv*m
  a.p.x+=x*ia;a.p.y+=y*ia;a.p.z+=z*ia
  c.p.x-=x*ic;c.p.y-=y*ic;c.p.z-=z*ic
}

// Return mapping beyond the elastic range. Work hardening and a shorter
// compressive limit keep a crushed cell from inverting on rebound.
function plastic(b,report,tick){
  const strain=b.trial/b.length
  const yieldLimit=b.yieldLimit+.085*b.work
  const flow=Math.abs(strain)-yieldLimit
  if(flow<=0)return
  const extension=strain>0
  const creep=Math.min(.16,flow*(extension?.20:.38+Math.min(.31,flow*1.8)))
  const next=clamp(b.rest+(extension?1:-1)*creep*b.length,b.length*b.min,b.length*1.19)
  const work=Math.abs(next-b.rest)
  if(!work)return
  b.yielded=tick
  b.rest=next
  b.work+=work/b.length
  const section=b.owner
  section.work+=work
  report.plastic+=work
  report.byPart[section.name]+=work
  report.peak=Math.max(report.peak,Math.abs(next/b.length-1))
  b.a.dent+=work
  b.c.dent+=work
  if(!b.joint){
    // A local plastic-work measure normalised by the yield force.
    b.energy+=work*(.41+Math.min(.6,Math.abs(strain)))*(extension?1.26:.83)
    return
  }
  // Rivets carry transverse shear through the diagonals. Pure shortening
  // packs the joint but contributes little to tensile rupture.
  b.damage+=(extension?1:.28)*Math.min(.36,flow)*step*1080/section.spec.tough
  if(b.damage>=1){
    b.live=false
    section.failed++
  }
}

function particle(p,mass,item,section){
  const {h,inbound}=item
  const arm=p.clone().applyQuaternion(h.quaternion)
  const at=arm.clone().add(h.position)
  return {rest:p,p:at,old:at.clone(),velocity:h.spin.clone().cross(arm).add(inbound),
    inv:1/mass,mass,section,dent:0,n:v(),floor:0,contact:false}
}
function frame(section,h,cluster=section.nodes){
  h.position.set(0,0,0);h.velocity.set(0,0,0);h.spin.set(0,0,0)
  let total=0
  for(const el of cluster){
    h.position.addScaledVector(el.p,el.mass)
    h.velocity.addScaledVector(el.velocity,el.mass)
    total+=el.mass
  }
  h.position.multiplyScalar(1/total);h.velocity.multiplyScalar(1/total)
  attitude(section,h.quaternion)
  let inertia=0
  for(const el of cluster){
    diff.subVectors(el.p,h.position)
    inertia+=diff.lengthSq()*el.mass
    h.spin.addScaledVector(edge.crossVectors(diff,axis.subVectors(el.velocity,h.velocity)),el.mass)
  }
  h.spin.multiplyScalar(1.42/Math.max(.001,inertia)).clampLength(0,12)
}

export function structure(item,ground){
  const {links,contact}=item
  const members=[],nodes=[],sections=new Map()
  const report={panel:contact.panel,point:contact.point.clone(),normal:contact.normal.clone(),
    speed:Math.max(0,-contact.normal.dot(contact.velocity)),nodes:0,beams:0,
    plastic:0,peak:0,cuts:[],tears:[],byPart:{},hits:0}
  function beam(owner,a,c,kind){
    const length=a.rest.distanceTo(c.rest)
    if(length<.035)return
    const joint=kind==='join',hoop=kind==='rib'
    const factor=hoop?.21:joint?.84:owner.name==='bow'?1.3:.73
    // dt is fixed. Scale compliance by reduced mass and bar length.
    const compliance=factor*(a.inv+c.inv)*clamp(length,.45,3.5)
    const yieldLimit=(hoop?.055:joint?.033:.026)*(owner.name==='body'?1.36:1)
    const b={a,c,owner,length,rest:length,compliance,yieldLimit,lambda:0,trial:0,
      work:0,min:hoop?.61:joint?.31:.34,damage:0,energy:0,live:true,joint,hoop}
    members.push(b)
    if(joint)owner.joints.push(b)
  }
  for(const [name,link] of links){
    const spec=survivingProfile(name,item.jet,link.airBounds)
    if(!spec)continue
    const s={name,link,spec,nodes:[],ribs:[],joints:[],failed:0,work:0,free:false,sliced:!!link.airBounds}
    report.byPart[name]=0
    sections.set(name,s)
    const mass=spec.mass/(4*spec.rows.length)
    for(const row of spec.rows){
      const rib=ring(spec,row).map(p=>{
        // Inherit a partially bent attachment from the airborne damage
        // simulation. It begins the crush solve in its current rest pose.
        if(link.node&&link.part)p.sub(link.part.position).applyQuaternion(link.node.quaternion).add(link.node.position)
        return particle(p,mass,item,s)
      })
      s.nodes.push(...rib);nodes.push(...rib)
      for(let i=0;i<4;i++)for(let j=i+1;j<4;j++)beam(s,rib[i],rib[j],'rib')
      const prev=s.ribs.at(-1)
      if(prev)for(let i=0;i<4;i++)for(let j=0;j<4;j++)beam(s,prev[i],rib[j],'spar')
      s.ribs.push(rib)
    }
  }
  for(const s of sections.values()){
    if(!s.spec.parent)continue
    s.parent=sections.get(s.spec.parent)??sections.get('body')
    const support=s.parent.nodes
    // A mount is a set of independent fasteners, not a rotation axis.
    // Include an adjacent rib to transmit a bending moment at the seam.
    const base=s.name==='bow'?s.ribs.at(-1):s.ribs[0]
    for(const row of s.ribs){
      if(row!==base&&s.ribs.length>2&&row!==s.ribs[1]&&s.name!=='bow')continue
      if(s.name==='bow'&&row!==base&&row!==s.ribs.at(-2))continue
      const limit=row===base?4:1
      for(const a of row){
        const near=support.filter(b=>a.rest.distanceToSquared(b.rest)>.002)
        near.sort((b,c)=>a.rest.distanceToSquared(b.rest)-a.rest.distanceToSquared(c.rest))
        for(const b of near.slice(0,limit))beam(s,a,b,'join')
      }
    }
  }
  // Insert the actual swept mesh contact into its surrounding cell. This
  // preserves the lever arm of a hit between two spars, even at a wingtip.
  const touched=sections.get(contact.panel)??sections.get('body')
  const patch=particle(contact.local.clone(),touched.nodes[0].mass*.85,item,touched)
  patch.p.copy(contact.point)
  const nearby=touched.nodes.slice().sort((a,b)=>a.rest.distanceToSquared(patch.rest)-b.rest.distanceToSquared(patch.rest))
  for(const b of nearby.slice(0,7))beam(touched,patch,b,'spar')
  nodes.push(patch)
  report.nodes=nodes.length;report.beams=members.length
  const candidate=strainField(sections,members,patch,contact.normal,item)
  const main=sections.get('body')
  const drag=v(),before=v()
  let tick=0,carry=0,plough=0,checked=0
  const skid=v(),support=v(),mean=v()
  // Integrate the remaining airframe, not the ejected rigid debris.
  function solve(){
    let contacts=0
    for(const el of nodes){
      if(el.section.free||el.gone)continue
      const {p,old,velocity:u,n}=el
      old.copy(p)
      u.y-=9.81*step
      p.addScaledVector(u,step)
      const {x,z}=p
      const y=Math.max(0,ground(x,z))
      el.floor=y+.03
      el.contact=false
      if(p.y>y+1.6){n.set(0,1,0);el.plane=el.floor;continue}
      n.set(ground(x-.65,z)-ground(x+.65,z),1.3,ground(x,z-.65)-ground(x,z+.65)).normalize()

      el.plane=x*n.x+el.floor*n.y+z*n.z
      if(p.y<el.floor){
        const penetration=(el.floor-p.y)*n.y
        // A sliding contact spends the normal impulse budget on friction.
        drag.copy(u).projectOnPlane(n)
        const friction=Math.min(step,.65*penetration/Math.max(.001,drag.length()))
        p.addScaledVector(n,penetration).addScaledVector(drag,-friction)
        el.contact=true
      }
    }
    for(const b of members)b.trial=b.lambda=0
    for(let pass=0;pass<4;pass++){
      const reverse=(tick+pass)&1
      for(let i=0;i<members.length;i++){
        const b=members[reverse?members.length-1-i:i]
        if(b.live)constrain(b)
      }
      for(const el of nodes){
        if(el.section.free||el.gone)continue
        const {p,n}=el
        const depth=el.plane-p.dot(n)
        if(depth>0){
          p.addScaledVector(n,depth)
          el.contact=true
        }
      }
    }
    for(const b of members)if(b.live)plastic(b,report,tick)
    skid.set(0,0,0);support.set(0,0,0);mean.set(0,0,0)
    let mass=0
    for(const el of nodes){
      if(el.section.free||el.gone)continue
      const {p,velocity:u,n}=el
      before.copy(u)
      u.subVectors(p,el.old).multiplyScalar(1/step)
      if(el.contact){
        contacts++;skid.add(p);support.add(n)
        const loss=Math.max(0,-before.dot(n))
        const normal=clamp(u.dot(n),0,loss*.028)
        u.projectOnPlane(n)
        const speed=u.length()
        const grip=1-Math.min(1,(.18*loss+step*4.7)/Math.max(.001,speed))
        u.multiplyScalar(grip/(1+step*(.66+.118*speed))).addScaledVector(n,normal)
      }
      u.multiplyScalar(1-step*.57)
      mass+=el.mass;mean.addScaledVector(u,el.mass)
    }
    if(contacts){
      skid.divideScalar(contacts)
      report.hits++
      // Distributed drag from soil displaced under the belly. A greater
      // wetted area or higher speed increases the resisting force.
      plough=Math.min(1,plough+contacts*.043)
      // Static load also acts across the contact patch, including the
      // weight of all ribs above it. Never reverse a slide by friction.
      support.normalize()
      mean.divideScalar(mass).projectOnPlane(support).clampLength(0,.71*9.81*support.y*step)
      for(const el of nodes)if(!el.section.free&&!el.gone)el.velocity.sub(mean)
    }
    if(plough>.001){
      for(const el of nodes){
        if(el.section.free||el.gone)continue
        const u=el.velocity
        const drag=plough*(.76+.055*u.length())
        u.multiplyScalar(1/(1+step*drag))
      }
      plough*=1-9*step
    }
    // Damp relative velocities along the members, preserving momentum.
    for(const b of members)if(b.live){
      const {a,c}=b
      diff.subVectors(c.p,a.p)
      const k=diff.dot(drag.subVectors(c.velocity,a.velocity))*.21/((a.inv+c.inv)*Math.max(.001,diff.lengthSq()))
      c.velocity.addScaledVector(diff,-k*c.inv)
      a.velocity.addScaledVector(diff,k*a.inv)
    }
    tick++
    return contacts
  }
  function cut(s,h){
    if(ghosts.length){
      frame(main,h,main.keep)
      follow(h)
    }
    const torn=[s]
    for(const section of torn){
      section.free=true
      for(const child of sections.values())if(child.parent===section&&!child.free)torn.push(child)
    }
    for(const b of members)if(b.owner.free)b.live=false
    report.tears.push(s.name)
    const pose={position:v(),velocity:v(),quaternion:new T.Quaternion(),spin:v()}
    frame(s,pose,torn.flatMap(part=>part.keep??part.nodes))
    return {torn,pose}
  }
  // Remove the struts crossed by a crack, including diagonal braces that
  // bridge two sections. The released nodes contribute their mass and
  // angular momentum to one new body. Only the remaining masses keep
  // loading the ground and the rest of the lattice.
  const ghosts=[],orientation=new T.Quaternion()
  function follow(h){
    for(const {el,offset} of ghosts)if(!el.section.free){
      el.p.copy(offset).applyQuaternion(h.quaternion).add(h.position)
    }
  }
  function rupture(crack,h,sever){
    const {s,axis,origin,distance,lateral}=crack
    const positive=[],negative=[],active=[],torn=[]
    const side=s.name.slice(-1)
    const applies=part=>!lateral||part.name.endsWith(side)&&/^(wing|tip|flap)/.test(part.name)
    for(const part of sections.values()){
      if(part.free)continue
      active.push(part)
      for(const el of part.nodes){
        if(el.gone)continue
        const {x,y,z}=el.rest
        if(applies(part)&&distance(x,y,z)>0)positive.push(el)
        else negative.push(el)
      }
    }
    if(!positive.some(el=>el.section===s)||!negative.some(el=>el.section===main))return
    frame(main,h,main.keep)
    follow(h)
    const base={position:h.position.clone(),quaternion:h.quaternion.clone()}
    const outside=new Set(positive)
    if(!patch.section.free&&!patch.gone&&applies(patch.section)&&distance(...patch.rest.toArray())>0){
      outside.add(patch)
      positive.push(patch)
    }
    let broken=0,energy=0
    for(const b of members){
      if(!b.live)continue
      const left=outside.has(b.a),right=outside.has(b.c)
      if(left!==right){
        broken++
        energy+=b.energy
      }
    }
    if(!broken)return
    const pose={position:v(),velocity:v(),quaternion:new T.Quaternion(),spin:v()}
    frame(s,pose,positive)
    pose.quaternion.copy(base.quaternion)
    // Release the local work only once. A shorter spar may yield again
    // under a new load, using its already shortened rest lengths.
    const unloaded=new Set(positive.map(el=>el.section))
    for(const b of members)if(b.live){
      if(outside.has(b.a)||outside.has(b.c))b.live=false
      else if(unloaded.has(b.owner))b.energy=0
    }
    for(const el of positive)el.gone=true
    for(const part of active){
      if(part.parent){
        // Count only mount points still on this side of the tear. When
        // a crack removes the last support, the orphan also detaches.
        part.joints=part.joints.filter(b=>!b.a.gone&&!b.c.gone)
        part.failed=part.joints.reduce((n,b)=>n+!b.live,0)
      }
      const keep=part.nodes.filter(p=>!p.gone)
      if(!keep.length){
        part.free=true
        torn.push(part)
      }else if(keep.length<part.nodes.length){
        part.sliced=true
        part.keep=keep
        part.liveRibs=part.ribs.filter(r=>r.some(p=>!p.gone))
        part.baseRibs=part.ribs.filter(r=>r.every(p=>!p.gone))
      }
    }
    // A split cell still skins the retained lip. Extrapolate its excised
    // corners in the cut frame without treating them as live particles.
    frame(main,h,main.keep)
    orientation.copy(h.quaternion).invert()
    for(const {el,offset} of ghosts)if(!el.section.free){
      offset.copy(el.p).sub(h.position).applyQuaternion(orientation)
    }
    for(const el of positive)if(!el.section.free){
      ghosts.push({el,offset:el.p.clone().sub(h.position).applyQuaternion(orientation)})
    }
    // Tension released at the split produces equal and opposite impulses.
    // Account for existing separation speed before spending elastic work.
    const outward=axis.clone().applyQuaternion(base.quaternion)
    const delta=pose.velocity.clone().sub(h.velocity).dot(outward)
    const kick=clamp(Math.sqrt(energy*30)-delta,0,Math.min(11,report.speed*.093))
    const mass=arr=>arr.reduce((m,p)=>m+p.mass,0)
    const fraction=mass(positive)/(mass(positive)+mass(negative))
    pose.velocity.addScaledVector(outward,kick*(1-fraction))
    for(const el of negative)el.velocity.addScaledVector(outward,-kick*fraction)
    if(!patch.gone)patch.velocity.addScaledVector(outward,-kick*fraction)
    const name='rip'+(report.cuts.length+1)+'-'+s.name
    const record={panel:s.name,at:origin.toArray(),axis:axis.toArray(),tick,load:crack.load,broken}
    report.cuts.push(record)
    report.tears.push(name)
    sever({name,link:s.link,failed:broken},{torn,pose,split:{active,base,applies,distance,record,axis}})
  }
  function advance(dt,handle,sever){
    carry+=dt
    while(carry>=step-1e-10){
      carry-=step
      const contacts=solve()
      handle.patch=contacts?skid:null
      if(checked!==report.plastic&&tick%2===0){
        checked=report.plastic
        const split=candidate(tick)
        if(split)rupture(split,handle,sever)
      }
      for(const s of sections.values()){
        if(!s.free&&s.parent&&s.failed>=s.joints.length*.52)sever(s,cut(s,handle))
      }
    }
    frame(main,handle,main.keep)
    follow(handle)
  }
  return {report,sections,advance}
}
