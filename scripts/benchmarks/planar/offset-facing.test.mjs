import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'
import { auditRingContacts } from './offset-ring-audit.mjs'

const tolerance = 1e-7
const bits = new DataView(new ArrayBuffer(8))
function step(x, n) {
  bits.setFloat64(0, x)
  bits.setBigUint64(0, bits.getBigUint64(0) + BigInt(n))
  return bits.getFloat64(0)
}

// On the actual binary64 grid, check whether an unsplit edge contains
// the exact midpoint. Clear the signed bulge from the circle equation.
function integer(x) {
  bits.setFloat64(0, Math.abs(x))
  const n = bits.getBigUint64(0), e = n >> 52n
  const value = e ? ((n & ((1n << 52n) - 1n)) + (1n << 52n)) << (e - 1n) : n
  return x < 0 ? -value : value
}

function containsCenter({ vertices }, X, Y) {
  const unit = integer(1)
  return vertices.some(({ point: p, bulge }, i) => {
    const q = vertices[(i + 1) % vertices.length].point
    const x = integer(X) - integer(p[0]), y = integer(Y) - integer(p[1])
    const u = integer(q[0]) - integer(p[0]), v = integer(q[1]) - integer(p[1])
    const b = integer(bulge), cross = u * y - v * x, dot = x * (x - u) + y * (y - v)
    if (!b) return !cross && dot <= 0n
    return b * cross <= 0n && 2n * b * unit * dot === (unit * unit - b * b) * cross
  })
}

function source({ X, Y, h, b, g, disk, order }) {
  const v = (x, y, bulge = 0) => ({ point: [X + x, Y + y, 0], bulge })
  const ring = (...vertices) => ({ closed: true, vertices })
  const frame = disk ? ring(v(-128, 0, 1), v(128, 0, 1))
    : ring(v(-128, -128), v(128, -128), v(128, 128), v(-128, 128))
  const k = g + h * b
  const right = ring(v(k, -h, -b), v(k, h))
  const left = ring(v(-k, h, -b), v(-k, -h))
  // All input shifts in these fixtures must be exact, including at 99 million.
  for (const [s, cap] of [[1, right], [-1, left]]) {
    for (const [i, { point: [x, y] }] of cap.vertices.entries()) {
      assert.equal(s * (x - X) - h * b, g)
      assert.equal(s * (y - Y), i ? h : -h)
    }
  }
  if (order & 1) right.vertices.push(right.vertices.shift())
  if (order === 3) {
    left.vertices.push(left.vertices.shift())
    frame.vertices.push(frame.vertices.shift())
    return [left, frame, right]
  }
  return order === 2 ? [frame, left, right] : [frame, right, left]
}

function check({ X, Y, h, b, g, disk, d }, { contours }) {
  // Sagitta hb puts the two source tips at X ± g. The support centers
  // are X ± (R + g). Compare d and g directly: adding R can erase a ULP.
  const holes = contours.filter(c => c.hole)
  assert.equal(contours.length - holes.length, 1, 'outer ring count')
  assert.equal(holes.length, d > g ? 1 : 2, 'hole count')
  const audit = auditRingContacts(contours, { allowSharedVertices: true, allowInteriorTouches: true })
  assert.deepEqual(audit.violations, [])
  const hits = [...audit.sharedVertices, ...audit.interiorTouches]
  assert.equal(hits.length, Number(d === g), 'isolated contacts')
  if (d === g) {
    assert.ok(hits[0].edges.every(([i]) => contours[i].hole))
    assert.ok(holes.every(c => containsCenter(c, X, Y)), 'missing midpoint contact')
  }

  // Integrate the emitted arcs independently. Each convex cap gains
  // perimeter*d + pi*d². Subtract the lens only after the two fronts cross.
  const R = h * (1 + b * b) / (2 * b), a = 2 * Math.atan(b)
  const area = R * R * (a - Math.sin(a) * Math.cos(a))
  const perimeter = 2 * (h + a * R)
  const y = d > g ? Math.sqrt((d - g) * (2 * R + d + g)) : 0
  assert.ok(y < h, 'intersection must stay on the facing arcs')
  const lens = 2 * ((R + d) ** 2 * Math.atan2(y, R + g) - y * (R + g))
  const expected = 2 * (area + perimeter * d + Math.PI * d * d) - lens
  const frame = contours.find(c => !c.hole)
  const s = 128 - d
  const frameError = measuredArea(frame.vertices) - (disk ? Math.PI : 4) * s * s
  assert.ok(Math.abs(frameError) <= (disk ? 2 * Math.PI : 8) * s * tolerance, 'frame area')
  for (const c of holes) {
    const error = measuredArea(c.vertices) + expected / holes.length
    assert.ok(Math.abs(error) <= 2 * (perimeter + 2 * Math.PI * d) * tolerance, 'cap area')
  }
}

