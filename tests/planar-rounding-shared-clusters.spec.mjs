import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, verifyPlanarContourApproximation,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 12e6, ulp = 2 ** -29, tolerance = 1e-7
const a = [[5,-1],[0,3],[5,1],[3,2],[6,1],[5,3],[13,4],[20,7],[21,5]]
const winner = [
  [[2,2],[2,1],[3,1],[3,2]],
  [[4,1],[5,1],[5,2],[4,2]],
  [[5,3],[6,2],[13,4],[9,4]],
  [[18,7],[13,4],[20,6],[20,7]],
]
const shift = ([x,y],i) => [x+56*i,y+16*i]
const world = ([x,y]) => [origin+x*ulp,origin+y*ulp,0]
const ring = row => ({closed:true,vertices:row.map(p => ({point:world(p),bulge:0}))})
const rotate = (row,i) => row.slice(i).concat(row.slice(0,i))
const reorder = rows => rows.toReversed().map(({vertices,...rest},i) =>
  ({...rest,vertices:rotate(vertices,1+i%3)}))
const cycles = rows => rows.map(({closed,vertices}) => {
  assert.equal(closed,true)
  const points = vertices.map(({point,bulge}) => [point,bulge])
  return points.map((_,i) => JSON.stringify(rotate(points,i))).sort()[0]
}).sort()

function sample(n) {
  const copies = Array.from({length:n},(_,i) => i)
  const teeth = copies.flatMap(i => a.map(p => shift(p,i)))
  const [x,y] = teeth.at(-1)
  teeth.push([x+8,y-28],[13,-29])
  const strip = [[-1,0],shift([27,8],n-1),shift([28,9],n-1),[0,1]]
  const input = {operation:'intersection',tolerance,contours:[ring(teeth),ring(strip)]}
  const witness = copies.flatMap(i => winner.map(row => ring(row.map(p => shift(p,i)))))
  const split = structuredClone(witness)
  split.at(-1).vertices[1].point[0] += ulp
  return {input,witness,split}
}

// Translation along 7y-2x = constant preserves every cut and its bracket.
// The disjoint copies stay in one binade and have the same exact L1 price.
function checkPrice(proof,n) {
  assert.equal(proof.status,'verified_checked',proof.reason)
  const {n:num,d} = proof.cumulativeDistanceUpper
  assert.equal(BigInt(num)*81685983002624n,BigInt(n)*1807217n*BigInt(d))
}

for (const n of [2,3,4]) {
  const {input,witness,split} = sample(n)
  test(`${n} translated clusters retain one shared vertex each in independent replay`, async () => {
    const graph = await computeAlgebraicBoolean(input)
    assert.equal(graph.loops.length,4*n)
    assert.equal(graph.points.length,15*n)
    const uses = graph.points.map(() => 0)
    for (const loop of graph.loops) for (const edge of loop) uses[graph.edges[edge].from]++
    assert.equal(uses.filter(count => count === 1).length,14*n)
    const shared = graph.points.filter((_,id) => uses[id] === 2)
    assert.equal(shared.length,n)
    for (let i=0; i<n; i++) {
      const [x,y] = world(shift([13,4],i))
      const unit = 2 ** -graph.exponent
      assert.ok(shared.some(p => BigInt(p.x) === BigInt(x*unit)*BigInt(p.w) &&
        BigInt(p.y) === BigInt(y*unit)*BigInt(p.w)))
    }
    for (const budget of ['cumulative','boundary']) {
      const replay = rows => checkRoundingReplay(graph,rows,tolerance,budget)
      checkPrice(replay(witness),n)
      checkPrice(replay(reorder(witness)),n)
      assert.equal(replay(reorder(split)).status,'refused')
    }
  })

  if (n === 3) continue
  for (const budget of ['cumulative','boundary']) {
    test(`${n} shared clusters preserve price and directed cycles after reordering (${budget})`, async () => {
      const result = await computePlanarContourApproximation(input,{budget})
      checkPrice(result,n)
      assert.equal(result.budget,budget)
      assert.deepEqual(cycles(result.contours),cycles(witness))
      const verify = rows => verifyPlanarContourApproximation(input,reorder(rows),{budget})
      const reopened = await verify(result.contours)
      checkPrice(reopened,n)
      assert.deepEqual(reopened.maxDistanceUpper,result.maxDistanceUpper)
      assert.deepEqual(reopened.symmetricDifferenceUpper,result.symmetricDifferenceUpper)
      assert.deepEqual(await verify(split),{status:'refused',reason:'readback-mismatch'})
    })
  }
}
