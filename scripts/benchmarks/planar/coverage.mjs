// Reverse probes for the analytic fixture family in cases.mjs. Each target
// ring has a bounded number of witnesses, even for dense chordal outputs.
// This checks necessary boundary points, not a Hausdorff or set equality proof.

function rectangle(x, y, width, height, grow = 0) {
  const points = []
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const u = x + sx * width / 2, v = y + sy * height / 2
      if (grow > 0) {
        for (let i = 0; i <= 4; i++) {
          const angle = i * Math.PI / 8
          points.push([u + sx * grow * Math.cos(angle), v + sy * grow * Math.sin(angle)])
        }
      } else points.push([u, v])
    }
    points.push([x + sx * (width / 2 + grow), y], [x, y + sx * (height / 2 + grow)])
  }
  return points
}

// Two congruent disks or diamonds meet on their perpendicular bisector.
// Take both upper and lower boundary portions, including narrow lens tips.
function sides(shape, x, y, r, left = -r, right = r) {
  const points = []
  for (let i = 0; i <= 8; i++) {
    const u = left + (right - left) * i / 8
    const h = shape === 'disk' ? Math.sqrt((r - u) * (r + u)) : r - Math.abs(u)
    points.push([x + u, y - h], [x + u, y + h])
  }
  if (left < 0 && right > 0) points.push([x, y - r], [x, y + r])
  return points
}

function targets({shape, request, expected}) {
  const {operation, contours: [a,b], distance} = request
  if (expected.exteriors === 0) return []
  const exterior = points => ({hole: false, points})
  const box = ring => {
    const [[x,y],, [u,v]] = ring
    return rectangle((x + u) / 2, (y + v) / 2, u - x, v - y)
  }
  if (shape === 'nested') {
    if (operation === 'difference') return [exterior(box(a)), {hole: true, points: box(b)}]
    return [exterior(box(operation === 'intersection' ? b : a))]
  }

  const r = (a[shape === 'disk' ? 1 : 2][0] - a[0][0]) / 2
  const x = a[0][0] + r, y = a[0][1] + (shape === 'square' ? r : 0)
  if (operation === 'offset') {
    const size = 2 * (r + Math.min(0, distance))
    return [exterior(shape === 'disk' ? sides(shape, x, y, r + distance)
      : rectangle(x, y, size, size, Math.max(0, distance)))]
  }
  const d = b[0][0] - a[0][0]
  const full = cx => exterior(shape === 'square' ? rectangle(cx, y, 2*r, 2*r) : sides(shape, cx, y, r))
  if (expected.exteriors === 2) return [full(x), full(x + d)]
  if (d === 0 || (operation === 'difference' && d >= 2*r)) return [full(x)]
  if (shape === 'square') {
    const width = operation === 'difference' ? d : operation === 'union' ? 2*r + d : 2*r - d
    return [exterior(rectangle(operation === 'difference' ? x - r + d/2 : x + d/2, y, width, 2*r))]
  }
  const first = operation === 'intersection' ? sides(shape, x, y, r, d/2, r) : sides(shape, x, y, r, -r, d/2)
  const second = operation === 'union' ? sides(shape, x+d, y, r, -d/2, r) : sides(shape, x+d, y, r, -r, -d/2)
  return [exterior(first.concat(second))]
}

// Work relative to the segment start to retain small distances at large
// coordinates. If the radial projection misses the arc, only endpoints count.
function nearEdge([px,py], [ax,ay,k], [bx,by], tol) {
  const x = px - ax, y = py - ay, u = bx - ax, v = by - ay
  if (x*x + y*y <= tol*tol || (x-u)**2 + (y-v)**2 <= tol*tol) return true
  if (!k) {
    const dot = x*u + y*v, len2 = u*u + v*v
    return len2 > 0 && dot > 0 && dot < len2 && (x*v - y*u)**2 <= tol*tol*len2
  }
  const f = (1/k - k) / 4
  const cx = u/2 - v*f, cy = v/2 + u*f
  // Rationalize the difference of radii for shallow arcs.
  const denominator = Math.hypot(cx,cy) + Math.hypot(x-cx,y-cy)
  if (Math.abs(x*(x-2*cx) + y*(y-2*cy)) > tol*denominator) return false
  const angle = Math.atan2(Math.sign(k)*(cy*x - cx*y), cx*(cx-x) + cy*(cy-y))
  return (angle < 0 ? angle + 2*Math.PI : angle) <= 4*Math.atan(Math.abs(k))
}

export function coverage(fixture, contours) {
  const required = targets(fixture)
  const tol = fixture.request.tolerance
  const joined = fixture.tangent && contours.length === 1
  if (!joined && contours.length !== required.length) return ['target ring count']
  for (const {vertices} of contours) {
    if (!Array.isArray(vertices) || vertices.length < 2 || !vertices.every(v =>
      Array.isArray(v) && v.length === 3 && v.every(Number.isFinite))) return ['invalid boundary']
    const seen = new Set()
    let pinch = false
    for (const [x,y] of vertices) {
      const key = x + ',' + y
      if (seen.has(key)) {
        const [tx,ty] = fixture.request.contours[1]?.[0] ?? []
        if (!joined || pinch || Math.hypot(x-tx, y-ty) > tol) return ['repeated boundary vertex']
        pinch = true
      }
      seen.add(key)
    }
  }
  const matches = required.map(({hole,points}) => contours.map(c =>
    c.hole === hole && points.every(p => c.vertices.some((a,i,ring) =>
      nearEdge(p, a, ring[(i+1) % ring.length], tol)))))
  if (matches.some(row => !row.includes(true))) return ['missing target boundary']
  if (!joined && matches.length === 2 &&
    !(matches[0][0] && matches[1][1] || matches[0][1] && matches[1][0])) return ['duplicate boundary']
  return []
}
