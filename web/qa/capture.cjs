// Run with Node 22.12+, playwright-core and Chrome. See --help.
const fs = require('node:fs')
const path = require('node:path')
const {parseArgs, isDeepStrictEqual: same} = require('node:util')
const {report} = require('./report.cjs')
const {shots, hz:fps, duration, toTick, passes:modes, shotOptions} = require('../public/src/scenarios.js')

const help = `node web/qa/capture.cjs [options]
  --url http://127.0.0.1:8000/   Local server or Cinder Sky public root, optional ?gpu=gl
  --out results/qa-<timestamp>    Use a fresh directory for each run
  --scenes R01,R03,R04,R05,R07,R09  Comma-separated R01–R10 or all
  --times auto                    Recommended moment per scene, or e.g. 0,1.5,4.25 (0–20 s)
  --passes final                  Comma-separated clay,wire,material,final or all
  --jet f22                       f22 or su57
  --seed 1328                     Unsigned 32-bit replay seed
  --sky 0                         Override the scene lighting (0–5)
  --lighting 5                    Cumulative effects G0 to G5 (G3 max on WebGL)
  --hud                           Enable HUD
  --size 1280x720                 Viewport in CSS pixels at DPR 1
  --repeat 1                      Runs per scene; alternate forward and reverse seeks
  --bench 0                       Final pass per scene from t=0 (0.5–15 s, 0 disables)
  --bench-only                    Skip stills, requires --bench
  --baseline DIR                  Compare with a completed run
  --max-diff 1                    Allowed % of pixels changing by >12/255 in any channel
  --max-regression 15             Allowed frame time increase in % (1 ms noise floor)
Exit 0 for passed checks, 1 for differences or incomplete capture, 2 for setup errors.`

function ensure(condition, message) {
  if (!condition) throw new Error(message)
}

function options() {
  const strings = 'url out scenes times passes jet seed sky lighting size repeat bench baseline max-diff max-regression'.split(' ')
  const {values:v} = parseArgs({options:{
    ...Object.fromEntries(strings.map(name => [name,{type:'string'}])),
    hud:{type:'boolean'}, 'bench-only':{type:'boolean'}, help:{type:'boolean'}
  }})
  if (v.help) return
  const url = new URL(v.url ?? 'http://127.0.0.1:8000/')
  const local = ['127.0.0.1','localhost','[::1]'].includes(url.hostname)
  const hosted = ['https://playcindersky.com', 'https://www.playcindersky.com',
    'https://rainline-jeju.rainline-lab.workers.dev'].includes(url.origin)
  ensure((local || hosted) && ['http:', 'https:'].includes(url.protocol) &&
    !url.username && !url.password && !url.hash && url.pathname === '/' &&
    ['', '?gpu=gl'].includes(url.search), 'Use the loopback or official Cinder Sky root URL, optionally with ?gpu=gl')
  const number = (s, min, max) => {
    ensure(/^\d+(?:\.\d+)?$/.test(s) && +s >= min && +s <= max, `Expected ${min}–${max}, received ${s}`)
    return +s
  }
  const select = (value, choices) => {
    const list = value === 'all' ? choices : value.split(',')
    ensure(list.every(key => choices.includes(key)), 'Choose from '+choices.join(','))
    return [...new Set(list)]
  }
  const scenes = select(v.scenes ?? 'R01,R03,R04,R05,R07,R09', Object.keys(shots))
  const passes = select(v.passes ?? 'final', modes)
  const times = v.times == null || v.times === 'auto' ? null : v.times.split(',').map(t => number(t,0,duration))
  const jet = v.jet ?? 'f22'
  ensure(['f22','su57'].includes(jet), 'Unknown jet')
  const replay = shotOptions(new URLSearchParams(v))
  const sky = v.sky == null ? null : replay.sky
  const lighting = v.lighting == null ? null : number(v.lighting,0,5)
  ensure(lighting===null||Number.isInteger(lighting),'Use an integer graphics stage')
  const size = /^(\d+)x(\d+)$/.exec(v.size ?? '1280x720')
  ensure(size, 'Expected --size WIDTHxHEIGHT')
  const viewport = {width:number(size[1],320,3840),height:number(size[2],180,2160)}
  const repeat = number(v.repeat ?? 1,1,10)
  const bench = number(v.bench ?? 0,0,15)
  const benchOnly = !!v['bench-only']
  ensure(Number.isInteger(repeat), 'Use a whole number of runs')
  ensure(!bench || bench >= .5, 'Use at least 0.5 s for --bench')
  ensure(!benchOnly || (bench && repeat === 1), 'Use --bench-only with --bench and no --repeat')
  const schedule = {}
  for (const scene of scenes) {
    // Quantize once so different spellings of the same tick share one still.
    const ticks = (times ?? [shots[scene].t]).map(toTick)
    schedule[scene] = benchOnly ? [0] : [...new Set(ticks)].sort((a,b) => a-b)
  }
  const out = path.resolve(v.out ?? 'results/qa-'+new Date().toISOString().replace(/[:.]/g,'-'))
  const baseline = v.baseline && fs.realpathSync(v.baseline)
  const settings = {jet, seed:replay.seed, sky, lighting, hud:v.hud ?? null, viewport, schedule, passes, repeat, bench, benchOnly,
    maxDiff:number(v['max-diff'] ?? 1,0,100), maxRegression:number(v['max-regression'] ?? 15,0,1000)}
  return {url, out, baseline, settings}
}

