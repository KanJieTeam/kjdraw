import { KJValidationError } from './errors.js'
import {
  add2 as add,
  subtract2 as sub,
  multiply2 as mul,
  dot2 as dot,
  cross2 as cross,
  distance2 as dist,
  vec2,
} from './geometry/vector2.js'
import { arcSweep } from './geometry/measure.js'
import type { KJReadonlyObjectRecord as Entity, KJObjectPayload } from './schema.js'
import type { KJDraftPoint as P } from './drafting.js'

export interface KJExtraSpec {
  type: string
  payload: KJObjectPayload
}
export interface KJExtraInput {
  tool: number
  ids?: readonly string[]
  points?: readonly P[]
  /** All angles in this panel are in degrees. */
  angle?: number
  spin?: number
  length?: number
  radius?: number
  count?: number
  scale?: boolean
  split?: boolean
  fromStart?: boolean
  branch?: number
  tolerance?: number
  allBranches?: boolean
  ellipse?: 'focus' | 'four' | 'inscribed'
  x?: string
  y?: string
  from?: number
  to?: number
  step?: number
  module?: number
}

const TAU = 2 * Math.PI,
  eps = 1e-10
export const rad = (v: number) => (v * Math.PI) / 180
export const angle = (v: P) => Math.atan2(v[1], v[0])
const perp = (v: P): P => [-v[1], v[0]]
const norm = (p: P) => Math.hypot(...p)
const polar = (a: number, r = 1): P => [Math.cos(a) * r, Math.sin(a) * r]
const xyz = (p: P) => [...vec2(p), 0]
export function check(ok: unknown, msg: string): asserts ok {
  if (!ok) throw new KJValidationError(msg)
}
export function positive(n: number | undefined) {
  check(Number.isFinite(n) && n! > 0, '请输入正数 / Positive value required')
  return n!
}
export function count(n: number | undefined, min = 2, max = 1000) {
  check(Number.isInteger(n) && n! >= min && n! <= max, `整数范围 / Integer range ${min}–${max}`)
  return n!
}
export function xy(v: unknown) {
  return vec2(v as number[])
}
const unit = (v: P) => mul(v, 1 / positive(norm(v)))
const line = (a: P, b: P): KJExtraSpec => ({
  type: 'LINE',
  payload: { start: xyz(a), end: xyz(b) },
})
const circle = (c: P, r: number): KJExtraSpec => ({
  type: 'CIRCLE',
  payload: { center: xyz(c), radius: positive(r) },
})
const arc = (c: P, r: number, a: number, b: number): KJExtraSpec => ({
  type: 'ARC',
  payload: { center: xyz(c), radius: r, startAngle: a, endAngle: b, clockwise: false },
})
const poly = (vertices: readonly P[], closed = false): KJExtraSpec => ({
  type: 'LWPOLYLINE',
  payload: { vertices: vertices.map((p) => ({ point: xyz(p) })), closed },
})
function asLine(e: Entity) {
  check(e?.type === 'LINE', '请选择直线 / Pick a line')
  const a = xy(e.payload.start),
    b = xy(e.payload.end)
  return { a, b, u: unit(sub(b, a)) }
}
function asCircle(e: Entity) {
  check(e?.type === 'CIRCLE' || e?.type === 'ARC', '请选择圆 / Pick a circle')
  return { c: xy(e.payload.center), r: positive(Number(e.payload.radius)) }
}
type Circle = ReturnType<typeof asCircle>

