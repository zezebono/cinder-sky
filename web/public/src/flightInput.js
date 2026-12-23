import {pitchCommand} from './maneuvers.js'

const strongest=(a=0,b=0)=>Math.abs(a)>=Math.abs(b)?a:b

// Sample once per rendered frame. Digital steering takes priority per axis.
// A controller can disconnect without clearing another source's held keys.
export function readFlightInput(out,keys,{pad,tilt,pull,keyboard=keys},look){
  // The touch throttle and scripted flights also use ShiftLeft. Only a
  // physical keyboard chord takes the arrows away from the flight controls.
  const shift=keyboard.has('ShiftLeft')||keyboard.has('ShiftRight')
  const horizontal=shift&&(keyboard.has('ArrowLeft')||keyboard.has('ArrowRight'))
  const vertical=shift&&(keyboard.has('ArrowUp')||keyboard.has('ArrowDown'))
  if(look){
    look.x=horizontal?Number(keyboard.has('ArrowRight'))-Number(keyboard.has('ArrowLeft')):pad?.lookX??0
    look.y=vertical?Number(keyboard.has('ArrowDown'))-Number(keyboard.has('ArrowUp')):pad?.lookY??0
  }
  const left=keys.has('KeyA')||(!horizontal&&keys.has('ArrowLeft'))
  const right=keys.has('KeyD')||(!horizontal&&keys.has('ArrowRight'))
  const manual=keys.has('KeyS')||keys.has('KeyW')||(!vertical&&(keys.has('ArrowUp')||keys.has('ArrowDown')))
  out.roll=left||right?Number(left)-Number(right):strongest(pad?.roll,tilt?.roll)
  const pitch=vertical?Number(keys.has('KeyS'))-Number(keys.has('KeyW')):pitchCommand(keys)
  out.pitch=manual?pitch:pull?1:strongest(pad?.pitch,tilt?.pitch)
  out.brake=keys.has('KeyE')?1:pad?.brake??0
  const boost=!horizontal&&!vertical&&(keys.has('ShiftLeft')||keys.has('ShiftRight'))
  out.boost=out.brake?0:boost?1:pad?.boost??0
  return out
}
