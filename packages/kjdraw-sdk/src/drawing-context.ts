import type { KJDocument } from './document.js'
import { KJRevisionConflictError, KJValidationError } from './errors.js'
import type { KJReadonlyObjectRecord } from './schema.js'
import { deepFreeze } from './utils.js'
import { classifyEntityInBox } from './selection-geometry.js'
import { PLOT_SETTING_FIELDS } from './plot-settings.js'
import { projectDimension, resolveDimensionAnnotationStyle } from './geometry/annotation.js'

export interface KJLayoutContextOptions {
  expectedRevision?: number
  offset?: number
  /** Default 20, maximum 100 layouts per page. */
  limit?: number
  /** UTF-8 JSON result budget; default 16384, range 1024..262144. */
  maxBytes?: number
}

export interface KJLayoutContextEntry {
  readonly id: string
  readonly name: string | null
  /** Feed this exact owner ID to createDrawingContext/cad_query_drawing. */
  readonly spaceId: string
  readonly model: boolean
  readonly active: boolean
  readonly tabOrder: number | null
  /** Numeric DXF fields only; printer/style/setup/view resource names are excluded. */
  readonly pageSettings: Readonly<Record<string, number>> | null
  readonly omitted: readonly ('name' | 'page-settings')[]
}

export interface KJLayoutContext {
  readonly documentId: string
  readonly revision: number
  readonly layouts: readonly KJLayoutContextEntry[]
  readonly nextOffset: number | null
  readonly truncated: boolean
  readonly pageSemantics: { readonly physicalUnits: 'millimeter'; readonly rotation: 'quarter-turns-counterclockwise'; readonly windowCoordinates: 'drawing-units'; readonly resourceNamesIncluded: false }
  readonly limits: { readonly limit: number; readonly maxBytes: number }
}

export interface KJDrawingContextOptions {
  /** Exact object IDs; duplicates are ignored. Filters are combined with AND. */
  ids?: readonly string[]
  /** Case-insensitive native entity types, for example LINE or ARC. */
  types?: readonly string[]
  layerIds?: readonly string[]
  /** A live block record; defaults to model space. INSERTs are not expanded. */
  spaceId?: string
  /** Hidden and frozen entities are excluded by default. Locked entities remain visible. */
  includeHidden?: boolean
  /** Crossing rectangle [minX,minY,maxX,maxY] in owner XY. Unclassified geometry is retained and marked. */
  bounds?: readonly [number, number, number, number]
  expectedRevision?: number
  /** Matching entity offset. Continuations require expectedRevision and the same filters. */
  offset?: number
  /** Registered layer offset, after layerIds filtering. */
  layerOffset?: number
  /** 0 disables entities; default 50, maximum 200. */
  limit?: number
  /** 0 disables the layer catalog; default 50, maximum 100. */
  maxLayers?: number
  /** Maximum UTF-8 bytes of JSON.stringify(result); default 65536, range 1024..262144. */
  maxBytes?: number
}

/** Explicit recursion keeps geometry property access usable without a deep mapped type. */
export type KJDrawingContextValue = null | boolean | number | string | readonly KJDrawingContextValue[] | { readonly [key: string]: KJDrawingContextValue }
export type KJDrawingGeometryOmittedReason = 'unsupported-type' | 'unsupported-data' | 'geometry-budget' | 'response-budget'
export type KJDrawingContextTruncationReason = 'entity-limit' | 'layer-limit' | 'response-budget' | 'geometry-budget' | 'unsupported-geometry'

export interface KJDrawingContextLayer {
  readonly id: string
  readonly name: string | null
  readonly visible: boolean
  readonly frozen: boolean
  readonly locked: boolean
  /** Visibility and locking eligibility only; this is not an authorization decision. */
  readonly editable: boolean
}

