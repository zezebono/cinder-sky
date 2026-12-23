import {test} from 'node:test'
import assert from 'node:assert/strict'
import {setLanguage} from '../public/src/i18n.js'
import {koMatch} from '../public/src/ko-match.js'
import {createLobby} from '../public/src/lobby.js'
import {showMatch} from '../public/src/match.js'

function setup(t,size,slot=0){
  t.mock.timers.enable({apis:['Date','setInterval','setTimeout']})
  const globals={WebSocket:globalThis.WebSocket,location:globalThis.location,document:globalThis.document}
  const sockets=[],events=[],label={}
  globalThis.document={querySelector:()=>label}
  globalThis.location=new URL('https://cinder-sky.test/?online&size='+size)
  globalThis.WebSocket=class{
    static OPEN=1
    readyState=1
    sent=[]
    constructor(url){this.url=url;sockets.push(this)}
    send(raw){this.sent.push(JSON.parse(raw))}
    close(){this.readyState=3;this.onclose()}
    emit(type,info={}){this.onmessage({data:JSON.stringify({type,...info})})}
  }
  const lobby=createLobby({
    size,onRoom:()=>{},screen:phase=>events.push(phase),onEliminated:m=>events.push(['down',m.slot]),
    onResult:m=>events.push(['result',m.won]),onEnd:()=>events.push('ended')
  })
  t.after(()=>{lobby.close();Object.assign(globalThis,globals)})
  const room=lobby.prepare('su57')
  const roster=Array.from({length:2*size},(_,i)=>({slot:i,jet:i===slot?'su57':'f22'}))
  function connect(){
    lobby.connect('su57',2)
    return sockets.at(-1)
  }
  function start(ws=connect()){
    ws.emit('start',{size,slot,round:7,roster:roster.toReversed()})
    return ws
  }
  return {room,lobby,events,label,sockets,connect,start,roster}
}

for(const size of [1,2,3])test(size+'v'+size+' prepares assets before connecting and starts with a full roster',t=>{
  const slot=2*size-1
  const {room,lobby,events,label,sockets,connect,start,roster}=setup(t,size,slot)
  t.mock.timers.tick(60000)
  assert.equal(sockets.length,0)
  assert.deepEqual(events,[])
  const ws=connect()
  assert.equal(ws.url,'wss://cinder-sky.test/api/queue/'+size+'?jet=su57')
  ws.emit('queue',{size,count:1})
  assert.equal(lobby.count,1)
  assert.equal(room.slot,-1)
  assert.equal(room.send({type:'pose'}),false)
  t.mock.timers.tick(10000)
  assert.deepEqual(ws.sent,[{type:'ping'}])
  start(ws)
  assert.equal(room.slot,slot)
  assert.deepEqual(room.roster,roster)
  assert.equal(label.textContent,'Launch in 3s')
  ws.emit('queue',{size,count:1})
  assert.deepEqual(events,['connecting','queue','countdown'])
  lobby.close()
  t.mock.timers.tick(60000)
  assert.deepEqual(events,['connecting','queue','countdown'])
})

test('server slot controls attribution, team targeting and valid live seats',t=>{
  const {room,start}=setup(t,3,2)
  const ws=start()
  const play=(from,data,round=7)=>ws.emit('play',{from,data,round})
  play(1,{type:'pose',from:3})
  play(0,{type:'pose'})
  play(0,{type:'hit',target:2})
  play(3,{type:'hit',target:0})
  play(5,{type:'hit',target:2})
  play(5,{type:'pose'},6)
  play(2,{type:'pose'})
  play(6,{type:'pose'})
  ws.emit('eliminated',{slot:1,cause:'quit',round:7})
  play(1,{type:'pose'})
  assert.deepEqual(room.inbox,[
    {type:'pose',from:1},{type:'pose',from:0},{type:'hit',from:5,target:2}
  ])
  assert.ok(room.send({type:'hit',target:5}))
  assert.deepEqual(ws.sent[0],{type:'play',round:7,data:{type:'hit',target:5}})
})

test('a downed pilot can still win, and requeue without a stale result or timeout',t=>{
  const {room,lobby,start,events}=setup(t,2)
  const ws=start()
  assert.ok(room.down('gun'))
  assert.equal(room.down('gun'),false)
  ws.emit('eliminated',{slot:0,round:7,cause:'gun'})
  ws.emit('eliminated',{slot:0,round:7,cause:'gun'})
  ws.emit('eliminated',{slot:2,round:6,cause:'missile'})
  assert.deepEqual([...room.dead],[0])
  assert.equal(room.send({type:'pose'}),false)
  t.mock.timers.tick(10000)
  assert.equal(ws.sent.at(-1).type,'ping')
  ws.emit('result',{won:true,cause:'missile',round:7})
  ws.onerror()
  const next=lobby.prepare('su57')
  t.mock.timers.tick(60000)
  assert.deepEqual(events,['connecting','countdown',['down',0],['result',true]])
  assert.equal(next.slot,-1)
  assert.equal(next.dead.size,0)
  assert.equal(ws.readyState,3)
})

