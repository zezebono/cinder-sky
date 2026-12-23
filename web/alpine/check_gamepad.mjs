import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createGamepad,padGestures} from '../public/src/gamepad.js'

const neutral={pitch:0,roll:0,brake:0,boost:0,lookX:0,lookY:0}
const close=(value,expected)=>assert.ok(Math.abs(value-expected)<1e-10,value+' vs '+expected)
function device(index=0){
  return {index,mapping:'standard',connected:true,axes:[0,0,0,0],
    get id(){throw Error('Device identifiers must not be inspected')},
    buttons:Array.from({length:17},()=>({pressed:false,value:0}))}
}
function rig(){
  const pads=[],events=[],connections=[]
  let reads=0
  const pad=createGamepad({
    getPads(){reads++;return pads},
    action:(...e)=>events.push(e),connection:(...e)=>connections.push(e)
  })
  return {...pad,pads,events,connections,get reads(){return reads}}
}

test('one read per frame, stable axes, radial deadzone and live settings',()=>{
  const pad=rig(),p=pad.pads[0]=device()
  const axes=pad.axes
  assert.equal(pad.poll(),axes)
  p.axes=[-.08,.08,.06,-.05]
  pad.poll()
  assert.deepEqual(axes,neutral)
  p.axes=[-.56,0]
  pad.poll()
  close(axes.roll,.5)
  pad.poll({sensitivity:.6})
  close(axes.roll,.3)
  p.axes=[0,.6]
  pad.poll({deadzone:.2})
  close(axes.pitch,.5)
  pad.poll({deadzone:.2,invert:true})
  close(axes.pitch,-.5)
  p.axes=[1,-1]
  pad.poll({sensitivity:2})
  close(axes.pitch,-Math.SQRT1_2)
  close(axes.roll,-Math.SQRT1_2)
  assert.equal(pad.reads,7)
  assert.deepEqual(pad.connections,[['connected']])
})

test('look stick centers independently of steering and ignores flight inversion and gain',()=>{
  const pad=rig(),p=pad.pads[0]=device()
  p.axes=[0,0,1,-1]
  pad.poll()
  p.axes=[-1,0,1,-1]
  assert.deepEqual(pad.poll(),{...neutral,roll:1})
  p.axes=[0,0,0,0]
  pad.poll()
  p.axes=[0,0,0,-.56]
  close(pad.poll({invert:true,sensitivity:.5}).lookY,-.5)
  p.axes=[0,0,1,-1]
  pad.poll()
  close(pad.axes.lookX,Math.SQRT1_2)
  close(pad.axes.lookY,-Math.SQRT1_2)
  p.buttons[3].pressed=true
  pad.poll()
  assert.ok(pad.held(3))
  pad.disconnect(0)
  assert.ok(!pad.held(3))
  assert.deepEqual(pad.poll(),neutral)
  assert.ok(!pad.held(3))
})

test('Y rolls once in the bank direction, with a short window to move the stick',()=>{
  const {sample}=padGestures()
  const bank=roll=>({roll,brake:0})
  assert.equal(sample(true,bank(1),0),'left')
  assert.equal(sample(true,bank(-1),30),undefined)
  sample(false,bank(0),40)
  assert.equal(sample(true,bank(.1),60),undefined)
  assert.equal(sample(true,bank(-.5),140),'right')
  sample(false,bank(0),200)
  assert.equal(sample(true,bank(0),250),undefined)
  assert.equal(sample(true,bank(1),400),undefined)
})

test('L2 takes priority over banking and requires two Y presses without a break',()=>{
  const {sample,reset}=padGestures()
  const brake={roll:1,brake:.6}
  const tap=now=>{
    assert.equal(sample(true,brake,now),undefined)
    sample(false,brake,now+70)
  }
  tap(0)
  sample(false,neutral,95)
  tap(130)
  reset()
  tap(230)
  tap(650)
  assert.equal(sample(true,brake,830),'cobra')
  assert.equal(sample(true,brake,1400),undefined)
  sample(false,brake,1420)
  tap(1490)
})

test('analog boost and brake retain pressure and release below the lower threshold',()=>{
  const pad=rig(),p=pad.pads[0]=device()
  pad.poll()
  function triggers(lt,rt,brake,boost){
    p.buttons[6]={value:lt,pressed:lt>.5}
    p.buttons[7]={value:rt,pressed:rt>.5}
    assert.deepEqual(pad.poll(),{...neutral,brake,boost})
  }
  triggers(.06,.06,0,0)
  triggers(0,.08,0,.08)
  triggers(0,.06,0,.06)
  triggers(.62,.84,.62,0)
  triggers(.05,.84,.05,0)
  triggers(.04,.84,0,.84)
  triggers(-1,1.2,0,1)
  triggers(0,.03,0,0)
  assert.deepEqual(pad.events,[])
})

