import { checkCurvedCells } from './arc-certificate.js'
import type { KJPlanarContour, KJPlanarContourRequest } from '../planar-contours.js'
import { deepFreeze } from '../utils.js'

export interface KJPlanarBooleanCertificate {
  readonly status: 'verified_exact' | 'unverified'
  readonly reason?: string
  readonly slabs: number
  readonly checksPassed: readonly string[]
  readonly omitted: readonly string[]
  /** Exact filled area in squared drawing units, coefficient times two to exponent, times pi when marked. */
  readonly area?: { readonly coefficient: string; readonly exponent: number; readonly multiplier?: 'pi' }
  readonly symmetricDifferenceAreaBound?: 0
  /** For all differing cells, upper distances to the combined input
   * boundaries and to the output boundary. Each value is its coefficient
   * times 2^exponent in drawing units. Neither is a Hausdorff bound. */
  readonly differenceBand?: {
    readonly sourceCoefficient: string
    readonly outputCoefficient: string
    readonly exponent: number
  }
  /** Outward bounds for area of differing open cells. Multiply each integer
   * coefficient by 2^exponent. A bound does not certify topology or equality. */
  readonly differenceArea?: {
    readonly lowerCoefficient: string
    readonly upperCoefficient: string
    readonly exponent: number
    readonly cells: number
  }
}

type Point = { x: bigint; y: bigint }
type Edge = { a: Point; b: Point; dx: bigint; dy: bigint; ring: number }
type Fraction = { n: bigint; d: bigint }
const min = (a: bigint, b: bigint) => a < b ? a : b
const max = (a: bigint, b: bigint) => a > b ? a : b
const cross = (x: bigint, y: bigint, u: bigint, v: bigint) => x * v - y * u
const ratio = (n: bigint, d: bigint) => d < 0n ? { n: -n, d: -d } : { n, d }
const cmp = (a: Fraction, b: Fraction) => {
  const z = a.n * b.d - b.n * a.d
  return z < 0n ? -1 : z > 0n ? 1 : 0
}
const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y

// Lift each finite coordinate directly from its binary64 representation.
// A common power of two then puts every endpoint on the same integer grid.
export function dyadic(value: number): [bigint, number] {
  if (value === 0) return [0n, 0]
  const data = new DataView(new ArrayBuffer(8))
  data.setFloat64(0, Math.abs(value))
  const bits = data.getBigUint64(0), e = Number(bits >> 52n)
  let mantissa = (bits & ((1n << 52n) - 1n)) | (e ? 1n << 52n : 0n)
  let power = (e || 1) - 1075
  while (!(mantissa & 1n)) { mantissa >>= 1n; power++ }
  return [value < 0 ? -mantissa : mantissa, power]
}

/**
 * Certify equality of regularized planar regions for binary64
 * line and arc rings. Independent of native clipping, arc predicates and area metadata.
 * Invalid or unsupported geometry never receives a positive certificate.
 */
