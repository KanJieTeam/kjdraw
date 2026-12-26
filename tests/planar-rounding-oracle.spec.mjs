import assert from 'node:assert/strict'
import test from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import * as sdk from '../packages/kjdraw-sdk/src/index.js'
import { checkCells } from '../scripts/benchmarks/planar/algebraic-graph-check.mjs'
import { roundingCases } from './planar-rounding-cases.mjs'

// Both families have exact local coordinates in units of 2^-29. Translate
// only the inputs to binary64. Translating the answers would lose the cuts.
const scale = 1n << 29n
const ticks = x => BigInt(x * Number(scale))
const abs = x => x < 0n ? -x : x
const sign = x => x < 0n ? -1 : x > 0n ? 1 : 0

function analyticCase({label,request}) {
  const [family,shift,k,rotated] = label.split('/')
  const origin = ticks(Number(shift))
  const local = (x,y) => rotated === 'true' ? [y-origin,-x] : [x-origin,y]
  const ulp = 2**(Math.floor(Math.log2(Math.abs(Number(shift))))-52)
  const h = Number(k)*ulp / (family === 'cross' ? 8 : 16)
  const answer = family === 'cross' ? [
    // The notch cuts the band at x = +/-(y+h).
    [[-5,0],[-h,0],[-3-h,3],[-5,3]],
    [[h,0],[5,0],[5,3],[3+h,3]]
  ] : [
    // x = y/4+h cuts y = -6, y = x-h, y = 2x and y = 4, in order.
    [[-5,-6],[-1.5+h,-6],[h,0],[0,-h],[-2,-4],[2*h,4*h],[1+h,4],[-5,4]]
  ]
  const exact = answer.map(r => r.map(p => p.map(ticks)))
  const limit = BigInt(Math.floor(request.tolerance*Number(scale)))
  return {label, request, local, exact, step:ticks(ulp), limit}
}

// Match oriented cycles up to a change of first vertex and component order.
function canonical(rings) {
  const compare = ([x,y],[u,v]) => sign(x-u) || sign(y-v)
  return rings.map(r => {
    const first = r.reduce((a,b) => compare(a,b) < 0 ? a : b)
    const i = r.indexOf(first)
    return r.slice(i).concat(r.slice(0,i))
  }).sort((a,b) => compare(a[0],b[0]))
}

async function checkSource({request, local, exact}) {
  const graph = await sdk.computeAlgebraicBoolean(request)
  const contours = request.contours.map(r => r.vertices.map(({point:[x,y],bulge}) => [x,y,bulge]))
  checkCells({operation:request.operation, contours},graph)
  assert.deepEqual(graph.holes,exact.map(() => false))
  const points = graph.points.map(p => {
    assert.equal(BigInt(p.u),0n)
    assert.equal(BigInt(p.v),0n)
    const d = BigInt(p.w) << BigInt(Math.max(0,-graph.exponent))
    const coordinate = s => {
      const n = BigInt(s) * scale << BigInt(Math.max(0,graph.exponent))
      assert.equal(n % d,0n)
      return n / d
    }
    return local(coordinate(p.x),coordinate(p.y))
  })
  assert.deepEqual(canonical(graph.loops.map(loop => loop.map(i => points[graph.edges[i].from]))),exact)
}

// Only x moves in this frame. At a vertex height, the order of vertices
// and their sides relative to spanning edges are affine tests in time.
// Preserving these strict signs rules out vertex/edge contacts throughout
// the motion, including horizontal edges. Turns are affine as well.
function topology(rings) {
  const points = rings.flat(), signs = []
  for (const r of rings) for (const [i,[x,y]] of r.entries()) {
    const [u,v] = r[(i+1)%r.length]
    const side = ([a,b]) => sign((u-x)*(b-y) - (v-y)*(a-x))
    signs.push(side(r.at(i-1)))
    for (const p of points) {
      if (p[1] === y) signs.push(sign(p[0]-x))
      if ((p[1]-y)*(p[1]-v) < 0n) signs.push(side(p))
    }
  }
  return signs
}

// Four off-grid abscissas, two neighboring world values each. Enumerate
// all assignments without using the SDK's search, graph IDs or tie order.
function neighbors({exact,step}) {
  const signature = topology(exact), valid = []
  for (let mask=0; mask<16; ++mask) {
    let bit = 0, sum = 0n, max = 0n
    const rings = exact.map(r => r.map(([x,y]) => {
      const rem = (x % step + step) % step
      if (!rem) return [x,y]
      const dx = (mask & (1 << bit++)) ? step-rem : -rem
      sum += abs(dx)
      if (abs(dx) > max) max = abs(dx)
      return [x+dx,y]
    }))
    assert.equal(bit,4)
    if (isDeepStrictEqual(topology(rings),signature)) valid.push({rings,sum,max})
  }
  return valid
}

