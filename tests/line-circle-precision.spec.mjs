import assert from 'node:assert/strict'
import test from 'node:test'
import { intersectLineCircle2 as intersect, KJTolerance, KJValidationError } from '../packages/kjdraw-sdk/src/index.js'

const tight = { tolerance: new KJTolerance({ absolute: 1e-30, relative: 1e-30, angular: 1e-30 }) }

function expect(result, points, parameters) {
  assert.deepEqual(result, {
    kind: points.length ? 'point' : 'none',
    points,
    parametersA: parameters,
    parametersB: [],
  })
}

for (const [name, options] of [['default', {}], ['tight', tight]]) {
  for (const [radius, y, roots] of [[1, 0, [-1, 1]], [1, 1, [0]], [1, 2, []], [17, 0, [-17, 17]]]) {
    test(`long segment and small circle, r=${radius}, y=${y}, ${name} tolerance`, () => {
      const length = 2 ** 29
      const square = BigInt(radius) ** 2n - BigInt(y) ** 2n
      assert.equal(roots.length, square < 0n ? 0 : square === 0n ? 1 : 2)
      for (const x of roots) assert.equal(BigInt(x) ** 2n, square)
      expect(intersect([-length, y], [length, y], [0, 0], radius, options),
        roots.map(x => [x, y]), roots.map(x => (x + length) / (2 * length)))
    })
  }
}

test('translated 3-4-5 diameters preserve point order and exact binary parameters', () => {
  const length = 2 ** 26
  for (const [cx, cy] of [[0, 0], [99e6, -99e6], [2 ** 50, 2 ** 49]]) {
    for (const [x, y] of [[3, 4], [-3, -4], [4, -3], [-4, 3]]) {
      const at = t => [cx + x * t, cy + y * t]
      for (const k of [1, 17, 255]) {
        expect(intersect(at(-length), at(length), [cx, cy], 5 * k),
          [at(-k), at(k)], [.5 - k / (2 * length), .5 + k / (2 * length)])
      }
    }
  }
})

test('single-ulp offsets around tangency have different exact root counts', () => {
  const below = 1 - 2 ** -53, above = 1 + 2 ** -52
  // 1 - below^2 = 2^-52 * (1 - 2^-54). The positive root rounds to 2^-26.
  const x = 2 ** -26
  expect(intersect([-1, below], [1, below], [0, 0], 1),
    [[-x, below], [x, below]], [.5 - x / 2, .5 + x / 2])
  expect(intersect([-1, above], [1, above], [0, 0], 1), [], [])
})

test('radical coordinates are rounded independently of the parameter', () => {
  const length = 2 ** 80
  // Ordered roots -1 +/- sqrt(2). Rounding sqrt(2) before the addition
  // yields a different binary64 value for the positive root.
  expect(intersect([-length, .5], [length, .5], [-1, 0], 1.5),
    [[-2.414213562373095, .5], [.41421356237309503, .5]], [.5, .5])
  // -1 + sqrt(1 - y^2) = -y^2 / (1 + sqrt(1 - y^2)).
  const y = 2 ** -500
  expect(intersect([-length, y], [length, y], [-1, 0], 1),
    [[-2, y], [-(2 ** -1001), y]], [.5, .5])
  const tiny = Number.MIN_VALUE
  expect(intersect([-length, 0], [length, 0], [0, 0], tiny),
    [[-tiny, 0], [tiny, 0]], [.5, .5])
})

test('the line, ray and segment domains honor tolerance before rounding a root', () => {
  const hit = (mode, options = {}) => intersect([0, 0], [1, 0], [1, 0], 2, { mode, ...options })
  expect(hit('line'), [[-1, 0], [3, 0]], [-1, 3])
  expect(hit('ray'), [[3, 0]], [3])
  expect(hit('segment'), [], [])
  // The positive root is 1 + 2^-80, rounds to 1, and exceeds the tight domain.
  expect(intersect([0, 0], [1, 0], [1, 0], 2 ** -80, tight), [[1, 0]], [1])
  expect(intersect([0, 0], [1, 0], [1 + 2 ** -32, 0], 0), [[1 + 2 ** -32, 0]], [1 + 2 ** -32])
  expect(intersect([0, 0], [1, 0], [1 + 2 ** -32, 0], 0, tight), [], [])
})

test('unrepresentable pairs, invalid radii and degenerate lines fail explicitly', () => {
  assert.throws(() => intersect([0, 0], [2, 0], [1, 0], 2 ** -80), /distinct finite points/)
  assert.throws(() => intersect([0, 0], [1, 0], [0, 0], -1), KJValidationError)
  assert.throws(() => intersect([1, 1], [1, 1], [0, 0], 1), KJValidationError)
  assert.throws(() => intersect([0, 0], [1e-6, 0], [0, 0], 1), KJValidationError)
})
