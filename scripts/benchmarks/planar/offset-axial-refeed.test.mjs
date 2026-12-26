import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const micro = 2 ** -51
const sides = [-1, 1]

function source(sign) {
  const circle = (x, radius, bulge) => ({
    closed: true,
    vertices: sides.map((s) => ({ point: [x + s * radius, 0, 0], bulge })),
  })
  const corners = [
    [-8, -5],
    [8, -5],
    [8, 5],
    [-8, 5],
  ]
  if (sign > 0) corners.reverse()
  const box = { closed: true, vertices: corners.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })) }
  const rings = [box, circle(-3, 1, sign), circle(3, 1, sign)]
  if (sign > 0) rings.unshift(circle(0, 16, 1))
  return rings
}

function near(actual, expected, label, limit = 2e-12) {
  assert.ok(Math.abs(actual - expected) <= limit, `${label} got ${actual}, expected ${expected}`)
}

function areaError(ring, expected) {
  assert.ok(ring.closed, 'closed loop')
  assert.equal(ring.hole, expected < 0, 'ring role')
  return Math.max(Math.abs(ring.area - expected), Math.abs(measuredArea(ring.vertices) - expected))
}

function checkArea(ring, expected) {
  near(areaError(ring, expected), 0, 'reported and integrated area error')
}

function checkContactDisk(ring, x, sign) {
  checkArea(ring, sign * 9 * Math.PI)
  assert.deepEqual(
    ring.vertices.map((v) => v.bulge),
    [sign, sign],
  )
  const [a, b] = ring.vertices.map((v) => v.point.slice(0, 2).map(lift))
  assert.deepEqual(add(a, b), [lift(2 * x), 0n], 'exact doubled center')
  const diameter = sub(a, b)
  assert.equal(dot(diameter, diameter), lift(6) ** 2n, 'exact diameter')
}

function parts(result, sign, depth) {
  assert.equal(result.receipt.backendTolerance, tolerance)
  assert.equal(result.receipt.resultCount, result.contours.length)
  const rings = result.contours.slice()
  let frame = 0
  if (sign > 0) {
    const index = rings.findIndex((c) => c.area > 900)
    assert.ok(index >= 0, 'outer circle')
    const [outer] = rings.splice(index, 1)
    const radius = 16 + depth
    frame = Math.PI * radius ** 2
    checkArea(outer, frame)
    // The expanding frame is remote from all seven contacts.
    for (const [i, v] of outer.vertices.entries()) {
      assert.ok(v.bulge > 0, 'native outer arc')
      const [x, y] = v.point
      const [u, w] = outer.vertices[(i + 1) % outer.vertices.length].point
      const mx = (x + u + v.bulge * (w - y)) / 2
      const my = (y + w + v.bulge * (x - u)) / 2
      near(Math.hypot(x, y), radius, 'frame endpoint')
      near(Math.hypot(mx, my), radius, 'frame midpoint')
    }
  }
  return { rings, frame }
}

function contact(result, sign) {
  const { rings, frame } = parts(result, sign, 2)
  assert.equal(rings.length, 3, 'keep the box and two intact circles at first contact')
  const box = rings.find((c) => c.vertices.length === 4)
  assert.ok(box)
  checkArea(box, -sign * 72)
  for (const {
    point: [x, y],
    bulge,
  } of box.vertices) {
    assert.deepEqual([Math.abs(x), Math.abs(y), Math.abs(bulge)], [6, 3, 0])
  }
  const center = (c) => c.vertices[0].point[0] + c.vertices[1].point[0]
  const disks = rings.filter((c) => c !== box).sort((a, b) => center(a) - center(b))
  for (const [i, s] of sides.entries()) checkContactDisk(disks[i], 3 * s, sign)
  near(result.area, frame - sign * (72 - 18 * Math.PI), 'contact area')
}