export interface KJDrawingContextEntity {
  readonly id: string
  /** Native DXF handle, not an alias or the object's UUID. */
  readonly handle: string
  readonly type: string
  readonly ownerId: string | null
  /** Native coordinates in this exact owner; INSERTs are not expanded. */
  readonly coordinateSpace: 'owner-local'
  readonly layerId: string | null
  readonly visible: boolean
  /** Visibility and locking eligibility only; command support is not implied. */
  readonly editable: boolean
  /** Allowlisted native geometry. DIMENSION also exposes a bounded annotation
   * projection; its stored measurement is explicitly named cachedMeasurement. */
  readonly geometry: { readonly [key: string]: KJDrawingContextValue } | null
  readonly geometryOmittedReason: KJDrawingGeometryOmittedReason | null
  readonly spatialMatch?: 'intersects' | 'unclassified'
}

export interface KJDrawingContext {
  readonly documentId: string
  readonly revision: number
  readonly units: string
  readonly spaceId: string
  readonly spatialQuery?: { readonly bounds: readonly [number, number, number, number]; readonly coordinates: 'owner-xy'; readonly mode: 'crossing'; readonly unclassifiedIncluded: true }
  readonly layers: readonly KJDrawingContextLayer[]
  readonly entities: readonly KJDrawingContextEntity[]
  /** Deterministic counts of the returned page only, not the full document or
   * all matching rows. Follow nextOffset before claiming a complete inventory. */
  readonly pageEntityCounts: Readonly<Record<string, number>>
  /** True when either collection or any requested native geometry was omitted. */
  readonly truncated: boolean
  readonly truncationReasons: readonly KJDrawingContextTruncationReason[]
  readonly nextOffset: number | null
  readonly nextLayerOffset: number | null
  readonly limits: { readonly limit: number; readonly maxLayers: number; readonly maxBytes: number; readonly maxGeometryBytes: number }
}

interface DrawingContextBuilder extends KJDrawingContext {
  layers: KJDrawingContextLayer[]
  entities: KJDrawingContextEntity[]
  pageEntityCounts: Record<string, number>
  truncated: boolean
  truncationReasons: KJDrawingContextTruncationReason[]
  nextOffset: number | null
  nextLayerOffset: number | null
}

interface DrawingContextEntityBuilder extends KJDrawingContextEntity {
  geometry: KJDrawingContextEntity['geometry']
  geometryOmittedReason: KJDrawingGeometryOmittedReason | null
}

const MAX_GEOMETRY_BYTES = 8192
const REASONS: KJDrawingContextTruncationReason[] = ['entity-limit', 'layer-limit', 'response-budget', 'geometry-budget', 'unsupported-geometry']
const OPTION_KEYS = new Set(['ids', 'types', 'layerIds', 'spaceId', 'includeHidden', 'bounds', 'expectedRevision', 'offset', 'layerOffset', 'limit', 'maxLayers', 'maxBytes'])
const encoder = new TextEncoder()

type Shape = 'scalar' | 'hatch-edge' | readonly [Shape] | { readonly [key: string]: Shape }
const scalar = 'scalar' as const
const point: Shape = [scalar]
const vertex: Shape = { point, bulge: scalar, startWidth: scalar, endWidth: scalar }
const polyline: Shape = { vertices: [vertex], closed: scalar, elevation: scalar }
const textGeometry: Shape = { position: point, alignmentPoint: point, text: scalar, height: scalar, rotation: scalar, mirrored: scalar, styleId: scalar, horizontalAlignment: scalar, verticalAlignment: scalar, width: scalar, attachmentPoint: scalar }
const lineEdge: Shape = { type: scalar, start: point, end: point }
const arcEdge: Shape = { type: scalar, center: point, radius: scalar, startAngle: scalar, endAngle: scalar, clockwise: scalar, counterClockwise: scalar }

