import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourFrame, verifyPlanarContourFrame,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkFrameCoverage } from '../packages/kjdraw-sdk/src/geometry/rounding-coverage.js'

const ring = points => ({
  closed: true, vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
})
const box = (x, y, u, v) => [[x, y], [u, y], [u, v], [x, v]]
const request = (operation, a, b) => ({ operation, tolerance: 1e-7, contours: [ring(a), ring(b)] })
const edges = rings => rings.reduce((sum, r) => sum + r.vertices.length, 0)

// In the shared budget, compare both checkers on the same directed boundaries.
function compare(input, contours, expected) {
  assert.ok(edges(input.contours) + edges(contours) <= 128)
  const proof = certifyPlanarBoolean(input, contours)
  assert.equal(proof.status, expected ? 'verified_exact' : 'unverified', proof.reason)
  assert.equal(checkFrameCoverage(input, contours), expected)
}

test('a T contact permits a native through edge but requires the shared vertex on file replay', async () => {
  const input = request('union', [[2,1],[8,1],[5,4]], box(1,2,3,4))
  compare(input, input.contours, true)
  const frame = await computePlanarContourFrame(input)
  assert.equal(frame.status, 'verified_checked', frame.reason)
  const { origin, localContours } = structuredClone(frame)
  const [x,y] = origin
  const isTip = ({point}) => point[0] + x === 3 && point[1] + y === 2
  assert.equal(localContours.flatMap(r => r.vertices).filter(isTip).length, 2)
  const through = localContours.find(r => r.vertices.some(v => v.point[0] + x === 8))
  through.vertices = through.vertices.filter(v => !isTip(v))
  assert.deepEqual(await verifyPlanarContourFrame(input, { origin, localContours }),
    { status: 'refused', reason: 'frame-mismatch' })
})

function comb(k) {
  const d = Number.MIN_VALUE
  const tip = i => [(2 * i + 1) * d, 2]
  const valley = i => [(2 * i + 2) * d, 1.75]
  const middle = [2, 2], right = [4 - 2 ** -51, 2]
  const teeth = [tip(0)], caps = []
  for (let i = 0; i < k - 1; i++) {
    teeth.push(valley(i), tip(i + 1))
    // Each narrow triangle has positive area d/4, below the binary64 range.
    caps.push([tip(i), valley(i), tip(i + 1)])
  }
  teeth.push([1, 1.75], middle, [3, 1.75], right, [3, .5], [d, .5])
  caps.push([tip(k - 1), [1, 1.75], middle], [middle, [3, 1.75], right])
  const base = [[0, 0], [4, 0], [4, 2], right, [3, .5], [d, .5], tip(0), [0, 2]]
  return {
    input: request('difference', box(0, 0, 4, 2), teeth),
    contours: [base, ...caps].map(ring),
  }
}

for (const k of [2, 21, 22, 23, 24, 25, 26, 27]) {
  test(`coverage retains every cap of the ${k}-tip difference`, () => {
    const { input, contours } = comb(k)
    assert.equal(contours.length, k + 2)
    assert.equal(edges(input.contours) + edges(contours), 5 * k + 20)
    if (k <= 21) {
      compare(input, contours, true)
      compare(input, contours.toSpliced(1, 1), false)
    } else {
      const proof = certifyPlanarBoolean(input, contours)
      assert.equal(proof.status, 'unverified')
      assert.equal(proof.reason, 'edge-budget')
      assert.equal(checkFrameCoverage(input, contours), true)
      assert.equal(checkFrameCoverage(input, contours.toSpliced(1, 1)), false)
    }
  })
}

test('equal cap counts and equal total area cannot conceal a missing subnormal cap', () => {
  const { input, contours } = comb(27)
  const changed = structuredClone(contours)
  changed[13] = structuredClone(changed[12])
  assert.equal(checkFrameCoverage(input, changed), false)
  const flipped = structuredClone(contours)
  flipped[13].vertices.reverse()
  assert.equal(checkFrameCoverage(input, flipped), false)
  const shifted = structuredClone(contours)
  shifted[13].vertices[1].point[0] += Number.MIN_VALUE
  assert.equal(checkFrameCoverage(input, shifted), false)
})

const outer = box(0, 0, 8, 8), inner = box(2, 2, 6, 6)
const hole = inner.toReversed()

test('a contained operand gives a hole only for difference', () => {
  const input = request('difference', outer, inner)
  compare(input, [ring(outer), ring(hole)], true)
  compare(input, [ring(outer), { ...ring(hole), hole: false }], false)
  compare(input, [ring(outer)], false)
  compare(input, [ring(outer), ring(inner)], false)
  compare(input, [ring(outer.toReversed()), ring(hole)], false)
  compare(request('union', outer, inner), [ring(outer)], true)
  compare(request('intersection', outer, inner), [ring(inner)], true)
})

test('an intersection needs both exact cuts even when the input winding is reversed', () => {
  const input = request('intersection', outer.toReversed(), box(4, -2, 10, 6))
  compare(input, [ring(box(4, 0, 8, 6))], true)
  compare(input, [ring([[4, 0], [8, 0], [4, 6]])], false)
  compare(input, [], false)
  compare(request('intersection', outer, box(8, 2, 10, 6)), [], true)
})

test('coverage is restricted to two closed straight operands', () => {
  const input = request('union', outer, inner)
  const output = [ring(outer)]
  assert.equal(checkFrameCoverage({ ...input, contours: [ring(outer)] }, output), false)
  assert.equal(checkFrameCoverage({ ...input, contours: [...input.contours, ring(inner)] }, output), false)
  input.contours[1].closed = false
  assert.equal(checkFrameCoverage(input, output), false)
  input.contours[1].closed = true
  input.contours[1].vertices[0].bulge = .25
  assert.equal(checkFrameCoverage(input, output), false)
})

test('coincident seams and cancelling rings cannot replace a simple union boundary', () => {
  const input = request('union', outer, inner)
  compare(input, [ring(box(0, 0, 4, 8)), ring(box(4, 0, 8, 8))], false)
  compare(input, [ring(outer), ring(inner), ring(hole)], false)
  compare(input, [ring(outer), ring(outer)], false)
  compare(input, [ring(box(0, 0, 6, 5)), ring(box(2, 3, 8, 8))], false)
})

// A surrounding operand masks defects of the other input in the filled union.
// Test those defects independently in the output of a valid intersection too.
for (const [name, points] of [
  ['self-intersection', [[1, 1], [7, 6], [1, 6], [5, 1]]],
  ['nonadjacent collinear overlap', [[1, 1], [6, 1], [6, 4], [7, 4], [7, 1], [4, 1], [4, 7], [1, 7]]],
  ['repeated vertex', [[1, 1], [7, 1], [7, 7], [4, 4], [5, 6], [4, 4], [1, 7]]],
]) {
  test(`coverage rejects ${name} in either an input or a result`, () => {
    compare(request('union', outer, points), [ring(outer)], false)
    compare(request('intersection', outer, inner), [ring(points)], false)
  })
}

test('the frame edge limits include 128 output and 192 total edges', () => {
  // Subdividing a straight side changes the edge count without changing the set.
  const square = count => [
    ...Array.from({ length: count - 3 }, (_, x) => [x, 0]),
    [128, 0], [128, 128], [0, 128],
  ]
  const input = count => request('intersection', box(-1, -1, 129, 129), square(count - 4))
  const output = count => [ring(square(count))]
  assert.equal(checkFrameCoverage(input(64), output(128)), true)
  assert.equal(checkFrameCoverage(input(65), output(128)), false)
  assert.equal(checkFrameCoverage(input(8), output(129)), false)
})
