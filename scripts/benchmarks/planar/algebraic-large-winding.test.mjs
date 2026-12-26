// Run directly with Node. Large runs are opt-in and sequential.
// node --expose-gc algebraic-large-winding.test.mjs --large [fixture-id ...]
// node --expose-gc algebraic-large-winding.test.mjs --limits
import assert from 'node:assert/strict'
import {computeAlgebraicRegion,computeAlgebraicSequence} from '../../../packages/kjdraw-sdk/src/index.js'
import {largeWindingCases,largeWindingLimits,checkLargeWinding} from './algebraic-large-winding.mjs'
const args=process.argv.slice(2), large=args.includes('--large'), limits=args.includes('--limits')
assert.ok(!(large&&limits))
assert.ok(!args.some(a=>a.startsWith('--') && !['--large','--limits'].includes(a)))
const selected=new Set(args.filter(s=>!s.startsWith('--')))
const filter=!!selected.size
let solved=0,refused=0,mutations=0
const fixtures=limits?largeWindingLimits():largeWindingCases(large)
async function run(test) {
  const {request,id}=test, calc=request.steps?computeAlgebraicSequence:computeAlgebraicRegion
  const spans=request.operands.reduce((a,o)=>o.contours.reduce((b,c)=>b+(c.vertices?.length??2),a),0)
  if(limits) {
    await assert.rejects(calc(request),e=>e.details?.code==='unsupported_geometry' &&
      (id!=='expanded-budget' || /subdivision/i.test(e.details.reason)))
    refused++
    console.log(id,spans,'expected budget refusal')
    return
  }
  const start=performance.now()
  const g=await calc(request)
  const ms=Math.round(performance.now()-start)
  checkLargeWinding(test,g)
  solved++
  if(!large&&g.edges.length) {
    const bad=change=>{
      const clone=structuredClone(g)
      change(clone)
      assert.throws(()=>checkLargeWinding(test,clone))
      mutations++
    }
    bad(v=>v.points[0].x=String(BigInt(v.points[0].x)+1n))
    bad(v=>v.edges[0].reverse=!v.edges[0].reverse)
    bad(v=>v.holes[0]=!v.holes[0])
    bad(v=>v.loops.pop())
  }
  console.log(id,spans,'spans',g.loops.length,'loops',ms,'ms')
}
for (const test of fixtures) {
  if(filter&&!selected.delete(test.id)) continue
  try {await run(test)} catch(e) {console.error(test.id);throw e}
  globalThis.gc?.()
  if(filter&&!selected.size) break
}
assert.equal(selected.size,0,'unknown fixture')
console.log({solved,refused,mutations})
