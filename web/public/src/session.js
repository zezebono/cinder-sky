const causes=new Set(['gun','missile','ground','water','debris','boundary','quit'])
const utf8=new TextEncoder()

// Private invitations can rematch on the same socket. A public ticket plays
// one round, and joins the queue only after the game has prepared the jets.
export function openSession({id,seat,jet,size=0,custom=null,onEvent}){
  const inbox=[],dead=new Set(),roster=[]
  // Local arrival times never come from the sender or enter the protocol.
  const arrivals=new WeakMap()
  const validSlot=i=>Number.isInteger(i)&&i>=0&&i<2*size
  const validJet=name=>name==='f22'||name==='su57'
  let slot=-1,received,pinged,timer,roomId=custom?.id,previous=0,ready=false,prepared=false,choice=null
  let mode=custom?.settings?.mode
  let socket,closed=false,welcomed=false,paired=false,waiting=false,reported=false,round=0
  function heartbeat(){
    const now=Date.now()
    if(now-received>=(welcomed?35000:15000))return fail('The match server is not responding.')
    if(welcomed&&now-pinged>=10000){
      pinged=now
      write({type:'ping'})
    }
  }

  function end(event){
    if(closed)return
    closed=true
    clearInterval(timer)
    inbox.length=0
    socket?.close()
    if(event)onEvent(event)
  }
  function fail(message){end({type:'error',message})}
  function write(packet){
    if(closed||socket?.readyState!==WebSocket.OPEN)return false
    const text=JSON.stringify(packet)
    if(text.length>4096||utf8.encode(text).length>4096)return false
    socket.send(text)
    return true
  }
  function receive({data}){
    if(closed||typeof data!=='string'||data.length>4200)return
    let msg
    try{msg=JSON.parse(data)}catch{return}
    if(!msg?.type)return
    received=Date.now()
    switch(msg.type){
      case 'welcome':
        if(custom||size||welcomed||msg.seat!==seat||!validJet(msg.jet))return
        welcomed=true
        break
      case 'paired':
        if(custom||size||!welcomed||paired)return
        paired=true
        break
      case 'queue':
        if(custom||!size||round||msg.size!==size||!Number.isInteger(msg.count)||msg.count<1||msg.count>size*2)return
        welcomed=true
        break
      case 'room':{
        if(!custom||round)return
        if(!/^[0-9a-f]{32}$/.test(msg.id)||(roomId&&roomId!==msg.id)||
          !['teams','survival'].includes(msg.mode)||(mode&&mode!==msg.mode)||
          (welcomed&&msg.capacity!==size*2)||(msg.mode==='survival'&&msg.capacity===2)||
          msg.map!=='lake'||!['public','private'].includes(msg.visibility)||
          ![2,4,6].includes(msg.capacity)||typeof msg.name!=='string'||!msg.name||msg.name.length>64||
          !Array.isArray(msg.players)||msg.players.length>msg.capacity)return fail('Unable to verify the formation.')
        size=msg.capacity/2
        const me=msg.players.find(p=>p?.slot===msg.slot)
        if(!me||!msg.players.every(p=>validSlot(p?.slot)&&validJet(p.jet)&&
          typeof p.ready==='boolean'&&typeof p.host==='boolean')||
          new Set(msg.players.map(p=>p.slot)).size!==msg.players.length||
          msg.players.filter(p=>p.host).length!==1)return fail('Unable to verify the formation.')
        roomId=msg.id
        mode=msg.mode
        jet=me.jet
        slot=msg.slot
        welcomed=true
        if(choice?.jet===jet&&(mode==='survival'||choice.team===slot%2))choice=null
        if(!me.ready&&!ready)prepared=false
        break
      }
      case 'notice':
        if(!custom||round||typeof msg.message!=='string')return
        choice=null
        break
      case 'start':
        if(round||!Number.isSafeInteger(msg.round)||msg.round<1||msg.round===previous)return
        // A last-seat launch can cross an unready request on the wire.
        // The server's decision wins until it confirms that cancellation.
        if(custom&&(!welcomed||!prepared||msg.slot!==slot))return fail('Unable to verify the formation.')
        if(size){
          if(msg.size!==size||!validSlot(msg.slot)||!Array.isArray(msg.roster)||
            msg.roster.length!==2*size||!msg.roster.every(p=>validSlot(p?.slot)&&validJet(p.jet))||
            new Set(msg.roster.map(p=>p.slot)).size!==2*size||
            msg.roster.find(p=>p.slot===msg.slot).jet!==jet)return fail('Unable to verify the formation.')
          welcomed=true
          slot=msg.slot
          dead.clear()
          roster.length=0
          for(const player of msg.roster)roster[player.slot]=player
        }else if(!waiting)return
        round=msg.round
        waiting=reported=ready=prepared=false
        inbox.length=0
        break
      case 'eliminated':
        if(!size||!round||msg.round!==round||!validSlot(msg.slot)||dead.has(msg.slot)||!causes.has(msg.cause))return
        dead.add(msg.slot)
        // A peer's earlier hits still belong to this flight. Only stop
        // processing incoming damage when our own flight has ended.
        if(msg.slot===slot){
          reported=true
          inbox.length=0
        }
        break
      case 'play':{
        const frame=msg.data
        if(!round||msg.round!==round||!frame||typeof frame!=='object'||Array.isArray(frame))return
        if(size){
          if(!validSlot(msg.from)||msg.from===slot||dead.has(msg.from)||dead.has(slot))return
          if(frame.type==='hit'&&(frame.target!==slot||mode!=='survival'&&slot%2===msg.from%2))return
          // Only trust the source slot on the server's envelope.
          frame.from=msg.from
        }
        // Under load, discard old positions before one-off hit or flare events.
        if(inbox.length>=80){
          const oldest=inbox.findIndex(item=>item.type==='pose')
          if(oldest<0&&frame.type==='pose')return
          inbox.splice(Math.max(oldest,0),1)
        }
        arrivals.set(frame,received)
        inbox.push(frame)
        return
      }
      case 'result':
        if(!round||msg.round!==round||typeof msg.won!=='boolean'||!causes.has(msg.cause))return
        if(mode==='survival'){
          // All elimination notices precede the result on this socket.
          // The winner must be the only unretired pilot, or nobody in a tie.
          const {draw,winnerSlot}=msg
          if(typeof draw!=='boolean'||dead.size!==roster.length-(draw?0:1)||
            (draw?winnerSlot!==null:!validSlot(winnerSlot)||dead.has(winnerSlot))||
            msg.won!==(winnerSlot===slot))return fail('Unable to verify the result.')
        }
        previous=round
        round=0
        if(size)inbox.length=0
        if(size&&!custom)return end(msg)
        break
      case 'error':case 'left':return end(msg)
      default:return // includes heartbeat replies
    }
    onEvent(msg)
  }
  function connect(){
    if(socket||closed)return
    try{
      if(custom){
        if(!validJet(jet)||(!custom.settings&&!/^[0-9a-f]{32}$/.test(roomId)))throw new Error()
      }else if(size){
        if(![1,2,3].includes(size)||!validJet(jet))throw new Error()
      }else if(!/^[0-9a-f]{32}$/.test(id)||!['host','guest'].includes(seat)||
        (seat==='host'&&!validJet(jet)))throw new Error()
      const url=new URL(custom?'/api/rooms'+(roomId?'/'+roomId:''):size?'/api/queue/'+size:'/api/duel/'+id,location.origin)
      url.protocol=url.protocol==='https:'?'wss:':'ws:'
      if(!size&&!custom)url.searchParams.set('seat',seat)
      if(custom||size||seat==='host')url.searchParams.set('jet',jet)
      socket=new WebSocket(url.href)
      if(custom?.settings)socket.onopen=()=>{
        if(!write({...custom.settings,type:'create'}))fail('Invalid room settings.')
      }
      socket.onmessage=receive
      socket.onerror=socket.onclose=()=>fail(welcomed?'Lost connection to the match.':'Could not connect to the match server.')
      received=pinged=Date.now()
      timer=setInterval(heartbeat,5000)
    }catch{
      queueMicrotask(()=>fail(size?'Could not join matchmaking.':'Could not open the room. Check your invite link.'))
    }
  }

  if(!size||custom)connect()
  return {
    seat,inbox,roster,dead,connect,
    discardStale(){
      // On tab return, keep the prediction window and all confirmed hits
      // in their original order. Old flybys and bursts must not play now.
      const cutoff=Date.now()-150
      let kept=0
      for(const frame of inbox){
        if(frame.type==='hit'||arrivals.get(frame)>=cutoff)inbox[kept++]=frame
      }
      inbox.length=kept
    },
    get jet(){return jet},
    get mode(){return mode??'teams'},
    get size(){return size},
    get slot(){return slot},
    get changing(){return !!choice},
    get readyRequested(){return ready},
    select(jet,team){
      if(!custom||!welcomed||round||ready||choice||!validJet(jet)||![0,1].includes(team))return false
      if(!write({type:'select',jet,team}))return false
      choice={jet,team}
      return true
    },
    ready(value=true){
      if(custom){
        if(!welcomed||round||choice||ready===value||typeof value!=='boolean'||!write({type:'ready',ready:value}))return false
        ready=value
        if(value)prepared=true
        return true
      }
      if(!paired||round||waiting)return false
      waiting=write({type:'ready'})
      return waiting
    },
    send(data){
      if(!round||reported||closed||!data||typeof data!=='object'||Array.isArray(data))return false
      if(data.type==='pose'&&socket.bufferedAmount>8192)return false
      return write({type:'play',round,data})
    },
    down(cause){
      if(!round||reported||!causes.has(cause))return false
      reported=write({type:'down',round,cause})
      return reported
    },
    close(){end()}
  }
}
