import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {test} from 'node:test'
import {studyHausdorff} from './algebraic-audit-sweep-hausdorff-study.mjs'

const run=(args,input)=>execFileSync(process.execPath,args,{
  cwd:new URL('.',import.meta.url),windowsHide:true,encoding:'utf8',input,maxBuffer:16*1024*1024,
})

test('Hausdorff reader checks the canonical stream before counting atomic distances',async()=>{
  const names=['circles']
  const input=run(['algebraic-audit-regression.mjs','--jsonl',...names])
  const lines=input.trimEnd().split(/\r?\n/)
  const report=JSON.parse(run(['algebraic-audit-sweep-hausdorff-study.mjs',...names],input))
  assert.deepEqual(await studyHausdorff(lines,names),report)
  const extra=JSON.parse(run(['algebraic-audit-sweep-hausdorff-study.mjs','--supplement',...names],input))
  const {supplement,...automatic}=extra
  assert.deepEqual(automatic,report)
  assert.deepEqual(supplement.records,[])
  assert.equal(supplement.constructed+supplement.unresolved,0)
  assert.equal(report.replayed,70)
  assert.equal(report.verified.circles,JSON.parse(lines.at(-2)).sha256)
  assert.equal(report.status.constructed,4)
  assert.equal(report.status.impossible,42)
  assert.deepEqual(report.pending,[])
  assert.deepEqual(report.bounds,{drawings:4,edges:24,positiveLower:4,improvedUpper:4,interior:4})
  for (const key of ['readerSha256','intervalSha256','versionSha256'])
    assert.match(report[key],/^[a-f0-9]{64}$/)
  const changed=JSON.stringify({...JSON.parse(lines.at(-2)),sha256:'0'.repeat(64)})
  await assert.rejects(studyHausdorff(lines.with(-2,changed),names),/suite summary mismatch/)
  await assert.rejects(studyHausdorff(lines.with(-2,changed),names,{supplement:true}),/suite summary mismatch/)
  await assert.rejects(studyHausdorff(lines.slice(0,-1),names),/truncated report/)
  await assert.rejects(studyHausdorff([...lines,lines[0]],names),/extra report records/)
})
