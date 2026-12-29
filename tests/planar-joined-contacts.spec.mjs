import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join as path} from 'node:path'
import {computeJoinedAlgebraicNetwork as join} from '../packages/kjdraw-sdk/src/planar-contours.js'
import {checkNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import {auditNetwork} from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

test('joined graphs reject missing, duplicate and artificial cuts before publication',()=>{
  const temp=mkdtempSync(path(tmpdir(),'kjdraw-contacts-'))
  try{
    const report=path(temp,'trials.json')
    execFileSync(process.execPath,['scripts/benchmarks/planar/algebraic-joined-contacts.mjs',report])
    const {rows}=JSON.parse(readFileSync(report,'utf8'))
    assert.equal(rows.filter(r=>r.result.sdk==='accepted').length,15)
    assert.equal(rows.filter(r=>r.result.sdk.code==='validation_failed').length,21)
  }finally{rmSync(temp,{recursive:true,force:true})}
})

const line=(x,y,u,v)=>({start:[x,y,0],end:[u,v,0],bulge:0})
// The gap between consecutive y ranks here can be smaller than one
// ULP of the largest x value. Two T contacts lie on the cut itself.
for(const axis of ['x','y']) for(const scale of [1,2**-700]){
  test('joined orthogonal ranks and retraced collinear uses '+axis+' at '+scale,async()=>{
    const inputs=[
      line(-8,0,8,0),line(8,0,-8,0),line(-2,0,3,0),
      line(0,0,0,4),line(-2,4,2,4),line(-2,4,-2,-1),
      line(0,4,0,6),line(1,-2,1,6),line(0,6,1,6),
      line(-5,0,-5,scale),line(-3,scale,-5,scale),
      line(1,scale,-2,scale)
    ]
    const raw=inputs.map(c=>[...c.start.slice(0,2),0,...c.end.slice(0,2)])
    for(const cuts of [[0],[-0.5,0.5]]){
      const {network}=await join(inputs,{axis,cuts})
      checkNetwork(raw,network)
      auditNetwork(raw,network)
    }
  })
}
