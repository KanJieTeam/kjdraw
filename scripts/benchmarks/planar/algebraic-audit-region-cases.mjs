// Two cuts at x=3/2 on the radius-three circle have phases 60 and
// 300 degrees. Both the second disk and the rectangle below hit these
// same two tips. Angles 29 and 69 are strictly on opposite sides.
import assert from 'node:assert/strict'

const operations=['union','intersection','difference','xor']

function ring(x,radius,degrees,clockwise) {
  const curves=degrees.map((a,i)=>{
    const b=degrees[(i+1)%degrees.length],start=clockwise?b:a,end=clockwise?a:b
    return {center:[x,0,0],radius,clockwise,startAngleDegrees:start,endAngleDegrees:end,
      startAngle:start*Math.PI/180,endAngle:end*Math.PI/180}
  })
  return clockwise?curves.reverse():curves
}

function clip(clockwise) {
  const points=[[-4,-4],[1.5,-4],[1.5,4],[1.5,4],[-4,4]]
  if (clockwise) points.reverse()
  return points.map(([x,y],i)=>({start:[x,y,0],end:[...points[(i+1)%points.length],0],bulge:0}))
}

// Rows in operation order give the selected cell count, simple loop
// count and number of moving partition vertices on the final boundary.
// Winding pairs are an unordered multiset, including the exterior.
export function* regionCases() {
  for (let mask=0;mask<4;mask++) {
    const ca=!!(mask&1),cb=!!(mask&2),a=ca?-1:1,b=cb?-1:1
    const first=ring(0,3,[29,30,60,69,300],ca)
    const second=ring(3,3,[69,120,151,240],cb)
    const three=[[a,0],[0,b],[a,b]],nested=[[a,0],[a,b]]
    const duplicate=[...second,...structuredClone(second)]
    const empty=[0,0,0]
    const cases=[
      ['cross',second,three,[[3,1,2],[1,1,2],[1,1,2],[2,2,4]]],
      ['clip',clip(cb),three,[[3,1,1],[1,1,1],[1,1,1],[2,2,2]]],
      ['nested',ring(0,1.5,[69,90],cb),nested,[[2,1,2],[1,1,1],[1,2,3],[1,2,3]]],
      ['same',ring(0,3,[60,69,151],cb),[[a,b]],[[1,1,3],[1,1,3],empty,empty]],
      ['tangent',ring(6,3,[69,180],cb),[[a,0],[0,b]],[[2,2,3],empty,[1,1,2],[2,2,3]]],
      ['parity',duplicate,[[a,0],[0,2*b],[a,2*b]],[[2,1,2],empty,[2,1,2],[2,1,2]]],
    ]
    for (const [name,curves,cells,counts] of cases) {
      for (const [index,operation] of operations.entries()) {
        const operands=[{fillRule:cb?'evenodd':'nonzero',curves:first},
          {fillRule:name==='parity' || ca?'evenodd':'nonzero',curves}]
        yield {id:[name,mask,operation].join('/'),request:{operation,operands},
          windingPairs:[[0,0],...cells],expected:counts[index]}
      }
    }
  }
}

export function checkRegionCase(fixture,result,proof) {
  const sorted=pairs=>pairs.map(w=>w.join('/')).sort()
  assert.deepEqual(sorted(proof.windings),sorted(fixture.windingPairs),fixture.id)
  assert.deepEqual([proof.filledFaces.length,result.loops.length,proof.joins.length],
    fixture.expected,fixture.id)
}