function* cases(track) {
  if (track === 'minimal') {
    for (const order of [0, 1, 2, 3]) for (const n of [-1, 0, 1]) {
      yield { X: 0, Y: 0, disk: false, h: 10, b: .5, g: 2, d: step(2, n), order }
    }
    return
  }
  const origins = [[0, 0], [40, 20], [32, 16], [100, 200], [10000, -10000], [99000000, -99000000]]
  const caps = [[10, .5], [8, .5], [8, 1], [10, 1], [8, .25], [8, .125], [4, .5], [1, .5]]
  for (const [X, Y] of origins) for (const disk of [false, true]) for (const [h, b] of caps) {
    for (const g of [1, .5, 2, 1 - 2 ** -21, 3]) {
      const distances = track === 'wide' ? [g - 1e-4, g, g + 1e-4]
        : [-1, 0, 1, 2, 4, 8, 16, 32, 64, 128].map(n => step(g, n))
      for (const d of distances) yield { X, Y, disk, h, b, g, d, order: 0 }
    }
  }
}

const full = process.env.KJDRAW_FACING_FULL === '1'
for (const track of full ? ['minimal', 'all', 'wide'] : ['minimal']) {
  test('facing circular caps preserve gaps, contacts and mergers: ' + track, async t => {
    const stats = { ok: 0, wrong: 0, refused: 0 }
    const byRelation = {}
    let firstWrong, firstRefused
    for (const q of cases(track)) {
      const contours = source(q)
      const relation = q.d < q.g ? 'gap' : q.d > q.g ? 'overlap' : 'contact'
      let out, status = 'ok'
      try {
        out = await computePlanarContours({ operation: 'offset', distance: -q.d, tolerance, contours })
      } catch (e) {
        if (e.details?.status !== 'refused') throw e
        status = 'refused'
        firstRefused ??= { q, code: e.details.code, error: e.message }
      }
      if (status === 'ok') {
        try {
          check(q, out)
        } catch (e) {
          if (!(e instanceof assert.AssertionError)) throw e
          status = 'wrong'
          firstWrong ??= { q, error: e.message }
        }
      }
      stats[status]++
      const key = relation + '-' + status
      byRelation[key] = (byRelation[key] ?? 0) + 1
    }
    t.diagnostic(JSON.stringify({ track, stats, byRelation, firstWrong, firstRefused }))
    const n = { minimal: 12, all: 4800, wide: 1440 }[track]
    assert.deepEqual(stats, { ok: n, wrong: 0, refused: 0 })
  })
}

function* transformedCases(irrational) {
  const axes = irrational
    ? [[1,1], [3,2], [5,-8], [-4,-13], [21,12]]
    : [[1,0], [0,1], [-1,0], [0,-1], [3,4], [-4,3], [5,-12], [-12,-5], [7,24]]
  const pairs = [[10,.5,10,.5], [10,.5,8,.5], [10,.5,8,1], [1,.5,10,.125], [4,.25,8,.125]]
  if (!full) {
    for (const [u,v,X] of irrational ? [[1,1,0], [3,2,99000000]] : [[3,4,0], [5,-12,99000000]]) {
      for (const role of ['disk', 'islands']) {
        for (const n of [-1,0,1]) yield { X, Y: -X, role, u, v, h: 10, b: .5, l: 8, c: 1, g: 2, d: step(2 * Math.hypot(u,v), n) }
      }
    }
    return
  }
  for (const [X,Y] of [[0,0], [32,16], [99000000,-99000000]]) {
    for (const role of ['box','disk','islands']) for (const [u,v] of axes) {
      for (const [h,b,l,c] of pairs) for (const g of [2, 1 - 2 ** -21]) {
        const center = g * Math.hypot(u,v)
        for (const n of irrational ? [-2,-1,0,1,2,128] : [-1,0,1,128,-1e-4,1e-4]) {
          const d = Number.isInteger(n) ? step(center,n) : center + n
          yield { X,Y,role,u,v,h,b,l,c,g,d }
        }
      }
    }
  }
}

