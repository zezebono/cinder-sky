// Poll only while the game has focus. The owner calls reset on blur and
// mode changes so held controls cannot carry into the next flight or menu.
const clamp=(value,min,max,fallback=0)=>Number.isFinite(value)?Math.max(min,Math.min(max,value)):fallback
const level=button=>clamp(button?.value??(button?.pressed?1:button),0,1)

// Standard Gamepad positions are south, east, west, north. A Switch Pro
// prints B, A, Y, X there. Normalize before edge detection so menus, held
// buttons, simultaneous presses and flight gestures all see the same names.
const switchFace=[1,0,3,2]
function autoLayout(pad){
  // Only classify a new connection. Never persist or send the device ID.
  try{
    const pro=/\b(?:Nintendo Switch Pro|Switch Pro Controller)\b|^Pro Controller\b|\b057e\b.*\b2009\b/i
    return pro.test(pad.id??'')?'switch':'standard'
  }catch{return 'standard'}
}

// A negative state means the trigger was held on entry. Release it before
// arming. Separate onset and release thresholds filter noise near neutral.
function trigger(button,previous){
  const value=level(button)
  if(value<=.04)return 0
  if(previous<0)return -1
  return previous>0||value>=.08?value:0
}

// Interpret Y only in flight. A held trigger takes precedence over bank
// input. Retain the second press until Y is released, even if LT comes up.
export function padGestures(){
  let pressed=false,first=-Infinity,released=-Infinity,rollUntil=-Infinity
  function reset(){
    pressed=false
    first=released=rollUntil=-Infinity
  }
  function sample(y,{brake,roll},now){
    const edge=y&&!pressed
    if(brake<.35)first=released=-Infinity
    if(!y){
      if(pressed&&now-first<=240)released=now
      pressed=false
      first=rollUntil=-Infinity
      return
    }
    pressed=true
    if(edge){
      if(brake>=.35){
        if(now-released<=320){
          released=-Infinity
          return 'cobra'
        }
        first=now
      }else rollUntil=now+130
    }
    // Allow the thumb to arrive slightly after the Y button. One roll per
    // press, even if the pilot holds the stick through the entire maneuver.
    if(now<=rollUntil&&Math.abs(roll)>=.32&&brake<.35){
      rollUntil=-Infinity
      return roll>0?'left':'right'
    }
  }
  return {sample,reset}
}

export function createGamepad({
  getPads=()=>navigator.getGamepads?.()||[],action=()=>{},connection=()=>{},onReset=()=>{},layoutChanged=()=>{}
}={}){
  const axes={pitch:0,roll:0,brake:0,boost:0,lookX:0,lookY:0}
  let selected=-1,status='disconnected',generation=0
  let layout='standard',detected=null
  let active=0,muted=0xffff,centered=false,lookCentered=false,brake=-1,boost=-1

  function reset(){
    generation++
    centered=lookCentered=false
    brake=boost=-1
    axes.pitch=axes.roll=axes.brake=axes.boost=axes.lookX=axes.lookY=0
    const released=active
    active=0
    muted=0xffff
    for(let i=0;i<16;i++)if(released&(1<<i))action(i,false)
    // A pending tap can outlive its button-up edge.
    onReset()
  }

  // A reconnect can reuse a slot before the next poll sees it empty.
  function disconnect(index){
    if(selected<0||index!==selected)return
    selected=-1
    detected=null
    reset()
    status='disconnected'
    connection(status)
  }

  function poll({deadzone=.12,sensitivity=1,invert=false,layout:preference='standard'}={}){
    // Browsers may replace snapshots every frame. Stick to one slot until
    // it disappears and never retain a device name or its button objects.
    let pads,pad,index=-1,next='disconnected'
    try{pads=getPads()}catch{next='unsupported'}
    for(let i=0;i<(pads?.length??0);i++){
      const current=pads[i]
      if(!current||current.connected===false)continue
      if(current.mapping!=='standard'||!(current.axes?.length>=2)||!current.buttons){
        if(!pad)next='unsupported'
        continue
      }
      const slot=Number.isInteger(current.index)?current.index:i
      if(pad&&slot!==selected)continue
      pad=current
      index=slot
      next='connected'
      if(index===selected)break
    }
    const replaced=index!==selected
    if(replaced){
      selected=index
      detected=null
      reset()
    }
    if(preference==='auto'&&pad&&!detected)detected=autoLayout(pad)
    const nextLayout=preference==='auto'?(detected??'standard'):preference
    if(layout!==nextLayout){
      // A held A must not become a B press after changing the layout.
      if(!replaced)reset()
      layout=nextLayout
      layoutChanged(layout)
    }
    if(status!==next){
      status=next
      connection(status)
    }
    if(!pad)return axes

    const x=clamp(pad.axes[0],-1,1),y=clamp(pad.axes[1],-1,1)
    const radius=Math.hypot(x,y),zone=clamp(deadzone,0,.95,.12)
    if(radius<=zone)centered=true
    if(centered&&radius>zone){
      const travel=(Math.min(1,radius)-zone)/(1-zone)
      const gain=Math.min(1,travel*clamp(sensitivity,0,4,1))/radius
      axes.roll=-x*gain||0
      axes.pitch=(invert?-y:y)*gain||0
    }else axes.roll=axes.pitch=0

    // Arm the two sticks independently. Pitch inversion only affects flight.
    const u=clamp(pad.axes[2],-1,1),v=clamp(pad.axes[3],-1,1)
    const length=Math.hypot(u,v)
    if(length<=zone)lookCentered=true
    const scale=lookCentered&&length>zone?(Math.min(1,length)-zone)/((1-zone)*length):0
    axes.lookX=u*scale||0
    axes.lookY=v*scale||0

    const buttons=pad.buttons
    brake=trigger(buttons[6],brake)
    boost=trigger(buttons[7],boost)
    axes.brake=Math.max(0,brake)
    axes.boost=axes.brake?0:Math.max(0,boost)

    // Arm buttons independently. One held button at connection must not
    // prevent a different button from working after its own release.
    let down=0
    for(let i=0;i<16;i++){
      if(i===6||i===7)continue
      const input=buttons[layout==='switch'&&i<4?switchFace[i]:i]
      if(input?.pressed??level(input)>=.5)down|=1<<i
    }
    muted&=down
    const changes=active^(down&~muted),before=generation
    for(let i=0;i<16;i++){
      const bit=1<<i
      if(!(changes&bit))continue
      active^=bit
      action(i,!!(active&bit))
      // A menu action can reset input in the middle of this same poll.
      if(generation!==before)break
    }
    return axes
  }
  return {poll,reset,disconnect,axes,held:button=>!!(active&(1<<button))}
}
