import type { KJDocument } from './document.js'
import type { KJReadonlyObjectRecord as Entity } from './schema.js'
import { KJValidationError } from './errors.js'
import { canonicalStringify, deepFreeze } from './utils.js'
import { KJCanvasRenderer } from './canvas-renderer.js'
import { createDXFFileAdapter } from './dxf-adapter.js'
import { exactDegrees, resolveArcDegrees } from './geometry/arc-angle-units.js'
import { planArcExports } from './geometry/arc-degree-plan.js'
import type { ExportCurve } from './geometry/arc-export-index.js'
import { projectDimension } from './geometry/annotation.js'
import { intersectLineLine2 } from './geometry/intersections.js'
import { layoutCadMText, layoutCadText } from './geometry/text-layout.js'

export interface DrawingIssue {
  code: string
  severity: 'error' | 'warning'
  entityIds: string[]
  message: string
}

export type DrawingRule = (entities: readonly Entity[]) => Iterable<DrawingIssue>
export interface DrawingAuditOptions {
  /** Minimum positive separation in drawing units. Zero disables clearance checks. */
  minSpacing?: number
  /** Disable pairwise checks for structural-only validation. */
  spatial?: boolean
  /** Distance below which a segment is reported as degenerate. Repairs still require exact equality. */
  tolerance?: number
  maxPairs?: number
  maxIssues?: number
  rules?: readonly DrawingRule[]
}

type Point = readonly [number, number, number]
type XY = readonly [number, number]
type Bounds = [number, number, number, number]
type Segment = { kind: 'segment'; a: Point; b: Point }
type Circle = { kind: 'circle'; center: Point; radius: number }
type Curve = Segment | Circle
type Label = { kind: 'label'; corners: readonly XY[] }
type Shape = { entity: Entity; bounds: Bounds; z: number; geometry: Curve | Label }
type Vertex = { point: Point; bulge: number }
type Emit = (code: string, ids: string[], message: string, severity?: DrawingIssue['severity']) => void

function finite(value: number, name: string): number {
  if (!Number.isFinite(value) || value < 0) throw new KJValidationError(name + ' must be finite and nonnegative')
  return value
}

function budget(value: number, name: string): number {
  if (!Number.isSafeInteger(value) || value < 1) throw new KJValidationError(name + ' must be a positive safe integer')
  return value
}

function distance(a: Point, b: Point): number { return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) }

// DXF always traverses an ARC counterclockwise. Exchange reverses the
// tips of a clockwise entity. Distinct degree tags can decode to one
// radian, so compare exact phases, not rounded angles or chord lengths.
function arcKey(entity: Entity, planned?: () => readonly number[] | undefined) {
  const p = entity.payload
  const support = [p.center, p.radius, p.normal ?? [0,0,1]]
  if (p.fullCircle) return JSON.stringify([...support, 'full'])
  const start = Number(p.startAngle), end = Number(p.endAngle)
  const d = resolveArcDegrees(entity.source, p, start, end)
  function tip(radians: number, degrees: number | undefined, index: number) {
    const value = degrees ?? exactDegrees(radians) ?? planned?.()?.[index]
    // An unprojected non-dyadic degree image cannot equal a binary64
    // degree. Keep that phase in SDK radians when auditing duplicates.
    const turn = value === undefined ? 2*Math.PI : 360
    const r = (value ?? radians) % turn
    return [turn, r >= turn/2 ? r-turn : r < -turn/2 ? r+turn : r]
  }
  const a = tip(start, d.startAngleDegrees, 0), b = tip(end, d.endAngleDegrees, 1)
  return JSON.stringify([...support, ...(p.clockwise ? [b,a] : [a,b])])
}

