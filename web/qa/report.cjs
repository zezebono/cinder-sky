const escape = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replaceAll('"','&quot;')
const fmt = n => n.toFixed(2)
const {shots,hz} = require('../public/src/scenarios.js')
const criteria = [
  ['Aircraft and environment',25,'Check the silhouette, proportions, terrain scale and wing roots.'],
  ['Lighting and materials',15,'Check shadow direction, canopy reflections and the contrast between exposed metal and paint.'],
  ['Motion and physics',20,'Watch inertia, rotation axes and trajectories immediately after impact.'],
  ['Effects and sound',15,'Look for ghosting and misplaced smoke. Listen in flight to check distance and timing.'],
  ['Handling and combat',15,'Fly the scene to check input response, aim, warning cues and evasion timing.'],
  ['Performance and stability',10,'Compare frame times, hitches, errors and repeatability under the same conditions.']
]

function report(run, baseline) {
  const {settings:s,frames,benchmarks,errors} = run
  const ref = baseline && baseline.split(require('node:path').sep).map(encodeURIComponent).join('/')
  const rows = Object.entries(benchmarks).map(([scene,{stats,delta,issues}]) => {
    const cells = ['p50Ms','p95Ms','p99Ms'].map(k => {
      const prev = delta?.[k]
      return `<td>${fmt(stats[k])}${prev?` <small>(${prev.pct>=0?'+':''}${fmt(prev.pct)}%)</small>`:''}</td>`
    }).join('')
    return `<tr class="${issues.length?'bad':''}"><th>${scene}</th><td>${stats.frames}</td>
      <td>${fmt(stats.fps)}</td>${cells}<td>${stats.hitches}</td></tr>`
  }).join('')
  function shot(src,caption) {
    return `<figure><a href="${src}"><img loading="lazy" width="${s.viewport.width}" height="${s.viewport.height}"
      src="${src}" alt="${caption}"></a><figcaption>${caption}</figcaption></figure>`
  }
  const cards = Object.values(frames).map(({file,snapshot,issues,delta,repeats}) => {
    const {scene,tick,pass,events} = snapshot
    const notes = [...issues, ...repeats.flatMap(r=>r.issues)]
    const differences = []
    if (delta) differences.push(`${delta.changedPct.toFixed(3)}% of pixels changed · Mean absolute RGB difference ${fmt(delta.meanAbs)}/255`)
    const pct = repeats.filter(r=>r.delta).map(r=>r.delta.changedPct)
    if (pct.length) differences.push(`Largest change across repeats ${Math.max(...pct).toFixed(3)}%`)
    const label = `${scene} · ${fmt(tick/hz)} s · ${pass}${snapshot.hud?' · HUD':''}`
    const params = new URLSearchParams({studio:'',replay:scene,t:String(tick/hz),pass,jet:s.jet,
      sky:snapshot.sky,seed:s.seed,hud:Number(snapshot.hud??shots[scene].hud??false)})
    if (snapshot.lighting != null) params.set('lighting',snapshot.lighting)
    if (snapshot.backend==='WebGL 2') params.set('gpu','gl')
    const grade = snapshot.lighting == null ? '' : ' · G'+snapshot.lighting
    return `<article><h3>${scene} ${shots[scene].title} · ${fmt(tick/hz)} s (tick ${tick}) · ${pass} · ${events.length} ${events.length===1?'event':'events'}
      · <a href="https://rainline-jeju.rainline-lab.workers.dev/?${escape(params)}" target="_blank" rel="noopener noreferrer">Open in hosted studio${grade}</a></h3>
      ${delta&&ref?`<div class="compare" hidden><button type="button" aria-pressed="false">Overlay</button>
        <label hidden>Baseline <input type="range" aria-label="${scene} baseline image share" min="0" max="100" value="50"> Current</label></div>`:''}
      <div class="shots">${delta&&ref?shot(ref+'/'+file,'Baseline '+label):''}${shot(file,'Current '+label+grade)}</div>
      ${differences.length?`<p>${differences.join(' · ')}</p>`:''}
      ${notes.length?`<p class="bad">${escape(notes.join(' · '))}</p>`:''}</article>`
  }).join('')
  return `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cinder Sky replay review</title>
<style>
*{box-sizing:border-box}body{margin:auto;background:#0c151f;color:#e5edf5;font:15px/1.55 system-ui;padding:2vw;max-width:1800px}
h1,h2,h3,p{margin:.55em 0}h1{font-size:1.5rem}h2{font-size:1.1rem}h3{font-size:.98rem}
a,.ok{color:#8ee4d2}.bad{color:#ffae97}small,figcaption,p{color:#acc0d0}small{white-space:nowrap}
details,article,section{border-top:1px solid #344759;margin:16px 0;padding-top:8px}
summary{cursor:pointer;font-weight:bold}ul{padding-left:1.3em}li{margin:.3em 0}
main{display:grid;gap:0 16px;grid-template-columns:${ref?'1fr':'repeat(auto-fit,minmax(min(100%,560px),1fr))'}}
.shots{display:flex;gap:10px}figure{flex:1;margin:0;min-width:0}img{display:block;width:100%;height:auto}
.compare{margin:8px 0}.compare button{background:#22344a;border:1px solid #445c77;color:inherit;padding:6px 12px;border-radius:6px;cursor:pointer}
.compare label{padding-left:1em}.compare input{accent-color:#8ee4d2;vertical-align:middle;width:min(42vw,480px)}
.shots.wipe{display:grid;position:relative;max-width:${s.viewport.width}px;--split:50%}
.wipe figure{grid-area:1/1;margin:0}.wipe figcaption{display:none}
.wipe figure:first-child{z-index:1;clip-path:inset(0 calc(100% - var(--split)) 0 0)}
.wipe:after{content:"";position:absolute;top:0;bottom:0;left:var(--split);width:1px;background:#8ee4d2;z-index:2;pointer-events:none}
figcaption{font-size:13px}section{overflow:auto}table{border-collapse:collapse;text-align:right}
th,td{padding:5px 12px;border-bottom:1px solid #27394a;white-space:nowrap}
@media(max-width:700px){.shots{display:block}figure{margin-bottom:8px}}
</style>
<h1>Cinder Sky replay review · ${s.jet==='f22'?'F-22':'Su-57'} ·
<span class="${run.ok?'ok':'bad'}">Automated checks ${run.ok?'passed':'failed'}</span></h1>
<p>${s.viewport.width} × ${s.viewport.height} · Chrome ${escape(run.browser??'—')} · ${escape(run.backend??'—')} ·
Seed ${s.seed} · Sky ${s.sky??'scene default'} · HUD ${s.hud?'on':'scene default'} · Stills ${Object.keys(frames).length} · Runs ${s.repeat} · <a href="results.json">State and event log</a></p>
${errors.length?`<ul class="bad">${errors.map(x=>'<li>'+escape(x)+'</li>').join('')}</ul>`:''}
${run.compared||s.repeat>1?`<p>A pixel counts as changed if any color channel differs by more than 12/255. Up to ${s.maxDiff}% of pixels may change.
Event order, flight state and camera must match.</p>`:''}
<details open><summary>Manual review · 100 points</summary>
<p>Reviewers assign each score based on direct observations. Leave any untested criteria unscored.</p>
<ul>${criteria.map(([label,weight,text])=>`<li><b>${label} (${weight} points)</b> · ${text}</li>`).join('')}</ul></details>
${rows?`<section><h2>Live benchmark · Final pass · ${s.bench} s per scene</h2>
<p>Frame times measure the interval between browser updates. Review frames over 50 ms even if the checks passed.</p>
<table><tr><th>Scene</th><th>Frames</th><th>FPS</th><th>p50 (ms)</th><th>p95 (ms)</th><th>p99 (ms)</th><th>Over 50 ms</th></tr>${rows}</table>
${run.compared?`<p>Percentages in parentheses show changes from the baseline. A scene fails if any frame time percentile increases by both more than ${s.maxRegression}% and more than 1 ms.</p>`:''}</section>`:''}
<main>${cards}</main>
<script>
for(const bar of document.querySelectorAll('.compare')){
  const photos=bar.nextElementSibling, button=bar.querySelector('button'), input=bar.querySelector('input')
  bar.hidden=false
  button.onclick=()=>{
    const active=photos.classList.toggle('wipe')
    button.setAttribute('aria-pressed',String(active))
    button.textContent=active?'Side by side':'Overlay'
    input.parentNode.hidden=!active
  }
  input.oninput=()=>photos.style.setProperty('--split',input.value+'%')
}
</script></html>\n`
}
module.exports = {report}
