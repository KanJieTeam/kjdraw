import {checkNestedNetwork} from '../scripts/benchmarks/planar/algebraic-nested-network.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetworkRegion as compute} from '../packages/kjdraw-sdk/src/index.js'
import {checkNetworkRegion} from '../scripts/benchmarks/planar/algebraic-network-region-check.mjs'
import {closedNetworkCases,checkClosedNetwork} from '../scripts/benchmarks/planar/algebraic-closed-cases.mjs'
import {tipsNetworkInput,checkTipsNetwork} from '../scripts/benchmarks/planar/algebraic-tips-network.mjs'

const operand=(curves=[],fillRule='nonzero')=>({curves,fillRule})
const request=(a,b=[])=>({operation:'union',operands:[operand(a),operand(b)]})
const arc=(startAngle,endAngle)=>({center:[0,0,0],radius:1,startAngle,endAngle,clockwise:false})

test('closed networks match analytic cells and two-axis winding after JSON', async()=>{
  let count=0
  for (const row of closedNetworkCases()){
    const g=await compute(row.request)
    assert.ok(Object.isFrozen(g)&&Object.isFrozen(g.loops)&&Object.isFrozen(g.filledFaces))
    checkClosedNetwork(row,JSON.parse(JSON.stringify(g)))
    count++
  }
  assert.equal(count,256)
})

test('both operands must independently balance, including evenodd and subnormal gaps',async()=>{
  const a=arc(0,Math.PI), b=arc(Math.PI,0)
  const bad=[
    request([a],[b]), request([a,a]),request([a,arc(Math.PI,Number.MIN_VALUE)]),
    request([arc(0,1),arc(1+Number.EPSILON,0)]),
    {...request([]),operation:'offset'},request([{...a,bogus:true}]),
    {operation:'union',operands:[operand([a,a],'evenodd'),operand()]},
    {operation:'union',operands:[operand([],'positive'),operand()]},
    {operation:'union',operands:[operand()]},
  ]
  for (const q of bad) await assert.rejects(compute(q),e=>e.details?.code==='invalid_input')
})

test('independent sweep rejects incorrect selection, direction, pinch and metadata',async()=>{
  const disk={center:[0,0,0],radius:1,clockwise:false}
  const q=request([disk],[{...disk,center:[2,0,0]}])
  const g=await compute(q)
  checkNetworkRegion(q,g)
  for (const mutate of [
    r=>r.filledFaces.reverse(),r=>r.filledFaces.push(0),r=>r.filledFaces.pop(),
    r=>r.loops[0][0]^=1,r=>r.loops.pop(),r=>r.loops.push(r.loops[0]),
    r=>r.loops=[r.loops.flat()],r=>r.operands[0].count++,r=>r.operation='xor',
  ]) {
    const copy=structuredClone(g)
    mutate(copy)
    assert.throws(()=>checkNetworkRegion(q,copy))
  }
})

test('4096 unordered same-circle ARCs close only at identical phases',async()=>{
  const opts={alternate:false,far:true}
  const n=4096
  const g=await compute(request(tipsNetworkInput(n,opts)))
  checkTipsNetwork(n,g.network,opts)
  assert.deepEqual(g.filledFaces,[1])
  assert.equal(g.loops.length,1)
  assert.equal(g.loops[0].length,n)
  assert.equal(new Set(g.loops[0]).size,n)
  const shuffled=tipsNetworkInput(n,opts).reverse()
  assert.equal((await compute(request(shuffled))).loops[0].length,n)
  for(const mode of ['gap','overlap']) await assert.rejects(
    compute(request(tipsNetworkInput(n,{...opts,mode}))),e=>e.details?.code==='invalid_input')
})

test('explicit repeated straight vertices retain source IDs without cutting faces',async()=>{
  const point={start:[0,1,0],end:[0,1,0],bulge:0}
  const a=arc(0,Math.PI), b=arc(Math.PI,0)
  for (const q of [request([point]),request([point,a,point,b],[point])]){
    const g=await compute(q)
    checkNetworkRegion(q,JSON.parse(JSON.stringify(g)))
    assert.deepEqual(g.network.sources,q.operands.flatMap(o=>o.curves))
    assert.equal(g.network.points.length,g.loops.length*2)
    if (!g.loops.length) continue
    assert.deepEqual(g.network.angleBounds.map(e=>e.source),[1,3])
    const bad=structuredClone(g)
    bad.network.edges[0].uses[0].source=0
    assert.throws(()=>checkNetworkRegion(q,bad))
  }
  await assert.rejects(compute(request([{...point,bulge:Number.MIN_VALUE}])),/zero-length circular chord/)
})
// The two operands partition concentric circles by decreasing radius.
// Under even-odd xor each successive annulus changes fill, so every
// circle must appear once, alternating outer boundary and hole.
test('sub-ulp concentric disks at a large origin alternate shell and hole',async()=>{
  const n=process.env.KJDRAW_NESTED_STRESS==='1'?2048:64, center=[2**29,2**29,0]
  const circles=Array.from({length:n},(_,i)=>({
    center,radius:(n-i)*2**-47,clockwise:i%3===1,
  }))
  assert.equal(center[0]+circles[0].radius,center[0])
  assert.equal(center[0]-circles[0].radius,center[0])
  const operands=[0,1].map(k=>operand(circles.filter((_,i)=>i%2===k).reverse(),'evenodd'))
  const g=JSON.parse(JSON.stringify(await compute({operation:'xor',operands})))
  const raw=operands.flatMap(o=>o.curves)
  checkNestedNetwork(raw,g.network)
  assert.equal(g.loops.length,n)
  assert.equal(g.filledFaces.length,n/2)
  const wanted=new Set(raw.map(c=>c.radius))
  const selected=new Set(g.filledFaces)
  const left=new Set()
  for (const i of selected) {
    assert.ok(i>0)
    const {shell,holes}=g.network.faces[i]
    for (const walk of [shell,...holes]) for(const d of g.network.walks[walk]) left.add(d)
  }
  for(const loop of g.loops) {
    assert.equal(loop.length,2)
    let radius
    for (const d of loop) {
      assert.ok(left.delete(d))
      const use=g.network.edges[d>>1].uses[0]
      const c=raw[use.source]
      radius??=c.radius
      assert.equal(c.radius,radius)
      const clockwise=c.clockwise!==use.reverse
      assert.equal(clockwise!==Boolean(d&1),Boolean((n-radius*2**47)%2))
    }
    assert.ok(wanted.delete(radius))
  }
  assert.equal(left.size+wanted.size,0)
})
