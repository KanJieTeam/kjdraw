import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join as path} from 'node:path'
import {computeJoinedAlgebraicNetwork as join,computeAuditedAlgebraicNetwork as build} from '../packages/kjdraw-sdk/src/planar-contours.js'
import {slabTipOrder} from '../packages/kjdraw-sdk/src/geometry/network-slab-tips.js'
import {arcRadians} from '../packages/kjdraw-sdk/src/geometry/arc-angle-units.js'

test('mandatory levels survive both physical and virtual planning faults',()=>{
  const dir=mkdtempSync(path(tmpdir(),'kjdraw-tips-'))
  try{
    const report=path(dir,'result.json')
    execFileSync(process.execPath,['scripts/benchmarks/planar/algebraic-slab-tip-order.mjs',report])
    const {rows}=JSON.parse(readFileSync(report,'utf8'))
    assert.equal(rows.length,96)
    for(const row of rows){
      assert.ok(row.hits>0)
      if(row.inject){
        assert.equal(row.status,'validation_failed')
        assert.equal(row.reason,'angular endpoint crossed mandatory cut')
      }else{
        assert.equal(row.status,'ok')
        assert.equal(row.correct,true)
      }
    }
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('degree tips and exact seam contacts in all four charts',async()=>{
  for(const a of [30,30-2**-48,30+2**-48,45,60,90,120,-160,253,330,360*2**30+30]){
    const b=a+23
    const input=[{center:[0,0,0],radius:2,startAngle:arcRadians(a),endAngle:arcRadians(b),
      startAngleDegrees:a,endAngleDegrees:b,clockwise:a<0}]
    for(const axis of ['x','y']){
      const {network}=await join(input,{axis,cuts:[-1,0,1],refineCuts:true})
      assert.equal(network.angleBounds.length,1)
    }
  }
})

test('subnormal midpoint survives mutation of caller levels',async()=>{
  const t=Number.MIN_VALUE
  const input=[{center:[0,0,0],radius:1,startAngle:t,endAngle:1,clockwise:false}]
  const {network}=await build(input,{maxAngularBits:1536})
  const cuts=[0,t],confirm=slabTipOrder(input,'y',cuts,true)
  cuts[1]=2
  confirm(network)
  const bad=structuredClone(network)
  const p=bad.points[bad.angleBounds[0].start]
  p.y='1'
  p.w=String(1n<<BigInt(1075+network.exponent))
  assert.throws(()=>confirm(bad),/nonexact endpoint on mandatory cut/)
})
