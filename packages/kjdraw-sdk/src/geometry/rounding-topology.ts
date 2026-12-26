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

// Midpoint de Casteljau, scaled by four on both children to stay integral.
function split([a, b, c]: Controls): [Controls, Controls] {
  const mid = a + 2n * b + c
  return [[4n * a, 2n * (a + b), mid], [mid, 2n * (b + c), 4n * c]]
}

// On the unit interval u = 1 - t and v = t are nonnegative. For
// a,c > 0 and b < 0, a*u² + 2*b*u*v + c*v² stays strictly positive
// exactly when a*c > b². Complete the square after multiplying by a:
// (a*u + b*v)² + (a*c - b²)*v². The square vanishes at an interior
// point, so equality is a contact. No roots or subdivisions are needed.
function positive(a: bigint, b: bigint, c: bigint): boolean {
  return a > 0n && c > 0n && (b >= 0n || a * c > b * b)
}

/** Check straight-line interpolation on one common integer grid.
 * The caller has already validated the source embedding. Only a proof
 * on the entire closed time interval returns undefined. */
export function checkRoundingTopology(
  source: readonly Point[],
  target: readonly Point[],
  edges: readonly { from: number; to: number }[],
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
      if (cross(u, v) === 0n && dot(u, v) <= 0n) return 'vertex-collision'
    }
  }

  let splits = 16384
  // A turn needs strict orientation. For a point P and segment AB we
  // can also exclude contact by proving (A-P) dot (B-P) strictly positive.
  // Each child may use a different proof, including opposite orientations.
  function checkInterval(area: Controls, outside?: Controls, depth = 0): string | undefined {
    const [a, b, c] = area
    if (positive(a, b, c) || positive(-a, -b, -c)) return
    // Neither strict sign holds, so the continuous determinant has
    // at least one zero. A nonincident vertex may still miss the edge.
    if (!outside) return 'turn'
    if (positive(outside[0], outside[1], outside[2])) return
    if ((a === 0n && outside[0] <= 0n) || (c === 0n && outside[2] <= 0n) ||
        outside.every(x => x <= 0n)) return 'separation-unproved'
    if (depth >= 96 || splits-- <= 0) return 'topology-budget'
    const [left, right] = split(area)
    const gap = outside && split(outside)
    return checkInterval(left, gap?.[0], depth + 1) ?? checkInterval(right, gap?.[1], depth + 1)
  }

  for (let i = 0; i < count; i++) {
    const incident = neighbors[i]!.map(j => ray(i, j))
    for (let j = 0; j < incident.length; j++) {
      for (let k = 0; k < j; k++) {
        const area = controls(incident[j]!, incident[k]!, cross)
        // Initial collinearity must hold identically, even between endpoints.
        if (area[0] === 0n) {
          if (area[1] !== 0n || area[2] !== 0n) return 'turn'
        } else {
          const failure = checkInterval(area)
          if (failure) return failure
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
      const failure = checkInterval(controls(u, v, cross), controls(u, v, dot))
      if (failure) return failure
    }
  }
  return undefined
}
