import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {checkNetwork} from './algebraic-network-check.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {checkStripes} from './algebraic-oblique-strips.mjs'
import {staggered,contactBundle} from './algebraic-staggered.mjs'

const wire=(x,y,u,v,bulge=0)=>({start:[x,y,0],end:[u,v,0],bulge})
const raw=input=>input.map(e=>'center' in e ? e : [e.start[0],e.start[1],e.bulge,e.end[0],e.end[1]])
async function verify(input) {
  const g=JSON.parse(JSON.stringify(await computeAlgebraicNetwork(input)))
  checkNetwork(raw(input),g)
  auditNetwork(raw(input),g)
  return g
}

test('staggered short spans leave no shared section of the long and short curves',async()=>{
  for (const kind of ['horizontal','vertical','oblique','native']) {
    const input=staggered(384,kind)
    checkStripes(input,await computeAlgebraicNetwork(input))
    const sample=staggered(72,kind)
    checkStripes(sample,await verify(sample))
  }
})

test('retiring the last separator after all starts exposes a later crossing',async()=>{
  // The two long wires first meet at x=50, after the intervening
  // wire has ended at x=14. The leftmost stub ends before x=0.
  const base=Array.from({length:72},(_,i)=>wire(-4096,100+4*i,4096,100+4*i,-.5))
  const wires=[wire(-64,0,64,0),wire(-45,-2,14,-2),wire(0,-50,64,14),wire(-64,-10,-15,-10)]
  for (const input of [base.concat(wires),wires.concat(base).reverse()]) {
    const g=await verify(input)
    assert.equal(g.points.length,2*input.length+1)
    assert.equal(g.edges.length,input.length+2)
    assert.equal(g.faces.length,1)
  }
})

test('closed domains preserve shared tips, overlaps and a tip on a vertical tangent',async()=>{
  const base=staggered(80,'horizontal')
  // A pair of upper semicircles meets at x=0. The horizontal
  // segment terminates there. Another span overlaps its interior.
  const extras=[wire(-20,0,0,0,-1),wire(0,0,20,0,-1),wire(-6,0,0,0),wire(-4,0,-8,0)]
  const g=await verify(base.concat(extras))
  assert.equal(g.edges.filter(e=>e.uses.length===2).length,1)
  assert.equal(g.faces.length,1)
  // A perpendicular query and a major arc cannot share the sweep
  // direction. They must still meet each other and the ordered set.
  extras.push(wire(0,-12,0,14),wire(8,-4,-8,-4,2))
  for (const input of [base.concat(extras),extras.concat(base)]) await verify(input)
})

test('disjoint short domains retain a grazing root and both adjacent binary64 cases',async()=>{
  // Radius 5120, crown y=2048. Offsets at the binade boundary are
  // asymmetric. Two cuts, one tangent and a miss have distinct counts.
  const base=staggered(80,'horizontal')
  for (const [delta,cuts] of [[-(2**-42),2],[0,1],[2**-41,0]]) {
    const h=2048+delta
    const input=base.concat(wire(-4096,0,4096,0,-.5),wire(8,h,-8,h))
    const g=await verify(input)
    assert.equal(g.points.length,2*input.length+cuts)
    assert.equal(g.edges.length,input.length+2*cuts)
    assert.equal(g.faces.length,cuts===2?2:1)
  }
})

test('seeded overlapping bundles preserve every owner, rotation and face',async()=>{
  for (let seed=0;seed<4;seed++) await verify(contactBundle(seed))
})