// Match identical geometry only inside one owner and layer. Preserve the
// original direction in the stricter comparison used to approve removals.
function duplicateKey(e: Entity, emit: Emit): string | undefined {
  const p = e.payload
  const prefix = [e.ownerId, p.layerId, e.type]
  switch (e.type) {
    case 'LINE': return JSON.stringify([...prefix, ...[p.start, p.end].sort()])
    case 'CIRCLE': return JSON.stringify([...prefix, p.center, p.radius, p.normal])
    case 'ARC':
      try { return JSON.stringify([...prefix, arcKey(e)]) }
      catch (error) {
        if (!(error instanceof KJValidationError)) throw error
        emit('invalid-arc', [e.id], error.message, 'error')
        return undefined
      }
    case 'POINT': return JSON.stringify([...prefix, p.position])
    case 'LWPOLYLINE': case 'POLYLINE': return canonicalStringify([...prefix, p.vertices, p.closed, p.elevation])
    default: return undefined
  }
}

function checkReferences(doc: KJDocument, e: Entity, emit: Emit): void {
  const p = e.payload
  const missing = (what: string) => emit('missing-association', [e.id], 'Missing or invalid ' + what, 'error')
  const target = (id: unknown): Entity | null => {
    const object = typeof id === 'string' ? doc.getObject(id) : null
    return object?.kind === 'entity' && object.ownerId === e.ownerId && object.id !== e.id ? object : null
  }
  if (e.type === 'DIMENSION' && Array.isArray(p.dimensionAssociations)) {
    for (const ref of p.dimensionAssociations) {
      const source = target(ref?.entityId)
      const vertices = source?.payload.vertices
      if (!source || (ref.feature === 'vertex' && (!Array.isArray(vertices) || !vertices[ref.vertexIndex]))) missing('dimension source')
    }
  }
  if (e.type === 'HATCH') {
    if (Array.isArray(p.unresolvedHatchBoundaryHandles) && p.unresolvedHatchBoundaryHandles.length) missing('hatch boundary handle')
    if (Array.isArray(p.boundaryLoops)) for (const loop of p.boundaryLoops) {
      if (Array.isArray(loop.sourceBoundaryIds) && loop.sourceBoundaryIds.some((id: unknown) => !target(id))) missing('hatch boundary')
    }
  }
  if (e.type === 'LEADER') {
    const source = target(p.annotationId)
    if (p.unresolvedLeaderAnnotation || (p.annotationId ? !source || !['INSERT', 'MTEXT', 'TOLERANCE'].includes(source.type)
      : p.annotationHandle && p.annotationHandle !== '0')) missing('leader annotation')
  }
  if (e.type === 'INSERT' && doc.getObject(String(p.blockRecordId))?.kind !== 'block-record') missing('block definition')
  if (p.clippingBoundaryId && !target(p.clippingBoundaryId)) missing('viewport boundary')
}

function labelBox(doc: KJDocument, entity: Entity): Shape | null {
  const p = entity.payload, style = doc.getObject(String(p.styleId ?? ''))?.payload
  let corners: readonly XY[]
  if (entity.type === 'DIMENSION') {
    const label = projectDimension(p, style)?.label
    if (!label?.text) return null
    corners = layoutCadText({ ...label, horizontalAlignment: 1, alignmentPoint: label.position }).corners
  } else {
    if (!String(p.text ?? p.value ?? '').trim()) return null
    corners = (entity.type === 'MTEXT' ? layoutCadMText(p, style) : layoutCadText(p, style)).corners
  }
  const x = corners.map(c => c[0]), y = corners.map(c => c[1])
  const point = p.textPosition ?? p.position
  return { entity, bounds: [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)],
    z: Array.isArray(point) ? Number(point[2] ?? 0) : 0, geometry: { kind: 'label', corners } }
}

// Separating axes avoid reporting a collision between disjoint rotated labels
// whose axis-aligned bounding boxes happen to overlap.
function labelsOverlap(a: Label, b: Label, tolerance: number): boolean {
  for (const label of [a, b]) for (let i = 0; i < label.corners.length; i++) {
    const u = label.corners[i]!, v = label.corners[(i + 1) % label.corners.length]!
    const x = u[1] - v[1], y = v[0] - u[0]
    const project = (p: XY) => p[0] * x + p[1] * y
    const left = a.corners.map(project), right = b.corners.map(project)
    if (Math.min(Math.max(...left), Math.max(...right)) - Math.max(Math.min(...left), Math.min(...right)) <= tolerance * Math.hypot(x, y)) return false
  }
  return true
}

