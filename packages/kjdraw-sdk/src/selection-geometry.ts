import { arcSweep, multiply3, rotation3, scale3, transformEntityPayload, translation3 } from './geometry/index.js'
import { normalizeSplineDefinition, splinePoint2 } from './geometry/curves.js'
import { projectDimension } from './geometry/annotation.js'
import { attributeHidden, insertAttributes, isAttachedAttribute, visibleAttribute } from './attribute-display.js'
import { layoutCadText } from './geometry/text-layout.js'
import { layoutCanvasMText } from './geometry/canvas-mtext.js'
import { hatchPatternLines } from './geometry/hatch.js'
import { closedHatchSplineConic } from './geometry/hatch-boundary.js'
import { tracePreview } from './geometry/trace-preview.js'
import { multiLeaderPreview } from './geometry/multileader-preview.js'
import type { KJDocument } from './document.js'
import type { KJObjectPayload, KJReadonlyObjectRecord } from './schema.js'

type Point = readonly [number, number]
type Segment = { kind: 'segment' | 'ray' | 'line'; a: Point; b: Point }
type Curve = { kind: 'curve'; center: Point; u: Point; v: Point; start: number; sweep: number }
type Primitive = Segment | Curve | { kind: 'point'; point: Point }
interface Projection { parts: Primitive[]; fills: Point[][][]; complete: boolean }
export type KJBoxSelectionMode = 'window' | 'crossing'
export interface KJSpatialSelectionOptions {
  /** Defaults to the document model space. */
  spaceId?: string
  /** Locked layers remain available to inspection tools when explicitly requested. */
  includeLocked?: boolean
  /** Model-space tolerance. The Canvas adapter supplies a sub-pixel tolerance. */
  tolerance?: number
  /** Optional conservative candidate page supplied by a spatial index. */
  candidates?: ReadonlyArray<KJReadonlyObjectRecord>
}
const TAU = Math.PI * 2
const point = (value: unknown): Point | null => Array.isArray(value) && value.length >= 2 && value.slice(0, 2).every(v => Number.isFinite(Number(v))) ? [Number(value[0]), Number(value[1])] : null
const finite = (value: unknown, fallback = 0): number => value != null && Number.isFinite(Number(value)) ? Number(value) : fallback
const add = (a: Point, b: Point, t = 1): Point => [a[0] + b[0] * t, a[1] + b[1] * t]
const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]]
const cross = (a: Point, b: Point): number => a[0] * b[1] - a[1] * b[0]
const dot = (a: Point, b: Point): number => a[0] * b[0] + a[1] * b[1]
const mod = (a: number): number => (a % TAU + TAU) % TAU
const curveAt = (c: Curve, angle: number): Point => add(add(c.center, c.u, Math.cos(angle)), c.v, Math.sin(angle))
const angleOn = (c: Curve, angle: number): boolean => Math.abs(c.sweep) >= TAU - 1e-10 || mod((angle - c.start) * Math.sign(c.sweep)) <= Math.abs(c.sweep) + 1e-10
const curveExtrema = (c: Curve): Point[] => [c.start, c.start + c.sweep, Math.atan2(c.v[0], c.u[0]), Math.atan2(c.v[0], c.u[0]) + Math.PI, Math.atan2(c.v[1], c.u[1]), Math.atan2(c.v[1], c.u[1]) + Math.PI].filter(a => angleOn(c, a)).map(a => curveAt(c, a))
const toleranceDisplayText = (value: unknown): string => String(value ?? '').replace(/\{\\Fgdt;([a-z])\}/gu, (_, code: string) => ({ j: '⌖', r: '◎', i: '≡', f: '∥', b: '⊥', a: '∠', g: '⌭', c: '▱', e: '○', u: '—', d: '⌒', k: '⌢', h: '↗', t: '⇗', n: '⌀', m: 'Ⓜ', l: 'Ⓛ', s: 'Ⓢ' }[code] ?? code)).replace(/%%v/gu, '|').replace(/\^J/gu, ' ')