function checkSnapshot(s, expected) {
  for (const [key,value] of Object.entries(expected)) {
    ensure(s?.[key] === value, `Expected ${key}=${value}, got ${s?.[key]}`)
  }
  ensure(Array.isArray(s.events) && s.camera && s.state &&
    ['east','south','speed','altitude','heading','pitch','bank'].every(k=>Number.isFinite(s.state[k])),
    'Missing events, camera or flight state')
  // A fresh snapshot and JSON read from disk must treat undefined and -0 alike.
  return JSON.parse(JSON.stringify(s, (key,value) => {
    ensure(typeof value !== 'number' || Number.isFinite(value), 'Non-finite data in '+key)
    return value
  }))
}

// Decode in a separate blank tab. No baseline image data goes to the game page.
async function pixels(decoder, a, b) {
  if (a.equals(b)) return {changedPct:0, meanAbs:0, peak:0}
  return decoder.evaluate(async encoded => {
    async function decode(png) {
      const image = new Image()
      image.src = 'data:image/png;base64,' + png
      await image.decode()
      const canvas = new OffscreenCanvas(image.width,image.height)
      const ctx = canvas.getContext('2d')
      ctx.drawImage(image,0,0)
      return ctx.getImageData(0,0,image.width,image.height)
    }
    const [a,b] = await Promise.all(encoded.map(decode))
    if (a.width !== b.width || a.height !== b.height) throw Error('Image dimensions differ')
    let changed = 0, peak = 0, total = 0
    for (let i = 0; i < a.data.length; i += 4) {
      const r = Math.abs(a.data[i] - b.data[i])
      const g = Math.abs(a.data[i+1] - b.data[i+1])
      const bDiff = Math.abs(a.data[i+2] - b.data[i+2])
      const d = Math.max(r,g,bDiff)
      peak = Math.max(peak,d)
      if (d > 12) changed++
      total += r + g + bDiff
    }
    const count = a.width * a.height
    return {changedPct:100*changed/count, meanAbs:total/(count*3), peak}
  }, [a,b].map(buf => buf.toString('base64')))
}

function compareState(a, b) {
  return ['events','state','camera'].filter(field => !same(a[field],b[field]))
}

async function compareFrame(decoder, png, snapshot, dir, previous, id, settings, issues) {
  const file = id+'.png'
  if (!previous || previous.file !== file || !fs.existsSync(path.join(dir,file))) {
    issues.push('Missing reference frame')
    return null
  }
  const {scene,tick,jet,pass,sky,seed} = snapshot
  checkSnapshot(previous.snapshot, {scene,tick,jet,pass,sky,seed})
  const changed = compareState(snapshot,previous.snapshot)
  if (changed.length) issues.push('Changed '+changed.join(', '))
  const diff = await pixels(decoder,png,fs.readFileSync(path.join(dir,file)))
  if (diff.changedPct > settings.maxDiff) issues.push(`Pixel Δ ${diff.changedPct.toFixed(3)}% > ${settings.maxDiff}%`)
  return {...diff,changed}
}

