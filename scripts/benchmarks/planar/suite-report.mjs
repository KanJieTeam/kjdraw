// Static HTML. No script, remote resources or file-system paths.
const esc = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
const fmt = n => !Number.isFinite(n) ? '—' : n!==0 && Math.abs(n)<0.01 ?
  n.toExponential(2) : n.toLocaleString('en-US',{maximumFractionDigits:3})
const median = numbers => numbers.toSorted((a,b)=>a-b)[Math.floor(numbers.length/2)]
const kb = bytes => fmt(bytes/1024)+' KiB'
const labels = {kjdraw:'KJDraw',current:'KJDraw',baseline:'Baseline',cgal:'CGAL',
  cavalier:'CavalierContours','cavalier-local':'CavalierContours · local',clipper2:'Clipper2'}
const name = id => labels[id]??id
const metric = (label,value) => `<div><span>${esc(label)}</span><b>${esc(value)}</b></div>`
const heading = (id,title) => `<h2 id="${id}"><i>${id}</i>${esc(title)}</h2>`

function table(head,rows) {
  const cells = (r,tag) => `<tr>${r.map(c=>`<${tag}>${esc(c)}</${tag}>`).join('')}</tr>`
  return `<div class="scroll" tabindex="0"><table><thead>${cells(head,'th')}</thead>
    <tbody>${rows.map(r=>cells(r,'td')).join('')}</tbody></table></div>`
}
function track(index,key,title,description) {
  const records = index.primary.reports.filter(r=>r.tracks[key])
  const data = records.map(({engine,tracks})=>{
    const t = tracks[key]
    const ratio = t.silentWrongRate===null || t.unverified===t.n ? '—' : fmt(100*t.silentWrongRate)+'%'
    return [name(engine),fmt(t.checked)+' / '+fmt(t.n),fmt(t.refused),fmt(t.wrong),
      fmt(t.unverified),fmt(t.canonicalFailures),ratio,fmt(t.maxBoundarySampleError),fmt(t.medianUs),fmt(t.p95Us)]
  })
  const extra = index.primary.reports.filter(r=>r.tracks[key+'-chords']).map(r=>{
    const t = r.tracks[key+'-chords']
    return `<p class="note">${esc(name(r.engine))} chord reference · ${t.n} requests,
      ${t.unverified} without curves for full boundary checks, ${t.wrong} detected failures,
      ${t.refused} refusals. Excluded from the native comparison.</p>`
  }).join('')
  return `<section>${heading(key,title)}<p>${description}</p>
    ${table(['Engine','Checked / n','Refused','Wrong','Unverified','Format','SWR','Peak Δ · m','Median µs','P95 µs'],data)}
    ${extra}
    ${key==='C' && records.some(r=>r.engine==='clipper2') ?
      '<p class="note">Clipper2 covers 108 polygon Booleans and 12 square offsets. The 36 disk Booleans use chords. The adapter skips the remaining 12 disk offsets.</p>' : ''}
    ${key==='A' && records.some(r=>r.engine==='cavalier') ?
      '<p class="note">The direct CavalierContours profile keeps zero-area retraced edges. The six shared-edge differences disappear with collapsed_area_eps set to 1e-14. Filled areas agree in both configurations.</p>' : ''}
    </section>`
}

function browser(data) {
  const rows = []
  for (const [i,t] of data.trials.entries()) {
    for (const load of t.warm) rows.push([`Page ${i+1} · ${load.name}`,fmt(t.cold.totalMs),
      fmt(t.cold.instantiateMs),fmt(load.samples)+' × '+fmt(load.batchSize),fmt(load.p50MsPerCall),
      fmt(load.p95MsPerCall),kb(t.highWaterLinearBytes)])
  }
  return `<section>${heading('D','Browser WASM')}<p>Chromium ${esc(data.browser)} · fresh pages over loopback.
    Cold time includes import and the first lens operation on each page. Warm percentiles are per-call batch averages.
    Memory covers WASM linear pages only.</p>
    <div class="metrics">${metric('Module',kb(data.wasmBytes))}${metric('Gzip · level 9',kb(data.wasmGzipBytes))}
    ${metric('Median cold',fmt(median(data.trials.map(t=>t.cold.totalMs)))+' ms')}
    ${metric('High water',kb(Math.max(...data.trials.map(t=>t.highWaterLinearBytes))))}</div>
    ${table(['Page · workload','Cold ms','Instantiate ms','Batches × calls','Warm p50 ms','Warm p95 ms','High water'],rows)}</section>`
}