function pointSegment(p: Point, line: Segment): number {
  const x = line.b[0] - line.a[0], y = line.b[1] - line.a[1]
  const dx = p[0] - line.a[0], dy = p[1] - line.a[1]
  const t = Math.max(0, Math.min(1, (dx * x + dy * y) / (x * x + y * y)))
  return Math.hypot(dx - t * x, dy - t * y)
}

function separation(a: Curve, b: Curve, tolerance: number): number {
  if (a.kind === 'circle') {
    if (b.kind === 'circle') {
      const d = distance(a.center, b.center)
      return Math.max(0, d - a.radius - b.radius, Math.abs(a.radius - b.radius) - d)
    }
    const far = Math.max(distance(a.center, b.a), distance(a.center, b.b))
    return Math.max(0, pointSegment(a.center, b) - a.radius, a.radius - far)
  }
  if (b.kind === 'circle') return separation(b, a, tolerance)
  const hit = intersectLineLine2(a.a, a.b, b.a, b.b, { modeA: 'segment', modeB: 'segment' })
  if (hit.kind === 'point' && [a.a, a.b].some(p => distance(p, b.a) <= tolerance || distance(p, b.b) <= tolerance)) return Infinity
  if (hit.kind !== 'none') return 0
  return Math.min(pointSegment(a.a, b), pointSegment(a.b, b), pointSegment(b.a, a), pointSegment(b.b, a))
}

// Each shape occupies at most 64 buckets. Very large extents are checked
// separately and every candidate visit consumes the same explicit budget.
function inspectPairs(shapes: Shape[], spacing: number, tolerance: number, limit: number, emit: Emit): boolean {
  if (!shapes.length) return true
  const widths = shapes.slice(0, 2048).map(({ bounds: [x, y, u, v] }) => Math.max(u - x, v - y)).sort((a, b) => a - b)
  const size = Math.max(1e-12, spacing, tolerance, widths[Math.floor(widths.length / 2)]!)
  const buckets = new Map<string, number[]>(), large: number[] = []
  const seen = new Uint32Array(shapes.length)
  const reported = new Set<string>()
  for (let i = 0; i < shapes.length; i++) {
    const a = shapes[i]!, [x, y, u, v] = a.bounds
    const padding = a.geometry.kind === 'label' ? 0 : Math.max(spacing, tolerance)
    const visit = (j: number): boolean => {
      if (--limit < 0) return false
      if (seen[j] === i + 1) return true
      seen[j] = i + 1
      const b = shapes[j]!
      if (a.entity.ownerId !== b.entity.ownerId || a.z !== b.z) return true
      const [l, d, r, t] = b.bounds
      if (x > r + padding || y > t + padding || l > u + padding || d > v + padding) return true
      const ids = a.entity === b.entity ? [a.entity.id] : [b.entity.id, a.entity.id]
      const report = (code: string, message: string) => {
        const key = JSON.stringify([code, ids])
        if (!reported.has(key)) { reported.add(key); emit(code, ids, message) }
      }
      if (a.geometry.kind === 'label' || b.geometry.kind === 'label') {
        if (a.geometry.kind === 'label' && b.geometry.kind === 'label' && labelsOverlap(a.geometry, b.geometry, tolerance)) report('label-overlap', 'Annotation text boxes overlap')
      } else {
        const gap = separation(a.geometry, b.geometry, tolerance)
        // A declared table grid has intentional orthogonal crossings. Only
        // suppress actual crossings, never overlaps or contacts with other shapes.
        const grid = a.entity.payload.reviewGridId
        if (gap === 0 && typeof grid === 'string' && grid.trim() && grid === b.entity.payload.reviewGridId &&
          a.entity.type === 'LINE' && b.entity.type === 'LINE' && a.geometry.kind === 'segment' && b.geometry.kind === 'segment' &&
          ((x === u && d === t) || (y === v && l === r))) return true
        if (gap <= tolerance) report('intersection', 'Curves intersect or overlap')
        else if (gap < spacing && a.entity !== b.entity) report('clearance', 'Curve separation is below the requested minimum')
      }
      return true
    }
    const x0 = Math.floor((x - padding) / size), x1 = Math.floor((u + padding) / size)
    const y0 = Math.floor((y - padding) / size), y1 = Math.floor((v + padding) / size)
    if (![x0, x1, y0, y1].every(Number.isSafeInteger) || (x1 - x0 + 1) * (y1 - y0 + 1) > 64) {
      for (let j = 0; j < i; j++) if (!visit(j)) return false
      large.push(i)
      continue
    }
    for (const j of large) if (!visit(j)) return false
    for (let col = x0; col <= x1; col++) for (let row = y0; row <= y1; row++) {
      const key = col + ',' + row
      const cell = buckets.get(key)
      if (cell) {
        for (const j of cell) if (!visit(j)) return false
        cell.push(i)
      } else buckets.set(key, [i])
    }
  }
  return true
}

