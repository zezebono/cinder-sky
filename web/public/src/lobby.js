import {t} from './i18n.js'
import {openSession} from './session.js'

export function invitation(id,jet,sky){
  // Share only the scene settings. The invitation stays out of HTTP requests
  // for the page, and the deployed site's versioned <base> never enters it.
  const link=new URL(location.pathname,location.origin)
  link.searchParams.set('online','')
  link.searchParams.set('jet',jet==='su57'?'f22':'su57')
  link.searchParams.set('sky',String(sky))
  link.hash='join='+id
  return link.href
}

export function createLobby({screen,onResult,onEnd,size=0,onEliminated,onRoom,onNotice}){
  let timer,seconds=0,error=''
  function eventReceived(event){
    switch(event.type){
      case 'room':
        lobby.snapshot=event
        lobby.size=event.capacity/2
        lobby.count=event.players.length
        onRoom(event)
        break
      case 'notice':
        onNotice(t(event.message))
        break
      case 'queue':
        lobby.count=event.count
        screen('queue')
        break
      case 'start':{
        // A rematch must wait for the post-result roster. The last
        // preflight snapshot still contains the previous ready flags.
        lobby.snapshot=null
        seconds=3
        screen('countdown')
        if(!lobby.room)return
        const deadline=performance.now()+3000
        function tick(){
          const remaining=deadline-performance.now()
          if(remaining<=0)return screen('live')
          seconds=Math.ceil(remaining/1000)
          document.querySelector('#commit span').textContent=lobby.launchLabel
          timer=setTimeout(tick,remaining-(seconds-1)*1000+1)
        }
        tick()
        break
      }
      case 'eliminated':
        if(event.slot===lobby.room?.slot)clearTimeout(timer)
        onEliminated?.(event)
        break
      case 'result':
        clearTimeout(timer)
        onResult(event)
        break
      case 'left':
        lobby.end('Your friend left the room.')
        break
      case 'error':
        lobby.end(event.message||'Connection lost. Reconnect to try again.')
        break
    }
  }
  const lobby={
    size,count:0,room:null,invite:'',custom:false,snapshot:null,endedMode:null,
    // Keep the server message and timer state independent of the display language.
    get error(){return error?t(error):''},
    get launchLabel(){return t('Launch in {seconds}s',{seconds})},
    close(){
      clearTimeout(timer)
      lobby.room?.close()
      lobby.room=null
      lobby.snapshot=null
      lobby.endedMode=null
      lobby.invite=''
      lobby.count=0
    },
    end(message){
      // The end screen needs the confirmed mode, never the old room or its roster.
      const mode=lobby.custom&&lobby.room?.slot>=0?lobby.room.mode:null
      lobby.close()
      lobby.endedMode=mode
      error=message
      onEnd()
    },
    enter(custom,jet){
      lobby.close()
      error=''
      lobby.custom=true
      lobby.room=openSession({jet,custom,onEvent:eventReceived})
    },
    prepare(jet){
      lobby.close()
      error=''
      lobby.room=openSession({size,jet,onEvent:eventReceived})
      return lobby.room
    },
    connect(jet,sky,join=null){
      if(size){
        if(!lobby.room||lobby.room.jet!==jet)lobby.prepare(jet)
        screen('connecting')
        return lobby.room.connect()
      }
      const seat=join===null?'host':'guest'
      const id=join??Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('')
      screen('connecting')
      lobby.room=openSession({id,seat,jet,onEvent(event){
        switch(event.type){
          case 'welcome':
            if(event.jet!==jet||event.seat!==seat)return lobby.end('Aircraft mismatch. Ask for a new invite.')
            if(seat==='host'){
              lobby.invite=invitation(id,jet,sky)
              screen('waiting')
            }
            break
          case 'paired':
            lobby.invite=''
            screen('paired')
            break
          default:eventReceived(event)
        }
      }})
    }
  }
  return lobby
}