test('digital controls have one rising and falling edge each, independently of analog flight',()=>{
  const pad=rig(),p=pad.pads[0]=device()
  pad.poll()
  p.axes=[-1,0]
  for(const b of p.buttons)b.pressed=true
  p.buttons[7].value=.75
  const mapped=[0,1,2,3,4,5,8,9,10,11,12,13,14,15]
  for(let i=0;i<60;i++)pad.poll()
  assert.deepEqual(pad.axes,{...neutral,roll:1,boost:.75})
  assert.deepEqual(pad.events,mapped.map(i=>[i,true]))
  for(const b of p.buttons)b.pressed=false
  pad.poll()
  pad.poll()
  assert.deepEqual(pad.events,mapped.map(i=>[i,true]).concat(mapped.map(i=>[i,false])))
})

test('plug-in and focus reset require a release for each held control',()=>{
  const pad=rig(),p=pad.pads[0]=device()
  p.axes=[-1,0]
  p.buttons[0].pressed=true
  p.buttons[7].value=1
  pad.poll()
  assert.deepEqual(pad.axes,neutral)
  p.buttons[1].pressed=true
  p.buttons[6].value=.5
  pad.poll()
  assert.deepEqual(pad.axes,{...neutral,brake:.5})
  assert.deepEqual(pad.events,[[1,true]])
  pad.reset()
  pad.reset()
  assert.deepEqual(pad.axes,neutral)
  assert.deepEqual(pad.events,[[1,true],[1,false]])
  pad.poll()
  assert.deepEqual(pad.axes,neutral)
  p.axes=[0,0]
  p.buttons[0].pressed=false
  p.buttons[6].value=p.buttons[7].value=0
  pad.poll()
  p.axes=[0,1]
  p.buttons[0].pressed=true
  p.buttons[7].value=1
  pad.poll()
  assert.deepEqual(pad.events,[[1,true],[1,false],[0,true]])
  assert.deepEqual(pad.axes,{...neutral,pitch:1,boost:1})
  assert.deepEqual(pad.connections,[['connected']])
})

test('unplugging releases fire and clears motion, replugging the same slot cannot refire',()=>{
  const pad=rig(),p=pad.pads[2]=device(2)
  pad.poll()
  p.buttons[5].pressed=true
  p.axes=[-1,0]
  p.buttons[7].value=.8
  pad.poll()
  p.connected=false
  pad.poll()
  assert.deepEqual(pad.axes,neutral)
  pad.pads[2]=null
  pad.poll()
  p.connected=true
  pad.pads[2]=p
  pad.poll()
  assert.deepEqual(pad.axes,neutral)
  assert.deepEqual(pad.connections,[['connected'],['disconnected'],['connected']])
  assert.deepEqual(pad.events,[[5,true],[5,false]])
  p.buttons[5].pressed=false
  pad.poll()
  p.buttons[5].pressed=true
  pad.poll()
  assert.deepEqual(pad.events.at(-1),[5,true])
})

test('a second controller cannot steal a slot, and replacement starts disarmed',()=>{
  const pad=rig(),first=pad.pads[2]=device(2)
  pad.poll()
  first.buttons[4].pressed=true
  pad.poll()
  const second=pad.pads[0]=device(0)
  second.buttons[1].pressed=true
  pad.poll()
  assert.deepEqual(pad.events,[[4,true]])
  pad.pads[2]=null
  pad.poll()
  assert.deepEqual(pad.events,[[4,true],[4,false]])
  second.buttons[1].pressed=false
  pad.poll()
  second.buttons[1].pressed=true
  pad.poll()
  assert.deepEqual(pad.events.at(-1),[1,true])
})

test('Switch Pro maps by the printed face letters and leaves shoulders, triggers and D-pad in place',()=>{
  for(const id of ['Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)',
    'Nintendo Switch Pro Controller','057e-2009-Wireless Gamepad']){
    const pad=rig(),p=pad.pads[0]=device(),options={layout:'auto'}
    let reads=0
    Object.defineProperty(p,'id',{get(){reads++;return id}})
    pad.poll(options)
    for(const [raw,logical] of [[0,1],[1,0],[2,3],[3,2],[4,4],[5,5],[9,9],[10,10],[12,12],[15,15]]){
      p.buttons[raw].pressed=true
      pad.poll(options)
      assert.ok(pad.held(logical))
      p.buttons[raw].pressed=false
      pad.poll(options)
      assert.deepEqual(pad.events.slice(-2),[[logical,true],[logical,false]])
    }
    p.buttons[6].value=.9
    p.buttons[2].pressed=true
    assert.equal(pad.poll(options).brake,.9)
    assert.ok(pad.held(3),'physical Y must drive Cobra and loop')
    assert.equal(reads,1)
  }
})

