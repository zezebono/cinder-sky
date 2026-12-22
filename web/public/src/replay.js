import {t} from './i18n.js'
import {Quaternion} from 'three'
import {createFlight,advanceFlight} from './flight.js'
import {createNetFlight,decodeHit} from './netFlight.js'
import {takeHit} from './integrity.js'
import {createMatch} from './match.js'
import {shots,hz,toTick,edges,randomStream,timings,passName} from './scenarios.js'

const dt=1/hz
const raf=()=>new Promise(resolve=>requestAnimationFrame(resolve))
const rounded=x=>Number.isFinite(x)?+x.toFixed(6):null
const coords=v=>v.toArray().map(rounded)

// Use the live packet format and interpolation, with a flight-integrated
// remote pilot. This fixture never joins a real room or opens a socket.
function network(plane,ground,log){
  const pending=[],trace=[]
  let tick=0
  const seat=side=>({seat:side,inbox:[],send(packet){
    pending.push({from:side,packet,due:tick+3})
    return true
  },down(cause){
    pending.push({from:side,loss:cause,due:tick+3})
    return true
  }})
  const host=seat('host'),guest=seat('guest'),round=createMatch(host)
  const remote=createFlight(1-plane)
  const net=createNetFlight(guest,remote,ground)
  const shell={quaternion:new Quaternion()}
  function step(t,player){
    tick=t
    if(round.result)return
    while(pending.length&&pending[0].due<=tick){
      const {from,packet,loss}=pending.shift()
      trace.push({tick,from,packet,loss})
      if(loss){
        round.confirm(from==='guest',loss,player)
        log('result',loss)
        return
      }
      if(packet.type!=='pose')log('packet',from+' / '+packet.type)
      const receiver=from==='host'?guest:host
      receiver.inbox.push(packet)
    }
    for(const packet of net.poll()){
      if(packet.type==='hit'){
        const local=decodeHit(packet,shell)
        if(takeHit(remote,{...local,weapon:packet.weapon}))guest.down(packet.weapon)
      }
    }
    if(remote.integrity?.down)return
    advanceFlight(remote,{roll:t>=318&&t<465?-.65:0,boost:t>380},dt,ground)
    if(remote.impact)return guest.down(remote.impact.water?'water':'ground')
    net.transmit(dt,remote,0)
  }
  return {round,step,trace}
}

// Find a reproducible rising ridge for the firing pass. The collision is
// decided by the regular moving hull sweep, never a timed explosion.
function ridge(ground){
  for(let x=900;x<8000;x+=150)for(let z=900;z> -7000;z-=150){
    const h=ground(x,z-550)
    if(h<220||h>1100||ground(x,z-650)<h+4)continue
    if([0,100,200,300,400].every(d=>ground(x,z-d)<h-64))
      return {east:x,south:z,altitude:h+12}
  }
  throw Error(t('Could not find terrain for the crash test.'))
}