// Retain the low bits of the returned endpoints and bulges through both
// near-tangent discriminants. All source binary64 values fit this grid.
const unit = 1n << 256n
const lift = (x) => BigInt(x * Number(unit))
const value = (x) => Number(x) / Number(unit)
const add = ([x, y], [u, v]) => [x + u, y + v]
const sub = ([x, y], [u, v]) => [x - u, y - v]
const scale = ([x, y], n, d = unit) => [(x * n) / d, (y * n) / d]
const perp = ([x, y]) => [-y, x]
const dot = ([x, y], [u, v]) => x * u + y * v
const cross = (a, b) => dot(perp(a), b)

function sqrt(n) {
  assert.ok(n > 0n, 'strictly positive squared length')
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2))
  for (;;) {
    const next = (x + n / x) >> 1n
    if (next >= x) return x
    x = next
  }
}
const length = (v) => sqrt(dot(v, v))

// At the seven exact contacts, split the supports analytically into
// six CCW cells. Only the SDK's intact rings are fed to the next call.
function seed(col, row) {
  const node = (x, y, center) => ({
    p: [lift(x), lift(y)],
    c: center === undefined ? null : [lift(center), 0n],
  })
  if (!col) return [node(0, 0, 3 * row), node(3 * row, 3 * row), node(-3 * row, 3 * row, -3 * row)]
  const hits = [
    [3 * col, 3 * row],
    [6 * col, 0],
  ]
  if (col !== row) hits.reverse()
  return [node(6 * col, 3 * row), node(...hits[0], 3 * col), node(...hits[1])]
}

// Each line moves along its left normal. Each clockwise minor arc
// expands about its own center. Only intersections on both finite
// supports are admissible, even when the other root is very close.
function support({ p, c }, { p: q }, d) {
  const v = sub(q, p)
  if (!c) {
    const n = scale(perp(v), unit, length(v))
    return {
      n,
      base: add(p, scale(n, d)),
      contains: (x) => dot(sub(x, p), v) > 0n && dot(sub(q, x), v) > 0n,
    }
  }
  const a = sub(p, c)
  const b = sub(q, c)
  return {
    c,
    r: length(a) + d,
    contains: (x) => cross(a, sub(x, c)) < 0n && cross(sub(x, c), b) < 0n,
  }
}

function intersect(a, b) {
  if (a.n && b.n) {
    assert.equal(dot(a.n, b.n), 0n, 'orthogonal walls')
    return add(a.base, scale(b.n, dot(sub(b.base, a.base), b.n), unit ** 2n))
  }
  if (b.n) return intersect(b, a)
  let normal, foot, half
  if (a.n) {
    normal = a.n
    const h = dot(sub(a.base, b.c), normal) / unit
    foot = add(b.c, scale(normal, h))
    half = sqrt(b.r ** 2n - h ** 2n)
  } else {
    const v = sub(b.c, a.c)
    const l = length(v)
    normal = scale(v, unit, l)
    const h = (l ** 2n + a.r ** 2n - b.r ** 2n) / (2n * l)
    foot = add(a.c, scale(normal, h))
    half = sqrt(a.r ** 2n - h ** 2n)
  }
  const delta = scale(perp(normal), half)
  const hits = [add(foot, delta), sub(foot, delta)].filter((x) => a.contains(x) && b.contains(x))
  assert.equal(hits.length, 1, 'one intersection on the two finite supports')
  return hits[0]
}

function contract(rows, step) {
  const edges = rows.map((p, i) => support(p, rows[(i + 1) % 3], lift(step)))
  const points = edges.map((edge, i) => intersect(edges.at(i - 1), edge))
  const [a, b, c] = points
  let area = value(cross(sub(b, a), sub(c, a)) / unit) / 2
  const bulges = edges.map((e, i) => {
    if (!e.c) return 0
    const chord = length(sub(points[(i + 1) % 3], points[i]))
    const angle = 2 * Math.asin(value(chord) / (2 * value(e.r)))
    area -= (value(e.r) ** 2 * (angle - Math.sin(angle))) / 2
    return -Math.tan(angle / 4)
  })
  assert.ok(area > 0)
  return { points, bulges, area }
}

