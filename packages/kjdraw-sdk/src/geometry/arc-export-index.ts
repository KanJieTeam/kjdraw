export type XY = readonly number[]
export type Primitive = { center: XY; radius: number; arc?: ExportCurve } | { a: XY; b: XY; bulge: number }
export type ExportCurve = {
  type: string
  handle: string
  ownerId?: string | null
  source?: unknown
  payload?: {
    center?: XY
    radius?: number
    normal?: XY
    startAngle?: number
    endAngle?: number
    startAngleDegrees?: number
    endAngleDegrees?: number
    clockwise?: boolean
    start?: XY
    end?: XY
    vertices?: readonly (XY | { point: XY; bulge?: number })[]
    closed?: boolean
  }
}

type Box = { left: number; right: number; low: number; high: number }
type Node = Box & { center: XY | undefined } & ({ primitive: Primitive } | { children: Node[] })

const bits = new DataView(new ArrayBuffer(8))
function up(x: number) {
  if (!Number.isFinite(x)) return x
  if (x === 0) return Number.MIN_VALUE
  bits.setFloat64(0, x)
  bits.setBigUint64(0, bits.getBigUint64(0) + (x > 0 ? 1n : -1n))
  return bits.getFloat64(0)
}
const down = (x: number) => -up(-x)
const finite = (p: XY | undefined): p is XY => !!p && Number.isFinite(p[0]) && Number.isFinite(p[1])
const same = (a: XY, b: XY) => a[0] === b[0] && a[1] === b[1]

function disk(center: XY, radius: number): Box {
  return {
    left: down(center[0]! - radius), right: up(center[0]! + radius),
    low: down(center[1]! - radius), high: up(center[1]! + radius),
  }
}

function segment(a: XY, b: XY, bulge: number): Box {
  const left = Math.min(a[0]!, b[0]!), right = Math.max(a[0]!, b[0]!)
  const low = Math.min(a[1]!, b[1]!), high = Math.max(a[1]!, b[1]!)
  if (!bulge) return { left, right, low, high }
  // Minor arcs project onto the chord and deviate by at most the sagitta.
  // For major arcs the entire supporting disk fits within that same
  // distance from the chord midpoint. Bound chord length by its L1 norm.
  const length = up(up(right - left) + up(high - low))
  const pad = up(up(length * Math.abs(bulge)) / 2)
  return { left: down(left - pad), right: up(right + pad), low: down(low - pad), high: up(high + pad) }
}

function append(nodes: Node[], entity: ExportCurve) {
  const p = entity.payload
  if (!p) return
  if (entity.type === 'ARC' || entity.type === 'CIRCLE') {
    const { center, radius } = p
    if (finite(center) && radius !== undefined && Number.isFinite(radius) && radius > 0) {
      nodes.push({ ...disk(center, radius), center, primitive: { center, radius, ...(entity.type === 'ARC' ? { arc: entity } : {}) } })
    }
    return
  }
  function add(a: XY | undefined, b: XY | undefined, bulge: number) {
    if (!finite(a) || !finite(b) || same(a, b) || !Number.isFinite(bulge)) return
    nodes.push({ ...segment(a, b, bulge), center: undefined, primitive: { a, b, bulge } })
  }
  if (entity.type === 'LINE') add(p.start, p.end, 0)
  if (entity.type !== 'LWPOLYLINE' && entity.type !== 'POLYLINE') return
  const vs = p.vertices
  if (!vs || vs.length < 2) return
  for (let i = 0; i < vs.length - (p.closed ? 0 : 1); i++) {
    const a = vs[i]!, b = vs[(i + 1) % vs.length]!
    add('point' in a ? a.point : a, 'point' in b ? b.point : b, 'point' in a ? a.bulge ?? 0 : 0)
  }
}

