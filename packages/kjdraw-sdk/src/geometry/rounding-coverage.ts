import type { KJPlanarContour, KJPlanarContourRequest } from '../planar-contours.js'
import { dyadic } from './planar-certificate.js'

type Point = readonly [bigint,bigint]
type Edge = { ring: number; a: Point; b: Point; dir: Point; cuts: Point[] }
const sub = (a: Point,b: Point): Point => [a[0]-b[0],a[1]-b[1]]
const det = (u: Point,v: Point) => u[0]*v[1]-u[1]*v[0]
const min = (a: bigint,b: bigint) => a < b ? a : b
const max = (a: bigint,b: bigint) => a > b ? a : b

// Split both edges at every event. An interior crossing of two inputs
// must be a vertex of the exact result. Never round a missing intersection
// into a representable one to create the partition.
function partition(e: Edge, f: Edge, vertices: ReadonlyMap<string,Point>) {
  const delta = sub(f.a,e.a)
  const d = det(e.dir,f.dir), t = det(delta,f.dir), s = det(delta,e.dir)
  const same = e.ring === f.ring, output = e.ring >= 2 && f.ring >= 2
  const adjacent = e.a === f.b || e.b === f.a
  if (!d) {
    if (t) return true
    const k = e.dir[0] ? 0 : 1
    const lo = max(min(e.a[k],e.b[k]),min(f.a[k],f.b[k]))
    const hi = min(max(e.a[k],e.b[k]),max(f.a[k],f.b[k]))
    if (lo > hi) return true
    if (same || output) return lo === hi && (!same || adjacent)
    for (const p of [e.a,e.b,f.a,f.b]) {
      if (p[k] < lo || p[k] > hi) continue
      if (p[k] !== e.a[k] && p[k] !== e.b[k]) e.cuts.push(p)
      if (p[k] !== f.a[k] && p[k] !== f.b[k]) f.cuts.push(p)
    }
    return true
  }
  const low = min(0n,d), high = max(0n,d)
  if (t < low || t > high || s < low || s > high) return true
  if (same) return adjacent
  const u = t !== 0n && t !== d, v = s !== 0n && s !== d
  // A native T contact may omit the cut on the through edge. Partition
  // that edge here for the set proof. The frame separately restores and
  // compares every occurrence on the exact directed cycles.
  if (u && v) {
    if (e.ring >= 2 || f.ring >= 2) return false
    const x = t*e.dir[0], y = t*e.dir[1]
    if (x%d || y%d) return false
    const p = vertices.get([e.a[0]+x/d,e.a[1]+y/d].join(','))
    if (!p) return false
    e.cuts.push(p)
    f.cuts.push(p)
  } else if (u) e.cuts.push(s ? f.b : f.a)
  else if (v) f.cuts.push(t ? e.b : e.a)
  return true
}

// Compare the two open cells next to an atomic segment. Shoot a ray
// from its midpoint along +X (or +Y after a quarter turn). Count hits
// strictly ahead for one side, then include the edges through the midpoint
// for the other side. Half-open crossings handle rays through vertices.
function bothSides(a: Point, b: Point, edges: Edge[], op: KJPlanarContourRequest['operation']) {
  const vertical = a[1] === b[1]
  const height = (p: Point) => vertical ? -p[0] : p[1]
  const x = a[0]+b[0], y = a[1]+b[1], h = vertical ? -x : y
  const ahead = [0,0,0], on = [0,0,0]
  for (const edge of edges) {
    const u = 2n*height(edge.a), v = 2n*height(edge.b)
    if ((u > h) === (v > h)) continue
    const side = det(edge.dir,[x-2n*edge.a[0],y-2n*edge.a[1]])
    if (side && (side > 0n) !== (v > u)) continue
    const index = Math.min(edge.ring,2), hits = side ? ahead : on
    hits[index] = hits[index]! + (v > u ? 1 : -1)
  }
  for (const offset of [0,1]) {
    const winding = (i: number) => ahead[i]!+offset*on[i]!
    const A = winding(0) !== 0, B = winding(1) !== 0
    const filled = op === 'difference' ? A && !B : op === 'union' ? A || B : A && B
    if (winding(2) !== Number(filled)) return false
  }
  return true
}

/** Independent exact check for straight local frames whose combined
 * edge count exceeds the general certificate budget. No WASM event
 * ordering, reported areas or previously certified cycles are used. */
export function checkFrameCoverage(input: KJPlanarContourRequest, output: readonly KJPlanarContour[]) {
  if (!['union','intersection','difference'].includes(input.operation) ||
      input.contours.length !== 2 || output.length > 64) return false
  const rings = [...input.contours,...output]
  const numbers = new Map<number,readonly [bigint,number]>()
  let exponent = 0, count = 0, resultCount = 0
  for (const [i,r] of rings.entries()) {
    if (r.closed !== true || r.vertices.length < 3 || (count += r.vertices.length) > 192 ||
        (i >= 2 && (resultCount += r.vertices.length) > 128)) return false
    for (const {point,bulge} of r.vertices) {
      if (point.length !== 3 || point[2] !== 0 || (bulge !== undefined && bulge !== 0)) return false
      for (const value of point) {
        if (!Number.isFinite(value) || Math.abs(value) > 1e9) return false
        if (numbers.has(value)) continue
        const pair = dyadic(value)
        numbers.set(value,pair)
        exponent = Math.min(exponent,pair[1])
      }
    }
  }
  const lift = (v: number) => {
    const [m,e] = numbers.get(v)!
    return m << BigInt(e-exponent)
  }
  const vertices = new Map<string,Point>(), edges: Edge[] = []
  for (const [ring,r] of rings.entries()) {
    const pts = r.vertices.map(({point:[x,y]}): Point => [lift(x),lift(y)])
    if (new Set(pts.map(p => p.join(','))).size !== pts.length) return false
    let area = 0n
    for (const [i,a] of pts.entries()) {
      const b = pts[(i+1)%pts.length]!
      area += det(a,b)
      if (ring >= 2) vertices.set(a.join(','),a)
      edges.push({ring,a,b,dir:sub(b,a),cuts:[a,b]})
    }
    if (!area || (ring >= 2 && 'hole' in r && r.hole !== (area < 0n))) return false
  }
  for (const [i,e] of edges.entries()) for (let j=0; j<i; j++)
    if (!partition(e,edges[j]!,vertices)) return false
  // Every bounded open cell borders at least one such segment. All
  // windings vanish outside the drawing, including for an empty result.
  for (const {dir,cuts} of edges) {
    const k = dir[0] ? 0 : 1
    cuts.sort((a,b) => a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0)
    for (let i=1; i<cuts.length; i++) {
      const a = cuts[i-1]!, b = cuts[i]!
      if (a[k] !== b[k] && !bothSides(a,b,edges,input.operation)) return false
    }
  }
  return true
}
