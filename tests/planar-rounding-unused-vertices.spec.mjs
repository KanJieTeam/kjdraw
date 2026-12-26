import assert from 'node:assert/strict'
import test from 'node:test'
import { computeAlgebraicBoolean } from '../packages/kjdraw-sdk/src/index.js'
import { checkLinearCells } from '../packages/kjdraw-sdk/src/geometry/rounding-cells.js'
import { roundLinearBoundary } from '../packages/kjdraw-sdk/src/geometry/rounding.js'
import { checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const tolerance = 1e-7
const box = x => ({
  closed: true,
  vertices: [[x,x],[x+2,x],[x+2,x+2],[x,x+2]].map(([u,v]) => ({point:[u,v,0],bulge:0})),
})
const graph = (operation,x) => computeAlgebraicBoolean({operation,tolerance,contours:[box(0),box(x)]})
const touching = await graph('union',2)
const empty = await graph('intersection',4)

// Lift both input boxes and the exact graph onto one integer grid.
function cells(g, original = g.points) {
  const d = original.reduce((n,p) => n*BigInt(p.w),1n)
  const points = original.map(p => [p.x,p.y].map(x => BigInt(x)*d/BigInt(p.w)))
  return checkLinearCells(g,points,x => BigInt(x)*d << BigInt(-g.exponent))
}

const starts = touching.edges.map(e => e.from)
const shared = starts.find((id,i) => starts.indexOf(id) !== i)
assert.notEqual(shared,undefined)
const junction = touching.points[shared]
const isolated = {...junction,x:'-1',y:'-1'}

test('cell audit rejects original arrays shorter or longer than the graph point table', () => {
  // Keep every referenced coordinate available so only the table length differs.
  const bad = structuredClone(touching)
  bad.points.push(isolated)
  assert.equal(cells(bad,touching.points),false)
  bad.points.length = touching.points.length-1
  assert.equal(cells(bad,touching.points),false)
})

test('cell audit rejects a string vertex index even when every incident edge agrees', () => {
  const bad = structuredClone(touching)
  for (const edge of bad.edges) {
    if (edge.from === shared) edge.from = String(shared)
    if (edge.to === shared) edge.to = String(shared)
  }
  assert.equal(cells(bad),false)
})

test('cell audit rejects a string edge index at the start of a loop', () => {
  const bad = structuredClone(touching)
  bad.loops[0][0] = String(bad.loops[0][0])
  assert.equal(cells(bad),false)
})

for (const [label,source,count,extra] of [
  ['touching rings',touching,2,[['isolated',isolated],['coincident with shared vertex',junction]]],
  ['empty intersection',empty,0,[['isolated',isolated]]],
]) {
  const valid = roundLinearBoundary(source,tolerance,'cumulative')
  test(label + ' accepts the original graph', () => {
    assert.equal(cells(source),true)
    assert.equal(valid.status,'verified_checked',valid.reason)
    assert.equal(valid.contours.length,count)
    assert.equal(checkRoundingReplay(source,valid.contours,tolerance,'cumulative').status,'verified_checked')
  })
  for (const [kind,point] of extra) {
    const bad = structuredClone(source)
    bad.points.push({...point})
    const name = label + ' with unused vertex ' + kind
    test(name + ' fails the cell audit', () => assert.equal(cells(bad),false))
    for (const budget of ['cumulative','boundary']) {
      test(name + ' fails rounding under ' + budget, () => {
        // Coincident destinations may already fail the cumulative price bound.
        assert.equal(roundLinearBoundary(bad,tolerance,budget).status,'refused')
      })
      test(name + ' fails replay under ' + budget, () => {
        assert.equal(checkRoundingReplay(bad,valid.contours,tolerance,budget).status,'refused')
      })
    }
  }
}
