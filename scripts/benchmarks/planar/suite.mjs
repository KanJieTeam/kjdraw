// Offline Geometry Bench entry point. The drivers keep their own exit gates.
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'
import {promisify} from 'node:util'
import {cases} from './cases.mjs'
import {diskCases,offsetCases} from './stress.mjs'
import {renderReport} from './suite-report.mjs'

const here = fileURLToPath(new URL('.',import.meta.url))
const sdk = fileURLToPath(new URL('../../../packages/kjdraw-sdk/',import.meta.url))
const run = promisify(execFile)
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const body = value => JSON.stringify(value,null,2)+'\n'
const lines = rows => rows.map(row=>JSON.stringify(row)+'\n').join('')
const readJSON = async file => JSON.parse(await readFile(file,'utf8'))
const fixturesHash = fixtures => digest(lines(fixtures.map(f=>f.request)))

async function identity() {
  const [pkg,provenance,wasm] = await Promise.all([
    readJSON(join(sdk,'package.json')),
    readJSON(join(sdk,'src/assets/kjcontour.provenance.json')),
    readFile(join(sdk,'src/assets/kjcontour.wasm')),
  ])
  const sha256 = digest(wasm)
  assert.equal(sha256,provenance.sha256,'WASM does not match provenance')
  const metadata = {sdk:pkg.version,wasmSha256:sha256,abi:provenance.abiVersion,
    algorithm:provenance.algorithm.name,algorithmVersion:provenance.algorithm.version}
  metadata.planarSdkSha256 = digest(await readFile(join(sdk,'src/planar-contours.js')))
  metadata.algebraicBoundarySha256 = digest(await readFile(join(sdk,'src/geometry/algebraic-boundary.js')))
  metadata.arcAngleUnitsSha256 = digest(await readFile(join(sdk,'src/geometry/arc-angle-units.js')))
  metadata.angularCutsSha256 = digest(await readFile(join(sdk,'src/geometry/angular-cuts.js')))
  metadata.angularIntervalSha256 = digest(await readFile(join(sdk,'src/geometry/angular-interval.js')))
  metadata.arcCertificateSha256 = digest(await readFile(join(sdk,'src/geometry/arc-certificate.js')))
  metadata.certificateSha256 = digest(await readFile(join(sdk,'src/geometry/planar-certificate.js')))
  metadata.diskValidatorSha256 = digest(await readFile(join(sdk,'src/geometry/disk-validation.js')))
  metadata.bridgeSha256 = digest(await readFile(join(sdk,'src/geometry/contour-wasm.js')))
  if (process.env.KJDRAW_BASELINE) {
    const old = join(process.env.KJDRAW_BASELINE,'packages/kjdraw-sdk')
    metadata.baselineSdk = (await readJSON(join(old,'package.json'))).version
    metadata.baselineWasmSha256 = digest(await readFile(join(old,'src/assets/kjcontour.wasm')))
  }
  for (const [name,exe] of [['cgal',process.env.KJDRAW_CGAL],['compare',process.env.KJDRAW_COMPARE]]) {
    if (exe) metadata[name+'BinarySha256'] = digest(await readFile(exe))
  }
  return metadata
}

// Temporary files, child stdout and stderr stay out of the published directory.
// A failed geometry gate still has a valid report. A broken runner never earns a score.
async function driver(script,temp,output) {
  const args = [join(here,script)]
  if (output) args.push(join(temp,output))
  let result,code = 0
  try {
    result = await run(process.execPath,args,{windowsHide:true,maxBuffer:8*1024*1024,timeout:300000})
  } catch (err) {
    if (!output || err.code!==1) throw err
    code = err.code
  }
  const raw = output ? await readJSON(args[1]) : JSON.parse(result.stdout)
  return {raw,code}
}

export function validateBench(bench,stress,d,e,meta,fixtures) {
  const hash = meta.wasmSha256
  const current = stress.reports.find(r=>r.name==='current')
  assert.match(hash,/^[0-9a-f]{64}$/)
  for (const data of [bench,current,d,e]) assert.equal(data.wasmSha256,hash,'Mixed WASM builds')
  assert.equal(d.track,'D')
  assert.equal(e.track,'E')
  assert.ok(d.trials.length && e.trials.length)
  assert.ok(d.trials.every(t=>t.warm.length && Number.isFinite(t.cold.totalMs)))
  assert.ok(e.trials.every(t=>t.rigid.length && t.dxf2018.length))
  assert.equal(bench.fixturesSha256,fixturesHash(fixtures),'Different A/B inputs')
  assert.equal(stress.fixturesSha256,fixturesHash(stress.fixtures),'Different stress inputs')
  assert.equal(stress.fixturesSha256,fixturesHash([...diskCases(),...offsetCases()]),'Incomplete stress run')
  const ids = list => list.map(f=>f.request.id)
  const primary = bench.reports.find(r=>r.engine==='kjdraw')
  assert.deepEqual(primary.rows.map(row=>row.id),ids(fixtures))
  for (const r of stress.reports) assert.deepEqual(r.rows.map(row=>row.id),ids(stress.fixtures))
  const baseline = stress.reports.find(r=>r.name==='baseline')
  assert.equal(baseline?.wasmSha256,meta.baselineWasmSha256,'Different baseline WASM builds')
}

