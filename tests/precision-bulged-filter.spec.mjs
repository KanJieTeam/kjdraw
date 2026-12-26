import assert from 'node:assert/strict'
import test from 'node:test'
import { polylineArea2 } from '../packages/kjdraw-sdk/src/index.js'

// Independent 170-digit references from the signed angle and the
// cubic-and-higher terms of the sine series, rounded once to binary64.
test('distinct minor and major bulges preserve signed area under reordering', () => {
  const vertices = Array.from({ length: 129 }, (_, i) => ({
    point: [i, i % 2],
    bulge: (i % 3 === 0 ? -1 : 1) * (i + 1) / 64,
  }))
  const expected = 17430.84882788651
  for (const shift of [0, 1, 64, 128]) {
    const v = vertices.slice(shift).concat(vertices.slice(0, shift))
    const reversed = v.map((vertex, i) => ({
      point: vertex.point,
      bulge: -v[(i + v.length - 1) % v.length].bulge,
    })).reverse()
    assert.equal(polylineArea2(v), expected)
    assert.equal(polylineArea2(reversed), -expected)
  }
})

test('adjacent opposite bulges refine when the first interval spans rounding bins', () => {
  for (const [b, expected] of [
    [0.125, 9.338274364726412e-18],
    [0.5, 4.2261831048438894e-17],
    [1, 1.1102230246251565e-16],
    [2, 3.692495027367482e-16],
    [8, 5.588565422546504e-15],
  ]) {
    const next = b * (1 + Number.EPSILON)
    const vertices = [{ point: [0, 0], bulge: next }, { point: [1, 0], bulge: -b }]
    assert.equal(polylineArea2(vertices), expected)
  }
})
