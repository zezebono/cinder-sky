import {t} from './i18n.js'
import {supportsTouch} from './controlSettings.js'

// A multiplayer result belongs to the room. A pilot can be down while the
// round continues. Only the server can declare the winner.
// Keep a separate tally because contact effects and damage history are pooled.
export function createMatch(online=null){
  let gun=0,missile=0,result=null,pending=false
  function confirm(won,cause,pilot,event){
    if(result)return
    const stats={won,cause,gun,missile,time:pilot.elapsed,damage:Math.round(pilot.damage*100)}
    if(online?.mode==='survival'){
      // Snapshot the finish before a new lobby or rematch changes any seat.
      const {winnerSlot,draw}=event
      const finalPair=draw&&[...online.dead].slice(-2).includes(online.slot)
      Object.assign(stats,{winnerSlot,draw,finalPair,slot:online.slot})
    }
    result=Object.freeze(stats)
  }
  return {
    online,confirm,
    record(weapon){
      if(result||pending)return
      if(weapon==='gun')gun++
      if(weapon==='missile')missile++
    },
    finish(won,cause,pilot){
      if(!online)return confirm(won,cause,pilot)
      // In a simultaneous exchange only the room can settle both screens.
      if(!won&&!result&&!pending&&online.down(cause)){
        pending=true
        // The room owns the result, but a successful surrender immediately
        // ends this pilot's inputs, even before the next simulation tick.
        if(cause==='quit')pilot.surrendered=true
      }
    },
    get result(){return result}
  }
}

const victories={
  boundary:'Enemy left the combat area',
  ground:'Enemy hit terrain',water:'Enemy hit water',debris:'Enemy hit debris',
  gun:'Cannon kill',missile:'Missile kill',quit:'Opponent surrendered'
}
const losses={
  boundary:'You left the combat area',
  ground:'You hit terrain',water:'You hit water',debris:'You hit debris',
  gun:'Hit by cannon fire',missile:'Hit by a missile',quit:'You surrendered'
}
const causes={
  boundary:'Left the combat area',
  ground:'Terrain impact',water:'Water impact',gun:'Cannon fire',
  missile:'Missile hit',debris:'Debris strike',quit:'Surrender or disconnect'
}