export function createReplay(options){
  const {scene,jet,sky,seed}=options,shot=shots[scene],inputs=edges(shot)
  const events=[],path=[],last={}
  let tick=0,edge=0,app,camera,practice,advance,input,initial,link,overlay,hud,pass
  const mark=(type,value)=>events.push({tick,type,value})
  const sound=name=>mark('cue',name)
  function observe(){
    const s=camera.state,d=overlay.dataset
    for(const [type,value] of Object.entries({
      maneuver:d.maneuver,tracking:d.tracking,bay:app.bay.phase,contact:d.contact,
      incoming:d.missileStatus,damage:d.damage,impact:d.impact,flare:s.light?.phase
    })){
      if(last[type]!==value&&value!=null){last[type]=value;mark(type,value)}
    }
    path.push({tick,position:coords(app.camera.position),rotation:coords(app.camera.quaternion),fov:rounded(app.camera.fov)})
  }
  function snapshot(){
    const s=camera.state,d=overlay.dataset
    return {scene,jet,sky,seed,pass,tick,hz,hud:!overlay.hidden,backend:app.backend,lighting:app.lighting,events:events.slice(),camera:path.at(-1),
      state:{east:rounded(s.east),south:rounded(s.south),altitude:rounded(s.altitude),speed:rounded(s.speed),
        pitch:rounded(s.pitch),bank:rounded(s.bank),heading:rounded(s.heading),view:s.view,damage:rounded(s.damage),
        maneuver:d.maneuver,alpha:d.alpha,contact:d.contact,impact:d.impact,tracking:d.tracking,gap:d.gap,
        physics:d.physics,action:d.action,missiles:d.stock,gun:d.gun,flare:s.light?.count,phase:app.bay.phase,
        surface:d.surface,debris:d.debris,packets:link?.trace.length??0}}
  }
  function tape(){
    return {...snapshot(),initial,inputs,look:shot.look,frames:path.slice(),network:link?.trace.slice()??[]}
  }
  function step(render){
    ++tick
    while(inputs[edge]?.[0]===tick){
      const [,key,down]=inputs[edge++]
      mark(down?'press':'release',key)
      input(key,down,tick*1000/hz)
    }
    link?.step(tick,camera.state)
    advance(dt,render)
    observe()
  }
  async function display(mode,cut=true){
    pass=app.setInspection(passName(mode))
    overlay.hidden=!options.hud||pass!=='final'
    app.draw(0,cut)
    if(!overlay.hidden)hud.update(camera.state,0,app.plane,app.bay.phase,true)
    await app.renderer.backend.device?.queue.onSubmittedWorkDone()
    await raf()
    return snapshot()
  }
  async function seek(seconds,playing=false){
    const end=toTick(seconds)
    if(end<tick)throw Error(t('Restart the scene before rewinding.'))
    while(tick<end){
      step(false)
      if(tick%120===0)await raf()
    }
    return display(pass,!playing)
  }
  async function benchmark(seconds){
    const n=Number(seconds)
    if(!Number.isFinite(n)||n<.5||n>15||tick!==0)throw RangeError(t('Start a new scene and measure 0.5–15 seconds.'))
    // Wall-clock frame delivery, separate from the fast offline seek. Avoid
    // screenshots, frame readback and per-frame GPU fences during measurement.
    const samples=[],end=toTick(n)
    for(let i=0;i<10;i++){app.draw();await raf()}
    const start=await raf()
    let prev=start
    do{
      if(document.hidden)throw Error(t('Keep the studio tab visible during the test.'))
      // Sample the same span of simulation on a slow GPU and a 120 Hz display.
      const target=Math.min(end,1+Math.floor((prev-start)*hz/1000))
      if(target===tick)app.draw()
      else while(tick<target)step(tick+1===target)
      const now=await raf()
      if(now>prev)samples.push(now-prev)
      prev=now
    }while(prev-start<n*1000)
    // Finish the final fractional interval outside the timed region.
    if(tick<end){
      while(tick<end)step(false)
      await display(pass)
    }
    return {...timings(samples),ticks:tick,width:app.renderer.domElement.width,
      height:app.renderer.domElement.height,backend:app.backend}
  }
  async function setup(context){
    ;({app,camera,practice,advance,input,hud,overlay}=context)
    await app.refine()
    camera.travel(true)
    const s=camera.state
    const start={east:shot.east??0,south:shot.south??0,altitude:shot.altitude??900,speed:shot.speed??205}
    if(shot.practice==='defend')Object.assign(start,ridge(app.ground))
    Object.assign(s,createFlight(app.plane,start))
    camera.home(shot.view??0)
    if(shot.look){
      camera.adjust(shot.look[0],shot.look[1])
      camera.zoom(shot.look[2])
    }
    if(shot.practice){
      if(shot.practice==='network')link=network(app.plane,app.ground,mark)
      const ready=await practice.toggle(true,shot.practice==='defend',false,false,link?.round)
      if(!ready)throw Error(t('Could not prepare the engagement.'))
    }else await practice.preparePlayer()
    initial={east:s.east,south:s.south,altitude:s.altitude,speed:s.speed,heading:s.heading,view:s.view}
    pass=options.pass
    context.sync()
    advance(0,false)
    observe()
    const resize=()=>display(pass)
    window.addEventListener('resize',resize)
    return {snapshot,seek,setPass:display,benchmark,tape,
      dispose(){window.removeEventListener('resize',resize);app.renderer.dispose()},
      setHUD(show){options.hud=!!show;return display(pass)}}

  }
  return {setup,sound,stream:name=>randomStream(seed,name)}
}