// Normalize only the measurement copy. The unique line-line corner
// or arc-arc tip is first, regardless of the SDK's choice of start.
function read({ vertices, hole }) {
  assert.equal(vertices.length, 3, 'three native edges per cell')
  const rows = vertices.map(({ point, bulge }, i) => ({
    p: point.slice(0, 2).map(lift),
    k: hole ? -vertices.at(i - 1).bulge : bulge,
  }))
  if (hole) rows.reverse()
  const start = rows.findIndex(({ k }, i) => (k === 0) === (rows.at(i - 1).k === 0))
  const cycle = rows.slice(start).concat(rows.slice(0, start))
  return cycle.map(({ p, k }, i) => {
    const q = cycle[(i + 1) % 3].p
    const v = sub(q, p)
    assert.ok(value(length(v)) > tolerance, 'writable edge')
    if (k === 0) return { p, k: 0, c: null }
    assert.ok(k < 0 && k > -1, 'clockwise minor arc')
    const b = lift(k)
    const c = add(scale(add(p, q), 1n, 2n), scale(perp(v), unit ** 2n - b ** 2n, 4n * b * unit))
    // Each arc stays in one quadrant of its disk. Its vertex bounds
    // therefore bound the entire span, not just the chord.
    for (const j of [0, 1]) assert.ok((p[j] - c[j]) * (q[j] - c[j]) > 0n, 'monotone arc')
    return { p, k, c }
  })
}

function checkSix(result, sign, previous, step) {
  const { rings, frame } = parts(result, sign, 2 + micro + (previous ? step : 0))
  assert.equal(rings.length, 6, 'four corners and two middle cells')
  const cells = new Map()
  const errors = []
  let total = frame
  for (const ring of rings) {
    const rows = read(ring)
    const col = rows[0].c ? 0 : Math.sign(value(rows[0].p[0]))
    const row = Math.sign(value(rows[0].p[1]))
    const key = `(${col},${row})`
    assert.ok(row && !cells.has(key), `distinct cell ${key}`)
    for (const {
      p: [x, y],
    } of rows) {
      assert.ok(BigInt(row) * y > 0n, 'upper and lower cells strictly separated')
      assert.ok(
        col ? BigInt(col) * x > 3n * unit : x > -3n * unit && x < 3n * unit,
        'separated columns',
      )
    }
    const base = previous ? previous.get(key) : seed(col, row)
    assert.ok(base, `missing source cell ${key}`)
    const expected = contract(base, step)
    const area = areaError(ring, -sign * expected.area)
    total -= sign * expected.area
    let endpoint = 0
    let bulge = 0
    for (const [i, { p, k }] of rows.entries()) {
      const [dx, dy] = sub(p, expected.points[i]).map(value)
      endpoint = Math.max(endpoint, Math.hypot(dx, dy))
      if (expected.bulges[i] === 0) assert.equal(k, 0, 'straight wall')
      else bulge = Math.max(bulge, Math.abs(k - expected.bulges[i]))
    }
    if (!(endpoint <= tolerance && bulge <= 2e-11 && area <= 2e-12))
      errors.push(`cell ${key} endpoint=${endpoint} bulge=${bulge} area=${area}`)
    cells.set(key, rows)
  }
  if (!(Math.abs(result.area - total) <= 2e-12)) errors.push(`filled area=${result.area - total}`)
  assert.equal(errors.length, 0, `step ${step} errors\n${errors.join('\n')}`)
  return cells
}

const feed = ({ contours }) => contours.map(({ closed, vertices }) => ({ closed, vertices }))
for (const sign of sides) {
  for (const exponent of [51, 31, 24]) {
    const mode = sign < 0 ? 'inset' : 'complement'
    test(`axial refeed ${mode} 2 + 2^-51 + 2^-${exponent}`, async () => {
      const offset = async (contours, d, stage) => {
        try {
          return await computePlanarContours({
            operation: 'offset',
            contours,
            distance: sign * d,
            tolerance,
          })
        } catch (cause) {
          throw new Error(`${stage}: ${cause.message}`, { cause })
        }
      }
      const first = await offset(source(sign), 2, 'contact')
      contact(first, sign)
      const second = await offset(feed(first), micro, 'split')
      const cells = checkSix(second, sign, null, micro)
      const step = 2 ** -exponent
      const third = await offset(feed(second), step, 'refeed')
      checkSix(third, sign, cells, step)
    })
  }
}
