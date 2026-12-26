import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours as compute } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { extraArcContacts } from './offset-chain-audit.mjs'

const full = process.env.KJDRAW_STAGGERED_FULL === '1'
const bits = new DataView(new ArrayBuffer(8))
function next(x, delta) {
  bits.setFloat64(0, x)
  bits.setBigUint64(0, bits.getBigUint64(0) + BigInt(delta))
  return bits.getFloat64(0)
}
function lift(x) {
  bits.setFloat64(0, Math.abs(x))
  const n = bits.getBigUint64(0)
  const e = n >> 52n
  const value = e ? ((n & ((1n << 52n) - 1n)) + (1n << 52n)) << (e - 1n) : n
  return x < 0 ? -value : value
}

// Place round lobes around a square perimeter. Traverse the shell and
// hole in opposite directions. Each cross-ring pair defines one neck.
function fixture(n, u, v, origin, staggered) {
  const q = n / 4
  const centers = []
  for (let i = 0; i < q; i++) centers.push([40*i, 0])
  for (let i = 0; i < q; i++) centers.push([40*q, 40*i])
  for (let i = 0; i < q; i++) centers.push([40*(q-i), 40*q])
  for (let i = 0; i < q; i++) centers.push([0, 40*(q-i)])
  const point = (x,y) => [origin + u*x - v*y, -origin + v*x + u*y, 0]
  const necks = centers.map(([x,y], i) => {
    const [a,b] = centers[(i+1) % n]
    const h = 15 + (staggered ? (i%3 - 1) * 2**-22 : 0)
    const dx = (a-x)/40
    const dy = (b-y)/40
    return [1,-1].map(s => point((x+a)/2 + dy*h*s, (y+b)/2 - dx*h*s))
  })
  const turn = 2 * Math.PI
  const contours = [0,1].map(side => {
    const vertices = []
    for (let k = 0; k < n; k++) {
      const i = side === 0 ? k : n-1-k
      const t = side === 0 ? (i+1) % n : i
      const [x,y] = centers[t]
      const a = centers[side === 0 ? i : (i+1) % n]
      const b = centers[side === 0 ? (i+2) % n : (i+n-1) % n]
      const start = Math.atan2(a[1]-y, a[0]-x)
      const end = Math.atan2(b[1]-y, b[0]-x)
      const half = Math.atan2(3,4)
      const sweep = (end-start + turn) % turn - 2*half
      const bulge = Math.tan(sweep / (sweep > Math.PI ? 8 : 4))
      vertices.push({ point: necks[i][side], bulge })
      if (sweep > Math.PI) {
        const angle = start + half + 0.5*sweep
        vertices.push({ point: point(x + 25*Math.cos(angle), y + 25*Math.sin(angle)), bulge })
      }
    }
    return { closed: true, vertices }
  })
  return { contours, necks }
}

// At n=4 and d=nextDown(15), the neck from (25,20) to (55,20)
// stays open by 2^-48. The two narrower necks are already cut.
// Emitting a shared vertex at (40,20) creates a third component.
for (const n of full ? [4,8,12,16] : [4]) {
  test(`cross-ring necks in a closed band of ${n} lobes`, async () => {
    const directions = full ? [[1,0],[3,4],[.5,.5],[Math.cos(.29),Math.sin(.29)]] : [[1,0]]
    for (const [u,v] of directions) for (const origin of [0,99_000_000]) {
      for (const staggered of [false,true]) {
        const { contours, necks } = fixture(n, u, v, origin, staggered)
        assert.deepEqual(extraArcContacts(contours), [])
        const h = 15 * Math.hypot(u,v)
        for (const d of [h-.1, h-2**-24, next(h,-1), h, next(h,1), h+2**-24, h+.1]) {
          const out = await compute({ operation: 'offset', distance: -d, tolerance: 1e-7, contours })
          let cuts = 0
          const contacts = []
          for (const [a,b] of necks) {
            const dx = lift(a[0]) - lift(b[0])
            const dy = lift(a[1]) - lift(b[1])
            const gap = dx*dx + dy*dy - 4n*lift(d)**2n
            if (gap <= 0n) cuts++
            if (!gap) contacts.push(String([(a[0]+b[0])/2, (a[1]+b[1])/2, 0]))
          }
          const holes = out.contours.filter(c => c.hole).length
          assert.equal(holes, Number(!cuts))
          assert.equal(out.contours.length - holes, Math.max(1,cuts))
          const seen = new Set()
          const shared = []
          for (const ring of out.contours) for (const {point} of ring.vertices) {
            const key = String(point)
            if (seen.has(key)) shared.push(key)
            seen.add(key)
          }
          assert.deepEqual(shared.sort(), contacts.sort())
          assert.deepEqual(extraArcContacts(out.contours), [])
        }
      }
    }
  })
}

