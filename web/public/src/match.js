// A multiplayer result belongs to the team. A pilot can be down while the
// round continues. Only the server can declare the winner.
// Keep a separate tally because contact effects and damage history are pooled.
export function createMatch(online=null){
  let gun=0,missile=0,result=null,pending=false
  function confirm(won,cause,pilot){
    result??=Object.freeze({won,cause,gun,missile,time:pilot.elapsed,damage:Math.round(pilot.damage*100)})
  }
  return {
    online,confirm,
    record(weapon){
      if(result)return
      if(weapon==='gun')gun++
      if(weapon==='missile')missile++
    },
    finish(won,cause,pilot){
      if(!online)return confirm(won,cause,pilot)
      // In a simultaneous exchange only the room can settle both screens.
      if(!won&&!result&&!pending)pending=online.down(cause)
    },
    get result(){return result}
  }
}

export function describeResult(result){
  const {won,cause,gun,missile,time}=result
  const seconds=Math.floor(time)
  const clock=[Math.floor(seconds/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':')
  const event={ground:'지형 충돌',water:'수면 충돌',gun:'기총 피격',missile:'미사일 피격',debris:'파편 충돌'}[cause]
  const reason=cause==='quit'?(won?'상대 기권':'기권'):
    won?cause==='gun'?'기총으로 적기 격추':cause==='missile'?'미사일로 적기 격추':'적기 '+event:'내 기체 '+event
  return {reason,stats:'교전 시간 '+clock+'　·　미사일 명중 '+missile+'회　·　기총 명중 '+gun+'발'}
}

const $=id=>document.getElementById(id)
const side=slot=>slot%2?'RED':'BLUE'

function showQueue(phase,plane,result,lobby){
  const {room,size,count}=lobby
  const capacity=size*2,mode=size+':'+size
  const assigned=room?.slot>=0
  const pilot=assigned?side(room.slot)+' '+(1+Math.floor(room.slot/2)):''
  const team=size>1
  const reason={ground:'지형 충돌',water:'수면 충돌',gun:'기총 피격',missile:'미사일 피격',debris:'파편 충돌',quit:'기권 또는 연결 종료'}
  const hints=$('bindings'),formation=$('formation')
  const queued=phase==='queue'
  $('swapJet').hidden=phase!=='ready'
  $('leaveMatch').textContent=queued||phase==='connecting'||phase==='loading'?'매칭 취소':'격납고'
  let title,description,action
  if(result){
    title=(team?'팀 ':'')+(result.won?'승리':'패배')
    const summary=describeResult(result)
    description=team?'마지막 탈락 사유 · '+reason[result.cause]:summary.reason
    hints.textContent=summary.stats
    action='다시 매칭'
  }else{
    const caption=mode+(team?' 팀전':' 개인전')
    const stages={
      ready:[caption,capacity+'명이 모이면 팀을 자동으로 나누고 3초 뒤 출격합니다.','매칭 시작'],
      loading:['출격 준비','기체와 무장을 불러오고 있어요.'],
      connecting:['접속 중','공개 대전 서버에 연결하고 있어요.'],
      queue:[count+' / '+capacity+'명','다른 조종사 '+(capacity-count)+'명을 기다리고 있어요.'],
      countdown:[pilot,'아군은 청록색, 적기는 주황색으로 표시됩니다.'],
      eliminated:['교전 이탈','내 기체의 비행이 끝났어요. 팀의 결과를 기다려 주세요.'],
      ended:['매칭 종료',lobby.error,'대전 메뉴']
    }
    ;[title,description,action]=stages[phase]
    hints.textContent=phase==='eliminated'?'지금 나가도 남은 팀원의 교전은 계속됩니다.':
      phase==='ended'?'대전 메뉴에서 인원과 기종을 다시 선택할 수 있어요.':
      team?(matchMedia('(pointer:coarse)').matches?'표적 전환 버튼을':'Tab 키를')+' 눌러 표적을 바꾸세요. 아군은 피격되지 않습니다. 마지막까지 기체가 남은 팀이 승리합니다.':
        '상대를 먼저 격추하세요. 지면이나 수면에 닿으면 패배합니다.'
  }
  const subtitle=phase==='ready'?'산악 호수':phase==='queue'?'매칭 중':phase==='countdown'?'출격 준비':pilot
  $('operation').textContent=['공개 매칭',phase!=='ready'&&mode,plane,subtitle].filter(Boolean).join('　/　')
  $('outcome').textContent=title
  $('objective').textContent=description
  $('commit').querySelector('span').textContent=action??'대기 중'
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
  }else{
    const mine=room.slot%2
    for(const parity of [mine,1-mine]){
      const alive=room.roster.filter(p=>p.slot%2===parity&&!room.dead.has(p.slot)).length
      const line=document.createElement('span')
      line.className=mine===parity?'ally':'foe'
      line.textContent=side(parity)+'　'+alive+' / '+size+(mine===parity?'　우리 팀':'')
      formation.append(line)
    }
  }
}

