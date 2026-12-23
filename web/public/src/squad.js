// Public rooms have one outbound stream per browser, and an independent
// interpolator, collision mesh, countermeasures and threat for every peer.
import * as T from 'three'
import {createFlight} from './flight.js'
import {createNetFlight,createNetArt,createLockWarning} from './netFlight.js'
import {createContacts} from './contacts.js'
import {screened} from './pursuit.js'

export function formationFlight({slot,jet},size,ground,mode='teams'){
  if(mode==='survival'){
    const angle=slot*Math.PI/size,radius=1500/Math.sin(Math.PI/(2*size))
    const east=radius*Math.sin(angle),south=radius*Math.cos(angle)-1500
    const heading=Math.atan2(Math.sin(angle),Math.cos(angle))
    return createFlight(jet==='su57'?1:0,{east,south,altitude:Math.max(2100,ground(east,south)+500),heading})
  }
  const side=slot%2, lane=Math.floor(slot/2)-(size-1)/2
  const east=lane*410+side*125,south=side?-3000:0
  const altitude=Math.max(1800+side*45+lane*55,ground(east,south)+500)
  return createFlight(jet==='su57'?1:0,{east,south,altitude,heading:side*Math.PI})
}

// Only the exterior is cloned. Vertex buffers, paint and the two originals
// remain shared. The hit volumes and mutable panel state belong to each seat.
export function squadPool(app,sound){
  const {scene,camera,ground}=app,models=[[],[]],effects=[]
  function acquire(template,plane,index,ordinal){
    if(!models[plane][index]){
      const shell=template.clone()
      shell.children.forEach((part,i)=>{
        const source=template.children[i]
        part.box=source.box.clone()
        part.half=source.half.clone()
      })
      scene.add(shell)
      models[plane][index]={shell,contacts:createContacts(shell)}
    }
    const {shell,contacts}=models[plane][index]
    shell.visible=false
    for(const part of shell.children)part.visible=true
    const art=effects[ordinal]??=createNetArt(scene,camera,sound,ground,app.terrainDepth)
    art.reset()
    return {shell,contacts,art}
  }
  return acquire
}