// Every nested object has an explicit shape. In particular vertex/cell metadata,
// proxy payloads, raw DXF tags, attributes and resource bytes never enter context.
const GEOMETRY: Readonly<Record<string, Shape>> = {
  LINE: { start: point, end: point, degenerate: scalar },
  RAY: { origin: point, direction: point },
  XLINE: { origin: point, direction: point },
  POINT: { position: point },
  CIRCLE: { center: point, radius: scalar, normal: point },
  ARC: { center: point, radius: scalar, startAngle: scalar, endAngle: scalar, clockwise: scalar, normal: point },
  LWPOLYLINE: polyline,
  POLYLINE: polyline,
  WIPEOUT: { ...polyline as Record<string, Shape>, position: point, uVector: point, vVector: point, clipBoundary: [point], boundaryType: scalar },
  REVISION_CLOUD: polyline,
  ELLIPSE: { center: point, majorAxis: point, ratio: scalar, startParameter: scalar, endParameter: scalar, clockwise: scalar },
  SPLINE: { degree: scalar, controlPoints: [point], fitPoints: [point], weights: [scalar], knots: [scalar], closed: scalar, periodic: scalar },
  TEXT: textGeometry,
  MTEXT: textGeometry,
  ATTDEF: { ...textGeometry as Record<string, Shape>, tag: scalar, prompt: scalar, flags: scalar, lockPosition: scalar },
  ATTRIB: { ...textGeometry as Record<string, Shape>, tag: scalar, prompt: scalar, flags: scalar, lockPosition: scalar },
  INSERT: { blockRecordId: scalar, position: point, scale: point, rotation: scalar, mirrored: scalar },
  IMAGE: { imageResourceId: scalar, position: point, uVector: point, vVector: point, clipBoundary: [point] },
  HATCH: { boundaryLoops: [{ external: scalar, closed: scalar, vertices: [vertex], edges: ['hatch-edge'] }], patternName: scalar, patternScale: scalar, patternAngle: scalar, solid: scalar },
  LEADER: { vertices: [point], textPosition: point, annotationId: scalar },
  MLEADER: { vertices: [point], textPosition: point, annotationId: scalar },
  DIMENSION: { dimensionType: scalar, definitionPoints: [point], textPosition: point, textOverride: scalar, styleId: scalar, styleName: scalar, blockName: scalar, measurement: scalar, dxfDimensionType: scalar, rotation: scalar, textHeight: scalar, precision: scalar, linearPrecision: scalar, angularUnits: scalar, overallScale: scalar, arrowSize: scalar, extensionOffset: scalar, extensionBeyond: scalar, incompleteAngularDefinition: scalar },
  VIEWPORT: { center: point, width: scalar, height: scalar, viewCenter: point, viewHeight: scalar, twistAngle: scalar, frozenLayerIds: [scalar] },
  SOLID: { vertices: [point] },
  TRACE: { vertices: [point] },
  SOLID3D: { vertices: [point], triangles: [point], kernelAuthority: scalar, solidModelVersion: scalar },
  TABLE: { position: point, rows: scalar, columns: scalar, cells: [[{ text: scalar }]], rowHeights: [scalar], columnWidths: [scalar], styleId: scalar },
}

function integer(value: unknown, fallback: number, min: number, max: number, name: string): number {
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new KJValidationError(`Drawing context ${name} must be an integer in ${min}..${max}`)
  }
  return value
}

function filterStrings(value: unknown, name: string, normalize = false): Set<string> | null {
  if (value === undefined) return null
  if (!Array.isArray(value) || value.length > 200) throw new KJValidationError(`Drawing context ${name} must be an array of at most 200 strings`)
  const result = new Set<string>()
  for (const entry of value) {
    if (typeof entry !== 'string' || !entry.trim() || entry.length > 512) throw new KJValidationError(`Drawing context ${name} entries must be non-empty strings of at most 512 characters`)
    result.add(normalize ? entry.trim().toUpperCase() : entry)
  }
  return result
}

class ProjectionFailure {
  constructor(readonly reason: 'geometry-budget' | 'unsupported-data') {}
}

class ProjectionBudget {
  remaining = MAX_GEOMETRY_BYTES
  charge(bytes: number): void {
    this.remaining -= bytes
    if (this.remaining < 0) throw new ProjectionFailure('geometry-budget')
  }
}

