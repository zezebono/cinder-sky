const escape = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replaceAll('"','&quot;')
const fmt = n => n.toFixed(2)
const {shots,hz} = require('../public/src/scenarios.js')
const criteria = [
  ['기체 및 환경의 사실성',25,'실루엣과 비례, 지형 크기, 날개와 동체의 접합부를 확인한다.'],
  ['조명과 재질',15,'광원과 그림자 방향, 캐노피 반사, 금속과 도장의 차이를 본다.'],
  ['움직임과 물리적 자연스러움',20,'재생하면서 관성, 회전축, 충돌 직후 궤적을 본다.'],
  ['VFX와 사운드',15,'잔상과 연기 위치를 본다. 소리의 거리감과 동기는 게임에서 듣는다.'],
  ['조작감과 전투 재미',15,'직접 비행해 입력 반응과 조준, 경고와 회피의 타이밍을 본다.'],
  ['성능 및 안정성',10,'같은 조건의 프레임 시간과 끊김 횟수, 오류와 재현성을 대조한다.']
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
    if (delta) differences.push(`이전 대비 변화 ${delta.changedPct.toFixed(3)}% · RGB 평균 절대차 ${fmt(delta.meanAbs)}/255`)
    const pct = repeats.filter(r=>r.delta).map(r=>r.delta.changedPct)
    if (pct.length) differences.push(`반복 시 최대 변화 ${Math.max(...pct).toFixed(3)}%`)
    const label = `${scene} · ${fmt(tick/hz)}초 · ${pass}${snapshot.hud?' · HUD':''}`
    const params = new URLSearchParams({studio:'',replay:scene,t:String(tick/hz),pass,jet:s.jet,
      sky:snapshot.sky,seed:s.seed,hud:Number(snapshot.hud??shots[scene].hud??false)})
    if (snapshot.lighting != null) params.set('lighting',snapshot.lighting)
    if (snapshot.backend==='WebGL 2') params.set('gpu','gl')
    const grade = snapshot.lighting == null ? '' : ' · G'+snapshot.lighting
    return `<article><h3>${scene} ${shots[scene].title} · ${fmt(tick/hz)}초 (${tick}틱) · ${pass} · 사건 ${events.length}건
      · <a href="https://rainline-jeju.rainline-lab.workers.dev/?${escape(params)}" target="_blank" rel="noopener noreferrer">공개 버전에서 보기${grade}</a></h3>
      ${delta&&ref?`<div class="compare" hidden><button type="button" aria-pressed="false">겹쳐 보기</button>
        <label hidden>이전 <input type="range" aria-label="${scene} 이전 화면 비율" min="0" max="100" value="50"> 현재</label></div>`:''}
      <div class="shots">${delta&&ref?shot(ref+'/'+file,'이전 '+label):''}${shot(file,'현재 '+label+grade)}</div>
      ${differences.length?`<p>${differences.join(' · ')}</p>`:''}
      ${notes.length?`<p class="bad">${escape(notes.join(' · '))}</p>`:''}</article>`
  }).join('')
  return `<!doctype html><html lang="ko"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cinder Sky 리플레이 검토</title>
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
<h1>Cinder Sky 리플레이 검토 · ${s.jet==='f22'?'F-22':'Su-57'} ·
<span class="${run.ok?'ok':'bad'}">자동 검사 ${run.ok?'통과':'실패'}</span></h1>
<p>${s.viewport.width} × ${s.viewport.height} · Chrome ${escape(run.browser??'—')} · ${escape(run.backend??'—')} ·
시드 ${s.seed} · 조명 ${s.sky??'장면별 기본값'} · HUD ${s.hud?'켜짐':'장면별 기본값'} · 정지 화면 ${Object.keys(frames).length}장 · ${s.repeat}회 실행 · <a href="results.json">상태와 사건 기록</a></p>
${errors.length?`<ul class="bad">${errors.map(x=>'<li>'+escape(x)+'</li>').join('')}</ul>`:''}
${run.compared||s.repeat>1?`<p>한 색상 채널이라도 12/255를 초과해 달라진 픽셀의 비율을 측정한다. 허용치는 ${s.maxDiff}%다.
사건 순서와 비행 상태, 카메라는 일치해야 한다.</p>`:''}
<details open><summary>독립 검토 항목 · 총 100점</summary>
<p>자동 검사는 점수를 매기지 않는다. 화면에서 확인한 근거만 기록하고, 직접 재생하거나 조작하지 못한 항목은 미평가로 남긴다.</p>
<ul>${criteria.map(([label,weight,text])=>`<li><b>${label} (${weight}점)</b> · ${text}</li>`).join('')}</ul></details>
${rows?`<section><h2>실시간 측정 · 최종 화면 · 장면당 ${s.bench}초</h2>
<p>브라우저가 프레임을 갱신하는 간격을 측정했다. 50 ms를 넘긴 프레임은 자동 비교 통과 여부와 별도로 확인한다.</p>
<table><tr><th>장면</th><th>프레임</th><th>FPS</th><th>p50 (ms)</th><th>p95 (ms)</th><th>p99 (ms)</th><th>50 ms 초과</th></tr>${rows}</table>
${run.compared?`<p>괄호는 이전 대비 증감률이다. 각 프레임 시간이 ${s.maxRegression}% 넘게 늘고 증가량이 1 ms를 초과하면 실패로 표시한다.</p>`:''}</section>`:''}
<main>${cards}</main>
<script>
for(const bar of document.querySelectorAll('.compare')){
  const photos=bar.nextElementSibling, button=bar.querySelector('button'), input=bar.querySelector('input')
  bar.hidden=false
  button.onclick=()=>{
    const active=photos.classList.toggle('wipe')
    button.setAttribute('aria-pressed',String(active))
    button.textContent=active?'나란히 보기':'겹쳐 보기'
    input.parentNode.hidden=!active
  }
  input.oninput=()=>photos.style.setProperty('--split',input.value+'%')
}
</script></html>\n`
}
module.exports = {report}
