// Controller navigation stays inside the currently visible panel. No
// synthetic key events, so a menu click cannot leak into flight controls.
export function padMenu(button,root,primary,back,entry=null){
  if(button===1)return back()
  if(button===9)return primary()
  if(button!==0&&button<12)return
  // Gamepad polling does not switch the browser to keyboard focus rings.
  if(button>=12)document.body.classList.add('padNav')
  const focused=document.activeElement
  const controls=Array.from(root.querySelectorAll('button:enabled:not([data-key]),input:enabled,select:enabled,summary'))
    .filter(node=>{
      // WebKit can return client rects for controls in collapsed details.
      // Only its summary can receive focus until the pilot expands it.
      const closed=node.closest('details:not([open])')
      if(closed&&node!==closed.querySelector('summary'))return false
      if(node.closest('[inert],[hidden]')||!node.getClientRects().length)return false
      const style=getComputedStyle(node)
      return style.visibility==='visible'&&(style.opacity!=='0'||node.type==='radio')
    })
  const i=controls.indexOf(focused)
  if(button===0){
    if(i<0)return primary()
    focused.click()
    return
  }
  if(i<0&&entry&&controls.includes(entry))return entry.focus()
  const step=button===12||button===14?-1:1
  if(i>=0&&button>=14){
    if(focused.type==='range'){
      focused.stepUp(step)
      focused.dispatchEvent(new Event('input',{bubbles:true}))
      return
    }
    if(focused.tagName==='SELECT'){
      focused.selectedIndex=(focused.selectedIndex+focused.options.length+step)%focused.options.length
      focused.dispatchEvent(new Event('change',{bubbles:true}))
      return
    }
    // Use visual order for horizontal movement. The hangar button is
    // positioned before Restart in CSS, but comes after it in tab order.
    const rect=focused.getBoundingClientRect()
    const row=controls.map(node=>({node,box:node.getBoundingClientRect()}))
      .filter(({box})=>Math.abs((box.top+box.bottom-rect.top-rect.bottom)/2)<Math.min(rect.height,box.height)*.6)
      .sort((a,b)=>a.box.left-b.box.left)
    if(row.length>1){
      const n=row.findIndex(({node})=>node===focused)
      return row[(n+step+row.length)%row.length].node.focus()
    }
  }
  const next=i<0?(step>0?0:controls.length-1):(i+step+controls.length)%controls.length
  controls[next]?.focus()
}