test('a 52-arc band keeps its positive gaps on the world grid', async () => {
  const { contours } = fixture(24, 1, 0, 99_000_000, true)
  const out = await compute({ operation: 'offset', distance: -next(15, -1), tolerance: 1e-7, contours })
  assert.equal(out.contours.length, 8)
  assert.equal(out.contours.filter(c => c.hole).length, 0)
  const points = out.contours.flatMap(c => c.vertices.map(v => String(v.point)))
  assert.equal(new Set(points).size, points.length)
  assert.deepEqual(extraArcContacts(out.contours), [])
})

function staggered(n, splits) {
  const sample = fixture(n, 1, 0, 99_000_000, true)
  const vertices = sample.contours[0].vertices
  for (let i = 0; i < splits; i++) {
    const at = 3*i
    const [{point:[x,y],bulge:k},{point:[z,w]}] = vertices.slice(at,at+2)
    const point = [(x+z)/2+k*(w-y)/2,(y+w)/2-k*(z-x)/2,0]
    const bulge = k/(1+Math.hypot(1,k))
    vertices.splice(at,1,{point:vertices[at].point,bulge},{point,bulge})
  }
  return sample
}

for (const [n,splits,size,count] of [[64,0,132,22],[116,0,236,39],[468,2,942,156]]) {
  test(`a ${size}-arc band preserves the gaps at one step below closure`, async () => {
    const { contours, necks } = staggered(n,splits)
    assert.equal(contours.reduce((sum,c) => sum+c.vertices.length, 0), size)
    const d = next(15,-1)
    let cuts = 0
    for (const [a,b] of necks) {
      const dx = lift(a[0]) - lift(b[0])
      const dy = lift(a[1]) - lift(b[1])
      const gap = dx*dx + dy*dy - 4n*lift(d)**2n
      assert.notEqual(gap, 0n)
      if (gap < 0n) cuts++
    }
    assert.equal(cuts, count)
    const out = await compute({ operation:'offset', distance:-d, tolerance:1e-7, contours })
    assert.equal(out.contours.length, cuts)
    assert.equal(out.contours.filter(c => c.hole).length, 0)
    const points = out.contours.flatMap(c => c.vertices.map(v => String(v.point)))
    assert.equal(new Set(points).size, points.length)
    assert.deepEqual(extraArcContacts(out.contours), [])
  })
}

test('a 943-arc band over the candidate budget cannot silently close a gap', async () => {
  const { contours } = staggered(468,3)
  assert.equal(contours.reduce((sum,c) => sum+c.vertices.length, 0), 943)
  await assert.rejects(
    compute({ operation: 'offset', distance: -next(15, -1), tolerance: 1e-7, contours }),
    /Cannot preserve the offset contacts of a closed band/,
  )
})

test('a large band retains checkable results on either side of contact', async () => {
  const { contours } = fixture(64, 1, 0, 99_000_000, true)
  for (const d of [14.9, 15 - 2**-24, 15 + 2**-24, 15.1]) {
    const out = await compute({ operation: 'offset', distance: -d, tolerance: 1e-7, contours })
    const holes = out.contours.filter(c => c.hole).length
    const cuts = d === 14.9 ? 0 : d === 15.1 ? 64 : d < 15 ? 22 : 43
    assert.equal(holes, Number(!cuts))
    assert.equal(out.contours.length - holes, Math.max(1, cuts))
    const points = out.contours.flatMap(c => c.vertices.map(v => String(v.point)))
    assert.equal(new Set(points).size, points.length)
    assert.deepEqual(extraArcContacts(out.contours), [])
  }
})