export function checkExactBoolean(input: KJPlanarContourRequest, contours: readonly KJPlanarContour[]): KJPlanarBooleanCertificate {
  let slabs = 0
  const decline = (reason: string): KJPlanarBooleanCertificate => ({
    status: 'unverified', reason, slabs, checksPassed: [], omitted: ['exact-set-equivalence'],
  })
  const op = input?.operation
  if (!['union', 'intersection', 'difference'].includes(op) ||
      !Array.isArray(input.contours) || input.contours.length !== 2 ||
      !Array.isArray(contours) || contours.length > 62) return decline('unsupported-geometry')
  const rings: readonly KJPlanarContour[] = [...input.contours, ...contours]
  if (rings[0]?.vertices?.length === 2 || rings[1]?.vertices?.length === 2) {
    const disk = diskProof(op, rings)
    if (disk) return disk
  }
  const coords = new Map<number, [bigint, number]>()
  let count = 0, exponent = 0, curved = false
  for (const r of rings) {
    if (r?.closed !== true || !Array.isArray(r.vertices) || r.vertices.length < 2) return decline('invalid-ring')
    count += r.vertices.length
    if (count > 128) return decline('edge-budget')
    for (const v of r.vertices) {
      const p = v?.point
      if (!Array.isArray(p) || p.length !== 3 || p[2] !== 0 || (v.bulge !== undefined && !Number.isFinite(v.bulge))) return decline('unsupported-geometry')
      if (v.bulge) curved = true
      for (const x of [p[0], p[1]]) {
        if (!Number.isFinite(x)) return decline('nonfinite-coordinate')
        if (!coords.has(x)) {
          const pair = dyadic(x)
          coords.set(x, pair)
          exponent = Math.min(exponent, pair[1])
        }
      }
    }
  }
  const lift = (x: number) => {
    const [m, e] = coords.get(x)!
    return m << BigInt(e - exponent)
  }
  if (curved) return checkCurvedCells(op,rings,lift,dyadic,exponent)
  const edges: Edge[] = [], xs: Fraction[] = []
  let twiceArea = 0n
  for (const [id, r] of rings.entries()) {
    const points = r.vertices.map(({ point: [x, y] }) => ({ x: lift(x), y: lift(y) }))
    if (new Set(points.map(p => p.x + ',' + p.y)).size !== points.length) return decline('repeated-vertex')
    let sum = 0n
    for (const [i, a] of points.entries()) {
      const b = points[(i+1) % points.length]!
      sum += cross(a.x, a.y, b.x, b.y)
      edges.push({ a, b, dx: b.x-a.x, dy: b.y-a.y, ring: id })
      xs.push({ n: a.x, d: 1n })
    }
    if (sum === 0n) return decline('degenerate-ring')
    if (id >= 2) {
      if ('hole' in r && r.hole !== (sum < 0n)) return decline('inconsistent-hole')
      twiceArea += sum
    }
  }
  // Vertex abscissas already cover collinear overlaps. Within a ring
  // only successive edges may meet at their shared endpoint.
  for (const [i, e] of edges.entries()) {
    for (let j = 0; j < i; j++) {
      const f = edges[j]!
      const den = cross(e.dx,e.dy,f.dx,f.dy)
      const u = f.a.x-e.a.x, v = f.a.y-e.a.y
      const t = cross(u,v,f.dx,f.dy), s = cross(u,v,e.dx,e.dy)
      const adjacent = same(e.a,f.b) || same(e.b,f.a)
      if (!den) {
        if (t || (e.ring !== f.ring && (e.ring < 2 || f.ring < 2))) continue
        const axis = e.dx ? 'x' : 'y'
        const a = e.a[axis], b = e.b[axis], c = f.a[axis], d = f.b[axis]
        const lo = max(min(a,b),min(c,d)), hi = min(max(a,b),max(c,d))
        if (hi > lo || (hi === lo && e.ring === f.ring && !adjacent)) return decline('coincident-boundary')
        continue
      }
      const lo = min(0n,den), hi = max(0n,den)
      if (t < lo || s < lo || t > hi || s > hi) continue
      if (e.ring === f.ring && !adjacent) return decline('self-intersection')
      if (e.ring >= 2 && f.ring >= 2 && t !== 0n && t !== den && s !== 0n && s !== den) return decline('crossed-output')
      xs.push(ratio(e.a.x*den + t*e.dx, den))
    }
  }
  // Between critical abscissas the order of all linear boundaries is
  // constant. An exact mediant tests every open cell in that slab.
  xs.sort(cmp)
  for (let i = 1; i < xs.length; i++) {
    const l = xs[i-1]!, r = xs[i]!
    if (!cmp(l,r)) continue
    const x = l.n+r.n, w = l.d+r.d
    const hits: (Fraction & { ring: number; delta: number })[] = []
    for (const e of edges) {
      if (x <= min(e.a.x,e.b.x)*w || x >= max(e.a.x,e.b.x)*w) continue
      const y = ratio(e.a.y*e.dx*w + (x-e.a.x*w)*e.dy, e.dx*w)
      hits.push({ ...y, ring: e.ring, delta: e.dx > 0n ? 1 : -1 })
    }
    hits.sort(cmp)
    let a = false, b = false, winding = 0
    for (let k = 0; k < hits.length;) {
      const current = hits[k]!
      do {
        const h = hits[k++]!
        if (h.ring === 0) a = !a
        else if (h.ring === 1) b = !b
        else winding += h.delta
      } while (k < hits.length && cmp(current,hits[k]!) === 0)
      const filled = op === 'union' ? a || b : op === 'intersection' ? a && b : a && !b
      if (winding !== Number(filled)) return checkCurvedCells(op,rings,lift,dyadic,exponent)
    }
    if (a || b || winding) return decline('open-boundary')
    slabs++
  }
  let power = 2*exponent-1
  while (twiceArea && !(twiceArea & 1n)) { twiceArea >>= 1n; power++ }
  return deepFreeze({ status: 'verified_exact', slabs,
    checksPassed: ['simple-linear-rings','exact-open-cells','regularized-set-equivalence','exact-dyadic-area'],
    omitted: ['reported-floating-area','pre-binary64-source','curved-geometry','dxf-readback','formal-proof'],
    area: { coefficient: twiceArea.toString(), exponent: twiceArea ? power : 0 },
    symmetricDifferenceAreaBound: 0,
  }) as KJPlanarBooleanCertificate
}