/** Read-only QA. A truncated audit always returns an explicit warning. */
export function auditDrawing(doc: KJDocument, options: DrawingAuditOptions = {}): DrawingIssue[] {
  const tolerance = finite(options.tolerance ?? 1e-9, 'tolerance')
  const spacing = finite(options.minSpacing ?? 0, 'minSpacing')
  const maxPairs = budget(options.maxPairs ?? 1_000_000, 'maxPairs')
  const maxIssues = budget(options.maxIssues ?? 5_000, 'maxIssues')
  const entities = doc.listEntities()
  const shapes: Shape[] = [], issues: DrawingIssue[] = []
  const duplicates = new Map<string, string>()
  const full = Symbol()
  const emit: Emit = (code, entityIds, message, severity = 'warning') => {
    if (issues.length >= maxIssues) throw full
    issues.push({ code, entityIds, message, severity })
  }
  try {
    for (const entity of entities) {
      checkReferences(doc, entity, emit)
      const p = entity.payload, key = duplicateKey(entity, emit)
      let duplicate = false
      if (key) {
        const first = duplicates.get(key)
        if (first) {
          emit('duplicate', [first, entity.id], 'Identical geometry in the same layer and space')
          duplicate = true
        } else duplicates.set(key, entity.id)
      }
      const segment = (a: Point, b: Point) => {
        if (distance(a, b) <= tolerance) { emit('zero-length', [entity.id], 'Segment length is within the zero tolerance', 'error'); return }
        if (duplicate || options.spatial === false || a[2] !== b[2]) return
        shapes.push({ entity, z: a[2], geometry: { kind: 'segment', a, b },
          bounds: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])] })
      }
      switch (entity.type) {
        case 'LINE': segment(p.start as Point, p.end as Point); break
        case 'POLYLINE': case 'LWPOLYLINE': {
          const vertices = p.vertices as readonly Vertex[]
          if (!p.closed && vertices.length >= 3) emit('open-contour', [entity.id], 'Polyline has no closed flag')
          const point = (v: Vertex): Point => p.elevation ? [v.point[0], v.point[1], Number(p.elevation) + v.point[2]] : v.point
          for (let i = 0; i < vertices.length - (p.closed ? 0 : 1); i++) {
            const current = vertices[i]!
            if (!current.bulge) segment(point(current), point(vertices[(i + 1) % vertices.length]!))
          }
          break
        }
        case 'CIRCLE': {
          const center = p.center as Point, [x, y, z] = center, radius = Number(p.radius), normal = p.normal as Point
          if (duplicate || options.spatial === false || normal[0] || normal[1]) break
          shapes.push({ entity, z, geometry: { kind: 'circle', center, radius }, bounds: [x - radius, y - radius, x + radius, y + radius] })
          break
        }
        case 'TEXT': case 'MTEXT': case 'ATTRIB': case 'DIMENSION': {
          if (options.spatial === false) break
          try {
            const label = labelBox(doc, entity)
            if (label) shapes.push(label)
          } catch (error) {
            if (!(error instanceof KJValidationError)) throw error
            emit('invalid-label', [entity.id], error.message, 'error')
          }
          break
        }
      }
    }
    if (!inspectPairs(shapes, spacing, tolerance, maxPairs, emit)) throw full
    for (const rule of options.rules ?? []) for (const issue of rule(entities)) {
      emit(issue.code, [...issue.entityIds], issue.message, issue.severity)
    }
  } catch (error) {
    if (error !== full) throw error
    issues.push({ code: 'audit-truncated', entityIds: [], message: 'Issue or candidate limit reached. Some checks did not run.', severity: 'warning' })
  }
  return issues
}