export function describeResult(result){
  const {won,cause,gun,missile,time}=result
  const seconds=Math.floor(time)
  const clock=[Math.floor(seconds/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':')
  const reason=t((won?victories:losses)[cause])
  const stats=t('Time {clock}　·　Missile hits {missile}　·　Cannon hits {gun}',{clock,missile,gun})
  return {reason,stats}
}

export function survivalSummary(result){
  const {won,draw,winnerSlot,finalPair,cause}=result
  const title=t(won?'Victory':finalPair?'Draw':'Defeat')
  const finish=draw?t('The final two pilots went down together.'):
    t('P{pilot} is the last pilot flying.',{pilot:winnerSlot+1})
  const description=won||finalPair?finish:t(causes[cause])+'　·　'+finish
  return {title,description}
}

const $=id=>document.getElementById(id)
const side=slot=>slot%2?'RED':'BLUE'

function showQueue(phase,plane,result,lobby,gamepad){
  const {room,size,count}=lobby
  const survival=room?.mode==='survival'||result?.winnerSlot!==undefined||
    phase==='ended'&&lobby.endedMode==='survival'
  const capacity=size*2,mode=survival?t('Survival'):size+':'+size
  const assigned=room?.slot>=0
  const slot=result?.slot??room?.slot
  const pilot=slot>=0?(survival?'P'+(slot+1):side(slot)+' '+(1+Math.floor(slot/2))):''
  const team=size>1&&!survival
  const hints=$('bindings'),formation=$('formation')
  const queued=phase==='queue'
  $('swapJet').hidden=phase!=='ready'
  $('leaveMatch').textContent=t(phase==='eliminated'?'Leave Room':queued||phase==='connecting'||phase==='loading'?'Cancel':'Hangar')
  let title,description,action
  if(result){
    const summary=describeResult(result)
    if(survival){
      ;({title,description}=survivalSummary(result))
    }else{
      title=team?t(result.won?'Team victory':'Team defeat'):t(result.won?'Victory':'Defeat')
      description=team?t('Last loss · {cause}',{cause:t(causes[result.cause])}):summary.reason
    }
    hints.textContent=summary.stats
    action=t(lobby.error?'Combat Menu':lobby.custom?'Return to Room':'Play Again')
    if(lobby.error)description+='　·　'+lobby.error
  }else{
    const caption=survival?mode:t(team?'{mode} Team Battle':'{mode} Duel',{mode})
    const remaining=capacity-count
    const stages={
      ready:[caption,t('Teams form when all {capacity} pilots join. Launch follows in 3 seconds.',{capacity}),t('Find Match')],
      loading:[t('Preparing for launch'),t('Loading aircraft and weapons.')],
      connecting:[t('Connecting'),t('Connecting to matchmaking.')],
      queue:[t('{count} / {capacity} pilots',{count,capacity}),remaining===1?
        t('Waiting for one more pilot.'):t('Waiting for {count} more pilots.',{count:remaining})],
      countdown:[pilot,t(survival?'Every other pilot is a target. Be the last one flying.':'Allies appear in cyan and enemies in orange.')],
      eliminated:[t('Eliminated'),t(survival?'Wait for the result or leave the room.':'Your flight is over. Wait for the team result.')],
      ended:[t(survival?'Match ended':'Matchmaking ended'),lobby.error,t('Combat Menu')]
    }
    ;[title,description,action]=stages[phase]
    hints.textContent=phase==='eliminated'?t(survival?'You can fly again next round.':'Your teammates can keep flying if you leave now.'):
      phase==='ended'?(survival?t('Combat Menu')+' → '+t('Browse Rooms'):
        t('Choose your team size and aircraft again from the combat menu.')):
      team||survival?(gamepad?t('Press Tab to switch targets.').replace('Tab','R3'):
        t(supportsTouch()?'Tap NEXT to switch targets.':'Press Tab to switch targets.'))+
        (survival?'':' '+t('Friendly fire is off. The last team flying wins.')):
        t('Shoot down your opponent first. Hitting land or water ends your flight.')
  }
  const subtitle=phase==='ready'?t('Mountain Lake'):phase==='queue'?t('Finding pilots'):phase==='countdown'?t('Preparing for launch'):pilot
  $('operation').textContent=[lobby.custom?t('Custom Match'):t('Public Match'),phase!=='ready'&&mode,plane,subtitle].filter(Boolean).join('　/　')
  $('outcome').textContent=title
  $('objective').textContent=description
  $('commit').querySelector('span').textContent=action??(phase==='countdown'?lobby.launchLabel:t('Waiting'))
  $('commit').querySelector('kbd').hidden=!action
  $('commit').disabled=!action||$('switch').disabled
  formation.hidden=!(queued||assigned)
  if(formation.hidden)return
  formation.replaceChildren()
  if(queued){
    for(let i=0;i<capacity;i++){
      const marker=document.createElement('i')
      marker.classList.toggle('filled',i<count)
      formation.append(marker)
    }
  }else if(survival){
    const line=document.createElement('span')
    line.textContent=t('{count} / {capacity} alive',{count:capacity-room.dead.size,capacity})
    formation.append(line)
  }else{
    const mine=room.slot%2
    for(const parity of [mine,1-mine]){
      const alive=room.roster.filter(p=>p.slot%2===parity&&!room.dead.has(p.slot)).length
      const line=document.createElement('span')
      line.className=mine===parity?'ally':'foe'
      line.textContent=side(parity)+'　'+alive+' / '+size+(mine===parity?'　'+t('Your team'):'')
      formation.append(line)
    }
  }
}

export function showMatch(phase,plane,rival,round,lobby=null){
  if(phase)document.body.dataset.match=phase
  else delete document.body.dataset.match
  const live=phase==='live',paused=phase==='paused',ready=phase==='ready',loading=phase==='loading'
  const gamepad=document.body.dataset.gamepad==='connected'
  const switchPad=document.body.dataset.padLayout==='switch'
  const result=phase==='result'&&round.result
  const combat=$('combat')
  document.body.toggleAttribute('data-online',!!lobby)
  combat.textContent=t(live&&lobby?'Surrender':live?'1v1 Duel':'Combat')
  combat.title=t(live?(lobby?'Press twice to surrender (Esc)':'Pause (Esc)'):'AI and online combat (9)')
  if(gamepad)combat.title=combat.title.replace('(Esc)',switchPad?'(+)':'(Start)').replace('(9)','(D-pad → A)')
  combat.setAttribute('aria-label',t(live?(lobby?'Surrender online match':'Pause duel'):'Combat'))
  combat.setAttribute('aria-keyshortcuts',live?'Escape':'9')
  const panel=$('duel')
  panel.hidden=!phase||live||phase==='aftermath'
  $('matchModes').hidden=!ready||location.protocol==='file:'
  const queued=!!lobby?.size
  $('teamSizes').hidden=!ready||!queued
  $('formation').hidden=true
  for(const b of $('teamSizes').querySelectorAll('[data-size]'))b.setAttribute('aria-pressed',String(Number(b.dataset.size)===lobby?.size))
  for(const [id,selected] of [['soloMode',!lobby],['publicMode',queued],['onlineMode',!!lobby&&!queued]]){
    $(id).classList.toggle('on',selected)
    $(id).setAttribute('aria-pressed',String(selected))
  }
  $('inviteLink').hidden=phase!=='waiting'
  $('inviteLink').value=phase==='waiting'?lobby.invite:''
  if(panel.hidden)return
  const headline=$('outcome')
  if(result)panel.dataset.won=result.finalPair?'draw':String(result.won)
  else delete panel.dataset.won
  if(result&&!queued){
    const {reason,stats}=describeResult(result)
    $('operation').textContent=t(lobby?'Online Duel':'1v1 Duel')+'　/　'+plane+'　·　'+rival
    headline.textContent=t(result.won?'Victory':'Defeat')+'　'+reason
    $('objective').textContent=stats
  }else if(!queued){
    $('operation').textContent=paused?t('1v1 Duel')+'　/　'+t('Paused'):t('Mountain Lake')+'　/　'+t('1v1 Duel')
    const vs=document.createElement('small')
    vs.textContent='VS'
    headline.replaceChildren(plane,vs,rival)
    $('objective').textContent=loading?t('Loading aircraft and weapons.'):paused?
      t('Shoot down your opponent first. Hitting land or water ends your flight.'):
      t('You fly the {plane}. Intercept the AI fighter 3 km ahead.',{plane})
  }
  $('swapJet').hidden=loading
  $('swapJet').firstChild.textContent=t(ready?'Switch Jet':paused?'Restart':'Select Jet')+' '
  // Y only changes jets in the briefing. Restart and Select Jet are
  // separate menu actions, reached by focusing the button before A.
  $('swapJet').querySelector('kbd').textContent=gamepad?(ready?'Y':'D-pad → A'):paused?'L':'G'
  $('swapJet').setAttribute('aria-keyshortcuts',paused?'L':'G')
  $('swapJet').disabled=$('switch').disabled
  $('browseRooms').disabled=$('switch').disabled
  $('commit').disabled=loading||$('switch').disabled
  $('commit').querySelector('span').textContent=t(loading?'Preparing':paused?'Resume':result?'Rematch':'Start Duel')
  $('commit').querySelector('kbd').textContent=gamepad?'A':result?'L':'Enter'
  $('commit').setAttribute('aria-keyshortcuts',result?'Enter L':'Enter')
  $('commit').querySelector('kbd').hidden=false
  $('leaveMatch').textContent=t(lobby&&!ready?'Leave Room':'Hangar')
  if(queued)return showQueue(phase,plane,result,lobby,gamepad)
  const hints=$('bindings')
  if(lobby){
    $('swapJet').hidden=!ready
    const stages={
      ready:[t('Invite Friend'),t('You fly the {plane}. Your friend flies the {rival}.',{plane,rival}),t('Create Room')],
      connecting:[t('Connecting'),t('Connecting to the match server.')],
      waiting:[t('1 / 2　Waiting for friend'),t('Send the invite link to one friend and wait here.'),t('Copy Invite')],
      paired:[t('2 / 2　Friend joined'),t('You fly the {plane}. Launch begins 3 seconds after both pilots are ready.',{plane}),t('Ready')],
      loading:[t('Preparing for launch'),t('Loading aircraft and weapons.')],
      armed:[t('Ready'),t('Waiting for your friend to get ready.')],
      countdown:[t('Preparing for launch'),t('Your opponent starts 3 km ahead.')],
      ended:[t('Match ended'),lobby.error,t('Combat Menu')]
    }
    if(result){
      if(lobby.error)$('objective').textContent+='　·　'+lobby.error
      $('commit').querySelector('span').textContent=t(lobby.error?'Combat Menu':'Ready Up')
    }else{
      const [status,message,action]=stages[phase]
      $('operation').textContent=t('Online Duel')+'　/　'+status
      $('objective').textContent=message
      $('commit').disabled=!action||$('switch').disabled
      $('commit').querySelector('span').textContent=action??(phase==='countdown'?lobby.launchLabel:t('Waiting'))
      $('commit').querySelector('kbd').hidden=!action
    }
    if(phase==='waiting'||phase==='ended'||result){
      hints.textContent=phase==='waiting'?t('Only one guest can join. The invite expires when you leave the room.'):
        result&&!lobby.error?t('Both pilots must ready up to fly again with the same jets.'):
          t('Create a new room or challenge the AI from the combat menu.')
      return
    }
  }
  if(!gamepad&&supportsTouch()){
    hints.textContent=t(result?'Try another aircraft in your next match.':'Fire on a red LOCK. Use flares when a missile is within 600 m.')
  }else{
    let keys
    if(gamepad)keys=result?[['A','Rematch'],['D-pad → A','Select Jet'],['B','Hangar']]:[
      [switchPad?'LS':'L','Pitch and bank'],[switchPad?'RS':'R','Look around'],
      [switchPad?'ZR / ZL':'R2 / L2','Boost/brake'],['B','Weapon'],
      [switchPad?'R':'R1','Fire on lock'],[switchPad?'L':'L1','Cannon'],['X','Flares'],['L3','Gamepad controls']
    ]
    else keys=result?[['L','Rematch'],['G','Select Jet'],['Esc','Hangar']]:
      [['S W','Pitch up/down'],['A D','Turn'],['Shift / E','Boost/brake'],['Q','Weapon'],['J','Fire on lock'],['X','Cannon'],['Z','Flares'],['M','Sound'],['H','Help']]
    hints.replaceChildren(...keys.map(([key,label])=>{
      const item=document.createElement('span'),button=document.createElement('kbd')
      button.textContent=key
      item.append(button,t(label))
      return item
    }))
  }
}
