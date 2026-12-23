const assert=require('node:assert/strict')
const focused=(p,selector)=>p.evaluate(s=>document.activeElement.matches(s),selector)
async function checkRing(p){
  const ring=await p.evaluate(()=>{
    const el=document.activeElement
    const node=el.type==='radio'?el.nextElementSibling:el
    const {left,top,width,height}=node.getBoundingClientRect()
    const style=getComputedStyle(node)
    return {name:el.id||el.name||el.getAttribute('aria-label')||el.tagName,
      outlined:style.outlineStyle!=='none'&&parseFloat(style.outlineWidth)>0,
      visible:el.contains(document.elementFromPoint(left+width/2,top+height/2))}
  })
  assert.ok(ring.visible&&ring.outlined,'missing gamepad focus on '+ring.name)
  return ring.name
}

// Only the Gamepad API is simulated. Every input spans a real browser poll.
async function gamepad(p,held=-1){
  await p.addInitScript(held=>{
    const pad={mapping:'standard',index:0,connected:true,axes:[0,0,0,0],
      buttons:Array.from({length:17},(_,i)=>({pressed:i===held,value:i===held?1:0}))}
    const probe=window.padTest={pad,reads:0}
    Object.defineProperty(navigator,'getGamepads',{value(){
      probe.reads++
      if(probe.unplug){
        probe.unplug=false
        queueMicrotask(()=>{
          probe.pad.connected=false
          window.dispatchEvent(Object.assign(new Event('gamepaddisconnected'),{gamepad:probe.pad}))
        })
      }
      return [probe.pad.connected?probe.pad:null]
    }})
  },held)
  // A tap must span an actual input poll, even while shaders are warming.
  async function input({buttons={},axes,connected}={},frames=2){
    const start=await p.evaluate(({buttons,axes,connected})=>{
      const {pad,reads}=window.padTest
      if(connected!==undefined)pad.connected=connected
      if(axes)pad.axes=axes
      for(const [i,value] of Object.entries(buttons))pad.buttons[i]={value,pressed:value>=.5}
      return reads
    },{buttons,axes,connected})
    await p.waitForFunction(n=>window.padTest.reads>=n,start+frames,{polling:'raf',timeout:30000})
  }
  const hold=(index,value=1)=>input({buttons:{[index]:value}})
  const tap=async index=>{await hold(index);await hold(index,0)}
  async function navigate(selector){
    // A toolbar and a flight panel can both be visible. Allow one traversal
    // of every candidate, even if the room list grows past the old limit.
    const limit=await p.locator('button,input,select,summary').count()+1
    const path=[]
    for(let i=0;i<limit&&!await focused(p,selector);i++){
      await tap(13)
      path.push(await checkRing(p))
    }
    assert.ok(await focused(p,selector),'D-pad could not reach '+selector+' via '+path.join(' → '))
  }
  return {input,hold,tap,navigate}
}
module.exports={gamepad,focused,checkRing}
