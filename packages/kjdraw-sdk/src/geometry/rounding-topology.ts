type Point = readonly [bigint, bigint]
type Ray = readonly [Point, Point]
type Controls = readonly [bigint, bigint, bigint]

const coordinateLimit = 1n << 8192n
const subtract = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]]
const cross = (a: Point, b: Point) => a[0] * b[1] - a[1] * b[0]
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1]

// For two linearly moving vectors, bilinearity gives twice the degree-two
// Bernstein coefficients directly from the initial and final vectors.
function controls([u, v]: Ray, [w, z]: Ray, product: typeof cross): Controls {
  return [2n * product(u, w), product(u, z) + product(v, w), 2n * product(v, z)]
}

// On the unit interval u = 1 - t and v = t are nonnegative. For
// a,c > 0 and b < 0, a*u² + 2*b*u*v + c*v² stays strictly positive
// exactly when a*c > b². Complete the square after multiplying by a:
// (a*u + b*v)² + (a*c - b²)*v². The square vanishes at an interior
// point, so equality is a contact. No roots or subdivisions are needed.
function positive(a: bigint, b: bigint, c: bigint): boolean {
  return a > 0n && c > 0n && (b >= 0n || a * c > b * b)
}

function nonzero(a: bigint, b: bigint, c: bigint) {
  return positive(a,b,c) || positive(-a,-b,-c)
}

// Contact requires both F = det(A-P,B-P) = 0 and G = (A-P)·(B-P) <= 0.
// Eliminate the v² term on F = 0. The remaining linear factor selects a
// closed subinterval on which to test F, even for arbitrarily close roots.
function separated([a,b,c]: Controls, [d,e,f]: Controls) {
  if (nonzero(a,b,c) || positive(d,e,f)) return true
  if ((!a && d <= 0n) || (!c && f <= 0n)) return false
  // With both endpoints on the line, F = 2buv. If it vanishes
  // identically, G already failed strict positivity above.
  if (!a && !c) return b !== 0n
  if (!c) [a,c,d,f] = [c,a,f,d]
  if (c < 0n) { a = -a; b = -b; c = -c }

  // cG - fF = u(pu + qv) with c positive. The endpoint u = 0
  // cannot be a root of F. At least one other root exists.
  const p = c*d - f*a, q = 2n*(c*e - f*b)
  if (p <= 0n && q <= 0n) return false
  if (p >= 0n && q >= 0n) return true

  // The cut has homogeneous coordinates (|q|,|p|). Restrict F to
  // the side where pu + qv <= 0 by using that pair as one endpoint.
  // No division or rounding is needed, including at a double root.
  const u = q < 0n ? -q : q, v = p < 0n ? -p : p
  const left = a*u+b*v, right = b*u+c*v
  const cut = u*left+v*right
  return p < 0n ? nonzero(a,left,cut) : nonzero(cut,right,c)
}

/** Check straight-line interpolation on one common integer grid.
 * The caller has already validated the source embedding. Only a proof
 * on the entire closed time interval returns undefined. A conflict
 * lists all vertex IDs needed to reproduce a failed geometric predicate. */
export function checkRoundingTopology(
  source: readonly Point[],
  target: readonly Point[],
  edges: readonly { from: number; to: number }[],
  conflict?: (vertices: readonly number[]) => void,
): string | undefined {
  if (!Array.isArray(source) || !Array.isArray(target) || !Array.isArray(edges))
    return 'invalid-input'
  const count = source.length
  if (count !== target.length) return 'vertex-count'
  if (count > 64 || edges.length > 128) return 'topology-budget'
  for (const points of [source, target]) {
    for (const p of points) {
      if (!Array.isArray(p) || p.length !== 2) return 'invalid-point'
      for (const x of p) {
        if (typeof x !== 'bigint') return 'invalid-point'
        if (x <= -coordinateLimit || x >= coordinateLimit) return 'topology-budget'
      }
    }
  }
  const neighbors = Array.from({ length: count }, (): number[] => [])
  const valid = (i: number) => Number.isInteger(i) && i >= 0 && i < count
  for (const edge of edges) {
    if (!edge || !valid(edge.from) || !valid(edge.to) || edge.from === edge.to)
      return 'invalid-edge'
    neighbors[edge.from]!.push(edge.to)
    neighbors[edge.to]!.push(edge.from)
  }

  function ray(i: number, j: number): Ray {
    return [subtract(source[j]!, source[i]!), subtract(target[j]!, target[i]!)]
  }
  // The relative position traces a segment containing zero exactly when
  // its endpoints are collinear with zero and have nonpositive dot product.
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < i; j++) {
      const [u, v] = ray(i, j)
      if (cross(u, v) === 0n && dot(u, v) <= 0n) {
        conflict?.([i,j])
        return 'vertex-collision'
      }
    }
  }

  for (let i = 0; i < count; i++) {
    const incident = neighbors[i]!.map(j => ray(i, j))
    for (let j = 0; j < incident.length; j++) {
      for (let k = 0; k < j; k++) {
        const area = controls(incident[j]!, incident[k]!, cross)
        // Initial collinearity must hold identically, even between endpoints.
        if (area[0] === 0n ? area[1] !== 0n || area[2] !== 0n : !nonzero(...area)) {
          conflict?.([i,neighbors[i]![j]!,neighbors[i]![k]!])
          return 'turn'
        }
      }
    }
  }

  // A first intersection of initially disjoint closed segments must
  // involve an endpoint. A transverse interior crossing persists for
  // earlier times, and collinear overlap contains an endpoint.
  for (let i = 0; i < count; i++) {
    const rays = source.map((_, j) => ray(i, j))
    for (const { from, to } of edges) {
      if (from === i || to === i) continue
      const u = rays[from]!, v = rays[to]!
      if (!separated(controls(u, v, cross), controls(u, v, dot))) {
        conflict?.([i,from,to])
        return 'separation-unproved'
      }
    }
  }
  return undefined
}