function vertex(value: unknown): Point | null { return point((value as { point?: unknown })?.point ?? value) }
function circle(center: Point, radius: number, start = 0, sweep = TAU): Curve {
  return { kind: 'curve', center, u: [radius, 0], v: [0, radius], start, sweep }
}
function polyline(vertices: readonly unknown[], closed: boolean): Primitive[] {
  const result: Primitive[] = []
  for (let i = 0; i < vertices.length - (closed ? 0 : 1); i++) {
    const a = vertex(vertices[i]), b = vertex(vertices[(i + 1) % vertices.length])
    if (!a || !b) continue
    const bulge = finite((vertices[i] as { bulge?: unknown })?.bulge)
    const delta = sub(b, a), length = Math.hypot(...delta)
    if (Math.abs(bulge) < 1e-12 || length < 1e-12) result.push({ kind: 'segment', a, b })
    else {
      const offset = (1 - bulge * bulge) / (4 * bulge)
      const center: Point = [(a[0] + b[0]) / 2 - delta[1] * offset, (a[1] + b[1]) / 2 + delta[0] * offset]
      result.push(circle(center, Math.hypot(...sub(a, center)), Math.atan2(a[1] - center[1], a[0] - center[0]), 4 * Math.atan(bulge)))
    }
  }
  return result
}
function boundarySamples(parts: readonly Primitive[], edgeLoop = false): Point[] {
  const result: Point[] = []
  for (const part of parts) {
    if (part.kind === 'curve') {
      // Match the Canvas hatch path: bulges use at most ten-degree chords;
      // explicit ARC edge loops use 72 steps. Queries against the boundary
      // itself still use analytic curves rather than these fill chords.
      const count = edgeLoop ? 72 : Math.max(8, Math.ceil(Math.abs(part.sweep) / (Math.PI / 18)))
      for (let step = 0; step <= count; step++) result.push(curveAt(part, part.start + part.sweep * step / count))
    } else if (part.kind === 'point') result.push(part.point)
    else result.push(part.a, part.b)
  }
  return result
}
function hatchEdges(edges: readonly unknown[]): Projection {
  const result: Projection = { parts: [], fills: [], complete: true }
  let first: Point | null = null, previous: Point | null = null
  for (const raw of edges) {
    const edge = raw as Record<string, unknown>, center = point(edge?.center), radius = finite(edge?.radius)
    let part: Primitive | null = null
    if(String(edge?.type).toUpperCase()==='SPLINE'){
      const conic=closedHatchSplineConic(edge)
      if(conic)part={kind:'curve',center:[conic.center[0],conic.center[1]],u:[conic.majorAxis[0],conic.majorAxis[1]],v:[-conic.majorAxis[1]*conic.ratio,conic.majorAxis[0]*conic.ratio],start:0,sweep:(conic.counterClockwise?1:-1)*TAU}
    } else if(String(edge?.type).toUpperCase()==='ELLIPSE'){
      const u=point(edge.majorAxis),ratio=finite(edge.ratio),start=finite(edge.startAngle),end=finite(edge.endAngle),counterClockwise=edge.counterClockwise!==false
      if(center&&u&&ratio>0&&ratio<=1){const raw=counterClockwise?end-start:start-end,sweep=(Math.abs(raw)>=TAU-1e-12?TAU:mod(raw)||TAU)*(counterClockwise?1:-1);part={kind:'curve',center,u,v:[-u[1]*ratio,u[0]*ratio],start,sweep}}
    } else if (center && radius > 0) {
      const start = finite(edge.startAngle), end = finite(edge.endAngle), clockwise = edge.clockwise === true || edge.counterClockwise === false
      const delta = clockwise ? start - end : end - start
      const sweep = (delta > 0 ? delta : mod(delta) || TAU) * (clockwise ? -1 : 1)
      if (Number.isFinite(sweep)) part = circle(center, radius, start, sweep)
    } else {
      const a = point(edge?.start), b = point(edge?.end)
      if (a && b) part = { kind: 'segment', a, b }
    }
    if (!part) { result.complete = false; continue }
    const a = part.kind === 'curve' ? curveAt(part, part.start) : part.a
    const b = part.kind === 'curve' ? curveAt(part, part.start + part.sweep) : part.b
    if (previous && Math.hypot(...sub(previous, a)) > 1e-12) result.parts.push({ kind: 'segment', a: previous, b: a })
    result.parts.push(part); if (first === null) first = a; previous = b
  }
  // Canvas closes each edge-loop path, including a last-to-first line when
  // the input endpoints do not meet. Keep that visible closure selectable.
  if (first && previous && Math.hypot(...sub(first, previous)) > 1e-12) result.parts.push({ kind: 'segment', a: previous, b: first })
  return result
}
function textBox(position: Point, text: string, height: number, rotation: number, centered = false): Point[] {
  // Font-independent text extents are approximate; a text entity is selected as a label, never as its insertion point alone.
  const width = Math.max(height * .4, [...text].reduce((sum, char) => sum + (char.charCodeAt(0) > 255 ? 1 : .6), 0) * height)
  const left = centered ? -width / 2 : 0, u: Point = [Math.cos(rotation), Math.sin(rotation)], v: Point = [-u[1], u[0]]
  return [[left, 0], [left + width, 0], [left + width, height], [left, height]].map(p => add(add(position, u, p[0]), v, p[1]))
}