// Pack x strips, then y groups within each strip. Bounding boxes alone
// decide spatial rejection, so the sorting keys need no directed rounding.
const size = 16
const x = (n: Node) => n.center?.[0] ?? (n.left / 2 + n.right / 2 || 0)
const y = (n: Node) => n.center?.[1] ?? (n.low / 2 + n.high / 2 || 0)
function pack(level: Node[]): Node {
  while (level.length > 1) {
    const next: Node[] = []
    const width = size * Math.ceil(Math.sqrt(level.length / size))
    level.sort((a,b) => x(a) - x(b) || y(a) - y(b))
    for (let i = 0; i < level.length; i += width) {
      const strip = level.slice(i, i + width).sort((a,b) => y(a) - y(b) || x(a) - x(b))
      for (let j = 0; j < strip.length; j += size) {
        const children = strip.slice(j, j + size)
        let { left, right, low, high, center } = children[0]!
        for (const child of children) {
          left = Math.min(left, child.left)
          right = Math.max(right, child.right)
          low = Math.min(low, child.low)
          high = Math.max(high, child.high)
          if (center && (!child.center || !same(center, child.center))) center = undefined
        }
        next.push({ left, right, low, high, center, children })
      }
    }
    level = next
  }
  return level[0]!
}

/** Broad phase for native XY supports. Concentric circles are either
 * disjoint or already handled by the shared-support endpoint planner. */
export function arcExportIndex(entities: readonly ExportCurve[]): (target: ExportCurve) => Primitive[] {
  const owners = new Map<ExportCurve['ownerId'], Node[]>()
  for (const entity of entities) {
    let nodes = owners.get(entity.ownerId)
    if (!nodes) owners.set(entity.ownerId, nodes = [])
    append(nodes, entity)
  }
  return target => {
    const nodes = owners.get(target.ownerId)
    const { center, radius } = target.payload ?? {}
    if (!nodes?.length || !finite(center) || radius === undefined || !(radius > 0)) return []
    if (nodes.length > 1) owners.set(target.ownerId, [pack(nodes)])
    const box = disk(center, radius)
    const result: Primitive[] = []
    const stack = [owners.get(target.ownerId)![0]!]
    while (stack.length) {
      const n = stack.pop()!
      if (n.left > box.right || n.right < box.left || n.low > box.high || n.high < box.low) continue
      if (n.center && same(center, n.center)) continue
      if ('children' in n) stack.push(...n.children)
      else result.push(n.primitive)
    }
    return result
  }
}

/** Reject only supports strictly separated from the entire endpoint motion.
 * The unit box encloses the swept tip, including both endpoint positions. */
export function mayMeetTip(other: Primitive, target: ExportCurve, unit: Box): boolean {
  const { center, radius } = target.payload ?? {}
  if (!finite(center) || radius === undefined || !Number.isFinite(radius) || radius <= 0) return true
  if (!(unit.left <= unit.right && unit.low <= unit.high)) return true
  const left = down(center[0]! + down(radius * unit.left))
  const right = up(center[0]! + up(radius * unit.right))
  const low = down(center[1]! + down(radius * unit.low))
  const high = up(center[1]! + up(radius * unit.high))
  if (!Number.isFinite(left) || !Number.isFinite(right) || !Number.isFinite(low) || !Number.isFinite(high)) return true

  if ('a' in other) {
    if (!finite(other.a) || !finite(other.b) || !Number.isFinite(other.bulge)) return true
    const box = segment(other.a, other.b, other.bulge)
    return !(box.right < left || box.left > right || box.high < low || box.low > high)
  }

  if (!finite(other.center) || !Number.isFinite(other.radius) || other.radius <= 0) return true
  const cx = other.center[0]!, cy = other.center[1]!
  // Clamp each nearest distance before squaring. This also covers a
  // coordinate inside the interval or a subtraction rounded to zero.
  const nearX = Math.max(0, down(Math.max(left - cx, cx - right)))
  const nearY = Math.max(0, down(Math.max(low - cy, cy - high)))
  const farX = up(Math.max(right - cx, cx - left))
  const farY = up(Math.max(high - cy, cy - low))
  const min2 = down(down(nearX * nearX) + down(nearY * nearY))
  const max2 = up(up(farX * farX) + up(farY * farY))
  const r2 = other.radius * other.radius
  if (!Number.isFinite(min2) || !Number.isFinite(max2) || !Number.isFinite(r2)) return true
  return !(min2 > up(r2) || max2 < down(r2))
}
