import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {screened,trackContact} from '../public/src/pursuit.js'
const paths={three:'three.webgpu.js','three/tsl':'three.tsl.js','three/webgpu':'three.webgpu.js'}
registerHooks({resolve(spec,ctx,next){
  return paths[spec]?{shortCircuit:true,url:new URL('../public/vendor/'+paths[spec],import.meta.url).href}:next(spec,ctx)
}})
const {terrainGround}=await import('../public/src/alpine.js')

// web/public/alpine/relief.png, row 1151, columns 1256..1272, decoded
// with (R*256+G)/8-128. All other samples along this ray are below 1024 m.
const ridge=[1024.375,1027.125,1032.375,1042.75,1052.875,1064.625,1081.25,
  1099.625,1114.375,1099.5,1081.375,1060.375,1039.5,1020.75,1008.625,998.75,984.375]
const field=new Float32Array(2048*2048)
field.set(ridge,1151*2048+1256)
const ground=terrainGround(field,1114.375)

test('a narrow ridge masks both 2304 m segments and leaves the sky clear above it',()=>{
  const south=-2308.5
  assert.equal(ground(2164.5,south),1114.375)
  for(const east of [811,819]){
    const cast=(altitude,from,dx)=>screened(ground,{east:from,south,altitude},dx,0,0)
    assert.equal(cast(1105,east,2304),true,`blocked from ${east}`)
    assert.equal(cast(1105,east+2304,-2304),true,'blocked in reverse')
    assert.equal(cast(1114.5,east,2304),false,'clear over the same ridge')
  }
})

test('crossing the crest drops lock immediately and requires a continuous new sighting',()=>{
  for(const hz of [30,60,120]){
    const cue={locked:false,progress:0,breaks:0,lost:0,limit:2500,distance:2304}
    const s={east:811,south:-2308.5,altitude:1114.5}
    let alerts=0
    function see(altitude,frames=1){
      s.altitude=altitude
      for(let i=0;i<frames;i++){
        cue.covered=screened(ground,s,2304,0,0)
        if(trackContact(cue,1/hz,0,0))alerts++
      }
    }
    see(1114.5,hz)
    assert.equal(alerts,1)
    see(1105)
    assert.equal(cue.tracking,'hidden')
    assert.equal(cue.locked,false)
    assert.equal(cue.progress,0)
    see(1114.5,Math.floor(.1*hz))
    assert.equal(cue.progress,0)
    see(1105,3)
    see(1114.5,Math.round(.6*hz)-1)
    assert.equal(cue.locked,false)
    see(1114.5)
    assert.equal(cue.locked,true)
    see(1114.5,hz)
    assert.equal(cue.breaks,1)
    assert.equal(alerts,2)
    cue.distance=2501
    assert.equal(trackContact(cue,1/hz,0,0),false)
    assert.equal(cue.tracking,'far')
    cue.distance=2304
    assert.equal(trackContact(cue,1/hz,.23,0),false)
    assert.equal(cue.tracking,'outside')
  }
})

test('sloping rays catch the interior crest of a bilinear saddle across wrapped tile edges',()=>{
  // The diagonal crosses a cell with corners 0, 200, 200, 0. Relative
  // to a ray climbing 100 m the crest is 56.25 m high at t=3/8.
  field[2047]=field[2047*2048]=200
  for(const [east,south] of [[9211.5,5755.5],[-9220.5,-12676.5]]){
    assert.equal(ground(east+4.5,south+4.5),100)
    for(const altitude of [56.24,56.25,56.26]){
      const forward=screened(ground,{east,south,altitude},9,100,9)
      const reverse=screened(ground,{east:east+9,south:south+9,altitude:altitude+100},-9,-100,-9)
      assert.equal(forward,altitude<=56.25)
      assert.equal(reverse,forward)
    }
  }
})

test('vertical and axis-aligned rays exclude endpoint-only contact',()=>{
  const peak={east:2164.5,south:-2308.5,altitude:1114.375}
  for(const [dx,dy,dz] of [[9,0,0],[0,0,-9],[0,12,0],[8,0,0]]){
    assert.equal(screened(ground,peak,dx,dy,dz),false)
    const end={east:peak.east+dx,south:peak.south+dz,altitude:peak.altitude+dy}
    assert.equal(screened(ground,end,-dx,-dy,-dz),false)
  }
  assert.equal(screened(ground,{...peak,south:peak.south-9},0,0,18),true)
  // Contact at a fractional grid position must also agree in reverse.
  const east=2164.531,south=peak.south,altitude=ground(east,south)
  assert.equal(screened(ground,{east,south,altitude},8.95,2.3,0),false)
  assert.equal(screened(ground,{east:east+8.95,south,altitude:altitude+2.3},-8.95,-2.3,0),false)
})

test('a height callback without grid metadata retains narrow terrain masking',()=>{
  const terrain=x=>Math.abs(x-1208)<4?130:0
  const s={east:0,south:0,altitude:100}
  assert.equal(screened(terrain,s,2400,0,0),true)
  assert.equal(screened(terrain,{...s,altitude:140},2400,0,0),false)
})
