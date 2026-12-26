import assert from 'node:assert/strict'
import test from 'node:test'
import { computeAlgebraicBoolean } from '../packages/kjdraw-sdk/src/index.js'
import { checkReplayMotion, checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 12e6, ulp = 2 ** -29, tolerance = 1e-7
const a = [[-3,-5],[-1,1],[4,-3],[-6,6],[12,0],[13,-24],[-7,-24]]
const b = [[-12,-8],[16,12],[14,11],[-14,-9]]
const q = [[-2,0],[-1,0],[0,1],[-1,1]]
const r = [[1,0],[3,2],[2,3],[0,0]]
const ring = row => ({
  closed: true,
  vertices: row.map(([x,y]) => ({ point: [origin + x*ulp, origin + y*ulp, 0], bulge: 0 })),
})
const input = { operation: 'intersection', tolerance, contours: [ring(a), ring(b)] }
const rotate = (row, i) => row.slice(i).concat(row.slice(0, i))
const abs = x => x < 0n ? -x : x
const sub = ([x,y],[u,v]) => [x-u,y-v]
const det = ([x,y],[u,v]) => x*v - y*u
const side = (p,i,j,k) => det(sub(p[j],p[i]), sub(p[k],p[i]))

// Compute all eight crossings from the input edges, independently of graph order.
// The reduced coordinate denominators divide 16, 53, 113 and 22.
const D = 16n * 53n * 113n * 11n, scale = D << 29n
function cut(i,j) {
  const p = a[i].map(BigInt), z = b[j].map(BigInt)
  const u = sub(a[i+1].map(BigInt),p), v = sub(b[j+1].map(BigInt),z)
  const n = det(sub(z,p),v), d = det(u,v)
  for (const t of [n, det(sub(z,p),u)]) assert.ok(t*d > 0n && abs(t) < abs(d))
  return p.map((x,k) => {
    assert.equal(u[k]*n*D % d, 0n)
    return x*D + u[k]*n*D/d
  })
}
const source = [0,2].map(i => [cut(i,0), cut(i+1,0), cut(i+1,2), cut(i,2)])
const edges = Array.from({ length: 4 }, (_,from) => ({ from, to: (from+1)%4 }))
const both = edges.concat(edges.map(({from,to}) => ({ from: from+4, to: to+4 })))
const grid = row => row.map(p => p.map(x => BigInt(x)*D))
const combine = (p,q,s,t) => p.map((v,i) => v.map((x,j) => s*x + t*q[i][j]))

function rotations(p, row) {
  return row.map((_,start) => {
    const target = grid(rotate(row,start))
    const delta = p.map((v,i) => sub(v,target[i]).map(abs))
    const fits = delta.flat().every(x => x < D)
    const local = checkReplayMotion(p,target,edges)
    return { start, target, fits, local }
  })
}

// A moving point stays strictly right of a moving edge if all three
// coefficients of its homogeneous quadratic orientation are negative.
function separates(p,z,i,other) {
  const mid = combine(p,z,1n,1n)
  for (let k = other; k < other+4; k++) {
    const turn = row => side(row,i,i+1,k)
    const a = turn(p), c = turn(z), b = turn(mid)-a-c
    assert.ok(a < 0n && b < 0n && c < 0n)
  }
}

test('only one locally valid rotation survives joint motion with the neighboring ring', async () => {
  const p = source.flat(), candidates = []
  for (const [left,right] of [[q,r],[r,q]]) {
    const first = rotations(source[0],left), second = rotations(source[1],right)
    const starts = rows => rows.filter(x => x.fits && x.local).map(x => x.start)
    assert.deepEqual(starts(first), left === q ? [0,1] : [])
    assert.deepEqual(starts(second), right === r ? [0] : [])
    for (const x of first) for (const y of second) {
      const target = x.target.concat(y.target)
      const joint = checkReplayMotion(p,target,both)
      if (!x.fits || !y.fits || !x.local || !y.local) continue
      const costs = p.map((v,i) => {
        const [dx,dy] = sub(v,target[i])
        return abs(dx) + abs(dy)
      })
      candidates.push({ target, joint, sum: costs.reduce((a,b) => a+b), max: costs.reduce((a,b) => a>b ? a : b) })
    }
  }
  assert.deepEqual(candidates.map(c => [c.joint,c.sum]), [[true,9523132n],[false,8618228n]])
  const [good,cheap] = candidates

  // The cheaper rotation crosses the neighbor at t=3/10. For the other
  // rotation, edges 1->2 and 6->7 separate the rings on successive halves.
  const hit = combine(p,cheap.target,7n,3n)
  assert.ok(side(hit,0,1,7)*side(hit,0,1,4) < 0n)
  assert.ok(side(hit,7,4,0)*side(hit,7,4,1) < 0n)
  const mid = combine(p,good.target,1n,1n)
  separates(combine(p,p,1n,1n),mid,1,4)
  separates(mid,combine(good.target,good.target,1n,1n),6,0)

  const graph = await computeAlgebraicBoolean(input)
  const rows = [ring(q),ring(r)], changed = [ring(rotate(r,2)),ring(rotate(q,1))]
  for (const budget of ['cumulative','boundary']) {
    const proof = checkRoundingReplay(graph,rows,tolerance,budget)
    assert.equal(proof.status, 'verified_checked', proof.reason)
    assert.deepEqual(checkRoundingReplay(graph,changed,tolerance,budget), proof)
    for (const [bound,cost] of [[proof.cumulativeDistanceUpper,good.sum],[proof.maxDistanceUpper,good.max]])
      assert.equal(BigInt(bound.n)*scale, BigInt(bound.d)*cost)
  }
  // Only the crossing assignment fits this tighter cumulative limit.
  assert.ok(cheap.sum < 9n*D && 9n*D < good.sum)
  assert.deepEqual(checkRoundingReplay(graph,rows,9*ulp,'cumulative'),
    { status: 'refused', reason: 'unverified-replay' })
})
