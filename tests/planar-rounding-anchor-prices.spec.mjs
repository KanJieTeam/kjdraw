import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, verifyPlanarContourApproximation,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 99e6, ulp = 2 ** -26, tolerance = 1e-7
const a = [[6,-4],[-1,1],[-5,4],[2,-1],[12,-8],[12,64],[16,14],
  [20,21],[24,18],[28,25],[32,22],[36,76],[36,-15],[0,-15]]
const b = [[-2,-2],[4,3],[10,-4],[38,10],[38,27],[10,13],[5,4],[-1,-1]]
const ring = row => ({
  closed: true,
  vertices: row.map(([x,y]) => ({ point: [origin+x*ulp,origin+y*ulp,0], bulge: 0 })),
})
const input = { operation:'intersection', tolerance, contours:[ring(a),ring(b)] }
const square = [[0,0],[1,0],[1,1],[0,1]]
const saw = [[12,14],[12,-3],[36,9],[36,26],[32,24],[32,22],[30,23],
  [26,21],[24,18],[22,19],[18,17],[16,14],[16,16]]
const old = [ring(square),ring(saw)]
const witness = [ring(square),ring(saw.with(6,[31,23]))]
const rotate = (row,i) => row.slice(i).concat(row.slice(0,i))
const reorder = rows => rows.toReversed().map(({vertices},i) =>
  ({ closed:true, vertices:rotate(vertices,i+1) }))

// Solve the crossing edge pairs directly in units of ulp/65.
const D = 65n, scale = D << 26n
const abs = x => x < 0n ? -x : x
const sub = ([x,y],[u,v]) => [x-u,y-v]
const det = ([x,y],[u,v]) => x*v-y*u
const grid = p => p.map(x => BigInt(x)*D)
function cut(i,j) {
  const p = a[i].map(BigInt), q = b[j].map(BigInt)
  const u = sub(a[i+1].map(BigInt),p), v = sub(b[j+1].map(BigInt),q)
  const numerator = det(sub(q,p),v), denominator = det(u,v)
  for (const t of [numerator,det(sub(q,p),u)])
    assert.ok(t*denominator > 0n && abs(t) < abs(denominator))
  return p.map((x,k) => {
    const n = u[k]*numerator*D
    assert.equal(n % denominator,0n)
    return x*D + n/denominator
  })
}
const small = [cut(0,6),cut(0,0),cut(2,0),cut(2,6)]
const large = [cut(4,4),cut(4,2),cut(11,2),cut(11,4),cut(10,4),grid(a[10]),
  cut(9,4),cut(8,4),grid(a[8]),cut(7,4),cut(6,4),grid(a[6]),cut(5,4)]

// Independent sufficient motion certificate for these two rings. A turn in
// homogeneous time is A*s²+B*s*t+C*t². Use its strict sign throughout,
// including the endpoints, to separate nonadjacent edges with overlapping x.
function certifyMotion(p,q) {
  const mid = p.map(([x,y],i) => [x+q[i][0],y+q[i][1]])
  function side(i,j,k) {
    const value = r => det(sub(r[j],r[i]),sub(r[k],r[i]))
    const A = value(p), C = value(q), B = value(mid)-A-C
    if (A*C <= 0n || (A*B < 0n && B*B >= 4n*A*C)) return 0
    return A > 0n ? 1 : -1
  }
  const next = i => (i+1)%p.length
  for (let i=0; i<p.length; i++) {
    const j = next(i)
    assert.notEqual(side(i,j,next(j)),0)
    for (let k=i+2; k<p.length; k++) {
      const l = next(k)
      if (l === i) continue
      const left = [p[i],p[j],q[i],q[j]], right = [p[k],p[l],q[k],q[l]]
      const before = (u,v) => u.every(([x]) => v.every(([y]) => x < y))
      assert.ok(before(left,right) || before(right,left) ||
        side(i,j,k)*side(i,j,l) === 1 || side(k,l,i)*side(k,l,j) === 1)
    }
  }
}

// Sizes fix the ring identities. Enumerate all oriented starts, independently
// of the SDK graph, ordering and correspondence search.
function prices(contours) {
  assert.deepEqual(contours.map(r => r.vertices.length).sort((x,y) => x-y),[4,13])
  function matches(p) {
    const {closed,vertices} = contours.find(r => r.vertices.length === p.length)
    assert.equal(closed,true)
    const row = vertices.map(({point:[x,y,z],bulge}) => {
      assert.equal(z,0)
      assert.equal(bulge,0)
      return grid([(x-origin)/ulp,(y-origin)/ulp])
    })
    // The rings stay inside disjoint vertical strips during interpolation.
    assert.ok([...p,...row].every(([x]) => p === small ? x <= D : x >= 12n*D))
    return row.flatMap((_,i) => {
      const q = rotate(row,i)
      const gaps = p.flatMap((v,j) => sub(q[j],v).map(abs))
      if (gaps.some(x => x >= D)) return []
      certifyMotion(p,q)
      return [gaps.reduce((x,y) => x+y)]
    })
  }
  const first = matches(small), second = matches(large)
  assert.equal(second.length,1)
  return first.map(x => x+second[0]).sort((x,y) => Number(x-y))
}

