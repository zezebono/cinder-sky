// Two pre-rendered, AI-generated voice banks. Only the selected language is
// downloaded, and only after the player enables sound or previews the radio.
import {asset} from './asset.js'
import {language,t,stored,save} from './i18n.js'
import {supportsTouch} from './controlSettings.js'
import {radioEn} from './radio-en.js'
import {radioKo} from './radio-ko.js'
import {cues} from './radio-cues.js'

const lines={en:radioEn,ko:radioKo}
const pilots=new Set(['copy','lock','medium','short','flare','damage'])
const priority={check:1,copy:1,clear:1,practice:1,engage:1,lock:2,hit:2,painted:3,
  medium:3,short:3,flare:3,evaded:4,damage:4,kill:4,stall:5,terrain:6,inbound:7,win:8,loss:8}
const spacing={painted:8,inbound:4,lock:7,hit:5,damage:5,stall:5,terrain:5,evaded:4}
const voiceKey='cinder-sky.voice',subtitleKey='cinder-sky.subtitles'
const voiceOptions=['auto','en','ko','off']
const $=id=>document.getElementById(id)
export function voiceLocale(option,locale){
  return option==='off'?null:option==='ko'||option==='en'?option:locale
}

export function createRadio(){
  const picker=$('voiceLanguage'),test=$('voiceTest'),subtitles=$('subtitles')
  const caption=$('radioCaption'),note=$('radioNote')
  const saved=stored(voiceKey)
  picker.value=voiceOptions.includes(saved)?saved:'auto'
  subtitles.checked=stored(subtitleKey)!=='off'
  const banks=new Map(),last=new Map()
  const voice=()=>voiceLocale(picker.value,language)
  const hint=()=>t(supportsTouch()?
    'AI-generated voices · In flight, tap the top-right menu, then the speaker.':
    'AI-generated voices · Press M in flight for sound.')
  let current=null,context,mix,enabled=false,previewContext

  function load(ctx,lang){
    if(!banks.has(lang)){
      const request=fetch(asset('./audio/radio-'+lang+'.m4a')).then(response=>{
        if(!response.ok)throw Error('Radio bank unavailable')
        return response.arrayBuffer()
      }).then(bytes=>ctx.decodeAudioData(bytes)).catch(error=>{
        banks.delete(lang)
        throw error
      })
      banks.set(lang,request)
    }
    return banks.get(lang)
  }
  function stop(){
    const item=current
    current=null
    if(!item)return
    clearTimeout(item.timer)
    if(item.source){
      item.source.onended=null
      item.source.stop()
      item.source.disconnect()
    }
    if(item.preview){
      test.textContent=t('Test radio')
      note.textContent=hint()
      previewContext?.suspend().catch(()=>{})
    }else{
      caption.hidden=true
      mix?.radioActive(false)
    }
  }
  function stopPreview(){
    if(current?.preview)stop()
  }
  function reset(){
    stop()
    last.clear()
  }
  function show(item){
    const text=lines[language][item.id]
    if(item.preview){
      test.textContent=t('Stop test')
      note.textContent=text
    }else{
      caption.querySelector('strong').textContent=t(pilots.has(item.id)?'Pilot':'Tower')
      caption.querySelector('span').textContent=text
      caption.hidden=!subtitles.checked
    }
  }
  async function say(id,preview=false){
    const lang=voice()
    if(!lang||!preview&&(!enabled||current?.preview))return
    const now=performance.now()
    if(!preview){
      if(now-(last.get(id)??-Infinity)<1000*(spacing[id]??2))return
      if(current&&priority[current.id]>=priority[id])return
    }
    stop()
    const item=current={id,preview}
    const finish=()=>{
      if(current!==item)return
      if(id==='check'){
        caption.hidden=true
        item.timer=setTimeout(()=>{
          if(current!==item)return
          current=null
          say('copy',preview)
        },210)
      }else stop()
    }
    try{
      if(preview){
        test.textContent=t('Stop test')
        note.textContent=t('Receiving…')
        previewContext??=new AudioContext()
        await previewContext.resume()
        if(item!==current)return
      }
      const ctx=preview?previewContext:context
      const buffer=await load(ctx,lang)
      if(item!==current)return
      // A delayed connection must not play a stale combat warning.
      if(!preview&&id!=='check'&&performance.now()-now>2200){stop();return}
      const [offset,duration]=cues[lang][id]
      const source=item.source=ctx.createBufferSource()
      source.buffer=buffer
      source.connect(preview?ctx.destination:mix.radio)
      if(!preview){
        last.set(id,performance.now())
        mix.radioActive(true)
      }
      show(item)
      source.onended=finish
      source.start(0,offset,duration)
    }catch{
      if(current!==item)return
      if(preview){
        stop()
        note.textContent=t('Radio unavailable. Try again.')
      }else{
        last.set(id,performance.now())
        show(item)
        item.timer=setTimeout(finish,cues[lang][id][1]*1000)
      }
    }
  }

  function refresh(){
    reset()
    test.disabled=!voice()
    note.textContent=hint()
    if(enabled&&voice())load(context,voice()).catch(()=>{})
  }
  picker.onchange=()=>{save(voiceKey,picker.value);refresh()}
  subtitles.onchange=()=>{
    save(subtitleKey,subtitles.checked?'on':'off')
    if(current&&!current.preview)caption.hidden=!subtitles.checked
  }
  test.onclick=()=>current?.preview?stop():say('check',true)
  function audio(ctx,buses,on){
    context=ctx
    mix=buses
    enabled=on
    if(on)stopPreview()
    if(!on)reset()
    else if(voice())load(ctx,voice()).catch(()=>{})
  }
  refresh()
  return {audio,say,refresh,reset,stop,stopPreview}
}
