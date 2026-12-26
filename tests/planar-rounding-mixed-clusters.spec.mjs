import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, verifyPlanarContourApproximation,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkReplayMotion, checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 12e6, ulp = 2**-29, tolerance = 1e-7
const ring = row => ({ closed:true, vertices:row.map(([x,y]) =>
  ({ point:[origin+x*ulp,origin+y*ulp,0], bulge:0 })) })
const move = (row,k) => row.map(([x,y]) => [x+7*k,y+2*k])
const reorder = rows => rows.toReversed().map(({vertices,...rest},i) => {
  const k = 1+i%3
  return {...rest,vertices:vertices.slice(k).concat(vertices.slice(0,k))}
})

const shared = [[5,-1],[0,3],[5,1],[3,2],[6,1],[5,3],[13,4],[20,7],[21,5]]
const sharedRows = [
  [[2,2],[2,1],[3,1],[3,2]],
  [[4,1],[5,1],[5,2],[4,2]],
  [[5,3],[6,2],[13,4],[9,4]],
  [[18,7],[13,4],[20,6],[20,7]],
]
// The first two copies start with two extra teeth. Their last descending
// edge ends at the first vertex of the translated four-ring cluster.
const tight = [[5,-1],[0,3],[5,1],[5,3]]
const tightRows = [
  [[2,2],[2,1],[4,1],[3,2]],
  [[5,3],[5,2],[7,2],[6,3]],
]
function sample(n) {
  const a = [], rows = [], starts = []
  for (let i=0; i<n; i++) {
    const teeth = i<2 ? [...tight,...move(shared,1)] : move(shared,1)
    for (let j=0; j<teeth.length-1; j+=2) starts.push(a.length+j)
    a.push(...move(teeth,8*i))
    if (i<2) rows.push(...tightRows.map(r => move(r,8*i)))
    rows.push(...sharedRows.map(r => move(r,8*i+1)))
  }
  const [x,y] = a.at(-1)
  a.push([x+8,y-28],[13,-29])
  const b = [[-1,0],...move([[27,8],[28,9]],8*(n-1)+1),[0,1]]
  const input = {operation:'intersection',tolerance,contours:[ring(a),ring(b)]}
  return {input,a,starts,rows}
}

// Derive cuts in ulp/D directly from the strip lines 7y-2x = 2 and 7.
const D = 16n*9n*7n*11n*13n*19n
const scale = D << 29n
const abs = x => x<0n ? -x : x
function motion(a,starts,rows) {
  const levels = a.map(([x,y]) => BigInt(7*y-2*x))
  function cut(i,h) {
    const num = (h-levels[i])*D, den = levels[i+1]-levels[i]
    assert.equal(num%den,0n)
    const t = num/den
    assert.ok(t>=0n && t<=D)
    return a[i].map((v,k) => BigInt(v)*D+BigInt(a[i+1][k]-v)*t)
  }
  const slots = new Map(), source = [], target = [], edges = []
  let cost = 0n
  for (const [j,i] of starts.entries()) {
    const cuts = [cut(i,7n),cut(i,2n),cut(i+1,2n),cut(i+1,7n)]
    const ids = cuts.map((p,k) => {
      const q = rows[j][k].map(v => BigInt(v)*D)
      const id = slots.get(String(p))
      if (id !== undefined) {
        assert.deepEqual(q,target[id])
        return id
      }
      for (const [axis,v] of q.entries()) {
        const distance = abs(v-p[axis])
        assert.ok(distance<D)
        cost += distance
      }
      const index = source.length
      slots.set(String(p),index)
      source.push(p)
      target.push(q)
      return index
    })
    ids.forEach((from,k) => edges.push({from,to:ids[(k+1)%4]}))
  }
  assert.ok((cost << 47n) <= BigInt(tolerance*2**76)*D)
  return {cost,valid:checkReplayMotion(source,target,edges),count:source.length}
}

function checkPrice(proof,ceiling,exact=false) {
  assert.equal(proof.status,'verified_checked',proof.reason)
  const {n,d} = proof.cumulativeDistanceUpper
  assert.ok(BigInt(n)>0n && BigInt(d)>0n)
  const delta = BigInt(n)*scale-ceiling*BigInt(d)
  if (exact) assert.equal(delta,0n)
  else assert.ok(delta<=0n,'selected price exceeds the independent witness')
}

for (const n of [2,3]) {
  const {input,a,starts,rows} = sample(n)
  const witness = rows.map(ring)
  const {cost,valid,count} = motion(a,starts,rows)
  test(`${n} mixed clusters admit the witness and reject a new endpoint contact`, async () => {
    assert.ok(valid)
    assert.equal(count,15*n+16)
    const graph = await computeAlgebraicBoolean(input)
    assert.equal(graph.points.length,count)
    assert.equal(graph.loops.length,4*n+4)
    // At t=1 the next ring's lower left corner arrives at [12,4].
    // Both rings separately admit the motion, and x separates them for t<1.
    const touching = rows.with(4,rows[4].with(1,rows[3][2]))
    assert.deepEqual(touching[4][1],[12,4])
    for (const j of [3,4]) assert.ok(motion(a,[starts[j]],[touching[j]]).valid)
    assert.equal(motion(a,starts,touching).valid,false)
    for (const budget of ['cumulative','boundary']) {
      const replay = contours => checkRoundingReplay(graph,contours,tolerance,budget)
      const proof = replay(witness)
      checkPrice(proof,cost,true)
      assert.deepEqual(replay(reorder(witness)),proof)
      assert.deepEqual(replay(reorder(touching.map(ring))),{status:'refused',reason:'unverified-replay'})
    }
  })

  for (const budget of ['cumulative','boundary']) {
    test(`${n} mixed clusters solve and reopen within the witness price (${budget})`, async () => {
      const result = await computePlanarContourApproximation(input,{budget})
      checkPrice(result,cost)
      assert.equal(result.contours.length,witness.length)
      const changed = reorder(result.contours)
      const reopened = await verifyPlanarContourApproximation(input,changed,{budget})
      const graph = await computeAlgebraicBoolean(input)
      const replay = checkRoundingReplay(graph,changed,tolerance,budget)
      for (const proof of [reopened,replay]) {
        assert.equal(proof.status,'verified_checked',proof.reason)
        for (const key of ['maxDistanceUpper','cumulativeDistanceUpper','symmetricDifferenceUpper'])
          assert.deepEqual(proof[key],result[key])
      }
      assert.equal(result.budget,budget)
      assert.equal(reopened.budget,budget)
    })
  }
}
