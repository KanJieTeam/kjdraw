// From scripts/benchmarks/planar, pipe canonical reports into this file:
// node algebraic-audit-regression.mjs --jsonl | node algebraic-audit-sweep-study.mjs
// A subset uses the same ordered suite names on both commands.
// This reader does not load the SDK. No statistics are returned until
// all records, suite digests, fixture identities and the manifest pass.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {createInterface} from 'node:readline'
import {pathToFileURL} from 'node:url'
import {replay} from './algebraic-audit-replay.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'
import {refineDrift,replayDrift} from './algebraic-audit-sweep-refine.mjs'

// This additional reader is independent of the writer's inventory.
function readerDigest() {
  const hash=createHash('sha256')
  for (const name of ['study','refine','envelope','sign']) {
    const path='./algebraic-audit-sweep-'+name+'.mjs'
    hash.update(path).update(readFileSync(new URL(path,import.meta.url)))
  }
  return hash.digest('hex')
}

const ticks=d=>BigInt(d.mantissa)<<BigInt(d.exponent+4096)
const roundTrip=o=>JSON.parse(JSON.stringify(o))

export async function studyDrift(lines,names) {
  const readerSha256=readerDigest(),digest=createHash('sha256')
  const status={none:0,constructed:0,preserved:0,impossible:0,unresolved:0}
  const extra={drawings:0,edges:0,improved:0,halved:0,pointWitnesses:0,signWitnesses:0}
  async function* consume() {
    for await (const line of lines) {
      // replay() requests the next line only after verifying this one.
      yield line
      const row=JSON.parse(line)
      if (!row.graph && !row.result) continue
      const {suite,id}=row,closed=suite==='regions'
      const graph=closed?row.result.network:row.graph
      const raw=closed?row.request.operands.flatMap(o=>o.curves.map(c=>
        'center' in c?c:[...c.start.slice(0,2),c.bulge,...c.end.slice(0,2)])):row.raw
      const proof=auditSweep(raw,graph,{closed})
      if (!proof) { status.none++; continue }
      assert.deepEqual(replaySweep(raw,graph,roundTrip(proof),{closed}),proof)
      const {base,candidate,result}=proof
      status[result.status]++
      if (!candidate) continue
      const interval=refineDrift(graph,base,candidate,result.drift.extra)
      assert.deepEqual(replayDrift(graph,base,candidate,roundTrip(interval)),interval)
      const lo=ticks(interval.lower),hi=ticks(interval.upper),old=ticks(result.drift.extra)
      assert.ok(lo<=hi && hi<=old && (hi-lo)*256n<=old,'refinement width')
      extra.drawings++
      extra.edges+=graph.edges.length
      if (hi<old) extra.improved++
      if (hi*2n<=old && old) extra.halved++
      if (interval.witness?.signs) extra.signWitnesses++
      else if (interval.witness) extra.pointWitnesses++
      digest.update(JSON.stringify({suite,id,interval})+'\n')
    }
  }
  const stream=consume()
  try {
    const {replayed,verified,versionSha256}=await replay(stream,names)
    assert.equal(Object.values(status).reduce((a,b)=>a+b),replayed)
    assert.equal(extra.drawings,status.constructed+status.preserved)
    assert.equal(readerDigest(),readerSha256,'drift reader changed during run')
    return {replayed,verified,versionSha256,readerSha256,status,extra,intervalSha256:digest.digest('hex')}
  } finally {
    await stream.return()
  }
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const input=createInterface({input:process.stdin,crlfDelay:Infinity})
  try {
    const names=process.argv.slice(2)
    console.log(JSON.stringify(await studyDrift(input,names.length?names:undefined)))
  } finally {
    input.close()
  }
}