function project(value: unknown, shape: Shape, budget: ProjectionBudget): KJDrawingContextValue {
  if (value === null) { budget.charge(4); return null }
  if (shape === 'scalar') {
    if (typeof value === 'string') {
      // Check length before stringify/encode, so one enormous TEXT is never serialized.
      if (value.length > budget.remaining) throw new ProjectionFailure('geometry-budget')
    } else if (typeof value !== 'boolean' && !(typeof value === 'number' && Number.isFinite(value))) {
      throw new ProjectionFailure('unsupported-data')
    }
    budget.charge(encoder.encode(JSON.stringify(value)).byteLength)
    return value as string | boolean | number
  }
  if (shape === 'hatch-edge') {
    const type = value && typeof value === 'object' ? (value as { type?: unknown }).type : null
    if (type !== 'LINE' && type !== 'ARC') throw new ProjectionFailure('unsupported-data')
    return project(value, type === 'LINE' ? lineEdge : arcEdge, budget)
  }
  if (Array.isArray(shape)) {
    if (!Array.isArray(value)) throw new ProjectionFailure('unsupported-data')
    budget.charge(2)
    const result: KJDrawingContextValue[] = []
    for (const child of value) {
      if (result.length) budget.charge(1)
      result.push(project(child, shape[0]!, budget))
    }
    return result
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ProjectionFailure('unsupported-data')
  budget.charge(2)
  const result: Record<string, KJDrawingContextValue> = {}
  for (const [key, childShape] of Object.entries(shape)) {
    const child = (value as Record<string, unknown>)[key]
    if (child === undefined) continue
    budget.charge((Object.keys(result).length ? 1 : 0) + key.length + 3)
    result[key] = project(child, childShape, budget)
  }
  return result
}

const annotationShape: Shape = {
  status: scalar, reason: scalar, coordinateSpace: scalar, measurement: scalar,
  measurementUnit: scalar, measurementBasis: scalar, associativity: scalar, labelRotationUnit: scalar,
  label: { text: scalar, position: point, height: scalar, rotation: scalar },
  effectiveStyle: { binding: scalar, styleId: scalar, styleName: scalar, lengthUnits: scalar, lengthsAreUnscaled: scalar, overallScale: scalar, textHeight: scalar, arrowSize: scalar, extensionOffset: scalar, extensionBeyond: scalar },
  formatInputs: { entityPrecision: scalar, entityLinearPrecision: scalar, entityAngularUnits: scalar, styleDecimalPlaces: scalar, styleAngularDecimalPlaces: scalar, styleAngularUnits: scalar },
}

function dimensionAnnotation(entity: KJReadonlyObjectRecord, geometry: Record<string, KJDrawingContextValue>, document: KJDocument): Record<string, unknown> {
  const spaces = document.spaces
  const coordinateSpace = entity.ownerId === spaces.modelSpaceId ? 'model-xy' : spaces.paperSpaceIds.includes(String(entity.ownerId)) ? 'paper-xy' : 'block-local'
  const type = String(geometry.dimensionType), angular = type === 'ANGULAR' || type === 'ANGULAR_3_POINT'
  // A paper/block coordinate need not represent a physical model length. In
  // particular the document's meter header does not make paper-space units meters.
  const measurementUnit = angular ? 'degrees' : coordinateSpace === 'model-xy' ? document.header.units : 'unknown'
  const styleId = typeof geometry.styleId === 'string' && geometry.styleId ? geometry.styleId : null
  const record = styleId ? document.getObject(styleId) : undefined
  const validStyle = record?.kind === 'table-record' && record.type === 'DIM_STYLE' && !record.erased && document.getTable('dimensionStyles')?.records.some(style => style.id === record.id)
  const style = validStyle ? record.payload : {}
  const inputNumber = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) ? value : null
  const base = {
    coordinateSpace, measurementUnit, measurementBasis: 'native-definition-points', associativity: 'not-evaluated', labelRotationUnit: 'radians',
    formatInputs: { entityPrecision: inputNumber(geometry.precision), entityLinearPrecision: inputNumber(geometry.linearPrecision), entityAngularUnits: inputNumber(geometry.angularUnits), styleDecimalPlaces: inputNumber(style.decimalPlaces), styleAngularDecimalPlaces: inputNumber(style.angularDecimalPlaces), styleAngularUnits: inputNumber(style.angularUnits) },
  }
  const unsupported = (reason: string) => ({ ...base, status: 'unsupported', reason, measurement: null, label: null, effectiveStyle: null })
  if (styleId && !validStyle) return unsupported('unresolved-style-reference')
  const isXY = (p: KJDrawingContextValue | undefined): boolean => Array.isArray(p) && p.length >= 2 && p.length <= 3 && p.every(n => typeof n === 'number' && Number.isFinite(n)) && (p.length === 2 || p[2] === 0)
  const points = geometry.definitionPoints
  if (!Array.isArray(points) || !points.every(isXY)) return unsupported('non-xy-definition')
  if (geometry.textPosition !== undefined && geometry.textPosition !== null && !isXY(geometry.textPosition)) return unsupported('non-xy-text-position')
  for (const key of ['normal', 'extrusionDirection']) {
    const n = geometry[key]
    if (n !== undefined && n !== null && (!Array.isArray(n) || n.length !== 3 || n[0] !== 0 || n[1] !== 0 || n[2] !== 1)) return unsupported('non-xy-orientation')
  }
  const projection = projectDimension(geometry, style)
  if (!projection) return unsupported('unsupported-native-projection')
  const effectiveStyle = { ...resolveDimensionAnnotationStyle(geometry, style), binding: validStyle ? 'style-id' : 'projection-defaults', styleId, styleName: validStyle ? record.name : null, lengthUnits: 'owner-coordinate-units', lengthsAreUnscaled: true }
  return { ...base, status: 'projected', reason: null, measurement: projection.measurement, label: projection.label, effectiveStyle }
}