function emptyThreat(){
  return {active:false,status:'idle',gap:0,closest:Infinity,time:null,hold:0,count:0,side:0}
}
export function createSquad(room,pilot,app,fleet,acquire,sound=()=>{}){
  const {slot,size,dead,roster,mode='teams'}=room
  const {camera,ground}=app
  const peers=new Map(),used=[0,0],local=new T.Vector3()
  const display={slot,size,dead,mode,target:mode==='survival'?(slot+size)%(2*size):slot^1,contacts:[]}
  let target,painted,ordnance=null
  function send(frame){
    // A missile keeps its original recipient independently of the current
    // lock. The gun may hit a different enemy from the selected one.
    if(frame.type==='launch')ordnance=target.slot
    const to=frame.target??(frame.type==='intercept'?ordnance:target.slot)
    if(frame.missile)frame.missile.target=ordnance
    room.send({...frame,target:to})
    if(frame.type==='intercept'||frame.type==='hit'&&frame.weapon==='missile')ordnance=null
  }
  for(const member of roster){
    const rival=formationFlight(member,size,ground,mode)
    if(member.slot===slot){
      Object.assign(pilot,rival)
      continue
    }
    const plane=rival.plane
    const net=createNetFlight({send},pilot,ground,rival)
    const mesh=acquire(fleet.get(plane).shell,plane,used[plane]++,peers.size)
    const contact={slot:member.slot,jet:member.jet,covered:true}
    const peer={...member,...mesh,net,rival,contact,enemy:mode==='survival'||member.slot%2!==slot%2,
      before:new T.Matrix4(),ui:emptyThreat(),velocity:{},events:[],aim:-1}
    peers.set(member.slot,peer)
    display.contacts.push(contact)
  }
  target=peers.get(display.target)
  const tx=target.net
  const enemies=[...peers.values()].filter(p=>p.enemy)
  display.threats=enemies.map(p=>p.ui)
  const lockWarning=createLockWarning(sound)
  const hitEvents=[]
  function select(next){
    if(!next||!next.enemy||next===target||dead.has(next.slot))return false
    target=next
    display.target=next.slot
    return true
  }
  function cycle(){
    const start=enemies.indexOf(target)
    for(let i=1;i<enemies.length;i++)if(select(enemies[(start+i)%enemies.length]))return true
    return false
  }
  function retire(id){
    const peer=peers.get(id)
    if(!peer)return
    if(peer.contact===display.painter)display.painter=null
    peer.art.reset()
    peer.ui.active=false
    peer.shell.visible=false
    peer.events.length=0
    display.contacts=display.contacts.filter(c=>c.slot!==id)
    if(peer===target){
      // Retain roster order if every survivor is hidden. Comparing distances
      // behind cover would give the player a live proximity hint.
      const alive=enemies.filter(p=>!dead.has(p.slot))
      const visible=alive.filter(p=>!p.contact.covered).sort((a,b)=>a.contact.distance-b.contact.distance)
      select(visible[0]??alive[0])
      if(!alive.length)lockWarning.reset()
    }
    return peer
  }
  function receive(){
    hitEvents.length=0
    for(const peer of peers.values())peer.events.length=0
    // The session rejects packets received after elimination. A validated
    // hit already in the queue preceded that notice, even if the shooter's
    // model was retired before this frame. Preserve order across shooters.
    for(const m of room.inbox.splice(0)){
      const peer=peers.get(m.from)
      if(!peer||!peer.net.accept(m))continue
      const aimedHere=peer.enemy&&m.target===slot
      if(m.type==='hit'){
        if(!aimedHere)continue
        hitEvents.push(m)
      }
      if(dead.has(peer.slot))continue
      if(m.type==='pose')peer.aim=m.target
      // Another pilot's missile cannot trigger our alarm or consume our flares.
      if((m.type==='launch'||m.type==='intercept')&&!aimedHere)continue
      if(m.type==='pose'&&m.missile&&(!peer.enemy||m.missile.target!==slot))m.missile=null
      peer.events.push(m)
    }
    return hitEvents
  }
  function advance(dt,state,cue,sweep){
    receive()
    const previous=painted
    painted=null
    let lock=0
    for(const peer of peers.values()){
      if(dead.has(peer.slot))continue
      const {net,contact:c,rival:r,shell,enemy}=peer
      net.advance(dt,peer.velocity)
      if(sweep&&enemy&&!net.rebased){
        shell.updateMatrixWorld()
        peer.before.copy(shell.matrixWorld).invert()
      }
      const p=shell.position.set(r.east-state.east,r.altitude-state.altitude,r.south-state.south)
      shell.rotation.set(r.pitch+.013,r.heading,r.bank,'YXZ')
      if(net.rebased&&enemy)peer.contacts.reset(state.motion,peer.before)
      c.dx=p.x;c.dy=p.y;c.dz=p.z;c.yaw=r.heading;c.distance=Math.round(p.length())
      c.covered=net.stale||screened(ground,state,p.x,p.y,p.z)
      shell.visible=!c.covered
      local.copy(p).applyMatrix4(camera.matrixWorldInverse)
      c.behind=local.z>=0
      local.z=-Math.max(.01,Math.abs(local.z))
      local.applyMatrix4(camera.projectionMatrix)
      c.x=.5+.5*local.x;c.y=.5-.5*local.y
      c.off=c.behind||c.x<.033||c.x>.967||c.y<.045||c.y>.955
      if(enemy&&peer.aim===slot&&!c.covered&&net.lock>lock){
        painted=peer
        lock=net.lock
      }
    }
    Object.assign(cue,target.velocity)
    display.painter=painted?.contact??null
    const source=painted??target
    cue.distance=source.contact.distance
    cue.covered=source.contact.covered
    // Keep just one lock warning even when several enemies are painting us.
    const masked=previous&&!dead.has(previous.slot)&&!previous.net.stale&&previous.contact.covered
    lockWarning.alert(dt,cue,lock,state,source.shell,masked)
    cue.squad=display
    return hitEvents
  }
  function defend(dt,state,ui,intercept){
    let current=null,count=0
    for(const peer of peers.values()){
      if(dead.has(peer.slot))continue
      const {art,shell,events,ui:m}=peer
      art.update(dt,state,shell,events,m,intercept)
      if(!peer.enemy)continue
      count+=m.count
      if(!current||m.active&&(!current.active||m.gap<current.gap)||
        (!m.active&&!current.active&&m.hold>current.hold))current=m
    }
    Object.assign(ui,current??emptyThreat(),{count})
    return ui.active
  }
  function probe(from,to){
    let best=null
    for(const peer of enemies){
      if(peer.net.stale||dead.has(peer.slot))continue
      const hit=peer.contacts.probe(from,to,peer.before,peer.contact.covered)
      if(hit&&(!best||hit.fraction<best.hit.fraction))best={hit,peer}
    }
    return best
  }
  function close(){
    lockWarning.reset()
    for(const p of peers.values()){
      p.shell.visible=false
      p.art.reset()
    }
  }
  function expire(){
    close()
    painted=display.painter=null
    for(const p of peers.values()){
      p.net.expire()
      p.contact.covered=true
      Object.assign(p.ui,emptyThreat(),{seeking:false,count:p.ui.count})
    }
  }
  function inFlareRange(limit){
    if(dead.has(slot))return false
    for(const peer of enemies){
      if(dead.has(peer.slot))continue
      const {contact,ui}=peer
      if(!contact.covered&&contact.distance<=limit)return true
      if(ui.active&&ui.gap<=limit)return true
    }
    return false
  }
  // The current target already passes through the shared duel effect path.
  function otherEngines(emit,dt){
    for(const p of peers.values()){
      if(p!==target&&p.shell.visible&&p.rival.engineVisual&&p.contact.distance<2800)
        emit(p.rival,p.shell.quaternion,dt)
    }
  }
  return {tx,display,receive,advance,defend,probe,cycle,retire,close,expire,otherEngines,inFlareRange,get target(){return target}}
}
