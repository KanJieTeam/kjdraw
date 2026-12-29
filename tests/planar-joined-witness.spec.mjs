import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join as path} from 'node:path'
import {computeJoinedAlgebraicNetwork as join} from '../packages/kjdraw-sdk/src/planar-contours.js'
import {checkPublishedNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import {auditPublishedNetwork} from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

test('joined ARC witnesses cannot move across a line or circle, including replica pairs',()=>{
  const temp=mkdtempSync(path(tmpdir(),'kjdraw-witness-'))
  try{
    const report=path(temp,'trials.json')
    execFileSync(process.execPath,['scripts/benchmarks/planar/algebraic-joined-witness.mjs',report])
    const {records}=JSON.parse(readFileSync(report,'utf8'))
    assert.equal(records.length,20)
    for(const row of records){
      assert.equal(row.response.sdk.code,'validation_failed')
      if(!['excess','same-order-violation'].includes(row.name))
        assert.match(row.response.sdk.reason,/changed angular witness/)
      if(row.name==='switch-arc'||row.name==='circle-move'){
        assert.deepEqual(row.real,row.donor)
        assert.notDeepEqual(row.trueContacts,row.proxyContacts)
      }
    }
  }finally{rmSync(temp,{recursive:true,force:true})}
})

for(const contacts of ['occupied','support'])for(const cut of [0.125,5.125]){
  test('preserve tips across different grids and reversed ARC copies '+contacts+' '+cut,async()=>{
    const center=[0,0,0],radius=2,startAngle=2**-140,endAngle=Math.PI/3
    const arc={center,radius,clockwise:false,startAngle,endAngle}
    const reversed={...arc,startAngle:endAngle,endAngle:startAngle,clockwise:true}
    const input=[arc,reversed,{start:[-3,-1,0],end:[10,-1,0],bulge:0},
      {center:[7,2**-180,0],radius:1,clockwise:false}]
    const {network:g}=await join(input,{axis:'x',cuts:[cut],angularContacts:contacts})
    const raw=[arc,reversed,[-3,-1,0,10,-1],input[3]]
    assert.equal(g.angleBounds[0].start,g.angleBounds[1].end)
    assert.equal(g.angleBounds[0].end,g.angleBounds[1].start)
    checkPublishedNetwork(raw,g,{angularContacts:contacts})
    auditPublishedNetwork(raw,g,{angularContacts:contacts})
  })
}