for (const irrational of [false, true]) {
  test('rotated caps, unequal radii and islands, irrational scale = ' + irrational, async t => {
    let total = 0
    for (const q of transformedCases(irrational)) {
      const { X,Y,role,u,v,h,b,l,c,g,d } = q
      const holes = role !== 'islands'
      const sign = holes ? -1 : 1
      const vertex = (x,y,bulge = 0) => {
        const dx = u*x - v*y, dy = v*x + u*y
        assert.equal((X+dx)-X, dx || 0)
        assert.equal((Y+dy)-Y, dy || 0)
        return { point: [X+dx, Y+dy, 0], bulge }
      }
      const ring = (...vertices) => ({ closed: true, vertices })
      const a = g + h*b, z = -g - l*c
      const contours = [
        ring(vertex(a, h*sign, b*sign), vertex(a, -h*sign)),
        ring(vertex(z, -l*sign, c*sign), vertex(z, l*sign)),
      ]
      if (role === 'disk') contours.unshift(ring(vertex(-128,0,1), vertex(128,0,1)))
      if (role === 'box') contours.unshift(ring(vertex(-128,-128), vertex(128,-128), vertex(128,128), vertex(-128,128)))
      assert.ok(auditRingContacts(contours).ok)
      // Never compare against a rounded hypot when deciding contact.
      const gap = BigInt(u*u + v*v) * integer(g) ** 2n - integer(d) ** 2n
      const out = await computePlanarContours({ operation: 'offset', tolerance, distance: sign*d, contours })
      const caps = out.contours.filter(c => c.hole === holes)
      assert.equal(caps.length, gap < 0n ? 1 : 2, JSON.stringify(q))
      assert.equal(out.contours.length, caps.length + Number(holes))
      const audit = auditRingContacts(out.contours, { allowSharedVertices: true, allowInteriorTouches: true })
      assert.deepEqual(audit.violations, [])
      const hits = [...audit.sharedVertices, ...audit.interiorTouches]
      assert.equal(hits.length, Number(gap === 0n), JSON.stringify(q))
      if (!gap) {
        assert.ok(hits[0].edges.every(([i]) => out.contours[i].hole === holes))
        assert.ok(caps.every(c => containsCenter(c,X,Y)))
      }
      total++
    }
    assert.equal(total, full ? (irrational ? 2700 : 4860) : 12)
    t.diagnostic(total + ' checked')
  })
}

// Exercise the actual rounded contours from the first call. Replacing the
// two calls by one offset at the total distance would hide the failure.
test('a second inset merges the written cap fronts on either side of first contact', async t => {
  const offsets = (contours, d) => computePlanarContours({
    operation: 'offset', distance: -d, tolerance, contours,
  })
  const counts = [0, 0, 0]
  for (const q of cases('all')) {
    if (![0, 99000000].includes(q.X) || (!full && (q.h !== 10 || q.b !== .5 || q.g !== 1))) continue
    if (q.d > step(q.g, 1)) continue
    const first = await offsets(source(q), q.d)
    check(q, first)
    const written = first.contours.map(({ vertices }) => ({
      closed: true, vertices: vertices.map(({ point, bulge }) => ({ point, bulge })),
    }))
    for (const extra of [.125, .5]) {
      const { contours } = await offsets(written, extra)
      const label = JSON.stringify({ ...q, extra })
      assert.equal(contours.length, 2, label)
      const holes = contours.filter(c => c.hole)
      assert.equal(holes.length, 1, label)
      assert.equal(holes[0].vertices.length, 10, label)
      assert.ok(measuredArea(holes[0].vertices) < 0, label)
      assert.ok(measuredArea(contours.find(c => !c.hole).vertices) > 0, label)
      assert.ok(auditRingContacts(contours).ok, label)
      counts[1 + Math.sign(q.d - q.g)]++
    }
  }
  assert.deepEqual(counts, Array(3).fill(full ? 320 : 8))
  t.diagnostic('gap / contact / overlap: ' + counts.join(' / '))
})

test('a shared arc tip cannot permit an overlapping hole or a zero-distance probe', async () => {
  const first = await computePlanarContours({
    operation: 'offset', distance: -1, tolerance,
    contours: source({ X: 0, Y: 0, disk: false, h: 10, b: .5, g: 1, order: 0 }),
  })
  const written = first.contours.map(({ vertices }) => ({
    closed: true, vertices: vertices.map(({ point, bulge }) => ({ point, bulge })),
  }))
  const refuse = async distance => assert.rejects(
    computePlanarContours({ operation: 'offset', distance, tolerance, contours: written }),
    distance === 0 ? /distance must be nonzero/ : error => error.details?.status === 'refused',
  )
  await refuse(0)
  // Keep the common vertex but make both clockwise holes coincident.
  const [one, two] = first.contours.flatMap((ring, i) => ring.hole ? [i] : [])
  written[two] = structuredClone(written[one])
  await refuse(-.125)
})
