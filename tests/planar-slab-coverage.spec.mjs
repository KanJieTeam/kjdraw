import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join as path} from 'node:path'
import {computeJoinedAlgebraicNetwork as join} from '../packages/kjdraw-sdk/src/planar-contours.js'
import {beyond} from '../packages/kjdraw-sdk/src/geometry/network-slab-cover.js'

function run(name){
  const dir=mkdtempSync(path(tmpdir(),'kjdraw-slab-'))
  try{
    const report=path(dir,'result.json')
    execFileSync(process.execPath,['scripts/benchmarks/planar/algebraic-'+name+'.mjs',report])
    return JSON.parse(readFileSync(report,'utf8')).rows
  }finally{rmSync(dir,{recursive:true,force:true})}
}
test('both physical paths bind the requested slabs to their audited rows',()=>{
  const rows=run('slab-coverage')
  assert.equal(rows.length,28)
  for(const row of rows){
    assert.equal(row.status,row.fault==='control'?'accepted':'validation_failed')
    if(row.fires)assert.equal(row.reason,'incomplete slab source coverage')
  }
})
test('only strictly separated signed bulges may use a clipped port recount',()=>{
  const rows=run('bulge-ports')
  assert.equal(rows.length,336)
  for(const r of rows)
    assert.equal(r.status,r.role==='away'&&r.limit>=2?'accepted':'subdivision budget')
})
for(const [bulge,x] of [[1,8],[2,12.25]]){
  test('oblique arc extremum, exact tangency and one step to either side '+bulge,async()=>{
    const arc={start:[0,0,0],end:[6,8,0],bulge}
    const input=[arc,{start:[-10,20,0],end:[30,20,0],bulge:0}]
    for(const d of [-1,0,1]){
      const cut=x+d*2**-49
      assert.equal(beyond(arc,0,cut,-1),d>0)
      const req=join(input,{axis:'x',cuts:[cut],maxSubdivisions:2})
      if(d>0)assert.equal((await req).network.edges.length,2)
      else await assert.rejects(req,e=>e.details?.reason==='subdivision budget')
    }
  })
}
test('coincident or shared crossing lines cannot claim a separated port',async()=>{
  const arc={start:[0,0,0],end:[10,0,0],bulge:1}
  const line={start:[20,-1,0],end:[20,11,0],bulge:0}
  for(const other of [line,{start:[18,-1,0],end:[30,11,0],bulge:0}]){
    await assert.rejects(join([arc,line,other],{axis:'y',cuts:[1],maxSubdivisions:3}),
      e=>e.details?.reason==='subdivision budget')
  }
  const {network}=await join([arc],{axis:'y',cuts:[1]})
  assert.equal(network.edges.length,1)
})