import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {appendFileSync, copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, rmSync, writeFileSync} from 'node:fs'
import {cpus, release, tmpdir} from 'node:os'
import {dirname, join, resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {cases} from './cases.mjs'
import {verify} from './verify.mjs'

const engines = ['kjdraw','cavalier','cavalier-local']
const tracks = ['A','B']
const warmup = 6, repeats = 21
const digest = data => createHash('sha256').update(data).digest('hex')
const source = join(import.meta.dirname,'../../../runtime/kjcore-rs')
const here = import.meta.dirname
const crate = 'crates/kjcontour-wasm'
const sha = path => digest(readFileSync(path))

function buildAndRun(input) {
  const cwd = mkdtempSync(join(tmpdir(),'kjdraw-native-'))
  try {
    // Copy workspace manifests and Cargo.lock. Compile the unmodified
    // production module tree with a sibling binary root in the private copy.
    for (const file of ['Cargo.toml','Cargo.lock']) copyFileSync(join(source,file),join(cwd,file))
    cpSync(join(source,'crates'),join(cwd,'crates'),{recursive:true,
      filter:(file) => !/[\\/](target|\.git)$/.test(file)})
    const files = ['Cargo.toml','Cargo.lock',crate+'/Cargo.toml',...readdirSync(join(cwd,crate,'src'),
      {recursive:true}).filter(f=>f.endsWith('.rs')).sort().map(f=>crate+'/src/'+f.replaceAll('\\','/'))]
    const hashes = Object.fromEntries(files.map(file=>[file,sha(join(cwd,file))]))
    const manifest = readFileSync(join(cwd,crate,'Cargo.toml'),'utf8')
    if (!/^cavalier_contours\s*=\s*"=0\.9\.0"\s*$/m.test(manifest)) throw Error('Review native adapter after CavalierContours version change')
    const root = join(cwd,crate,'src')
    copyFileSync(join(root,'lib.rs'),join(root,'main.rs'))
    copyFileSync(join(here,'native.rs'),join(root,'native.rs'))
    appendFileSync(join(root,'main.rs'),'\nmod native;\nfn main() { native::run() }\n')
    appendFileSync(join(cwd,crate,'Cargo.toml'),'\n[[bin]]\nname = "planar-native"\npath = "src/main.rs"\n')
    const target = join(cwd,'target')
    const cmd = ['build','--release','--locked','--offline','-p','kjcontour-wasm','--bin','planar-native']
    const env = {...process.env,CARGO_TARGET_DIR:target}
    const info = tool=>execFileSync(tool,['-Vv'],{cwd,env,encoding:'utf8'}).trim()
    const rust = info('rustc'), cargo = info('cargo')
    execFileSync('cargo',cmd,{cwd,env,stdio:['ignore','inherit','inherit']})
    const binary = join(target,'release','planar-native'+(process.platform==='win32'?'.exe':''))
    const raw = execFileSync(binary,[],{cwd,env,input,encoding:'utf8',timeout:120000,maxBuffer:64*1024*1024})
    return {records:JSON.parse(raw),build:{rust,cargo,command:'cargo '+cmd.join(' '),cavalierContours:'0.9.0',
      executableSha256:sha(binary),sourceSha256:hashes,adapterSha256:sha(join(root,'native.rs'))}}
  } finally {
    rmSync(cwd,{recursive:true,force:true,maxRetries:3})
  }
}

function latency(nanos) {
  const sorted = [...nanos].sort((a,b)=>a-b)
  const percentile = p=>sorted.length ? sorted[Math.ceil(sorted.length*p)-1]/1000 : null
  return {n:sorted.length,medianUs:percentile(.5),p95Us:percentile(.95)}
}

const passed = row=>row.status==='verified_checked' && !row.canonicalFailures.length
function timing(rows) {
  return {caseMedians:latency(rows.map(row=>row.medianNs)),calls:latency(rows.flatMap(row=>row.nanos))}
}

export function summarize(reports) {
  if (reports.length!==engines.length || reports.some((r,i)=>r.engine!==engines[i])) throw Error('Missing or reordered engine report')
  const paired = {}
  for (const track of tracks) {
    const byEngine = reports.map(report=>report.rows.filter(row=>row.track===track))
    const idsInTrack = new Set(byEngine[0].map(row=>row.id))
    if (!idsInTrack.size || byEngine.some(rows=>rows.length!==idsInTrack.size ||
      new Set(rows.map(row=>row.id)).size!==idsInTrack.size || rows.some(row=>!idsInTrack.has(row.id)))) {
      throw Error('Missing or duplicate fixture ID on track '+track)
    }
    const accepted = byEngine.map(rows=>new Set(rows.filter(passed).map(row=>row.id)))
    const ids = [...accepted[0]].filter(id=>accepted.every(set=>set.has(id)))
    const common = new Set(ids)
    const timings = {}
    reports.forEach(({engine,tracks},index)=>{
      const rows = byEngine[index]
      const checked = rows.filter(passed)
      const count = name=>rows.filter(row=>row.status===name).length
      tracks[track] = {n:rows.length,checked:checked.length,wrong:count('silent_wrong'),
        refused:count('refused'),unverified:count('unverified'),
        canonicalFailures:rows.filter(row=>row.canonicalFailures?.length).length,checkedTiming:timing(checked)}
      timings[engine] = timing(rows.filter(row=>common.has(row.id)))
    })
    paired[track] = {n:ids.length,ids,timings}
  }
  return paired
}

function score(fixtures, records) {
  if (records.length!==fixtures.length*engines.length) throw Error('Incomplete benchmark output')
  const reports = engines.map((engine,k)=>({engine,tracks:{},rows:fixtures.map((fixture,index)=>{
    const {id,engine:name,answer,nanos} = records[index*engines.length+k]
    if (name!==engine || fixture.request.id!==id || nanos.length!==repeats ||
      !nanos.every(t=>Number.isSafeInteger(t) && t>=0)) throw Error('Invalid benchmark output')
    let result
    if (typeof answer.Err==='string') {
      result = {id,ok:false,reason:answer.Err}
    } else {
      const {contours} = answer.Ok
      const holes = contours.filter(c=>c.hole).length
      result = {id,ok:true,...answer.Ok,holes,exteriors:contours.length-holes}
    }
    const assessment = verify(fixture,result,{canonical:engine==='kjdraw'})
    return {id,track:fixture.shape==='disk'?'B':'A',operation:fixture.request.operation,
      ...assessment,nanos,medianNs:[...nanos].sort((a,b)=>a-b)[Math.floor(repeats/2)],
      ...(!passed(assessment)?{request:fixture.request,result}:{})}
  })}))
  return {reports,paired:summarize(reports),ok:reports[0].rows.every(passed)}
}

function run(file) {
  const fixtures = [...cases()]
  const requests = fixtures.map(f=>f.request)
  const input = JSON.stringify({warmup,repeats,cases:requests.map(({id,...request})=>[id,request])})
  const scripts = ['cases.mjs','verify.mjs','coverage.mjs','native.mjs']
  const hashes = ()=>Object.fromEntries(scripts.map(f=>[f,sha(join(here,f))]))
  const scriptsSha256 = hashes()
  const {records,build} = buildAndRun(input)
  for (const [path,hash] of Object.entries(build.sourceSha256)) {
    if (sha(join(source,path))!==hash) throw Error('Rust sources changed during execution')
  }
  if (sha(join(here,'native.rs'))!==build.adapterSha256) throw Error('Rust adapter changed during execution')
  const scores = score(fixtures,records)
  if (JSON.stringify(hashes())!==JSON.stringify(scriptsSha256)) throw Error('Benchmark scripts changed during execution')
  const report = {schema:'kjdraw.geometry.native.v1',timestamp:new Date().toISOString(),
    platform:process.platform,osRelease:release(),cpu:cpus()[0]?.model,arch:process.arch,node:process.version,
    fixturesSha256:digest(requests.map(r=>JSON.stringify(r)).join('\n')+'\n'),build,scriptsSha256,
    protocol:{warmup,repeats,timer:'std::time::Instant',order:'rotating engine order per case and round',
      boundary:'owned Request to ResultGeometry, including world rings and area',
      excluded:['request cloning','JSON','transport','external verifier','returned result destruction'],
      paired:'same case IDs passing all three engines, KJDraw also requires canonical output',
      quantiles:'nearest rank across per-case medians and separately across individual calls'},
    ...scores}
  if (file) {
    mkdirSync(dirname(resolve(file)),{recursive:true})
    writeFileSync(file,JSON.stringify(report,null,2)+'\n',{flag:'wx'})
    console.table(tracks.flatMap(track=>scores.reports.map(({engine,tracks})=>({
      track,engine,checked:tracks[track].checked,wrong:tracks[track].wrong,refused:tracks[track].refused,
      ...scores.paired[track].timings[engine].caseMedians}))))
  } else process.stdout.write(JSON.stringify(report)+'\n')
  if (!scores.ok) process.exitCode=1
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  if (process.argv.length>3) throw Error('Usage: node native.mjs [report.json]')
  run(process.argv[2])
}