function compareBench(stats, reference, settings, issues) {
  const timings = ['p50Ms','p95Ms','p99Ms']
  for (const key of [...timings,'frames','fps','hitches']) {
    ensure(Number.isFinite(stats?.[key]) && (key === 'hitches' ? stats[key] >= 0 : stats[key] > 0),
      'Invalid benchmark field '+key)
  }
  ensure(stats.p50Ms <= stats.p95Ms && stats.p95Ms <= stats.p99Ms, 'Invalid frame time distribution')
  if (!reference) return null
  const deltas = {}
  for (const key of timings) {
    const before = reference.stats?.[key]
    if (!Number.isFinite(before) || before <= 0) {
      issues.push('Missing baseline '+key)
      continue
    }
    const ms = stats[key] - before
    const pct = 100*ms/before
    deltas[key] = {before,ms,pct}
    if (ms > 1 && pct > settings.maxRegression) issues.push(`${key} +${pct.toFixed(1)}%`)
  }
  return deltas
}

async function capture(browser, options, result, previous) {
  const {url, out, baseline, settings} = options
  const {schedule,passes,jet,hud,viewport,bench,benchOnly,repeat} = settings
  const decoder = (previous || repeat > 1) && !benchOnly ? await browser.newPage() : null
  const page = await browser.newPage({viewport,deviceScaleFactor:1,locale:'en-US'})
  page.setDefaultTimeout(60000)
  let current = ''
  const fail = message => result.errors.push(current+' '+message)
  page.on('pageerror', error => fail(error.message.slice(0,200)))
  page.on('crash', () => fail('Browser tab crashed'))
  page.on('console', msg => {
    if (result.errors.length < 30 && (msg.type() === 'error' ||
      /GPUValidationError|invalid (bind group|command buffer)|error while parsing WGSL/i.test(msg.text()))) fail(msg.text().slice(0,200))
  })
  const ready = () => page.waitForFunction(() => {
    if (window.__qaError) throw new Error(window.__qaError)
    return window.__frameReady === true && document.getElementById('load')?.hidden && !!window.rainlineQA
  },null,{timeout:95000})
  const seek = tick => page.evaluate(t => window.rainlineQA.seek(t), tick/fps)
  const setPass = pass => page.evaluate(p => window.rainlineQA.setPass(p), pass)
  const snapshot = () => page.evaluate(() => window.rainlineQA.snapshot())
  result.browser = browser.version()
  for (const [scene, ticks] of Object.entries(schedule)) {
    const expected = {scene,jet,seed:settings.seed,sky:settings.sky ?? shots[scene].sky}
    for (let run=1; run<=repeat; run++) {
      current = `${scene} #${run}`
      console.log(current)
      const order = run % 2 ? ticks : [...ticks].reverse()
      const start = new URL(url)
      const params = {replay:scene, t:order[0]/fps, pass:benchOnly?'final':passes[0], jet, seed:settings.seed}
      if (settings.sky != null) params.sky = settings.sky
      if (settings.lighting != null) params.lighting = settings.lighting
      if (hud) params.hud = 1
      for (const [key,value] of Object.entries(params)) start.searchParams.set(key,value)
      const response = await page.goto(start.href, {waitUntil:'domcontentloaded'})
      ensure(response.ok() && new URL(page.url()).origin === url.origin, 'Replay navigation failed')
      await ready()
      const initial = checkSnapshot(await snapshot(), {...expected,pass:params.pass,tick:order[0]})
      const backend = initial.backend ?? await page.getAttribute('body','data-backend')
      result.backend ??= backend
      if (settings.lighting != null) ensure(initial.lighting === Math.min(settings.lighting,backend==='WebGL 2'?3:5),
        'Requested graphics stage not applied')
      ensure(result.backend === backend && (!previous || previous.backend === backend), 'Renderer backend changed')
      if (benchOnly) break
      for (const tick of order) {
        if (tick !== order[0]) await seek(tick)
        let first
        for (const pass of passes) {
          const id = `${scene}-${jet}-${String(tick).padStart(4,'0')}-${pass}`
          current = `${id} #${run}`
          if (passes.length > 1) await setPass(pass)
          await ready()
          const s = checkSnapshot(await snapshot(),{...expected,pass,tick})
          first ??= s
          const issues = []
          const drift = compareState(first,s)
          if (drift.length) issues.push('Pass altered '+drift.join(', '))
          const png = await page.screenshot({type:'png',scale:'css'})
          const after = checkSnapshot(await snapshot(),{...expected,pass,tick})
          if (compareState(s,after).length) issues.push('Replay moved during capture')
          if (run === 1) {
            const file = id+'.png'
            fs.writeFileSync(path.join(out,file),png,{flag:'wx'})
            const frame = result.frames[id] = {file,snapshot:s,issues,repeats:[]}
            if (previous) frame.delta = await compareFrame(decoder,png,s,baseline,previous.frames[id],id,settings,issues)
          } else {
            const frame = result.frames[id]
            const delta = await compareFrame(decoder,png,s,out,frame,id,settings,issues)
            frame.repeats.push({run,delta,issues})
          }
          issues.forEach(fail)
        }
      }
    }
    if (bench) {
      current = `${scene} benchmark`
      if (!benchOnly) {
        await setPass('final')
        await seek(0)
        await ready()
      }
      checkSnapshot(await snapshot(), {...expected,pass:'final',tick:0})
      const stats = await page.evaluate(s => window.rainlineQA.benchmark(s), bench)
      const issues = []
      const reference = previous && (previous.benchmarks[scene] ?? {})
      const delta = compareBench(stats,reference,settings,issues)
      result.benchmarks[scene] = {stats,delta,issues}
      issues.forEach(fail)
      console.log(`${scene} ${stats.frames} frames · ${stats.fps} fps · p95 ${stats.p95Ms} ms`)
    }
  }
}

