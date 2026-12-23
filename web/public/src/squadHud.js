import {t,language} from './i18n.js'

// A survival slot identifies one pilot. Only team rooms use slot parity
// to decide who gets friendly markers and continuous radar information.
const team=slot=>slot%2?'RED':'BLUE'
export const callSign=(slot,mode)=>mode==='survival'?'P'+(slot+1):team(slot)+' '+(1+Math.floor(slot/2))
const allied=(group,other)=>group.mode!=='survival'&&(group.slot&1)===(other&1)
const friendly='#79faff',hostile='#ff9976'
const fields=['team','slot','squadSize','targetSlot','wingmen','enemies']
const displacements=[[0,0],[36,0],[-36,0],[0,-36],[0,36],[36,-36],[-36,-36],[36,36],[-36,36]]

export function createSquadHUD(canvas,c,label,stroke){
  const data=canvas.dataset
  const pad=document.getElementById('padStatus')
  let button,buttonLanguage,alive=0,foes=0,previous,lastTarget,lastLosses
  function sync(group){
    if(!group){
      if(previous){
        previous=null
        for(const field of fields)delete data[field]
        delete data.alive
        button?.remove()
        button=null
        buttonLanguage=undefined
      }
      return
    }
    const {slot,target,dead,size,mode}=group
    if(group===previous&&lastTarget===target&&lastLosses===dead.size)return
    previous=group
    lastTarget=target
    lastLosses=dead.size
    const survival=mode==='survival'
    if(survival){
      alive=2*size-dead.size
      foes=alive-Number(!dead.has(slot))
      data.alive=String(alive)
    }else{
      delete data.alive
      alive=foes=size
      for(const fallen of dead){
        if(allied(group,fallen))alive--
        else foes--
      }
    }
    const values=[survival?'FFA':team(slot),slot,size,target,survival?0:alive-Number(!dead.has(slot)),foes]
    for(let i=0;i<fields.length;i++){
      const value=String(values[i])
      if(data[fields[i]]!==value)data[fields[i]]=value
    }
    if(button&&(foes<2||dead.has(slot)))button.hidden=true
  }

  // A transparent hit area follows the painted target on touch screens.
  // Keep it inside #flying so view changes and HUD hiding also hide the key.
  function targetButton(x,y,w,h){
    if(!button){
      const flight=document.getElementById('flying')
      if(!flight)return
      button=document.createElement('button')
      button.id='cycleTarget'
      button.setAttribute('aria-keyshortcuts','Tab')
      button.onclick=()=>window.dispatchEvent(new CustomEvent('rainline:target'))
      button.style.position='absolute'
      flight.append(button)
    }
    if(buttonLanguage!==language){
      buttonLanguage=language
      button.setAttribute('aria-label',t('Select next enemy'))
    }
    const box=[x,y,w,h],keys=['left','top','width','height']
    for(let i=0;i<4;i++){
      const px=Math.round(box[i])+'px'
      if(button.style[keys[i]]!==px)button.style[keys[i]]=px
    }
  }

  function strip(group,w,h,corner,touch,menuBottom){
    const {slot,target,size,mode}=group
    // The transparent touch target must clear the surrender button too.
    // Fold the whole strip onto the next row, including on square screens.
    const crowded=w<560&&h>w||touch&&w<=460
    const k=Math.min(1.1,Math.max(.55,corner),w/(crowded?650:500))
    const switchable=foes>1&&!group.dead.has(slot)
    const half=switchable?196:153
    const x=crowded&&h>w?Math.min(w-12-half*k,w*.64):w*.5
    const y=crowded?Math.max(82,.09*h,menuBottom+26):Math.max(14,.038*h)
    c.save()
    c.translate(x,y);c.scale(k,k)
    c.fillStyle='rgba(3,23,32,.66)'
    c.beginPath()
    c.moveTo(-half,-21);c.lineTo(half,-21);c.lineTo(half-10,21)
    c.lineTo(10-half,21);c.fill()
    const mid=switchable?-37:0
    c.translate(mid,0)
    if(mode==='survival'){
      label(callSign(slot,mode),-118,0,23,'center',friendly)
      label('ALIVE',-55,0,19,'center','#ecffff')
      label(alive+'/'+(size*2),0,0,23,'center','#ecffff')
      label('TGT',62,0,19,'center',hostile)
      label(foes&&!group.dead.has(target)?callSign(target,mode):'—',113,0,23,'center',hostile)
    }else{
      for(const sign of [-1,1]){
        const own=sign<0,count=own?alive:foes,color=own?friendly:hostile
        const name=own?callSign(slot):foes?callSign(target):'—'
        label(name,sign*96,-1,21,'center',color)
        label(count,sign*25,0,26,'center',color)
        for(let n=0;n<size;n++){
          c.fillStyle=n<count?color:'#d3f4fd38'
          c.fillRect(sign*96+(n-size/2)*22+2,15,18,3)
        }
      }
      c.beginPath();c.moveTo(-3,11);c.lineTo(3,-11);stroke('#d7ebee',2)
    }
    if(switchable){
      c.beginPath()
      c.rect(144,-14,72,28)
      stroke('#abcbd4',1.5)
      const key=touch?t('NEXT'):pad?.dataset?.state==='connected'?'R3':'TAB'
      label(key,180,0,19,'center','#ecffff')
    }
    c.restore()
    if(switchable&&touch)targetButton(x+7*k,Math.max(0,y-22),(half-7)*k,44)
    const hidden=!touch||!switchable
    if(button&&button.hidden!==hidden)button.hidden=hidden
  }

  function paint(focus,w,h,corner,touch,gauges,menuBottom=0){
    const group=focus.squad
    const k=Math.max(.61,Math.min(1.12,corner))
    // Keep labels away from the selected target, its range and the edges.
    const used=focus.off||focus.covered?[]:[[focus.x*w,focus.y*h,137*k,65*k]]
    if(gauges){
      const {center,scale,offset,compact}=gauges
      for(const s of [-1,1]){
        const x=w/2+s*offset
        if(!compact)used.push([x-s*30*scale,center,43*scale+37*k,155*scale])
        used.push([x+s*72*scale,center-11*scale,75*scale+37*k,37*scale+12*k])
      }
    }
    for(const jet of group.contacts){
      if(jet.slot===group.target||jet.covered||jet.off||jet.behind)continue
      const friend=allied(group,jet.slot),color=friend?friendly:hostile
      const x=jet.x*w,y=jet.y*h
      c.save()
      c.translate(x,y);c.scale(k,k)
      c.beginPath()
      if(friend){
        c.moveTo(-11,-6);c.lineTo(0,-13);c.lineTo(11,-6)
      }else{
        c.moveTo(0,-12);c.lineTo(12,0);c.lineTo(0,12);c.lineTo(-12,0);c.closePath()
      }
      stroke(color,2.4)
      const side=x>w*.5?1:-1
      for(const dx of [0,side*72,-side*72,side*105]){
        const u=x+dx*k,v=y+(y>44*k?-28:28)*k
        if(u<42*k||u>w-42*k||used.some(([a,b,rx,ry])=>Math.abs(u-a)<rx&&Math.abs(v-b)<ry))continue
        if(dx){
          c.beginPath();c.moveTo(Math.sign(dx)*12,0);c.lineTo(dx,(v-y)/k*.54)
          stroke(color,1.25)
        }
        label(callSign(jet.slot,group.mode),dx,(v-y)/k,20,'center',color)
        used.push([u,v,85*k,25*k])
        break
      }
      c.restore()
    }
    strip(group,w,h,corner,touch,menuBottom)
  }

  function radar(group,project,heading,k,mx,my,echo){
    const used=[[0,0,31],[mx,my,36*k]]
    for(const jet of group.contacts){
      if(jet.slot===group.target)continue
      const friend=allied(group,jet.slot),color=friend?friendly:hostile
      if(!friend&&jet.covered){
        echo(jet.slot)
        continue
      }
      const {x,y}=project(jet)
      // Formation spacing can project to a single pixel at 10 km. Move
      // crowded symbols along a short leader without changing the bearing.
      let px=x,py=y
      for(const [dx,dy] of displacements){
        const u=x+dx*k,v=y+dy*k
        if(Math.abs(u)>149-14*k||v<14*k-193||v>107-14*k)continue
        if(used.some(([a,b,r])=>Math.hypot(u-a,v-b)<r))continue
        px=u;py=v;break
      }
      used.push([px,py,27*k])
      c.save()
      if(jet.covered)c.globalAlpha=.6
      if(px!==x||py!==y){
        c.beginPath();c.moveTo(x,y);c.lineTo(px,py);stroke(color,1)
      }
      c.translate(px,py);c.rotate(heading-jet.yaw);c.scale(k,k)
      c.beginPath()
      c.moveTo(0,-12);c.lineTo(10,10);c.lineTo(0,5);c.lineTo(-10,10);c.closePath()
      c.fillStyle=friend?'#103e56':'#942e21';c.fill()
      stroke(color,2.8)
      c.restore()
    }
  }
  return {sync,paint,radar}
}
