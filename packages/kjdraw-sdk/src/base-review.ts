import { displayedEntityBounds } from './selection-geometry.js'
import { transformEntityPayload } from './geometry/transform.js'
import type { KJDocument } from './document.js'
import type { KJReadonlyObjectRecord } from './schema.js'
import { KJValidationError } from './errors.js'
import { deepFreeze } from './utils.js'

type XY = readonly [number, number]
type Segment = readonly [XY, XY]
type Similarity = readonly [number, number, number, number]
interface Feature {
  id: string
  kind: string
  shape: string
  points: XY[]
  bulges: number[]
  r: number
  location: XY
  size: number
  segment: Segment | undefined
}
type Lookup = (feature: Feature, transform: Similarity) => Feature[]
type Group = { old: string[]; incoming: string[] }
export interface BaseReviewOptions {
  /** Distance in the new drawing's units. */
  tolerance?: number
  /** Optional user-provided corresponding point pairs, old then new. */
  controls?: readonly [Segment, Segment]
}

function fail(message: string): never {
  throw new KJValidationError('Base review: ' + message)
}
// Pure XY similarity registration. Inputs are KJDocument instances. No object IDs
// or DXF handles are shared across versions. All distances are in destination units.
const dist = (p: XY, q: XY) => Math.hypot(p[0] - q[0], p[1] - q[1])
const valid = (p: unknown): p is XY =>
  Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && (p[2] ?? 0) === 0
