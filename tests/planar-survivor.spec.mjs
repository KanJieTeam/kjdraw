import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAuditedAlgebraicNetwork as audited} from '../packages/kjdraw-sdk/src/index.js'

// x = 1 meets the right semicircle centered at (h,0) where
// y² = h(2-h). The pole is strictly interior to the bulge source.
// For ±MIN_VALUE the rounded subtraction 1-h is indistinguishable from 1.
for (const reverse of [false,true]) {
  test('vertical at an internal pole, one subnormal unit either side, reverse='+reverse,async()=>{
    const padding=Array.from({length:151},(_,i)=>({center:[-10,0,0],radius:1,clockwise:false,
      startAngle:(i+1)/100,endAngle:i/100}))
    for(const sign of [-1,0,1]) {
      const h=sign*Number.MIN_VALUE,k=reverse?-1:1
      const arc={start:[h,-k,0],end:[h,k,0],bulge:k}
      const line={start:[1,2*k,0],end:[1,-2*k,0],bulge:0}
      assert.equal(1-h,1)
      for(const pad of [[],padding]) {
        const {network:g,audit}=await audited([arc,line,...pad])
        assert.equal(audit.method,pad.length?'atom-sweep':'all-pairs')
        const hits=sign+1
        const path=source=>{
          const steps=new Map(),ends=new Set()
          for(const {from,to,uses} of g.edges)for(const u of uses)if(u.source===source) {
            const [a,b]=u.reverse?[to,from]:[from,to]
            assert.ok(!steps.has(a)&&!ends.has(b))
            steps.set(a,b)
            ends.add(b)
          }
          assert.equal(steps.size,hits+1)
          const start=[...steps.keys()].filter(a=>!ends.has(a))
          assert.equal(start.length,1)
          const ids=[start[0]]
          for(let j=0;j<=hits;j++)ids.push(steps.get(ids.at(-1)))
          assert.ok(ids.every(Number.isInteger))
          assert.equal(new Set(ids).size,hits+2)
          return ids
        }
        const a=path(0),b=path(1)
        assert.deepEqual(a.slice(1,-1),b.slice(1,-1).reverse())
        assert.equal(new Set([...a,...b]).size,4+hits)
        assert.equal(g.faces.length,1+Number(hits===2)+Number(pad.length>0))
      }
    }
  })
}
