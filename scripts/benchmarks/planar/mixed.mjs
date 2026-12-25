// Optional offline differential fuzzing. This driver never changes suite snapshots.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync, writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
import {mixedCases,defaultSeed,defaultPairs} from './mixed-cases.mjs'
import {exitCode,judge} from './mixed-check.mjs'

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const jsonl = cases => cases.map(f => JSON.stringify(f.request)+'\n').join('')

function reference(exe,batch) {
  try {
    const p = spawnSync(exe,[],{input:jsonl(batch), encoding:'utf8', timeout:120000,
      windowsHide:true, maxBuffer:32*1024*1024})
    if (p.error) throw p.error
    if (p.status !== 0) throw Error('CGAL process failed: '+(p.signal ?? p.status))
    const lines = p.stdout.trim().split(/\r?\n/)
    assert.equal(lines.length,batch.length,'CGAL row count')
    return lines.map((line,i) => {
      try { return JSON.parse(line) }
      catch { return {id:batch[i].request.id,ok:false,reason:'Invalid CGAL JSON'} }
    })
  } catch (err) {
    return batch.map(f => ({id:f.request.id,ok:false,reason:err.message}))
  }
}

function parameters() {
  const {values,positionals} = parseArgs({allowPositionals:true,
    options:{seed:{type:'string'},pairs:{type:'string'},case:{type:'string'}}})
  assert.equal(positionals.length,1,'Supply a new output JSON file')
  let seed = Number(values.seed ?? defaultSeed), pairs = Number(values.pairs ?? defaultPairs)
  const only = values.case
  if (only !== undefined) {
    assert.ok(values.seed === undefined && values.pairs === undefined,'--case is exclusive')
    const fields = /^mixed-(\d+)-(\d+)-(0|99000000)-(union|intersection|difference)$/.exec(only)
    assert.ok(fields,'Invalid case id')
    seed = Number(fields[1])
    pairs = Number(fields[2])+1
  }
  const cases = [...mixedCases(seed,pairs)].filter(f => only === undefined || f.request.id === only)
  assert.equal(cases.length,only ? 1 : pairs*6,'Incomplete input')
  return {output:positionals[0],seed,pairs,only,cases}
}

async function main() {
  const {output,seed,pairs,only,cases} = parameters()
  const report = {schema:'mixed-v1',node:process.version,seed,pairs:only ? undefined : pairs,only,
    fixturesSha256:sha256(jsonl(cases)),total:cases.length,checked:0,
    failures:{oracle:0,engine:0,refusal:0,mismatch:0},exit:0,rows:[],exceptions:[]}
  let run,exe
  try {
    assert.ok(process.env.KJDRAW_CGAL,'Set KJDRAW_CGAL to the offline oracle executable')
    exe = resolve(process.env.KJDRAW_CGAL)
    report.oracleSha256 = sha256(readFileSync(exe))
  } catch (err) {
    report.oracleUnavailable = err.message
    report.exit |= 2
  }
  try {
    const assets = new URL('../../../packages/kjdraw-sdk/src/assets/',import.meta.url)
    report.wasmSha256 = sha256(readFileSync(new URL('kjcontour.wasm',assets)))
    const sdk = await import('../../../packages/kjdraw-sdk/src/geometry/contour-wasm.js')
    run = sdk.runContourWasm
    assert.equal(typeof run,'function')
  } catch (err) {
    report.engineUnavailable = err.message
    report.exit |= 1
  }
  if (!report.exit) {
    for (let start=0; start<cases.length; start+=24) {
      const batch = cases.slice(start,start+24)
      const refs = reference(exe,batch)
      for (const [i,{request,origin,mode}] of batch.entries()) {
        const {id,...payload} = request
        let engine
        try { engine = await run(payload) }
        catch (err) {
          engine = err.message?.startsWith('Contour operation refused:') ?
            {refusal:err.message} : {error:String(err)}
        }
        const verdict = judge(request,refs[i],engine)
        const code = exitCode(verdict)
        report.exit |= code
        report.rows.push({id,mode,origin,operation:request.operation,segments:request.contours.map(r=>r.length),
          level:engine?.validation?.escalationLevel,...verdict})
        if (code) {
          for (const category of Object.keys(verdict.errors)) report.failures[category]++
          report.exceptions.push({request,engine,oracle:refs[i],errors:verdict.errors,
            replay:'node scripts/benchmarks/planar/mixed.mjs replay.json --case '+id})
        } else report.checked++
      }
    }
  }
  writeFileSync(output,JSON.stringify(report,(_k,v) =>
    typeof v === 'number' && !Number.isFinite(v) ? String(v) : v,2)+'\n',{flag:'wx'})
  const {rows,exceptions,...summary} = report
  console.log(JSON.stringify(summary,null,2))
  process.exitCode = report.exit
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try { await main() }
  catch (err) { console.error(err.message); process.exitCode = 4 }
}