function mapXY([a, b, dx, dy]: Similarity, [x, y]: XY): XY {
  return [a * x - b * y + dx, b * x + a * y + dy]
}
function feature(doc: KJDocument, e: KJReadonlyObjectRecord): Feature | undefined {
  const p = e.payload
  if (
    (p.elevation ?? 0) !== 0 ||
    (p.thickness ?? 0) !== 0 ||
    ['normal', 'extrusion', 'extrusionDirection'].some(
      (k) => p[k] && JSON.stringify(p[k]) !== '[0,0,1]',
    )
  )
    return
  let points: unknown[],
    r = 0,
    bulges: number[] = [],
    segment: Segment | undefined
  if (e.type === 'LINE') points = [p.start, p.end]
  else if (e.type === 'LWPOLYLINE') {
    if (!Array.isArray(p.vertices) || p.vertices.length < 2 || p.vertices.length > 4096) return
    points = p.vertices.map((v) => v.point)
    bulges = p.vertices.map((v) => v.bulge ?? 0)
    if (!bulges.every(Number.isFinite)) return
  } else if (e.type === 'CIRCLE' || e.type === 'ARC') {
    r = Number(p.radius)
    if (!Number.isFinite(r) || r <= 0 || !valid(p.center)) return
    points = [p.center]
    if (e.type === 'ARC') {
      const angles = p.clockwise ? [p.endAngle, p.startAngle] : [p.startAngle, p.endAngle]
      if (!angles.every(Number.isFinite)) return
      for (const t of angles as number[])
        points.push([p.center[0] + r * Math.cos(t), p.center[1] + r * Math.sin(t)])
    }
  } else return
  if (!points.every(valid)) return
  const location = points.reduce<XY>(
    ([x, y], q) => [x + q[0] / points.length, y + q[1] / points.length],
    [0, 0],
  )
  let size = 0
  for (let j = 1; j < points.length; j++) {
    const pair: Segment = [points[j - 1]!, points[j]!],
      length = dist(...pair)
    if (length > size) {
      size = length
      segment = pair
    }
  }
  const layer = p.layerId ? doc.getObject(p.layerId)?.name : null
  return {
    id: e.id,
    kind: e.type,
    shape: JSON.stringify([layer, e.type, points.length, !!p.closed]),
    points,
    bulges,
    r,
    location,
    size,
    segment,
  }
}
function collect(doc: KJDocument) {
  const rows = [],
    unsupported = []
  for (const e of doc.listEntities({ ownerId: doc.modelSpaceId })) {
    if (rows.length + unsupported.length >= 100000)
      fail('Narrow the review to at most 100,000 objects per drawing')
    const f = feature(doc, e)
    if (f) rows.push(f)
    else unsupported.push(e.id)
  }
  return { rows, unsupported }
}
// Use the longest edges to hypothesize transforms. A hypothesis is never
// accepted based on its generating pair alone.
function fit([p, q]: Segment, [u, v]: Segment) {
  if (![p, q, u, v].every(valid)) fail('Invalid control points')
  const x = q[0] - p[0],
    y = q[1] - p[1],
    z = v[0] - u[0],
    w = v[1] - u[1],
    l = x * x + y * y
  const a = (x * z + y * w) / l,
    b = (x * w - y * z) / l
  const m: Similarity = [a, b, u[0] - p[0] * a + p[1] * b, u[1] - p[0] * b - p[1] * a]
  if (!m.every(Number.isFinite) || Math.hypot(a, b) === 0) fail('Coincident or invalid controls')
  return m
}
function matches(f: Feature, g: Feature, m: Similarity, tol: number) {
  if (f.shape !== g.shape || Math.abs(f.r * Math.hypot(m[0], m[1]) - g.r) > tol) return false
  const same = (i: number, j: number) => dist(mapXY(m, f.points[i]!), g.points[j]!) <= tol
  if (f.points.every((_, i) => same(i, i) && f.bulges[i] === g.bulges[i])) return true
  return f.kind === 'LINE' && same(0, 1) && same(1, 0)
}
function index(rows: Feature[], tol: number): Lookup {
  let budget = 20_000_000
  const bins = new Map<string, Feature[]>()
  for (const f of rows) {
    const [x, y] = f.location,
      key = Math.floor(x / tol) + ',' + Math.floor(y / tol)
    if (!bins.has(key)) bins.set(key, [])
    bins.get(key)!.push(f)
  }
  return (f, m) => {
    const [x, y] = mapXY(m, f.location),
      out: Feature[] = []
    if (!(Math.abs(x / tol) <= 2 ** 50 && Math.abs(y / tol) <= 2 ** 50)) return out
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const bucket = bins.get(Math.floor(x / tol) + i + ',' + (Math.floor(y / tol) + j))
        if (bucket)
          for (const g of bucket) {
            budget -= f.shape === g.shape ? f.points.length : 1
            if (budget < 0) fail('Too many candidate visits')
            if (matches(f, g, m, tol)) out.push(g)
          }
        if (out.length > 2000) fail('Dense duplicate set; narrow the search')
      }
    return out
  }
}
function score(rows: Feature[], lookup: Lookup, m: Similarity) {
  const links = new Map<string, string[]>(),
    owners = new Map<string, number>(),
    oldGroups = new Map<string, string[]>(),
    pairs: [string, string][] = [],
    clusters: Group[] = [],
    uncertain: (Group & { net: number | null })[] = []
  let edges = 0
  for (const f of rows) {
    const found = lookup(f, m)
    if (!found.length) continue
    edges += found.length
    if (edges > 500000) fail('Too many ambiguous relationships')
    const ids = found.map((e) => e.id).sort()
    links.set(f.id, ids)
    for (const id of ids) owners.set(id, (owners.get(id) || 0) + 1)
    const key = JSON.stringify(ids)
    if (!oldGroups.has(key)) oldGroups.set(key, [])
    oldGroups.get(key)!.push(f.id)
  }
  let support = 0
  for (const old of oldGroups.values()) {
    const incoming = links.get(old[0]!)!
    // Only accept a complete bipartite component with equal cardinalities.
    // Never give a duplicate a made-up object identity.
    const interchangeable = incoming.every((id) => owners.get(id) === old.length)
    if (!interchangeable || old.length !== incoming.length) {
      uncertain.push({ old, incoming, net: interchangeable ? incoming.length - old.length : null })
      continue
    }
    if (old.length === 1) pairs.push([old[0]!, incoming[0]!])
    else clusters.push({ old, incoming })
    support += old.length
  }
  return { pairs, clusters, uncertain, support }
}
function hypotheses(a: Feature[], b: Feature[], tol: number) {
  const best = (rows: Feature[]) =>
    rows.filter((f) => f.segment && f.size > tol * 10).sort((x, y) => y.size - x.size)
  const targets = best(b).slice(0, 32),
    all: Similarity[] = [[1, 0, 0, 0]]
  for (const f of best(a).slice(0, 12))
    for (const g of targets) {
      if (f.shape !== g.shape) continue
      all.push(fit(f.segment!, g.segment!), fit(f.segment!, [g.segment![1], g.segment![0]]))
    }
  // Round-only sheets give no individual object direction. Use long
  // centre-to-centre chords. Refuse ties rather than choosing a symmetry.
  function chords(rows: Feature[]) {
    const pts = rows.filter((f) => f.kind === 'CIRCLE')
    if (pts.length < 3) return []
    const mean = pts.reduce<XY>(
      ([x, y], f) => [x + f.location[0] / pts.length, y + f.location[1] / pts.length],
      [0, 0],
    )
    const corners = pts
      .map((f) => ({ f, d: dist(mean, f.location) }))
      .sort((a, b) => b.d - a.d)
      .slice(0, 14)
    const out = []
    for (const { f } of corners)
      for (const { f: g } of corners) {
        if (f === g) continue
        const d = dist(f.location, g.location)
        if (d > tol * 10) out.push({ f, g, d })
      }
    return out.sort((a, b) => b.d - a.d)
  }
  if (best(a).length < 6 || best(b).length < 6) {
    const to = chords(b).slice(0, 36)
    for (const p of chords(a).slice(0, 14))
      for (const q of to) {
        const scale = q.d / p.d
        if (
          p.f.shape === q.f.shape &&
          p.g.shape === q.g.shape &&
          Math.abs(p.f.r * scale - q.f.r) <= tol * 2 &&
          Math.abs(p.g.r * scale - q.g.r) <= tol * 2
        )
          all.push(fit([p.f.location, p.g.location], [q.f.location, q.g.location]))
      }
  }
  return all
}
function register(
  before: KJDocument,
  after: KJDocument,
  { tolerance: tol = 1e-5, controls }: BaseReviewOptions,
) {
  if (!Number.isFinite(tol) || tol <= 0) fail('Expected positive tolerance')
  const { rows: a, unsupported: unsupportedOld } = collect(before)
  const { rows: b, unsupported: unsupportedNew } = collect(after)
  // Quantized cells must remain distinct in binary64, even at survey coordinates.
  for (const { location } of [...a, ...b])
    if (location.some((x) => Math.abs(x / tol) > 2 ** 50))
      fail('Tolerance too small for these coordinates')
  const lookup = index(b, tol)
  const sample =
    a.length < 64 ? a : Array.from({ length: 64 }, (_, i) => a[Math.floor((i * a.length) / 64)]!)
  const origin = sample[0]?.location
  const baseline = { unsupportedOld, unsupportedNew, old: a.length, incoming: b.length }
  if (
    !origin ||
    !b.length ||
    (!controls && a.every((f) => !f.segment && dist(f.location, origin) <= tol))
  )
    return { ...baseline, status: 'insufficient' as const }
  const probes = [origin, ...sample.flatMap((f) => [f.location, f.points[0]!, f.points.at(-1)!])]
  const equiv = (m: Similarity, n: Similarity) =>
    probes.every((p) => dist(mapXY(m, p), mapXY(n, p)) <= tol / 2)
  const candidates: { m: Similarity; n: number }[] = []
  for (const m of controls ? [fit(...controls)] : hypotheses(a, b, tol)) {
    if (candidates.some((h) => equiv(h.m, m))) continue
    const n = score(sample, lookup, m).support
    if (controls || n >= Math.max(3, Math.floor(sample.length * 0.12))) candidates.push({ m, n })
  }
  candidates.sort((x, y) => y.n - x.n)
  if (candidates.length > 12 && candidates[12]!.n === candidates[0]!.n)
    return { ...baseline, status: 'ambiguous' as const }
  const ranked = candidates
    .slice(0, 12)
    .map(({ m }) => ({ m, ...score(a, lookup, m) }))
    .sort((x, y) => y.support - x.support)
  const winner = ranked[0]
  if (!winner || winner.support < Math.max(3, Math.ceil(a.length * 0.5), Math.ceil(b.length * 0.5)))
    return { ...baseline, status: 'insufficient' as const }
  if (!controls && ranked[1] && winner.support - ranked[1].support < Math.max(2, a.length * 0.05))
    return { ...baseline, status: 'ambiguous' as const }
  // Coincident copies cannot establish a direction on their own.
  if (!controls && winner.pairs.length + winner.clusters.length < 3)
    return { ...baseline, status: 'insufficient' as const }
  const keptOld = new Set(winner.pairs.map((p) => p[0])),
    keptNew = new Set(winner.pairs.map((p) => p[1]))
  for (const g of [...winner.clusters, ...winner.uncertain]) {
    for (const id of g.old) keptOld.add(id)
    for (const id of g.incoming) keptNew.add(id)
  }
  return {
    ...baseline,
    status: 'review' as const,
    ...winner,
    removed: a.filter((f) => !keptOld.has(f.id)).map((f) => f.id),
    added: b.filter((f) => !keptNew.has(f.id)).map((f) => f.id),
  }
}

