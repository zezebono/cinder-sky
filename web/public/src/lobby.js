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

export function createLobby({screen,onResult,onEnd,size=0,onEliminated}){
  let timer
  function eventReceived(event){
    switch(event.type){
      case 'queue':
        lobby.count=event.count
        screen('queue')
        break
      case 'start':{
        screen('countdown')
        if(!lobby.room)return
        const deadline=performance.now()+3000
        function tick(){
          const remaining=deadline-performance.now()
          if(remaining<=0)return screen('live')
          const seconds=Math.ceil(remaining/1000)
          document.querySelector('#commit span').textContent=seconds+'초 후 출격'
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
        lobby.end('친구가 방을 나갔어요.')
        break
      case 'error':
        lobby.end(event.message||'연결이 끊어졌어요. 다시 접속해 주세요.')
        break
    }
  }
  const lobby={
    size,count:0,room:null,invite:'',error:'',
    close(){
      clearTimeout(timer)
      lobby.room?.close()
      lobby.room=null
      lobby.invite=''
      lobby.count=0
    },
    end(message){
      lobby.close()
      lobby.error=message
      onEnd()
    },
    prepare(jet){
      lobby.close()
      lobby.error=''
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
            if(event.jet!==jet||event.seat!==seat)return lobby.end('초대 링크의 기종이 달라요. 새 링크로 입장해 주세요.')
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
