import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourFrame, exportPlanarContourFrame,
  readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { contractOuterLevels, fitOuterLevel } from '../packages/kjdraw-sdk/src/geometry/rounding-levels.js'

const tiny = Number.MIN_VALUE
const tolerance = 1e-7
const limit = tolerance / (32 * Number.EPSILON)
const ring = points => ({
  closed: true,
  vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
})

// Count units of 2^-1074 so that adding an origin cannot hide a lost low bit.
const view = new DataView(new ArrayBuffer(8))
function ticks(x) {
  assert.ok(Number.isFinite(x))
  view.setFloat64(0, Math.abs(x))
  const bits = view.getBigUint64(0), e = bits >> 52n
  const fraction = bits & ((1n << 52n) - 1n)
  const value = e ? ((1n << 52n) + fraction) << (e - 1n) : fraction
  return x < 0 ? -value : value
}

function turn([[x, y], [u, v], [a, b]]) {
  return (u - x) * (b - y) - (v - y) * (a - x)
}

function checkCycle({ origin, localContours }, expected) {
  assert.equal(origin[2], 0)
  assert.equal(localContours.length, 1)
  const [loop] = localContours
  assert.equal(loop.closed, true)
  if ('hole' in loop) assert.equal(loop.hole, false)
  assert.equal(loop.vertices.length, 3)
  const [ox, oy] = origin.map(ticks)
  const points = loop.vertices.map(({ point: [x, y, z], bulge }) => {
    assert.equal(z, 0)
    assert.equal(bulge, 0)
    return [ox + ticks(x), oy + ticks(y)]
  })
  assert.ok(turn(points) > 0n)
  const target = expected.map(p => p.map(ticks))
  const start = points.findIndex(([x, y]) => x === target[0][0] && y === target[0][1])
  assert.notEqual(start, -1)
  assert.deepEqual(points.slice(start).concat(points.slice(0, start)), target)
}

function checkPath(a, b, factor, r, swap) {
  const sources = [ring(a), ring(b)], output = [ring(b)]
  const fit = fitOuterLevel(sources, output, limit, ticks)
  const divide = x => x === tiny ? x : x / factor
  // The first edge supports y = r*x before swapping. At the fixed tip,
  // contracting X first reverses the sign or reaches zero at r = 1/F.
  const edge = swap ? a.slice(1) : a.slice(0, 2)
  const signAt = axis => {
    const moved = edge.map(p => p.map((x, k) => ticks(k === axis ? divide(x) : x)))
    return turn([...moved, [1n, 1n]])
  }
  const bad = signAt(swap ? 1 : 0), good = signAt(swap ? 0 : 1)
  assert.ok(good > 0n)
  if (r === 1 / factor) assert.equal(bad, 0n)
  else assert.ok(bad < 0n)

  if (r === 1) {
    // Both single-axis paths break equality. Simultaneous motion keeps
    // both endpoints on x = y throughout, with the entire output fixed.
    assert.equal(signAt(-1), 0n)
    assert.equal(fit, undefined)
    const joint = contractOuterLevels(sources, output, limit, ticks)
    assert.ok(joint)
    assert.deepEqual(joint.contours, [ring(a.map(p => p.map(divide))), ring(b)])
    assert.deepEqual(joint.mapped, output)
    assert.deepEqual(joint.undo(joint.mapped), output)
  } else {
    assert.ok(signAt(-1) > 0n)
    assert.ok(fit)
    assert.deepEqual(fit.contours, [a, b].map(row => ring(row.map(p => p.map(divide)))))
    assert.deepEqual(fit.mapped, [ring(b.map(p => p.map(divide)))])
    assert.deepEqual(fit.undo(fit.mapped), output)
  }
}

for (const [M, factor] of [[2 ** 27, 16], [1e9, 128]]) {
  for (const r of [0.5, 1 / factor, 1]) for (const swap of [false, true]) {
    test(`diagonal intersection at M=${M}, r=${r}, swap=${swap}`, async () => {
      const orient = row => swap ? row.toReversed().map(([x, y]) => [y, x]) : row
      const a = orient([[-M, -M * r], [M / 2, M * r / 2], [-M, M]])
      const b = orient([[tiny, tiny], [2, 2], [tiny, 2]])
      checkPath(a, b, factor, r, swap)
      const request = { operation: 'intersection', tolerance, contours: [ring(a), ring(b)] }
      const proof = certifyPlanarBoolean(request, [ring(b)])
      assert.equal(proof.status, 'verified_exact', proof.reason)
      assert.equal(proof.symmetricDifferenceAreaBound, 0)
      const frame = await computePlanarContourFrame(request)
      assert.equal(frame.status, 'verified_checked', frame.reason)
      assert.equal(frame.tolerance, tolerance)
      assert.equal(frame.cumulativeDistanceUpper, 0)
      assert.equal(frame.symmetricDifferenceUpper, 0)
      checkCycle(frame, b)
      for (const format of ['JSON', 'KJD', 'DXF']) {
        const file = await exportPlanarContourFrame(request, format, 'meter')
        assert.equal(file.status, 'verified_checked', file.reason ?? format)
        assert.deepEqual(file.frame, frame, format)
        checkCycle(await readPlanarContourFrame(file.data, format, 'meter'), b)
        assert.deepEqual(await verifyPlanarContourFrameFile(request, file.data, format, 'meter'), frame, format)
      }
    })
  }
}

test('simultaneous contraction rejects an interior tangency with two positive endpoints', () => {
  // In units of 2^20 the remote levels shrink by 16. With x = 4 the
  // signed double area at time s is (44 - 45s)^2, zero only at 44/45.
  const shape = (x, divisor) => [[x, 144 / divisor], [-48 / divisor, 4], [0, 96 / divisor]]
  const rows = (x, divisor) => [ring(shape(x, divisor).map(p => p.map(v => v * 2 ** 20)))]
  const attempt = x => {
    const source = rows(x, 1)
    return contractOuterLevels(source, source, limit, ticks)
  }
  assert.equal(turn(shape(4, 1)), 1936)
  assert.equal(turn(shape(4, 12)), 0)
  assert.equal(turn(shape(4, 16)), 1)
  assert.equal(attempt(4), undefined)
  assert.deepEqual(attempt(3)?.mapped, rows(3, 16))
})

test('a negative mixed coefficient permits strictly positive motion but never an interior zero', () => {
  for (const [points,coefficients] of [
    [[[-8,-5],[-6,-1],[-2,8]], [2,-1,1]],
    [[[-10,-3],[-8,0],[-3,8]], [1,-2,1]],
    [[[-8,-5],[4,2],[10,6]], [6,-5,1]],
  ]) {
    const destination = points.map(p => p.map(x => Math.abs(x) > 5 ? x/2 : x))
    const mid = points.map((p,i) => p.map((x,j) => (x+destination[i][j])/2))
    const a = turn(points), c = turn(destination), b = 4*turn(mid)-a-c
    assert.deepEqual([a,b,c],coefficients)
    const source = [ring(points)]
    const trial = contractOuterLevels(source,source,5,ticks)
    if (b*b >= 4*a*c) assert.equal(trial,undefined)
    else {
      assert.deepEqual(trial.mapped,[ring(destination)])
      assert.deepEqual(trial.undo(trial.mapped),source)
    }
  }
})
