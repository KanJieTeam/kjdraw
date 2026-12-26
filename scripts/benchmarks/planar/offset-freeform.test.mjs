import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

// Convert the actual written coordinates to integers in units of 2^-1074.
function integer(x) {
  const view = new DataView(new ArrayBuffer(8))
  view.setFloat64(0, Math.abs(x))
  const bits = view.getBigUint64(0)
  const exp = bits >> 52n
  const m = bits & ((1n << 52n) - 1n)
  const n = exp ? ((1n << 52n) + m) << (exp - 1n) : m
  return x < 0 ? -n : n
}

function root(n) {
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2))
  for (;;) {
    const y = (x + n / x) / 2n
    if (y >= x) return x
    x = y
  }
}

function support(a, b) {
  const [x, y] = a.point.map(integer)
  const [u, v] = b.point.map(integer)
  const k = integer(a.bulge)
  const t = integer(1)
  const w = 4n * k * t
  const off = t * t - k * k
  const cx = (x + u) * (w / 2n) - (v - y) * off
  const cy = (y + v) * (w / 2n) + (u - x) * off
  return { x: cx, y: cy, w, r2: (cx - x * w) ** 2n + (cy - y * w) ** 2n }
}

// Isolate the two concave arcs beside (0,-3). Independently enclose
// the center distance and both radii by integer square roots.
function gap(contour, origin, d) {
  const edges = contour.vertices
  const pair = []
  for (const [i, a] of edges.entries()) {
    if (a.bulge * (contour.hole ? -1 : 1) >= 0) continue
    const b = edges[(i + 1) % edges.length]
    const q = (1 - a.bulge ** 2) / (4 * a.bulge)
    const cy = (a.point[1] + b.point[1]) / 2 + q * (b.point[0] - a.point[0])
    if (Math.abs(cy + origin + 3) < 0.01) pair.push(support(a, b))
  }
  assert.equal(pair.length, 2)
  const [a, b] = pair
  const x = a.x * b.w - b.x * a.w
  const y = a.y * b.w - b.y * a.w
  const delta = root(x * x + y * y) - root(a.r2 * b.w ** 2n) -
    root(b.r2 * a.w ** 2n) - integer(2 * d) * a.w * b.w
  assert.ok(delta > 2n || delta < -1n, 'root intervals must prove a strict sign')
  return delta > 0n ? 1 : -1
}

async function offsets(circles, path, origin, holes) {
  const disk = ([x, y, r], bulge) => ({
    closed: true,
    vertices: [-r, r].map((dx) => ({ point: [x + dx + origin, y - origin, 0], bulge })),
  })
  let contours = circles.map((c) => disk(c, holes ? -1 : 1))
  if (holes) contours.unshift(disk([0, 0, 64], 1))
  const steps = []
  for (const delta of path) {
    const out = await computePlanarContours({
      operation: 'offset', contours, distance: holes ? -delta : delta, tolerance: 1e-7,
    })
    const parts = out.contours.filter((c) => c.hole === holes)
    assert.equal(out.contours.length, parts.length + Number(holes))
    steps.push(parts)
    contours = out.contours.map(({ vertices }) => ({ closed: true, vertices }))
  }
  return steps
}

for (const holes of [false, true]) {
  for (const origin of [0, 99_000_000]) {
    test(`offset of a five-disk junction keeps the written neck sign (origin ${origin}, holes ${holes})`, async () => {
      const circles = [[0, 0, 2], [-6, 0, 2.125], [6, 0.25, 1.875], [0.5, 6, 2.25], [0, -6, 2]]
      const path = [1.75, -1.5, 1.125, -1.875]
      const steps = await offsets(circles, path, origin, holes)
      // This is the third written shape. Translating the seed before
      // three rounds of writeback changes the sign of its tiny gap.
      assert.equal(gap(steps[2][0], origin, 1.875), origin ? -1 : 1)
      assert.deepEqual(steps.map((s) => s.length), [1, 1, 1, origin ? 3 : 2])
      const points = steps[3].flatMap((c) => c.vertices.map((v) => String(v.point)))
      assert.equal(new Set(points).size, points.length)
      if (!origin) assert.equal(gap(steps[3].find((c) => c.vertices.length > 8), origin, 0), 1)
    })
  }
  test(`continue a bent chain through shrink and regrowth (holes ${holes})`, async () => {
    const circles = [[-6, 0, 1.875], [0, 0, 2.25], [6, 2, 2]]
    for (const [path, counts] of [
      [[1.5, -2.125, 0.125, -0.625], [1, 3, 3, 3]],
      [[1.5, -0.75, -1.25, -0.5], [1, 1, 3, 3]],
    ]) {
      const steps = await offsets(circles, path, 99_000_000, holes)
      assert.deepEqual(steps.map((s) => s.length), counts)
    }
  })
}

const fragmented = [
  [-14.981550751894247, 0.39348199870437384, 2.2656779934302906],
  [-8.912794573116116, 1.5498080086545087, 2.339429876348004],
  [-2.820561115455348, 0.6148231200641021, 2.1019078671815805],
  [3.237480820622295, 0.6476698712795042, 1.9157797558000311],
  [9.035391105397139, 1.6985534902196378, 1.9294237465714106],
]

const threeDisks = [
  [-8.763026848202571, 0.4006134743685834, 2.148229763493873],
  [-2.7604922616737895, 1.5943898591212928, 1.8761216643848457],
  [3.1332943501183763, 0.7843300519161858, 2.2915334668476137],
]

for (const holes of [false, true]) {
  for (const [seed, counts] of [
    [fragmented, [1, 5, 4, 5]],
    [threeDisks, [1, 3, 3, 3]],
  ]) {
    test(`offset ${seed.length} circular islands across vanished arcs (holes ${holes})`, async () => {
      const path = [2, -3, 0.25, -0.75]
      const local = await offsets(seed, path, 0, holes)
      const world = await offsets(seed, path, 99_000_000, holes)
      for (const steps of [local, world]) {
        assert.deepEqual(steps.map((s) => s.length), counts)
      }
      const areas = (rings) => rings.map((c) => Math.abs(c.area)).sort((a, b) => a - b)
      const ref = areas(local.at(-1))
      for (const [i, value] of areas(world.at(-1)).entries()) {
        assert.ok(value > 0)
        assert.ok(Math.abs(value - ref[i]) < 1e-6)
      }
    })
  }
}