/** Shared selection projection. Curves use analytic extrema/intersections; NURBS and text use their 2D display projection. */
function project(entity: KJReadonlyObjectRecord, document: KJDocument, depth = 0, inheritedMatrix?: readonly number[]): Projection {
  if (entity.type === 'PROXY_ENTITY' && entity.payload.originalType === 'MULTILEADER') {
    const parts = multiLeaderPreview(entity)?.map(part => project(part, document, depth, inheritedMatrix)) ?? []
    return { parts: parts.flatMap(p => p.parts), fills: parts.flatMap(p => p.fills), complete: parts.length > 0 && parts.every(p => p.complete) }
  }
  if (entity.type === 'PROXY_ENTITY') entity = tracePreview(entity) ?? entity
  if (inheritedMatrix && !['INSERT','DIMENSION','TOLERANCE','TEXT','MTEXT','ATTRIB','ATTDEF'].includes(entity.type)) return project({ ...entity, payload: transformEntityPayload(entity.type, structuredClone(entity.payload) as KJObjectPayload, inheritedMatrix) }, document, depth)
  const payload = entity.payload, result: Projection = { parts: [], fills: [], complete: true }
  if (attributeHidden(entity)) return result
  const path = (values: readonly unknown[], closed = false, filled = false) => {
    result.parts.push(...polyline(values, closed))
    if (filled) result.fills.push([values.map(vertex).filter((p): p is Point => p !== null)])
  }
  switch (entity.type) {
    case 'LINE': { const a = point(payload.start), b = point(payload.end); if (a && b) result.parts.push({ kind: 'segment', a, b }); break }
    case 'RAY': case 'XLINE': {
      const a = point(payload.origin), direction = point(payload.direction)
      if (a && direction) result.parts.push({ kind: entity.type === 'RAY' ? 'ray' : 'line', a, b: add(a, direction) }); break
    }
    case 'POINT': { const p = point(payload.position); if (p) result.parts.push({ kind: 'point', point: p }); break }
    case 'CIRCLE': case 'ARC': {
      const center = point(payload.center), radius = finite(payload.radius)
      if (center && radius > 0) result.parts.push(circle(center, radius, entity.type === 'ARC' ? finite(payload.startAngle) : 0, entity.type === 'ARC' ? arcSweep(payload) : TAU)); break
    }
    case 'ELLIPSE': {
      const center = point(payload.center), u = point(payload.majorAxis), ratio = finite(payload.ratio, 1), start = finite(payload.startParameter)
      if (center && u && ratio > 0) result.parts.push({ kind: 'curve', center, u, v: [-u[1] * ratio, u[0] * ratio], start, sweep: mod(finite(payload.endParameter, TAU) - start) || TAU }); break
    }
    case 'LWPOLYLINE': case 'POLYLINE': path(Array.isArray(payload.vertices) ? payload.vertices : [], payload.closed === true); break
    case 'SPLINE': {
      const definition = normalizeSplineDefinition({ degree: finite(payload.degree, 3), controlPoints: (Array.isArray(payload.controlPoints) ? payload.controlPoints : []).map(vertex).filter((p): p is Point => !!p), ...(Array.isArray(payload.knots) ? { knots: payload.knots.map(Number) } : {}), ...(Array.isArray(payload.weights) ? { weights: payload.weights.map(Number) } : {}) })
      const knots = [...new Set(definition.knots.slice(definition.degree, definition.controlPoints.length + 1))], samples: Point[] = []
      for (let i = 1; i < knots.length; i++) for (let step = i === 1 ? 0 : 1; step <= 24; step++) samples.push(splinePoint2(definition, knots[i - 1]! + (knots[i]! - knots[i - 1]!) * step / 24))
      path(samples, payload.closed === true); break
    }
    case 'HATCH': {
      const loops: Point[][] = []
      for (const loop of Array.isArray(payload.boundaryLoops) ? payload.boundaryLoops : []) {
        const vertexLoop = Array.isArray(loop.vertices)
        const boundary: Projection = vertexLoop
          ? { parts: polyline(loop.vertices as unknown[], true), fills: [], complete: true }
          : hatchEdges(Array.isArray(loop.edges) ? loop.edges : [])
        const samples = boundarySamples(boundary.parts, !vertexLoop)
        if (samples.length < 3) { result.complete = false; continue }
        result.parts.push(...boundary.parts); loops.push(samples)
        result.complete = result.complete && boundary.complete
      }
      const pattern = String(payload.patternName ?? 'ANSI31').toUpperCase()
      if (payload.solid === true || ['SOLID', 'ANSI31', 'ANSI37', 'CROSS'].includes(pattern) || Array.isArray(payload.patternLines) || (Array.isArray(payload.rawTags) && payload.rawTags.some(tag => tag.code === 78 && Number(tag.value) > 0))) result.fills.push(loops)
      break
    }
    case 'SOLID': case 'TRACE': case 'WIPEOUT': case 'REVISION_CLOUD': path(Array.isArray(payload.vertices) ? payload.vertices : [], true, true); break
    case 'LEADER': case 'MLEADER': path(Array.isArray(payload.vertices) ? payload.vertices : []); break
    case 'DIMENSION': {
      const annotation = projectDimension(payload, document.getObject(String(payload.styleId ?? ''))?.payload)
      if (!annotation) { result.complete = false; break }
      for (const arc of annotation.arcs) result.parts.push(circle(arc.center, arc.radius, arc.startAngle, arc.endAngle - arc.startAngle))
      for (const [a, b] of annotation.lines) result.parts.push({ kind: 'segment', a, b })
      for (const arrow of annotation.arrows) path(arrow, true, true)
      path(textBox(annotation.label.position, annotation.label.text, annotation.label.height, annotation.label.rotation, true), true, true)
      break
    }
    case 'TOLERANCE': {
      const position = point(payload.position), axis = point(payload.xAxisDirection) ?? [1, 0], style = document.getObject(String(payload.styleId ?? ''))?.payload
      if (position) path(textBox(position, toleranceDisplayText(payload.text), finite(style?.textHeight, 2.5), Math.atan2(axis[1], axis[0]), false), true, true)
      break
    }
    case 'TEXT': case 'MTEXT': case 'ATTDEF': case 'ATTRIB': {
      const style = document.getObject(String(payload.styleId ?? ''))?.payload
      path((entity.type === 'MTEXT' ? layoutCanvasMText(payload, style) : layoutCadText(payload, style)).corners, true, true)
      break
    }
    case 'INSERT': {
      if (depth >= 12) { result.complete = false; break }
      const blockId = String(payload.blockRecordId ?? ''), block = document.getObject(blockId), position = point(payload.position), base = point(block?.payload.basePoint) ?? [0, 0]
      if (!block || !position) { result.complete = false; break }
      const scales = Array.isArray(payload.scale) ? payload.scale : [payload.scale ?? 1, payload.scale ?? 1]
      const localMatrix = multiply3(translation3(position[0], position[1]), multiply3(rotation3(finite(payload.rotation)), multiply3(scale3(finite(scales[0], 1), finite(scales[1], 1)), translation3(-base[0], -base[1]))))
      const matrix = inheritedMatrix ? multiply3(inheritedMatrix, localMatrix) : localMatrix
      for (const child of document.listEntities({ ownerId: blockId })) {
        const layer = document.getObject(String(child.payload.layerId ?? ''))?.payload
        if (isAttachedAttribute(child) || attributeHidden(child) || child.type === 'ATTDEF' && (Number(child.payload.flags ?? 0) & 2) === 0 || child.payload.visible === false || layer?.visible === false || layer?.frozen === true) continue
        try {
          const projection = project(child, document, depth + 1, matrix)
          result.parts.push(...projection.parts); result.fills.push(...projection.fills); result.complete = result.complete && projection.complete
        } catch { result.complete = false }
      }
      for (const attribute of insertAttributes(document, entity)) {
        if (!visibleAttribute(document, attribute)) continue
        try {
          const projection = project(attribute, document, depth + 1, inheritedMatrix)
          result.parts.push(...projection.parts); result.fills.push(...projection.fills); result.complete = result.complete && projection.complete
        } catch { result.complete = false }
      }
      break
    }
    default: result.complete = false
  }
  if (inheritedMatrix && ['DIMENSION','TEXT','MTEXT','ATTRIB','ATTDEF'].includes(entity.type)) {
    const matrix = inheritedMatrix
    const sx = Math.hypot(matrix[0]!, matrix[1]!), sy = Math.hypot(matrix[2]!, matrix[3]!)
    if (!matrix.every(Number.isFinite) || sx === 0 || sy === 0 || Math.abs(matrix[0]! * matrix[3]! - matrix[1]! * matrix[2]!) <= 1e-12 * sx * sy) return { parts: [], fills: [], complete: false }
    const transform = (p: Point): Point => [matrix[0]! * p[0] + matrix[2]! * p[1] + matrix[4]!, matrix[1]! * p[0] + matrix[3]! * p[1] + matrix[5]!]
    const vector = (p: Point): Point => [matrix[0]! * p[0] + matrix[2]! * p[1], matrix[1]! * p[0] + matrix[3]! * p[1]]
    result.parts = result.parts.map(part => part.kind === 'curve' ? { ...part, center: transform(part.center), u: vector(part.u), v: vector(part.v) } : part.kind === 'point' ? { ...part, point: transform(part.point) } : { ...part, a: transform(part.a), b: transform(part.b) })
    result.fills = result.fills.map(loops => loops.map(loop => loop.map(transform)))
  }
  return result
}

