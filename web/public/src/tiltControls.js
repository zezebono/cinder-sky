import {save,stored,t} from './i18n.js'
import {createTilt} from './tilt.js'

const labels={
  off:'Hold the phone in a comfortable position before enabling tilt.',
  pending:'Waiting for motion data. Keep your phone steady.',
  active:'Tilt to steer. Tap Center in flight to set a new neutral position.',
  unavailable:'No motion data. Use the arrow buttons or try again over HTTPS.',
  denied:'Motion access denied. Use the arrow buttons or change your browser permissions.'
}

// Preferences survive a reload, sensor access does not. Only an explicit
// press may request access or start reading orientation events.
export function createTiltControls(note){
  const $=id=>document.getElementById(id),quick=$('tiltQuick'),toggle=$('tiltToggle')
  const slider=$('tiltSensitivity'),invert=$('tiltInvert')
  const gain=Number(stored('cinder-sky.tilt.sensitivity'))
  if(gain>=slider.min&&gain<=slider.max)slider.value=gain
  invert.checked=stored('cinder-sky.tilt.invert')==='on'
  const settings={sensitivity:slider.valueAsNumber,invert:invert.checked}
  let state='off'
  function refresh(){
    const active=state==='active',waiting=state==='pending'
    const action=t(active||waiting?'Disable tilt':'Enable tilt')
    toggle.textContent=action
    quick.textContent=t(active?'Center':waiting?'Stop':'Tilt')
    quick.title=active?t('Set neutral'):action
    quick.setAttribute('aria-label',quick.title)
    $('tiltCenter').disabled=!active
    $('tiltStatus').textContent=t(labels[state])
    document.body.dataset.tilt=state
  }
  const tilt=createTilt({status(next){
    state=next
    refresh()
    if((state==='unavailable'||state==='denied')&&!$('guide').open)note(t(labels[state]))
  }})
  function center(){
    if(tilt.center()&&!$('guide').open)note(t('Tilt centered'))
  }
  function change(event){
    if(state==='active'||state==='pending')tilt.disable()
    else tilt.enable(event)
  }
  toggle.onclick=change
  quick.onclick=event=>state==='active'?center():change(event)
  $('tiltCenter').onclick=center
  $('tiltOff').onclick=tilt.disable
  function read(){
    settings.sensitivity=slider.valueAsNumber
    $('tiltValue').value=settings.sensitivity.toFixed(2)+'×'
  }
  slider.oninput=()=>{read();save('cinder-sky.tilt.sensitivity',slider.value)}
  invert.onchange=()=>{
    settings.invert=invert.checked
    save('cinder-sky.tilt.invert',invert.checked?'on':'off')
  }
  read()
  refresh()
  return {axes:tilt.axes,reset:tilt.reset,refresh,poll:dt=>tilt.poll(settings,dt)}
}
