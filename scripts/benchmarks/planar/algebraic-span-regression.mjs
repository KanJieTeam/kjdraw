// Pipe a full algebraic-audit-regression.mjs --jsonl stream, or specify
// the same suite names on both sides. The exact reader checks the entire
// corpus and its manifest before any candidate is used for exchange.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {version,fingerprint} from './algebraic-audit-manifest.mjs'
import {createHash} from 'node:crypto'
import {createInterface} from 'node:readline'
import {replay} from './algebraic-audit-replay.mjs'
import {roundVerified,explainRefusal} from './algebraic-audit-round.mjs'
import {recoverVerified} from './algebraic-audit-recovery.mjs'
import {radiusVerified} from './algebraic-audit-recovery-wide.mjs'
import {checkSpanExchange} from './algebraic-span-readback.mjs'
import {exactFrame,reframeRecovery} from './algebraic-span-frame.mjs'

function choose(raw,graph,network) {
  let nearest
  try {
    nearest=roundVerified(raw,graph,network)
  } catch (error) {
    const witness=explainRefusal(raw,graph,network,error)
    const proof=recoverVerified(raw,graph,network,witness,{preferTangents:false})
    const refusal=witness.reason
    if (proof.result.status==='crowded') {
      const wide=radiusVerified(raw,graph,network,proof)
      assert.ok(wide,'unresolved wider placement')
      return {refusal,route:'wider',image:wide.image,tangents:wide.result.tangents}
    }
    assert.equal(proof.result.status,'certified','unresolved one-step placement')
    const direct=exactFrame(proof.assignment.points)
    const result=direct?proof:reframeRecovery(raw,graph,network,proof)
    assert.ok(result,'no certified one-step alternative')
    const image={points:result.assignment.points,bulges:result.bulges}
    return {refusal,route:direct?'adjacent':'alternate',image,tangents:result.result.tangents}
  }
  return {route:'nearest',image:nearest.projection,
    tangents:nearest.tangents.counts.changedVertices?'changed':'preserved'}
}

const lines=[]
for await (const line of createInterface({input:process.stdin,crlfDelay:Infinity})) lines.push(line)
const names=process.argv.slice(2)
const {replayed,versionSha256}=await replay(lines,names.length?names:undefined)
assert.equal(versionSha256,fingerprint(version()),'mismatched source manifest')
const readerHashes=()=>Object.fromEntries(['regression','frame','tags','readback'].map(name=>
  [name,createHash('sha256').update(readFileSync(new URL('./algebraic-span-'+name+'.mjs',import.meta.url))).digest('hex')]))
const readers=readerHashes()
const digest=createHash('sha256')
const summary={replayed,versionSha256,readers,refusals:{},direct:0,translated:0,scaled:0,checked:0,failed:0,
  spans:0,bytes:0,routes:{}}
for (const line of lines) {
  const row=JSON.parse(line)
  if (!row.evidence) continue
  const {suite,id}=row,region=suite==='regions'
  const graph=region?row.result.network:row.graph
  const raw=region?row.request.operands.flatMap(o=>o.curves.map(c=>'center' in c?c:
    [c.start[0],c.start[1],c.bulge,c.end[0],c.end[1]])):row.raw
  const evidence=region?row.evidence.network:row.evidence
  try {
    const {route,image,tangents,refusal}=choose(raw,graph,evidence)
    if (refusal) summary.refusals[refusal]=(summary.refusals[refusal]??0)+1
    const check=await checkSpanExchange(graph,image)
    const count=summary.routes[route]??={preserved:0,changed:0}
    count[tangents]++
    summary[check.direct?'direct':check.divisor===1?'translated':'scaled']++
    summary.checked++
    summary.spans+=check.spans
    summary.bytes+=check.bytes
    digest.update(JSON.stringify({suite,id,route,tangents,check,image})+'\n')
  } catch (error) {
    summary.failed++
    console.error(suite,id,error.stack.slice(0,500))
  }
}
assert.equal(summary.checked+summary.failed,replayed)
assert.equal(versionSha256,fingerprint(version()),'source manifest changed')
assert.deepEqual(readers,readerHashes())
console.log(JSON.stringify({...summary,sha256:digest.digest('hex')}))
if (summary.failed) process.exitCode=1