function endurance(data,identities) {
  const rows = []
  for (const {center,rigid,dxf2018} of data.trials) {
    const origin = center.slice(0,2).map(fmt).join(' / ')
    for (const t of rigid) rows.push([origin,'Rotation',fmt(t.round),fmt(t.maxVertexMm),fmt(t.peakReturnMm),fmt(t.absAreaMm2),fmt(t.maxBulge)])
    const last = dxf2018.at(-1)
    rows.push([origin,'DXF 2018',fmt(last.round),fmt(last.maxVertexMm),fmt(Math.max(...dxf2018.map(r=>r.maxVertexMm))),
      fmt(last.absAreaMm2),fmt(last.maxBulge)])
  }
  const s = identities.summary
  return `<section>${heading('E','Continuous editing')}
    <p>Forward and inverse rotations of a rounded plate. The forward leg is checked independently. DXF trials save and reopen the previous round’s drawing.</p>
    ${table(['Center x / y · mm','Operation','Round','Vertex Δ · mm','Peak return · mm','Area Δ · mm²','Bulge Δ'],rows)}
    <h3>Geometry identities</h3>
    ${table(['Profile','Checked / n','Refused','Wrong','Errors','Operations','Peak Δ · mm','Peak Δ · mm²'],
      [['SDK',fmt(s.checked)+' / '+fmt(s.cases),fmt(s.refused),fmt(s.failed),fmt(s.errors),fmt(s.operations),
        fmt(s.maxLengthErrorMm),fmt(s.maxAreaErrorMm2)]])}
    <p class="note">Seed ${esc(identities.seed)}. Replay one case with <code>node identities.mjs --case &lt;id&gt;</code>.</p></section>`
}

function total(summary) {
  const rows = Object.values(summary)
  const sum = key => rows.reduce((a,r)=>a+r[key],0)
  return {checked:sum('checked'),refused:sum('refused'),wrong:sum('silent_wrong')}
}

function stress({reports,oracles}) {
  const rows = reports.flatMap(r=>Object.entries(r.summary).map(([kind,t])=>
    [name(r.name),kind,fmt(t.checked+t.refused+t.silent_wrong),fmt(t.checked),fmt(t.refused),fmt(t.silent_wrong)]))
  const comparisons = Object.entries(oracles).map(([k,r])=>`<p class="note">${esc(name(k==='geos'?'GEOS '+r.version:k))} ·
    ${fmt(r.total)} comparisons, ${fmt(r.mismatches.length)} primary disagreements.
    ${k==='geos'?`Convex erosions use half-plane clipping. Direct buffering differed on ${fmt(r.bufferDifferences.length)} cases.`:''}</p>`).join('')
  return `<section id="stress"><h2>Disk and offset stress</h2>
    <p>Independent challenge set. It includes unequal and tilted disks, submillimeter slivers, merging islands, narrow necks and square frames.</p>
    ${table(['Build','Family','Cases','Checked','Refused','Silent wrong'],rows)}
    ${comparisons||'<p class="note">Only analytic checks ran. Enable external adapters to cross-check the reference.</p>'}</section>`
}

function exceptions(rows) {
  const groups = new Map()
  for (const row of rows) {
    const label = [row.source,name(row.engine),row.verdict].join(' · ')
    if (!groups.has(label)) groups.set(label,[])
    groups.get(label).push(row)
  }
  return `<section id="review"><h2>Review and replay</h2>
    <p>${fmt(rows.length)} diagnostic rows across every build and reference. These include format differences and incomplete checks.
    A request can appear in more than one group. <a href="exceptions.jsonl">Open all replay records</a>.</p>
    ${[...groups.entries()].map(([label,items])=>`<details><summary>${esc(label)} <b>${items.length}</b></summary>
      <p>${items.map(r=>esc(r.id)).join(' · ')}</p>
      <pre>${esc(JSON.stringify(items[0],null,2))}</pre></details>`).join('')}
    <p class="note">Expand a group for its case IDs and first example. Each JSON line carries the original request or an identity seed and ID.</p></section>`
}