function pointOnSegment(p: Point, a: Point, b: Point, epsilon: number): boolean {
  const v = sub(b, a), length2 = dot(v, v), t = length2 > 0 ? Math.min(1, Math.max(0, dot(sub(p, a), v) / length2)) : 0
  return Math.hypot(...sub(p, add(a, v, t))) <= epsilon
}
function lineIntersects(part: Segment, a: Point, b: Point, epsilon: number): boolean {
  const u = sub(part.b, part.a), v = sub(b, a), offset = sub(a, part.a), denominator = cross(u, v), length = Math.hypot(...u), otherLength = Math.hypot(...v)
  // A ray/xline direction encodes orientation, not a finite visible length.
  if (length === 0) return pointOnSegment(part.a, a, b, epsilon)
  if (otherLength <= epsilon) {
    const t = dot(offset, u) / dot(u, u)
    return Math.abs(cross(offset, u)) / length <= epsilon && (part.kind === 'line' || t >= -epsilon / length) && (part.kind !== 'segment' || t <= 1 + epsilon / length)
  }
  if (Math.abs(denominator) <= 1e-12 * length * otherLength) {
    if (Math.abs(cross(offset, u)) / length > epsilon) return false
    const t1 = dot(offset, u) / dot(u, u), t2 = dot(sub(b, part.a), u) / dot(u, u)
    return part.kind === 'line' || Math.max(t1, t2) >= -epsilon / length && (part.kind === 'ray' || Math.min(t1, t2) <= 1 + epsilon / length)
  }
  const t = cross(offset, v) / denominator, s = cross(offset, u) / denominator
  return s >= -epsilon / otherLength && s <= 1 + epsilon / otherLength && (part.kind === 'line' || t >= -epsilon / length) && (part.kind !== 'segment' || t <= 1 + epsilon / length)
}
function intersects(part: Primitive, a: Point, b: Point, epsilon: number): boolean {
  if (part.kind === 'point') return pointOnSegment(part.point, a, b, epsilon)
  if (part.kind !== 'curve') return lineIntersects(part, a, b, epsilon)
  const determinant = cross(part.u, part.v)
  if (Math.abs(determinant) < 1e-20) return false
  const local = (p: Point): Point => { const d = sub(p, part.center); return [cross(d, part.v) / determinant, cross(part.u, d) / determinant] }
  const start = local(a), end = local(b), direction = sub(end, start), aa = dot(direction, direction), bb = 2 * dot(start, direction), cc = dot(start, start) - 1
  const unitTolerance = epsilon / Math.max(1e-12, Math.min(Math.hypot(...part.u), Math.hypot(...part.v)))
  if (aa < 1e-24) return Math.abs(Math.hypot(...start) - 1) <= unitTolerance && angleOn(part, Math.atan2(start[1], start[0]))
  const discriminant = bb * bb - 4 * aa * cc
  if (discriminant < -1e-12 * Math.max(aa, Math.abs(bb * bb), Math.abs(4 * aa * cc))) return false
  const root = Math.sqrt(Math.max(0, discriminant))
  // Quadratic roots parameterize the fence, not the curve: normalize by its world length.
  const parameterTolerance = epsilon / Math.max(1e-12, Math.hypot(...sub(b, a)))
  return [(-bb - root) / (2 * aa), (-bb + root) / (2 * aa)].some(t => t >= -parameterTolerance && t <= 1 + parameterTolerance && angleOn(part, Math.atan2(start[1] + direction[1] * t, start[0] + direction[0] * t)))
}
function insideFills(point: Point, loops: readonly Point[][]): boolean {
  let inside = false
  for (const loop of loops) for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i]!, b = loop[j]!
    if ((a[1] > point[1]) !== (b[1] > point[1]) && point[0] < (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside
  }
  return inside
}
function criticalPoints(part: Primitive): Point[] { return part.kind === 'curve' ? curveExtrema(part) : part.kind === 'point' ? [part.point] : [part.a, part.b] }

