// Public rooms have one outbound stream per browser, and an independent
// interpolator, collision mesh, countermeasures and threat for every peer.
import * as T from 'three'
import {createFlight} from './flight.js'
import {createNetFlight,createNetArt} from './netFlight.js'
import {createContacts} from './contacts.js'
import {screened} from './pursuit.js'

export function formationFlight({slot,jet},size,ground){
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
    const art=effects[ordinal]??=createNetArt(scene,camera,sound,ground)
    art.reset()
    return {shell,contacts,art}
  }
  return acquire
}

function emptyThreat(){
  return {active:false,status:'idle',gap:0,closest:Infinity,time:null,hold:0,count:0,side:0}
}
export function createSquad(room,pilot,app,fleet,acquire){
  const {slot,size,dead,roster}=room
  const {camera,ground}=app
  const peers=new Map(),used=[0,0],local=new T.Vector3()
  const display={slot,size,dead,target:slot^1,contacts:[]}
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
    const rival=formationFlight(member,size,ground)
    if(member.slot===slot){
      Object.assign(pilot,rival)
      continue
    }
    const inbox=[],plane=rival.plane
    const net=createNetFlight({inbox,send},pilot,ground,rival)
    const mesh=acquire(fleet.get(plane).shell,plane,used[plane]++,peers.size)
    const contact={slot:member.slot,jet:member.jet}
    const peer={...member,...mesh,net,inbox,rival,contact,enemy:member.slot%2!==slot%2,
      before:new T.Matrix4(),ui:emptyThreat(),velocity:{},events:[],aim:-1}
    peers.set(member.slot,peer)
    display.contacts.push(contact)
  }
  target=peers.get(display.target)
  const tx=target.net
  const enemies=[...peers.values()].filter(p=>p.enemy)
  display.threats=enemies.map(p=>p.ui)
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
    peer.art.reset()
    peer.ui.active=false
    peer.shell.visible=false
    peer.inbox.length=0
    display.contacts=display.contacts.filter(c=>c.slot!==id)
    if(peer===target){
      const closest=enemies.filter(p=>!dead.has(p.slot))
        .sort((a,b)=>Number(a.contact.covered)-Number(b.contact.covered)||a.contact.distance-b.contact.distance)
      select(closest[0])
    }
    return peer
  }
  function advance(dt,state,cue,sweep){
    for(const packet of room.inbox.splice(0)){
      const peer=peers.get(packet.from)
      if(peer&&!dead.has(peer.slot))peer.inbox.push(packet)
    }
    hitEvents.length=0
    painted=null
    let lock=0
    for(const peer of peers.values()){
      if(dead.has(peer.slot))continue
      const {net,contact:c,rival:r,shell,enemy}=peer
      const events=peer.events
      events.length=0
      for(const m of net.poll()){
        if(m.type==='pose')peer.aim=m.target
        if(m.type==='hit'){
          if(!enemy||m.target!==slot)continue
          hitEvents.push(m)
        }
        // Keep a separate threat path for each attacker. Another pilot's
        // missile must never set off our own warning or consume our flares.
        if((m.type==='launch'||m.type==='intercept')&&(!enemy||m.target!==slot))continue
        if(m.type==='pose'&&m.missile&&(!enemy||m.missile.target!==slot))m.missile=null
        events.push(m)
      }
      net.advance(dt,peer.velocity)
      if(sweep&&enemy){
        shell.updateMatrixWorld()
        peer.before.copy(shell.matrixWorld).invert()
      }
      const p=shell.position.set(r.east-state.east,r.altitude-state.altitude,r.south-state.south)
      shell.rotation.set(r.pitch+.013,r.heading,r.bank,'YXZ')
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
    const source=painted??target
    cue.distance=source.contact.distance
    cue.covered=source.contact.covered
    // Keep just one lock warning even when several enemies are painting us.
    peers.values().next().value.art.alert(dt,cue,lock,state,source.shell)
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
    let best=null,d=Infinity
    for(const peer of enemies){
      if(!peer.shell.visible||dead.has(peer.slot))continue
      const hit=peer.contacts.probe(from,to,peer.before)
      if(!hit)continue
      const dist=hit.distanceToSquared(from)
      if(dist<d){best={hit,peer};d=dist}
    }
    return best
  }
  function close(){
    for(const p of peers.values()){
      p.shell.visible=false
      p.art.reset()
    }
  }
  // The current target already passes through the shared duel effect path.
  function otherEngines(emit,dt){
    for(const p of peers.values()){
      if(p!==target&&p.shell.visible&&p.rival.engineVisual&&p.contact.distance<2800)
        emit(p.rival,p.shell.quaternion,dt)
    }
  }
  return {tx,display,advance,defend,probe,cycle,retire,close,otherEngines,get target(){return target}}
}