/** A common arc-length parameterization for ticks, break points and temporary snaps. */
export function divisionPath(e: Entity) {
  if (e.type === 'LINE') {
    const { a, b, u } = asLine(e),
      length = dist(a, b)
    const at = (t: number) => add(a, mul(u, t * length))
    return {
      length,
      at,
      parameter: (p: readonly number[]) => dot(sub(p, a), u) / length,
      normal: () => perp(u),
      part: (t: number, s: number) => line(at(t), at(s)),
    }
  }
  const { c, r } = asCircle(e),
    a = e.type === 'CIRCLE' ? 0 : Number(e.payload.startAngle)
  const sweep = e.type === 'CIRCLE' ? TAU : arcSweep(e.payload)
  const normal = (t: number) => polar(a + t * sweep)
  return {
    length: r * Math.abs(sweep),
    parameter: (p: readonly number[]) =>
      (((((Math.atan2(p[1]! - c[1], p[0]! - c[0]) - a) * Math.sign(sweep)) % TAU) + TAU) % TAU) /
      Math.abs(sweep),
    at: (t: number) => add(c, mul(normal(t), r)),
    normal,
    part: (t: number, s: number) =>
      sweep < 0 ? arc(c, r, a + s * sweep, a + t * sweep) : arc(c, r, a + t * sweep, a + s * sweep),
  }
}
export function divisionMarks(e: Entity, n: number, size: number, split: boolean) {
  const path = divisionPath(e),
    out: KJExtraSpec[] = []
  for (let i = 0; i < n; i++) {
    const t = i / n,
      p = path.at(t),
      v = mul(path.normal(t), size / 2)
    if (i || e.type === 'CIRCLE') out.push(line(sub(p, v), add(p, v)))
    if (split) {
      const part = path.part(t, (i + 1) / n)
      out.push({ ...part, payload: { ...part.payload, ...styleOf(e) } })
    }
  }
  return out
}
export function styleOf(e: Entity): KJObjectPayload {
  const p = e.payload
  return {
    layerId: String(p.layerId),
    color: p.color ?? 256,
    trueColor: p.trueColor ?? null,
    linetypeId: p.linetypeId ?? null,
    linetypeName: p.linetypeName ?? null,
    lineweight: p.lineweight ?? -1,
    linetypeScale: p.linetypeScale ?? 1,
  }
}

function commonTangents(a: Circle, b: Circle) {
  const d = sub(b.c, a.c),
    l = norm(d),
    out: KJExtraSpec[] = []
  if (!l) return out
  const u = unit(d)
  for (const sign of [1, -1]) {
    const k = (a.r - sign * b.r) / l
    if (Math.abs(k) > 1 + eps) continue
    const h = Math.sqrt(Math.max(0, 1 - k * k))
    for (const side of h > eps ? [1, -1] : [1]) {
      const n = add(mul(u, k), mul(perp(u), h * side)),
        p = add(a.c, mul(n, a.r)),
        q = add(b.c, mul(n, sign * b.r))
      out.push(line(p, dist(p, q) > eps ? q : add(p, mul(perp(n), l))))
    }
  }
  return out
}

/** For each internal/external choice, subtract the first squared distance
 * equation from the other two. Their common line in (x,y,r) intersects
 * the first cone in at most two points. Pivoting also covers collinear centres. */
function tangentCircles(circles: [Circle, Circle, Circle]) {
  const [a, b, c] = circles,
    out: KJExtraSpec[] = []
  const scale = Math.max(a.r, b.r, c.r, dist(a.c, b.c), dist(a.c, c.c))
  const centers = circles.map((o) => mul(sub(o.c, a.c), 1 / scale))
  for (const s1 of [-1, 1])
    for (const s2 of [-1, 1])
      for (const s3 of c.r ? [-1, 1] : [1]) {
        const radii = [(s1 * a.r) / scale, (s2 * b.r) / scale, (s3 * c.r) / scale],
          r0 = radii[0]!
        const row = (i: number) => {
          const [x, y] = centers[i]!,
            r = radii[i]!
          return [x, y, r - r0, (x * x + y * y - r * r + r0 * r0) / 2]
        }
        const u = row(1),
          v = row(2),
          det = (i: number, j: number) => u[i]! * v[j]! - v[i]! * u[j]!
        const d = [det(1, 2), det(2, 0), det(0, 1)]
        const k = d.reduce((best, value, i) => (Math.abs(value) > Math.abs(d[best]!) ? i : best), 0)
        if (Math.abs(d[k]!) < 1e-14) continue
        const i = (k + 1) % 3,
          j = (k + 2) % 3,
          base = [0, 0, 0]
        base[i] = det(3, j) / d[k]!
        base[j] = det(i, 3) / d[k]!
        const [x, y, r] = base as [number, number, number]
        const [dx, dy, dr] = d.map((v) => v / d[k]!) as [number, number, number]
        const A = dx * dx + dy * dy - dr * dr,
          B = x * dx + y * dy - (r + r0) * dr,
          C = x * x + y * y - (r + r0) ** 2
        const disc = B * B - A * C
        if (disc < -1e-12) continue
        const q = -B - (B >= 0 ? 1 : -1) * Math.sqrt(Math.max(0, disc))
        const roots = Math.abs(A) < 1e-14 ? [-C / (2 * B)] : q === 0 ? [0] : [q / A, C / q]
        for (const t of roots) {
          const p: P = [x + dx * t, y + dy * t],
            radius = r + dr * t
          if (!Number.isFinite(radius) || radius < eps || !p.every(Number.isFinite)) continue
          if (
            !centers.every(
              (center, i) =>
                Math.abs(radius + radii[i]!) > eps &&
                Math.abs(dist(p, center) - Math.abs(radius + radii[i]!)) <=
                  1e-8 * Math.max(1, radius),
            )
          )
            continue
          const center = add(a.c, mul(p, scale))
          if (
            !out.some(
              (o) =>
                dist(center, xy(o.payload.center)) < 1e-8 * scale &&
                Math.abs(radius * scale - Number(o.payload.radius)) < 1e-8 * scale,
            )
          )
            out.push(circle(center, radius * scale))
        }
      }
  return out
}

