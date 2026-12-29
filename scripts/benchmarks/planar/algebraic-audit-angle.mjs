import { auditRadians } from './algebraic-audit-degrees.mjs'
import { fixedAbscissa } from './algebraic-audit-sector.mjs'
// Independent endpoint audit. Coordinates are (x + u sqrt(r), y + v sqrt(r)) / w.
// Only the input angle and the convention for one turn use binary64.
const sign = a => a < 0n ? -1 : a > 0n ? 1 : 0

function dyad(value) {
  // A nonintegral double has magnitude below 2^52, so scaling is exact and safe.
  let denominator = 1n
  while (!Number.isInteger(value)) {
    value *= 2 ** 52
    denominator <<= 52n
  }
  return [BigInt(value), denominator]
}

function fraction(angle,degrees) {
  const [turn, divisor] = degrees===undefined ? dyad(2*Math.PI) : [360n,1n]
  const [a, b] = dyad(degrees??angle)
  const d = b * turn
  let n = a * divisor % d
  if (n < 0n) n += d
  let x = n, y = d
  while (y) [x, y] = [y, x % y]
  return [n / x, d / x]
}

function validatePoint(p) {
  if (!p || [p.x, p.y, p.u, p.v, p.r, p.w].some(z => typeof z !== 'bigint') ||
      p.w <= 0n || p.r < 0n) throw new Error('invalid algebraic point')
}

function rationalXY({x, y, u, v, r}) {
  if (!r || (!u && !v)) return [x, y]
  let a = 1n << BigInt(Math.ceil(r.toString(2).length / 2))
  while (a * a > r) a = (a + r / a) >> 1n
  if (a * a !== r) throw new Error('irrational angular proxy')
  return [x + u * a, y + v * a]
}

// A displacement certificate alone permits arbitrarily large parameter
// denominators. A published network tip must satisfy the representation
// contract as well. Reduce the inverse projection after removing any
// redundant square radicals and the exact quadrant rotation. The wire
// weight itself can change when another incidence supplies the vertex.
export function checkAngleGrid(p, cx, cy, radius, evidence) {
  const [n,d]=evidence.turn.map(BigInt)
  const [x,y]=rationalXY(p),R=radius*p.w
  const [X,Y]=rotate(x-cx*p.w,y-cy*p.w,4n-4n*n/d)
  if (X<=0n || Y<=0n || X*X+Y*Y!==R*R)
    throw new Error('invalid angular proxy quadrant')
  let u=R+X,v=Y
  while (v) [u,v]=[v,u%v]
  if (R+X>u<<BigInt(evidence.bits)) throw new Error('angular proxy denominator exceeds declared precision')
}

// Sign of a + b sqrt(r), then of c sqrt(d) - (a + b sqrt(r)), d > 0.
// Squaring preserves order only on the positive half-line.
function rootSign(a, b, r) {
  if (!b || !r) return sign(a)
  if (!a || sign(a) === sign(b)) return sign(b)
  return sign(a * a - b * b * r) * sign(a) || 0
}

function compareRoot(c, d, a, b, r) {
  const s = sign(c), t = rootSign(a, b, r)
  if (s !== t) return s || -t
  return s * rootSign(c * c * d - a * a - b * b * r, -2n * a * b, r) || 0
}

function rotate(x, y, quarters) {
  for (let i = 0n; i < quarters; i++) [x, y] = [-y, x]
  return [x, y]
}

// Integral from 0 to 1 of 1/(1-2t(1-t)) is pi/2 (substitute 2t-1).
// Integrating the geometric series gives terms 2^j (j!)^2 / (2j+1)!.
// Consecutive ratios j/(2j+1) are below 1/2. Backwards evaluation loses
// <2 units to flooring, and the omitted tail is <1 unit at scale S.
const quarterCache = new Map()
function quarterTurn(precision, S) {
  if (!quarterCache.has(precision)) {
    let sum = 0n
    for (let j = BigInt(precision + 2); j > 0n; j--) sum = S + sum * j / (2n * j + 1n)
    quarterCache.set(precision, sum)
  }
  return quarterCache.get(precision)
}

// A disk around (cos, sin) in units of 1/S, obtained by powering a small
// rational rotation. For the local angle alpha, 0 <= alpha - h/S < 4/S.
// Set z=h/D. The starting vector has argument 2 atan(z). After m-1
// squarings its unrounded angle differs from h/S by <= 2^m z^3/3
// (< 8/(3S)), since z - atan(z) is the integral of t^2/(1+t^2).
// All truncated vectors stay in the unit disk, where squaring is
// 2-Lipschitz. Rounding thus costs < sqrt(2)*2^m/D, then sqrt(2)/S
// for the final rescale. Chord <= angle and 4 + 8/3 + 2 sqrt(2) < 10.
const diskRadius = 10n
function direction(n, d, precision) {
  const S = 1n << BigInt(precision)
  const m = Math.ceil(precision / 2)
  const factor = 1n << BigInt(m), D = S * factor
  const h = quarterTurn(precision, S) * (4n * n % d) / d
  const den = D * D + h * h
  let x = D * (D * D - h * h) / den, y = 2n * D * D * h / den
  for (let i = 1; i < m; i++) [x, y] = [(x * x - y * y) / D, 2n * x * y / D]
  const [cos, sin] = rotate(x / factor, y / factor, 4n * n / d)
  return {S, cos, sin, precision}
}

