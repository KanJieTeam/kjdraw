import {spawnSync} from 'node:child_process'
import {writeFileSync,readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {cases} from './cases.mjs'
import {verify} from './verify.mjs'
import {runContourWasm} from '../../../packages/kjdraw-sdk/src/geometry/contour-wasm.js'

const fixtures = [...cases()]
const reports = []
function score(engine, batch, results, options={}) {
  if (batch.length!==results.length) throw Error('Incomplete output from '+engine)
  const rows = batch.map((f,i) => {
    const control = engine==='clipper2' && f.shape==='disk'
    return {id:f.request.id,track:(f.shape==='disk'?'B':'A')+(control?'-chords':''),
      large:f.origin>=1e7,operation:f.request.operation,micros:results[i].micros,
      ...verify(f,results[i],{...options,chord:control})}
  })
  const tracks = {}
  for (const track of ['A','B','B-chords','C','C-chords']) {
    const data = rows.filter(r=>track.startsWith('C')?r.large && r.track.endsWith('chords')===track.endsWith('chords'):r.track===track)
    if (!data.length) continue
    const count = status => data.filter(r=>r.status===status).length
    const refused = count('refused'), wrong = count('silent_wrong'), success = data.length-refused
    const times = data.map(r=>r.micros).filter(Number.isFinite).sort((a,b)=>a-b)
    const errors = data.map(r=>r.maxObservedError).filter(Number.isFinite)
    tracks[track] = {n:data.length,checked:count('verified_checked'),refused,wrong,unverified:count('unverified'),
      canonicalFailures:options.canonical?data.filter(r=>r.canonicalFailures?.length).length:null,
      silentWrongRate:success?wrong/success:null,medianUs:times[Math.floor(times.length/2)],
      p95Us:times[Math.ceil(.95*times.length)-1],maxBoundarySampleError:errors.length?Math.max(...errors):null}
  }
  reports.push({engine,tracks,rows})
  console.log(engine)
  console.table(tracks)
}
const baseline = process.env.KJDRAW_BASELINE
if (baseline) {
  const {pathToFileURL} = await import('node:url')
  const {resolve} = await import('node:path')
  const old = await import(pathToFileURL(resolve(baseline,'packages/kjdraw-sdk/src/geometry/contour-wasm.js')).href)
  await measure('baseline',old.runContourWasm)
}
await measure('kjdraw',runContourWasm)
async function measure(engine,run) {
  const native = []
  for (const {request:{id,...request}} of fixtures) {
    const start = performance.now()
    try {
      const {contours,area,validation} = await run(request)
      const holes = contours.filter(c=>c.hole).length
      native.push({id,ok:true,area,contours,validation,exteriors:contours.length-holes,holes})
    } catch (error) {
      if (!error.message.startsWith('Contour operation refused:')) throw error
      native.push({id,ok:false,reason:error.message,diagnostic:error.details})
    }
    native.at(-1).micros = (performance.now()-start)*1000
  }
  score(engine, fixtures,native,{canonical:true})
}

function external(path,args,batch) {
  const input = batch.map(f=>JSON.stringify(f.request)).join('\n')+'\n'
  const run = spawnSync(path,args,{input,encoding:'utf8',timeout:120000,maxBuffer:128*1024*1024})
  if (run.error || run.status!==0) throw run.error??Error(run.stderr)
  score(args[0]??'cgal',batch,run.stdout.trim().split(/\r?\n/).map(line=>JSON.parse(line)))
}
if (process.env.KJDRAW_CGAL) external(process.env.KJDRAW_CGAL,[],fixtures.filter(f=>f.request.operation!=='offset'))
if (process.env.KJDRAW_COMPARE) {
  for (const engine of ['cavalier','cavalier-local','clipper2']) {
    external(process.env.KJDRAW_COMPARE,[engine],fixtures.filter(f=>!(engine==='clipper2' && f.shape==='disk' && f.request.operation==='offset')))
  }
}
if (process.argv[2]) writeFileSync(process.argv[2],JSON.stringify({version:'0.1',node:process.version,platform:process.platform,arch:process.arch,
  wasmSha256:createHash('sha256').update(readFileSync(new URL('../../../packages/kjdraw-sdk/src/assets/kjcontour.wasm',import.meta.url))).digest('hex'),
  fixturesSha256:createHash('sha256').update(fixtures.map(f=>JSON.stringify(f.request)).join('\n')+'\n').digest('hex'),reports},null,2)+'\n')
if (reports.find(r=>r.engine==='kjdraw').rows.some(r=>r.status!=='verified_checked' || r.canonicalFailures.length)) process.exitCode=1