function nativeGeometry(entity: KJReadonlyObjectRecord, document: KJDocument): Pick<KJDrawingContextEntity, 'geometry' | 'geometryOmittedReason'> {
  const shape = Object.hasOwn(GEOMETRY, entity.type) ? GEOMETRY[entity.type] : undefined
  if (!shape) return { geometry: null, geometryOmittedReason: 'unsupported-type' }
  try {
    // DXF carries an OCS normal for every entity type. Preserve the stored
    // orientation without converting coordinates or assuming a world XY plane.
    const orientedShape: Shape = { ...shape as Record<string, Shape>, normal: point, extrusionDirection: point }
    const budget = new ProjectionBudget()
    const geometry = project(entity.payload, orientedShape, budget) as Record<string, KJDrawingContextValue>
    if (entity.type === 'DIMENSION') {
      const hadCache = Object.hasOwn(geometry, 'measurement')
      geometry.cachedMeasurement = geometry.measurement ?? null
      delete geometry.measurement
      // Renaming the cache and adding the annotation consume the SAME geometry
      // budget. If either does not fit, omit the whole geometry atomically.
      budget.charge((hadCache ? 'cachedMeasurement'.length - 'measurement'.length : '"cachedMeasurement":null'.length + (Object.keys(geometry).length > 1 ? 1 : 0)) + ',"annotation":'.length)
      geometry.annotation = project(dimensionAnnotation(entity, geometry, document), annotationShape, budget)
    }
    return { geometry, geometryOmittedReason: null }
  } catch (error) {
    if (!(error instanceof ProjectionFailure)) throw error
    return { geometry: null, geometryOmittedReason: error.reason }
  }
}

function jsonBytes(value: unknown): number { return encoder.encode(JSON.stringify(value)).byteLength }

function checkIdentity(value: string | null, maxBytes: number): void {
  if (value !== null && (typeof value !== 'string' || value.length > maxBytes)) {
    throw new KJValidationError('Drawing context identity or layer name cannot fit the response budget')
  }
}

/** Read a bounded layout catalog without exposing raw payloads, external resource
 * names or native output preferences. This does not expand/project viewports or
 * authorize edits. Limits cover output bytes, not layout scan time. */