type DisplayBounds = readonly [number, number, number, number]
function mergeBounds(a: DisplayBounds | null, b: DisplayBounds): DisplayBounds {
  return a ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : b
}
function transformBounds(bounds: DisplayBounds, matrix: readonly number[]): DisplayBounds {
  let result: DisplayBounds | null = null
  for (const p of [[bounds[0], bounds[1]], [bounds[2], bounds[1]], [bounds[2], bounds[3]], [bounds[0], bounds[3]]] as const) {
    const x = matrix[0]! * p[0] + matrix[2]! * p[1] + matrix[4]!, y = matrix[1]! * p[0] + matrix[3]! * p[1] + matrix[5]!
    result = mergeBounds(result, [x, y, x, y])
  }
  return result!
}

/** Conservative displayed XY bounds for viewport indexes. Null keeps an
 * unbounded or incompletely projected entity in every candidate page. */
export function displayedEntityBounds(document: KJDocument, entity: KJReadonlyObjectRecord, cache = new WeakMap<object, DisplayBounds | null>(), depth = 0): DisplayBounds | null {
  if (cache.has(entity as object)) return cache.get(entity as object) ?? null
  try {
    if (entity.type === 'INSERT') {
      if (depth >= 12) return null
      const payload = entity.payload, block = document.getObject(String(payload.blockRecordId ?? '')), position = point(payload.position)
      if (!block || !position) return null
      let blockBounds = cache.get(block as object) ?? null
      if (!cache.has(block as object)) {
        let complete = true
        for (const child of document.listEntities({ ownerId: block.id })) {
          const layer = document.getObject(String(child.payload.layerId ?? ''))?.payload
          if (isAttachedAttribute(child) || attributeHidden(child) || child.type === 'ATTDEF' && (Number(child.payload.flags ?? 0) & 2) === 0 || child.payload.visible === false || layer?.visible === false || layer?.frozen === true) continue
          const childBounds = displayedEntityBounds(document, child, cache, depth + 1)
          if (!childBounds) { complete = false; break }
          blockBounds = mergeBounds(blockBounds, childBounds)
        }
        if (!complete) blockBounds = null
        cache.set(block as object, blockBounds)
      }
      const base = point(block.payload.basePoint) ?? [0, 0], scales = Array.isArray(payload.scale) ? payload.scale : [payload.scale ?? 1, payload.scale ?? 1]
      const matrix = multiply3(translation3(position[0], position[1]), multiply3(rotation3(finite(payload.rotation)), multiply3(scale3(finite(scales[0], 1), finite(scales[1], 1)), translation3(-base[0], -base[1]))))
      if (!blockBounds) { cache.set(entity as object, null); return null }
      let result: DisplayBounds | null = transformBounds(blockBounds, matrix)
      for (const attribute of insertAttributes(document, entity)) {
        if (!visibleAttribute(document, attribute)) continue
        const attributeBounds = displayedEntityBounds(document, attribute, cache, depth + 1)
        if (!attributeBounds) { result = null; break }
        result = mergeBounds(result, attributeBounds)
      }
      cache.set(entity as object, result)
      return result
    }
    const projection = project(entity, document)
    if (!projection.complete || projection.parts.some(part => part.kind === 'ray' || part.kind === 'line')) return null
    const points = projection.parts.flatMap(criticalPoints)
    for (const regions of projection.fills) for (const loop of regions) points.push(...loop)
    if (!points.length) return null
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    for (const point of points) {
      minX = Math.min(minX, point[0]); minY = Math.min(minY, point[1])
      maxX = Math.max(maxX, point[0]); maxY = Math.max(maxY, point[1])
    }
    const result: DisplayBounds = [minX, minY, maxX, maxY]
    cache.set(entity as object, result)
    return result
  } catch { return null }
}

