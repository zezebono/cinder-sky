import {language,setLanguage,t} from './i18n.js'
import {createReplay} from './replay.js'
import {shots,shotOptions,passName,hz,toTick,duration} from './scenarios.js'

export function frameReplay(params){
  return createReplay(shotOptions(params))
}

export async function openStudio(query){
  const opts=shotOptions(query),interactive=query.has('studio')
  const $=id=>document.getElementById(id)
  document.title='CINDER SKY · '+t('Replay studio')+' · '+t(shots[opts.scene].title)
  let frame,player,busy=false,stop=false,ui
  document.body.classList.add('review')
  document.body.classList.toggle('workbench',interactive)
  window.__frameReady=false
  const viewport=document.createElement('div')
  viewport.id='preview'
  document.body.prepend(viewport)

  // A backward seek recreates the full renderer and Jolt world. Residual
  // particles, cockpit clocks and pooled wrecks cannot leak into frame zero.
  async function reset(){
    if(frame){
      player?.dispose()
      frame.remove()
    }
    player=null
    const url=new URL(location.pathname,location.origin)
    for(const [k,v] of Object.entries({qaFrame:opts.scene,lang:language,jet:opts.jet,sky:opts.sky,seed:opts.seed,
      pass:opts.pass,hud:Number(opts.hud)}))url.searchParams.set(k,v)
    if(query.get('gpu')==='gl')url.searchParams.set('gpu','gl')
    if(query.has('lighting'))url.searchParams.set('lighting',query.get('lighting'))
    frame=document.createElement('iframe')
    frame.title='Cinder Sky · '+t(shots[opts.scene].title)
    frame.tabIndex=-1
    frame.inert=true
    frame.src=url.href
    viewport.append(frame)
    const deadline=performance.now()+90000
    while(!frame.contentWindow.rainlineQA){
      if(frame.contentWindow.__qaError)throw Error(frame.contentWindow.__qaError)
      if(performance.now()>deadline)throw Error(t('Scene loading timed out.'))
      await new Promise(resolve=>setTimeout(resolve,30))
    }
    player=frame.contentWindow.rainlineQA
  }
  async function task(operation){
    if(busy)throw Error(t('Another test is running.'))
    busy=true
    window.__frameReady=false
    ui?.busy(true)
    try{
      const result=await operation()
      opts.tick=player.snapshot().tick
      ui?.update(player.snapshot())
      window.__frameReady=true
      return result
    }finally{
      busy=false
      ui?.busy(false)
    }
  }
  function seek(seconds){
    return task(async()=>{
      const tick=toTick(seconds)
      if(!player||tick<player.snapshot().tick)await reset()
      return player.seek(tick/hz)
    })
  }
  const api={
    seek,snapshot:()=>player.snapshot(),exportTake:()=>player.tape(),
    setPass:value=>task(()=>player.setPass(opts.pass=passName(value))),
    setHUD:value=>task(()=>player.setHUD(opts.hud=!!value)),
    benchmark:seconds=>task(async()=>{
      opts.pass='final'
      if(player.snapshot().tick!==0)await reset()
      await player.setPass('final')
      return player.benchmark(seconds)
    })
  }
  if(interactive){
    ui=studioControls(opts,api,async()=>{
      stop=false
      if(busy){stop=true;return}
      return task(async()=>{
        if(opts.tick===duration*hz)await reset()
        const initial=player.snapshot().tick,start=performance.now()
        while(!stop){
          const tick=Math.min(duration*hz,initial+Math.floor((performance.now()-start)*hz/1000))
          await player.seek(tick/hz,true)
          ui.update(player.snapshot())
          if(tick===duration*hz)break
        }
      })
    })
  }
  window.rainlineQA=api
  await seek(opts.tick/hz)
  $('load').hidden=true
}