function exception(rows,fixtures,source,engine,checked,exceptions) {
  const byId = new Map(fixtures.map(f=>[f.request.id,f]))
  for (const row of rows) {
    if (row.status===checked && !row.canonicalFailures?.length) continue
    const f = byId.get(row.id)
    assert.ok(f,'Unknown exception id')
    const {id,...request} = f.request
    const verdict = row.status===checked ? 'canonical' : row.status
    exceptions.push({source,engine,id,verdict,request,expected:f.truth??f.expected,result:row})
  }
}

export function collectExceptions(bench,stress,fixtures,identities) {
  const exceptions = []
  for (const r of bench.reports) {
    exception(r.rows,fixtures,'A-C',r.engine,'verified_checked',exceptions)
  }
  for (const r of stress.reports) {
    exception(r.rows,stress.fixtures,'stress',r.name,'checked',exceptions)
  }
  const byId = new Map(stress.fixtures.map(f=>[f.request.id,f]))
  for (const [engine,oracle] of Object.entries(stress.oracles)) {
    for (const key of ['mismatches','bufferDifferences']) {
      for (const id of oracle[key]??[]) {
        const f = byId.get(id)
        const {id:label,...request} = f.request
        exceptions.push({source:'stress',engine,id:label,verdict:key,request,expected:f.truth})
      }
    }
  }
  for (const row of identities.rows) {
    if (row.status!=='verified_checked') {
      exceptions.push({source:'identities',engine:'kjdraw',id:row.id,verdict:row.status,
        seed:identities.seed,result:row})
    }
  }
  return exceptions
}

// External adapters can supply free-text reasons. Ignore host-specific details.
export function portable(key,value) {
  if (typeof value==='string' && /\\|(?:^|[\s'":(])\/|[\r\n]|[a-z]:\//i.test(value)) return '[detail omitted]'
  return value
}

async function publish(dir,documents,index,exceptions) {
  index.files = []
  for (const [file,value] of Object.entries(documents)) {
    const data = typeof value==='string' ? value : body(value)
    index.files.push({file,bytes:Buffer.byteLength(data),sha256:digest(data)})
    await writeFile(join(dir,file),data,{flag:'wx'})
  }
  const html = renderReport(index,exceptions)
  await writeFile(join(dir,'index.json'),body(index),{flag:'wx'})
  await writeFile(join(dir,'index.html'),html,{flag:'wx'})
}

export async function suite(directory) {
  const dir = resolve(directory)
  await mkdir(dir,{recursive:true})
  const names = new Set(['a-c.json','d.json','e.json','stress.json','identities.json','exceptions.jsonl','index.json','index.html'])
  if ((await readdir(dir)).some(f=>names.has(f.toLowerCase()))) throw Error('Existing report files. Choose a different output directory.')
  const temp = await mkdtemp(join(tmpdir(),'kjdraw-suite-'))
  try {
    const start = await identity()
    console.log('Measuring A–C, then Chromium in isolation')
    const ac = await driver('run.mjs',temp,'cases.json')
    const browser = await driver('browser.mjs')
    console.log('Running E and the independent stress checks concurrently')
    const jobs = await Promise.allSettled([
      driver('endurance.mjs'),driver('stress.mjs',temp,'stress.json'),
      driver('identities.mjs',temp,'identities.json'),
    ])
    for (const job of jobs) if (job.status==='rejected') throw job.reason
    const [endurance,stressRun,identityRun] = jobs.map(job=>job.value)
    assert.deepEqual(await identity(),start,'Build changed during benchmark')
    const fixtures = [...cases()]
    const [bench,d,e,stress,meta,identities] = JSON.parse(JSON.stringify(
      [ac.raw,browser.raw,endurance.raw,stressRun.raw,start,identityRun.raw],portable))
    validateBench(bench,stress,d,e,meta,fixtures)
    assert.equal(identities.wasmSha256,meta.wasmSha256,'Mixed identities build')
    assert.equal(identities.track,'E')
    assert.ok(identities.rows.length)
    assert.equal(identities.summary.cases,identities.rows.length)
    const exceptions = collectExceptions(bench,stress,fixtures,identities)
    const gate = {geometry:ac.code,stress:stressRun.code,identities:identityRun.code}
    const ok = !gate.geometry && !gate.stress && !gate.identities
    const index = {
      schema:'kjdraw.geometry-suite.v1',created:new Date().toISOString(),
      node:bench.node,platform:bench.platform,arch:bench.arch,...meta,ok,gate,
      primary:{version:bench.version,fixturesSha256:bench.fixturesSha256,
        reports:bench.reports.map(({engine,tracks})=>({engine,tracks}))},
      stress:{version:stress.version,fixturesSha256:stress.fixturesSha256,
        reports:stress.reports.map(({name,summary})=>({name,summary})),oracles:stress.oracles},
      browser:d,endurance:e,identities:{schema:identities.schema,seed:identities.seed,summary:identities.summary},
      exceptionRows:exceptions.length,
    }
    await publish(dir,{'A-C.json':{...bench,fixtures},'D.json':d,'E.json':e,
      'stress.json':stress,'identities.json':identities,'exceptions.jsonl':lines(exceptions)},index,exceptions)
    return index
  } finally {
    await rm(temp,{recursive:true,force:true})
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const index = await suite(process.argv[2]??'dist/geometry-bench')
  console.log('Wrote index.html, index.json and case evidence')
  if (!index.ok) process.exitCode = 1
}
