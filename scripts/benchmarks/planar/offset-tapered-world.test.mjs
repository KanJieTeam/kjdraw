import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const first = 5 / 8
const delta = 2 ** -30
// Exact for the local binary64 inputs here, with 6 * 152 bits in the squared terms.
const unit = 1n << 152n
const lift = (x) => BigInt(x * Number(unit))
const wasmIndex = process.argv.indexOf('--wasm')
const wasmBytes = wasmIndex < 0 ? null : await readFile(process.argv[wasmIndex + 1])
if (wasmBytes) console.log('WASM SHA256', createHash('sha256').update(wasmBytes).digest('hex'))

function source({ shape: [l, a, r, b], x, y, hole }) {
  const vertex = (u, v, bulge = 0) => ({ point: [x + u, y + v, 0], bulge })
  const vertices = [vertex(-l, 0), vertex(r, 0), vertex(r, 2 + b), vertex(0, 2), vertex(-l, 2 + a)]
  if (!hole) return [{ closed: true, vertices }]
  return [
    { closed: true, vertices: [vertex(-32, 0, 1), vertex(32, 0, 1)] },
    { closed: true, vertices: [vertices[0], ...vertices.slice(1).reverse()] },
  ]
}

function offset(contours, step, { hole, tolerance }) {
  const q = {
    operation: 'offset',
    distance: hole ? step : -step,
    tolerance,
    contours: contours.map(({ closed, vertices }) => ({ closed, vertices })),
  }
  return wasmBytes ? computePlanarContours(q, { wasmBytes }) : computePlanarContours(q)
}

// Local coordinates, CCW, starting on the horizontal floor.
function cycle(ring, { x, y, hole }) {
  const v = ring.vertices.map(({ point, bulge }, i) => [
    point[0] - x,
    point[1] - y,
    hole ? -ring.vertices.at(i - 1).bulge : bulge,
  ])
  if (hole) v.reverse()
  const at = v.findIndex(([u, w, b], i) => {
    const q = v[(i + 1) % v.length]
    return !b && q[0] > u && q[1] === w
  })
  assert.ok(at >= 0, 'missing horizontal floor')
  return v.slice(at).concat(v.slice(0, at))
}

// Keep the oblique chord's center over a common denominator. The arc and
// floor each advance by step. Compare squared distances before rounding.
function support([x, y, b], [u, v], floor, step = 0) {
  const [X, Y, U, V, k] = [x, y, u, v, -b].map(lift)
  const f = unit ** 2n - k ** 2n
  const den = 4n * k * unit
  const rise = 2n * k * unit * (V - Y)
  assert.ok(X > U && k > 0n && (X - U) * f > (rise < 0n ? -rise : rise), 'monotone lower arc')
  const cx = (den * (X + U)) / 2n + f * (V - Y)
  const cy = (den * (Y + V)) / 2n + f * (X - U)
  const h = cy - den * (lift(floor) + 2n * lift(step))
  const r2 = (den * X - cx) ** 2n + (den * Y - cy) ** 2n
  assert.ok(h > 0n)
  const scale = Number(den * unit)
  const radius = Math.sqrt(Number(r2))
  const inside = den * U <= cx && cx <= den * X
  // A trimmed arc can have its vertical radius outside the finite sweep.
  const gap = inside
    ? Number(h * h - r2) / (Number(h) + radius) / scale
    : Math.min(y, v) - floor - 2 * step
  return {
    inside,
    gap,
    cx: Number(cx) / scale,
    cy: Number(cy) / scale,
    radius: radius / scale + step,
  }
}

function reference(prefix, step) {
  if (!prefix) return { gap: 2 * (1 - step), cx: 0, cy: 2, radius: step, floor: step }
  const floor = prefix[0][1]
  const arc = support(prefix[3], prefix[4], floor, step)
  assert.ok(arc.inside, 'first arc must contain its lowest point')
  return { ...arc, floor: floor + step }
}

