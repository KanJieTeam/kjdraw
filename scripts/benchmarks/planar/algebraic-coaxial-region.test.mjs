import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicRegion} from '../../../packages/kjdraw-sdk/src/index.js'
import {coaxialCircles,irrationalCircles} from './algebraic-coaxial-network.mjs'

// Rank circles by center x. To the left of the common axis their
// interiors form prefixes. To the right they form suffixes. Each
// filled strip therefore owns two half-edges from each bounding arc.
// The first and last circles alone contribute to the nonzero envelope.
function checkFilled(g,n,parity) {
  const loops=parity?n:1
  assert.deepEqual([g.loops.length,g.edges.length,g.points.length],[loops,4*loops,2*loops+2])
  assert.deepEqual(g.holes,Array(loops).fill(false))
  const seen=new Set(),used=new Set(),cells=new Set()
  // All inputs are CCW. For each of the two horizontal halves, the
  // source direction tells us which endpoint is a diameter seam.
  const hubs=g.points.flatMap((p,i)=>BigInt(p.y) || BigInt(p.v) && BigInt(p.r) ? [i]:[])
  assert.equal(hubs.length,2)
  for(const loop of g.loops){
    assert.equal(loop.length,4)
    const ids=new Set(),labels=new Set()
    for(const [j,k] of loop.entries()){
      const {ring:i,index:half,from,to,reverse}=g.edges[k]
      assert.equal(to,g.edges[loop[(j+1)%4]].from)
      ids.add(from)
      used.add(k)
      const start=reverse?to:from,end=reverse?from:to
      const right=half===0?hubs.includes(start):hubs.includes(end)
      assert.notEqual(hubs.includes(start),hubs.includes(end))
      const key=[i,half,right].join(',')
      assert.ok(!seen.has(key))
      seen.add(key)
      const inner=right?n-i:i+1
      if(parity) {
        assert.equal(reverse,inner%2===0)
        const depth=inner-Number(reverse)
        labels.add(depth===n?'center':(right?'R':'L')+depth)
      } else {
        assert.equal(inner,1)
        assert.equal(reverse,false)
        labels.add('envelope')
      }
    }
    assert.equal(ids.size,4)
    assert.ok(hubs.every(id=>ids.has(id)))
    assert.equal(labels.size,1)
    cells.add([...labels][0])
  }
  assert.equal(used.size,4*loops)
  assert.equal(cells.size,loops)
}

test('coaxial circle strips switch winding across both roots, including irrational hubs',async()=>{
  for(const n of [4,5,354,355,1024]){
    const rows=n%2?irrationalCircles(n):coaxialCircles(n)
    const contours=rows.map(c=>({...c,clockwise:false}))
    for(const fillRule of ['evenodd','nonzero']){
      const raw=await computeAlgebraicRegion({operation:'union',operands:[
        {fillRule,contours},{fillRule:'nonzero',contours:[]},
      ]})
      const g=JSON.parse(JSON.stringify(raw))
      checkFilled(g,n,fillRule==='evenodd')
      g.edges[0].reverse=!g.edges[0].reverse
      assert.throws(()=>checkFilled(g,n,fillRule==='evenodd'))
    }
  }
})