export function createLayoutContext(document: KJDocument, options: KJLayoutContextOptions = {}): KJLayoutContext {
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new KJValidationError('Layout context options must be an object')
  for (const key of Object.keys(options)) if (!['expectedRevision', 'offset', 'limit', 'maxBytes'].includes(key)) throw new KJValidationError('Unknown layout context option')
  const limit = integer(options.limit, 20, 1, 100, 'limit'), maxBytes = integer(options.maxBytes, 16384, 1024, 262144, 'maxBytes')
  const offset = integer(options.offset, 0, 0, Number.MAX_SAFE_INTEGER, 'offset')
  const revision = options.expectedRevision === undefined ? undefined : integer(options.expectedRevision, 0, 0, Number.MAX_SAFE_INTEGER, 'expectedRevision')
  if (offset && revision === undefined) throw new KJValidationError('Layout context continuation requires expectedRevision')
  if (!document || typeof document.snapshot !== 'function') throw new KJValidationError('Layout context requires a KJDocument')
  if (revision !== undefined && revision !== document.revision) throw new KJRevisionConflictError(revision, document.revision)
  const state = { revision: document.revision, documentId: document.id, spaces: document.spaces, header: document.header }
  if (revision !== undefined && revision !== state.revision) throw new KJRevisionConflictError(revision, state.revision)
  checkIdentity(state.documentId, maxBytes)
  const layouts: KJLayoutContextEntry[] = []
  const result = {
    documentId: state.documentId, revision: state.revision, layouts, nextOffset: null as number | null, truncated: false,
    pageSemantics: { physicalUnits: 'millimeter' as const, rotation: 'quarter-turns-counterclockwise' as const, windowCoordinates: 'drawing-units' as const, resourceNamesIncluded: false as const },
    limits: { limit, maxBytes },
  }
  const live = state.spaces.layoutIds.filter(id => document.getObject(id)?.kind === 'layout')
  const fits = (entry?: KJLayoutContextEntry) => jsonBytes({ ...result, layouts: entry ? [...layouts, entry] : layouts, nextOffset: Number.MAX_SAFE_INTEGER, truncated: false }) <= maxBytes
  if (!fits()) throw new KJValidationError('Layout context document identity cannot fit the response budget')
  let cursor = offset
  while (cursor < live.length && layouts.length < limit) {
    const layout = document.getObject(live[cursor]!)!, spaceId = layout.payload.blockRecordId
    if (typeof spaceId !== 'string' || document.getObject(spaceId)?.kind !== 'block-record') throw new KJValidationError('Layout context requires a live owner space')
    for (const value of [layout.id, spaceId]) checkIdentity(value, maxBytes)
    const omitted: ('name' | 'page-settings')[] = []
    let name = layout.name
    if (name !== null && name.length > 512) { name = null; omitted.push('name') }
    let pageSettings: Record<string, number> | null = null
    if (layout.payload.dxfPlotSettings !== undefined) {
      pageSettings = {}
      for (const [key, [, kind]] of Object.entries(PLOT_SETTING_FIELDS)) {
        if (kind === 'string') continue
        const value = layout.payload.dxfPlotSettings[key as keyof typeof layout.payload.dxfPlotSettings]
        if (typeof value === 'number' && Number.isFinite(value)) pageSettings[key] = value
      }
    }
    const entry: KJLayoutContextEntry = { id: layout.id, name, spaceId, model: spaceId === state.spaces.modelSpaceId, active: layout.id === state.spaces.activeLayoutId, tabOrder: typeof layout.payload.tabOrder === 'number' && Number.isFinite(layout.payload.tabOrder) ? layout.payload.tabOrder : null, pageSettings, omitted }
    if (!fits(entry)) {
      if (layouts.length) break
      // A single large row must still advance. Never truncate identity strings.
      if (name !== null) { name = null; omitted.push('name') }
      if (pageSettings !== null) { pageSettings = null; omitted.push('page-settings') }
      const reduced = { ...entry, name, pageSettings }
      if (!fits(reduced)) throw new KJValidationError('Layout identity cannot fit the response budget')
      layouts.push(reduced)
    } else layouts.push(entry)
    cursor++
  }
  result.nextOffset = cursor < live.length ? cursor : null
  result.truncated = result.nextOffset !== null || layouts.some(layout => layout.omitted.length > 0)
  if (document.revision !== state.revision) throw new KJRevisionConflictError(state.revision, document.revision)
  return deepFreeze(result)
}

/**
 * Build a model-neutral, immutable read result for a host's tool wrapper. This
 * reads immutable records at one revision and never executes commands. The output
 * budget does not bound filter scan time. No full drawing snapshot is required.
 * spaceId identifies the owner; stored coordinates may be OCS or block-local.
 * normal/extrusionDirection are retained without world-coordinate conversion.
 * DIMENSION annotation is computed only for supported native local XY geometry;
 * paper/block length units remain unknown, and stored caches are not conclusions.
 * No block expansion, paper-viewport visibility, association evaluation,
 * permission enforcement, or custom payload serialization is performed.
 */