function refine(n, d, precision) {
  if (precision >= 24576) throw new Error('angular separation budget exhausted')
  return direction(n, d, Math.min(2 * precision, 24576))
}

function describe({cos, sin, precision}) {
  return {precision, cos: String(cos), sin: String(sin), radius: Number(diskRadius)}
}

export function certifyAngle(angle, centerX, centerY, radius, p, bits, exact, degrees, degreeMode) {
  if (!Number.isFinite(angle) || [centerX, centerY, radius].some(v => typeof v !== 'bigint') ||
      radius <= 0n || ![96, 192, 384, 768, 1536, 3072, 6144, 12288, 24576].includes(bits))
    throw new Error('invalid angle or circle bound')
  validatePoint(p)
  if (degrees!==undefined && (!Number.isFinite(degrees) || auditRadians(degrees,degreeMode)!==angle))
    throw new Error('degree/radian mismatch')
  const [n, d] = fraction(angle,degrees)
  const octantPhase = 8n % d === 0n
  if (exact !== (octantPhase || 12n % d === 0n))
    throw new Error(degrees===undefined?'incorrect octant exactness':'incorrect degree exactness')
  const evidence = {turn: [String(n), String(d)], bits, exact}
  if (degrees!==undefined) evidence.degrees=degrees

  if (exact && !octantPhase) {
    // Off-axis twelfths have |2 cos|, |2 sin| equal to 1 and sqrt(3)
    // in one order. Compare coordinates separately so equivalent fields
    // (e.g. sqrt(12)/4) are accepted without trusting the stored radicand.
    const j = Number(12n*n/d)
    const sx = j>3 && j<9 ? -1n : 1n, sy = j>6 ? -1n : 1n
    function compareX(q) {
      validatePoint(q)
      return compareRoot(sx*radius*q.w,j%2?3n:1n,
        2n*(q.x-centerX*q.w),2n*q.u,q.r)
    }
    if (compareX(p) || compareRoot(sy*radius*p.w,j%2?1n:3n,
      2n*(p.y-centerY*p.w),2n*p.v,p.r))
      throw new Error('incorrect twelfth coordinates')
    evidence.twelfth=j
    return {compareX,evidence}
  }

  if (exact) {
    const octant = 8n * n / d
    const [x, y] = rotate(1n, octant % 2n, octant / 2n)
    const k = 1n + octant % 2n // offset = (x,y) * radius * sqrt(k) / k
    function compareX(q) {
      validatePoint(q)
      return compareRoot(x * radius * q.w, k, k * (q.x - centerX * q.w), k * q.u, q.r)
    }
    if (compareX(p) || compareRoot(y * radius * p.w, k, k * (p.y - centerY * p.w), k * p.v, p.r))
      throw new Error('incorrect octant coordinates')
    evidence.octant = Number(octant)
    return {compareX, evidence}
  }

  const [px, py] = rationalXY(p)
  const scale = radius * p.w
  let disk = direction(n, d, bits + 24)
  // In units of 1/(w*S), the proxy must be strictly inside the tolerance
  // disk even after adding the direction uncertainty. Refine on overlap.
  for (;;) {
    const {S, cos, sin} = disk
    const dx = (px - centerX * p.w) * S - scale * cos
    const dy = (py - centerY * p.w) * S - scale * sin
    const distance2 = dx * dx + dy * dy
    const limit = S >> BigInt(bits - 3)
    if (distance2 < (scale * (limit - diskRadius)) ** 2n) break
    if (distance2 >= (scale * (limit + diskRadius)) ** 2n) throw new Error('angular proxy error')
    disk = refine(n, d, disk.precision)
  }
  evidence.disk = describe(disk)

  function compare(q, fixed) {
    validatePoint(q)
    const a = q.x - centerX * q.w, b = radius * q.w
    // A reduced fifth or tenth has cosine (+/-1 +/- sqrt(5))/4.
    if (d === 5n || d === 10n) {
      const j = 10n * n / d
      return compareRoot(j < 3n || j > 7n ? b : -b, 5n,
        4n * a - (j % 2n ? b : -b), 4n * q.u, q.r)
    }
    for (;;) {
      const {S, cos} = disk
      const mid = b * cos - a * S, gap = b * diskRadius
      if (rootSign(mid - gap, -q.u * S, q.r) > 0) return 1
      if (rootSign(mid + gap, -q.u * S, q.r) < 0) return -1
      // Only a verified on-circle event has a second ordering proof.
      // A bare x query retains its original precision limit.
      if (disk.precision>=24576 && fixed!==undefined) return fixed
      disk = refine(n, d, disk.precision)
      evidence.orderDisk = describe(disk)
    }
  }
  function compareCut(q) {
    const side=fixedAbscissa({n,d},centerX,centerY,radius,q)
    if (!side || compare(q,side)!==side) throw new Error('inconsistent fixed contact order')
    return side
  }
  return {compareX:q=>compare(q), compareCut, evidence}
}
