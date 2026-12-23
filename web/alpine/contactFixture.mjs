import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {createFlight} from '../public/src/flight.js'
import {createMatch} from '../public/src/match.js'

const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(s,c,next){return s==='three'?{shortCircuit:true,url:three}:next(s,c)}})
export const T=await import('three')
const {createRehearsal}=await import('../public/src/rehearsal.js')
export const v=(...xyz)=>new T.Vector3(...xyz)
const dt=1/60

export async function flight(mode){
  const roster=Array.from({length:4},(_,slot)=>({slot,jet:'f22'}))
  const hits=[],target=mode==='survival'?2:1
  const seat={mode,roster,slot:0,seat:'host',size:mode==='duel'?0:2,dead:new Set(),inbox:[],
    send(m){if(m.type==='hit')hits.push(m)}}
  const scene=new T.Scene(),craft=new T.Group(),anchor=new T.Group(),pilot=createFlight(0)
  const camera=new T.PerspectiveCamera(72,1.6,.1,9000)
  scene.add(craft)
  craft.add(anchor)
  let ridge=()=>0,n=0
  const app={scene,camera,craft,plane:0,ground:(x,z)=>Math.abs(z+600)<10?ridge(x):0,
    lightPanel:{anchor,set(){}},companion(){
      const body=new T.Group()
      body.add(new T.Mesh(new T.BoxGeometry(2,1,4)))
      scene.add(body)
      return body
    }}
  const hud={dataset:{}},sounds=[]
  const game=createRehearsal(app,new URLSearchParams(),{pilot,hud,
    practice:{getAttribute(){},setAttribute(){}},flare:{dataset:{}}},name=>sounds.push(name),()=>{})
  assert.ok(await game.toggle(true,false,false,false,createMatch(seat)))
  if(seat.size)game.deployTeam()
  Object.assign(pilot,{east:0,south:0,altitude:1800,flight:true,view:0,stepCount:1,elapsed:0,burst:{traces:[]}})
  function pose(x,y=1800,lock=0,from=target,south=-1200){
    const pose=createFlight(0,{east:x,altitude:y,south,speed:0,heading:Math.PI,lock})
    seat.inbox.push({type:'pose',n:++n,from,target:0,pose,missile:null,guns:[]})
  }
  function tick(count=1){
    while(count--){
      pilot.elapsed+=dt
      pilot.steps=[{...pilot,steps:null,motion:v()}]
      game.step(pilot,dt,v(),'medium')
    }
    return pilot.focus
  }
  return {app,sounds,pose,tick,pilot,hits,seat,game,hud:hud.dataset,ridge(fn){ridge=fn}}
}
