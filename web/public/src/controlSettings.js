import {save,stored,t} from './i18n.js'

// A tablet can report a mouse as its primary pointer and still accept taps.
export function supportsTouch(coarse=matchMedia('(pointer:coarse)')){
  return globalThis.navigator?.maxTouchPoints>0||coarse.matches
}

const padKey='cinder-sky.pad.'
const common=['A','B','X','Y']
const keys={
  standard:[...common,'L1','R1','L2','R2','View','Start','L3','R3','↑','↓','←','→','L','R'],
  switch:[...common,'L','R','ZL','ZR','−','+','L3','R3','↑','↓','←','→','LS','RS']
}
const actions=['Confirm','Back / switch missile type','Flares','Special maneuvers','Cannon','Launch missile',
  'Brake','Boost','Cycle camera','Pause AI duel','Gamepad controls','Next target',
  'Navigate','Navigate','Navigate','Navigate','Pitch and bank','Look around']
const padMessages={
  connected:['Connected','If the jet drifts when the stick is centered, increase the dead zone.'],
  disconnected:['Disconnected','Press a button on your USB or Bluetooth gamepad to connect.'],
  unsupported:['Unsupported layout','Use a gamepad with a standard button layout or switch your controller to standard mode.']
}

export function createControlSettings(resetPad){
  const $=id=>document.getElementById(id)
  const status=$('padStatus'),invert=$('padInvert')
  // Keep one live object for the input poller. Persist only tuning values.
  const select=$('padLayout'),probe=$('padProbe'),readout=$('padReadout')
  const override=new URLSearchParams(location.search).get('pad')
  const choice=override||stored(padKey+'layout')
  const pad={invert:stored(padKey+'invert')==='on',layout:choice==='standard'||choice==='switch'?choice:'auto'}
  select.value=pad.layout
  select.onchange=()=>{
    pad.layout=select.value
    save(padKey+'layout',pad.layout)
    if(override){
      const url=new URL(location.href)
      url.searchParams.delete('pad')
      try{history.replaceState(history.state,'',url)}catch{}
    }
    refresh()
    resetPad()
  }
  const caps=[...$('padSettings').querySelectorAll('[data-pad-key]')]
  let labels=keys.standard,testing=false,previous=0
  function testButtons(on){
    testing=on
    probe.setAttribute('aria-pressed',String(on))
    probe.textContent=on?t('End test'):t('Test buttons')
    readout.textContent=on?t('Press a button · L3 to exit'):''
    previous=0
    for(const cap of caps)cap.classList.remove('pressed')
  }
  probe.onclick=event=>{
    // Ignore the A press that started the test. Ending it by pointer must
    // not mute a fresh B press before the next animation frame.
    if(!testing&&!event.detail)resetPad()
    testButtons(!testing)
  }
  function showInputs(device){
    if(!testing)return
    const {brake,boost,roll,pitch,lookX,lookY}=device.axes
    let bits=(brake?64:0)|(boost?128:0)|(roll||pitch?65536:0)|(lookX||lookY?131072:0)
    for(let i=0;i<16;i++)if(device.held(i))bits|=1<<i
    if(bits===previous)return
    previous=bits
    for(const cap of caps)cap.classList.toggle('pressed',!!(bits&(1<<cap.dataset.padKey)))
    // Keep the last press legible after a quick tap.
    if(bits)readout.textContent=labels.flatMap((label,i)=>bits&(1<<i)?[label+' · '+t(actions[i])]:[]).join('  /  ')
  }
  function badges(flight){
    const connected=flight&&state==='connected'
    for(const [id,index,tooltip] of [
      ['kind',1,$('kind').dataset.kind==='short'?'Switch to medium range (Q)':'Switch to short range (Q)'],
      ['launch',5,'Fire missile (J)'],['gun',4,'Hold to fire the cannon (X)'],['flare',2,'Flares (Z)']
    ]){
      const node=$(id),key=connected?labels[index]:node.getAttribute('aria-keyshortcuts')
      const cap=node.querySelector('kbd')
      if(cap.textContent!==key)cap.textContent=key
      node.title=t(tooltip).replace(/\([QJXZ]\)$/,'('+key+')')
    }
  }
  let state='disconnected'
  function slider(id,field,format){
    const input=$(id),output=$(id+'Value'),key=padKey+field
    const value=Number(stored(key))
    if(value>=input.min&&value<=input.max)input.value=value
    function read(){
      pad[field]=input.valueAsNumber
      output.value=format(pad[field])
      input.setAttribute('aria-valuetext',output.value)
    }
    input.oninput=()=>{read();save(key,input.value)}
    read()
  }
  slider('padDeadzone','deadzone',value=>Math.round(value*100)+'%')
  slider('padSensitivity','sensitivity',value=>value.toFixed(2)+'×')
  invert.checked=pad.invert
  invert.onchange=()=>{
    pad.invert=invert.checked
    save(padKey+'invert',pad.invert?'on':'off')
    refresh()
  }
  function refresh(){
    const [label,note]=padMessages[state]
    status.dataset.state=state
    status.textContent=t(label)
    $('padNote').textContent=t(note)
    $('padPitch').textContent=t(pad.invert?
      'Push the left stick to raise the nose. Move it left or right to bank.':
      'Pull the left stick to raise the nose. Move it left or right to bank.')
    $('padHint').hidden=state!=='connected'
    document.body.dataset.gamepad=state
    select.options[0].textContent=t('Auto')+(state==='connected'&&pad.layout==='auto'?
      ' · '+(labels===keys.switch?'Switch Pro':t('Standard')):'')
    for(const cap of caps)cap.textContent=labels[cap.dataset.padKey]
    for(const cap of $('padSettings').querySelectorAll('[data-pad-combo]')){
      cap.textContent=cap.dataset.padCombo==='6'?labels[6]+' + Y × 2':labels[16]+' ← / → + Y'
    }
    $('padCobra').textContent=t(labels===keys.switch?'Hold ZL and double-tap Y for a Cobra.':'Hold L2 and double-tap Y for a Cobra.')
    probe.disabled=state!=='connected'
    if(!testing)probe.textContent=t('Test buttons')
  }
  function connection(next){
    state=Object.hasOwn(padMessages,next)?next:'unsupported'
    if(state!=='connected')testButtons(false)
    refresh()
  }
  function layoutChanged(layout){
    document.body.dataset.padLayout=layout
    labels=keys[layout]
    testButtons(false)
    refresh()
  }
  layoutChanged(pad.layout==='switch'?'switch':'standard')
  return {pad,connection,refresh,layoutChanged,badges,showInputs,testButtons,
    get testing(){return testing},get gun(){return state==='connected'?labels[4]:'X'}}
}