/** Horizontal-ray parity on circular arcs split at Y extrema. No chord sampling. */
function insideCurvedLoops(p: Point, loops: readonly Primitive[][]): boolean {
  let inside = false
  const startOf = (part: Primitive): Point => part.kind === 'curve' ? curveAt(part, part.start) : part.kind === 'point' ? part.point : part.a
  for (const parts of loops) for (let index = 0; index < parts.length; index++) {
    const part = parts[index]!, end = startOf(parts[(index + 1) % parts.length]!)
    if (part.kind === 'point') continue
    if (part.kind !== 'curve') {
      const a = part.a
      if ((a[1] > p[1]) !== (end[1] > p[1]) && p[0] < a[0] + (end[0] - a[0]) * (p[1] - a[1]) / (end[1] - a[1])) inside = !inside
      continue
    }
    const circular=Math.abs(part.u[1])<=1e-12&&Math.abs(part.v[0])<=1e-12&&Math.abs(Math.abs(part.u[0])-Math.abs(part.v[1]))<=1e-12*Math.max(1,Math.abs(part.u[0]),Math.abs(part.v[1]))
    if(!circular&&Math.abs(part.sweep)>=TAU-1e-10){
      const dy=p[1]-part.center[1],radius=Math.hypot(part.u[1],part.v[1])
      if(radius>0&&Math.abs(dy)<radius-1e-12){
        const phase=Math.atan2(part.v[1],part.u[1]),offset=Math.acos(dy/radius)
        for(const angle of [phase-offset,phase+offset])if(curveAt(part,angle)[0]>p[0])inside=!inside
      }
      continue
    }
    const cuts = [0, 1], sweep = Math.abs(part.sweep)
    for (const angle of [Math.PI / 2, 3 * Math.PI / 2]) {
      const t = mod((angle - part.start) * Math.sign(part.sweep)) / sweep
      if (t > 0 && t < 1) cuts.push(t)
    }
    cuts.sort((a, b) => a - b)
    for (let i = 1; i < cuts.length; i++) {
      const lo = cuts[i - 1]!, hi = cuts[i]!
      const a = curveAt(part, part.start + part.sweep * lo), b = hi === 1 ? end : curveAt(part, part.start + part.sweep * hi)
      if ((a[1] > p[1]) === (b[1] > p[1])) continue
      const radius = part.u[0], dy = p[1] - part.center[1]
      const side = Math.cos(part.start + part.sweep * (lo + hi) / 2) >= 0 ? 1 : -1
      const x = part.center[0] + side * Math.sqrt(Math.max(0, (radius - dy) * (radius + dy)))
      if (p[0] < x) inside = !inside
    }
  }
  return inside
}

