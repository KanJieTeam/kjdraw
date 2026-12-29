import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

test('document region preview checks both walks and actual hole owners before returning',()=>{
  const dir=mkdtempSync(join(tmpdir(),'kjdraw-split-'))
  try{
    const result=join(dir,'observations.json')
    execFileSync(process.execPath,['scripts/benchmarks/planar/algebraic-document-split.mjs',result])
    const {rows}=JSON.parse(readFileSync(result,'utf8'))
    assert.equal(rows.length,168)
    for(const r of rows){
      assert.equal(r.hits,1)
      if(r.fault==='control'){
        assert.equal(r.status,'returned')
        assert.equal(r.correct,true)
      }else{
        assert.equal(r.status,'validation_failed')
        assert.equal(r.reason,r.fault==='hole'?'incorrect face ownership':'disconnected walk')
      }
    }
  }finally{rmSync(dir,{recursive:true,force:true})}
})