export function createDrawingContext(document: KJDocument, options: KJDrawingContextOptions = {}): KJDrawingContext {
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new KJValidationError('Drawing context options must be an object')
  for (const key of Object.keys(options)) if (!OPTION_KEYS.has(key)) throw new KJValidationError('Unknown drawing context option')
  if (options.includeHidden !== undefined && typeof options.includeHidden !== 'boolean') throw new KJValidationError('Drawing context includeHidden must be boolean')
  const bounds = options.bounds
  if (bounds !== undefined && (!Array.isArray(bounds) || bounds.length !== 4 || [...bounds].some(n => typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 1e12) || bounds[0] > bounds[2] || bounds[1] > bounds[3])) throw new KJValidationError('Drawing context bounds must be ordered finite XY extents within +/-1e12')
  const limit = integer(options.limit, 50, 0, 200, 'limit')
  const maxLayers = integer(options.maxLayers, 50, 0, 100, 'maxLayers')
  const maxBytes = integer(options.maxBytes, 65536, 1024, 262144, 'maxBytes')
  const offset = integer(options.offset, 0, 0, Number.MAX_SAFE_INTEGER, 'offset')
  const layerOffset = integer(options.layerOffset, 0, 0, Number.MAX_SAFE_INTEGER, 'layerOffset')
  const expectedRevision = options.expectedRevision === undefined ? undefined : integer(options.expectedRevision, 0, 0, Number.MAX_SAFE_INTEGER, 'expectedRevision')
  if ((offset > 0 || layerOffset > 0) && expectedRevision === undefined) throw new KJValidationError('Drawing context continuation requires expectedRevision')
  const ids = filterStrings(options.ids, 'ids')
  const types = filterStrings(options.types, 'types', true)
  const layerIds = filterStrings(options.layerIds, 'layerIds')
  if (options.spaceId !== undefined) filterStrings([options.spaceId], 'spaceId')
  if (!document || typeof document.snapshot !== 'function') throw new KJValidationError('Drawing context requires a KJDocument')
  // Only resolve live immutable records needed for this page, never clone the drawing.
  if (expectedRevision !== undefined && document.revision !== expectedRevision) throw new KJRevisionConflictError(expectedRevision, document.revision)
  const state = { revision: document.revision, documentId: document.id, spaces: document.spaces, header: document.header }
  if (expectedRevision !== undefined && state.revision !== expectedRevision) throw new KJRevisionConflictError(expectedRevision, state.revision)
  const spaceId = options.spaceId ?? state.spaces.modelSpaceId
  const space = document.getObject(spaceId)
  if (!space || space.erased || space.kind !== 'block-record') throw new KJValidationError('Drawing context spaceId must identify a live block record')
  for (const value of [state.documentId, state.header.units, spaceId]) checkIdentity(value, maxBytes)
  const result: DrawingContextBuilder = {
    documentId: state.documentId, revision: state.revision, units: state.header.units, spaceId,
    ...(bounds ? { spatialQuery: { bounds: [...bounds] as [number, number, number, number], coordinates: 'owner-xy' as const, mode: 'crossing' as const, unclassifiedIncluded: true as const } } : {}),
    layers: [], entities: [], pageEntityCounts: {}, truncated: false, truncationReasons: [], nextOffset: null, nextLayerOffset: null,
    limits: { limit, maxLayers, maxBytes, maxGeometryBytes: MAX_GEOMETRY_BYTES },
  }
  // Reserve the worst-case completion envelope before admitting any item. This
  // includes UTF-8 escaping, truncation flags and both continuation offsets.
  let usedBytes = jsonBytes({ ...result, truncated: false, truncationReasons: REASONS, nextOffset: Number.MAX_SAFE_INTEGER, nextLayerOffset: Number.MAX_SAFE_INTEGER })
  if (usedBytes > maxBytes) throw new KJValidationError('Drawing context document identity cannot fit the response budget')
  const reasons = new Set<KJDrawingContextTruncationReason>()
  const addReason = (reason: KJDrawingGeometryOmittedReason | null): void => {
    if (reason) reasons.add(reason === 'unsupported-type' || reason === 'unsupported-data' ? 'unsupported-geometry' : reason)
  }
  let matched = 0
  if (limit > 0) for (const id of ids ?? space.payload.entityIds ?? []) {
    const entity = document.getObject(id)
    if (!entity || entity.erased || entity.kind !== 'entity' || entity.ownerId !== spaceId) continue
    const layerId = entity.payload.layerId ?? null
    if (types && !types.has(entity.type) || layerIds && (layerId === null || !layerIds.has(layerId))) continue
    const layer = layerId !== null ? document.getObject(layerId) : undefined
    const visible = entity.payload.visible !== false && layer?.payload.visible !== false && layer?.payload.frozen !== true
    if (!visible && !options.includeHidden) continue
    const spatialMatch = bounds ? classifyEntityInBox(document, entity, bounds) : undefined
    if (spatialMatch === 'outside') continue
    if (matched++ < offset) continue
    if (result.entities.length >= limit) { result.nextOffset = matched - 1; reasons.add('entity-limit'); break }
    for (const value of [entity.id, entity.handle, entity.type, entity.ownerId, layerId]) checkIdentity(value, maxBytes)
    const item: DrawingContextEntityBuilder = { id: entity.id, handle: entity.handle, type: entity.type, ownerId: entity.ownerId, coordinateSpace: 'owner-local', layerId, visible, editable: visible && layer?.payload.locked !== true, ...nativeGeometry(entity, document), ...(spatialMatch ? { spatialMatch } : {}) }
    const nextCounts = Object.fromEntries(Object.entries(result.pageEntityCounts))
    Object.defineProperty(nextCounts, entity.type, { value: (Object.hasOwn(nextCounts, entity.type) ? nextCounts[entity.type]! : 0) + 1, enumerable: true, writable: true, configurable: true })
    const countBytes = jsonBytes(nextCounts) - jsonBytes(result.pageEntityCounts)
    let bytes = jsonBytes(item) + (result.entities.length ? 1 : 0) + countBytes
    if (usedBytes + bytes > maxBytes && item.geometry !== null) {
      item.geometry = null
      item.geometryOmittedReason = 'response-budget'
      bytes = jsonBytes(item) + (result.entities.length ? 1 : 0) + countBytes
    }
    if (usedBytes + bytes > maxBytes) {
      if (!result.entities.length) throw new KJValidationError('Drawing context entity identity cannot fit the response budget')
      result.nextOffset = matched - 1; reasons.add('response-budget'); break
    }
    usedBytes += bytes
    result.entities.push(item)
    result.pageEntityCounts = nextCounts
    addReason(item.geometryOmittedReason)
  }
  let matchedLayers = 0
  if (maxLayers > 0) for (const layer of document.getTable('layers')?.records ?? []) {
    const id = layer.id
    if (!layer || layer.erased || layerIds && !layerIds.has(id)) continue
    if (matchedLayers++ < layerOffset) continue
    if (result.layers.length >= maxLayers) { result.nextLayerOffset = matchedLayers - 1; reasons.add('layer-limit'); break }
    checkIdentity(layer.id, maxBytes)
    checkIdentity(layer.name, maxBytes)
    const visible = layer.payload.visible !== false && layer.payload.frozen !== true
    const item: KJDrawingContextLayer = { id: layer.id, name: layer.name, visible, frozen: layer.payload.frozen === true, locked: layer.payload.locked === true, editable: visible && layer.payload.locked !== true }
    const bytes = jsonBytes(item) + (result.layers.length ? 1 : 0)
    if (usedBytes + bytes > maxBytes) {
      if (!result.entities.length && !result.layers.length) throw new KJValidationError('Drawing context layer identity cannot fit the response budget')
      result.nextLayerOffset = matchedLayers - 1; reasons.add('response-budget'); break
    }
    usedBytes += bytes
    result.layers.push(item)
  }
  result.truncationReasons = REASONS.filter(reason => reasons.has(reason))
  result.truncated = result.truncationReasons.length > 0
  if (document.revision !== state.revision) throw new KJRevisionConflictError(state.revision, document.revision)
  // Freeze the detached graph at runtime; the public types already express
  // recursive readonly values without instantiating ReadonlyDeep<JsonValue>.
  deepFreeze<object>(result)
  return result
}
