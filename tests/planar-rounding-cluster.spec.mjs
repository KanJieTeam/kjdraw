import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContours, computePlanarContourFrame, exportPlanarContourFrame,
  readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { linearFrameTrials } from '../packages/kjdraw-sdk/src/geometry/rounding.js'

const tolerance = 1e-7
const units = 'meter'
const ring = points => ({
  closed: true,
  vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
})

function sample(k, d, swap) {
  // With a wide first gap, the slanted left side can stay stationary.
  const a = [[d > tolerance ? -1 : 0, 0], [4, 0], [4, 2], [0, 2]]
  const b = Array.from({ length: 2 * k - 1 }, (_, i) => [(i + 1) * d, i % 2 ? 1.75 : 2])
  const right = 4 - 2 ** -51
  b.push([1, 1.75], [2, 2], [3, 1.75], [right, 2], [3, 0.5], [d, 0.5])
  const axes = ([x, y]) => swap ? [y, x] : [x, y]
  const input = { operation: 'difference', tolerance, contours: [ring(a.map(axes)), ring(b.map(axes))] }

  // Each valley starts its own counterclockwise triangle between adjacent tips.
  // Keep that unique start when reversing the cycles after an axis exchange.
  const cycles = [
    [a[0], [4, 0], [4, 2], [right, 2], [3, 0.5], [d, 0.5], [d, 2], [0, 2]],
    [[1, 1.75], [2, 2], [(2 * k - 1) * d, 2]],
    [[3, 1.75], [right, 2], [2, 2]],
  ]
  for (let i = 1; i < k; i++) {
    cycles.push([[2 * i * d, 1.75], [(2 * i + 1) * d, 2], [(2 * i - 1) * d, 2]])
  }
  const expected = cycles.map(([first, ...rest]) => [first, ...(swap ? rest.reverse() : rest)].map(axes))
  return { input, expected }
}

// Reconstruct world coordinates in units of 2^-1074 before comparing vertices.
const view = new DataView(new ArrayBuffer(8))
function ticks(x) {
  assert.ok(Number.isFinite(x))
  view.setFloat64(0, Math.abs(x))
  const bits = view.getBigUint64(0)
  const exponent = bits >> 52n
  const fraction = bits & ((1n << 52n) - 1n)
  const n = exponent ? ((1n << 52n) + fraction) << (exponent - 1n) : fraction
  return x < 0 ? -n : n
}

function checkWorld({ origin, localContours }, expected, label) {
  assert.equal(origin[2], 0, label)
  assert.equal(localContours.length, expected.length, label)
  const [ox, oy] = origin.map(ticks)
  const remaining = localContours.map(row => {
    assert.equal(row.closed, true, label)
    if ('hole' in row) assert.equal(row.hole, false, label)
    return row.vertices.map(({ point: [x, y, z], bulge }) => {
      assert.equal(z, 0, label)
      assert.equal(bulge, 0, label)
      return [ox + ticks(x), oy + ticks(y)]
    })
  })
  for (const target of expected) {
    const first = ([x, y]) => x === target[0][0] && y === target[0][1]
    const index = remaining.findIndex(points => points.some(first))
    assert.notEqual(index, -1, label)
    const [points] = remaining.splice(index, 1)
    const start = points.findIndex(first)
    assert.deepEqual(points.slice(start).concat(points.slice(0, start)), target, label)
  }
}

function checkFrame(frame, expected, label) {
  assert.equal(frame.status, 'verified_checked', frame.reason ?? label)
  assert.equal(frame.tolerance, tolerance, label)
  assert.equal(frame.cumulativeDistanceUpper, 0, label)
  assert.equal(frame.symmetricDifferenceUpper, 0, label)
  checkWorld(frame, expected, label)
}

test('a one-ended extension leaves the other corner fixed and rejects a changed inverse', async () => {
  const { input, expected } = sample(3, 2 ** -20, false)
  const find = (rows, x) => rows.flatMap(r => r.vertices).find(v => v.point[0] === x && v.point[1] === 2)
  const trials = linearFrameTrials(input.contours, expected.map(ring), tolerance, false)
  const trial = [...trials].find(t => find(t.contours, 5))
  assert.ok(trial)
  assert.ok(find(trial.contours, 0))
  const mapped = { ...input, contours: trial.contours }
  const result = await computePlanarContours(mapped)
  assert.equal(certifyPlanarBoolean(mapped, result.contours).status, 'verified_exact')
  assert.equal(certifyPlanarBoolean(input, trial.undo(result.contours)).status, 'verified_exact')
  const altered = structuredClone(result.contours)
  find(altered, 5).point[0] = 5 + 2 ** -50
  assert.equal(trial.undo(altered), undefined)
})