function studioControls(options,api,play){
  const panel=document.createElement('section')
  panel.id='lab'
  panel.innerHTML=`
    <div class="labTop">
      <a href="/?lang=${language}" title="${t('Back to game')}"><img alt="">CINDER SKY <span>STUDIO</span></a>
      <select id="scenePick" aria-label="${t('Scene')}"></select>
      <select id="airframePick" aria-label="${t('Aircraft')}"><option value="f22">F-22</option><option value="su57">Su-57</option></select>
      <select id="skyPick" aria-label="${t('Sky')}"></select>
      <select id="lightPick" aria-label="${t('Lighting stage')}" title="${t('Each stage includes all previous lighting effects.')}"></select>
      <div class="labTabs" role="group" aria-label="${t('Render mode')}">
        <button data-pass="wire">${t('Wire')}</button><button data-pass="clay">${t('Clay')}</button>
        <button data-pass="material">${t('Material')}</button><button data-pass="final">${t('Final')}</button>
      </div>
    </div>
    <div class="labBottom">
      <div class="labLine">
        <button id="runScene">${t('Play')}</button>
        <output id="timeRead"></output>
        <input id="seekScene" type="range" min="0" step="1" value="0" aria-label="${t('Replay time')}">
        <button id="hudCheck" aria-pressed="false">HUD</button>
        <button id="measure">${t('Test 5 s')}</button>
        <button id="exportTake" title="${t('Save initial state, controls, camera and events as JSON')}">${t('Save take')}</button>
        <button id="still">${t('Full size')} ↗</button>
        <select id="studioLanguage" aria-label="${t('Language')}" title="${t('Language')}">
          <option value="en" lang="en">EN</option><option value="ko" lang="ko">KO</option>
        </select>
      </div>
      <div class="labDetails"><span id="shotData"></span><span role="status" id="meter"></span></div>
    </div>`
  panel.querySelector('img').src=document.querySelector('link[rel=icon]').href
  document.body.append(panel)
  const $=id=>panel.querySelector('#'+id)
  const label=tick=>(tick/hz).toFixed(2)+' s'
  const statusLabels={
    ground:'Ground impact',water:'Water impact',pending:'Searching',hidden:'Obscured',
    edge:'Off screen',far:'Out of range',outside:'Outside reticle',locked:'Locked',focus:'Acquiring'
  }
  const slider=$('seekScene'),meter=$('meter')
  slider.max=duration*hz
  for(const [k,{title}] of Object.entries(shots))$('scenePick').add(new Option(k+' · '+t(title),k))
  ;['Clear skies','Backlit lake','Mountain lake','Below clouds','Sunset','Between clouds']
    .forEach((s,i)=>$('skyPick').add(new Option(t(s),i)))
  $('scenePick').value=options.scene
  $('airframePick').value=options.jet
  $('skyPick').value=options.sky
  const env=new URLSearchParams(location.search)
  const grade=$('lightPick')
  ;['Base','Contact shadows','Reflections','Indirect light','Ray tracing','Temporal filter']
    .forEach((text,i)=>grade.add(new Option('G'+i+' · '+t(text),i)))
  grade.value=/^[0-5]$/.test(env.get('lighting'))?env.get('lighting'):'5'
  const params=()=>new URLSearchParams({...(env.get('gpu')==='gl'?{gpu:'gl'}:{}),lighting:grade.value,lang:language,studio:'',replay:options.scene,jet:options.jet,pass:options.pass,
    t:String(options.tick/hz),sky:options.sky,seed:options.seed,hud:Number(options.hud)})
  function load(newScene){
    const p=params()
    p.set('jet',$('airframePick').value)
    p.set('sky',$('skyPick').value)
    if(newScene){p.set('replay',$('scenePick').value);p.delete('sky');p.delete('hud');p.delete('t')}
    location.search=p
  }
  $('studioLanguage').value=language
  $('studioLanguage').onchange=()=>{
    const lang=$('studioLanguage').value
    const p=params()
    p.set('lang',lang)
    setLanguage(lang)
    location.search=p
  }
  $('scenePick').onchange=()=>load(true)
  grade.onchange=()=>{options.pass='final';load(false)}
  $('airframePick').onchange=$('skyPick').onchange=()=>load(false)
  function error(e){meter.textContent=e.message;console.error(e)}
  const tabs=panel.querySelectorAll('[data-pass]')
  for(const b of tabs)b.onclick=()=>api.setPass(b.dataset.pass).catch(error)
  slider.oninput=()=>$('timeRead').value=label(slider.value)
  slider.onchange=()=>api.seek(slider.value/hz).catch(error)
  $('hudCheck').onclick=()=>api.setHUD(!options.hud).catch(error)
  $('exportTake').onclick=()=>{
    const tape=api.exportTake(),a=document.createElement('a')
    a.download=tape.scene+'-'+tape.jet+'-'+tape.tick+'.json'
    a.href=URL.createObjectURL(new Blob([JSON.stringify(tape)],{type:'application/json'}))
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),1200)
  }
  $('still').onclick=()=>{
    const p=params();p.delete('studio')
    window.open(location.pathname+'?'+p,'_blank','noopener')
  }
  let playing=false
  $('runScene').onclick=async()=>{
    if(playing){await play();return}
    playing=true
    $('runScene').textContent=t('Pause')
    try{await play()}catch(e){error(e)}
    finally{playing=false;$('runScene').textContent=t('Play')}
  }
  $('measure').onclick=async()=>{
    meter.textContent=t('Measuring the final render…')
    try{
      const b=await api.benchmark(5)
      meter.textContent=b.width+' × '+b.height+'　'+b.fps+' FPS　P95 '+b.p95Ms+' ms　'+t('Frames over 50 ms · {count}',{count:b.hitches})
    }catch(e){error(e)}
  }
  return {
    busy(value){
      for(const el of panel.querySelectorAll('select,button,input'))el.disabled=value&&!(playing&&el===$('runScene'))
      if(!value)history.replaceState(null,'',location.pathname+'?'+params())
    },
    update(snapshot){
      const {state,tick,backend,pass}=snapshot
      if(backend==='WebGL 2'){
        grade.options[4].disabled=grade.options[5].disabled=true
        if(grade.value>3)grade.value='3'
      }
      for(const b of tabs)b.setAttribute('aria-pressed',String(pass===b.dataset.pass))
      $('hudCheck').setAttribute('aria-pressed',String(options.hud&&pass==='final'))
      slider.value=tick
      $('timeRead').value=label(tick)
      const status=statusLabels[state.impact]??statusLabels[state.tracking]
      $('shotData').textContent=[backend,'F '+String(tick).padStart(4,'0'),Math.round(state.speed*3.6)+' km/h',
        Math.round(state.altitude)+' m',
        status?t(status):''].filter(Boolean).join('　/　')
    }
  }
}
