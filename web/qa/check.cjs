// Exercise the real Chrome capture path with a tiny replay fixture, no game data.
const assert = require('node:assert/strict')
const {execFile} = require('node:child_process')
const {promisify} = require('node:util')
const {createServer} = require('node:http')
const {once} = require('node:events')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const {test} = require('node:test')

test('capture, reverse seek, compare, benchmark and reject drift', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'cinder-sky-check-'))
  t.after(()=>fs.rmSync(root,{force:true,recursive:true}))
  let changed = false
  const server = createServer((req,res) => {
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
    res.end(`<!doctype html><body data-backend="fixture" style="margin:0">
      <div id="load" hidden></div><div style="width:50vw;height:100vh;background:${changed?'blue':'red'}"></div>
      <script>
      const q = new URLSearchParams(location.search), drift = ${changed}
      let tick = Math.round(+q.get('t')*60), pass = q.get('pass')
      window.__frameReady = true
      window.rainlineQA = {
        seek(t){ tick = Math.round(t*60) }, setPass(p){ pass = p },
        snapshot(){ return {scene:q.get('replay'), jet:q.get('jet'), seed:+q.get('seed'),
          sky:+q.get('sky'), tick, pass, camera:[tick,0,0],
          state:{speed:300+Number(drift),east:-0,south:10,altitude:500,pitch:0,heading:0,bank:0,view:undefined},
          events:drift?[2,1]:[1,2]} },
        benchmark(){ return {frames:60, fps:60, hitches:0, p50Ms:16, p95Ms:drift?24:17, p99Ms:25} }
      }
      </script>`)
  }).listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const url = 'http://127.0.0.1:'+server.address().port+'/'
  async function run(name, expected, ...extra) {
    const out = path.join(root,name)
    const args = [path.join(__dirname,'capture.cjs'),'--url',url,'--out',out,
      '--size','320x180','--scenes','R05','--times','0,4.25','--sky','0','--bench','1',...extra]
    const result = await promisify(execFile)(process.execPath,args).catch(error=>error)
    assert.equal(result.code ?? 0,expected,result.stderr)
    return JSON.parse(fs.readFileSync(path.join(out,'results.json')))
  }
  const base = await run('baseline',0,'--repeat','2','--passes','all')
  assert.equal(Object.keys(base.frames).length,8)
  assert.equal(base.frames['R05-f22-0255-final'].repeats[0].delta.changedPct,0)
  const reference = ['--baseline',path.join(root,'baseline')]
  const same = await run('same',0,...reference)
  assert.equal(same.frames['R05-f22-0255-final'].delta.meanAbs,0)
  const bench = await run('bench',0,...reference,'--bench-only')
  assert.deepEqual(bench.frames,{})
  assert.equal(bench.benchmarks.R05.delta.p50Ms.pct,0)
  changed = true
  const diff = await run('different',1,...reference)
  const delta = diff.frames['R05-f22-0255-final'].delta
  assert.equal(delta.changedPct,50)
  assert.equal(delta.meanAbs,85)
  assert.deepEqual(delta.changed,['events','state'])
  assert.match(diff.errors.join('\n'),/Pixel Δ 50/)
  assert.match(diff.errors.join('\n'),/p95Ms/)
  const html = fs.readFileSync(path.join(root,'different','index.html'),'utf8')
  assert.match(html,/\.\.\/baseline\/R05-f22-0255-final\.png/)
  assert.match(html,/<html lang="en">/)
  assert.match(html,/Automated checks failed/)
  assert.match(html,/Manual review · 100 points/)
  assert.match(html,/baseline image share/)
})