const style = `
*{box-sizing:border-box}html{scroll-padding-top:20px}body{margin:0;background:#f2f5f9;color:#14213b;font:15px/1.55 Arial,sans-serif}
main,header>div{max-width:1180px;width:94%;margin:auto}header{background:#0c1d35;color:white}header>div{position:relative;padding:28px 0 32px}
nav,.mast{display:flex;gap:18px;flex-wrap:wrap;align-items:center}nav{font-size:13px;margin-top:24px}
a{color:#154bb3;text-underline-offset:4px}nav a{color:#e4edff;text-decoration:none}nav a:hover{text-decoration:underline}
.mast{font-weight:bold;letter-spacing:.4px}.mast span{color:#b7c8e0;font-weight:normal}.mast strong{color:#b7ff77;font-size:12px;text-transform:uppercase;letter-spacing:1.6px}
.mast .warn{color:#ffbe73}svg{position:absolute;width:31%;right:0;top:10%;height:78%;opacity:.95}
h1{font-size:clamp(36px,5vw,64px);letter-spacing:-.05em;line-height:1.1;margin:26px 0 12px}
header p{color:#c0d0e9;margin:0;max-width:64%}h2,h3{line-height:1.2;margin:0 0 10px;letter-spacing:-.03em}h2{font-size:25px}h3{margin-top:24px}
i{font:700 16px/34px monospace;background:#132c50;color:#b9fc76;font-style:normal;display:inline-block;width:34px;text-align:center;border-radius:8px;margin-right:12px;vertical-align:3px}
main{padding:24px 0 46px}section{border:1px solid #dbe3ec;background:#fff;border-radius:16px;padding:clamp(16px,3vw,32px);margin-bottom:18px}
p{margin:10px 0 18px;color:#475c78;max-width:930px}.note{margin-top:14px;margin-bottom:0;font-size:13px}
.metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:18px 0}
.metrics div{padding:14px 18px;border-radius:10px;background:#edf4fd}.metrics span{display:block;color:#425e84;font-size:13px}
.metrics b{font-size:clamp(20px,2.1vw,29px);line-height:1.45;letter-spacing:-.03em}
.scroll{max-width:100%;overflow:auto;border:1px solid #dee6ef;border-radius:10px}
table{border-collapse:collapse;width:100%;font-size:13px;white-space:nowrap;font-variant-numeric:tabular-nums}
th,td{text-align:right;padding:12px 10px}th{background:#eaf0f8;color:#425474;font-size:12px}td{border-top:1px solid #e7edf4}
tr:nth-child(even){background:#f8fbff}th:first-child,td:first-child{text-align:left;padding-left:16px;font-weight:700}
td:last-child,th:last-child{padding-right:16px}summary{cursor:pointer;padding:10px 0}summary b{float:right;color:#194eac}
details{border-top:1px solid #dce4ed}pre,code{font:13px/1.55 monospace;overflow-wrap:anywhere}pre{background:#f3f6fb;padding:18px;overflow:auto;max-height:330px}
details p{overflow-wrap:anywhere}#review details p{font:12px/1.6 monospace}footer{font-size:13px;padding:6px 8px;color:#425474}
footer a{display:inline-block;margin:4px 14px 4px 0}
@media(max-width:800px){svg{display:none}header p{max-width:100%}.metrics{grid-template-columns:repeat(2,minmax(0,1fr))}nav{gap:12px}.mast{gap:10px}.metrics div{padding:12px}}
@media print{body,header,section{background:white;color:#111}header p,.mast span,.mast strong{color:#111}nav,svg{display:none}section,tr{break-inside:avoid}td,th{font-size:9px;padding:4px}section{padding:12px}}
`

// Illustration only. The tables carry the measurements.
const drawing = `<svg aria-hidden="true" viewBox="0 0 320 200" fill="none">
<defs><pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" stroke="#5775a4" opacity=".33"/></pattern></defs>
<rect width="320" height="200" fill="url(#grid)"/><path d="M10 100H310M160 8V192" stroke="#90a9d3" stroke-dasharray="6 6"/>
<g stroke="#6fafff" stroke-width="1.6"><circle cx="116" cy="100" r="76"/><circle cx="204" cy="100" r="76"/></g>
<path d="M160 38.032a76 76 0 0 1 0 123.936a76 76 0 0 1 0-123.936Z" fill="#bbff72" fill-opacity=".25" stroke="#bbff72" stroke-width="2"/>
<g fill="#bbff72"><circle cx="160" cy="38.032" r="4"/><circle cx="160" cy="161.968" r="4"/></g>
<path d="M108 100h16m-8-8v16m80-8h16m-8-8v16" stroke="#bbff72"/></svg>`

