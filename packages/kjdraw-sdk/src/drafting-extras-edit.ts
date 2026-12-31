import { createCommandEditScope } from './edit-policy.js'
import type { KJDocument } from './document.js'
import type { KJDraftPoint as P } from './drafting.js'
import { parseDraftCoordinate } from './drafting.js'
import type { KJDrawSDK } from './sdk.js'
import type { KJReadonlyObjectRecord as Entity } from './schema.js'
import { displayedEntityBounds } from './selection-geometry.js'
import {
  findSnapCandidates,
  KJ_SNAP_MODES,
  type KJSnapCandidate,
  type KJSnapMode,
  type KJSnapOptions,
  type KJSnapPointInput,
} from './snapping.js'
import {
  multiply3,
  rotation3,
  scale3,
  translation3,
  rotationAround3,
  type AffineMatrix3,
} from './geometry/matrix3.js'
import { distance2, subtract2, vec2 } from './geometry/vector2.js'
import { transformEntityPayload } from './geometry/transform.js'
import {
  angle,
  check,
  count,
  divisionMarks,
  divisionPath,
  positive,
  precisionCandidates,
  rad,
  styleOf,
  xy,
  type KJExtraInput,
  type KJExtraSpec,
} from './drafting-extras-geometry.js'

export interface KJExtraSnaps {
  /** A missing layer inherits OSMODE. An empty mode list disables snapping on this layer. */
  layers?: Record<string, readonly KJSnapMode[]>
  distance?: number | null
  divisions?: number | null
  origin?: P | null
}
const snaps = new WeakMap<KJDocument, KJExtraSnaps>()
export function getDraftingSnaps(doc: KJDocument): KJExtraSnaps {
  return structuredClone(snaps.get(doc) ?? {})
}
export function setDraftingSnaps(doc: KJDocument, patch: KJExtraSnaps) {
  const next = { ...getDraftingSnaps(doc), ...structuredClone(patch) }
  for (const [id, modes] of Object.entries(next.layers ?? {})) {
    check(
      doc.getObject(id)?.type === 'LAYER' &&
        Array.isArray(modes) &&
        modes.every((m) => KJ_SNAP_MODES.includes(m)),
      '捕捉设置无效 / Invalid layer rule',
    )
  }
  if (next.distance != null) positive(next.distance)
  if (next.divisions != null) count(next.divisions)
  if (next.origin) next.origin = vec2(next.origin)
  snaps.set(doc, next)
}
export function draftingCoordinate(doc: KJDocument, raw: string) {
  const origin = snaps.get(doc)?.origin
  return origin && raw.trim().startsWith('@') ? parseDraftCoordinate(raw, origin).join(',') : raw
}
export function draftingSnap(
  cursor: KJSnapPointInput,
  options: KJSnapOptions & { document: KJDocument },
  sdk?: Pick<KJDrawSDK, 'snap'>,
): Readonly<KJSnapCandidate> | undefined {
  const doc = options.document,
    pref = snaps.get(doc)
  const query = (modes?: readonly string[]) => {
    const args = modes ? { ...options, modes } : options
    return sdk ? sdk.snap(cursor, args) : findSnapCandidates(doc, cursor, args)
  }
  if (!pref || (!pref.divisions && !pref.distance && !Object.keys(pref.layers ?? {}).length))
    return query()[0]
  const modes = options.modes ?? KJ_SNAP_MODES
  if (!modes.length) return
  const rules = new Map(Object.entries(pref.layers ?? {}))
  const allowed = (id: string) => rules.get(String(doc.getObject(id)?.payload.layerId)) ?? modes
  const active = [...new Set([...modes, ...[...rules.values()].flat()])]
  let nearby: readonly Readonly<KJSnapCandidate>[] | undefined
  const nearest = () => (nearby ??= query(['nearest']))
  const candidates = query(active).filter((c) =>
    c.entityIds.every((id) => allowed(id).includes(c.mode)),
  )
  if (!candidates.length && active.includes('nearest'))
    candidates.push(
      ...nearest().filter((c) => c.entityIds.every((id) => allowed(id).includes('nearest'))),
    )
  let best = candidates[0]
  if (pref.distance || pref.divisions) {
    // Reuse the spatial index and the visibility/exclusion checks of native nearest snapping.
    for (const candidate of nearest()) {
      const id = candidate.entityIds[0]!,
        entity = doc.getObject(id)
      if (
        !entity ||
        !['LINE', 'ARC', 'CIRCLE'].includes(entity.type) ||
        (rules.has(String(entity.payload.layerId)) && !allowed(id).includes('nearest'))
      )
        continue
      let path
      try {
        path = divisionPath(entity)
      } catch {
        continue
      }
      const offer = (t: number, role: string) => {
        const p = path.at(t),
          distance = distance2(cursor, p)
        if (
          distance > (options.radius ?? Infinity) ||
          (best && best.mode !== 'nearest' && best.distance <= distance)
        )
          return
        best = { mode: 'node', point: [...p, 0], entityIds: [id], distance, role, parameter: t }
      }
      if (pref.distance && pref.distance < path.length) {
        const t = pref.distance / path.length
        offer(t, 'distance-start')
        offer(1 - t, 'distance-end')
      }
      if (pref.divisions) {
        // Project to the nearest index instead of expanding every division on each pointer move.
        const n = pref.divisions
        const projected = path.parameter(candidate.point)
        const i = Math.round(projected * n)
        if (entity.type === 'CIRCLE') offer((i % n) / n, 'division')
        else {
          offer(Math.max(1, Math.min(n - 1, i)) / n, 'division')
          // A cursor beyond an arc end may be closer to the other end's first division.
          if (entity.type === 'ARC') {
            offer(1 / n, 'division')
            offer(1 - 1 / n, 'division')
          }
        }
      }
    }
  }
  return best
}