// A diameter gives twice the centre and four times the squared radius
// without division. Compare squared distances by isolating the radical.
function diskProof(op: KJPlanarContourRequest['operation'], rings: readonly KJPlanarContour[]): KJPlanarBooleanCertificate | undefined {
  if (rings.length > 4) return
  const disk = (r: KJPlanarContour) => {
    if (r?.closed !== true || !Array.isArray(r.vertices) || r.vertices.length !== 2) return
    const [a,b] = r.vertices
    if (!a || !b || (a.bulge !== 1 && a.bulge !== -1) || a.bulge !== b.bulge) return
    const lift = (n: number) => {
      const [m,e] = dyadic(n)
      return m << BigInt(e+1074)
    }
    for (const v of [a,b]) {
      if (!Array.isArray(v.point) || v.point.length !== 3 || v.point[2] !== 0 || !v.point.every(Number.isFinite)) return
    }
    const x = lift(a.point[0]), y = lift(a.point[1]), u = lift(b.point[0]), v = lift(b.point[1])
    const rr = (x-u)**2n + (y-v)**2n
    if (!rr) return
    return {x:x+u, y:y+v, rr, hole:a.bulge < 0}
  }
  const a = disk(rings[0]!), b = disk(rings[1]!)
  if (!a || !b) return
  const d = (a.x-b.x)**2n + (a.y-b.y)**2n
  const s = d-a.rr-b.rr, discriminant = s*s - 4n*a.rr*b.rr
  if (discriminant < 0n) return // proper lens
  const apart = s > 0n, aLarger = a.rr > b.rr
  const big = aLarger ? a : b, small = aLarger ? b : a
  const exterior = (c: typeof big) => ({...c,hole:false})
  const expected = op === 'union' ? (apart ? [exterior(a),exterior(b)] : [exterior(big)])
    : op === 'intersection' ? (apart ? [] : [exterior(small)])
    : apart ? [exterior(a)] : aLarger ? [exterior(a),{...b,hole:true}] : []
  if (rings.length !== expected.length+2) return
  let area = 0n
  for (const r of rings.slice(2)) {
    const circle = disk(r)
    if (!circle || ('hole' in r && r.hole !== circle.hole)) return
    const index = expected.findIndex(c => c.x === circle.x && c.y === circle.y && c.rr === circle.rr && c.hole === circle.hole)
    if (index < 0) return
    expected.splice(index,1)
    area += circle.hole ? -circle.rr : circle.rr
  }
  let power = -2150
  while (area && !(area & 1n)) { area >>= 1n; power++ }
  return deepFreeze({status:'verified_exact', slabs:0,
    checksPassed:['exact-disk-relation','oriented-diameter-cycles','regularized-set-equivalence','exact-area-times-pi'],
    omitted:['reported-floating-area','pre-binary64-source','dxf-readback','formal-proof'],
    area:{coefficient:area.toString(),exponent:area ? power : 0, multiplier:'pi'},
    symmetricDifferenceAreaBound:0,
  }) as KJPlanarBooleanCertificate
}
