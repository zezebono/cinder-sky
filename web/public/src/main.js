import {t,language,setLanguage,bindText} from './i18n.js'
import {passAudio} from './passAudio.js'
import {createOrdnanceAudio} from './ordnanceAudio.js'
import {createImpactAudio} from './impactAudio.js'
import {createTrafficSound} from './trafficAudio.js'
import {createRadio} from './radio.js'
import {createMix} from './mix.js'
import {createFlightSound} from './flightSound.js'
import {asset} from './asset.js'
import {vapour as createVapour} from "./vapour.js"
import {createScene,climates,planes} from './render.js'
import {rig,keys} from './camera.js'
import {createBurst} from './burst.js'
import {createBurstAudio} from './burstAudio.js'
import {createHUD} from './hud.js'
import {createRehearsal} from './rehearsal.js'
import {createMatch,showMatch} from './match.js'
import {createLobby} from './lobby.js'
import {createRoomPanel} from './roomPanel.js'
import {createControlSettings,supportsTouch} from './controlSettings.js'
import {createTiltControls} from './tiltControls.js'
import {createGamepad,padGestures} from './gamepad.js'
import {padMenu} from './padMenu.js'
import {takeHit,repairFlight} from './integrity.js'
import {flightTaps,beginManeuver} from './maneuvers.js'

