import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {test} from 'node:test'
import {studyDrift} from './algebraic-audit-sweep-study.mjs'

const run=(args,input)=>execFileSync(process.execPath,args,{
  cwd:new URL('.',import.meta.url),windowsHide:true,encoding:'utf8',input,maxBuffer:16*1024*1024,
})

test('offline drift reader checks the complete stream, including the final digest',async()=>{
  const names=['circles']
  const input=run(['algebraic-audit-regression.mjs','--jsonl',...names])
  const lines=input.trimEnd().split(/\r?\n/)
  const result=JSON.parse(run(['algebraic-audit-sweep-study.mjs',...names],input))
  assert.deepEqual(await studyDrift(lines,names),result)
  assert.equal(result.replayed,70)
  assert.ok(result.extra.drawings>=4 && result.extra.edges>result.extra.drawings)
  assert.equal(result.extra.drawings,result.status.constructed+result.status.preserved)
  assert.equal(result.verified.circles,JSON.parse(lines.at(-2)).sha256)
  for (const key of ['readerSha256','intervalSha256','versionSha256'])
    assert.match(result[key],/^[0-9a-f]{64}$/)
  const bad=lines.slice()
  bad[bad.length-2]=JSON.stringify({...JSON.parse(bad.at(-2)),sha256:'0'.repeat(64)})
  await assert.rejects(studyDrift(bad,names),/suite summary mismatch/)
  await assert.rejects(studyDrift(lines.slice(0,-1),names),/truncated report/)
  await assert.rejects(studyDrift([' '+lines[0]],names),/noncanonical JSONL/)
})