function continuation(e: Entity, end: P, fromStart: boolean) {
  check(e && ['LINE', 'ARC'].includes(e.type), '请选择直线或圆弧 / Pick a line or arc')
  const path = divisionPath(e),
    t = fromStart ? 0 : 1,
    start = path.at(t)
  let n = path.normal(t)
  if (e.type === 'ARC' && !e.payload.clockwise) n = mul(n, -1)
  if (fromStart) n = mul(n, -1)
  const chord = sub(end, start),
    k = dot(chord, n)
  check(Math.abs(k) > eps * norm(chord), '终点在切线上 / Endpoint on tangent')
  const offset = dot(chord, chord) / (2 * k),
    c = add(start, mul(n, offset)),
    a = angle(sub(start, c)),
    b = angle(sub(end, c))
  return offset > 0 ? arc(c, offset, a, b) : arc(c, -offset, b, a)
}

function ellipse(c: P, u: P, b: number): KJExtraSpec {
  const a = positive(norm(u))
  positive(b)
  return {
    type: 'ELLIPSE',
    payload: {
      center: xyz(c),
      majorAxis: xyz(b > a ? mul(perp(u), b / a) : u),
      ratio: Math.min(a, b) / Math.max(a, b),
      startParameter: 0,
      endParameter: TAU,
    },
  }
}
function throughFour(pts: readonly P[], rotation: number) {
  // Given the axis direction, solve for x² + B y² + D x + E y = 0
  // in local coordinates with the first point at the origin.
  const u = polar(rotation),
    v = perp(u)
  const rows = pts.slice(1, 4).map((p) => {
    const q = sub(p, pts[0]!),
      x = dot(q, u),
      y = dot(q, v)
    return [y * y, x, y, -x * x]
  })
  for (let i = 0; i < 3; i++) {
    rows.splice(i, 3 - i, ...rows.slice(i).sort((a, b) => Math.abs(b[i]!) - Math.abs(a[i]!)))
    const pivot = rows[i]!,
      m = pivot[i]!
    check(Math.abs(m) > eps, '四点约束不唯一，请改变轴角 / Change axis angle or points')
    for (let j = 0; j < 4; j++) pivot[j] = pivot[j]! / m
    for (const row of rows) {
      if (row === pivot) continue
      const f = row[i]!
      for (let j = 0; j < 4; j++) row[j] = row[j]! - f * pivot[j]!
    }
  }
  const solve = (i: number) => rows[i]![3]!
  const B = positive(solve(0)),
    x = -solve(1) / 2,
    y = -solve(2) / (2 * B),
    a = Math.sqrt(x * x + B * y * y)
  return ellipse(add(pts[0]!, add(mul(u, x), mul(v, y))), mul(u, a), a / Math.sqrt(B))
}
function inscribed([p, q, r, s]: [P, P, P, P]) {
  const e = [sub(q, p), sub(r, q), sub(s, r), sub(p, s)]
  check(
    e.every((v, i) => cross(v, e[(i + 1) % 4]!) * cross(e[0]!, e[1]!) > 0),
    '请依次选择凸四边形顶点 / Pick a convex quadrilateral in order',
  )
  // Map the unit square and its incircle to the quadrilateral. Transform
  // the dual conic, whose support lines stay tangent under this homography.
  const a = sub(q, r),
    b = sub(s, r),
    d = add(sub(p, q), sub(r, s)),
    k = cross(a, b)
  const g = cross(d, b) / k,
    h = cross(a, d) / k,
    U = mul(sub(q, p), (1 + g) / 2),
    V = mul(sub(s, p), (1 + h) / 2)
  const m = add(U, V),
    w = 1 + (g + h) / 2,
    z = w * w - (g * g + h * h) / 4
  const c = mul(sub(mul(m, w), add(mul(U, g / 2), mul(V, h / 2))), 1 / z)
  const S = (i: 0 | 1, j: 0 | 1) => c[i] * c[j] + (U[i] * U[j] + V[i] * V[j] - m[i] * m[j]) / z
  const xx = S(0, 0),
    yy = S(1, 1),
    xy = S(0, 1),
    delta = Math.hypot(xx - yy, 2 * xy)
  return ellipse(
    add(p, c),
    polar(Math.atan2(2 * xy, xx - yy) / 2, Math.sqrt((xx + yy + delta) / 2)),
    Math.sqrt((xx + yy - delta) / 2),
  )
}

