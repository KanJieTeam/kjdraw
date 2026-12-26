// Run from scripts/benchmarks/planar. For a subset pass the same
// ordered suite names to both commands.
// node algebraic-audit-regression.mjs --jsonl | node algebraic-audit-sweep-hausdorff-study.mjs
// Add --supplement to the reader to include independently replayable
// placements for pending graphs. Automatic counts stay separate.
// --archive instead emits the canonical input plus all decisions and
// supplements for algebraic-audit-sweep-archive.mjs to verify offline.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {createInterface} from 'node:readline'
import {pathToFileURL} from 'node:url'
import {replay} from './algebraic-audit-replay.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'
import {bracketHausdorff,replayHausdorff} from './algebraic-audit-sweep-hausdorff.mjs'
import {collectSupplements,replaySupplements} from './algebraic-audit-sweep-supplement.mjs'

function digestReader() {
  const h=createHash('sha256')
  for (const file of ['hausdorff-study','hausdorff','coverage','trace-cover','segment-cover','nested','concentric','arc-cover','refine','envelope','sign','supplement','specimens']) {
    const path='./algebraic-audit-sweep-'+file+'.mjs'
    h.update(path).update(readFileSync(new URL(path,import.meta.url)))
  }
  return h.digest('hex')
}

const copy=x=>JSON.parse(JSON.stringify(x))
const integer=d=>BigInt(d.mantissa)<<BigInt(8192+d.exponent)
function drawing(row) {
  const closed=row.suite==='regions'
  if (!closed) return {raw:row.raw,graph:row.graph,closed}
  const raw=row.request.operands.flatMap(o=>o.curves.map(c=>
    'center' in c?c:[...c.start.slice(0,2),c.bulge,...c.end.slice(0,2)]))
  return {raw,graph:row.result.network,closed}
}

export async function studyHausdorff(lines,names,{archive=false,supplement=archive}={}) {
  assert.ok(!archive || supplement,'archive requires supplements')
  // Verify the canonical stream and its final version first. Keep the
  // immutable input strings so the second pass uses exactly those bytes.
  const readerSha256=digestReader(),input=[]
  for await (const line of lines) {
    assert.equal(typeof line,'string')
    input.push(line)
  }
  const report=await replay(input,names)
  const status={none:0,constructed:0,preserved:0,impossible:0,unresolved:0}
  const bounds={drawings:0,edges:0,positiveLower:0,improvedUpper:0,interior:0}
  const pending=[],cases=[],decisions=[],digest=createHash('sha256')
  for (const line of input) {
    const row=JSON.parse(line)
    if (!row.graph && !row.result) continue
    const {suite,id}=row,{raw,graph,closed}=drawing(row)
    const proof=auditSweep(raw,graph,{closed})
    if (archive) decisions.push({suite,id,proof,interval:null})
    if (!proof) { status.none++; continue }
    const {result,candidate}=proof
    status[result.status]++
    if (!candidate) {
      assert.deepEqual(replaySweep(raw,graph,copy(proof),{closed}),proof)
      if (result.status==='unresolved') {
        pending.push({suite,id})
        if (supplement) cases.push({suite,id,raw,graph,closed,initial:proof})
      }
      continue
    }
    const interval=bracketHausdorff(raw,graph,proof,{closed})
    if (archive) decisions.at(-1).interval=interval
    assert.deepEqual(replayHausdorff(raw,graph,copy(proof),copy(interval),{closed}),interval)
    const lo=integer(interval.lower),hi=integer(interval.upper),old=integer(result.drift.upper)
    assert.ok(0n<=lo && lo<=hi && hi<=old)
    const {witness}=interval.separation
    bounds.drawings++
    bounds.edges+=graph.edges.length
    if (lo>0n) bounds.positiveLower++
    if (hi<old) bounds.improvedUpper++
    if (witness && BigInt(witness.numerator)**2n<BigInt(witness.denominator)**2n) bounds.interior++
    digest.update(JSON.stringify({suite,id,interval})+'\n')
  }
  assert.equal(Object.values(status).reduce((n,x)=>n+x,0),report.replayed)
  assert.equal(bounds.drawings,status.constructed+status.preserved)
  assert.equal(pending.length,status.unresolved)
  const summary={...report,readerSha256,status,pending,bounds,intervalSha256:digest.digest('hex')}
  if (supplement) {
    const bundle=collectSupplements(cases)
    assert.deepEqual(replaySupplements(cases,copy(bundle)),bundle)
    assert.equal(bundle.constructed+bundle.unresolved,pending.length)
    summary.supplement=bundle
  }
  assert.equal(digestReader(),readerSha256,'distance reader changed during run')
  if (archive) return {schema:'kjdraw.sweep-archive.v1',input,decisions,supplement:summary.supplement}
  return summary
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const input=createInterface({input:process.stdin,crlfDelay:Infinity})
  try {
    const args=process.argv.slice(2),names=args.filter(x=>x!=='--supplement' && x!=='--archive')
    const archive=args.includes('--archive')
    const options={archive,supplement:archive || args.includes('--supplement')}
    console.log(JSON.stringify(await studyHausdorff(input,names.length?names:undefined,options)))
  } finally {
    input.close()
  }
}