export interface DrawingRepair {
  readonly code: 'duplicate' | 'zero-length'
  readonly entityId: string
  readonly keepId?: string
}
export interface DrawingRepairPlan {
  readonly documentId: string
  readonly revision: number
  readonly entityIds: readonly string[]
  readonly repairs: readonly DrawingRepair[]
}

const proposals = new WeakMap<DrawingRepairPlan, KJDocument>()

function repairCandidates(doc: KJDocument): DrawingRepair[] {
  const duplicates = new Map<string, string>()
  const candidates: DrawingRepair[] = []
  for (const e of doc.listEntities()) {
    if (e.type !== 'LINE' && e.type !== 'CIRCLE') continue
    if (e.source != null && (typeof e.source !== 'object' || !('format' in e.source) || e.source.format !== 'DXF')) continue
    const p = e.payload, layer = doc.getObject(String(p.layerId ?? ''))?.payload
    if (!layer || layer.locked || layer.frozen || layer.visible === false || p.visible === false || p.locked || p.reviewGridId || e.name ||
      !doc.getObject(String(e.ownerId))?.payload.isSpace) continue
    const ext = e.extension
    if (ext.reactorIds.length || ext.xrecordIds.length || ext.hyperlinks.length || Object.keys(ext.xdata).length) continue
    if (e.type === 'LINE' && distance(p.start as Point, p.end as Point) === 0) {
      candidates.push({ code: 'zero-length', entityId: e.id })
    } else {
      const key = canonicalStringify([e.ownerId, e.type, p])!
      const keepId = duplicates.get(key)
      if (keepId) candidates.push({ code: 'duplicate', entityId: e.id, keepId })
      else duplicates.set(key, e.id)
    }
  }
  if (!candidates.length) return []
  // Include incoming references from dimensions, groups, hatches, leaders,
  // custom payloads and extension data. The owner's own ordering list is not
  // a dependency and soft erasure deliberately preserves that list.
  const allowed = new Set(candidates.map(item => item.entityId))
  const visited = new WeakSet<object>()
  const scan = (value: unknown): void => {
    if (typeof value === 'string') allowed.delete(value)
    else if (value && typeof value === 'object' && !visited.has(value)) {
      visited.add(value)
      for (const child of Object.values(value)) scan(child)
    }
  }
  for (const object of doc.listObjects()) {
    for (const [key, value] of Object.entries(object.payload)) {
      if (key !== 'entityIds' || object.kind !== 'block-record') scan(value)
    }
    scan(object.extension)
    scan(object.source)
  }
  scan(doc.metadata)
  return candidates.filter(item => allowed.has(item.entityId))
}

/** Plans are immutable capabilities scoped to one live document and revision. */
export function planDrawingRepairs(doc: KJDocument): DrawingRepairPlan {
  const repairs = repairCandidates(doc)
  const plan = deepFreeze({ documentId: doc.id, revision: doc.revision, entityIds: repairs.map(item => item.entityId), repairs })
  proposals.set(plan, doc)
  return plan
}

export async function applyDrawingRepairs(doc: KJDocument, plan: DrawingRepairPlan, options: { approved: boolean }): Promise<string[]> {
  if (options?.approved !== true || proposals.get(plan) !== doc) throw new KJValidationError('Explicit approval of the original drawing repair plan is required')
  if (plan.revision !== doc.revision) throw new KJValidationError('Drawing repair plan is stale')
  if (!plan.entityIds.length) return []
  return doc.transact('Repair drawing', tx => {
    if (canonicalStringify(repairCandidates(doc)) !== canonicalStringify(plan.repairs)) throw new KJValidationError('Drawing repair candidates changed')
    for (const id of plan.entityIds) tx.eraseObject(id)
    return [...plan.entityIds]
  }, { expectedRevision: plan.revision, source: 'drawing-review' })
}