// At each height the difference of the two indicators has jumps s_i at
// x_i, summing to zero. Integrating its square along x gives the XOR width
// -sum_{i<j} s_i s_j |x_i-x_j| (expand the products of step functions).
// Integrate each pair over its common y range. This counts overlapping
// sweeps correctly, even when the old and new edges cross in the interior.
function xorArea(exact, rounded) {
  const edges = []
  for (const [rings,weight] of [[exact,1n],[rounded,-1n]]) {
    for (const r of rings) for (const [i,[x,y]] of r.entries()) {
      const [u,v] = r[(i+1)%r.length]
      if (v === y) continue
      const s = v > y ? 1n : -1n
      edges.push({lo:y<v ? y : v, hi:y<v ? v : y, jump:-s*weight,
        d:abs(v-y), at:t => s*(x*(v-t) + u*(t-y))})
    }
  }
  let n = 0n, d = 1n
  for (const [i,a] of edges.entries()) for (const b of edges.slice(0,i)) {
    const lo = a.lo > b.lo ? a.lo : b.lo, hi = a.hi < b.hi ? a.hi : b.hi
    if (lo >= hi) continue
    const gap = t => a.at(t)*b.d - b.at(t)*a.d
    const l = gap(lo), h = gap(hi), total = abs(l)+abs(h)
    // A trapezoid, or two triangles split at the zero of the affine gap.
    const crosses = l*h < 0n
    const top = (hi-lo) * (crosses ? l*l+h*h : total)
    const bottom = 2n*a.d*b.d * (crosses ? total : 1n)
    n = n*bottom - a.jump*b.jump*top*d
    d *= bottom
  }
  return {n,d:d*scale*scale}
}

function rational({n,d}) {
  assert.match(n,/^\d+$/)
  assert.match(d,/^[1-9]\d*$/)
  return {n:BigInt(n),d:BigInt(d)}
}

function checkReport({request,local,exact}, valid, result) {
  assert.equal(result.status,'verified_checked',result.reason)
  const rings = canonical(result.contours.map(r => {
    assert.equal(r.closed,true)
    assert.equal(r.hole,false)
    return r.vertices.map(({point,bulge}) => {
      assert.equal(bulge,0)
      assert.equal(point.length,3)
      assert.equal(point[2],0)
      return local(ticks(point[0]),ticks(point[1]))
    })
  }))
  const match = valid.find(candidate => isDeepStrictEqual(candidate.rings,rings))
  assert.ok(match,'world cycles must be a topology-preserving neighbor')
  for (const [field,distance] of [['maxDistanceUpper',match.max],['cumulativeDistanceUpper',match.sum]]) {
    const {n,d} = rational(result[field])
    assert.equal(n*scale,distance*d,field)
  }
  const area = xorArea(exact,rings)
  const upper = rational(result.symmetricDifferenceUpper)
  assert.ok(area.n > 0n && area.n*upper.d <= upper.n*area.d,'symmetric difference bound')

  const proof = sdk.certifyPlanarBoolean(request,result.contours)
  assert.equal(proof.status,'unverified')
  assert.equal(proof.reason,'cell-disagreement')
  assert.equal(proof.symmetricDifferenceAreaBound,undefined)
  const {lowerCoefficient,upperCoefficient,exponent} = proof.differenceArea
  const num = area.n << BigInt(Math.max(0,-exponent))
  const den = area.d << BigInt(Math.max(0,exponent))
  assert.ok(BigInt(lowerCoefficient)*den <= num && num <= BigInt(upperCoefficient)*den)
  return match
}

function refused(result) {
  assert.equal(result.status,'refused')
  assert.match(result.reason,/\S/)
}

const cases = roundingCases().map(analyticCase)

test('18 exact linear graphs and independently feasible world budgets', async t => {
  let cumulative = 0, boundary = 0
  for (const sample of cases) await t.test(sample.label,async () => {
    await checkSource(sample)
    const valid = neighbors(sample)
    const {limit} = sample
    if (valid.some(c => c.sum <= limit)) ++cumulative
    if (valid.some(c => c.max <= limit)) ++boundary
  })
  assert.deepEqual([cases.length,cumulative,boundary],[18,10,18])
})

test('world approximation and replay obey cumulative and explicit boundary budgets', async t => {
  for (const sample of cases) await t.test(sample.label,async () => {
    const {request,limit} = sample, valid = neighbors(sample)
    const cumulative = valid.some(c => c.sum <= limit)
    for (const options of [undefined,{budget:'boundary'}]) {
      const result = await sdk.computePlanarContourApproximation(request,options)
      if (!options && !cumulative) {
        refused(result)
        continue
      }
      const {max,sum} = checkReport(sample,valid,result)
      assert.ok((options ? max : sum) <= limit)
      const reopened = JSON.parse(JSON.stringify(result.contours))
      const replay = await sdk.verifyPlanarContourApproximation(request,reopened,options)
      assert.equal(replay.status,'verified_checked',replay.reason)
      for (const key of ['contours','maxDistanceUpper','cumulativeDistanceUpper','symmetricDifferenceUpper'])
        assert.deepEqual(replay[key],result[key])
      if (options && !cumulative) {
        assert.ok(sum > limit)
        refused(await sdk.verifyPlanarContourApproximation(request,reopened))
      }
      // A nearby but different boundary cannot inherit this check.
      reopened[0].vertices[0].point[0] += 2**-20
      refused(await sdk.verifyPlanarContourApproximation(request,reopened,options))
    }
  })
})