/** Conservative owner-XY query classification. Unknown geometry must remain visible to inspection callers. */
export function classifyEntityInBox(document: KJDocument, entity: KJReadonlyObjectRecord, bounds: readonly [number, number, number, number]): 'intersects' | 'outside' | 'unclassified' {
  if (!Array.isArray(bounds) || bounds.length !== 4 || [...bounds].some(n => typeof n !== 'number' || !Number.isFinite(n)) || bounds[0] > bounds[2] || bounds[1] > bounds[3]) throw new TypeError('Query bounds must be finite ordered XY extents')
  if (!['LINE', 'RAY', 'XLINE', 'POINT', 'CIRCLE', 'ARC', 'LWPOLYLINE', 'POLYLINE', 'HATCH', 'DIMENSION'].includes(entity.type) && !tracePreview(entity)) return 'unclassified'
  for (const normal of [entity.payload.normal, entity.payload.extrusionDirection]) {
    if (normal !== undefined && (!Array.isArray(normal) || normal[0] !== 0 || normal[1] !== 0 || normal[2] !== 1)) return 'unclassified'
  }
  if (Array.isArray(entity.payload.vertices) && entity.payload.vertices.length > 4096) return 'unclassified'
  const hatchLoops: Primitive[][] = []
  if (entity.type === 'HATCH') {
    const loops = entity.payload.boundaryLoops
    if (!Array.isArray(loops) || !loops.length || loops.length > 128) return 'unclassified'
    let edges = 0
    for (const loop of loops) {
      if (!loop || typeof loop !== 'object') return 'unclassified'
      if (Array.isArray(loop.vertices)) {
        edges += loop.vertices.length
        if (edges > 4096) return 'unclassified'
        if (loop.vertices.length < 2 || loop.vertices.some((v: unknown) => !vertex(v) || ((v as { bulge?: unknown })?.bulge !== undefined && !Number.isFinite((v as { bulge: number }).bulge)))) return 'unclassified'
        const parts = polyline(loop.vertices, true)
        if (loop.vertices.length < 3 && !parts.some(part => part.kind === 'curve')) return 'unclassified'
        hatchLoops.push(parts)
      } else if (Array.isArray(loop.edges)) {
        edges += loop.edges.length
        if (edges > 4096) return 'unclassified'
        if (!loop.edges.length || loop.edges.some((e: Record<string, unknown>) => !e || (e.type === 'LINE' ? !point(e.start) || !point(e.end) : e.type === 'ARC' ? !point(e.center) || typeof e.radius !== 'number' || e.radius <= 0 || !Number.isFinite(e.radius) || !Number.isFinite(e.startAngle) || !Number.isFinite(e.endAngle) : e.type === 'SPLINE' ? !closedHatchSplineConic(e) : e.type !== 'ELLIPSE' || !point(e.center) || !point(e.majorAxis) || typeof e.ratio !== 'number' || e.ratio <= 0 || e.ratio > 1 || !Number.isFinite(e.startAngle) || !Number.isFinite(e.endAngle) || Math.abs(Number(e.endAngle)-Number(e.startAngle))<TAU-1e-10))) return 'unclassified'
        const boundary = hatchEdges(loop.edges)
        if (!boundary.complete) return 'unclassified'
        hatchLoops.push(boundary.parts)
      } else return 'unclassified'
      if (edges > 4096) return 'unclassified'
    }
    // Query the fill's geometric region, not individual dash/point pixels.
    if (hatchLoops.some(parts => parts.some(part => part.kind === 'curve' && (!Number.isFinite(part.sweep) || Math.abs(part.sweep) > TAU + 1e-10 || !Number.isFinite(part.u[0]))))) return 'unclassified'
    // Keep unsupported patterns and noncircular boundaries explicitly uncertain.
    if (entity.payload.solid !== true && String(entity.payload.patternName).toUpperCase() !== 'SOLID') {
      try { hatchPatternLines(entity.payload) } catch { return 'unclassified' }
    }
  }
  const [minX, minY, maxX, maxY] = bounds, tolerance = 1e-8
  const corners: Point[] = [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]]
  const inside = (p: Point) => p[0] >= minX - tolerance && p[0] <= maxX + tolerance && p[1] >= minY - tolerance && p[1] <= maxY + tolerance
  try {
    const projection: Projection = hatchLoops.length ? { parts: hatchLoops.flat(), fills: [], complete: true } : project(entity, document)
    if (!projection.complete || !projection.parts.length) return 'unclassified'
    const touchesBoundary = projection.parts.some(part => criticalPoints(part).some(inside) || corners.some((corner, i) => intersects(part, corner, corners[(i + 1) % 4]!, tolerance)))
    const insideFill = hatchLoops.length ? corners.some(corner => insideCurvedLoops(corner, hatchLoops)) : projection.fills.some(loops => corners.some(corner => insideFills(corner, loops)))
    return touchesBoundary || insideFill ? 'intersects' : 'outside'
  } catch { return 'unclassified' }
}