export interface DrawingDiff {
  added: string[]
  removed: string[]
  modified: string[]
  unchanged: string[]
}

/** Compare entity records by persistent KJD identity, independent of array order. */
export function diffDrawings(before: KJDocument, after: KJDocument): DrawingDiff {
  const old = new Map(before.listEntities().map(e => [e.id, e]))
  const changes: DrawingDiff = { added: [], removed: [], modified: [], unchanged: [] }
  for (const current of after.listEntities()) {
    const previous = old.get(current.id)
    if (!previous) changes.added.push(current.id)
    else if (previous === current || canonicalStringify(previous) === canonicalStringify(current)) changes.unchanged.push(current.id)
    else changes.modified.push(current.id)
    old.delete(current.id)
  }
  changes.removed = [...old.keys()]
  return changes
}

export const DRAWING_DIFF_COLORS = Object.freeze({ added: '#16c784', removed: '#f44d58', modified: '#facc15', unchanged: '#8994a3' })

/** Draw one model-space comparison frame without changing either document. */
export function renderDrawingDiff(canvas: HTMLCanvasElement, before: KJDocument, after: KJDocument): DrawingDiff {
  const changes = diffDrawings(before, after)
  const scene: Entity[] = []
  for (const group of ['unchanged', 'removed', 'modified', 'added'] as const) {
    const doc = group === 'removed' ? before : after
    const ownerId = doc.spaces.modelSpaceId
    for (const id of changes[group]) {
      const entity = doc.getObject(id)!
      if (entity.ownerId === ownerId) scene.push({ ...entity, payload: { ...entity.payload, trueColor: DRAWING_DIFF_COLORS[group] } })
    }
  }
  const renderer = new KJCanvasRenderer(canvas, { grid: false, sceneProvider: { listEntities: () => scene } })
  try { renderer.setDocument(after, { fit: true }) }
  finally { renderer.dispose() }
  return changes
}

export interface DrawingDXFVerification {
  ok: boolean
  sourceCount: number
  reopenedCount: number
  generatedPictureEntities?: number
  issues: string[]
}

function exchangeGeometry(entity: Entity, planned?: () => readonly number[] | undefined): unknown {
  const p = entity.payload
  switch (entity.type) {
    case 'LINE': return [p.start, p.end]
    case 'CIRCLE': return [p.center, p.radius]
    case 'ARC': return arcKey(entity, planned)
    case 'POINT': return p.position
    case 'TEXT': case 'MTEXT': return [p.position, p.text, p.height]
    case 'POLYLINE': case 'LWPOLYLINE': return [p.closed, (p.vertices as readonly Vertex[]).map(v => [v.point, v.bulge])]
    case 'DIMENSION': return [p.definitionPoints, p.dimensionType === 'LINEAR' ? 'ROTATED' : p.dimensionType]
    case 'INSERT': return [p.position, p.scale, p.rotation]
    default: return undefined
  }
}

function equivalent(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= 1e-9 + Math.max(Math.abs(a), Math.abs(b)) * 1e-12
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => equivalent(item, b[i]))
  return a === b
}

function dimensionReferences(doc: KJDocument, entity: Entity): unknown[] {
  const refs = entity.payload.dimensionAssociations
  return Array.isArray(refs) ? refs.map(ref => [doc.getObject(ref.entityId)?.handle, ref.definitionPointIndex, ref.feature, ref.vertexIndex, ref.angle]) : []
}

