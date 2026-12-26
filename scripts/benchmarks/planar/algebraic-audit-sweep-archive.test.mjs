import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {test} from 'node:test'
import {replayArchive,readArchive} from './algebraic-audit-sweep-archive.mjs'
import {studyHausdorff} from './algebraic-audit-sweep-hausdorff-study.mjs'
import {gapSummary} from './algebraic-audit-sweep-accuracy.mjs'

const run=(args,input)=>execFileSync(process.execPath,args,{
  cwd:new URL('.',import.meta.url),windowsHide:true,encoding:'utf8',input,maxBuffer:64*1024*1024,
})
const names=['circles']
const input=run(['algebraic-audit-regression.mjs','--jsonl',...names])
const line=run(['algebraic-audit-sweep-hausdorff-study.mjs','--archive',...names],input).trimEnd()
const archive=JSON.parse(line)
const change=async (mutate,pattern)=>{
  const bad=structuredClone(archive)
  mutate(bad)
  await assert.rejects(replayArchive(bad,names),pattern)
}

test('the standalone reader checks the ordered decisions against all verified circles',async()=>{
  const expected=await studyHausdorff(archive.input,names)
  const out=JSON.parse(run(['algebraic-audit-sweep-archive.mjs',...names],line+'\n'))
  assert.deepEqual(await readArchive([line],names),out)
  assert.equal(out.versionSha256,expected.versionSha256)
  assert.deepEqual(out.verified,expected.verified)
  assert.equal(out.intervalSha256,expected.intervalSha256)
  assert.deepEqual(out.automatic,{none:24,constructed:4,preserved:0,impossible:42,unresolved:0})
  assert.deepEqual(out.total,{placements:4,edges:24,evenSmooth:42,fourCusps:0,unresolved:0,none:24})
  assert.equal(out.supplement.constructed,0)
})

test('optional accuracy report retains the archive verdict and checks original geometry',async()=>{
  const options={accuracy:true}
  const report=JSON.parse(run(['algebraic-audit-sweep-archive.mjs','--accuracy',...names],line))
  assert.deepEqual(await readArchive([line],names,options),report)
  const {accuracy,...summary}=report
  assert.deepEqual(summary,await replayArchive(archive,names))
  assert.equal(accuracy.before.over100ppm,4)
  assert.equal(accuracy.direct,4)
  assert.deepEqual(accuracy.after,{drawings:4,exact:4,unbounded:0,over100ppm:0,over1ppm:0,worst:null})
  assert.match(accuracy.sha256,/^[a-f0-9]{64}$/)
  const bad=structuredClone(archive)
  bad.decisions.find(r=>r.interval).interval.trace.sides.pop()
  await assert.rejects(replayArchive(bad,names,options),/missing trace direction/)
})

test('exact ppm thresholds retain one-tick differences and distinguish zero from unbounded',()=>{
  const value=n=>({mantissa:String(n),exponent:-8192})
  const row=(id,l,u)=>({suite:'test',id,lower:value(l),upper:value(u)})
  const k=1n<<1300n,lo=k*1000000n
  const at=row('boundary',lo,lo+100n*k),over=row('higher',lo,lo+100n*k+1n)
  const rows=[at,over,row('low',lo,lo+k),row('zero',0n,0n)]
  assert.deepEqual(gapSummary(rows),{drawings:4,exact:1,unbounded:0,over100ppm:1,over1ppm:2,
    worst:{...over,ppmCeiling:'101'}})
  const noLower=row('unknown',0n,1n)
  for (const list of [[noLower,...rows],[...rows,noLower]]) {
    const {unbounded,worst}=gapSummary(list)
    assert.equal(unbounded,1)
    assert.deepEqual(worst,{...noLower,ppmCeiling:null})
  }
  assert.throws(()=>gapSummary([row('negative',1n,0n)]),/invalid distance bracket/)
})

test('truncation, extra rows, duplicate keys, reordering and supplement substitution fail',async()=>{
  await assert.rejects(readArchive([],names),/missing archive/)
  await assert.rejects(readArchive([line,line],names),/extra archive/)
  await assert.rejects(readArchive(['{"schema":"shadow",'+line.slice(1)],names),/noncanonical/)
  await change(a=>a.input.pop(),/truncated report/)
  await change(a=>a.decisions.pop(),/incomplete sweep/)
  await change(a=>a.decisions.reverse(),/decision order/)
  await change(a=>a.decisions[0].suite='other',/decision order/)
  await change(a=>a.supplement.records.push({suite:'circles',id:'other',record:null}),/incomplete supplement/)
  await change(a=>a.supplement.edges=1,/supplement summary mismatch/)
})

test('cannot reclassify either an obstruction or a placement as an unselected drawing',async()=>{
  for (const status of ['impossible','constructed']) await change(a=>{
    const row=a.decisions.find(r=>r.proof?.result.status===status)
    row.proof=row.interval=null
  },/omitted smooth circuit/)
  await change(a=>a.decisions.find(r=>!r.proof).interval={},/unexpected interval/)
  await change(a=>a.decisions.find(r=>r.proof && !r.interval).interval={},/unexpected interval/)
})

test('malformed path and falsified distance fail independently of valid input digests',async()=>{
  await change(a=>{
    const {path}=a.decisions.find(r=>r.interval).proof
    path[1]=path[0]
  },/broken smooth cycle|repeated sweep/)
  await change(a=>{
    const {interval}=a.decisions.find(r=>r.interval)
    interval.upper={mantissa:'0',exponent:0}
  },assert.AssertionError)
  await change(a=>a.decisions.find(r=>r.interval).proof.result.status='impossible',/sweep evidence mismatch/)
})

test('closed regions and both degree and radian contacts survive a JSON round trip',async()=>{
  const suites=['degreeCuts','regions']
  const rows=run(['algebraic-audit-regression.mjs','--jsonl',...suites]).trimEnd().split(/\r?\n/)
  const data=await studyHausdorff(rows,suites,{archive:true})
  const report=await readArchive([JSON.stringify(data)],suites)
  assert.equal(report.replayed,104)
  assert.deepEqual(report.total,{placements:32,edges:368,evenSmooth:64,fourCusps:0,unresolved:0,none:8})
  const contact=JSON.parse(data.input[0])
  assert.equal(contact.raw[0].startAngleDegrees,30)
  delete contact.raw[0].startAngleDegrees
  delete contact.graph.sources[0].startAngleDegrees
  data.input[0]=JSON.stringify(contact)
  await assert.rejects(replayArchive(data,suites),/fixture mismatch/)
})
