import {registerHooks} from 'node:module'
import {test} from 'node:test'
import assert from 'node:assert/strict'
const vendor=file=>new URL('../public/vendor/'+file,import.meta.url).href
const urls=new Map([['three',vendor('three.webgpu.js')],['three/tsl',vendor('three.tsl.js')]])
registerHooks({resolve(s,c,next){return urls.has(s)?{shortCircuit:true,url:urls.get(s)}:next(s,c)}})
const T=await import('three')
const {vapour}=await import('../public/src/vapour.js')

test('high speed leaves the near field clear while distant haze remains at cloud base',t=>{
  t.mock.method(T.TextureLoader.prototype,'load',()=>new T.Texture())
  const scene=new T.Scene(),camera=new T.PerspectiveCamera()
  const update=vapour(scene,camera)
  const haze=scene.getObjectByName('Drifting maritime haze')
  update(true,0,new T.Vector3(),2)
  assert(haze.visible)
  const {position}=haze.geometry.attributes
  const motion=new T.Vector3(),centre=new T.Vector3(),corner=new T.Vector3()
  for (const [sky,base] of [1510,1180,1160,940,1280,745].entries()){
    camera.rotation.y=sky
    camera.position.set(0,4,19)
    const pose={east:100*sky,south:-350*sky,elapsed:42}
    update(true,1/60,motion.set(0,0,-1),sky,base,pose)
    const slow=position.array.slice()
    update(true,1/60,motion.set(0,0,-7),sky,base,pose)
    assert(haze.visible)
    assert.deepEqual(position.array,slow)
    let patches=0
    for(let i=0;i<position.count;i+=4){
      centre.fromBufferAttribute(position,i).lerp(corner.fromBufferAttribute(position,i+2),.5)
      if(!centre.lengthSq())continue
      assert(centre.distanceTo(camera.position)>=475)
      patches++
    }
    assert(patches>0)
    update(true,1/60,motion,sky,base+500,pose)
    assert(!haze.visible)
  }
})
