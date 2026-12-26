import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {stripes,angled,checkStripes} from './algebraic-oblique-strips.mjs'

test('oblique line, bulge and angle bundles retain separate components',async()=>{
  for (const raw of [stripes(513),stripes(768,false),angled(128),angled(128,-1)]) {
    const g=await computeAlgebraicNetwork(raw)
    checkStripes(raw,g)
  }
})

const wire=cs=>cs.map(c=>'center' in c ? c : [c.start[0],c.start[1],c.bulge,c.end[0],c.end[1]])
// A 3:4 chord of length 10240 and bulge 1/128 has sagitta 40.
// The tangent at its midpoint is its translate by (32,-24). Moving
// this line by either sign of a tiny x displacement changes the count.
test('inclined tangent, two nearby cuts and a gap use three different subdivisions',async()=>{
  for (const sign of [-1,1]) {
    const input=[]
    for (let i=0;i<36;i++) {
      const x=256*i,y=-192*i
      const point=(u,v)=>[x+u,sign*(y+v),0]
      const offset=32+(i%3-1)*2**-30
      const start=point(0,0), end=point(6144,8192)
      input.push({start,end,bulge:sign/128},
        {start:point(offset+6144,8192-24),end:point(offset,-24),bulge:0})
      if (i%4===0) input.push({start:end,end:start,bulge:-sign/128})
    }
    for (const rows of [input,input.slice().reverse()]) {
      const g=await computeAlgebraicNetwork(rows)
      // Twelve groups of three pairs, each with 2+1+0 extra points,
      // one lens and four components. Reversed copies add uses only.
      assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],
        [12*15,12*12,12*5,13])
      auditNetwork(wire(rows),JSON.parse(JSON.stringify(g)))
    }
  }
})

test('an oblique projection retains interior extrema and shared ARC tips',async()=>{
  const input=angled(72)
  // A duplicate trim adds uses only. The transversal y=-x crosses the
  // 72 native arcs once each and the major arc twice, enclosing one lens.
  // Its distance to the latter center (13/6,3) is 31/(6*sqrt(2)),
  // less than the radius 25/6. Both roots lie on the retained sweep.
  input.push({...input[0]}, {start:[-2,3,0],end:[1,7,0],bulge:3},
    {start:[-(2**24),2**24,0],end:[2**24,-(2**24),0],bulge:0})
  const g=await computeAlgebraicNetwork(input)
  const audit=auditNetwork(wire(input),JSON.parse(JSON.stringify(g)))
  assert.equal(audit.topology.components,1)
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[222,222,2])
})