function check(out, config, { gap, cx, cy, radius, floor }) {
  const { hole, tolerance } = config
  const parts = out.contours.filter((c) => c.hole === hole)
  const open = gap > 0
  assert.equal(parts.length, open ? 1 : 2, `topology gap=${gap}, got ${parts.length} parts`)
  assert.equal(out.contours.length, parts.length + Number(hole))
  const cycles = parts.map((r) => cycle(r, config)).sort((a, b) => a[0][0] - b[0][0])
  if (!open) {
    const [left, right] = [cycles[0][1], cycles[1][0]]
    const cut = Math.sqrt(-gap * (2 * radius + gap))
    const error = Math.max(Math.abs(left[0] - (cx - cut)), Math.abs(right[0] - (cx + cut)))
    assert.ok(
      gap < 0 ? left[0] < right[0] : left[0] === right[0] && left[1] === right[1],
      'topology at lips',
    )
    assert.ok(
      error <= tolerance,
      `intersection error=${error}, x=${left[0]},${right[0]} expected ${cx - cut},${cx + cut}`,
    )
  }
  for (const [i, v] of cycles.entries()) {
    assert.ok(Math.abs(v[0][1] - floor) <= tolerance, 'floor height')
    const begin = open || i === 1 ? 3 : 1
    const end = v.length - (open || i === 0 ? 2 : 0)
    assert.ok(end > begin && end - begin <= (open ? 2 : 1), 'native arc count')
    let minimum = Infinity
    for (const [j, p] of v.entries()) {
      if (j < begin || j >= end) {
        assert.equal(Math.abs(p[2]), 0)
        continue
      }
      const q = v[(j + 1) % v.length]
      const arc = support(p, q, v[0][1])
      const mx = (p[0] + q[0] + p[2] * (q[1] - p[1])) / 2
      const my = (p[1] + q[1] - p[2] * (q[0] - p[0])) / 2
      for (const [x, y] of [p, [mx, my], q]) {
        assert.ok(Math.abs(Math.hypot(x - cx, y - cy) - radius) <= tolerance, 'arc support')
      }
      minimum = Math.min(minimum, arc.gap)
    }
    assert.ok(open ? minimum > 0 : minimum === 0, `topology written clearance=${minimum}`)
    assert.ok(Math.abs(minimum - Math.max(0, gap)) <= 2 * tolerance, 'clearance error')
  }
  for (const ring of out.contours) {
    assert.ok(ring.closed && (ring.hole ? ring.area < 0 : ring.area > 0))
    assert.ok(Math.abs(ring.area - measuredArea(ring.vertices)) <= 2e-12, 'signed area')
  }
  return cycles[0]
}

async function prepare(config) {
  const input = source(config)
  if (!config.refeed) return { input }
  const mid = await offset(input, first, config)
  const prefix = check(mid, config, reference(null, first))
  assert.equal(prefix.length, 6, 'one incoming arc')
  const [l, a, r, b] = config.shape
  if (a * r !== b * l) assert.notEqual(prefix[3][1], prefix[4][1], 'oblique chord')
  return { input: mid.contours, prefix }
}

async function run(config, { input, prefix }, step, expectedSign) {
  const ref = reference(prefix, step)
  if (expectedSign) assert.equal(Math.sign(ref.gap), expectedSign, 'clearance control')
  check(await offset(input, step, config), config, ref)
}

function label({ shape, x, y, tolerance, hole, refeed }, step) {
  return `V ${shape} at ${x},${y} eps=${tolerance} hole=${hole} refeed=${refeed} step=${step}`
}

const notch = [3, 4, 3, 2]
const wide = [3, 4, 4, 4]
if (!process.argv.includes('--matrix')) {
  for (const [shape, x, tolerance] of [
    [notch, 2 ** 23, 1e-9],
    [notch, 32768, 1e-9],
    [wide, 2 ** 24, 1e-7],
  ]) {
    for (const hole of [false, true]) {
      const config = { shape, x, y: -x, tolerance, hole, refeed: true }
      for (const shift of [-delta, 0, delta]) {
        const step = 3 / 8 + shift
        // At the nominal pinch only the re-fed chord and bulge decide the sign.
        test(label(config, step), async () =>
          run(config, await prepare(config), step, -Math.sign(shift)),
        )
      }
    }
  }
} else {
  // Optional full replay. Count every refusal separately and fail after the sweep.
  test('tapered world 480-case comparison', async (t) => {
    const counts = { passed: 0 }
    const shapes = [[3, 4, 4, 3], wide, [3, 4, 5, 4], [4, 3, 3, 4], notch, [3, 4, 3, 4]]
    const origins = [
      [0, 0, 1e-9],
      [32768, -32768, 1e-9],
      [2 ** 24, -(2 ** 24), 1e-7],
      [99000000, 99000000, 1e-6],
    ]
    for (const shape of shapes) {
      for (const [x, y, tolerance] of origins) {
        for (const hole of [false, true]) {
          for (const refeed of [false, true]) {
            const config = { shape, x, y, tolerance, hole, refeed }
            const base = refeed ? 3 / 8 : 1
            const below = refeed ? 2 ** -54 : 2 ** -53
            const above = refeed ? 2 ** -54 : 2 ** -52
            const prepared = prepare(config)
            for (const shift of [-delta, -below, 0, above, delta]) {
              const step = base + shift
              try {
                await run(config, await prepared, step)
                counts.passed++
              } catch (e) {
                const key =
                  e.details?.code ?? e.message.match(/^(topology|intersection)/)?.[0] ?? 'other'
                if (!counts[key]) t.diagnostic(`${key} ${label(config, step)} ${e.message}`)
                counts[key] = (counts[key] ?? 0) + 1
              }
            }
          }
        }
      }
    }
    t.diagnostic(JSON.stringify(counts))
    assert.equal(counts.passed, 480)
  })
}
