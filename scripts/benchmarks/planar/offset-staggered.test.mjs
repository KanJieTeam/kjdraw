import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours as compute } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { extraArcContacts } from './offset-chain-audit.mjs'

const full = process.env.KJDRAW_STAGGERED_FULL === '1'
const shapes = {
  stair: [[0,0],[1,0],[1,1],[2,1],[2,2]],
  tree: [[-1,0],[0,0],[0,1],[1,0],[1,-1],[2,0],[2,1],[3,0]],
  triangles: [[0,0],[1,0],[1.6,.8],[2.6,.8],[3.2,0],[4.2,0]],
  fork: [[0,0],[1,0],[1,1],[2,0],[2,-1],[3,0]],
  tee: [[0,0],[0,1],[0,-1],[1,0],[2,0],[2,1],[2,-1]],
}

const bits = new DataView(new ArrayBuffer(8))
function next(x, delta) {
  bits.setFloat64(0, x)
  bits.setBigUint64(0, bits.getBigUint64(0) + BigInt(delta))
  return bits.getFloat64(0)
}

// All binary64 values are integers in units of 2^-1074. Compare the
// actual input tips with twice the requested offset without rotating.
function lift(x) {
  bits.setFloat64(0, Math.abs(x))
  const n = bits.getBigUint64(0)
  const e = n >> 52n
  const value = e ? ((n & ((1n << 52n) - 1n)) + (1n << 52n)) << (e - 1n) : n
  return x < 0 ? -value : value
}

// Each tree edge is a neck between neighboring round lobes. Follow
// the exposed arcs in angular order to generate a single boundary.
function fixture(nodes, origin, hole, u, v, staggered) {
  const point = (x, y) => [origin + x*u - y*v, -origin + x*v + y*u, 0]
  const centers = nodes.map(([x,y]) => [x*40, y*40])
  const neighbors = centers.map(([x,y], i) => centers
    .map(([p,q], j) => ({ j, dx: p-x, dy: q-y, t: Math.atan2(q-y,p-x) }))
    .filter(e => i !== e.j && Math.hypot(e.dx,e.dy) < 50)
    .sort((a,b) => a.t - b.t))
  const ends = centers.map(() => [])
  const tips = []
  for (const [i, group] of neighbors.entries()) {
    for (const {j, dx, dy} of group) {
      if (i >= j) continue
      const x = centers[i][0] + dx/2
      const y = centers[i][1] + dy/2
      const h = 15 + (staggered ? (i%3 - 1) * 2**-22 : 0)
      const a = point(x + dy*h/40, y - dx*h/40)
      const b = point(x - dy*h/40, y + dx*h/40)
      ends[i][j] = a
      ends[j][i] = b
      tips.push({ a, b })
    }
  }
  assert.equal(tips.length, nodes.length - 1)
  const angle = Math.atan2(3,4)
  const turn = 2*Math.PI
  let i = 0
  let j = neighbors[0][0].j
  let vertices = []
  for (let r = 0; r < 2*tips.length; r++) {
    const group = neighbors[i]
    const k = group.findIndex(e => e.j === j)
    const w = group[(k+1) % group.length]
    const sweep = ((w.t - group[k].t + turn) % turn || turn) - 2*angle
    const bulge = Math.tan(sweep / (sweep > Math.PI ? 8 : 4))
    vertices.push({ point: ends[j][i], bulge })
    if (sweep > Math.PI) {
      const t = group[k].t + angle + sweep/2
      vertices.push({ point: point(centers[i][0] + 25*Math.cos(t), centers[i][1] + 25*Math.sin(t)), bulge })
    }
    j = i
    i = w.j
  }
  const contours = []
  if (hole) {
    vertices = vertices.map((v,k) => ({ point: v.point, bulge: -vertices.at(k-1).bulge })).reverse()
    contours.push({ closed: true, vertices: [-360,360].map(x => ({ point: point(x,0), bulge: 1 })) })
  }
  contours.push({ closed: true, vertices })
  return { contours, tips }
}

for (const [label, nodes] of Object.entries(shapes)) {
  test(`branched circular inset preserves staggered and simultaneous necks through ${label}`, async () => {
    const directions = full ? [[1,0],[3,4],[5,12],[1,1],[-4,-3]] : [[1,0]]
    for (const [u,v] of directions) for (const origin of [0,99_000_000]) {
      for (const hole of [false,true]) for (const staggered of [false,true]) {
        const { contours, tips } = fixture(nodes, origin, hole, u, v, staggered)
        assert.deepEqual(extraArcContacts(contours), [])
        const h = 15 * Math.hypot(u,v)
        const offsets = full
          ? [h-.1, h-2**-24, h-2**-32, next(h,-1), h, next(h,1), h+2**-32, h+2**-24, h+.1]
          : [h]
        for (const d of offsets) {
          const result = await compute({ operation: 'offset', distance: hole ? d : -d, tolerance: 1e-7, contours })
          const rings = result.contours.filter(c => c.hole === hole)
          const contacts = []
          let parts = 1
          for (const {a,b} of tips) {
            const dx = lift(a[0]) - lift(b[0])
            const dy = lift(a[1]) - lift(b[1])
            const gap = dx*dx + dy*dy - 4n*lift(d)**2n
            if (gap <= 0n) parts++
            if (gap === 0n) contacts.push(String([(a[0]+b[0])/2,(a[1]+b[1])/2,0]))
          }
          assert.equal(rings.length, parts)
          assert.equal(result.contours.length, parts + Number(hole))
          const seen = new Set()
          const shared = []
          for (const ring of rings) for (const {point} of ring.vertices) {
            const key = String(point)
            if (seen.has(key)) shared.push(key)
            seen.add(key)
          }
          assert.deepEqual(shared.sort(), contacts.sort())
          assert.deepEqual(extraArcContacts(result.contours), [])
        }
      }
    }
  })
}