/** Picking follows displayed label/curve extents, including approximate font metrics.
 * Unlike exact spatial query classification this does not claim CAD text outlines. */
export function hitTestDisplayedEntity(document: KJDocument, entity: KJReadonlyObjectRecord, at: Point, tolerance: number): boolean {
  const corners: Point[] = [[at[0]-tolerance,at[1]-tolerance],[at[0]+tolerance,at[1]-tolerance],[at[0]+tolerance,at[1]+tolerance],[at[0]-tolerance,at[1]+tolerance]]
  const inside = (p: Point) => Math.abs(p[0]-at[0])<=tolerance && Math.abs(p[1]-at[1])<=tolerance
  try {
    const projection=project(entity,document)
    return projection.parts.some(part=>criticalPoints(part).some(inside)||corners.some((corner,i)=>intersects(part,corner,corners[(i+1)%4]!,1e-10))) || projection.fills.some(loops=>insideFills(at,loops))
  } catch { return false }
}

/** One shared visibility/locking rule for picking, region queries and editable grips. */
export function isEntitySelectable(document: KJDocument, entity: KJReadonlyObjectRecord, options: KJSpatialSelectionOptions = {}): boolean {
  if (isAttachedAttribute(entity) || attributeHidden(entity)) return false
  if (entity.kind !== 'entity' || entity.erased || entity.ownerId !== (options.spaceId ?? document.spaces.modelSpaceId) || entity.payload.visible === false) return false
  const layer = document.getObject(String(entity.payload.layerId ?? ''))?.payload
  return layer?.visible !== false && layer?.frozen !== true && (options.includeLocked === true || layer?.locked !== true)
}
function epsilon(options: KJSpatialSelectionOptions): number {
  const value = options.tolerance ?? 1e-8
  if (!Number.isFinite(value) || value < 0) throw new TypeError('Selection tolerance must be finite and non-negative')
  return value
}
function checkedPoint(value: Point): Point {
  const p = point(value)
  if (!p) throw new TypeError('Selection coordinates must be finite XY points')
  return p
}
/** Select complete geometry (window) or geometry touching the box (crossing), in model coordinates. Does not mutate selection/history. */
export function selectEntitiesInBox(document: KJDocument, first: Point, second: Point, mode: KJBoxSelectionMode = 'window', options: KJSpatialSelectionOptions = {}): readonly string[] {
  options = { ...options, spaceId: options.spaceId ?? document.spaces.modelSpaceId }
  if (mode !== 'window' && mode !== 'crossing') throw new TypeError('Selection mode must be window or crossing')
  const a = checkedPoint(first), b = checkedPoint(second), tolerance = epsilon(options)
  const minX = Math.min(a[0], b[0]), maxX = Math.max(a[0], b[0]), minY = Math.min(a[1], b[1]), maxY = Math.max(a[1], b[1])
  const corners: Point[] = [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]]
  const inside = (p: Point) => p[0] >= minX - tolerance && p[0] <= maxX + tolerance && p[1] >= minY - tolerance && p[1] <= maxY + tolerance
  return Object.freeze((options.candidates ?? document.listEntities({ ownerId: options.spaceId ?? document.spaces.modelSpaceId })).filter(entity => {
    if (!isEntitySelectable(document, entity, options)) return false
    try {
      const projection = project(entity, document)
      if (!projection.parts.length) return false
      if (mode === 'window') return projection.complete && projection.parts.every(part => part.kind !== 'ray' && part.kind !== 'line' && criticalPoints(part).every(inside))
      return projection.parts.some(part => criticalPoints(part).some(inside) || corners.some((corner, i) => intersects(part, corner, corners[(i + 1) % 4]!, tolerance))) || projection.fills.some(loops => corners.some(corner => insideFills(corner, loops)))
    } catch { return false }
  }).map(entity => entity.id))
}
/** Select geometry intersecting an open fence polyline. This is not a polygon/window query. */
export function selectEntitiesByFence(document: KJDocument, vertices: readonly Point[], options: KJSpatialSelectionOptions = {}): readonly string[] {
  options = { ...options, spaceId: options.spaceId ?? document.spaces.modelSpaceId }
  if (vertices.length < 2) throw new TypeError('Selection fence requires at least two points')
  const fence = vertices.map(checkedPoint), tolerance = epsilon(options)
  return Object.freeze((options.candidates ?? document.listEntities({ ownerId: options.spaceId ?? document.spaces.modelSpaceId })).filter(entity => {
    if (!isEntitySelectable(document, entity, options)) return false
    try {
      const projection = project(entity, document)
      return projection.parts.some(part => fence.slice(1).some((end, i) => intersects(part, fence[i]!, end, tolerance))) || projection.fills.some(loops => fence.some(p => insideFills(p, loops)))
    } catch { return false }
  }).map(entity => entity.id))
}
