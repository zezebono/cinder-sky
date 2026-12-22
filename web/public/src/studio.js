import {createReplay} from './replay.js'
import {shots,shotOptions,passName,hz,toTick,duration} from './scenarios.js'

export function frameReplay(params){
  return createReplay(shotOptions(params))
}

export async function openStudio(query){
  const opts=shotOptions(query),interactive=query.has('studio')
  const $=id=>document.getElementById(id)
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
    for(const [k,v] of Object.entries({qaFrame:opts.scene,jet:opts.jet,sky:opts.sky,seed:opts.seed,
      pass:opts.pass,hud:Number(opts.hud)}))url.searchParams.set(k,v)
    if(query.get('gpu')==='gl')url.searchParams.set('gpu','gl')
    if(query.has('lighting'))url.searchParams.set('lighting',query.get('lighting'))
    frame=document.createElement('iframe')
    frame.title='Cinder Sky · '+shots[opts.scene].title
    frame.tabIndex=-1
    frame.inert=true
    frame.src=url.href
    viewport.append(frame)
    const deadline=performance.now()+90000
    while(!frame.contentWindow.rainlineQA){
      if(frame.contentWindow.__qaError)throw Error(frame.contentWindow.__qaError)
      if(performance.now()>deadline)throw Error('장면 로딩 시간 초과')
      await new Promise(resolve=>setTimeout(resolve,30))
    }
    player=frame.contentWindow.rainlineQA
  }
  async function task(operation){
    if(busy)throw Error('다른 검수를 진행 중입니다.')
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
      <a href="/" title="게임으로 돌아가기"><img alt="">CINDER SKY <span>STUDIO</span></a>
      <select id="scenePick" aria-label="테스트 장면"></select>
      <select id="airframePick" aria-label="기종"><option value="f22">F-22</option><option value="su57">Su-57</option></select>
      <select id="skyPick" aria-label="조명 환경"></select>
      <select id="lightPick" aria-label="조명 처리 단계" title="누적 적용되는 조명 효과"></select>
      <div class="labTabs" role="group" aria-label="렌더링 모드">
        <button data-pass="wire">와이어</button><button data-pass="clay">클레이</button>
        <button data-pass="material">재질</button><button data-pass="final">최종</button>
      </div>
    </div>
    <div class="labBottom">
      <div class="labLine">
        <button id="runScene">재생</button>
        <output id="timeRead"></output>
        <input id="seekScene" type="range" min="0" step="1" value="0" aria-label="시뮬레이션 시간">
        <button id="hudCheck" aria-pressed="false">HUD</button>
        <button id="measure">5초 측정</button>
        <button id="exportTake" title="초기 상태, 조작, 카메라와 이벤트를 JSON으로 저장">기록 저장</button>
        <button id="still">원본 크기 ↗</button>
      </div>
      <div class="labDetails"><span id="shotData"></span><span role="status" id="meter"></span></div>
    </div>`
  panel.querySelector('img').src=document.querySelector('link[rel=icon]').href
  document.body.append(panel)
  const $=id=>panel.querySelector('#'+id)
  const label=t=>(t/hz).toFixed(2)+' s'
  const slider=$('seekScene'),meter=$('meter')
  slider.max=duration*hz
  for(const [k,{title}] of Object.entries(shots))$('scenePick').add(new Option(k+'　'+title,k))
  ;['맑은 낮','수면 역광','산악 호수','구름 아래','노을','구름 사이'].forEach((s,i)=>$('skyPick').add(new Option(s,i)))
  $('scenePick').value=options.scene
  $('airframePick').value=options.jet
  $('skyPick').value=options.sky
  const env=new URLSearchParams(location.search)
  const grade=$('lightPick')
  ;['기존','접촉 음영','반사','간접광','광선 추적','시간축 필터'].forEach((text,i)=>grade.add(new Option('G'+i+' · '+text,i)))
  grade.value=/^[0-5]$/.test(env.get('lighting'))?env.get('lighting'):'5'
  const params=()=>new URLSearchParams({...(env.get('gpu')==='gl'?{gpu:'gl'}:{}),lighting:grade.value,studio:'',replay:options.scene,jet:options.jet,pass:options.pass,
    t:String(options.tick/hz),sky:options.sky,seed:options.seed,hud:Number(options.hud)})
  function load(newScene){
    const p=params()
    p.set('jet',$('airframePick').value)
    p.set('sky',$('skyPick').value)
    if(newScene){p.set('replay',$('scenePick').value);p.delete('sky');p.delete('hud');p.delete('t')}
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
    $('runScene').textContent='정지'
    try{await play()}catch(e){error(e)}
    finally{playing=false;$('runScene').textContent='재생'}
  }
  $('measure').onclick=async()=>{
    meter.textContent='최종 화면에서 측정 중…'
    try{
      const b=await api.benchmark(5)
      meter.textContent=b.width+' × '+b.height+'　'+b.fps+' FPS　P95 '+b.p95Ms+' ms　50 ms 초과 '+b.hitches+'회'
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
      $('shotData').textContent=[backend,'F '+String(tick).padStart(4,'0'),Math.round(state.speed*3.6)+' km/h',
        Math.round(state.altitude)+' m',
        state.impact!=='none'?state.impact:state.tracking==='off'?'':state.tracking].filter(Boolean).join('　/　')
    }
  }
}