// Numeric expressions only. Parse once, then sample the bounded interval.
type Numeric = (t: number) => number
function expression(src: string): Numeric {
  check(src.length <= 256, '表达式过长 / Expression too long')
  const tokens = src.toLowerCase().match(/(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|[a-z]+|[^\s]/g) ?? []
  const functions = new Map<string, Numeric>(
    Object.entries({
      sin: Math.sin,
      cos: Math.cos,
      tan: Math.tan,
      asin: Math.asin,
      acos: Math.acos,
      atan: Math.atan,
      sqrt: Math.sqrt,
      exp: Math.exp,
      log: Math.log,
      abs: Math.abs,
      floor: Math.floor,
      ceil: Math.ceil,
    }),
  )
  const syntax = '表达式错误 / Invalid expression'
  let i = 0
  const parse = (min: number): Numeric => {
    const token = tokens[i++]!
    let value: Numeric
    if (token === '+' || token === '-') {
      const part = parse(3)
      value = (t) => (token === '-' ? -part(t) : part(t))
    } else if (token === '(' || functions.has(token)) {
      if (token !== '(') check(tokens[i++] === '(', syntax)
      const part = parse(0),
        fn = functions.get(token)
      check(tokens[i++] === ')', syntax)
      value = fn ? (t) => fn(part(t)) : part
    } else if (token === 'x' || token === 't') value = (t) => t
    else {
      const n = token === 'pi' ? Math.PI : token === 'e' ? Math.E : Number(token)
      check(Number.isFinite(n), syntax)
      value = () => n
    }
    while (i < tokens.length) {
      const op = tokens[i]!,
        prec = ['+', '-'].includes(op) ? 1 : ['*', '/'].includes(op) ? 2 : op === '^' ? 3 : 0
      if (!prec || prec < min) break
      i++
      const left = value,
        right = parse(prec + (op === '^' ? 0 : 1))
      value = (t) =>
        op === '+'
          ? left(t) + right(t)
          : op === '-'
            ? left(t) - right(t)
            : op === '*'
              ? left(t) * right(t)
              : op === '/'
                ? left(t) / right(t)
                : left(t) ** right(t)
    }
    return value
  }
  const result = parse(0)
  check(i === tokens.length, syntax)
  return result
}

function curve({ x = 't', y = 'sin(t)', from = 0, to = TAU, step = 0.05 }: KJExtraInput) {
  const X = expression(x),
    Y = expression(y),
    n = count(Math.ceil((to - from) / positive(step)), 1, 20000)
  const points: P[] = []
  for (let i = 0; i <= n; i++) {
    const t = i === n ? to : from + i * step
    points.push(vec2([X(t), Y(t)]))
  }
  return poly(points)
}

/** Standard full-depth external spur gear, 20° pressure angle.
 * The involute flanks and root/tip circles are sampled as editable vertices.
 * No cutter fillet or undercut compensation is assumed. */
export function createSpurGear(center: P, module: number, teeth: number): KJExtraSpec {
  const m = positive(module),
    n = count(teeth, 6, 500),
    pitch = (m * n) / 2,
    base = pitch * Math.cos(rad(20)),
    tip = pitch + m,
    root = pitch - 1.25 * m
  const involute = (r: number) => {
    const t = Math.acos(Math.min(1, base / r))
    return Math.tan(t) - t
  }
  const half = (r: number) => Math.PI / (2 * n) + involute(pitch) - involute(r)
  const low = Math.max(root, base),
    points: P[] = []
  const push = (r: number, a: number) => points.push(add(center, polar(a, r)))
  for (let i = 0; i < n; i++) {
    const a = (TAU * i) / n
    if (root < base) push(root, a - half(low))
    for (let j = 0; j <= 10; j++) {
      const r = low + ((tip - low) * j) / 10
      push(r, a - half(r))
    }
    for (let j = 1; j < 4; j++) push(tip, a + half(tip) * (j / 2 - 1))
    for (let j = 10; j >= 0; j--) {
      const r = low + ((tip - low) * j) / 10
      push(r, a + half(r))
    }
    if (root < base) push(root, a + half(low))
    for (let j = 1; j < 4; j++) push(root, a + half(low) + ((TAU / n - 2 * half(low)) * j) / 4)
  }
  return poly(points, true)
}

/** Return all distinct alternatives, one native entity per alternative. */
export function precisionCandidates(
  input: KJExtraInput,
  entities: readonly Entity[] = [],
): KJExtraSpec[] {
  const { tool, points = [], length = 10 } = input
  const point = (i: number) => xy(points[i]),
    first = entities[0]!,
    second = entities[1]!
  switch (tool) {
    case 24: {
      const a = asLine(first),
        b = asLine(second),
        k = cross(a.u, b.u)
      check(Math.abs(k) > eps, '直线平行 / Parallel lines')
      const p = add(a.a, mul(a.u, cross(sub(b.a, a.a), b.u) / k))
      return [add(a.u, b.u), sub(a.u, b.u)].flatMap((v) =>
        [1, -1].map((sign) => line(p, add(p, mul(unit(v), positive(length) * sign)))),
      )
    }
    case 25:
    case 26:
    case 28:
    case 29: {
      const circles = entities.filter((e) => e.type === 'CIRCLE').map(asCircle)
      check(
        circles.length === (tool === 28 ? 3 : tool === 26 ? 1 : 2),
        '请选择要求数量的圆 / Pick the requested circles',
      )
      const [a, b, c] = circles as [Circle, Circle, Circle]
      if (tool === 25) return commonTangents(a, b)
      if (tool === 26) {
        const { u } = asLine(entities.find((e) => e.type === 'LINE')!)
        return [1, -1].map((sign) => {
          const p = add(a.c, mul(u, a.r * sign)),
            v = mul(perp(u), positive(length) / 2)
          return line(sub(p, v), add(p, v))
        })
      }
      return tangentCircles([a, b, tool === 28 ? c : { c: point(0), r: 0 }])
    }
    case 27: {
      const a = point(0),
        b = point(1),
        r = positive(input.radius),
        d = dist(a, b) / 2
      if (d > r) return []
      const v = mul(perp(unit(sub(b, a))), Math.sqrt((r - d) * (r + d)))
      return (d === r ? [1] : [-1, 1]).map((sign) =>
        circle(add(mul(add(a, b), 0.5), mul(v, sign)), r),
      )
    }
    case 30:
      return [continuation(first, point(0), !!input.fromStart)]
    case 31: {
      if (input.ellipse === 'four')
        return [throughFour([point(0), point(1), point(2), point(3)], rad(input.angle ?? 0))]
      if (input.ellipse === 'inscribed')
        return [inscribed([point(0), point(1), point(2), point(3)])]
      const f = point(0),
        g = point(1),
        p = point(2),
        a = (dist(f, p) + dist(g, p)) / 2,
        c = dist(f, g) / 2
      return [
        ellipse(
          mul(add(f, g), 0.5),
          c ? mul(unit(sub(g, f)), a) : [a, 0],
          Math.sqrt((a - c) * (a + c)),
        ),
      ]
    }
    case 32: {
      count(points.length, 2, 20000)
      const vertices = points.filter((p, i) => !i || dist(p, points[i - 1]!) > eps)
      check(vertices.length > 1, '请拖动绘图 / Drag to draw')
      return [poly(vertices)]
    }
    case 33:
      return [curve(input)]
    case 34:
      return [createSpurGear(point(0), positive(input.module), count(input.count, 6, 500))]
    default:
      throw new KJValidationError('Unknown construction')
  }
}

/** Opt-in command for hosts that use plugin scopes without the workbench UI. */
export function registerSpurGearPlugin(sdk: import('./sdk.js').KJDrawSDK) {
  const scope = sdk.createPluginScope(
    {
      schema: 'com.kanjie.kjdraw.plugin',
      schemaVersion: 1,
      id: 'kjdraw.spur-gear',
      name: 'KJDraw involute spur gear',
      version: '1.0.0',
      compatibility: { sdk: '>=1.0.0 <2.0.0', kernel: '*' },
      permissions: ['commands.register'],
      contributes: { commands: ['SPURGEAR'] },
    },
    { grantedPermissions: ['commands.register'] },
  )
  scope.registerCommand({
    id: 'SPURGEAR',
    title: 'Create a 20° external spur gear',
    execute: ({ transaction }, args) => {
      const spec = createSpurGear(xy(args.center), Number(args.module), Number(args.teeth))
      return transaction.createEntity(spec.type, spec.payload)
    },
  })
  return scope
}
