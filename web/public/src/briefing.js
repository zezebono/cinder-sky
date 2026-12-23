import {bindText,language,setLanguage,t} from './i18n.js'
import {showMatch} from './match.js'

const $=id=>document.getElementById(id)
const planes=['F-22','Su-57']

// The hosted menu shares the game's markup and translations. Only main.js
// can launch a flight, connect a lobby or consume the single pending action.
export function briefing(jet,posters){
  for(const button of $('views').children)button.dataset.gallery=button.textContent
  const translateUI=bindText(document.documentElement)
  const events=new AbortController()
  const on=(target,type,handler)=>target.addEventListener(type,handler,{signal:events.signal})
  const click=(id,handler)=>on($(id),'click',handler)
  const poster=document.createElement('img')
  poster.id='startupPoster'
  poster.alt=''
  poster.draggable=false
  poster.fetchPriority='high'
  $('stage').after(poster)
  const state={
    jet,size:null,action:null,translateUI,
    detach(){events.abort()},
    reveal(){
      poster.remove()
      delete document.body.dataset.preview
    }
  }
  function aircraft(){
    const src=posters?.[state.jet]
    poster.hidden=!src
    if(src)poster.src=src
  }
  // A missing preview must never block the menu or the actual 3D scene.
  on(poster,'error',()=>{poster.hidden=true})

  function render(){
    const {jet,size,action}=state
    const lobby=size===null?null:{size,count:0}
    showMatch(action?'loading':'ready',planes[jet],planes[1-jet],null,lobby)
    if(action){
      $('leaveMatch').textContent=t('Back')
      $('commit').querySelector('span').textContent=t('Preparing')
      if(action!=='commit')$('objective').textContent=t('Loading Mountain Lake…')
    }
  }
  function localize(){
    translateUI()
    $('language').textContent=language.toUpperCase()
    $('textLanguage').value=language
    render()
  }
  function select(size){
    if(state.action)return
    state.size=size
    render()
  }
  function swap(){
    if(state.action)return
    state.jet=1-state.jet
    aircraft()
    render()
  }
  function queue(action){
    if(state.action&&action!=='leaveMatch')return
    state.action=state.action?null:action
    render()
  }
  click('language',()=>{
    setLanguage(language==='en'?'ko':'en')
    localize()
  })
  click('soloMode',()=>select(null))
  click('publicMode',()=>select(state.size||1))
  click('onlineMode',()=>select(0))
  for(const button of $('teamSizes').querySelectorAll('[data-size]')){
    on(button,'click',()=>select(Number(button.dataset.size)))
  }
  click('swapJet',swap)
  for(const id of ['commit','browseRooms','leaveMatch'])click(id,()=>queue(id))
  on(window,'keydown',event=>{
    if(event.altKey||event.ctrlKey||event.metaKey||event.isComposing)return
    const code=event.code
    if(code==='Enter'&&event.target.tagName==='BUTTON')return
    if(!['Enter','Escape','KeyG'].includes(code))return
    event.preventDefault()
    if(event.repeat)return
    if(code==='KeyG')swap()
    else queue(code==='Enter'?'commit':'leaveMatch')
  })
  aircraft()
  localize()
  document.body.dataset.preview='on'
  return state
}