test('bad lineup or silent queue fails closed and leaves no active ticket',t=>{
  const {lobby,events,connect}=setup(t,1)
  const ws=connect()
  const player={slot:0,jet:'su57'}
  ws.emit('start',{size:1,slot:0,round:1,roster:[player,player]})
  assert.equal(ws.readyState,3)
  assert.equal(lobby.room,null)
  assert.match(lobby.error,/formation/)
  const retry=connect()
  retry.emit('queue',{size:1,count:1})
  t.mock.timers.tick(35000)
  assert.equal(lobby.room,null)
  assert.match(lobby.error,/not responding/)
  assert.deepEqual(events,['connecting','ended','connecting','queue','ended'])
})

test('an active countdown and a closed room keep their state across language changes',t=>{
  const {lobby,start,events}=setup(t,2)
  const ws=start()
  assert.equal(lobby.launchLabel,'Launch in 3s')
  try{
    setLanguage('ko')
    assert.equal(lobby.launchLabel,koMatch['Launch in {seconds}s'].replace('{seconds}','3'))
    const message='The room closed due to inactivity.'
    ws.emit('error',{message})
    assert.equal(lobby.error,koMatch[message])
    setLanguage('en')
    assert.equal(lobby.error,message)
    t.mock.timers.tick(60000)
    assert.deepEqual(events,['connecting','countdown','ended'])
  }finally{setLanguage('en')}
})

// Render the real end panel after session cleanup. The menu may change
// language after the socket and all private room data have been discarded.
function endPanel(lobby){
  const nodes={}
  const node=id=>nodes[id]??={
    dataset:{},firstChild:{},classList:{toggle(){}},setAttribute(){},
    querySelector:key=>node(id+key),querySelectorAll:()=>[]
  }
  document.body={dataset:{},toggleAttribute(){}}
  document.getElementById=node
  showMatch('ended','Su-57','F-22',null,lobby)
  assert.equal(nodes.formation.hidden,true)
  assert.equal(nodes.objective.textContent,lobby.error)
  return nodes
}

for(const size of [2,3])test(2*size+'-pilot survival disconnect keeps its mode until a new room is entered',t=>{
  const {lobby,events,sockets,roster}=setup(t,size)
  t.mock.method(performance,'now',()=>Date.now())
  t.after(()=>setLanguage('en'))
  const players=roster.map(p=>({...p,ready:false,host:p.slot===1}))
  function join(mode,id){
    lobby.enter({id},'su57')
    const ws=sockets.at(-1)
    ws.emit('room',{id,mode,slot:0,players,map:'lake',visibility:'private',capacity:size*2,name:'산악 호수'})
    assert.equal(lobby.error,'')
    assert.ok(lobby.room.ready())
    ws.emit('start',{round:7,size,slot:0,roster})
    return ws
  }
  const ws=join('survival','ab'.repeat(16))
  t.mock.timers.tick(3100)
  ws.emit('eliminated',{round:7,slot:0,cause:'gun'})
  const timeout='You were disconnected after 45 seconds of inactivity.'
  if(size===2)ws.emit('error',{message:timeout})
  else ws.onerror()
  assert.deepEqual(events,['countdown','live',['down',0],'ended'])
  assert.equal(lobby.room,null)
  assert.equal(lobby.snapshot,null)
  for(const [locale,mode,title,browse] of [['en','Survival','Match ended','Browse Rooms'],['ko','서바이벌','대전 종료','방 찾기']]){
    setLanguage(locale)
    const panel=endPanel(lobby)
    assert.ok(panel.operation.textContent.includes(mode),panel.operation.textContent)
    assert.doesNotMatch(panel.operation.textContent,/\d:\d|PNaN|undefined/)
    assert.equal(panel.outcome.textContent,title)
    if(size===2)assert.equal(panel.objective.textContent,locale==='ko'?koMatch[timeout]:timeout)
    assert.ok(panel.bindings.textContent.includes(browse))
  }
  setLanguage('en')
  join('teams','cd'.repeat(16)).onclose()
  const panel=endPanel(lobby)
  assert.ok(panel.operation.textContent.includes(size+':'+size))
  assert.equal(panel.outcome.textContent,'Matchmaking ended')
  assert.match(panel.bindings.textContent,/team size/)
})
