import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

function inject(name){
  const dir=mkdtempSync(join(tmpdir(),'kjdraw-policy-'))
  try{
    const result=join(dir,'observations.json')
    execFileSync(process.execPath,['scripts/benchmarks/planar/algebraic-policy-'+name+'.mjs',result])
    const data=JSON.parse(readFileSync(result,'utf8'))
    return data.rows??data
  }finally{rmSync(dir,{recursive:true,force:true})}
}
test('checked physical join returns the exact audited face and walk tables',()=>{
  const rows=inject('both')
  assert.equal(rows.length,60)
  for(const clipped of [true,false]){
    for(const fault of ['control','face','walk']){
      const group=rows.filter(r=>r.clipped===clipped && r.fault===fault)
      assert.equal(group.length,10)
      for(const r of group){
        assert.equal(r.hits,1)
        if(fault==='control'){
          assert.equal(r.status,'accepted')
          assert.equal(r.audit,'pass')
          assert.equal(r.check,'pass')
        }else{
          assert.equal(r.status,'validation_failed')
          assert.equal(r.detail,'network join: changed joined topology')
        }
      }
    }
  }
})
for(const [name,n] of [['audit',48],['dy',54],['grid',48]]){
  test('the trial policy binds every angle owner: '+name,()=>{
    const rows=inject(name)
    assert.equal(rows.length,n)
    for(const r of rows){
      const changed=['exceptFirst','all','force','suppress'].includes(r.mode)
      assert.equal(r.hits>0,changed)
      if(changed){
        assert.equal(r.status,'validation_failed')
        assert.equal(r.reason,'changed angular owner policy')
      }else{
        const ok=r.mode!=='control'||(name==='dy' && r.t>=1)
        assert.equal(r.status,ok?'ok':'precision_exhausted')
        if(ok && name==='dy' && r.mode==='control')assert.equal(r.ondyadic,true)
      }
    }
  })
}

test('an altered selector cannot spend compact denominators under the dyadic policy',()=>{
  const rows=inject('extra')
  assert.equal(rows.length,48)
  for(const r of rows){
    if(r.mode==='control'){
      assert.equal(r.status,'ok')
      assert.equal(r.ondyadic,true)
    }else{
      assert.ok(r.hits>0)
      assert.equal(r.status,'validation_failed')
      assert.equal(r.reason,r.mode==='select'?'non-dyadic recovery site':'changed angular owner policy')
    }
  }
})
