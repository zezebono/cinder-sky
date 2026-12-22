const causes=new Set(['gun','missile','ground','water','debris','quit'])
const utf8=new TextEncoder()

// Private invitations can rematch on the same socket. A public ticket plays
// one round, and joins the queue only after the game has prepared the jets.
export function openSession({id,seat,jet,size=0,onEvent}){
  const inbox=[],dead=new Set(),roster=[]
  const validSlot=i=>Number.isInteger(i)&&i>=0&&i<2*size
  const validJet=name=>name==='f22'||name==='su57'
  let slot=-1,received,pinged,timer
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
        if(size||welcomed||msg.seat!==seat||!validJet(msg.jet))return
        welcomed=true
        break
      case 'paired':
        if(size||!welcomed||paired)return
        paired=true
        break
      case 'queue':
        if(!size||round||msg.size!==size||!Number.isInteger(msg.count)||msg.count<1||msg.count>size*2)return
        welcomed=true
        break
      case 'start':
        if(round||!Number.isSafeInteger(msg.round)||msg.round<1)return
        if(size){
          if(msg.size!==size||!validSlot(msg.slot)||!Array.isArray(msg.roster)||
            msg.roster.length!==2*size||!msg.roster.every(p=>validSlot(p?.slot)&&validJet(p.jet))||
            new Set(msg.roster.map(p=>p.slot)).size!==2*size||
            msg.roster.find(p=>p.slot===msg.slot).jet!==jet)return fail('Unable to verify the formation.')
          welcomed=true
          slot=msg.slot
          for(const player of msg.roster)roster[player.slot]=player
        }else if(!waiting)return
        round=msg.round
        waiting=reported=false
        inbox.length=0
        break
      case 'eliminated':
        if(!size||!round||msg.round!==round||!validSlot(msg.slot)||dead.has(msg.slot)||!causes.has(msg.cause))return
        dead.add(msg.slot)
        if(msg.slot===slot)reported=true
        break
      case 'play':{
        const frame=msg.data
        if(!round||msg.round!==round||!frame||typeof frame!=='object'||Array.isArray(frame))return
        if(size){
          if(!validSlot(msg.from)||msg.from===slot||dead.has(msg.from)||dead.has(slot))return
          if(frame.type==='hit'&&(frame.target!==slot||slot%2===msg.from%2))return
          // Only trust the source slot on the server's envelope.
          frame.from=msg.from
        }
        // Under load, discard old positions before one-off hit or flare events.
        if(inbox.length>=80){
          const oldest=inbox.findIndex(item=>item.type==='pose')
          if(oldest<0&&frame.type==='pose')return
          inbox.splice(Math.max(oldest,0),1)
        }
        inbox.push(frame)
        return
      }
      case 'result':
        if(!round||msg.round!==round||typeof msg.won!=='boolean'||!causes.has(msg.cause))return
        round=0
        if(size)return end(msg)
        break
      case 'error':case 'left':return end(msg)
      default:return // includes heartbeat replies
    }
    onEvent(msg)
  }
  function connect(){
    if(socket||closed)return
    try{
      if(size){
        if(![1,2,3].includes(size)||!validJet(jet))throw new Error()
      }else if(!/^[0-9a-f]{32}$/.test(id)||!['host','guest'].includes(seat)||
        (seat==='host'&&!validJet(jet)))throw new Error()
      const url=new URL(size?'/api/queue/'+size:'/api/duel/'+id,location.origin)
      url.protocol=url.protocol==='https:'?'wss:':'ws:'
      if(!size)url.searchParams.set('seat',seat)
      if(size||seat==='host')url.searchParams.set('jet',jet)
      socket=new WebSocket(url.href)
      socket.onmessage=receive
      socket.onerror=socket.onclose=()=>fail(welcomed?'Lost connection to the match.':'Could not connect to the match server.')
      received=pinged=Date.now()
      timer=setInterval(heartbeat,5000)
    }catch{
      queueMicrotask(()=>fail(size?'Could not join matchmaking.':'Could not open the room. Check your invite link.'))
    }
  }

  if(!size)connect()
  return {
    seat,inbox,jet,size,roster,dead,connect,
    get slot(){return slot},
    ready(){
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
