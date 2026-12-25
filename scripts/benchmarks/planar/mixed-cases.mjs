// Public synthetic cases only. The seed and pair index determine each drawing.
import assert from 'node:assert/strict'

export const defaultSeed = 20261225
export const defaultPairs = 36
export const origins = [0, 99_000_000]
const sizes = [32, 64, 128]

function random(seed) {
  let state = seed
  return n => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return Math.floor(state * n / 2 ** 32)
  }
}

// All coordinates are dyadic. Require the homogeneous middle control of
// each rational circular segment to be strictly within its endpoint sector.
// Positive weights then keep the open arc in that sector, disjoint from
// all other edges. The first two straight edges meet in a reflex corner.
function ring(next, n, radius, cx, cy) {
  const q = n / 4
  const vertices = []
  const snap = v => Math.round(v * 4096) / 4096
  for (let i = 0; i < n; ++i) {
    const j = i % q
    const r = radius * (i % 2 ? 63 + next(14) : 93 + next(14)) / 100
    let x = snap(r * (q*q - j*j) / (q*q + j*j))
    let y = snap(r * (2*q*j) / (q*q + j*j))
    for (let turn = 0; turn < Math.floor(i / q); ++turn) [x, y] = [-y, x]
    vertices.push([x, y])
  }
  return vertices.map(([x,y], i) => {
    const [u,v] = vertices[(i + 1) % n]
    assert.ok(x*v - y*u > 0)
    const kind = i < 2 ? 0 : i === 2 ? 1 : i === 3 ? -1 : next(3) - 1
    let k = kind * (1 + next(12)) / 32
    while (k) {
      const m = (1 - k*k) / 2
      const a = m*(x+u) + k*(v-y), b = m*(y+v) + k*(x-u)
      if (x*b - y*a > 1 && a*v - b*u > 1) break
      k /= 2
      assert.ok(Math.abs(k) >= 2 ** -16)
    }
    return [cx + x, cy + y, k]
  })
}

export function * mixedCases(seed = defaultSeed, pairs = defaultPairs) {
  assert.ok(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff)
  assert.ok(Number.isInteger(pairs) && pairs >= 1 && pairs <= 1000)
  for (let index = 0; index < pairs; index++) {
    const next = random((seed + Math.imul(index, 0x9e3779b9)) >>> 0)
    const n = sizes[index % sizes.length]
    const m = sizes[(index + Math.floor(index / 3)) % sizes.length]
    const placements = [
      ['dense', 1 + next(8), 1 + next(8), 100],
      ['cross', 30 + next(48), next(56) - 28, 88 + next(25)],
      ['fringe', 146 + next(42), next(48) - 24, 100],
      ['nested', next(8), next(8), 42],
      ['scatter', next(200) - 100, next(220) - 110, 65 + next(58)],
      ['cross', 83 + next(54), next(56) - 28, 88 + next(25)],
    ]
    const [mode, dx, dy, radius] = placements[Math.floor(index / 3) % placements.length]
    const local = [ring(next,n,100,0,0), ring(next,m,radius,dx,dy)]
    for (const origin of origins) {
      const contours = local.map(loop => loop.map(([x,y,k]) => [origin+x, y-origin, k]))
      for (const operation of ['intersection','union','difference']) {
        const id = ['mixed',seed,index,origin,operation].join('-')
        yield {index, mode, origin, request:{id, operation, contours, tolerance:1e-7}}
      }
    }
  }
}
