import { arcDegrees, exactDegrees, resolveArcDegrees } from './arc-angle-units.js'
import { KJValidationError } from '../errors.js'
import { arcExportIndex, mayMeetTip, type Primitive, type ExportCurve as Input } from './arc-export-index.js'
import { arcContactOrder, unitSweep, type Cell, type ContactOrder } from './arc-writeback-contacts.js'

type Pair = [number, number]
type End = { pair: Pair; index: 0 | 1; radians: number; fixed: number | undefined }

// The signed remainder has the finest binary64 spacing among all
// representatives of the same turn. The subtraction is exact by
// Sterbenz's lemma. This also avoids multiplying huge angles by 180.
function centered(x: number, turn: number) {
  const r = x % turn
  return r >= turn / 2 ? r - turn : r < -turn / 2 ? r + turn : r
}

const bits = new DataView(new ArrayBuffer(8))
function units(x: number) {
  bits.setFloat64(0, x)
  const hi = bits.getUint32(0) & 0x7fffffff
  const e = hi >>> 20
  const m = ((hi & 0xfffff) + (e ? 0x100000 : 0)) * 2 ** 32 + bits.getUint32(4)
  return BigInt(x < 0 ? -m : m) << BigInt(e ? e - 1 : 0)
}
// Keys are exact degree values scaled by 2^1074 times the odd part
// of the reduced denominator in 180 / binary64 PI.
const degreeKey = (x: number) => units(x) * 176855943800711n
const radianKey = (x: number) => (units(x) * 36n) << 48n
const step = (x: number, up: boolean) => {
  if (x === 0) return up ? Number.MIN_VALUE : -Number.MIN_VALUE
  bits.setFloat64(0, x)
  bits.setBigUint64(0, bits.getBigUint64(0) + (up === (x > 0) ? 1n : -1n))
  return bits.getFloat64(0)
}

// A distinct rational line/circle can contain a degree-defined tip
// only at an eighth or twelfth of a turn (phase-contact.md).
const cuts = [-180,-150,-135,-120,-90,-60,-45,-30,0,30,45,60,90,120,135,150,180]
const anchors = cuts.map(value => ({ value, key: degreeKey(value) }))
type Slot = { key: bigint; value: number; ends?: End[]; cell?: Cell | undefined }

// An ordered projection onto the open contact cells. If a nearest
// candidate crosses a root, find the closest allowed side by binary
// search in the ordered binary64 encodings. The exact input lies in
// that cell. A candidate at the opposite seam is only a sentinel.
function adjust(slot: Slot, up: boolean) {
  const {cell, value} = slot
  if (!cell) return value
  const wrong = (x: number) => up ? cell(x) < 0 : cell(x) > 0
  if (!wrong(value)) return value
  const radians = centered(slot.ends![0]!.radians, 2 * Math.PI)
  let far = radians * 180 / Math.PI
  while (up ? degreeKey(far) < slot.key : degreeKey(far) > slot.key) far = step(far, up)
  const sign = radians < 0 ? -1 : 1
  bits.setFloat64(0, Math.abs(value))
  let bad = bits.getBigUint64(0)
  bits.setFloat64(0, Math.abs(far))
  let good = bits.getBigUint64(0)
  while (bad > good+1n || good > bad+1n) {
    const mid = (bad+good) >> 1n
    bits.setBigUint64(0, mid)
    if (wrong(sign * bits.getFloat64(0))) bad = mid
    else good = mid
  }
  bits.setBigUint64(0, good)
  return sign * bits.getFloat64(0)
}

function nearest(slot: Slot, lo: number, hi: number) {
  const radians = centered(slot.ends![0]!.radians, 2 * Math.PI)
  let best = Math.min(hi, Math.max(lo, radians * 180 / Math.PI))
  for (;;) {
    const key = degreeKey(best)
    const neighbor = step(best, key < slot.key)
    if (neighbor < lo || neighbor > hi) return best
    const sum = key + degreeKey(neighbor)
    if (key < slot.key ? sum >= 2n * slot.key : sum <= 2n * slot.key) return best
    best = neighbor
  }
}

function assign(slots: Slot[]) {
  let previous = -180
  for (let i = 1; i < slots.length;) {
    let j = i
    while (j < slots.length && slots[j]!.ends) ++j
    const next = slots[j]!.value
    // Reserve one distinct representable value per later tip. A fixed
    // angle can be shared, but cannot be moved to make room.
    let ceiling = next
    for (let k = j - 1; k >= i; --k) {
      ceiling = step(ceiling, false)
      slots[k]!.value = ceiling
    }
    if (ceiling <= previous) return false
    let left = previous
    for (let k = i; k < j; ++k) {
      const slot = slots[k]!, lo = step(left, true), hi = slot.value
      if (lo > hi) return false
      slot.value = nearest(slot, lo, hi)
      slot.value = adjust(slot, true)
      if (slot.value > hi) return false
      left = slot.value
    }
    // Pushing a tip below an upper contact can force earlier tips
    // backward. The final comparisons reject an empty binary64 cell.
    let right = next
    for (let k = j-1; k >= i; --k) {
      const slot = slots[k]!
      slot.value = Math.min(slot.value, step(right,false))
      if (slot.value <= previous) return false
      const best = adjust(slot, false)
      if (best <= previous || best >= right || slot.cell?.(best)) return false
      for (const end of slot.ends!) {
        const preferred = arcDegrees(end.radians)
        end.pair[end.index] = centered(preferred, 360) === best ? preferred : best
      }
      right = best
    }
    previous = next
    i = j + 1
  }
  return true
}

