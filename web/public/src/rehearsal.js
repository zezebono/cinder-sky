import {t} from './i18n.js'
// Live arcade practice. Scene contact is the only source of a hit effect.
import * as T from 'three'
import {createFestival} from './festival.js'
import {createCelebration} from './celebration.js'
import {createStreak} from './streak.js'
import {createDecoyArt} from './decoyArt.js'
import {createContacts} from './contacts.js'
import {advanceFlight} from './flight.js'
import {createRival,spawnRival} from './rounds.js'
import {createDuelPilot,spawnDuelRival} from './duelPilot.js'
import {createNetFlight,createNetArt,decodeHit} from './netFlight.js'
import {createSquad,squadPool} from './squad.js'
import {splitAirframe} from './panels.js'
import {createWreck} from './wreck.js'
import {runner} from './runner.js'
import {pursuit,screened} from './pursuit.js'
import {inbound} from './inbound.js'
import {createReturnFire} from './returnFire.js'
import {playerSkin} from './hitSkin.js'
import {createFlightContact} from './airContact.js'
import {takeHit,repairFlight,crashFlight} from './integrity.js'

const limits={medium:2400,short:900}
const bands={far:3000,mid:1500,near:255}
const lightBand=600
const smooth=T.MathUtils.smoothstep,clamp=T.MathUtils.clamp
export function createRehearsal(app,query,elements,sound,note){
  const {scene,camera,craft}=app
  const {practice,flare,hud,pilot}=elements
  let drill=query.get('drill')==='gun'
  const spacing=Object.hasOwn(bands,query.get('band'))?bands[query.get('band')]:520
  let preset=query.has('evade')?-620:query.has('defend')?-210:drill?210:spacing
  const art=createFestival(scene,craft,camera)
  let explosion,streak,fan,contacts,playback=null
  const fleet=new Map(),roster=new WeakMap(),formation=createRival(app.replayRandom?.('formation')),fighter=createDuelPilot(app.replayRandom?.('duel')),glint=runner()
  let rival=formation,duel=null,net=null,netArt
  const acquire=squadPool(app,sound)
  let squad=null
  const releasePose=new T.Quaternion(),releasePoint=new T.Vector3()
  const inverseBody=new T.Quaternion()
  const skin=playerSkin(craft)
  let own,attack,threat,flarePop
  const fanPose=new T.Quaternion(),upAxis=new T.Vector3(0,1,0)
  const point=new T.Vector3(),local=new T.Vector3(),origin=new T.Vector3()
  const counts=[6,6],light={phase:'idle',count:6,ready:true}
  const cue={phase:'pending',tracking:'pending',locked:false,progress:0,distance:0,limit:0,
    kind:'',rival:'',hits:0,after:0,breaks:0,lost:0,touch:'none'}
  const sight=pursuit(cue,sound)
  let enabled=false,partner=null,revision=0,age=0,opened=false,auto=false,opponent=null,sparkSize=1
  let lossView=null
  let world,warm,watching=query.has('watch'),follow=false,damage=0
  const before=new T.Matrix4(),from=new T.Vector3(),to=new T.Vector3()
  function prepare(){
    return warm??=createWreck(app,sound).then(result=>world=result).catch(error=>{
      console.warn('Debris simulation unavailable',error)
      warm=null
      note(t('Physics module unavailable. Using basic explosion effects.'))
    })
  }
  // Free flight needs the same intact skin and debris physics as a duel.
  // Prepare asynchronously. Centre collision and a flash still work while
  // the compact model or the physics module is on the network.
  async function preparePlayer(){
    const i=app.plane
    if(fleet.has(i)&&world)return
    try{
      const [root]=await Promise.all([app.companion(i),prepare()])
      if(!fleet.has(i)){
        const part=airframe(root,i)
        world?.prepare(part.shell,i)
      }
    }catch(error){console.warn('Using simple surface effects',error)}
  }
  function watch(){
    watching=!watching
    note(watching?t('Wreck camera on · Follows a downed jet in chase view'):t('Wreck camera off'))
  }
  function unlock(){
    cue.tracking='pending'
    cue.locked=false
    cue.progress=cue.lost=0
  }
  function clearRound(){
    netArt?.reset()
    explosion?.clear()
    streak?.clear()
    fan?.clear()
    attack?.reset()
    sight.reset()
    threat?.reset()
    flarePop?.clear()
    cue.missile=threat?.ui
    cue.incoming=false
    playback=null
    opponent=null
    sparkSize=1
    if(partner)world?.repair(partner)
    if(partner)for(const part of partner.children)part.visible=true
    cue.damage=0
    cue.distance=0
    rival.reset()
    cue.after=0
    cue.phase='pending'
    cue.touch='none'
    unlock()
  }
  function beginRound(){
    playback={active:false}
    cue.touch='none'
    cue.phase='outbound'
    cue.after=0
    sync()
  }
  function reset(refill=true){
    lossView=null
    skin.clear()
    repairFlight(pilot)
    world?.clear()
    damage=0
    age=0
    opened=false
    if(refill){counts.fill(6);cue.hits=cue.breaks=0}
    app.lightPanel?.set(0,0)
    art.clear()
    clearRound()
    light.phase='idle'
    light.count=counts[app.plane]
    light.ready=!enabled&&light.count>0
    sync()
  }
  function sync(){
    for(const key of ['phase','ready','count']){
      const value=String(light[key])
      if(flare.dataset[key]!==value)flare.dataset[key]=value
    }
    const active=['opening','glow','closing'].includes(light.phase)
    if(flare.disabled!==active)flare.disabled=active
    const gap=enabled&&cue.rival&&cue.phase!=='destroyed'?String(cue.distance):''
    const structure=world?.stats.structure
    const faults=pilot.integrity
    const m=threat?.ui
    const fields={enemyLock:cue.enemyLock,enemyReason:cue.enemyReason,
      enemyProgress:cue.enemyProgress.toFixed(2),searching:sight.blind,onTail:!!cue.onTail,
      missileActive:!!m?.active,missileSeeking:!!m?.seeking,missileCount:m?.count??0,
      missileX:m?.active?m.dx.toFixed(1):'',missileZ:m?.active?m.dz.toFixed(1):'',
      focus:enabled?cue.phase:'off',tracking:enabled?cue.tracking:'off',
      rival:cue.rival,gap,hits:cue.hits,breaks:cue.breaks,action:net?'online':rival.pose.move,
      zone:world?.stats.zone??'none',separated:world?.stats.separated??0,
      physics:world?'jolt':'off',debris:world?.size??0,landings:world?.stats.landings??0,
      firstPanel:structure?.panel??'',normalSpeed:structure?.speed.toFixed(1)??'',
      fractures:structure?.cuts.map(c=>c.panel+'@'+c.at.map(n=>n.toFixed(2)).join('/')+'#'+c.edges).join(',')??'',
      crush:structure?.plastic.toFixed(2)??'',torn:structure?.tears.join(',')??'',
      recontacts:world?.stats.recontacts.map(c=>c.label+'@'+c.speed.toFixed(1)+'/'+c.depth.toFixed(3)+'#'+c.edges).join(',')??'',
      airHits:world?.stats.airHits?.map(c=>c.weapon+'@'+c.panel+'/'+c.incidence.toFixed(3)+'/'+c.depth.toFixed(3)+'#'+c.edges+'+'+c.detached).join(',')??'',
      fires:world?.stats.fires??0,released:world?.stats.released??0,surface:world?.stats.surface??'none',
      damage:Math.round(damage*100),loss:Math.round((cue.damage||0)*100),
      regions:faults?.hits.map(h=>h.region).join(',')??'',
      limits:faults?Object.entries(faults.limits).filter(([,v])=>v>0).map(([k,v])=>k+'='+v.toFixed(3)).join(','):'',
      down:!!faults?.down,received:attack?.hits??0,incoming:!!cue.incoming,returnShots:attack?.fired??0,
      missileTime:threat?.ui.time?.toFixed(3)??'',missileStatus:threat?.ui.status??'idle',
      missileGap:threat?.ui.gap.toFixed(1)??'',missileClosest:Number.isFinite(threat?.ui.closest)?threat.ui.closest.toFixed(2):'',
      rivalRegions:opponent?.integrity?.hits.map(h=>h.region).join(',')??'',
      watching:follow&&cue.phase==='destroyed'&&!!world?.tracking,watch:watching,contact:cue.touch,stars:!!(squad?.target.art??(net?netArt:fan))?.stars.some(Boolean),
      follow:playback?.active&&cue.phase==='outbound'?(glint.chosen>=0?'spark':'rival'):'none'}
    for(const key in fields){
      if(hud.dataset[key]!==String(fields[key]))hud.dataset[key]=fields[key]
    }
    const label=enabled?t('End drill'):t('Practice')
    if(practice.textContent!==label)practice.textContent=label
    if(practice.getAttribute('aria-pressed')!==String(enabled))practice.setAttribute('aria-pressed',String(enabled))
  }
  function airframe(root,plane){
    if(!roster.has(root)){
      const shell=splitAirframe(root,plane)
      const entry={shell,contacts:createContacts(shell),hull:createFlightContact(shell,app.ground)}
      roster.set(root,entry)
      fleet.set(plane,entry)
    }
    const entry=roster.get(root)
    for(const part of entry.shell.children)part.visible=true
    return entry
  }
  async function toggle(on,behind=preset<0,evade=preset===-620,gun=drill,round=null){
    squad?.close()
    squad=null
    cue.squad=null
    duel=on?round:null
    net=null
    rival=duel?fighter:formation
    drill=!behind&&gun
    preset=behind?(evade?-620:-210):drill?210:spacing
    if(enabled){
      skin.clear()
      repairFlight(pilot)
      damage=0
    }
    enabled=on
    follow=false
    world?.clear()
    if(partner)partner.visible=false
    if(own)own.shell.visible=false
    own=null
    partner=null
    const id=++revision
    cue.rival=''
    clearRound()
    light.ready=!on&&light.count>0&&light.phase==='idle'
    sync()
    if(!on)return
    try{
      const i=1-app.plane
      const [root,player]=await Promise.all([app.companion(i),app.companion(app.plane),prepare()])
      if(id!==revision)return
      explosion??=createCelebration(scene,camera)
      streak??=createStreak(scene,camera)
      fan??=createDecoyArt(scene,camera)
      attack??=createReturnFire(scene,app.ground,sound)
      threat??=inbound(scene,camera,app.ground,sound)
      flarePop??=createCelebration(scene,camera)
      cue.missile=threat.ui
      const target=airframe(root,i)
      contacts=target.contacts
      partner=target.shell
      own=airframe(player,app.plane)
      own.shell.position.setScalar(0)
      own.shell.visible=false
      world?.prepare(partner,i)
      world?.prepare(own.shell,app.plane)
      if(duel?.online&&!duel.online.size){
        netArt??=createNetArt(scene,camera,sound,app.ground)
        net=createNetFlight(duel.online,pilot,app.ground)
        opponent=net.rival
      }
      cue.rival=i?'su57':'f22'
      return true
    }catch(error){
      if(id!==revision)return
      console.error(error)
      toggle(false)
      note(round?t('Unable to load the opponent. Try again.'):t('Unable to load the practice jet. Press Y to retry.'))
    }
  }
  function bindTarget(){
    const selected=squad.target
    partner=selected.shell
    contacts=selected.contacts
    opponent=selected.rival
    cue.rival=selected.jet
    cue.damage=opponent.damage
    cue.phase='pending'
    cue.touch='none'
    unlock()
  }
  function deployTeam(){
    squad=createSquad(duel.online,pilot,app,fleet,acquire)
    net=squad.tx
    bindTarget()
  }
  function cycleTarget(){
    if(!squad||duel.result||pilot.integrity?.down)return
    if(cue.phase==='outbound')return note(t('Missile already tracking a target.'))
    if(!squad.cycle())return note(t('No other targets available.'))
    playback=null
    bindTarget()
    sync()
  }
  function eliminated({slot,cause}){
    if(!squad)return
    if(slot===squad.display.slot){
      squad.close()
      return
    }
    const selected=squad.target.slot===slot
    const peer=squad.retire(slot)
    if(!peer||squad.display.dead.has(squad.display.slot))return
    if(cause!=='quit'&&!peer.contact.covered){
      const p=peer.shell.position
      const at=peer.rival.wound??new T.Vector3()
      const where=at.clone().applyQuaternion(peer.shell.quaternion).add(p)
      if(world&&p.length()<3000){
        if(cause==='ground'||cause==='water')peer.rival.impact={water:cause==='water'}
        world.destroy(peer.shell,peer.rival,at,where.add(new T.Vector3(pilot.east,pilot.altitude,pilot.south)))
      }else explosion.start(p.clone(),1.9,{worldSpace:true})
      sound('breakup',p.x,p.length(),{weapon:cause,own:false,severity:1})
    }
    if(selected){
      if(cue.phase==='outbound'){
        if(playback?.active)net.finish(pilot,glint.pos,{touch:null})
        else app.bay.cancel()
      }
      playback=null
      streak.clear()
      bindTarget()
      if(squad.target.slot===slot)cue.phase='destroyed'
    }
  }
  function contact(hit,state,weapon,shell,victim,slot){
    const where=hit.clone().add(new T.Vector3(state.east,state.altitude,state.south))
    const at=hit.clone().sub(shell.position).applyQuaternion(shell.quaternion.clone().invert())
    at.panel=hit.panel
    at.direction=hit.direction
    at.normal=hit.normal
    at.weapon=weapon
    const ownHit=shell===own?.shell
    if(net&&!ownHit){
      // Send the confirmed mesh contact, never a requested damage amount or
      // a kill. The remote pilot owns its structural limits and any crash.
      net.hit(at,slot)
      duel.record(weapon)
      world?.shed(shell,victim,at,where)
      sound('hit',hit.clone().applyMatrix4(camera.matrixWorldInverse).x,hit.length(),
        {weapon,own:false,severity:weapon==='missile'?.8:.2})
      return false
    }
    const lost=world?world.hitAircraft(shell,victim,at,where):takeHit(victim,at)
    if(duel&&!ownHit)duel.record(weapon)
    const recent=victim.integrity?.hits?.at(-1)
    const side=ownHit?at.x:hit.clone().applyMatrix4(camera.matrixWorldInverse).x
    sound(lost?'breakup':'hit',side,ownHit?0:hit.length(),{
      weapon,own:ownHit,zone:recent?.region??'body',severity:recent?.severity??1})
    return lost
  }
  function surfaceLoss(s,shell){
    const hit=s.impact
    crashFlight(s)
    if(world&&shell){
      if(hit.orientation)shell.quaternion.copy(hit.orientation)
      else shell.rotation.set(s.pitch+.013,s.heading,s.bank,'YXZ')
      const at=hit.local??new T.Vector3(0,-.8,0)
      at.panel=hit.panel??'body'
      world.destroy(shell,s,at,hit.point??new T.Vector3(s.east,s.altitude,s.south))
    }else{
      explosion??=createCelebration(scene,camera)
      explosion.start(new T.Vector3(s.east-pilot.east,s.altitude-pilot.altitude,s.south-pilot.south),2)
      sound(hit.water?'splash':'impact')
    }
    if(!hit.water)sound('breakup',s.east-pilot.east,s===pilot?0:cue.distance,
      {weapon:'terrain',own:s===pilot,zone:'body',severity:1})
  }
  function losePlayer(){
    if(net){
      net.transmit(0,pilot,0,true)
      if(squad)squad.close()
      else netArt.reset()
    }
    duel?.finish(false,pilot.impact?(pilot.impact.water?'water':'ground'):
      pilot.integrity?.hits.at(-1)?.weapon??'debris',pilot)
    unlock()
    playback=null
    cue.phase='down'
    cue.incoming=false
    if(partner)partner.visible=false
    sight.reset()
    threat?.stop()
    flarePop?.clear()
    art.clear()
    skin.clear()
    streak?.clear()
    fan?.clear()
  }
  function defendStep(dt,sample,events){
    const shell=own.shell
    shell.rotation.set((sample.nose??sample.pitch)+.013,sample.heading,sample.bodyBank??sample.bank,'YXZ')
    shell.visible=true
    function receive(hit,weapon='gun'){
      // Impact pose is the physics sample, while the lasting restrictions
      // belong to the pilot (not to the reusable sample object).
      const victim={...pilot,...sample}
      const lost=contact(hit,sample,weapon,shell,victim)
      for(const key of ['damage','damageSide','integrity','wound'])pilot[key]=victim[key]
      if(!lost&&world)skin.update(shell,pilot.integrity)
      return lost
    }
    function intercepted(point,star){
      star.spent=true
      flarePop.start(point,.46,{worldSpace:true})
      sound('decoy',point.clone().applyMatrix4(camera.matrixWorldInverse).x,point.length())
    }
    let down=false
    if(net){
      const spent=(p,index)=>intercepted(p,art.stars[index]??{})
      cue.incoming=squad?squad.defend(dt,sample,threat.ui,spent):
        netArt.update(dt,sample,partner,events,threat.ui,spent)
      for(const event of events){
        if(event.type==='hit'&&receive(decodeHit(event,shell),event.weapon)){
          down=true
          break
        }
      }
    }else{
      down=threat.update(dt,sample,partner,own.contacts,art.stars,receive,intercepted,sight.armed,!!duel)||
        attack.step(dt,sample,opponent,partner,shell,own.contacts,receive,
          preset!==-620&&!sight.blind&&!threat.closing&&cue.enemyLock!=='acquiring'&&cue.enemyLock!=='locked')
      sight.warn(dt,threat.ready)
      cue.incoming=attack.warning||threat.closing
    }
    shell.visible=false
    if(down)losePlayer()
    return down
  }
  function impact(hit,state,weapon){
    const lost=contact(hit,state,weapon,partner,opponent)
    cue.damage=opponent.damage
    if(!lost){
      if(weapon==='missile')cue.phase='hit'
      return
    }
    loseRival('mesh',hit,weapon)
  }
  function loseRival(cause,hit,weapon){
    if(!net)duel?.finish(true,weapon??cause,pilot)
    playback??={active:false}
    streak.fade(0)
    cue.after=0
    cue.touch=cause
    if(cause==='mesh')cue.hits++
    cue.damage=1
    sight.reset()
    threat.reset()
    flarePop.clear()
    unlock()
    cue.phase='destroyed'
    attack.reset()
    cue.incoming=false
    if(world){
      if(follow){streak.clear();fan.clear()}
    }
    else if(hit)explosion.start(hit,Math.max(1,cue.distance/280))
    partner.visible=false
  }
  function finishOnline(){
    const {won,cause}=duel.result
    netArt.reset()
    if(!won||!['ground','water','debris','missile','gun'].includes(cause))return
    net.poll()
    net.advance(0,cue,true)
    point.set(opponent.east-pilot.east,opponent.altitude-pilot.altitude,opponent.south-pilot.south)
    partner.position.copy(point)
    partner.rotation.set(opponent.pitch+.013,opponent.heading,opponent.bank,'YXZ')
    if(cause==='ground'||cause==='water'){
      opponent.impact={water:cause==='water'}
      surfaceLoss(opponent,partner)
      loseRival(cause)
    }else{
      const at=opponent.wound??new T.Vector3()
      const where=at.clone().applyQuaternion(partner.quaternion).add(point)
      world?.destroy(partner,opponent,at,where.clone().add(new T.Vector3(pilot.east,pilot.altitude,pilot.south)))
      sound('breakup',point.x,point.length(),{weapon:cause,own:false,severity:1})
      loseRival('mesh',where,cause)
    }
  }
  function animateRound(dt,state){
    const decoys=squad?squad.target.art:net?netArt:fan
    if(!playback.active){
      if(!app.bay.cutToLight(releasePoint,releasePose))return
      playback.active=true
      glint.start(releasePoint,duel?releasePose:craft.quaternion,cue.distance,decoys.stars)
      net?.launch(state,releasePoint,releasePose)
      contacts.reset()
      streak.draw(glint.pos,0)
      return
    }
    const result=glint.step(dt,point,decoys.stars,sparkSize,contacts,duel?state:null,app.ground)
    streak.draw(glint.pos,dt)
    if(!result){
      net?.move(state,glint.pos,dt,glint.chosen<0)
      return
    }
    net?.finish(state,glint.pos,result)
    streak.fade(0)
    cue.after=0
    cue.touch=result.touch||'none'
    if(result.touch==='mesh'){
      impact(result.face,state,'missile')
    }else if(result.touch==='spark'){
      decoys.snuff(result.index)
      cue.phase='decoy'
      explosion.start(glint.pos,sparkSize*.34,{worldSpace:true})
      sound('decoy',glint.pos.clone().applyMatrix4(camera.matrixWorldInverse).x,glint.pos.length())
    }else cue.phase='missed'
  }
  function select(kind){
    if(kind===cue.kind)return
    cue.limit=limits[kind]
    cue.kind=kind
    unlock()
    if(!playback)cue.phase='pending'
    sync()
  }
  function track(dt,side,rise){
    const had=cue.locked
    cue.lost=Math.max(0,cue.lost-dt)
    // Keep the same play window across aspect ratios and zoom levels.
    const outside=Math.hypot(side/.212,rise/.21)>1
    if(cue.covered||cue.off||cue.distance>cue.limit||outside){
      cue.progress=0
      cue.locked=false
      cue.tracking=cue.covered?'hidden':cue.off?'edge':cue.distance>cue.limit?'far':'outside'
      if(had){cue.breaks++;cue.lost=.72}
    }else{
      cue.progress=Math.min(1,cue.progress+dt/.46)
      cue.locked=cue.progress===1
      cue.tracking=cue.locked?'locked':'focus'
      if(!had&&cue.locked){
        cue.lost=0
        sound('lock')
      }
    }
    if(!playback)cue.phase=cue.tracking
  }
  function frame(state,dt,motion,traces,i,n){
    if(duel?.result||squad?.display.dead.has(squad.target.slot))return
    art.step(dt,motion,origin,pilot.view)
    fan.step(dt,duel?motion:null)
    if(playback&&cue.phase!=='outbound'){
      cue.after+=dt
      streak.fade(dt)
      if(cue.phase==='destroyed'){
        if(cue.after<3.15||follow&&world?.tracking)return
        clearRound()
      }else if(cue.after>=1.25){
        playback=null
        cue.phase=cue.tracking
      }
    }
    // World-space motion is independent of the chase camera and the player.
    const fresh=!opponent
    if(fresh)opponent=duel?spawnDuelRival(1-app.plane,state,app.ground):
      spawnRival(1-app.plane,state,preset,app.ground,drill)
    // Decisions use only the last visible sample, or the search estimate.
    const target=sight.target??state
    const aft=(opponent.east-target.east)*Math.sin(target.heading)+(opponent.south-target.south)*Math.cos(target.heading)
    const shot=cue.phase==='outbound'&&playback?.active
    const action=net?null:duel?
      rival.step(dt,!sight.blind&&cue.locked,shot,cue.distance<=lightBand,target,opponent,app.ground,
        shot?glint.pos.distanceTo(point):Infinity,sight.breakaway):
      rival.step(dt,!sight.blind&&cue.locked,!sight.blind&&cue.phase==='outbound',
        !sight.blind&&cue.distance<=lightBand,target,opponent,aft>65&&preset>=0?-210:preset)
    // Measure the same world motion used by the aircraft, independent of
    // camera movement and any player-relative origin shifts.
    const {east,altitude,south}=opponent
    const sweep=!fresh&&traces?.some(p=>p.swept)
    const events=squad?squad.advance(dt,state,cue,sweep):net?.poll()
    if(net&&!squad)net.advance(dt,cue)
    if(!net&&!fresh)advanceFlight(opponent,action,dt,app.ground,fleet.get(opponent.plane)?.hull)
    if(opponent.impact){
      surfaceLoss(opponent,partner)
      loseRival(opponent.impact.water?'water':'ground')
      return
    }
    if(fresh){
      const horizontal=opponent.speed*Math.cos(opponent.pathAngle)
      cue.vx=-Math.sin(opponent.heading)*horizontal
      cue.vy=opponent.speed*Math.sin(opponent.pathAngle)
      cue.vz=-Math.cos(opponent.heading)*horizontal
    }else if(dt>0&&!net){
      cue.vx=(opponent.east-east)/dt
      cue.vy=(opponent.altitude-altitude)/dt
      cue.vz=(opponent.south-south)/dt
    }
    point.set(opponent.east-state.east,opponent.altitude-state.altitude,opponent.south-state.south)
    const d=point.length()
    cue.distance=Math.round(d)
    if(sweep&&!squad){
      partner.updateMatrixWorld()
      before.copy(partner.matrixWorld).invert()
    }
    partner.position.copy(point)
    cue.yaw=opponent.heading
    partner.rotation.set(opponent.pitch+.013,opponent.heading,opponent.bank,'YXZ')
    partner.scale.setScalar(1)
    cue.covered=squad?squad.target.contact.covered:!!net?.stale||screened(app.ground,state,point.x,point.y,point.z)
    if(!net)sight.observe(dt,state,opponent,cue.covered,d,preset===-620||preset>=0&&!drill,!!duel)
    else if(!squad)netArt.alert(dt,cue,cue.covered?0:net.lock,state,partner)
    cue.brakeHint=cue.onTail&&d<950&&state.speed>Math.max(150,pilot.stallSpeed*1.8)
    partner.visible=!cue.covered
    if(defendStep(dt,state,events))return
    cue.dx=point.x;cue.dy=point.y;cue.dz=point.z
    local.copy(point).applyMatrix4(camera.matrixWorldInverse)
    cue.behind=local.z>=0
    local.z=-Math.max(.01,Math.abs(local.z))
    local.applyMatrix4(camera.projectionMatrix)
    cue.x=.5+.5*local.x;cue.y=.5-.5*local.y
    cue.size=clamp(3.6*partner.scale.x*camera.projectionMatrix.elements[5]/d,0,.12)
    cue.off=cue.behind||cue.x<.033||cue.x>.967||cue.y<.045||cue.y>.955
    // The ownship sample above follows the airframe over both verticals.
    // Test the target against its nose even when the chase camera is abeam.
    local.copy(point).applyQuaternion(inverseBody.copy(own.shell.quaternion).invert())
    track(dt,Math.atan2(-local.x,-local.z),Math.atan2(local.y,Math.hypot(local.x,local.z)))
    if(action?.flash&&partner.visible){
      sparkSize=duel?1:d/255
      fan.start(point,sparkSize,fanPose.setFromAxisAngle(upAxis,opponent.heading))
      sound('flare')
    }
    if(sweep&&(squad||partner.visible)){
      for(const p of traces){
        if(!p.swept)continue
        from.lerpVectors(p.last,p.point,i/n)
        to.lerpVectors(p.last,p.point,(i+1)/n)
        const other=squad?.probe(from,to)
        const hit=squad?other?.hit:contacts.probe(from,to,before)
        if(!hit)continue
        p.age=2;p.swept=false
        if(other)contact(hit,state,'gun',other.peer.shell,other.peer.rival,other.peer.slot)
        else impact(hit,state,'gun')
        if(cue.phase==='destroyed')return
      }
    }
    if(cue.phase==='outbound')animateRound(dt,state)
  }
  function play(){
    if(pilot.integrity?.down)return
    if(!light.ready){
      if(!light.count)note(net?t('FLR 0 · Out of flares'):t('FLR 0 · Press L to restart practice'))
      else if(cue.phase==='destroyed')note(t('Next target approaching'))
      else if(light.phase==='idle'&&enabled)note(t('Flares · Wait until a jet or missile is within 600 m'))
      return
    }
    counts[app.plane]--
    light.count=counts[app.plane]
    light.ready=false
    age=0;opened=false
    light.phase='opening'
    light.cool=2.8
    sound('unfold')
    sync()
  }
  function step(state,dt,motion,kind){
    state.watching=false
    state.ruin=null
    follow=!!duel||watching&&enabled&&state.view===0
    state.focus=null
    state.light=null
    if(!state.flight)return
    if(net&&!duel.result&&!state.integrity?.down)net.capture(dt,state,motion)
    if(net&&!squad&&duel.result&&cue.phase!=='destroyed'&&cue.phase!=='down')finishOnline()
    app.lightPanel.anchor.getWorldPosition(origin)
    // In free flight a fallback surface blast has no combat substeps.
    if(!enabled||!partner)explosion?.step(dt,motion)
    if(state.impact&&!state.integrity?.down&&!duel?.result){
      surfaceLoss(state,fleet.get(state.plane)?.shell)
      losePlayer()
    }
    if(enabled){
      select(kind)
      if(partner){
        camera.updateMatrixWorld()
        const h=dt/state.stepCount
        for(let i=0;i<state.stepCount;i++){
          const sample=state.steps[i]
          // A smoke cloud outlives the launch cooldown. Advance it even
          // during the next shot or the aftermath, before new collisions.
          explosion.step(h,sample.motion)
          flarePop.step(h,sample.motion)
          world?.advance(h)
          if(!state.integrity?.down)frame(sample,h,sample.motion,state.burst?.traces,i,state.stepCount)
        }
      }
      if(!state.integrity?.down)state.focus=cue
    }
    const lost=state.integrity?.down
    if(world&&squad)squad.otherEngines(world.engineSmoke,dt)
    world?.step(dt,state,opponent,partner,lost||follow&&cue.phase==='destroyed',!!(enabled&&partner),!!duel?.result)
    if(!lost&&state.integrity?.down&&own){
      // A secondary debris impact can also finish an already damaged jet.
      const at=state.wound
      world.destroy(own.shell,state,at,at.clone().applyQuaternion(own.shell.quaternion)
        .add(new T.Vector3(state.east,state.altitude,state.south)))
      attack.reset()
      sound('breakup',at.x,0,{own:true,weapon:'debris',zone:'body',severity:1})
      losePlayer()
    }
    if(state.integrity?.down){
      craft.visible=false
      if(state.impact){
        // Keep the last safe view when the debris simulation retires.
        if(world?.tracking){
          lossView??={eye:new T.Vector3(),rotation:new T.Quaternion()}
          lossView.eye.copy(camera.position)
          lossView.rotation.copy(camera.quaternion)
          lossView.fov=camera.fov
        }else{
          if(lossView){
            camera.position.copy(lossView.eye)
            camera.quaternion.copy(lossView.rotation)
            camera.fov=lossView.fov
            camera.updateProjectionMatrix()
          }else{
            camera.position.set(0,Math.max(35,app.ground(state.east,state.south+21)+9-state.altitude),21)
            camera.lookAt(0,0,0)
          }
          camera.updateMatrixWorld()
        }
      }
    }
    damage=state.damage
    state.light=light
    if(app.lightDetail&&!query.has('manual')&&!auto&&state.elapsed>=1.45){
      auto=true
      play()
    }
    if(state.integrity?.down&&light.phase!=='idle'){
      app.lightPanel.set(0,0)
      light.phase='idle'
    }
    if(light.phase!=='idle'){
      age+=dt
      const open=smooth(age,0,.25)*(1-smooth(age,.88,1.2))
      const glow=smooth(age,.21,.28)*(1-smooth(age,.53,.84))
      app.lightPanel.set(open,glow)
      if(age>=.27&&!opened){
        opened=true
        art.emit(origin)
        if(net)net.flare(origin.clone().applyQuaternion(craft.quaternion.clone().invert()))
        sound('flare')
      }
      light.phase=age<.27?'opening':age<.88?'glow':age<1.2?'closing':age<2.8?'cooldown':'idle'
      light.cool=Math.max(0,2.8-age)
    }
    if(!enabled||!partner)art.step(dt,motion,origin,state.view)
    const closing=net?threat.ui.active:threat?.closing
    light.ready=!state.integrity?.down&&light.count>0&&light.phase==='idle'&&(!enabled||!!partner&&cue.phase!=='destroyed'&&(cue.distance<=lightBand||closing&&threat.ui.gap<=lightBand))
    if(net&&!duel.result&&!state.integrity?.down)net.transmit(dt,state,cue.progress)
    sync()
  }
  function canPlay(kind){return enabled&&partner&&!playback&&cue.kind===kind&&cue.locked}
  return {prepare,preparePlayer,deployTeam,cycleTarget,eliminated,get hull(){return fleet.get(app.plane)?.hull},watch,toggle,reset,play,step,canPlay,beginRound,select,
    // Camera coordinates supply bearing. World velocity supplies Doppler,
    // so switching views never creates a spurious high-speed pass.
    get traffic(){
      if(!enabled||!opponent||!partner||cue.phase==='destroyed'||cue.phase==='down')return null
      const {speed,power,normalG,bankRate,aoa,separation,damage}=opponent
      const {dx,dy,dz,vx,vy,vz,covered}=cue
      local.copy(partner.position).applyMatrix4(camera.matrixWorldInverse)
      return {plane:opponent.plane,speed,power,normalG,bankRate,aoa,separation,damage,
        dx,dy,dz,vx,vy,vz,covered,x:local.x,y:local.y,z:local.z}
    },
    get outgoing(){return playback?.active&&cue.phase==='outbound'?glint.pos:null},
    get intermission(){return cue.phase==='destroyed'},get busy(){return !!playback},get enabled(){return enabled}}
}
