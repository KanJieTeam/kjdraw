import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {test} from 'node:test'
import {fileURLToPath} from 'node:url'

test('clearance rejects a contact lost by all three root sources',t=>{
  const dir=mkdtempSync(join(tmpdir(),'kjdraw-clearance-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const script=fileURLToPath(new URL('../scripts/benchmarks/planar/algebraic-silent-contact.mjs',import.meta.url))
  const report=join(dir,'report.json')
  execFileSync(process.execPath,[script,report,'--clearance'],{windowsHide:true})
  const result=JSON.parse(readFileSync(report,'utf8'))
  assert.equal(result.schema,'kjdraw.clearance.v1')
  assert.deepEqual(result.summary,{paths:['direct','indexed','sweep'],faults:12,controls:72,
    oneSidedRejected:144,baselineAccepted:36,candidateRejected:36})
  for(const {candidate} of result.runs){
    assert.equal(candidate.rows.filter(r=>r.both.reason==='nonpositive interior clearance').length,2)
    assert.equal(candidate.rows.filter(r=>r.both.reason==='inverted branch clearance').length,10)
  }
})