/** Check the SDK ASCII DXF round-trip against the source revision. */
export async function verifyDrawingDXF(doc: KJDocument): Promise<DrawingDXFVerification> {
  const source = doc.fork(), entities = source.listEntities(), issues: string[] = []
  let reopenedCount = 0, generatedPictureEntities = 0
  try {
    const adapter = createDXFFileAdapter()
    const text = await adapter.write!(source, { format: 'DXF' })
    const reopened = await adapter.read!(text, { format: 'DXF' })
    // The DXF writer allocates a fresh anonymous *Dn picture for a native
    // dimension. Exclude only a new block referenced by the same dimension
    // handle, with exactly the projected primitive types and counts.
    const all = reopened.listEntities()
    const originalBlocks = new Set(source.listObjects({ kind: 'block-record' }).map(b => b.name?.toUpperCase()))
    const pictures = new Map<string, Entity>()
    const dimensions = new Map(entities.filter(e => e.type === 'DIMENSION').map(e => [e.handle, e]))
    for (const e of all) {
      if (e.type !== 'DIMENSION') continue
      const name = String(e.payload.blockName ?? '').toUpperCase()
      const original = dimensions.get(e.handle)
      if (original && /^\*D\d+$/.test(name) && !originalBlocks.has(name)) pictures.set(name, original)
    }
    const ignored = new Set<string>()
    for (const block of reopened.listObjects({ kind: 'block-record' })) {
      const dimension = pictures.get(block.name?.toUpperCase() ?? '')
      if (!dimension || block.payload.isSpace) continue
      const projection = projectDimension(dimension.payload, source.getObject(String(dimension.payload.styleId ?? ''))?.payload)
      const children = reopened.listEntities({ ownerId: block.id })
      const expected = projection && [...projection.lines.map(() => 'LINE'), ...projection.arcs.map(() => 'ARC'),
        ...projection.arrows.map(() => 'SOLID'), 'TEXT']
      if (!expected || !equivalent(expected, children.map(e => e.type))) issues.push('Unexpected dimension picture at ' + block.name)
      else ignored.add(block.id)
    }
    if (ignored.size !== pictures.size) issues.push('Missing or invalid generated dimension picture')
    const records = all.filter(e => !ignored.has(String(e.ownerId)))
    generatedPictureEntities = all.length - records.length
    reopenedCount = records.length
    if (records.length !== entities.length) issues.push('Entity count changed')
    const byHandle = new Map(records.map(e => [e.handle, e]))
    // Only edited, non-exact radian tips need the ordered projection.
    // Original and explicit degree tags must survive independently.
    let projected: ReturnType<typeof planArcExports> | undefined
    const planned = (handle: string) => {
      projected ??= planArcExports(entities as readonly ExportCurve[])
      return projected.get(handle)
    }
    for (const entity of entities) {
      const current = byHandle.get(entity.handle)
      if (!current || current.type !== entity.type) { issues.push('Missing or changed entity at handle ' + entity.handle); continue }
      const layer = (document: KJDocument, e: Entity) => document.getObject(String(e.payload.layerId))?.name
      if (layer(source, entity) !== layer(reopened, current)) issues.push('Layer changed at handle ' + entity.handle)
      if (source.getObject(String(entity.ownerId))?.name !== reopened.getObject(String(current.ownerId))?.name) issues.push('Owner changed at handle ' + entity.handle)
      if (entity.type === 'DIMENSION' && !equivalent(dimensionReferences(source, entity), dimensionReferences(reopened, current))) {
        issues.push('Dimension associations changed at handle ' + entity.handle)
      }
      const expected = entity.type === 'ARC' ? exchangeGeometry(entity, () => planned(entity.handle)) : exchangeGeometry(entity)
      if (!equivalent(expected, exchangeGeometry(current))) issues.push('Geometry changed at handle ' + entity.handle)
    }
    if (!reopened.validate().valid) issues.push('Reopened document is invalid')
    for (const issue of auditDrawing(reopened, { spatial: false })) if (issue.code === 'missing-association' || issue.code === 'audit-truncated') issues.push(issue.message)
  } catch (error) { issues.push(error instanceof Error ? error.message : String(error)) }
  return { ok: issues.length === 0, sourceCount: entities.length, reopenedCount, ...(generatedPictureEntities ? { generatedPictureEntities } : {}), issues }
}