interface TransferNote {
  id: string
  text: string
  position: [number, number, number]
  height: number
  rotation: number
}
const sessions = new WeakMap<object, { before: KJDocument; after: KJDocument }>()

/** Project plain model-space TEXT into the new coordinate system. The new
 * document supplies the text style. Unsupported or occupied sites stay out. */
function projectNotes(
  before: KJDocument,
  after: KJDocument,
  ids: readonly string[],
  m: Similarity,
  tol: number,
) {
  const notes: TransferNote[] = [],
    skipped: { id: string; reason: string }[] = []
  const occupied: XY[] = []
  for (const e of after.listEntities({ ownerId: after.modelSpaceId })) {
    if (e.type !== 'TEXT' && e.type !== 'MTEXT') continue
    for (const point of [e.payload.position, e.payload.alignmentPoint])
      if (valid(point)) occupied.push(point)
  }
  let budget = 5000000
  for (const id of ids) {
    const e = before.getObject(id)
    if (!e || e.type !== 'TEXT' || e.erased || e.ownerId !== before.modelSpaceId)
      fail('Select original model-space TEXT only')
    const p = e.payload,
      layer = before.getObject(String(p.layerId))
    if (
      !valid(p.position) ||
      p.horizontalAlignment ||
      p.verticalAlignment ||
      p.mirrored ||
      p.generationFlags ||
      p.visible === false ||
      layer?.payload.visible === false ||
      layer?.payload.frozen ||
      ['normal', 'extrusion', 'extrusionDirection'].some(
        (k) => p[k] != null && JSON.stringify(p[k]) !== '[0,0,1]',
      ) ||
      typeof p.text !== 'string' ||
      !p.text.trim() ||
      p.text.length > 255 ||
      /[\x00-\x1f]|%<|>%/.test(p.text)
    ) {
      skipped.push({ id, reason: 'unsupported' })
      continue
    }
    const [x, y] = mapXY(m, p.position)
    const height = Number(p.height) * Math.hypot(m[0], m[1])
    const rotation = Number(p.rotation ?? 0) + Math.atan2(m[1], m[0])
    if (![x, y, height, rotation].every(Number.isFinite) || height <= 0)
      fail('Invalid projected text')
    budget -= occupied.length
    if (budget < 0) fail('Narrow the label selection')
    if (occupied.some((site) => dist(site, [x, y]) <= tol)) {
      skipped.push({ id, reason: 'occupied' })
      continue
    }
    occupied.push([x, y])
    notes.push({ id, text: p.text, position: [x, y, 0], height, rotation })
  }
  return { notes, skipped }
}

