import test from 'node:test'
import assert from 'node:assert/strict'
import {invitation} from '../public/src/lobby.js'
import {createMatch,describeResult} from '../public/src/match.js'

test('invite shares the other seat and sky, keeps the room id in the fragment and discards local options',()=>{
  globalThis.location=new URL('https://example.test/?match&controls=stick&damage=left#old')
  try{
    for(const jet of ['f22','su57']){
      const token='af'.repeat(16)
      const link=new URL(invitation(token,jet,3))
      assert.equal(link.origin,location.origin)
      assert.equal(link.pathname,'/')
      assert.deepEqual([...link.searchParams.keys()],['online','jet','sky'])
      assert.equal(link.searchParams.get('jet'),jet==='f22'?'su57':'f22')
      assert.equal(link.searchParams.get('sky'),'3')
      assert.equal(link.hash,'#join='+token)
    }
  }finally{delete globalThis.location}
})

test('online rounds report only the local loss and obey the first confirmed result, including crossed hits',()=>{
  const sent=[],pilot={elapsed:65,damage:.6}
  const round=createMatch({down(cause){sent.push(cause);return true}})
  round.record('missile')
  round.finish(true,'missile',pilot)
  assert.deepEqual(sent,[])
  round.finish(false,'gun',pilot)
  round.finish(false,'debris',pilot)
  assert.deepEqual(sent,['gun'])
  assert.equal(round.result,null)
  round.confirm(true,'missile',pilot)
  round.confirm(false,'gun',pilot)
  assert.deepEqual(round.result,{won:true,cause:'missile',gun:0,missile:1,time:65,damage:60})
  assert.equal(describeResult({...round.result,cause:'quit'}).reason,'Opponent surrendered')
})

test('only a submitted surrender ends local scoring and prevents another report',()=>{
  let attempts=0
  const pilot={elapsed:32,damage:.1}
  const round=createMatch({down:()=>++attempts>1})
  round.finish(false,'quit',pilot)
  assert.ok(!pilot.surrendered)
  round.record('gun')
  round.finish(false,'quit',pilot)
  assert.ok(pilot.surrendered)
  round.record('gun')
  round.finish(false,'quit',pilot)
  assert.equal(attempts,2)
  assert.equal(round.result,null)
  round.confirm(false,'quit',pilot)
  assert.equal(round.result.gun,1)
})