export function showMatch(phase,plane,rival,round,lobby=null){
  if(phase)document.body.dataset.match=phase
  else delete document.body.dataset.match
  const live=phase==='live',paused=phase==='paused',ready=phase==='ready',loading=phase==='loading'
  const result=phase==='result'&&round.result
  const combat=$('combat')
  document.body.toggleAttribute('data-online',!!lobby)
  combat.textContent=live&&lobby?'온라인 · 기권':live?'1:1 교전':'공중전'
  combat.title=live?(lobby?'두 번 눌러 기권 (Esc)':'일시 정지 (Esc)'):'AI 교전 또는 온라인 대전 (9)'
  combat.setAttribute('aria-label',live?(lobby?'온라인 대전 기권':'1:1 교전 일시 정지'):'공중전')
  combat.setAttribute('aria-keyshortcuts',live?'Escape':'9')
  const panel=$('duel')
  panel.hidden=!phase||live||phase==='aftermath'
  $('matchModes').hidden=!ready||location.protocol==='file:'
  const queued=!!lobby?.size
  $('teamSizes').hidden=!ready||!queued
  $('formation').hidden=true
  for(const b of $('teamSizes').querySelectorAll('button'))b.setAttribute('aria-pressed',String(Number(b.dataset.size)===lobby?.size))
  for(const [id,selected] of [['soloMode',!lobby],['publicMode',queued],['onlineMode',!!lobby&&!queued]]){
    $(id).classList.toggle('on',selected)
    $(id).setAttribute('aria-pressed',String(selected))
  }
  $('inviteLink').hidden=phase!=='waiting'
  $('inviteLink').value=phase==='waiting'?lobby.invite:''
  if(panel.hidden)return
  const headline=$('outcome')
  if(result)panel.dataset.won=String(result.won)
  else delete panel.dataset.won
  if(result&&!queued){
    const {reason,stats}=describeResult(result)
    $('operation').textContent=(lobby?'온라인 대전':'1:1 교전')+'　/　'+plane+'　·　'+rival
    headline.textContent=(result.won?'승리':'패배')+'　'+reason
    $('objective').textContent=stats
  }else if(!queued){
    $('operation').textContent=paused?'1:1 교전　/　일시 정지':'산악 호수　/　1:1 교전'
    const vs=document.createElement('small')
    vs.textContent='VS'
    headline.replaceChildren(plane,vs,rival)
    $('objective').textContent=loading?'기체와 무장을 준비하고 있어요':paused?
      '적기를 먼저 격추하세요. 지면이나 수면에 닿으면 패배합니다.':
      '내 기체는 '+plane+'. 전방 3 km에서 접근하는 AI 적기를 격추하세요.'
  }
  $('swapJet').hidden=loading
  $('swapJet').firstChild.textContent=ready?'기종 전환 ':paused?'다시 시작 ':'기종 선택 '
  $('swapJet').querySelector('kbd').textContent=paused?'L':'G'
  $('swapJet').setAttribute('aria-keyshortcuts',paused?'L':'G')
  $('swapJet').disabled=$('switch').disabled
  $('commit').disabled=loading||$('switch').disabled
  $('commit').querySelector('span').textContent=loading?'준비 중':paused?'계속 비행':result?'재대결':'교전 시작'
  $('commit').querySelector('kbd').textContent=result?'L':'Enter'
  $('commit').setAttribute('aria-keyshortcuts',result?'Enter L':'Enter')
  $('commit').querySelector('kbd').hidden=false
  $('leaveMatch').textContent=lobby&&!ready?'방 나가기':'격납고'
  if(queued)return showQueue(phase,plane,result,lobby)
  const hints=$('bindings')
  if(lobby){
    $('swapJet').hidden=!ready
    const stages={
      ready:['친구 초대','내 기체는 '+plane+'. 초대받은 친구는 '+rival+'으로 출격합니다.','방 만들기'],
      connecting:['접속 중','대전 서버에 연결하고 있어요.'],
      waiting:['1 / 2　친구 대기 중','초대 링크를 친구 한 명에게 보내고 이 화면에서 기다려 주세요.','초대 링크 복사'],
      paired:['2 / 2　친구 입장 완료','내 기체는 '+plane+'. 두 사람 모두 준비하면 3초 뒤 출격합니다.','준비 완료'],
      loading:['출격 준비','기체와 무장을 불러오고 있어요.'],
      armed:['준비 완료','친구가 준비를 마치면 함께 출격합니다.'],
      countdown:['출격 준비','전방 3 km에서 교전을 시작합니다.'],
      ended:['대전 종료',lobby.error,'대전 메뉴']
    }
    if(result){
      if(lobby.error)$('objective').textContent+='　·　'+lobby.error
      $('commit').querySelector('span').textContent=lobby.error?'대전 메뉴':'재대결 준비'
    }else{
      const [status,message,action]=stages[phase]
      $('operation').textContent='온라인 대전　/　'+status
      $('objective').textContent=message
      $('commit').disabled=!action||$('switch').disabled
      $('commit').querySelector('span').textContent=action??'대기 중'
      $('commit').querySelector('kbd').hidden=!action
    }
    if(phase==='waiting'||phase==='ended'||result){
      hints.textContent=phase==='waiting'?'링크를 가진 한 명만 참가할 수 있어요. 방을 나가면 링크가 만료됩니다.':
        result&&!lobby.error?'두 사람이 재대결을 선택하면 같은 기종으로 다시 출격합니다.':'대전 메뉴에서 새 방을 만들거나 AI와 교전할 수 있어요.'
      return
    }
  }
  const touch=matchMedia('(pointer:coarse)').matches
  if(touch){
    hints.textContent=result?'다른 기종으로도 도전할 수 있어요.':'붉은 LOCK이 뜨면 발사하세요. 적 미사일이 600 m 안에 오면 플레어를 쓸 수 있어요.'
  }else{
    const keys=result?[['L','재대결'],['G','기종 선택'],['Esc','격납고']]:
      [['S W','기수 올리기·내리기'],['A D','선회'],['Shift / E','가속·감속'],['Q','무장'],['J','록온 후 발사'],['X','기총'],['Z','플레어'],['M','소리'],['H','도움말']]
    hints.replaceChildren(...keys.map(([key,label])=>{
      const item=document.createElement('span'),button=document.createElement('kbd')
      button.textContent=key
      item.append(button,label)
      return item
    }))
  }
}