function available(doc: KJDocument, spaceId: string, e: Entity | null): e is Entity {
  if (
    !e ||
    e.kind !== 'entity' ||
    e.ownerId !== spaceId ||
    e.payload.parentInsertId ||
    e.payload.visible === false
  )
    return false
  const layer = doc.getObject(String(e.payload.layerId))?.payload
  return layer?.locked !== true && layer?.visible !== false && layer?.frozen !== true
}
function endpoints(e: Entity): P[] {
  if (e.type === 'LINE') return [xy(e.payload.start), xy(e.payload.end)]
  if (e.type === 'ARC') {
    const path = divisionPath(e)
    return [path.at(0), path.at(1)]
  }
  if (
    ['LWPOLYLINE', 'POLYLINE'].includes(e.type) &&
    !e.payload.closed &&
    Array.isArray(e.payload.vertices)
  ) {
    const vs = e.payload.vertices
    if (vs.length > 1) return [vs[0], vs.at(-1)].map((v) => xy(v.point ?? v))
  }
  return []
}
export function traceDraftingChain(
  doc: KJDocument,
  startId: string,
  options: {
    spaceId?: string
    tolerance?: number
    allBranches?: boolean
    branchIds?: readonly string[]
  } = {},
) {
  const space = options.spaceId ?? doc.modelSpaceId,
    tol = positive(options.tolerance ?? 1e-6)
  const items = doc.listEntities({ ownerId: space }).filter((e) => available(doc, space, e))
  const ends = new Map<string, P[]>(),
    buckets = new Map<string, { p: P; id: string }[]>()
  const cell = ([x, y]: P) => [Math.floor(x / tol), Math.floor(y / tol)] as const
  for (const e of items) {
    if (!['LINE', 'ARC', 'CIRCLE', 'LWPOLYLINE', 'POLYLINE'].includes(e.type)) continue
    const points = endpoints(e)
    ends.set(e.id, points)
    for (const p of points) {
      const key = cell(p).join(',')
      if (!buckets.has(key)) buckets.set(key, [])
      buckets.get(key)!.push({ p, id: e.id })
    }
  }
  check(ends.has(startId), '请选择可编辑的边 / Pick an editable edge')
  const ids = new Set([startId]),
    forks = new Set<string>(),
    chosen = new Set(options.branchIds)
  for (const id of ids)
    for (const p of ends.get(id)!) {
      const [x, y] = cell(p),
        near = new Set<string>()
      for (const dx of [-1, 0, 1])
        for (const dy of [-1, 0, 1]) {
          for (const next of buckets.get([x + dx, y + dy].join(',')) ?? [])
            if (next.id !== id && distance2(p, next.p) <= tol) near.add(next.id)
        }
      if (near.size > 1) for (const other of near) forks.add(other)
      for (const other of near)
        if (near.size === 1 || options.allBranches || chosen.has(other)) ids.add(other)
    }
  return { ids: [...ids], branches: [...forks].filter((id) => !ids.has(id)) }
}

