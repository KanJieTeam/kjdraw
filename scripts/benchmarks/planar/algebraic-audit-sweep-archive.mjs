// From this directory, optionally pass the same ordered suite names to all three commands:
// node algebraic-audit-regression.mjs --jsonl | node algebraic-audit-sweep-hausdorff-study.mjs --archive | node algebraic-audit-sweep-archive.mjs
// Add --accuracy to the last command to include exact relative widths
// before and after optional direct comparison with the original strokes.
// Input and all decisions are bound by order and checked against local synthetic fixtures.
// No placement search, SDK, or frozen checker is needed here. Hashes identify a run,
// without authenticating the producer or proving the best attainable distance.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createInterface} from 'node:readline'
import {pathToFileURL} from 'node:url'
import {replay} from './algebraic-audit-replay.mjs'
import {originalLabels} from './algebraic-audit-tangent-labels.mjs'
import {verifyOriginalLabels} from './algebraic-audit-tangent-proof.mjs'
import {replaySweep} from './algebraic-audit-sweep.mjs'
import {replayHausdorff} from './algebraic-audit-sweep-hausdorff.mjs'
import {replaySupplements} from './algebraic-audit-sweep-supplement.mjs'
import {measureAccuracy} from './algebraic-audit-sweep-accuracy.mjs'

// Requires an already checked graph and grid, including uses and shells.
// The writer uses a bounded path search. Prove absence independently by visiting
// every simple positive-turn path from its least vertex. Reversing a negative
// cycle gives one of these paths. Two-edge lenses are outside this model.
export function verifySweepAbsence(raw,graph,network) {
  const turns=graph.edges.map(({uses:[{source,reverse}]})=>{
    const c=raw[source]
    const sign=Array.isArray(c)?Math.sign(c[2]):c.clockwise?-1:1
    return reverse?-sign:sign
  })
  if (!turns.some(Boolean)) return
  const labels=originalLabels(raw,graph,network)
  verifyOriginalLabels(raw,graph,network,labels)
  const at=h=>graph.edges[h>>1][h%2?'to':'from']
  for (const {shell} of graph.faces) {
    if (!Number.isSafeInteger(shell)) continue
    const path=graph.walks[shell]
    if (path.length!==4 || new Set(path.map(at)).size!==4) continue
    const cusp=path.every((h,i)=>turns[h>>1]*(h%2?-1:1)<0 &&
      labels[h^1]===labels[path[(i+1)%4]])
    assert.ok(!cusp,'omitted four-cusp shell')
  }
  const outgoing=graph.points.map(()=>[])
  for (const [i,sign] of turns.entries()) if (sign) {
    const h=2*i+Number(sign<0)
    outgoing[at(h)].push(h)
  }
  for (const [root,arcs] of outgoing.entries()) for (const first of arcs) {
    const visited=new Set([root]),pending=[{h:first}]
    while (pending.length) {
      const {h,leave}=pending.pop()
      if (leave!==undefined) {
        visited.delete(leave)
        continue
      }
      const v=at(h^1),need=-labels[h^1]
      if (v===root) {
        assert.ok(visited.size<3 || need!==labels[first],'omitted smooth circuit')
        continue
      }
      if (v<root || visited.has(v)) continue
      visited.add(v)
      pending.push({leave:v})
      for (const next of outgoing[v]) if (labels[next]===need) pending.push({h:next})
    }
  }
}

export async function replayArchive(archive,names,{accuracy=false}={}) {
  assert.equal(archive.schema,'kjdraw.sweep-archive.v1','unknown sweep archive')
  assert.deepEqual(Object.keys(archive).sort(),['decisions','input','schema','supplement'])
  // Snapshot before yielding control to the asynchronous stream verifier.
  assert.ok(Array.isArray(archive.input) && Array.isArray(archive.decisions))
  const input=archive.input.slice(),{decisions,supplement}=structuredClone({
    decisions:archive.decisions,supplement:archive.supplement})
  const report=await replay(input,names?.slice())
  assert.equal(decisions.length,report.replayed,'incomplete sweep decisions')
  const automatic={none:0,constructed:0,preserved:0,impossible:0,unresolved:0}
  const pending=[],placements=[],digest=createHash('sha256')
  let index=0,edges=0,fourCusps=0
  for (const line of input) {
    const row=JSON.parse(line)
    if (!row.graph && !row.result) continue
    const {suite,id}=row,closed=suite==='regions',decision=decisions[index++]
    const {proof,interval}=decision
    assert.deepEqual(decision,{suite,id,proof,interval},'sweep decision order or shape')
    const graph=closed?row.result.network:row.graph
    const raw=closed?row.request.operands.flatMap(o=>o.curves.map(c=>
      'center' in c?c:[...c.start.slice(0,2),c.bulge,...c.end.slice(0,2)])):row.raw
    if (proof===null) {
      assert.equal(interval,null,'unexpected interval without proof')
      verifySweepAbsence(raw,graph,closed?row.evidence.network:row.evidence)
      automatic.none++
      continue
    }
    if (proof.candidate===null) {
      assert.equal(interval,null,'unexpected interval without placement')
      const {result}=replaySweep(raw,graph,proof,{closed})
      if (result.status==='unresolved') pending.push({suite,id,raw,graph,closed})
      else {
        assert.equal(result.status,'impossible')
        if (result.cusps===4) fourCusps++
      }
    } else {
      replayHausdorff(raw,graph,proof,interval,{closed})
      if (accuracy) placements.push({suite,id,raw,graph,closed,proof,interval})
      assert.ok(['constructed','preserved'].includes(proof.result.status))
      edges+=graph.edges.length
      digest.update(JSON.stringify({suite,id,interval})+'\n')
    }
    automatic[proof.result.status]++
  }
  assert.equal(index,report.replayed)
  replaySupplements(pending,supplement)
  const {constructed,unresolved,edges:extraEdges,sha256}=supplement
  const total={placements:automatic.constructed+automatic.preserved+constructed,edges:edges+extraEdges,
    evenSmooth:automatic.impossible-fourCusps,fourCusps,unresolved,none:automatic.none}
  assert.equal(total.placements+automatic.impossible+unresolved+total.none,report.replayed)
  const summary={...report,automatic,intervalSha256:digest.digest('hex'),
    supplement:{constructed,unresolved,edges:extraEdges,sha256},total}
  if (accuracy) {
    for (const [i,{record}] of supplement.records.entries()) {
      if (record) placements.push({...pending[i],proof:record.proof,interval:record.interval})
    }
    assert.equal(placements.length,total.placements,'missing distance bracket')
    summary.accuracy=measureAccuracy(placements)
  }
  return summary
}

export async function readArchive(lines,names,options) {
  let archive
  for await (const line of lines) {
    assert.ok(archive===undefined,'extra archive record')
    archive=JSON.parse(line)
    assert.ok(JSON.stringify(archive)===line,'noncanonical archive')
  }
  assert.ok(archive,'missing archive')
  return replayArchive(archive,names,options)
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const input=createInterface({input:process.stdin,crlfDelay:Infinity})
  try {
    const args=process.argv.slice(2),names=args.filter(a=>a!=='--accuracy')
    const options={accuracy:args.includes('--accuracy')}
    console.log(JSON.stringify(await readArchive(input,names.length?names:undefined,options)))
  } finally {
    input.close()
  }
}
