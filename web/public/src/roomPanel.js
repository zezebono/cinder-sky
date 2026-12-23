import {t} from './i18n.js'

const teamSize=capacity=>t((capacity/2)+'v'+(capacity/2))
const format=room=>room.mode==='survival'?t('Survival'):teamSize(room.capacity)
function element(tag,text){
  const node=document.createElement(tag)
  if(text)node.textContent=text
  return node
}

// The server owns the roster, including each pilot's team and ready state.
// The dialog only issues requests. A launch closes it without leaving.
export function createRoomPanel({create,join,select,ready,leave}){
  const $=id=>document.getElementById(id)
  const dialog=$('rooms'),form=$('roomForm'),name=$('roomName')
  const suggest=$('roomSuggest')
  const list=$('roomList'),empty=$('roomEmpty'),link=$('roomLink')
  const jet=$('roomJet'),team=$('roomTeam'),confirm=$('roomReady')
  let page,request,room,pilot,restoreFocus,loading=false

  function notice(message){
    $('roomNotice').textContent=message
    $('roomNotice').hidden=!message
  }
  function display(next,title,map=t('Mountain Lake')){
    $('roomMap').textContent=map
    $('roomTitle').textContent=title
    if(page===next)return
    page=next
    restoreFocus=null
    request?.abort()
    notice('')
    link.hidden=true
    link.value=''
    $('roomBrowser').hidden=$('roomRefresh').hidden=page!=='browse'
    $('roomLobby').hidden=$('roomCopy').hidden=page!=='lobby'
    $('roomPending').hidden=page!=='pending'
    $('roomClose').setAttribute('aria-label',t(page==='lobby'?'Leave Room':'Close'))
    if(!dialog.open)dialog.showModal()
    $('roomTitle').focus()
    dialog.scrollTop=0
  }
  function hide(){
    request?.abort()
    page=room=pilot=null
    loading=false
    link.value=''
    dialog.close()
  }
  function dismiss(){
    const connected=page==='lobby'||page==='pending'
    hide()
    if(connected)leave()
  }
  dialog.oncancel=event=>{event.preventDefault();dismiss()}
  $('roomCancel').onclick=$('roomLeave').onclick=$('roomClose').onclick=dismiss

  function pending(){
    display('pending',t('Connecting'))
  }
  function listing(item,index){
    const row=element('li'),title=element('bdi',item.name),button=element('button',t('Join'))
    title.id='roomListing'+index
    button.setAttribute('aria-describedby',title.id)
    button.onclick=()=>{pending();join(item.id)}
    row.dataset.mode=item.mode
    row.append(title,element('strong',format(item)),
      element('span',t('{count} / {capacity} pilots',item)),button)
    return row
  }
  async function refresh(){
    request?.abort()
    request=new AbortController()
    const {signal}=request
    list.replaceChildren()
    empty.hidden=false
    empty.textContent=t('Finding rooms…')
    try{
      const response=await fetch('/api/rooms',{cache:'no-store',signal})
      if(!response.ok)throw new Error()
      const {rooms}=await response.json()
      if(signal.aborted)return
      list.replaceChildren(...rooms.map(listing))
      list.scrollTop=0
      empty.hidden=rooms.length>0
      empty.textContent=rooms.length?'':t('No public rooms yet. Create one below.')
    }catch{
      if(!signal.aborted)empty.textContent=t('Could not load rooms. Try refreshing.')
    }
  }
  function configureCapacity(){
    const survival=form.elements.mode.value==='survival'
    $('roomCapacity').querySelector('legend').textContent=t(survival?'Pilots':'Team size')
    const options=form.elements.capacity
    if(survival&&options.value==='2')options.value='4'
    for(const input of options){
      input.disabled=input.parentElement.hidden=survival&&input.value==='2'
      input.nextElementSibling.textContent=survival?input.value:teamSize(input.value)
    }
  }
  $('roomMode').onchange=configureCapacity
  function open(){
    form.reset()
    suggest.hidden=false
    name.removeAttribute('aria-invalid')
    const size=document.querySelector('#teamSizes [data-size][aria-pressed=true]')?.dataset.size
    if(size)form.elements.capacity.value=String(2*Number(size))
    configureCapacity()
    display('browse',t('Public rooms'))
    return refresh()
  }
  function error(message){
    // Preserve the user's form on rejection so they can correct and retry.
    room=pilot=null
    loading=false
    display('browse',t('Public rooms'))
    notice(message)
    return refresh()
  }
  $('browseRooms').onclick=open
  $('roomRefresh').onclick=refresh
  name.oninput=()=>{
    suggest.hidden=!!name.value.trim()
    name.removeAttribute('aria-invalid')
    notice('')
  }
  // A controller can fill the field without opening a software keyboard.
  // Keep the suggested name editable and leave creation as a separate action.
  suggest.onclick=()=>{
    if(name.value.trim())return
    const focused=document.activeElement===suggest
    const listed=new Set([...list.querySelectorAll('bdi')].map(node=>node.textContent))
    const start=Math.floor(Math.random()*9000)
    for(let i=0;i<=listed.size;i++){
      name.value=t('Lake {number}',{number:1000+(start+i)%9000})
      if(!listed.has(name.value))break
    }
    name.dispatchEvent(new Event('input',{bubbles:true}))
    if(focused)$('roomMode').querySelector(':checked').focus()
  }
  form.onsubmit=event=>{
    event.preventDefault()
    const raw=name.value,value=raw.normalize('NFC').trim().replace(/\s+/gu,' ')
    const invalidLength=!value||[...value].length>32
    if(invalidLength||/[<>\p{C}\p{Zl}\p{Zp}]/u.test(raw)){
      notice(t(invalidLength?'Enter a room name of up to 32 characters.':
        'Remove angle brackets and control characters from the room name.'))
      name.setAttribute('aria-invalid','true')
      name.focus()
      return
    }
    pending()
    create({name:value,map:'lake',mode:form.elements.mode.value,capacity:Number(form.elements.capacity.value),
      visibility:$('roomPrivate').checked?'private':'public'})
  }

  function seat(slot){
    const p=room.players.find(player=>player.slot===slot)
    const row=element('li')
    const survival=room.mode==='survival'
    if(!p&&!survival){
      row.textContent=t('Open seat')
      return row
    }
    const plane=p?(p.jet==='su57'?'Su-57':'F-22'):t('Open seat')
    const you=slot===room.slot&&t('You')
    // Survival uses the same numbered callsigns on the roster and HUD.
    const label=survival?['P'+(slot+1),you].filter(Boolean).join(' · '):plane
    const subtitle=[survival?plane:you,p?.host&&t('Host')].filter(Boolean).join(' · ')
    const identity=element('strong',label)
    if(survival)identity.title=t('Pilot {number}',{number:slot+1})
    if(subtitle)identity.append(element('small',subtitle))
    row.append(identity)
    if(!p)return row
    row.dataset.slot=slot
    row.dataset.ready=p.ready
    row.append(element('span',t(p.ready?'Ready':'Waiting')))
    return row
  }
  function squad(side){
    const column=element('div'),list=element('ul')
    list.append(...Array.from({length:room.capacity/2},(_,i)=>seat(side+2*i)))
    column.append(element('h3',t(side?'Red team':'Blue team')),list)
    return column
  }
  function busy(value){
    // Disabling a fieldset or Ready while awaiting the server can move
    // focus to the page. Never take it back from another menu control.
    const active=document.activeElement
    if(value&&!loading&&(active===confirm||jet.contains(active)||team.contains(active)))restoreFocus=active
    loading=value
    if(!pilot)return
    jet.disabled=loading||pilot.ready
    team.disabled=team.hidden||jet.disabled
    confirm.disabled=loading
    confirm.textContent=t(loading?'Preparing':pilot.ready?'Unready':'Ready')
    if(!loading&&restoreFocus){
      if(dialog.open&&(active===document.body||active===dialog)){
        const target=restoreFocus.matches(':enabled')?restoreFocus:confirm
        target.focus()
      }
      restoreFocus=null
    }
  }
  function show(next){
    room=next
    pilot=room.players.find(p=>p.slot===room.slot)
    display('lobby',room.name,[t('Mountain Lake'),format(room),
      t(room.visibility==='private'?'Private':'Public')].join('  /  '))
    const roster=$('roomRoster'),survival=room.mode==='survival'
    roster.dataset.mode=room.mode
    team.hidden=survival
    $('roomRule').hidden=!survival
    if(survival){
      const pilots=element('ul')
      pilots.append(...Array.from({length:room.capacity},(_,i)=>seat(i)))
      roster.replaceChildren(pilots)
    }else{
      roster.replaceChildren(squad(0),squad(1))
      for(const input of team.querySelectorAll('input')){
        const side=Number(input.value)
        input.checked=room.slot%2===side
        input.disabled=!input.checked&&room.players.filter(p=>p.slot%2===side).length>=room.capacity/2
      }
    }
    for(const input of jet.querySelectorAll('input'))input.checked=input.value===pilot.jet
    $('roomProgress').textContent=t('{count} / {capacity} ready. The match starts when everyone is ready.',
      {count:room.players.filter(p=>p.ready).length,capacity:room.capacity})
    busy(loading)
  }
  team.onchange=jet.onchange=()=>{
    notice('')
    const side=room.mode==='survival'?room.slot%2:Number(team.querySelector(':checked').value)
    select(jet.querySelector(':checked').value,side)
  }
  confirm.onclick=()=>{notice('');ready(!pilot.ready)}
  $('roomCopy').onclick=async()=>{
    const id=room.id
    const url=location.origin+location.pathname+'?online#room='+encodeURIComponent(id)
    try{
      await navigator.clipboard.writeText(url)
      if(room?.id===id)notice(t('Invite link copied.'))
    }catch{
      if(room?.id!==id)return
      link.hidden=false
      link.value=url
      link.focus()
      link.select()
      notice(t('Copy the selected link to invite a friend.'))
    }
  }
  return {open,pending,show,busy,error,notice,hide}
}
