import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {createGamepad} from '../public/src/gamepad.js'
import {createFlight} from '../public/src/flight.js'

const three=new URL('../public/vendor/three.core.js',import.meta.url).href
registerHooks({resolve(s,c,next){return s==='three'?{shortCircuit:true,url:three}:next(s,c)}})
globalThis.matchMedia=()=>({matches:false})
const T=await import('three')
const {GLTFLoader}=await import('../public/vendor/loaders/GLTFLoader.js')
const {createBurst}=await import('../public/src/burst.js')
const {createPrism}=await import('../public/src/prism.js')

for(const [plane,jet] of ['f22','su57'].entries()){
  test(jet+' discards only cancelled inputs while the cannon door is opening',async()=>{
    const loader=new GLTFLoader().register(()=>({name:'Skip',loadTexture:()=>Promise.resolve(new T.Texture())}))
    const bytes=readFileSync(new URL('../public/models/'+jet+'.glb',import.meta.url))
    const {scene:craft}=await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'')
    const prism=createPrism(craft,!!plane)
    assert.ok(prism)
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(48,16/9,.1,5000)
    scene.add(craft)
    camera.position.set(0,6,26)
    camera.lookAt(0,0,0)
    const gun=createBurst({scene,craft,camera,ground:()=>0,prism},()=>{})
    function run(interrupt){
      gun.reset()
      const state=createFlight(plane,{flight:true,altitude:1900})
      const device={index:0,mapping:'standard',connected:true,axes:[0,0],buttons:[0,0,0,0,0]}
      const pad=createGamepad({
        getPads:()=>[device],
        onReset:()=>gun.cancel('pad'),
        action(i,down){if(i===4)down?gun.press('pad'):gun.release('pad')}
      })
      const motion=new T.Vector3()
      for(let frame=0;frame<32;frame++){
        if(frame===1)device.buttons[4]=1
        if(frame===3)interrupt(pad,device)
        pad.poll()
        gun.step(state,1/60,plane,motion)
      }
      return 900-state.burst.remaining
    }
    const unplug=(pad,device)=>{device.connected=false;pad.disconnect(0)}
    assert.equal(run(unplug),0,'disconnect event')
    assert.equal(run((pad,d)=>{d.connected=false}),0,'missing device during poll')
    assert.equal(run((pad,d)=>{d.buttons[4]=0}),1,'normal short tap')
    assert.ok(run(pad=>pad.disconnect(1))>1,'unrelated controller')
    assert.ok(run((pad,d)=>{gun.press('KeyX');unplug(pad,d)})>1,'keyboard remains held')
    assert.equal(run((pad,d)=>{gun.press(7);gun.release(7);unplug(pad,d)}),1,'touch tap survives')
    assert.equal(run((pad,d)=>{gun.press(7);gun.cancel(7);unplug(pad,d)}),0,'both cancelled')
  })
}
