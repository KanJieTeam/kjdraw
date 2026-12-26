import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

function grid(m, n, visit) {
  for (let i = 0; i < m; ++i) {
    for (let j = 0; j < n; ++j) visit(6 * (2 * i - m + 1), 8 * (2 * j - n + 1))
  }
}

function disk(x, y, radius, bulge) {
  return {
    closed: true,
    vertices: [-radius, radius].map((dx) => ({ point: [x + dx, y, 0], bulge })),
  }
}

// Integrate each disk in its own nearest-center cell. Each internal
// bisector removes two caps. Beyond r=10 the caps overlap at the four
// corners around every interior grid junction.
function check(out, m, n, sign, d) {
  const r = 4 + d
  const cap = (h) => r * r * Math.acos(h / r) - h * Math.sqrt(r * r - h * h)
  const count = (m - 1) * (n - 1)
  const corner = r > 10 ? 48 - (Math.PI * r * r) / 4 + (cap(6) + cap(8)) / 2 : 0
  const union =
    m * n * Math.PI * r * r - 2 * ((m - 1) * n * cap(6) + (n - 1) * m * cap(8)) + 4 * count * corner
  const area = sign > 0 ? union : Math.PI * (160 - d) ** 2 - union
  assert.ok(Math.abs(out.area - area) < 1e-7, 'whole region area')
  const gaps = d < 6 ? count : 0
  const holes = out.contours.filter((p) => p.hole).length
  assert.deepEqual([out.contours.length - holes, holes], sign > 0 ? [1, gaps] : [1 + gaps, 1])
  if (!gaps) return

  // Match every pocket by its four axis intercepts, independently of
  // output order. Total area alone cannot identify a missing pocket.
  const q = (6 - d) * (10 + r)
  const x = q / (6 + Math.sqrt(r * r - 64))
  const y = q / (8 + Math.sqrt(r * r - 36))
  const t = 2 * Math.asin(Math.hypot(x, y) / (2 * r))
  const segment = t < 0.001 ? t ** 3 * (1 / 6 - (t * t) / 120) : t - Math.sin(t)
  const target = -sign * 2 * (x * y - r * r * segment)
  const candidates = new Set(out.contours.filter((p) => p.hole === sign > 0))
  grid(m - 1, n - 1, (cx, cy) => {
    const tips = [
      [x, 0],
      [0, y],
      [-x, 0],
      [0, -y],
    ]
    const match = [...candidates].find(({ vertices }) =>
      tips.every(([u, v]) =>
        vertices.some(({ point: [a, b] }) => Math.hypot(a - cx - u, b - cy - v) < 1e-11),
      ),
    )
    assert.ok(match, `missing pocket near (${cx}, ${cy}) at ${d}`)
    assert.ok(
      match.vertices.every((v) => sign * v.bulge > 0),
      'native pocket arcs',
    )
    assert.ok(Math.abs(match.area / target - 1) < 1e-5, 'individual pocket area')
    candidates.delete(match)
  })
}

for (const [m, n] of [
  [2, 3],
  [3, 3],
  [4, 5],
  [5, 8],
]) {
  for (const sign of [-1, 1]) {
    for (const [power, tolerance] of [
      [23, 1e-7],
      [24, 1e-7],
      [27, 1e-9],
    ]) {
      test(`offset lattice ${m}x${n}, sign ${sign}, clearance 2^-${power}`, async () => {
        const initial = sign < 0 ? [disk(0, 0, 160, 1)] : []
        grid(m, n, (x, y) => initial.push(disk(x, y, 4, sign)))
        const near = 6 - 2 ** -power
        for (const path of [[near], [4.5, 5, 5.5, near, 6.25]]) {
          let contours = initial
          let previous = 0
          for (const d of path) {
            const distance = sign * (d - previous)
            const out = await computePlanarContours({
              operation: 'offset',
              contours,
              distance,
              tolerance,
            })
            check(out, m, n, sign, d)
            contours = out.contours.map(({ vertices }) => ({ closed: true, vertices }))
            previous = d
          }
        }
      })
    }
  }
}
