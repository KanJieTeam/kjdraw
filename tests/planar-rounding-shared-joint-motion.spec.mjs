import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, verifyPlanarContourApproximation,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkReplayMotion, checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 12e6, ulp = 2 ** -29, tolerance = 1e-7
const a = [[5,-1],[0,3],[5,1],[3,2],[6,1],[5,3],[13,4],[20,7],[21,5]]
const b = [[-1,0],[27,8],[28,9],[0,1]]
const ring = row => ({
  closed: true,
  vertices: row.map(([x,y]) => ({ point: [origin+x*ulp,origin+y*ulp,0], bulge: 0 })),
})
const input = { operation:'intersection', tolerance, contours:[ring(a),ring(b)] }
const winner = [
  [[2,2],[2,1],[3,1],[3,2]],
  [[4,1],[5,1],[5,2],[4,2]],
  [[5,3],[6,2],[13,4],[9,4]],
  [[18,7],[13,4],[20,6],[20,7]],
]
const splitChoice = winner.with(0,[[1,2],[2,1],[3,1],[3,2]])
const minimum = { n:'1807217', d:'81685983002624' }
const higher = { n:'1911321', d:'81685983002624' }
const rotate = (row,i) => row.slice(i).concat(row.slice(0,i))
const cycle = row => row.map((_,i) => rotate(row,i).join(';')).sort()[0]
const geometry = rows => rows.map(cycle).sort().join('|')

// Derive the intersections with the two strip edges in ulp/D. The valley
// at [13,4] lies on the lower edge and is reached from both incident teeth.
const abs = x => x < 0n ? -x : x
const levels = a.map(([x,y]) => BigInt(7*y-2*x))
const D = levels.slice(1).reduce((d,h,i) => d*abs(h-levels[i]),1n)
const scale = D << 29n
function cut(i,h) {
  const n = (BigInt(h)-levels[i])*D, d = levels[i+1]-levels[i]
  assert.equal(n%d,0n)
  const t = n/d
  assert.ok(t >= 0n && t <= D)
  return a[i].map((x,j) => BigInt(x)*D + BigInt(a[i+1][j]-x)*t)
}
const exact = [0,2,4,6].map(i => [cut(i,7),cut(i,2),cut(i+1,2),cut(i+1,7)])

// Assign one slot to each distinct exact point, preserving all incident
// edges. In particular the last two rings have seven slots and eight edges.
function topology(rows) {
  const index = new Map(), points = []
  const loops = rows.map(row => row.map(p => {
    const key = p.join(',')
    if (!index.has(key)) {
      index.set(key,points.length)
      points.push(p)
    }
    return index.get(key)
  }))
  const edges = loops.flatMap(ids => ids.map((from,i) => ({ from, to:ids[(i+1)%ids.length] })))
  return { points, loops, edges }
}
function bracket(x) {
  const lo = x - (x%D+D)%D
  return x === lo ? [lo] : [lo,lo+D]
}
function assignments(rows) {
  const {points,edges} = topology(rows)
  const valid = [], target = [], used = new Set()
  function visit(i) {
    if (i === points.length) {
      if (checkReplayMotion(points,target,edges)) valid.push(target.slice())
      return
    }
    const [x,y] = points[i]
    for (const u of bracket(x)) for (const v of bracket(y)) {
      const key = u+','+v
      if (used.has(key)) continue
      used.add(key)
      target[i] = [u,v]
      visit(i+1)
      used.delete(key)
    }
  }
  visit(0)
  return valid
}

test('four rings give 114 joint motions and 48 uniquely replayable geometries', () => {
  const {points,loops,edges} = topology(exact)
  assert.equal(points.length,15)
  assert.equal(edges.length,16)
  assert.equal(loops[2][2],loops[3][1])
  assert.deepEqual(points[loops[2][2]],[13n*D,4n*D])
  // Even the largest possible sum fits. Every second mapping is relevant.
  assert.ok(2*points.length*ulp < tolerance)
  const parts = [[exact[0]],[exact[1]],exact.slice(2)].map(assignments)
  assert.deepEqual(parts.map(p => p.length),[18,10,33])
  const prices = new Map()
  let passed = 0
  for (const x of parts[0]) for (const y of parts[1]) for (const z of parts[2]) {
    const target = x.concat(y,z)
    if (new Set(target.map(String)).size !== points.length) continue
    if (!checkReplayMotion(points,target,edges)) continue
    passed++
    // Sum over the 15 slots once. The shared point is exactly representable
    // and has zero displacement, so check its identity separately above.
    const cost = points.reduce((sum,[u,v],i) => sum+abs(u-target[i][0])+abs(v-target[i][1]),0n)
    const key = geometry(loops.map(ids => ids.map(i => target[i].map(c => c/D))))
    if (!prices.has(key)) prices.set(key,[])
    prices.get(key).push(cost)
  }
  assert.equal(passed,114)
  const unique = [...prices.values()].filter(p => p.length === 1).sort((x,y) => Number(x[0]-y[0]))
  assert.equal(unique.length,48)
  assert.equal(unique[0],prices.get(geometry(winner)))
  assert.ok(unique[0][0] < unique[1][0])
  assert.equal(unique[0][0]*BigInt(minimum.d),BigInt(minimum.n)*scale)
  const split = prices.get(geometry(splitChoice))
  assert.equal(split.length,1)
  assert.equal(split[0]*BigInt(higher.d),BigInt(higher.n)*scale)
  assert.ok(unique[0][0] < split[0])
})

const reorder = rows => rows.toReversed().map(({vertices,...rest},i) =>
  ({...rest,vertices:rotate(vertices,1+i%3)}))

test('independent replay retains one shared vertex and rejects separating its copies', async () => {
  const graph = await computeAlgebraicBoolean(input)
  const ids = graph.loops.flatMap(loop => loop.map(i => graph.edges[i].from))
  assert.equal(ids.length,16)
  assert.equal(new Set(ids).size,15)
  const separated = winner.with(3,winner[3].with(1,[14,4]))
  for (const budget of ['cumulative','boundary']) {
    const replay = rows => checkRoundingReplay(graph,rows,tolerance,budget)
    assert.deepEqual(replay(splitChoice.map(ring)).cumulativeDistanceUpper,higher)
    const proof = replay(reorder(winner.map(ring)))
    assert.equal(proof.status,'verified_checked',proof.reason)
    assert.deepEqual(proof.cumulativeDistanceUpper,minimum)
    assert.equal(replay(separated.map(ring)).status,'refused')
  }
})

for (const budget of ['cumulative','boundary']) {
  test(`shared contact preserves the four-ring minimum after reordering (${budget})`, async () => {
    const result = await computePlanarContourApproximation(input,{budget})
    assert.equal(result.status,'verified_checked',result.reason)
    assert.equal(result.budget,budget)
    assert.deepEqual(result.cumulativeDistanceUpper,minimum)
    const rows = result.contours.map(r => r.vertices.map(({point:[x,y]}) =>
      [(x-origin)/ulp,(y-origin)/ulp]))
    assert.equal(geometry(rows),geometry(winner))
    const reopened = await verifyPlanarContourApproximation(input,reorder(result.contours),{budget})
    assert.equal(reopened.status,'verified_checked',reopened.reason)
    assert.deepEqual(reopened.cumulativeDistanceUpper,minimum)
    assert.deepEqual(reopened.maxDistanceUpper,result.maxDistanceUpper)
    assert.deepEqual(reopened.symmetricDifferenceUpper,result.symmetricDifferenceUpper)
  })
}