test('layout override works without identification and a held button cannot change actions',()=>{
  const pad=rig(),p=pad.pads[0]=device(),manual={layout:'switch'}
  pad.poll(manual)
  p.buttons[3].pressed=true
  pad.poll(manual)
  pad.poll({layout:'standard'})
  pad.poll()
  assert.deepEqual(pad.events,[[2,true],[2,false]])
  assert.ok(!pad.held(3))
  p.buttons[3].pressed=false
  pad.poll()
  p.buttons[3].pressed=true
  pad.poll()
  assert.deepEqual(pad.events.at(-1),[3,true])
})

test('automatic layout is re-evaluated when a different controller takes the same slot',()=>{
  const pad=rig(),pro=pad.pads[0]=device(),options={layout:'auto'}
  Object.defineProperty(pro,'id',{value:'Switch Pro Controller'})
  pad.poll(options)
  pro.buttons[3].pressed=true
  pad.poll(options)
  pad.disconnect(0)
  const other=pad.pads[0]=device()
  pad.poll(options)
  other.buttons[3].pressed=true
  pad.poll(options)
  assert.deepEqual(pad.events,[[2,true],[2,false],[3,true]])
})

test('a disconnect event disarms only its own slot, even when replaced between polls',()=>{
  const pad=rig(),first=pad.pads[0]=device(0)
  pad.pads[1]=device(1)
  pad.poll()
  first.axes=[-1,0]
  first.buttons[2].pressed=true
  first.buttons[7].value=.8
  pad.poll()
  pad.disconnect(1)
  assert.deepEqual(pad.axes,{...neutral,roll:1,boost:.8})
  assert.deepEqual(pad.events,[[2,true]])
  pad.disconnect(0)
  assert.deepEqual(pad.axes,neutral)
  assert.deepEqual(pad.events,[[2,true],[2,false]])
  const next=pad.pads[0]=device(0)
  next.axes=[0,1]
  next.buttons[3].pressed=true
  next.buttons[6].value=1
  pad.poll()
  pad.poll()
  assert.deepEqual(pad.axes,neutral)
  assert.equal(pad.events.length,2)
  next.axes=[0,0]
  next.buttons[3].pressed=false
  next.buttons[6].value=0
  pad.poll()
  next.axes=[0,1]
  next.buttons[3].pressed=true
  next.buttons[6].value=1
  assert.deepEqual(pad.poll(),{...neutral,pitch:1,brake:1})
  assert.deepEqual(pad.events.at(-1),[3,true])
})

test('nonstandard mappings and denied access stay quiet until the status changes',()=>{
  const pad=rig()
  pad.poll()
  assert.deepEqual(pad.connections,[])
  const unknown=pad.pads[0]=device()
  unknown.mapping=''
  pad.poll()
  unknown.buttons[0].pressed=true
  pad.poll()
  const known=pad.pads[1]=device(1)
  pad.poll()
  known.axes=[Infinity,NaN]
  known.buttons[6].value=Infinity
  assert.deepEqual(pad.poll({deadzone:NaN,sensitivity:Infinity}),neutral)
  assert.deepEqual(pad.events,[])
  assert.deepEqual(pad.connections,[['unsupported'],['connected']])

  let allowed=true
  const events=[]
  const blocked=createGamepad({getPads(){if(!allowed)throw Error('Denied');return [known]},
    connection:s=>events.push(s),action:(...e)=>events.push(e)})
  blocked.poll()
  known.buttons[3].pressed=true
  blocked.poll()
  allowed=false
  blocked.poll()
  blocked.poll()
  assert.deepEqual(blocked.axes,neutral)
  assert.deepEqual(events,['connected',[3,true],[3,false],'unsupported'])
})

test('reset from an action callback prevents later buttons reaching the next menu',()=>{
  const p=device(),events=[]
  const pad=createGamepad({getPads:()=>[p],action:(i,pressed)=>{
    events.push([i,pressed])
    if(pressed)pad.reset()
  }})
  pad.poll()
  p.buttons[0].pressed=p.buttons[9].pressed=true
  pad.poll()
  pad.poll()
  assert.deepEqual(events,[[0,true],[0,false]])
})