/** Compare XY geometry on like-named layers across independently imported
 * drawings. A candidate registration is for human review, never proof of identity.
 * The transform maps (x,y) to (a*x-b*y+dx, b*x+a*y+dy) for m=[a,b,dx,dy]. */
export function reviewBaseRevision(
  before: KJDocument,
  after: KJDocument,
  options: BaseReviewOptions & { noteIds?: readonly string[] } = {},
) {
  const ids = options.noteIds ?? []
  if (
    !Array.isArray(ids) ||
    ids.length > 256 ||
    ids.some((id) => typeof id !== 'string' || !id) ||
    new Set(ids).size !== ids.length
  )
    fail('Choose up to 256 unique text IDs')
  const result = register(before, after, options)
  const info =
    result.status === 'review'
      ? projectNotes(before, after, ids, result.m, options.tolerance ?? 1e-5)
      : { notes: [], skipped: [] }
  const review = deepFreeze({
    ...result,
    ...info,
    beforeRevision: before.revision,
    afterRevision: after.revision,
  })
  sessions.set(review, { before, after })
  return review
}
export type BaseRevisionReview = ReturnType<typeof reviewBaseRevision>

/** Append only explicitly checked notes in a fresh layer on the new drawing.
 * No source layer, style, DXF extension data or original handle is copied. */
