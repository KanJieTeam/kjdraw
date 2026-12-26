import type { KJAlgebraicBoundary } from './algebraic-boundary.js'

type Point = readonly [bigint,bigint]
type Fraction = { n: bigint; d: bigint }
const fraction = (n: bigint,d: bigint) => d < 0n ? { n: -n, d: -d } : { n,d }
const compare = (a: Fraction,b: Fraction) => {
  const v = a.n*b.d - b.n*a.d
  return v < 0n ? -1 : v > 0n ? 1 : 0
}
const min = (a: bigint,b: bigint) => a < b ? a : b
const max = (a: bigint,b: bigint) => a > b ? a : b
const det = (a: Point,b: Point) => a[0]*b[1] - a[1]*b[0]
const sub = (a: Point,b: Point): Point => [a[0]-b[0],a[1]-b[1]]

/** Recompute open-cell membership before rounding without using WASM
 * event positions/order or a binary64 projection of rational intersections.
 * All points are in a common integer frame. Rings 0 and 1 use parity.
 * Output loops together must have winding 0 outside and +1 inside. */
export function checkLinearCells(graph: KJAlgebraicBoundary, original: readonly Point[], lift: (x: number) => bigint) {
  // Winding uses successive loop starts while motion checks the explicit
  // edges. Require the two descriptions to agree, including multiplicity.
  const used = new Set<number>(), starts = new Set<number>()
  if (original.length !== graph.points.length || graph.loops.length !== graph.holes.length) return false
  for (const loop of graph.loops) for (const [index,id] of loop.entries()) {
    const e = graph.edges[id], next = graph.edges[loop[(index+1)%loop.length]!]
    if (!Number.isInteger(id) || !e || !next || used.has(id) || !Number.isInteger(e.from) ||
        !original[e.from] || e.to !== next.from) return false
    used.add(id)
    starts.add(e.from)
  }
  // A shared junction may start several edges. A point absent from all
  // cycles has no correspondence in the serialized boundary.
  if (used.size !== graph.edges.length || starts.size !== original.length) return false
  const rings = graph.sources.map(r => r.vertices.map(({point: [x,y]}): Point => [lift(x),lift(y)]))
  for (const loop of graph.loops) rings.push(loop.map(i => original[graph.edges[i]!.from]!))
  const edges: { a: Point; b: Point; dir: Point; ring: number }[] = []
  const xs: Fraction[] = []
  for (const [ring,points] of rings.entries()) {
    if (points.length < 3 || new Set(points.map(p => p.join(','))).size !== points.length) return false
    let area = 0n
    for (const [i,a] of points.entries()) {
      const b = points[(i+1)%points.length]!
      area += det(a,b)
      edges.push({ a,b,dir: sub(b,a),ring })
      xs.push(fraction(a[0],1n))
    }
    if (!area || (ring >= 2 && graph.holes[ring-2] !== (area < 0n))) return false
  }
  // Vertex columns also delimit overlaps. Within a ring only consecutive
  // edges may touch. Across output rings only shared endpoints may touch.
  for (const [i,e] of edges.entries()) for (let j=0; j<i; j++) {
    const f = edges[j]!
    const same = e.ring === f.ring
    const output = e.ring >= 2 && f.ring >= 2
    const adjacent = same && (e.a === f.b || e.b === f.a)
    const delta = sub(f.a,e.a), d = det(e.dir,f.dir)
    const t = det(delta,f.dir), s = det(delta,e.dir)
    if (!d) {
      if (t || (!same && !output)) continue
      const k = e.dir[0] ? 0 : 1
      const l = max(min(e.a[k],e.b[k]),min(f.a[k],f.b[k]))
      const h = min(max(e.a[k],e.b[k]),max(f.a[k],f.b[k]))
      if (l < h || (l === h && same && !adjacent)) return false
      continue
    }
    const lo = min(0n,d), hi = max(0n,d)
    if (t < lo || t > hi || s < lo || s > hi) continue
    if (same && !adjacent) return false
    if (!t || t === d || !s || s === d) {
      if (output && ((t && t !== d) || (s && s !== d))) return false
      continue
    }
    if (output) return false
    xs.push(fraction(e.a[0]*d + t*e.dir[0],d))
  }
  xs.sort(compare)
  for (let i=1; i<xs.length; i++) {
    const left = xs[i-1]!, right = xs[i]!
    if (!compare(left,right)) continue
    // Mediant is strictly inside the slab. No ordering change there.
    const x = left.n + right.n, w = left.d + right.d
    const hits: (Fraction & { ring: number; step: number })[] = []
    for (const {a,b,dir: [dx,dy],ring} of edges) {
      if (x <= min(a[0],b[0])*w || x >= max(a[0],b[0])*w) continue
      const hit = fraction(a[1]*w*dx + (x-a[0]*w)*dy,w*dx)
      hits.push({ ...hit,ring,step: dx > 0n ? 1 : -1 })
    }
    hits.sort(compare)
    let a = false, b = false, winding = 0
    for (let j=0; j<hits.length;) {
      const first = hits[j]!
      do {
        const {ring,step} = hits[j++]!
        if (ring === 0) a = !a
        else if (ring === 1) b = !b
        else winding += step
      } while (j < hits.length && !compare(first,hits[j]!))
      const filled = graph.operation === 'union' ? a || b : graph.operation === 'intersection' ? a && b : a && !b
      if (winding !== Number(filled)) return false
    }
    if (a || b || winding) return false
  }
  return true
}