function fit(ends: End[], contactOrder?: ContactOrder) {
  // Use normalized numbers as map keys. The large integer lattice
  // keys share hundreds of trailing zero bits and can hash poorly.
  // An unlocked phase cannot equal a degree anchor: exactDegrees
  // already classified every dyadic degree image as fixed.
  const fixed = new Map<number, Slot>()
  const mobile = new Map<number, Slot>()
  for (const end of ends) {
    if (end.fixed !== undefined) {
      const value = centered(end.fixed, 360), key = degreeKey(value)
      fixed.set(value, { value, key })
    } else {
      const radians = centered(end.radians, 2 * Math.PI)
      const existing = mobile.get(radians)
      if (existing) existing.ends!.push(end)
      else mobile.set(radians, { key: radianKey(radians), value: 0, ends: [end], cell: contactOrder?.(radians) })
    }
  }
  const attempt = (all: boolean) => {
    const table = new Map(fixed)
    for (const cut of anchors) if (all || cut.value % 180 === 0) table.set(cut.value, cut)
    return assign([...table.values(), ...mobile.values()].sort((a,b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  }
  if (attempt(true)) return true
  // If a protected octant or twelfth has no actual incident curve,
  // its representable value can be used. Actual contacts, seams
  // and unchanged endpoints are still mandatory.
  return attempt(false)
}

function separated(ends: End[], target: Input, candidates: Primitive[]) {
  if (candidates.length < 16 || ends.length > 16 || !fit(ends)) return false
  for (const e of ends) {
    if (e.fixed !== undefined) continue
    const box = unitSweep(centered(e.radians, 2*Math.PI), centered(e.pair[e.index], 360))
    if (candidates.some(p => mayMeetTip(p, target, box))) return false
  }
  return true
}

// DXF extrusion vectors denote a direction. Reduce proportional normals
// exactly, without merging nearby orientations by a floating tolerance.
// The usual positive XY normal needs no integer arithmetic.
function direction(normal: readonly number[] | undefined) {
  if (!normal) return 1
  const [x = 0, y = 0, z = 0] = normal
  if (x === 0 && y === 0) return Math.sign(z)
  const vector = [units(x), units(y), units(z)]
  let divisor = 0n
  for (const component of vector) {
    let rest = component < 0n ? -component : component
    while (rest) [divisor, rest] = [rest, divisor % rest]
  }
  return vector.map(value => String(value / divisor))
}

/** Plan before writing tags. Both traversal directions use the same
 * circular order. The DXF adapter still swaps clockwise endpoints. */
export function planArcExports(entities: readonly Input[]) {
  const output = new Map<string, Pair>()
  type Group = {target: Input; ends: End[]; handles: string[]}
  const groups = new Map<string, Group>()
  for (const entity of entities) {
    const owner = entity.ownerId
    if (entity.type !== 'ARC') continue
    const p = entity.payload!
    const start = Number(p.startAngle), end = Number(p.endAngle)
    if (!Number.isFinite(start) || !Number.isFinite(end)) throw new KJValidationError('Invalid DXF ARC angle')
    const source = resolveArcDegrees(entity.source, p, start, end)
    const a = source.startAngleDegrees ?? exactDegrees(start)
    const b = source.endAngleDegrees ?? exactDegrees(end)
    const pair: Pair = [a ?? 0, b ?? 0]
    const key = JSON.stringify([owner, p.center?.[0], p.center?.[1], p.center?.[2] ?? 0, p.radius, direction(p.normal)])
    let group = groups.get(key)
    if (!group) groups.set(key, group = { target: entity, ends: [], handles: [] })
    group.handles.push(entity.handle)
    group.ends.push({ pair, index: 0, radians: start, fixed: a }, { pair, index: 1, radians: end, fixed: b })
  }
  let query: ReturnType<typeof arcExportIndex> | undefined
  const save = (g: Group) => {
    for (const [i,h] of g.handles.entries()) output.set(h, g.ends[i*2]!.pair)
  }
  // Lock plans that preserve the order of every support root. Only
  // groups needing trim information can constrain a later choice.
  let pending: Group[] = []
  for (const key of [...groups.keys()].sort()) {
    const group = groups.get(key)!
    const {target,ends} = group
    if (ends.some(e => e.fixed === undefined)) {
      query ??= arcExportIndex(entities)
      const candidates = query(target)
      if (!separated(ends, target, candidates) && !fit(ends, arcContactOrder(target, candidates))) {
        if (!candidates.some(c => 'center' in c && c.arc)) unavailable(target)
        pending.push(group)
        continue
      }
    }
    save(group)
  }

  // Reordering all supports in reverse can just transfer the conflict
  // to a different component. Promote the groups blocked on this pass
  // and undo only tentative choices. Each group gets priority once.
  const promoted = new Set<Group>()
  while (pending.length) {
    const blocked: Group[] = [], accepted: Group[] = []
    for (const group of pending) {
      const {target, ends} = group
      if (fit(ends, arcContactOrder(target, query!(target), output))) {
        save(group)
        accepted.push(group)
      } else blocked.push(group)
    }
    if (!blocked.length) break
    for (const group of accepted) for (const h of group.handles) output.delete(h)
    const promote = blocked.filter(g => !promoted.has(g))
    if (!accepted.length || !promote.length) unavailable(blocked[0]!.target)
    const first = new Set(promote)
    for (const group of promote) promoted.add(group)
    pending = [...promote, ...pending.filter(g => !first.has(g))]
  }
  return output
}

function unavailable(target: Input): never {
  throw new KJValidationError('DXF ARC has no available binary64 degree between protected endpoints',
    {status:'refused', code:'precision_exhausted', handle:target.handle})
}