export function renderReport(index,issues) {
  const current = total(index.stress.reports.find(r=>r.name==='current').summary)
  const base = index.stress.reports.find(r=>r.name==='baseline')
  const prior = base && total(base.summary)
  const seq = index.identities.summary
  const primary = index.primary.reports.find(r=>r.engine==='kjdraw').tracks
  const count = current.checked+current.refused+current.wrong
  const target = index.baselineSdk ? `Baseline SDK ${esc(index.baselineSdk)} · <code>${esc(index.baselineWasmSha256)}</code>` : 'Baseline omitted'
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<title>KJDraw Geometry Bench</title><style>${style}</style></head><body>
<header><div><div class="mast">KJDraw <span>SDK ${esc(index.sdk)} · ${esc(index.wasmSha256.slice(0,8))}</span><strong class="${index.ok?'':'warn'}">${index.ok?'Run complete':'Review required'}</strong></div>
<h1>Geometry Bench</h1><p>Five tracks for the open-source CAD engine for the AI era.</p>
<nav><a href="#A">A · Lines</a><a href="#B">B · Arcs</a><a href="#C">C · Scale</a><a href="#D">D · Browser</a>
<a href="#E">E · Editing</a><a href="#stress">Stress</a><a href="#review">Review</a></nav>${drawing}</div></header>
<main><section><h2>Current build</h2><div class="metrics">
${metric('A + B · checked',fmt(primary.A.checked+primary.B.checked)+' / '+fmt(primary.A.n+primary.B.n))}
${metric('Stress · checked',fmt(current.checked)+' / '+fmt(count))}
${metric('Stress · silent wrong',fmt(current.wrong))}${metric('Stress · refused',fmt(current.refused))}</div>
${prior?`<p><b>Stress baseline · ${esc(index.baselineWasmSha256.slice(0,8))}</b> &nbsp; ${fmt(prior.checked)} checked, ${fmt(prior.wrong)} silent wrong, ${fmt(prior.refused)} refused.</p>`:''}
<p><b>Editing identities</b> &nbsp; ${fmt(seq.checked)} / ${fmt(seq.cases)} checked across ${fmt(seq.operations)} operations,
${fmt(seq.refused)} refused, ${fmt(seq.failed)} silent wrong, ${fmt(seq.errors)} errors. <a href="#E">See track E</a></p>
<details><summary>Reading the tables</summary>
<p>Track C repeats large-coordinate cases from A and B. Each score covers only its displayed inputs. A checked result passed finite tests of the returned geometry.</p>
<p>Silent wrong rate (SWR) divides detected geometry errors by returned results, including unverified ones. Format counts separate winding or pinch failures for KJDraw. A dash means unavailable.
Peak Δ is the largest measured boundary residual in metres. A and B compare area, ring counts and sampled boundaries in both directions.</p>
<p>Time columns describe each adapter. JS and WASM include marshalling, while native times omit JSON transport. Initialization may affect the first case. A speed ranking would require matching these costs.</p></details></section>
${track(index,'A','Straight contours','Square, diamond and nested polygon Booleans plus square offsets. The CGAL adapter runs Booleans only.')}
${track(index,'B','Native arcs','Disk union, intersection, subtraction and offset. Point contact allows equivalent ring representations in the semantic checks.')}
${track(index,'C','Large coordinates','A subset at coordinate magnitude 99,000,000 m. The smallest offset test radius is about one millimetre.')}
${browser(index.browser)}${endurance(index.endurance,index.identities)}${stress(index.stress)}${exceptions(issues)}
<section><h2>Reproduction</h2><p>Run <code>node scripts/benchmarks/planar/suite.mjs dist/geometry-bench</code> in the source checkout with Playwright Chromium.
Optional environment variables are <code>KJDRAW_BASELINE</code>, <code>KJDRAW_CGAL</code>, <code>KJDRAW_COMPARE</code>, <code>KJDRAW_GEOS_PYTHON</code> and <code>KJDRAW_CHROME_PATH</code>.
The build labels use package metadata. Compare WASM hashes to distinguish revisions.</p>
<p>${esc(index.created)} · Node ${esc(index.node)} · ${esc(index.platform)} / ${esc(index.arch)} · ABI ${esc(index.abi)} · ${esc(index.algorithm)} ${esc(index.algorithmVersion)}</p>
<p>WASM SHA-256 · <code>${esc(index.wasmSha256)}</code><br>${target}</p>
<p>${index.cgalBinarySha256?'CGAL adapter target 6.0.1. ':''}${index.compareBinarySha256?'Native adapter targets CavalierContours 0.9.0 and Clipper2 2.0.1. ':''}External versions refer to the documented adapter builds. The index records the supplied executable hashes.</p>
</section><footer><strong>Local evidence</strong><br><a href="index.json">index.json</a>${index.files.map(f=>`<a href="${esc(f.file)}">${esc(f.file)}</a>`).join('')}</footer>
</main></body></html>`
}
