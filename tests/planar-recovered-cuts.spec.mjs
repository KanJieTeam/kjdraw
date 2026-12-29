import test from 'node:test'
import assert from 'node:assert/strict'
import {computeAuditedAlgebraicNetwork as audited} from '../packages/kjdraw-sdk/src/index.js'

// In SDK turn units the angle of the right intersection is
// a = asin(h) * Math.PI / pi. For h <= 2^-90, 1 < asin(h)/h < 1+h^2.
// 3e-17 < 1 - Math.PI/pi < 5e-17, so prev(h) < a < h strictly.
// A binary64 asin would lose this distinction even at the smaller scale.
for (const exponent of [90,1020]) {
  test('a one-ulp gap changes directed coverage at a tiny secant, h=2^-'+exponent,async()=>{
    const h=2**-exponent
    const circle={center:[0,0,0],radius:1,clockwise:false}
    for (const insideGap of [true,false]) {
      const lo=insideGap?h-h*2**-53:h,hi=insideGap?h:h+h*2**-52
      assert.ok(lo<hi)
      const arcs=[{...circle,startAngle:hi,endAngle:lo},
        {...circle,startAngle:lo,endAngle:hi,clockwise:true}]
      const line={start:[-2,h,0],end:[2,h,0],bulge:0}
      // Overlapping major arcs force a real switch after partial pair replay.
      const padding=Array.from({length:72},(_,i)=>({...circle,startAngle:(i+1)/100,endAngle:i/100}))
      for (const pad of [[],padding]) {
        const {network:g,audit}=await audited([...arcs,circle,line,...pad])
        assert.equal(audit.method,pad.length?'atom-sweep':'all-pairs')
        const on=(e,id)=>e.uses.find(u=>u.source===id)
        const touches=(e,v)=>e.from===v||e.to===v
        const boundary=g.edges.filter(e=>on(e,2))
        const secant=g.edges.filter(e=>on(e,3))
        assert.equal(secant.length,3)
        const junctions=g.points.flatMap((_,i)=>secant.filter(e=>touches(e,i)).length===2?[i]:[])
        assert.equal(junctions.length,2)
        // Identify the positive root from its exact radical, independent of IDs.
        const right=junctions.find(i=>BigInt(g.points[i].u)>0n)
        assert.notEqual(right,undefined)
        const gap=boundary.filter(e=>!on(e,0))
        assert.equal(gap.length,insideGap?2:1)
        assert.equal(gap.filter(e=>touches(e,right)).length,insideGap?2:0)
        for (const edge of boundary) {
          const a=on(edge,0),b=on(edge,1)
          assert.equal(!!a,!!b)
          if (a) assert.notEqual(a.reverse,b.reverse)
        }
        assert.equal(g.faces.length,3)
      }
    }
  })
}