export interface KJExtraPreview {
  revision: number
  spaceId: string
  selection: string[]
  branches: string[]
  alternatives: KJExtraSpec[]
  create: KJExtraSpec[]
  change: { id: string; spec: KJExtraSpec; matrix?: AffineMatrix3 }[]
  erase: string[]
}
export function previewDraftingExtra(
  doc: KJDocument,
  input: KJExtraInput,
  spaceId = doc.modelSpaceId,
): KJExtraPreview {
  const ids = [...new Set(input.ids ?? [])],
    tool = input.tool
  const out: KJExtraPreview = {
    revision: doc.revision,
    spaceId,
    selection: [],
    branches: [],
    alternatives: [],
    create: [],
    change: [],
    erase: [],
  }
  if (tool === 13) {
    const omit = new Set(ids)
    out.selection = doc
      .listEntities({ ownerId: spaceId })
      .filter((e) => available(doc, spaceId, e) && !omit.has(e.id))
      .map((e) => e.id)
    return out
  }
  if (tool === 12) {
    const chain = traceDraftingChain(doc, ids[0]!, { ...input, spaceId, branchIds: ids.slice(1) })
    out.selection = chain.ids
    out.branches = chain.branches
    return out
  }
  const items = ids.map((id) => {
    const e = doc.getObject(id)
    check(
      available(doc, spaceId, e),
      '对象不在当前空间或图层不可编辑 / Object unavailable or protected',
    )
    return e
  })
  if (tool >= 24 && tool <= 34) {
    out.alternatives = precisionCandidates(input, items)
    const chosen = out.alternatives[input.branch ?? 0]
    check(chosen, '没有符合条件的解 / No matching solution')
    out.create.push(chosen)
    return out
  }
  check(items.length > 0, '请先选择对象 / Select objects first')
  if (tool === 18) {
    check(items.length >= 2, '先选样板，再选目标 / Pick sample then targets')
    const patch = styleOf(items[0]!)
    out.change = items.slice(1).map((e) => ({
      id: e.id,
      spec: { type: e.type, payload: { ...e.payload, ...patch } as KJExtraSpec['payload'] },
    }))
  } else if (tool === 20) {
    const n = count(input.count)
    count(items.length * n, 1, 10000)
    for (const e of items) {
      out.create.push(...divisionMarks(e, n, positive(input.length), !!input.split))
      if (input.split) out.erase.push(e.id)
    }
  } else if (tool === 19 || tool === 21) {
    const a = xy(input.points?.[0]),
      b = xy(input.points?.[1])
    let turn = rad(input.angle ?? 0),
      ratio = 1
    if (tool === 19) {
      const c = xy(input.points?.[2]),
        d = xy(input.points?.[3])
      turn = angle(subtract2(d, b)) - angle(subtract2(c, a))
      const scale = positive(distance2(b, d)) / positive(distance2(a, c))
      if (input.scale) ratio = scale
    }
    const matrix = multiply3(
      translation3(...b),
      multiply3(rotation3(turn), multiply3(scale3(ratio), translation3(-a[0], -a[1]))),
    )
    for (const e of items)
      out.change.push({
        id: e.id,
        matrix,
        spec: { type: e.type, payload: transformEntityPayload(e.type, e.payload, matrix) },
      })
  } else if (tool === 22) {
    const center = xy(input.points?.[0]),
      n = count(input.count, 1)
    count(n * items.length, 1, 10000)
    const turn = rad(input.angle ?? 360 / (n + 1)),
      spin = rad(input.spin ?? 0)
    for (const e of items) {
      check(
        !e.payload.attributeIds?.length &&
          !e.payload.sequenceEndId &&
          !e.payload.dimensionAssociations,
        '请先解除关联 / Attached or associated objects cannot be copied independently',
      )
      const box = displayedEntityBounds(doc, e)
      check(box, '无法确定对象中心 / Undefined object center')
      const pivot: P = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]
      for (let i = 1; i <= n; i++) {
        const matrix = multiply3(
          rotationAround3(turn * i, center),
          rotationAround3((spin - turn) * i, pivot),
        )
        out.create.push({
          type: e.type,
          payload: transformEntityPayload(e.type, e.payload, matrix),
        })
      }
    }
  } else check(false, 'Unknown edit')
  return out
}

/** Rebuild inside the guarded document queue. A stale preview cannot cross revisions. */
export function applyDraftingExtra(
  doc: KJDocument,
  input: KJExtraInput,
  expectedRevision: number,
  active: () => boolean = () => true,
) {
  const request = structuredClone(input)
  return doc.transact(
    'Drafting ' + request.tool,
    (tx) => {
      check(active(), '图纸已切换 / Drawing changed')
      check(request.tool >= 18, 'Use selection or settings for this tool')
      const plan = previewDraftingExtra(doc, request)
      const scope = createCommandEditScope(tx, 'DRAFTING'),
        edit = scope.transaction,
        ids: string[] = []
      for (const change of plan.change) {
        if (change.matrix) edit.transformEntity(change.id, change.matrix)
        else edit.updateObject(change.id, { payload: styleOf(doc.getObject(request.ids![0]!)!) })
        ids.push(change.id)
      }
      for (const spec of plan.create) ids.push(edit.createEntity(spec.type, spec.payload).id)
      for (const id of plan.erase) edit.eraseObject(id)
      scope.validate()
      return ids
    },
    { expectedRevision },
  )
}