// All four strict transitions are between adjacent doubles in [2^-24,2^-23).
function adjacent(price) {
  const n = price << 76n, ticks = n/scale
  assert.ok(ticks >= 2n**52n && ticks < 2n**53n && n%scale !== 0n)
  return [Number(ticks)*2**-76,Number(ticks+1n)*2**-76]
}
const [below,first] = adjacent(422n), [lastOld,ambiguous] = adjacent(424n)
const [before,fallback] = adjacent(435n), [lastNew,again] = adjacent(437n)
const fits = (price,t) => (price << 76n) <= BigInt(t*2**76)*scale
function checkPrice(proof,price,t) {
  assert.equal(proof.status,'verified_checked',proof.reason)
  const {n,d} = proof.cumulativeDistanceUpper
  assert.ok(BigInt(d) > 0n)
  assert.equal(BigInt(n)*scale,price*BigInt(d))
  assert.ok(fits(price,t))
}

test('one ulp on the anchored saw makes only the cheaper square rotation affordable', async () => {
  assert.deepEqual(prices(old),[422n,424n])
  assert.deepEqual(prices(witness),[435n,437n])
  assert.ok(fallback < tolerance && tolerance < lastNew)
  // The small ring needs four distinct corners of one unit cell. Its two
  // rotations differ by 2 ticks. On the saw the first increase costs 13
  // ticks and any larger increase costs at least 26, ruling out other prices
  // in the tested range even before checking motion.
  const extras = large.flatMap((p,i) => sub(p,grid(saw[i])).map(abs)).flatMap(distance => {
    assert.ok(2n*distance < D)
    return distance === 0n ? [] : [D-2n*distance]
  })
  assert.deepEqual([...new Set(extras)].sort((x,y) => Number(x-y)),[13n,39n,45n,55n])
  assert.ok(!fits(422n+26n,again))
  const graph = await computeAlgebraicBoolean(input)
  const replay = (rows,t) => checkRoundingReplay(graph,rows,t,'cumulative')
  for (const order of [rows => rows,reorder]) {
    for (const [rows,price,belowPrice,firstFit,lastFit,secondFit] of [
      [old,422n,below,first,lastOld,ambiguous],
      [witness,435n,before,fallback,lastNew,again],
    ]) {
      assert.equal(replay(order(rows),belowPrice).status,'refused')
      for (const t of [firstFit,lastFit]) checkPrice(replay(order(rows),t),price,t)
      assert.equal(replay(order(rows),secondFit).reason,'ambiguous-replay')
    }
    assert.equal(replay(order(old),tolerance).reason,'ambiguous-replay')
    checkPrice(replay(order(witness),tolerance),435n,tolerance)
    assert.equal((await verifyPlanarContourApproximation(input,order(old))).status,'refused')
  }
})

async function checkSelected(request) {
  const selected = await computePlanarContourApproximation(request)
  assert.equal(selected.status,'verified_checked',selected.reason)
  assert.equal(selected.budget,'cumulative')
  assert.equal(selected.tolerance,request.tolerance)
  // Other teeth can pay the same increment. Check the selected geometry
  // against the exact cuts, then reopen that geometry in a different order.
  const feasible = prices(selected.contours).filter(price => fits(price,request.tolerance))
  assert.equal(feasible.length,1)
  checkPrice(selected,feasible[0],request.tolerance)
  const reopened = await verifyPlanarContourApproximation(request,reorder(selected.contours))
  checkPrice(reopened,feasible[0],request.tolerance)
  for (const key of ['maxDistanceUpper','symmetricDifferenceUpper'])
    assert.deepEqual(reopened[key],selected[key])
}

test('public selection and reordered readback at 1e-7', () => checkSelected(input))
test('public selection with swapped operands and shifted starts at 1e-7', () =>
  checkSelected({...input,contours:reorder(input.contours)}))

for (const [price,lo,hi,opens] of [
  [422,below,first,true], [424,lastOld,ambiguous,false],
  [435,before,fallback,true], [437,lastNew,again,false],
]) {
  test(`public cumulative selection ${opens ? 'opens' : 'closes'} at ${price}/65 ulp`, async () => {
    const short = await computePlanarContourApproximation({...input,tolerance:opens ? lo : hi})
    assert.equal(short.status,'refused')
    await checkSelected({...input,tolerance:opens ? hi : lo})
  })
}