const $=id=>document.getElementById(id)
const early=window.cinderBriefing
if(!early)for(const button of $('views').children)button.dataset.gallery=button.textContent
const translateUI=early?.translateUI??bindText(document.documentElement)
if(!early)translateUI()
const query=new URLSearchParams(location.search)
const review=location.protocol!=='file:'&&(query.has('studio')||query.has('replay')||query.has('qaFrame')||query.has('pass'))
const recordCues=query.has('recordCues')
let replay
function soundMarker(name){
  replay?.sound(name)
  if(recordCues)window.dispatchEvent(new CustomEvent('rainline:cue',{detail:name}))
}
let previewOnce=query.has('duel')&&query.has('auto')
const start=document.documentElement.dataset.start
const taps=flightTaps()
const controlView=['stick','throttle'].includes(query.get('controls'))?query.get('controls'):null
// Older bookmarks and portable builds used "harbour" for the low pass.
const lowPass=query.has('lake')||query.has('harbour')||start==='lake'||start==='harbour'
// Keep shared flight views working when the hosted home page opens the briefing.
const flightView=start==='match'&&['view','course','sky','jet','damage','clean','panel','prism'].some(key=>query.has(key))
const flightStart=start==='flight'||start==='maneuvers'||lowPass||flightView||query.has('maneuvers')||query.has('duel')||query.has('flare')
if(flightStart&&!query.has('inspect')&&!controlView)query.set('fly','')
const homeBriefing=start==='match'&&!query.has('fly')&&!query.has('inspect')&&!controlView
const stage=$('stage'),load=$('load'),progress=$('progress')
const restart=$('restart')
const hud=createHUD($('hud'))
if(query.get('kind')==='short')hud.switchKind()
// Keep existing cockpit bookmarks (view=4) independent of button order.
const views=[...$('views').children].map(button=>({
  button,id:Number(button.dataset.view),gallery:button.dataset.gallery
}))
const viewIds=views.map(v=>v.id)
let app,camera,skyButtons=[],messageTimer
let phase='',round=null,after=0,matchView=0
let lobby=null,quitUntil=0,roomPanel
const touchKeys=new Map(),keyboard=new Set(),flightInputs={keyboard}
const gestures=padGestures()
const stagePointers=new Map()
let pad,settings,tilt,cleanTimer
const effects=new Map()
const volumes={unfold:.22,boom:.68,impact:.66,splash:.56,ground:.40}
const pulseAudio=createBurstAudio()
let ordnance,listenerPoint,trafficSound,impacts
let burst,practice,audible=false,ear,mix,score,scoreGain,flightSound,suspendTimer
const accents=new Set()
const radio=review?null:createRadio()
const calls={lock:'lock',painted:'painted',hostileLaunch:'inbound',stall:'stall',flare:'flare',pass:'evaded'}
function gameLanguage(next){
  setLanguage(next)
  translateUI()
  settings?.refresh()
  tilt?.refresh()
  $('language').textContent=language.toUpperCase()
  $('textLanguage').value=language
  updateAudioLabel()
  for(const [i,button] of skyButtons.entries()){
    const label=t(climates[i][0])
    button.title=label+' ('+(i+1)+')'
    button.setAttribute('aria-label',label)
  }
  delete document.body.dataset.bay
  update()
  if(phase!=='ready')refreshMatch()
  $('practice').textContent=t(practice.enabled?'End drill':'Practice')
  note('')
  radio.refresh()
}
function baySound(name,side,kind){
  replay?.sound(name)
  if(audible&&!document.hidden&&!$('guide').open){
    ordnance.play(name,side,kind,camera.state.view===4)
    if(name==='whoosh')radio.say(kind)
  }
}
function playAccent(name,side,gap,info){
  if(name==='unfold'||name==='impact'||name==='pop'||name==='splash'||name==='ground')return playCue(name)
  soundMarker(name)
  if(!audible||document.hidden||$('guide').open)return
  if(!ear||ear.state!=='running')return
  if(calls[name])radio.say(calls[name])
  if(name==='hit'||name==='breakup'||name==='decoy'){
    if(name==='hit')radio.say(info?.own?'damage':'hit')
    if(name==='breakup'&&!info?.own&&!info?.ally&&['gun','missile'].includes(info?.weapon))radio.say('kill')
    return impacts.play(name,side,gap,camera.state.view===4,info)
  }
  if(['hostileLaunch','hostileGun','graze'].includes(name))
    return ordnance.play(name,side,'medium',camera.state.view===4,gap)
  if(name!=='flare'){
    const spatial=name==='approach'||name==='pass'
    const stop=passAudio(ear,name,side,gap,camera.state.view===4,spatial?mix.effects:mix.alerts,info)
    if(name==='warning'||name==='painted')mix.warn(name)
    if(!stop)return
    accents.add(stop)
    setTimeout(()=>accents.delete(stop),1850)
    return ()=>{if(accents.delete(stop))stop()}
  }
  const start=ear.currentTime
  for(const [i,hz] of [440,590,880].entries()){
    const t=start+i*.054
    const voice=ear.createOscillator(),volume=ear.createGain()
    voice.type='triangle'
    voice.frequency.setValueAtTime(hz,t)
    voice.frequency.exponentialRampToValueAtTime(hz*1.67,t+.15)
    volume.gain.setValueAtTime(0,t)
    volume.gain.linearRampToValueAtTime(.038,t+.008)
    volume.gain.exponentialRampToValueAtTime(.0001,t+.41)
    voice.connect(volume).connect(mix.effects)
    const stop=()=>voice.stop()
    accents.add(stop)
    voice.onended=()=>accents.delete(stop)
    voice.start(t);voice.stop(t+.43)
  }
}
function stopFire(){
  burst?.stop()
  pulseAudio.hush()
  $('gun').setAttribute('aria-pressed','false')
  $('hud').dataset.firing='false'
}
// A media element may be attached to only one source node. Keep both
// the element and its trim for repeats, including file:// blob assets.
function route(clip,bus,level){
  const trim=ear.createGain()
  trim.gain.value=level
  ear.createMediaElementSource(clip).connect(trim).connect(bus)
  return trim.gain
}
function addVoice(name){
  const clip=new Audio(asset('./audio/'+(name==='pop'?'impact':name)+'.m4a'))
  if(name==='pop'){clip.preservesPitch=false;clip.playbackRate=1.43}
  const voice={clip,level:route(clip,mix.effects,volumes[name]??.25)}
  if(!effects.has(name))effects.set(name,[])
  effects.get(name).push(voice)
  return voice
}
function playCue(name){
  soundMarker(name)
  if(!audible||document.hidden||$('guide').open)return
  // Let consecutive impacts overlap without accumulating a voice per fragment.
  const pool=effects.get(name)
  const limit=name==='impact'||name==='pop'?2:1
  let voice=pool?.find(v=>v.clip.paused||v.clip.ended)
  if(!voice){
    if(!pool||pool.length<limit)voice=addVoice(name)
    else voice=pool.reduce((a,b)=>a.clip.currentTime>b.clip.currentTime?a:b)
  }
  const {clip,level}=voice
  if(name==='boom')level.value=camera.state.view===4?.29:volumes.boom
  if(name==='impact')level.value=camera.state.view===4?.38:volumes.impact
  clip.currentTime=0
  clip.play().catch(()=>{})
}
function pauseEffects(){
  for(const pool of effects.values())for(const {clip} of pool)clip.pause()
}
function hush(fade=false){
  radio?.reset()
  flightSound?.()
  trafficSound?.()
  impacts?.hush()
  ordnance?.hush()
  pulseAudio.hush()
  for(const stop of accents)stop()
  accents.clear()
  if(!fade)pauseEffects()
}
function syncBay(){
  const phase=app.bay.phase
  const busy=phase!=='idle'
  const button=$('launch')
  button.disabled=busy||$('switch').disabled||practice.busy||!!camera.state.integrity?.down||(camera.state.flight&&!hud.hasStock(app.plane))
  button.dataset.busy=String(practice.busy)
  const selector=$('kind')
  selector.disabled=busy||$('switch').disabled
  selector.querySelector('span').textContent=hud.kind==='short'?t('Short'):t('Medium')
  selector.dataset.kind=hud.kind
  settings?.badges(camera.state.flight)
  const toggle=$('inspect')
  toggle.hidden=camera.state.flight||camera.state.view===4
  toggle.disabled=busy||$('switch').disabled
  toggle.textContent=app.bay.inspecting?t('Close bay · O'):t('Open bay · O')
  toggle.setAttribute('aria-pressed',String(app.bay.inspecting))
  if(phase===document.body.dataset.bay)return
  document.body.dataset.bay=phase
  button.querySelector('span').textContent=({idle:t('Launch'),opening:t('Opening'),open:t('Open'),release:t('Firing'),closing:t('Closing')})[phase]
}
function changeKind(){
  if($('kind').disabled||$('switch').disabled)return
  hud.switchKind()
  practice.select(hud.kind)
  syncBay()
  note(hud.kind==='short'?t('Short range · SRM'):t('Medium range · MRM'))
}
function trigger(){
  previewOnce=false
  if($('launch').disabled||$('switch').disabled)return
  if(practice.enabled&&!practice.canPlay(hud.kind)){
    note(round?t('Wait for a red LOCK'):practice.intermission?t('Next target approaching'):t('Practice · Wait for a red LOCK'))
    return
  }
  if(app.bay.start(hud.kind)&&practice.enabled)practice.beginRound()
  syncBay()
}
function resetBay(refill=true){
  taps.reset()
  camera.state.maneuver=null
  practice?.reset(refill)
  burst.reset(refill)
  stopFire()
  hush()
  app.bay.cancel()
  syncBay()
}
const fail=err=>{
  console.error(err)
  if(!load.hidden)progress.textContent=t('Game failed to load. Refresh the page to retry.')
  else note(t('Could not open the file. Try again.'))
}
function note(label){
  clearTimeout(messageTimer)
  $('notice').textContent=label
  messageTimer=setTimeout(()=>$('notice').textContent='',2000)
}
function emptyGun(){
  note(lobby?t('Out of cannon rounds'):t('Out of cannon rounds · Press N or L to restart'))
}
function syncAudio(){
  if(!ear)return
  const paused=!audible||document.hidden||$('guide').open||phase==='paused'||phase==='result'||phase==='eliminated'
  clearTimeout(suspendTimer)
  mix.mute(paused)
  radio?.audio(ear,mix,!paused)
  if(paused){
    // Fade first so pausing a loud engine cannot leave a click or a frozen
    // warning waiting to finish on the next unmute.
    hush(true)
    suspendTimer=setTimeout(()=>{
      suspendTimer=0
      pauseEffects()
      score.pause()
      ear.suspend().catch(()=>{})
    },70)
    return
  }
  if(suspendTimer){pauseEffects();suspendTimer=0}
  ear.resume().catch(()=>note(t('Unable to play sound')))
  if(score.paused)score.play().catch(error=>{
    if(error.name!=='AbortError')note(t('Unable to play music'))
  })
}
function toggleAudio(){
  if(!ear){
    try{
      ear=new AudioContext({latencyHint:'interactive'})
      mix=createMix(ear)
      flightSound=createFlightSound(ear,mix.flight)
      pulseAudio.unlock(ear,mix.gun)
      ordnance=createOrdnanceAudio(ear,mix.effects)
      impacts=createImpactAudio(ear,mix.effects)
      listenerPoint=app.camera.position.clone()
      score=new Audio(asset('./audio/score.m4a'))
      score.loop=true
      scoreGain=route(score,mix.music,$('music').checked?.23:0)
      for(const name of ['boom','impact','splash','ground'])addVoice(name)
    }catch(error){
      console.warn('Audio unavailable',error)
      ear?.close().catch(()=>{})
      ear=null
      effects.clear()
      return note(t('Audio is unavailable in this browser'))
    }
  }
  audible=!audible
  $('waves').setAttribute('d',audible?'M16 9q3 3 0 6m3-9q6 6 0 12':'m16 10 5 5m0-5-5 5')
  updateAudioLabel()
  syncAudio()
  if(audible)radio.say('check')
}
function updateAudioLabel(){
  $('audio').title=(audible?t('Mute'):t('Enable sound'))+' (M)'
  $('audio').setAttribute('aria-label',audible?t('Mute'):t('Enable sound'))
}
function mark(node,on){
  node.classList.toggle('on',on)
  node.setAttribute('aria-pressed',String(on))
}
function menu(show){
  document.body.classList.toggle('controls',show)
  $('hudMenu').setAttribute('aria-expanded',String(show))
  // A Ready request can change the match phase behind the room dialog.
  // Keep its D-pad focus visible while the server confirms the selection.
  if(!show&&!$('rooms').open&&document.body.classList.contains('padNav')){
    document.body.classList.remove('padNav')
    stage.focus({preventScroll:true})
  }
}
function update(){
  const {view,flight}=camera.state
  const [name,alias]=planes[app.plane]
  document.body.classList.toggle('inside',view===4)
  document.body.classList.toggle('airborne',flight)
  $('hud').hidden=!flight||!!(app.detail&&view===0)
  $('jet').textContent=name
  $('alias').textContent=alias
  $('other').textContent=planes[1-app.plane][0]
  $('weather').innerHTML='<b>0'+(app.sky+1)+' / 06</b>'+t(climates[app.sky][0])
  skyButtons.forEach((b,i)=>mark(b,i===app.sky))
  views.forEach(({button,id,gallery})=>{
    button.textContent=t(flight?(button.dataset.flight??gallery):gallery)
    if(flight&&app.detail&&id===0)button.textContent=t('Detail')
    mark(button,id===view)
  })
  $('info').textContent=flight?t('S pitch up · W pitch down · A D bank · Shift boost · E brake · R recenter · L restart'):t('Mountain Lake · Drag to rotate · Scroll to zoom')
  if(view===4&&!flight)$('info').textContent=t('[ stick · ] throttle · R recenter · Drag or scroll to look around')
  const group=$(flight?'flightActions':'galleryActions')
  if($('loadout').parentElement!==group)group.prepend($('loadout'))
  syncBay()
  $('panel').hidden=flight
  $('flying').hidden=!flight
  if(phase==='ready')refreshMatch()
  document.body.dataset.scene=planes[app.plane][2]+'-'+app.sky+'-'+view
}
async function changePlane(){
  if(round||lobby?.room||$('switch').disabled||camera.state.integrity?.down)return
  if(camera.state.maneuver?.loop)return note(t('Finish the loop before switching aircraft'))
  previewOnce=false
  const stayOpen=app.bay.inspecting&&!camera.state.flight
  const paired=practice.enabled
  if(paired)practice.toggle(false)
  $('switch').disabled=true
  if(phase==='ready')refreshMatch()
  resetBay(false)
  $('gun').disabled=true
  $('other').textContent='···'
  try{
    await app.aircraft(1-app.plane)
    repairFlight(camera.state)
    practice.reset(false)
    if(paired&&camera.state.flight)practice.toggle(true)
    else if(camera.state.flight)practice.preparePlayer()
    if(!camera.state.flight&&!prepared.has(app.plane)){
      await prepareEffects()
    }
    if(stayOpen)app.bay.inspect()
  }
  finally{
    $('switch').disabled=$('gun').disabled=false
    update()
    if(phase==='ready')stage.focus({preventScroll:true})
  }
}
function view(i){
  if(i===4&&app.bay.inspecting)app.bay.cancel()
  camera.home(i);update()
}
function nextView(){
  const index=viewIds.indexOf(camera.state.view)
  view(viewIds[(index+1)%viewIds.length])
}
function inspectControl(name,snap=false){
  if(camera.state.view!==4)view(4)
  camera.focusControl(name,snap)
}
function inspect(){
  if(camera.state.flight||camera.state.view===4||$('switch').disabled||app.bay.phase!=='idle')return
  if($('guide').open)guide()
  app.bay.inspect()
  syncBay()
}
function flight(){
  if(phase==='live'&&lobby)return pauseMatch()
  if(phase)return leaveMatch()
  const inside=camera.state.view===4
  resetDevices()
  practice.toggle(false)
  resetBay()
  menu(false)
  hud.reset()
  document.body.dataset.boom='0'
  document.body.dataset.sonic='false'
  camera.travel(!camera.state.flight)
  if(camera.state.flight)practice.preparePlayer()
  if(inside)camera.home(4)
  update();syncAudio()
  if(camera.state.flight&&audible)radio.say('clear')
}
function refreshMatch(){
  showMatch(phase,planes[app.plane][0],planes[1-app.plane][0],round,lobby)
}
function matchScreen(next){
  if($('guide').open&&$('guide').classList.contains('padOnly'))$('guide').close()
  const start=next==='live'&&phase!=='paused'
  phase=next
  quitUntil=0
  menu(false)
  document.body.classList.remove('clean')
  keys.clear()
  resetDevices()
  taps.reset()
  stopFire()
  note('')
  refreshMatch()
  if(next!=='aftermath')syncAudio()
  if(start)radio?.say('engage')
  if(next==='aftermath'&&round?.result&&!round.result.finalPair)radio?.say(round.result.won?'win':'loss')
  stage.focus({preventScroll:true})
}
function leaveMatch(){
  lobby?.close()
  if(lobby?.size)hud.reset()
  lobby=null
  round=null
  matchScreen('')
  if(camera.state.flight)flight()
  view(0)
}
function briefing(online=false,size=0){
  if(app.detail||$('switch').disabled)return
  if(!phase)matchView=camera.state.flight||camera.state.view===4?camera.state.view:0
  if(phase||camera.state.flight)leaveMatch()
  previewOnce=false
  app.bay.cancel()
  view(0)
  // Leave room for the lake and the orders below the aircraft.
  camera.zoom(.65)
  if(online)lobby=createLobby({
    size,
    onRoom(snapshot){
      // A finished room is immediately available for rematches. Keep the
      // result on screen until this pilot chooses to return to the room.
      if(round?.result||phase==='loading')return
      roomPanel.show(snapshot)
      const me=snapshot.players.find(p=>p.slot===snapshot.slot)
      roomPanel.busy(lobby.room.changing||me.ready!==lobby.room.readyRequested)
    },
    onNotice(message){roomPanel.notice(message)},
    screen(next){
      if(next==='countdown'&&$('guide').open)guide()
      if(size&&next==='countdown'){
        if(lobby.custom)roomPanel.hide()
        try{practice.deployTeam()}catch(error){
          console.error(error)
          lobby.end('Could not prepare the squadron. Reconnect to try again.')
          return
        }
      }
      matchScreen(next)
      if(next==='live')syncBay()
    },
    onEliminated(event){
      const room=lobby.room
      practice.eliminated(event)
      if(event.slot===room.slot){
        app.bay.cancel()
        flightSound?.()
        matchView=camera.state.view
        if(event.cause==='quit'||event.cause==='boundary'||phase!=='live')matchScreen('eliminated')
        else{
          if(camera.state.view!==0)view(0)
          after=0
          matchScreen('aftermath')
        }
      }else if(phase==='eliminated'||phase==='countdown')refreshMatch()
      else if(phase==='live'){
        const survival=room.mode==='survival'
        const ally=!survival&&event.slot%2===room.slot%2
        const name=survival?'P'+(event.slot+1):(event.slot%2?'RED ':'BLUE ')+(1+Math.floor(event.slot/2))
        const left=event.cause==='quit'||event.cause==='boundary'
        note(t(ally?(left?'Ally {name} left':'Ally {name} down'):(left?'Enemy {name} left':'Enemy {name} down'),{name}))
      }
    },
    onResult(event){
      round.confirm(event.won,event.cause,camera.state,event)
      if(phase==='eliminated')return matchScreen('result')
      if(phase==='countdown')matchScreen('live')
    },
    onEnd(){
      if(lobby.custom&&$('rooms').open){
        const message=lobby.error
        briefing(true,1)
        roomPanel.error(message)
        return
      }
      // A peer may leave immediately after a win, before our replay ends.
      if(round?.result)return refreshMatch()
      round=null
      if(size)hud.reset()
      practice.toggle(false)
      resetBay()
      camera.travel(false)
      view(0)
      matchScreen('ended')
    }
  })
  matchScreen('ready')
  if(!early||online||load.hidden)practice.prepare()
}
function enterRoom(custom){
  briefing(true,1)
  roomPanel.pending()
  lobby.enter(custom,planes[app.plane][2])
}
function openInvitation(jet,sky){
  const fragment=new URLSearchParams(location.hash.slice(1))
  const join=fragment.get('join'),room=fragment.get('room')
  if(join===null&&room===null)return false
  // Reusing a tab can change just the fragment. Never drop a current
  // connection or interrupt a flight in response to that navigation.
  const busy=lobby?.room||camera.state.flight||$('switch').disabled||
    (phase&&phase!=='ready'&&phase!=='ended')
  if(!busy&&room===null&&(jet!==app.plane||sky!==app.sky)){
    // A hangar change left this tab out of sync with the duel invitation.
    // Boot the linked jet and sky together before taking the guest seat.
    location.reload()
    return true
  }
  history.replaceState(history.state,'',location.pathname+location.search)
  if(busy){
    const message=t('Return to the hangar and reopen the invitation.')
    if($('rooms').open)roomPanel.notice(message)
    else note(message)
    return true
  }
  if($('rooms').open)roomPanel.hide()
  if(room!==null)enterRoom({id:room})
  else{
    briefing(true)
    lobby.connect(planes[app.plane][2],app.sky,join)
  }
  return true
}
function returnToRoom(){
  round=null
  practice.toggle(false)
  hud.reset()
  resetBay()
  camera.travel(false)
  view(0)
  matchScreen('ready')
  if(lobby.snapshot)roomPanel.show(lobby.snapshot)
  else roomPanel.pending()
}
function roomReady(ready){
  if(!lobby?.custom||!lobby.room||phase==='loading'||$('switch').disabled)return
  if(!ready){
    if(!lobby.room.ready(false))return
    roomPanel.busy(true)
    return
  }
  roomPanel.busy(true)
  engage()
}
async function copyInvite(){
  const link=$('inviteLink')
  const invite=lobby.invite
  try{
    await navigator.clipboard.writeText(invite)
    if(lobby?.invite===invite)note(t('Invitation copied. Share the link with a friend.'))
  }catch{
    if(lobby?.invite!==invite)return
    link.focus()
    link.select()
    note(t('Copy the selected link to invite a friend.'))
  }
}
function commit(){
  if(phase==='paused')return pauseMatch()
  if(lobby){
    if(lobby.error)return briefing(true,lobby.size)
    if(lobby.custom){
      if(phase==='result')returnToRoom()
      return
    }
    if(lobby.size){
      if(phase==='ready'||phase==='result')return engage()
      return
    }
    if(phase==='ready')return lobby.connect(planes[app.plane][2],app.sky)
    if(phase==='waiting')return copyInvite()
    if(phase!=='paired'&&phase!=='result')return
  }
  return engage()
}
async function engage(){
  if(!phase||phase==='loading'||$('switch').disabled)return
  if(phase==='live'||phase==='paused')matchView=camera.state.view
  if(lobby?.size&&!lobby.custom)lobby.prepare(planes[app.plane][2])
  const attempt=round=createMatch(lobby?.room)
  const current=()=>round===attempt
  matchScreen('loading')
  if(lobby?.custom&&lobby.room.jet!==planes[app.plane][2]){
    try{
      await app.aircraft(lobby.room.jet==='su57'?1:0,current)
    }catch{
      if(round===attempt)lobby.end('Could not load the aircraft. Try again.')
      return
    }
    if(round!==attempt)return
  }
  resetBay()
  restart.hidden=true
  if(hud.kind!=='medium')hud.switchKind()
  hud.reset()
  camera.travel(true)
  camera.state.altitude=1800
  camera.home([2,4].includes(matchView)?matchView:0)
  document.body.dataset.boom='0'
  document.body.dataset.sonic='false'
  after=0
  update()
  // Wait for the two possible airframes and the common lighting preset
  // before taking a slot. A slow download cannot delay the other pilots.
  if(lobby?.size){
    try{await app.weather(2,current)}catch{
      if(round===attempt)lobby.end('Could not load the environment. Reconnect to try again.')
      return
    }
    if(round!==attempt)return
    update()
  }
  const ready=await practice.toggle(true,false,false,false,attempt)
  // Leaving during model or physics loading invalidates this start.
  if(round!==attempt)return
  if(!ready){
    if(lobby)return lobby.end('Could not load the aircraft. Try again.')
    briefing()
    note(t('Unable to load the opponent. Try again.'))
    return
  }
  if(lobby){
    if(lobby.custom){
      matchScreen('queue')
      if(!lobby.room.ready())lobby.end('Ready signal failed. Please reconnect.')
      return
    }
    if(lobby.size)return lobby.connect(planes[app.plane][2],app.sky)
    if(!lobby.room.ready())return lobby.end('Ready signal failed. Please reconnect.')
    return matchScreen('armed')
  }
  matchScreen('live')
  syncBay()
}
function pauseMatch(fromPad=false){
  if(lobby){
    if(phase!=='live'||round.result)return
    if(performance.now()<quitUntil)return round.finish(false,'quit',camera.state)
    quitUntil=performance.now()+2000
    menu(false)
    document.body.classList.remove('clean')
    const message=t(fromPad?'Press Start again within two seconds to surrender.':
      'Press Esc or Surrender again within two seconds to confirm.')
    return note(fromPad&&document.body.dataset.padLayout==='switch'?message.replace('Start','+'):message)
  }
  if(phase==='live')matchScreen('paused')
  else if(phase==='paused')matchScreen('live')
}
function clean(){menu(false);document.body.classList.toggle('clean')}
function restartFreeFlight(){
  resetDevices()
  resetBay()
  hud.reset()
  camera.travel(true)
  document.body.dataset.boom='0'
  document.body.dataset.sonic='false'
}
function lakePass(){
  if(!camera.state.flight)flight()
  menu(false)
  restartFreeFlight()
  Object.assign(camera.state,{east:0,south:0,altitude:82,heading:0})
  camera.adjust(0,-7)
  camera.zoom(.965)
  update()
  note(t('Low pass over the lake · Press N to restart'))
}
function capture(){
  app.draw()
  let output=stage
  if(camera.state.flight&&!document.body.classList.contains('clean')){
    output=document.createElement('canvas')
    output.width=stage.width;output.height=stage.height
    const context=output.getContext('2d',{alpha:false})
    context.drawImage(stage,0,0)
    hud.update(camera.state,0,app.plane,app.bay.phase)
    context.drawImage($('hud'),0,0,stage.width,stage.height)
  }
  output.toBlob(blob=>{
    if(!blob)return note(t('Could not save the image'))
    const link=document.createElement('a')
    link.href=URL.createObjectURL(blob)
    link.download='Cinder-Sky-'+document.body.dataset.scene+'.png'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),4000)
  })
}
let priorPadSettings=false
function guide(padOnly=false){
  const dialog=$('guide')
  if(dialog.open){pad?.reset();dialog.close();return}
  if(lobby&&['armed','countdown','live','aftermath'].includes(phase)&&!(padOnly&&phase==='live')){
    return note(t('Online combat cannot be paused.'))
  }
  keys.clear();taps.reset();resetDevices();stopFire()
  // A live online flight continues while the pilot adjusts the sliders.
  // Reserve the controller for the dialog until it closes.
  flightInputs.pad=flightInputs.tilt=null
  if(padOnly){
    priorPadSettings=$('padSettings').open
    dialog.classList.add('padOnly')
    dialog.setAttribute('aria-labelledby','padTitle')
    $('padSettings').open=true
  }
  dialog.showModal()
  if(padOnly){
    dialog.scrollTop=0
    $('close').focus({preventScroll:true})
  }
  syncAudio()
}
function full(){
  if(document.fullscreenElement)document.exitFullscreen()
  else document.documentElement.requestFullscreen?.().catch(()=>note(t('Full screen is unavailable')))
}
function press(code,now=performance.now()){
  if(keys.has(code))return
  keys.add(code)
  if(!camera.state.flight||$('switch').disabled||$('guide').open||(!replay&&document.hidden))return
  const move=taps.press(code,keys.has('KeyE'),now)
  if(!move)return
  const reason=beginManeuver(camera.state,move,app.ground)
  if(!reason&&move==='cobra'&&camera.state.maneuver)camera.state.maneuver.key=code
  note(reason??'')
}
function release(code,now=performance.now()){
  // A tap and a fresh press may arrive between two rendered frames.
  const m=camera.state.maneuver
  if(m?.key===code&&!m.loop)m.hold=-1
  if(keys.delete(code))taps.release(code,now)
}
function specialMove(move,source,down){
  if(!down){
    if(flightInputs.pull===source){
      flightInputs.pull=null
      release(source)
    }
    return
  }
  if(!camera.state.flight||camera.state.integrity?.down||$('switch').disabled||
    (phase&&phase!=='live')||$('guide').open||document.hidden)return
  const reason=beginManeuver(camera.state,move,app.ground)
  if(!reason&&move==='cobra'&&camera.state.maneuver){
    camera.state.maneuver.key=source
    flightInputs.pull=source
  }
  note(reason??'')
}
function resetDevices(){
  pad?.reset()
  tilt?.reset()
  // A hold begun on the countdown must not hide the new flight's HUD.
  clearTimeout(cleanTimer)
  for(const id of stagePointers.keys())if(stage.hasPointerCapture(id))stage.releasePointerCapture(id)
  stagePointers.clear()
  touchKeys.clear()
  keyboard.clear()
  if(flightInputs.pull)specialMove('cobra',flightInputs.pull,false)
  // A fresh pull after a pause cannot complete a previous double tap.
  const key=camera.state.maneuver?.key
  if(key)release(key)
}
function replayInput(key,down,now){
  if(!down){
    release(key,now)
    if(key==='KeyX')burst.release(key)
    return
  }
  if(key==='KeyX')return burst.press(key)
  press(key,now)
  if(key==='KeyJ')trigger()
  if(key==='KeyQ')changeKind()
  if(key==='KeyZ')practice.play()
}
function controls(){
  window.addEventListener('pointerdown',()=>document.body.classList.remove('padNav'),true)
  roomPanel=createRoomPanel({
    create:settings=>enterRoom({settings}),
    join:id=>enterRoom({id}),
    select:(jet,team)=>{if(lobby?.room?.select(jet,team))roomPanel.busy(true)},
    ready:roomReady,
    leave:()=>{if(lobby?.custom)briefing(true,1)}
  })
  const selector=$('language')
  selector.textContent=language.toUpperCase()
  selector.onclick=()=>gameLanguage(language==='en'?'ko':'en')
  $('textLanguage').value=language
  $('textLanguage').onchange=e=>gameLanguage(e.target.value)
  $('sortie').hidden=$('combat').hidden=!!app.detail
  $('sortie').onclick=()=>briefing()
  $('combat').onclick=()=>phase==='live'?pauseMatch():briefing()
  $('soloMode').onclick=()=>{if(lobby)briefing()}
  $('onlineMode').onclick=()=>{if(!lobby||lobby.size)briefing(true)}
  $('publicMode').onclick=()=>{if(!lobby?.size)briefing(true,1)}
  for(const button of $('teamSizes').querySelectorAll('[data-size]')){
    button.onclick=()=>{if(phase==='ready')briefing(true,Number(button.dataset.size))}
  }
  window.addEventListener('rainline:target',()=>{
    if(phase==='live'&&lobby?.size>1)practice.cycleTarget()
  })
  $('inviteLink').onclick=()=>$('inviteLink').select()
  $('leaveMatch').onclick=leaveMatch
  $('commit').onclick=commit
  $('swapJet').onclick=()=>{
    if(phase==='result')briefing()
    else if(phase==='paused')engage()
    else if(phase==='ready')$('switch').click()
  }
  const music=$('music')
  const soft=$('soft')
  soft.checked=app.soft
  soft.onchange=()=>{
    app.soft=soft.checked
    if(!$('guide').open)note(soft.checked?t('Soft focus on'):t('Soft focus off'))
  }
  music.onchange=()=>{
    if(ear)scoreGain.setTargetAtTime(music.checked?.23:0,ear.currentTime,.042)
    if(!$('guide').open)note(music.checked?t('Music on'):t('Music off · Flight sounds and radio remain on'))
  }
  $('practice').hidden=!!app.detail
  $('practice').onclick=()=>{
    if(phase||!camera.state.flight||camera.state.integrity?.down||$('switch').disabled)return
    previewOnce=false
    const on=!practice.enabled
    if(on&&![0,2,4].includes(camera.state.view))view(0)
    practice.toggle(on,false,false,false)
    if(on)radio.say('practice')
    note(on?t('Lock-on practice · Q changes missile range').replace('Q',$('kind').querySelector('kbd').textContent):t('Free Flight'))
  }
  $('flare').onclick=()=>{if(camera.state.flight&&!$('switch').disabled)practice.play()}
  for(const [id,fn] of Object.entries({kind:changeKind,launch:trigger,inspect,audio:toggleAudio,switch:()=>changePlane().catch(fail),fly:flight,exit:flight,expand:full,help:()=>guide(),padHelp:()=>guide(true),close:()=>guide(),shot:capture})){
    $(id).onclick=fn
  }
  if(!document.fullscreenEnabled)$('expand').hidden=true
  $('hudMenu').onclick=()=>menu(!document.body.classList.contains('controls'))
  $('hudRange').onclick=hud.range
  views.forEach(({button,id})=>button.onclick=()=>{view(id);menu(false)})
  skyButtons=climates.map(([label],i)=>{
    const b=document.createElement('button')
    b.title=t(label)+' ('+(i+1)+')'
    b.setAttribute('aria-label',t(label))
    const thumb=new Image()
    thumb.alt='';thumb.draggable=false;thumb.src=asset('./sky/thumb-'+i+'.jpg')
    b.append(thumb)
    b.onclick=()=>{
      if(lobby?.size&&lobby.room)return
      return app.weather(i).then(update).catch(fail)
    }
    $('skyChoices').appendChild(b)
    return b
  })
  function length(){
    const [a,b]=stagePointers.values()
    return Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)
  }
  stage.onpointerdown=e=>{
    if(camera.state.flight)menu(false)
    stage.setPointerCapture(e.pointerId)
    stagePointers.set(e.pointerId,e)
    clearTimeout(cleanTimer)
    if(stagePointers.size===1)cleanTimer=setTimeout(clean,770)
  }
  stage.onpointermove=e=>{
    const old=stagePointers.get(e.pointerId)
    if(!old)return
    clearTimeout(cleanTimer)
    const prev=stagePointers.size===2?length():0
    stagePointers.set(e.pointerId,e)
    if(prev>0)camera.zoom(length()/prev)
    else if(stagePointers.size===1)camera.adjust(e.clientX-old.clientX,e.clientY-old.clientY)
  }
  stage.onlostpointercapture=stage.onpointerup=stage.onpointercancel=e=>{
    if(stagePointers.delete(e.pointerId))clearTimeout(cleanTimer)
  }
  stage.ondblclick=()=>view(camera.state.view)
  stage.onwheel=e=>{
    e.preventDefault();camera.zoom(Math.exp(-e.deltaY*(e.ctrlKey?.012:.0016)))
  }
  // Pointer capture allows several independent holds, including a finger
  // sliding off a button. One finger cannot release a keyboard command.
  const touching=code=>{
    for(const key of touchKeys.values())if(key===code)return true
    return false
  }
  for(const b of document.querySelectorAll('[data-key],[data-stunt]')){
    const {key,stunt}=b.dataset
    b.oncontextmenu=e=>e.preventDefault()
    b.onpointerdown=e=>{
      if(e.button!==0||phase&&phase!=='live')return
      b.setPointerCapture(e.pointerId)
      if(stunt)return specialMove(stunt,'touch'+e.pointerId,true)
      touchKeys.set(e.pointerId,key)
      press(key)
    }
    b.onpointerup=b.onlostpointercapture=b.onpointercancel=e=>{
      if(stunt)return specialMove(stunt,'touch'+e.pointerId,false)
      if(!touchKeys.delete(e.pointerId))return
      if(!keyboard.has(key)&&!touching(key))release(key)
      if(e.type==='pointercancel')taps.reset()
    }
    if(stunt)b.onclick=e=>{
      if(e.detail)return
      specialMove(stunt,'activate',true)
      specialMove(stunt,'activate',false)
    }
  }
  const gun=$('gun')
  function fire(id){
    if(!camera.state.flight||camera.state.integrity?.down||$('switch').disabled||$('guide').open||document.hidden)return
    if(camera.state.burst?.remaining===0)return emptyGun()
    burst.press(id)
  }
  settings=createControlSettings(()=>pad.reset())
  if(supportsTouch()){
    document.body.classList.add('touchPilot')
    tilt=createTiltControls(note)
    flightInputs.tilt=tilt.axes
  }
  function syncPad(){
    settings.badges(camera.state.flight)
    if(phase)refreshMatch()
  }
  pad=createGamepad({
    connection(state){settings.connection(state);syncPad()},
    layoutChanged(layout){settings.layoutChanged(layout);syncPad()},
    onReset(){
    burst.cancel('pad')
    gestures.reset()
    specialMove('cobra','pad',false)
  },action(button,down){
    if(!down){
      if(button===4)burst.release('pad')
      if(button===3)specialMove('cobra','pad',false)
      return
    }
    if(button===10&&!$('rooms').open)return guide(true)
    if(settings.testing)return
    if($('guide').open)return padMenu(button,$('guide'),guide,guide)
    if($('rooms').open){
      padMenu(button,$('rooms'),()=>{
        if(!$('roomLobby').hidden)$('roomReady').click()
        else if(!$('roomBrowser').hidden)$('roomCreate').click()
      },()=>$('roomClose').click())
      // Confirming a field (for example a suggested name) cannot also
      // submit the form through Start in the same controller sample.
      if(button===0||!$('rooms').open)pad.reset()
      return
    }
    if(phase&&phase!=='live'){
      if(phase==='aftermath'||phase==='countdown')return
      if(button===3&&phase==='ready')return $('swapJet').click()
      padMenu(button,document.body,()=>$('commit').click(),()=>phase==='paused'?pauseMatch():leaveMatch(),$('commit'))
      if($('rooms').open)pad.reset()
      return
    }
    if(!camera.state.flight){
      if(button===3)return $('switch').click()
      if(button===8)return nextView()
      // Keep the A shortcut until a D-pad selection is visible. A prior
      // mouse click may have left a toolbar button focused.
      if(button===0&&!document.body.classList.contains('padNav'))return briefing()
      return padMenu(button,document.body,briefing,briefing)
    }
    if(button===9)return phase?pauseMatch(true):flight()
    if(button>=12){
      document.body.classList.remove('clean')
      return padMenu(button,document.body,()=>{},()=>{},restart.hidden?$('hudMenu'):restart)
    }
    const selecting=document.body.classList.contains('padNav')&&
      document.activeElement?.matches('#toolbar button,#flying button,#restart')&&
      document.activeElement.getClientRects().length>0
    if(button===0){
      const retry=()=>{if(!phase&&!restart.hidden)restart.click()}
      if(selecting)return padMenu(button,document.body,retry,()=>{})
      return retry()
    }
    if(button===1&&(selecting||document.body.classList.contains('controls')))return menu(false)
    if(camera.state.integrity?.down||$('switch').disabled)return
    switch(button){
      case 1:changeKind();break
      case 2:practice.play();break
      case 4:fire('pad');break
      case 5:trigger();break
      case 8:nextView();break
      case 11:if(lobby?.size>1)practice.cycleTarget();break
    }
  }})
  flightInputs.pad=pad.axes
  window.addEventListener('gamepaddisconnected',event=>pad.disconnect(event.gamepad.index))
  gun.oncontextmenu=e=>e.preventDefault()
  gun.onpointerdown=e=>{
    if(e.button!==0)return
    e.preventDefault()
    gun.setPointerCapture(e.pointerId)
    fire(e.pointerId)
  }
  gun.onpointerup=gun.onlostpointercapture=e=>burst.release(e.pointerId)
  gun.onpointercancel=e=>burst.cancel(e.pointerId)
  gun.onclick=e=>{if(!e.detail){fire('activate');burst.release('activate')}}
  const actions={KeyG:()=>$('switch').click(),KeyV:nextView,KeyI:()=>view(4),
    KeyY:()=>{if(!app.detail)$('practice').click()},KeyZ:()=>$('flare').click(),
    KeyQ:changeKind,KeyJ:trigger,KeyO:()=>camera.state.flight?practice.watch():inspect(),KeyT:()=>{if(camera.state.flight)hud.range()},
    KeyK:()=>{
      if(app.plane!==1)return
      if(camera.state.view!==4)view(4)
      camera.panel()
    },
    BracketLeft:()=>inspectControl('stick'),BracketRight:()=>inspectControl('throttle'),
    KeyN:lakePass,
    KeyL:()=>{
      if(!camera.state.flight)return
      previewOnce=false
      const view=camera.state.view
      restartFreeFlight()
      camera.home(view)
      update()
      note(t('Mountain Lake · Starting point'))
    },
    KeyC:()=>note(app.toggleClouds()?t('3D clouds on'):t('3D clouds off')),
    Space:flight,KeyH:guide,KeyM:toggleAudio,KeyF:full,KeyP:capture,KeyU:clean,KeyR:()=>view(camera.state.view),
    Escape:()=>{if(document.body.classList.contains('clean'))clean();else if(document.body.classList.contains('controls'))menu(false);else if(camera.state.flight)flight();else view(0)}}
  restart.onclick=actions.KeyL
  function startDrill(mode){
    if(phase||$('switch').disabled||app.detail)return
    if($('guide').open)guide()
    if(!camera.state.flight)flight()
    actions.KeyL()
    const gun=mode==='aim',evade=mode==='evade'
    if(!gun||![0,2,4].includes(camera.state.view))view(0)
    practice.toggle(true,!gun,evade,gun)
    radio.say('practice')
    note(gun?t('Gunnery · Place the sight on the target and hold X').replace('X',settings.gun):evade?t('Defense · Accelerate at ENEMY LOCK. Roll or pull a Cobra at BREAK.'):t('Defense · Turn at INCOMING to evade cannon fire'))
  }
  $('defend').hidden=!!app.detail
  $('defend').onclick=()=>startDrill('evade')
  $('gunDefend').hidden=!!app.detail
  $('gunDefend').onclick=()=>startDrill('defend')
  $('aimPractice').hidden=!!app.detail
  $('aimPractice').onclick=()=>startDrill('aim')
  window.addEventListener('keydown',e=>{
    if(e.altKey||e.metaKey||e.ctrlKey||$('guide').open||$('rooms').open)return
    if(e.code==='Digit9'&&!phase){if(!e.repeat)briefing();return}
    if(phase){
      const code=e.code
      if(code==='Tab'&&phase==='live'&&lobby?.size>1){
        e.preventDefault()
        if(!e.repeat)practice.cycleTarget()
        return
      }
      if(code==='Escape'){
        if(!e.repeat){
          if(document.body.classList.contains('controls'))menu(false)
          else if(phase==='live'||phase==='paused')pauseMatch()
          else leaveMatch()
        }
        return
      }
      if(code==='KeyL'&&round){
        if(!e.repeat){
          if(!lobby)engage()
          else if(phase==='result')commit()
        }
        return
      }
      if(phase!=='live'){
        if(e.repeat)return
        if(code==='Enter'&&e.target.tagName!=='BUTTON')$('commit').click()
        if(code==='KeyG'&&(phase==='ready'||!lobby&&phase==='result'))$('swapJet').click()
        if(phase==='loading'||!['KeyH','KeyM','KeyF','Digit8','Digit0'].includes(code))return
      }
      if(['KeyG','KeyY','Digit7','KeyN','KeyO','Space','Digit9'].includes(code)){
        e.preventDefault()
        return
      }
    }
    if(e.code==='KeyX'&&camera.state.flight){
      e.preventDefault()
      if(!e.repeat)fire('KeyX')
      return
    }
    if(e.code==='Space'||e.code.startsWith('Arrow'))e.preventDefault()
    if(e.repeat)return
    if(e.code==='KeyY'&&e.shiftKey){startDrill('evade');return}
    if(e.code==='Digit7'){startDrill('aim');return}
    if(e.code==='Digit0'){soft.click();return}
    if(e.code==='Digit8'){
      music.checked=audible?!music.checked:false
      if(!audible)toggleAudio()
      if(audible)music.onchange()
      return
    }
    keyboard.add(e.code)
    if(e.code.startsWith('Arrow')&&(keyboard.has('ShiftLeft')||keyboard.has('ShiftRight'))){
      taps.reset()
      keys.add(e.code)
      return
    }
    press(e.code)
    if(/^Digit[1-6]$/.test(e.code))skyButtons[Number(e.key)-1]?.click()
    else actions[e.code]?.()
  })
  window.addEventListener('keyup',e=>{
    keyboard.delete(e.code)
    if((e.code==='ShiftLeft'||e.code==='ShiftRight')&&!keyboard.has('ShiftLeft')&&!keyboard.has('ShiftRight')){
      // Releasing Shift first should not turn a held look into a bank.
      for(const code of keyboard)if(code.startsWith('Arrow')){
        keyboard.delete(code)
        if(!touching(code))release(code)
      }
    }
    if(!touching(e.code))release(e.code)
    if(e.code==='KeyX')burst.release('KeyX')
  })
  const cancel=()=>{keys.clear();taps.reset();resetDevices();stopFire()}
  window.addEventListener('blur',cancel)
  window.addEventListener('pagehide',()=>{
    cancel()
    if(lobby?.room)lobby.end('Leaving the page ended the connection.')
  })
  $('guide').addEventListener('close',()=>{
    settings.testButtons(false)
    if($('guide').classList.contains('padOnly')){
      $('guide').classList.remove('padOnly')
      $('guide').removeAttribute('aria-labelledby')
      $('padSettings').open=priorPadSettings
    }
    if(!document.activeElement?.matches('button:enabled'))document.body.classList.remove('padNav')
    resetDevices();radio.stopPreview();syncAudio()
    flightInputs.pad=pad.axes
    flightInputs.tilt=tilt?.axes
  })
  let hiddenSince=document.hidden?performance.now():null
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){
      hiddenSince??=performance.now()
      cancel()
      radio.stop()
    }else if(hiddenSince!==null){
      if(lobby&&phase==='live')practice.resumeOnline((performance.now()-hiddenSince)/1000)
      hiddenSince=null
    }
    syncAudio()
  })
}
let vapour=()=>{}
const prepared=new Set()
// Compile the transparent passes behind the loading cover. The first real
// acceleration should only update uniforms. Don't advance the player's
// clock, displacement, audio, or counters during this throwaway frame.
async function prepareEffects(starting=false){
  const preview=rig(app)
  preview.travel(true)
  const motion=preview.advance(0)
  Object.assign(app.fx,{boost:1,shock:1,progress:.21,pull:1})
  app.pose(preview.state,1/30,motion)
  vapour(true,0,motion,app.sky)
  app.draw()
  preview.travel(false)
  app.pose(camera.state,0,camera.advance(0))
  vapour(false,0,motion,app.sky)
  // During launch the first animation frame restores the actual view while
  // the loading cover is still visible. A later plane switch has no cover.
  if(!starting){
    app.draw()
    await app.renderer.backend.device?.queue.onSubmittedWorkDone()
  }
  prepared.add(app.plane)
}
async function launch(){
  if(review&&!query.has('qaFrame'))return (await import('./studio.js')).openStudio(query)
  const sky=Math.max(0,Math.min(climates.length-1,Number(query.get('sky')??2)|0))
  const jet=early?.jet??(query.get('jet')==='su57'?1:0)
  const status=text=>{progress.textContent=text}
  status(t('Loading aircraft and clouds…'))
  app=await createScene(stage,{sky,jet,progress:status,duel:!!early})
  status(t('Preparing lighting and materials…'))
  await Promise.all([app.weather(sky),app.aircraft(jet)])
  while(early&&early.jet!==app.plane)await app.aircraft(early.jet)
  camera=rig(app,flightInputs)
  if(review){
    const studio=await import('./studio.js')
    replay=studio.frameReplay(query)
    app.replayRandom=replay.stream
    document.body.classList.add('proof')
  }
  practice=createRehearsal(app,query,{practice:$('practice'),flare:$('flare'),hud:$('hud'),pilot:camera.state},playAccent,note,!!early)
  burst=createBurst(app,(inside,left)=>{
    replay?.sound('gun')
    if(audible&&!document.hidden&&!$('guide').open)pulseAudio.shot(inside,app.plane)
    if(!left)emptyGun()
  },()=>baySound('cover',1.4))
  app.bay.onCue(baySound)
  vapour=createVapour(app.scene,app.camera,app.terrainDepth)
  if(!early)await prepareEffects(true)
  early?.detach()
  if(!replay)controls()
  const requested=Number(query.get('view'))
  view(viewIds.includes(requested)?requested:0)
  if(query.has('inspect')&&!query.has('fly')&&query.get('inspect')!=='closed')inspect()
  if(query.has('clean'))clean()
  if(replay){previewOnce=false}
  else if(early){
    briefing(early.size!==null,early.size??0)
    if(early.action)$(early.action).click()
  }
  else if(query.has('online')&&!app.detail){
    const size=Number(query.get('size'))
    window.addEventListener('hashchange',()=>openInvitation(jet,sky))
    if(!openInvitation(jet,sky))briefing(true,[1,2,3].includes(size)?size:0)
  }
  else if((query.has('match')||homeBriefing)&&!app.detail)briefing()
  else if(query.has('fly')){
    const current=camera.state.view
    if(lowPass&&!query.has('duel')&&!query.has('flare'))lakePass()
    else flight()
    if(current!==camera.state.view)view(current)
    // Open a shared cockpit view facing the same part of the sky as its still.
    const course=Number(query.get('course'))
    if(query.has('course')&&Number.isFinite(course))camera.state.heading=-(course%360)*Math.PI/180
    if(['left','right'].includes(query.get('damage'))){
      const side=query.get('damage')==='left'?-1:1
      takeHit(camera.state,{panel:side<0?'wingL':'wingR',x:side*(jet?4.88:4.47),z:3.63,force:1.05,weapon:'preview'})
      camera.state.integrity.preview=true
      camera.state.damage=.52
      if(query.has('close')){
        camera.adjust(-36*camera.state.damageSide,56)
        camera.zoom(1.81)
      }
      await practice.prepare()
    }
    if(query.has('duel')&&!app.detail){
      camera.state.altitude=query.has('watch')?(lowPass?160:540):Math.max(1250,camera.state.altitude)
      await practice.toggle(true)
    }
  }
  if(controlView)inspectControl(controlView,true)
  else if(query.has('panel'))camera.panel()
  let prev=performance.now(),stamp=prev,frames=0,stallAlert=0
  camera.advance(early&&phase==='ready' ? .30 : 0)
  let covered=!!early
  const draw=()=>{
    const now=performance.now()
    const dt=Math.min(.065,(now-prev)*.001)
    prev=now
    if(pad&&!document.hidden&&document.hasFocus()){
      pad.poll(settings.pad)
      if(settings.testing)settings.showInputs(pad)
      if(camera.state.flight&&(!phase||phase==='live')&&!$('guide').open){
        const move=gestures.sample(pad.held(3),pad.axes,now)
        if(move)specialMove(move,'pad',true)
      }
    }
    // Reading the bindings must never stop an online match or its updates.
    if(($('guide').open&&!(lobby&&phase==='live'))||document.hidden||phase==='loading'||phase==='armed'||phase==='countdown'||phase==='paused'||phase==='result'||
      phase==='eliminated'||(lobby?.size&&(phase==='connecting'||phase==='queue'))){
      stamp=now;frames=0;return
    }
    if(tilt&&camera.state.flight)tilt.poll(dt)
    simulate(dt,true)
    if(covered){
      covered=false
      load.hidden=true
      early.reveal()
      // Warm crash visuals off the first frame. HUD, weapons, terrain
      // contacts and flight controls are already running for both pilots.
      requestAnimationFrame(()=>practice.prepare())
      setTimeout(()=>app.refine(),1250)
    }
  }
  function simulate(dt,paint){
    const state=camera.state
    if(flightInputs.pull&&(!state.maneuver||state.maneuver.loop))flightInputs.pull=null
    const motion=camera.advance(phase==='aftermath'?0:dt,practice.hull)
    if(state.flight){
      const m=state.maneuver,d=$('hud').dataset
      if(m||d.maneuver!=='idle'){
        if(m?.loop&&d.maneuver!=='loop')note(t('360° loop · Release the keys'))
        if(!m?.loop&&d.maneuver==='loop'&&state.stalled)note(t('Stall · Release E and hold Shift to accelerate'))
        d.maneuver=m?.loop?'loop':m?.kind??'idle'
        d.turnAngle=String(Math.round((m?.roll??0)*180/Math.PI))
        d.alpha=String(Math.round((m?.alpha??0)*180/Math.PI))
      }
      // Momentum persists after control returns to the pilot.
      d.mach=state.mach.toFixed(3)
      d.gLoad=state.normalG.toFixed(2)
      d.pressure=String(Math.round(state.dynamicPressure))
      d.aoa=String(Math.round(state.aoa*180/Math.PI))
      d.pathAngle=String(Math.round(state.pathAngle*180/Math.PI))
      d.climbRate=String(dt>0?Math.round(motion.y/dt):0)
      d.groundSpeed=String(dt>0?Math.round(Math.hypot(motion.x,motion.z)/dt):0)
      d.lookYaw=String(Math.round((state.lookYaw??0)*180/Math.PI))
      d.lookPitch=String(Math.round((state.lookPitch??0)*180/Math.PI))
    }
    burst.advance(state,dt,motion)
    app.pose(state,dt,motion)
    practice.step(state,dt,motion,hud.kind)
    if(round?.result&&phase==='live'){
      matchView=state.view
      matchScreen(round.result.cause==='boundary'?'result':'aftermath')
      flightSound?.()
      app.bay.cancel()
      if(state.view!==0)view(0)
    }
    burst.step(state,dt,app.plane)
    if(state.flight){
      const active=String(state.burst.firing)
      if($('gun').getAttribute('aria-pressed')!==active)$('gun').setAttribute('aria-pressed',active)
    }
    if(audible){
      const traffic=practice.traffic
      if(traffic||state.ruin)trafficSound??=createTrafficSound(ear,mix.effects)
      trafficSound?.(state,traffic)
    }
    const outbound=practice.outgoing??app.bay.outgoing
    if(audible&&outbound){
      listenerPoint.copy(outbound).applyMatrix4(app.camera.matrixWorldInverse)
      ordnance.follow(listenerPoint,state.view===4)
    }
    const down=!!state.integrity?.down
    if(!state.flight||!state.stalled||down||!audible||round?.result)stallAlert=0
    else if((stallAlert-=dt)<=0){
      playAccent('stall')
      stallAlert=1.18
    }
    if(!round&&restart.hidden===down){
      restart.hidden=!down
      if(down){
        flightSound?.()
        stopFire()
        app.bay.cancel()
        if(state.view!==0)view(0)
      }
      syncBay()
    }
    const aftermath=effects.get('ground')?.[0].clip
    if(aftermath&&!aftermath.paused&&!state.watching)aftermath.pause()
    if(previewOnce&&state.elapsed>=.94&&practice.enabled&&practice.canPlay(hud.kind)){
      trigger()
    }
    if(document.body.dataset.bay!==app.bay.phase||$('launch').dataset.busy!==String(practice.busy))syncBay()
    vapour(state.flight&&!down,dt,motion,app.sky,state.altitude,state)
    if(state.flight){
      if(app.fx.crossed){
        document.body.dataset.boom=Number(document.body.dataset.boom)+1
        playCue('boom')
      }
      if(document.body.dataset.sonic!==String(app.fx.supersonic))
        document.body.dataset.sonic=String(app.fx.supersonic)
      $('speed').textContent=down?0:Math.round(state.speed*3.6)
      $('alt').textContent=Math.round(state.altitude)
      if(audible&&!down&&!round?.result){
        const clearance=state.altitude-app.ground(state.east,state.south)
        if(clearance<100&&motion.y<-18*dt&&clearance*dt<-motion.y*2.6)radio.say('terrain')
        flightSound(state,app.plane,app.fx,clearance)
      }
    }
    if(paint)app.draw()
    if(state.flight)hud.update(state,dt,app.plane,app.bay.phase,paint&&!$('hud').hidden&&!document.body.classList.contains('clean'))
    if(phase==='aftermath'&&(after+=dt)>=2.65)matchScreen(round.result?'result':'eliminated')
    if(replay)return
    const now=prev
    frames++
    if(frames===1)stamp=now
    if(now-stamp>950 && frames>=2){
      $('stats').textContent=app.backend+'　/　'+Math.round((frames-1)*1000/(now-stamp))+' FPS'
      stamp=now;frames=0
    }
  }
  $('stats').textContent=app.backend
  if(replay){
    document.body.dataset.backend=app.backend
    window.rainlineQA=await replay.setup({app,camera,practice,advance:simulate,input:replayInput,hud,overlay:$('hud'),sync:update})
    load.hidden=true
    return
  }
  app.renderer.setAnimationLoop(draw)
  if(!early)requestAnimationFrame(()=>requestAnimationFrame(()=>{
    load.style.opacity='0'
    setTimeout(()=>{load.hidden=true;app.refine()},145)
  }))
  document.body.dataset.backend=app.backend
}
launch().catch(error=>{
  early?.detach()
  early?.reveal()
  fail(error)
  if(review){
    window.__qaError=String(error)
    progress.textContent=t('Replay unavailable. {reason}',{reason:error.message})
  }
})