async function checkRoundTrip(input, target) {
  checkFrame(await computePlanarContourFrame(input), target, 'compute')
  for (const format of ['JSON', 'KJD', 'DXF']) {
    const file = await exportPlanarContourFrame(input, format, units)
    assert.equal(file.status, 'verified_checked', file.reason ?? format)
    checkFrame(file.frame, target, `${format} export`)
    checkWorld(await readPlanarContourFrame(file.data, format, units), target, `${format} read`)
    const verified = await verifyPlanarContourFrameFile(input, file.data, format, units)
    checkFrame(verified, target, `${format} verify`)
  }
}

for (const k of [2, 3, 4]) for (const d of [Number.MIN_VALUE, 2 ** -54, 2 ** -20]) {
  for (const swap of [false, true]) {
    test(`clustered difference retains ${k + 2} directed rings at k=${k}, d=${d}, ${swap ? 'yx' : 'xy'}`, async () => {
      const { input, expected } = sample(k, d, swap)
      const proof = certifyPlanarBoolean(input, expected.map(ring))
      assert.equal(proof.status, 'verified_exact', proof.reason)
      assert.equal(proof.symmetricDifferenceAreaBound, 0)
      await checkRoundTrip(input, expected.map(row => row.map(p => p.map(ticks))))
    })
  }
}

for (const k of [22, 27]) {
  test(`frame preserves ${k + 2} clustered rings beyond the general certificate edge budget`, async () => {
    const { input, expected } = sample(k, Number.MIN_VALUE, false)
    const contours = expected.map(ring)
    const edgeCount = rows => rows.reduce((sum, row) => sum + row.vertices.length, 0)
    assert.equal(edgeCount(input.contours), 2 * k + 9)
    assert.equal(edgeCount(input.contours) + edgeCount(contours), 5 * k + 20)
    const proof = certifyPlanarBoolean(input, contours)
    assert.equal(proof.status, 'unverified')
    assert.equal(proof.reason, 'edge-budget')

    const trials = linearFrameTrials(input.contours, contours, tolerance, false)
    const trial = [...trials].find(t => t.undo && t.contours[1].vertices[0].point[0] > Number.MIN_VALUE)
    assert.ok(trial, 'missing reversible expansion of the clustered contacts')
    const raw = await computePlanarContours({ ...input, contours: trial.contours })

    // Derive native cycles from the two input boundaries, before undoing the expansion.
    const [a, b] = trial.contours.map(row => row.vertices.map(v => v.point.slice(0, 2).map(ticks)))
    const native = [[a[0], a[1], a[2], b.at(-3), b.at(-2), b.at(-1), b[0], a.at(-1)]]
    for (let i = 1; i < b.length - 3; i += 2) native.push([b[i], b[i + 1], b[i - 1]])
    const origin = [0, 0, 0]
    checkWorld({ origin, localContours: raw.contours }, native, 'native')
    const target = expected.map(row => row.map(p => p.map(ticks)))
    const restored = trial.undo(raw.contours)
    assert.ok(restored)
    checkWorld({ origin, localContours: restored }, target, 'inverse')
    await checkRoundTrip(input, target)
  })
}

test('28 clustered tips exceed the 64-edge frame input budget', async () => {
  const { input } = sample(28, Number.MIN_VALUE, false)
  assert.equal(input.contours.reduce((sum, row) => sum + row.vertices.length, 0), 65)
  const refused = { status: 'refused', reason: 'input-budget' }
  assert.deepEqual(await computePlanarContourFrame(input), refused)
  for (const format of ['JSON', 'KJD', 'DXF']) {
    const file = await exportPlanarContourFrame(input, format, units)
    assert.deepEqual(file, refused, format)
    assert.equal('data' in file, false, format)
  }
})
