// Topology only. The caller supplies exact points and the directed support
// of each atomic edge, and checks geometric containment of face boundaries.
function check(ok, message) {
  if (!ok) throw new Error(message)
}
const index = (i, n) => Number.isSafeInteger(i) && i >= 0 && i < n
const big = x => typeof x === 'bigint'
const sign = x => x < 0n ? -1 : x > 0n ? 1 : 0

// Sign of a + b sqrt(r). Only opposing terms need a magnitude comparison.
function side(a, b, r) {
  if (!r || !b) return sign(a)
  if (b < 0n) return a <= 0n ? -1 : sign(a*a - b*b*r)
  return a >= 0n ? 1 : sign(b*b*r - a*a)
}

function ray(vertex, curve, sense) {
  const p = vertex.point
  let x, y, u = 0n, v = 0n, turn = 0, d = 1n
  if ('dx' in curve || 'dy' in curve) {
    check(big(curve.dx) && big(curve.dy) && !('turn' in curve), 'invalid line direction')
    x = BigInt(sense) * curve.dx
    y = BigInt(sense) * curve.dy
  } else {
    const {cx, cy} = curve
    d = curve.d
    check(big(cx) && big(cy) && big(d) && d > 0n &&
      (curve.turn === 1 || curve.turn === -1), 'invalid directed circle')
    // Rotate the radius by a signed quarter turn. Retain the common
    // denominator d*w implicitly, including on the reversed half-edge.
    turn = sense * curve.turn
    const k = BigInt(turn)
    x = k * (cy*p.w - d*p.y)
    y = k * (d*p.x - cx*p.w)
    u = -k*d*p.v
    v = k*d*p.u
  }
  const sx = side(x, u, p.r), sy = side(y, v, p.r)
  check(sx || sy, 'zero tangent')
  const quadrant = sy < 0 ? (sx < 0 ? 2 : 3) : (sx < 0 ? 1 : 0)
  return {vertex, x, y, u, v, d, turn, sx, sy, quadrant}
}

// Strict counterclockwise order, cut at +x. Both rays use the same
// vertex representation, so their determinant lies in a single field.
function compare(a, b) {
  if (a.quadrant !== b.quadrant) return a.quadrant - b.quadrant
  const {r} = a.vertex.point
  const det = side(
    a.x*b.y - b.x*a.y + (a.u*b.v - b.u*a.v)*r,
    a.x*b.v - b.x*a.v + a.u*b.y - b.u*a.y, r)
  if (det) return -det
  if (a.turn !== b.turn) return a.turn - b.turn
  if (!a.turn) return 0

  // On a shared tangent the branches are ordered by signed curvature.
  // For parallel rotated radii, one nonzero absolute projection orders
  // their lengths exactly. The vertex denominator cancels.
  const radiusOrder = a.sx
    ? a.sx * side(a.x*b.d - b.x*a.d, a.u*b.d - b.u*a.d, r)
    : a.sy * side(a.y*b.d - b.y*a.d, a.v*b.d - b.v*a.d, r)
  return -a.turn * radiusOrder
}

function labelComponents(vertices) {
  let count = 0
  for (const root of vertices) {
    check(root.neighbors.length, 'isolated vertex')
    if (root.component !== undefined) continue
    root.component = count++
    const stack = [root]
    while (stack.length) {
      for (const next of stack.pop().neighbors) {
        if (next.component !== undefined) continue
        next.component = root.component
        stack.push(next)
      }
    }
  }
  return count
}

function checkWalks(walks, rays, vertices) {
  const seen = new Uint8Array(rays.length)
  for (const walk of walks) {
    check(Array.isArray(walk) && walk.length && walk.length <= rays.length, 'invalid walk')
    let incoming = walk.at(-1)
    check(index(incoming, rays.length), 'invalid half-edge')
    for (const h of walk) {
      check(index(h, rays.length), 'invalid half-edge')
      check(!seen[h], 'reused half-edge')
      seen[h] = 1
      // A left turn from incoming to h says that the reverse of incoming
      // immediately follows h in the counterclockwise fan.
      const a = rays[h], b = rays[incoming ^ 1]
      check(a.vertex === b.vertex, 'disconnected walk')
      if (a.vertex.neighbors.length > 1) {
        const order = compare(a, b)
        check(order, h === (incoming ^ 1) ? 'invalid left turn' : 'indistinguishable rays')
        if (order > 0) a.vertex.wraps++
      }
      incoming = h
    }
  }
  check(!seen.includes(0), 'unwalked half-edge')
  // Complete coverage makes the claimed adjacencies a permutation at
  // each vertex. Each cycle must descend at least once. One descent in
  // total proves a single strictly sorted cycle, without sorting the fan.
  for (const vertex of vertices) {
    if (vertex.neighbors.length > 1) check(vertex.wraps === 1, 'invalid left turn')
  }
}

function checkOwners(faces, walks, rays, components) {
  const claimed = new Uint8Array(walks.length)
  const exterior = new Set()
  function claim(w) {
    check(index(w, walks.length), 'invalid face walk')
    check(!claimed[w], 'walk assigned twice')
    claimed[w] = 1
  }
  for (const [id, face] of faces.entries()) {
    check(Array.isArray(face?.holes), 'invalid face holes')
    if (id === 0) check(face.shell === null, 'unbounded face has a shell')
    else claim(face.shell)
    for (const w of face.holes) {
      claim(w)
      // Each connected component contributes exactly one exterior walk,
      // including a tree whose only walk traverses every edge twice.
      const component = rays[walks[w][0]].vertex.component
      check(!exterior.has(component), 'multiple exterior walks for one component')
      exterior.add(component)
    }
  }
  check(!claimed.includes(0), 'unassigned walk')
  check(exterior.size === components, 'missing exterior walk')
}

export function auditTopology(g, points, curves) {
  const {edges, walks, faces} = g
  check(Array.isArray(edges) && Array.isArray(walks) && Array.isArray(faces), 'invalid graph')
  check(Array.isArray(points) && (g.points === undefined || g.points.length === points.length),
    'invalid point count')
  check(Array.isArray(curves) && curves.length === edges.length, 'invalid curve count')
  const vertices = Array.from(points, point => {
    check(point && [point.x, point.y, point.u, point.v, point.r, point.w].every(big) &&
      point.r >= 0n && point.w > 0n, 'invalid exact point')
    return {point, neighbors: [], wraps: 0}
  })
  const rays = []
  for (const [i, edge] of edges.entries()) {
    const {from, to} = edge
    check(index(from, vertices.length) && index(to, vertices.length) && from !== to,
      'invalid edge endpoints')
    const a = vertices[from], b = vertices[to], curve = curves[i]
    check(curve && typeof curve === 'object', 'missing directed curve')
    a.neighbors.push(b)
    b.neighbors.push(a)
    rays.push(ray(a, curve, 1), ray(b, curve, -1))
  }
  const components = labelComponents(vertices)
  check(vertices.length - edges.length + faces.length === components + 1, 'Euler characteristic')
  check(walks.length === faces.length - 1 + components, 'invalid walk count')
  checkWalks(walks, rays, vertices)
  checkOwners(faces, walks, rays, components)
  return {vertices: vertices.length, edges: edges.length, halfEdges: rays.length,
    walks: walks.length, faces: faces.length, components}
}