async function main() {
  const opts = options()
  if (!opts) return console.log(help)
  const {out,baseline,settings} = opts
  let previous
  if (baseline) {
    previous = JSON.parse(fs.readFileSync(path.join(baseline,'results.json'),'utf8'))
    ensure(previous.version === 1 && previous.ok && previous.frames && previous.benchmarks,
      'Use a complete passing reference run')
    for (const key of ['jet','seed','sky','hud','viewport',...(settings.bench ? ['bench'] : [])]) {
      ensure(same(previous.settings[key],settings[key]), 'Baseline setting differs: '+key)
    }
  }
  const {chromium} = require('./chrome.cjs')
  fs.mkdirSync(out,{recursive:true})
  ensure(!fs.readdirSync(out).length, 'Output directory must be empty')
  const result = {version:1, created:new Date().toISOString(), settings,
    compared:!!baseline, frames:{}, benchmarks:{}, errors:[], ok:false}
  let browser
  try {
    browser = await chromium.launch({
      ...(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {channel:'chrome'}),
      headless:true, args:['--mute-audio','--disable-background-networking','--disable-component-update']
    })
    await capture(browser,opts,result,previous)
  } catch (error) {
    result.errors.push(error.message.split('\n')[0])
  } finally {
    await browser?.close()
  }
  result.ok = !result.errors.length
  fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(result,null,2)+'\n')
  const reference = baseline && path.relative(fs.realpathSync(out),baseline)
  fs.writeFileSync(path.join(out,'index.html'),report(result,reference))
  console.log(result.ok ? 'PASS' : 'FAIL',Object.keys(result.frames).length,'stills',path.join(out,'index.html'))
  if (!result.ok) {
    console.error(result.errors.slice(0,10).join('\n'))
    process.exitCode = 1
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 2 })