export async function transferReviewNotes(
  after: KJDocument,
  review: BaseRevisionReview,
  options: { approved: boolean; ids: readonly string[]; signal?: AbortSignal },
): Promise<string[]> {
  const session = sessions.get(review)
  if (
    !session ||
    session.after !== after ||
    review.status !== 'review' ||
    options.approved !== true
  )
    fail('Approve a live reviewed alignment first')
  const ids = options.ids
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length)
    fail('Check at least one unique label')
  const chosen = review.notes.filter((n) => ids.includes(n.id))
  if (chosen.length !== ids.length) fail('Selection is outside this review')
  const check = () => {
    options.signal?.throwIfAborted()
    if (
      after.revision !== review.afterRevision ||
      session.before.revision !== review.beforeRevision
    )
      fail('Drawing changed, repeat the review')
  }
  check()
  return after.transact(
    'Transfer reviewed notes',
    (tx) => {
      check()
      const used = new Set(
        after.listObjects({ type: 'LAYER' }).map((item) => item.name?.toUpperCase()),
      )
      let name = 'KJ_REVIEW'
      for (let i = 2; used.has(name); i++) name = 'KJ_REVIEW_' + i
      const layer = tx.upsertTableRecord('layers', {
        name,
        type: 'LAYER',
        payload: {
          linetypeId: after
            .getTable('linetypes')!
            .records.find((r) => r.name?.toUpperCase() === 'CONTINUOUS')!.id,
          color: 4,
          visible: true,
          frozen: false,
          locked: false,
          plottable: true,
        },
      })
      return chosen.map(
        ({ text, position, height, rotation }) =>
          tx.createEntity('TEXT', {
            text,
            position: [...position],
            height,
            rotation,
            layerId: layer.id,
          }).id,
      )
    },
    { expectedRevision: review.afterRevision, source: 'base-review' },
  )
}

export interface RevisionCloudArea {
  bounds: readonly [number, number, number, number]
  ids: readonly string[]
}
/** Group intersecting padded change envelopes. A removed ID is prefixed with '-' and an added ID with '+'. */
export function revisionCloudAreas(
  review: BaseRevisionReview,
  margin?: number,
): RevisionCloudArea[] {
  const session = sessions.get(review)
  if (
    !session ||
    review.status !== 'review' ||
    session.after.revision !== review.afterRevision ||
    session.before.revision !== review.beforeRevision
  )
    fail('Reopen the review')
  const [a, b, dx, dy] = review.m
  const items = [
    ...review.removed.map((id) => ({ id, old: true })),
    ...review.added.map((id) => ({ id, old: false })),
  ]
  if (items.length > 2048) fail('Limit clouds to 2048 changed objects')
  const boxes = items.map(({ id, old }) => {
    const doc = old ? session.before : session.after
    const e = doc.getObject(id)!
    const p = old
      ? { ...e, payload: transformEntityPayload(e.type, e.payload, [a, b, -b, a, dx, dy]) }
      : e
    const bounds = displayedEntityBounds(session.after, p)
    if (!bounds) fail('Cannot bound changed geometry')
    return { bounds, ids: [(old ? '-' : '+') + id] }
  })
  const typical = boxes
    .map(({ bounds: [x, y, u, v] }) => Math.max(u - x, v - y))
    .sort((a, b) => a - b)
  const pad = margin ?? (typical[Math.floor(typical.length / 2)] ?? 1) * 0.08
  if (!(pad > 0 && Number.isFinite(pad))) fail('Invalid cloud margin')
  const regions: RevisionCloudArea[] = []
  for (const {
    bounds: [x, y, u, v],
    ids,
  } of boxes) {
    let left = x - pad,
      bottom = y - pad,
      right = u + pad,
      top = v + pad
    let i = regions.length
    while (i > 0) {
      const candidate = regions[--i]!,
        [l, d, r, t] = candidate.bounds
      if (l > right || r < left || d > top || t < bottom) continue
      regions.splice(i, 1)
      left = Math.min(left, l)
      right = Math.max(right, r)
      top = Math.max(top, t)
      bottom = Math.min(bottom, d)
      ids.push(...candidate.ids)
      i = regions.length
    }
    regions.push({ bounds: [left, bottom, right, top], ids })
  }
  return regions
}
export function cloudVertices([x, y, u, v]: RevisionCloudArea['bounds']) {
  if (![x, y, u, v, u - x, v - y].every(Number.isFinite) || x >= u || y >= v)
    fail('Invalid cloud bounds')
  const vertices = []
  const corners = [
    [x, y],
    [u, y],
    [u, v],
    [x, v],
    [x, y],
  ] as const
  for (let i = 0; i < 4; i++) {
    const [a, b] = corners[i]!,
      [c, d] = corners[i + 1]!
    const n = Math.max(2, Math.ceil((8 * Math.hypot(c - a, d - b)) / Math.max(u - x, v - y)))
    for (let j = 0; j < n; j++)
      vertices.push({ point: [a + ((c - a) * j) / n, b + ((d - b) * j) / n, 0], bulge: 0.36 })
  }
  return vertices
}
export async function addRevisionClouds(
  after: KJDocument,
  review: BaseRevisionReview,
  opts: { approved: boolean; indices?: readonly number[]; margin?: number; signal?: AbortSignal },
) {
  const session = sessions.get(review)
  if (!opts.approved || session?.after !== after) fail('Confirm the target and revision first')
  const areas = revisionCloudAreas(review, opts.margin)
  const ids = opts.indices ?? areas.map((_, i) => i)
  if (
    !ids.length ||
    new Set(ids).size !== ids.length ||
    ids.some((i) => !Number.isInteger(i) || !areas[i])
  )
    fail('Select valid change groups')
  const selected = ids.map((i) => areas[i]!)
  return after.transact(
    'Revision clouds',
    (tx) => {
      opts.signal?.throwIfAborted()
      if (session.before.revision !== review.beforeRevision) fail('Reopen the review')
      const used = new Set(after.listObjects({ type: 'LAYER' }).map((r) => r.name?.toUpperCase()))
      let name = 'KJ_CHANGES'
      for (let i = 2; used.has(name); i++) name = 'KJ_CHANGES_' + i
      const layer = tx.upsertTableRecord('layers', {
        name,
        type: 'LAYER',
        payload: {
          linetypeId: after
            .getTable('linetypes')!
            .records.find((r) => r.name?.toUpperCase() === 'CONTINUOUS')!.id,
          color: 1,
          visible: true,
          frozen: false,
          locked: false,
          plottable: true,
        },
      })
      return selected.map(({ bounds: [x, y, u, v] }) => {
        const vertices = cloudVertices([x, y, u, v])
        return tx.createEntity('LWPOLYLINE', { vertices, closed: true, layerId: layer.id }).id
      })
    },
    { expectedRevision: review.afterRevision, source: 'base-review' },
  )
}
