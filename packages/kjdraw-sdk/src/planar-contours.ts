import { slabTipOrder } from './geometry/network-slab-tips.js'
import { joinAuditedSlabs } from './geometry/network-join.js'
import {
  arrangementSpanLimit, constructBoundary, constructRegion, constructSequence, constructNetwork, constructAuditedNetwork, constructSlabNetwork, fillNetwork,
  type KJNetworkOperand, type KJNetworkRegionRequest, type KJAlgebraicNetworkRegion,
  type KJAlgebraicCircle, type KJNetworkSource, type KJAlgebraicNetwork, type KJAlgebraicBoundary,
  type KJAlgebraicRegion, type KJAlgebraicRegionRequest, type KJRegionOperand, type KJRegionOperation, type KJRegionFillRule,
  type KJAlgebraicSequence, type KJAlgebraicSequenceRequest,
} from './geometry/algebraic-boundary.js'
export type {
  KJNetworkOperand, KJNetworkRegionRequest, KJAlgebraicNetworkRegion,
  KJAlgebraicCircle, KJRegionSource, KJNetworkSource, KJNetworkUse, KJNetworkContactAudit, KJNetworkArc, KJArcEndpointBounds,
  KJAlgebraicNetwork, KJNetworkCurve, KJAlgebraicBoundary, KJAlgebraicEdge, KJAlgebraicPoint, KJRegionFillRule, KJRegionOperation,
  KJRegionOperand, KJAlgebraicRegion, KJAlgebraicRegionRequest, KJRegionStep,
  KJAlgebraicSequence, KJAlgebraicSequenceRequest,
} from './geometry/algebraic-boundary.js'
import { arcRadians, resolveArcDegrees } from './geometry/arc-angle-units.js'
import { dyadic, checkExactBoolean, type KJPlanarBooleanCertificate } from './geometry/planar-certificate.js'
export type { KJPlanarBooleanCertificate } from './geometry/planar-certificate.js'
import { KJRevisionConflictError, KJValidationError } from './errors.js'
import { createCommandEditScope } from './edit-policy.js'
import { clone, deepFreeze, stableHash } from './utils.js'
import { KJ_CONTOUR_WASM_ABI, runContourWasm, type KJContourBackendOptions } from './geometry/contour-wasm.js'
import { checkDiskBoolean } from './geometry/disk-validation.js'
import { exactLinearFrames, linearFrameTrials, roundLinearBoundary, type KJPlanarApproximation } from './geometry/rounding.js'
import { checkFrameCoverage } from './geometry/rounding-coverage.js'
import { checkRoundingReplay } from './geometry/rounding-replay.js'
import { checkFrameDXF, checkWorldDXF } from './geometry/rounding-dxf.js'
import { checkRoundingKJD, parseRoundingJSON } from './geometry/rounding-json.js'
export type { KJPlanarApproximation, KJPlanarRationalBound } from './geometry/rounding.js'
import type { KJDocument } from './document.js'
import type { KJCommandEnvelopeContext } from './commands.js'
import type { KJObjectPayload, KJReadonlyObjectRecord } from './schema.js'

export type { KJContourBackendOptions } from './geometry/contour-wasm.js'
export type KJPlanarContourOperation = 'offset' | 'union' | 'intersection' | 'difference'

export interface KJPlanarContourVertex {
  readonly point: readonly [number, number, number]
  /** Native DXF bulge. Exact Boolean constructions can retain major arcs. Other paths may split them. */
  readonly bulge?: number
}

export interface KJPlanarContour {
  readonly closed: true
  readonly vertices: readonly KJPlanarContourVertex[]
}

export interface KJPlanarContourRequest {
  readonly operation: KJPlanarContourOperation
  /** Offset: CCW exterior rings and CW holes. Boolean: exactly two simple regions. */
  readonly contours: readonly KJPlanarContour[]
  /** Signed drawing-unit distance. Positive expands the filled region; negative erodes it. */
  readonly distance?: number
  /** Absolute drawing-unit tolerance; defaults to 1e-7. */
  readonly tolerance?: number
}

export interface KJPlanarContourResult extends KJPlanarContour {
  readonly area: number
  readonly hole: boolean
}

export interface KJPlanarContourReceipt {
  readonly schema: 'kjdraw.planar-contours.v1'
  readonly backend: 'cavalier-contours-wasm'
  readonly abi: string
  readonly operation: KJPlanarContourOperation
  /** Total caller-requested absolute boundary tolerance, including source conversion. */
  readonly tolerance: number
  /** Conservative boundary error from converting source CIRCLE entities to native arcs. */
  readonly sourceBoundaryError: number
  /** Remaining absolute tolerance passed to the native kernel. */
  readonly backendTolerance: number
  /** Stable change-detection hashes, not signatures or publisher authentication. */
  readonly inputDigest: string
  readonly geometryDigest: string
  readonly resultCount: number
  /** Independent checks are scoped to the listed properties of supported disk operations. */
  readonly validation?: {
    readonly status: 'unverified' | 'verified_checked'
    /** Largest sampled boundary distance in drawing units. */
    readonly maxObservedError?: number
    readonly escalationLevel: 2 | 3 | 4
    readonly maxTranslationError: number
    readonly checksPassed: readonly string[]
    readonly omitted: readonly string[]
  }
}

export interface KJPlanarContourGeometry {
  readonly contours: readonly KJPlanarContourResult[]
  readonly area: number
  readonly receipt: KJPlanarContourReceipt
}

export interface KJPlanarContourEditRequest {
  readonly operation: KJPlanarContourOperation
  readonly ids: readonly string[]
  readonly units: string
  readonly expectedRevision: number
  readonly distance?: number
  readonly tolerance?: number
  /** Bind a commit to a previously reviewed geometry receipt. */
  readonly expectedGeometryDigest?: string
}

export interface KJPlanarContourPreview extends KJPlanarContourGeometry {
  readonly sourceIds: readonly string[]
  readonly sourceDigest: string
  readonly units: string
  readonly revisionBefore: number
}

export interface KJPlanarContourEditResult extends KJPlanarContourPreview {
  readonly resultIds: readonly string[]
  readonly revisionAfter: number
}

/** Per-call resource budget for an arrangement of directed curves. */
export interface KJNetworkOptions extends KJContourBackendOptions {
  /** Initial source spans before splitting. Full circles count twice.
   * Integer 1 through 1048576. Default 131072. Shared by all blocks.
   * This does not increase the output or contact search budgets. */
  readonly maxInputSpans?: number
  /** Maximum directed source intervals in the network, counting repeated
   * and reversed uses separately. Integer 1 through 1048576. Default 131072.
   * Increasing this can substantially increase memory use. The input
   * limit, angular precision and contact search budgets are unchanged. */
  readonly maxSubdivisions?: number
  /** Compact mode spends twice the fractional bits internally
   * to choose a tighter rational within the same output budget. Default dyadic. */
  readonly angularWitness?: 'dyadic' | 'compact'
  /** Default support protects even unused ARC extensions. Occupied protects
   * the input spans and their contacts throughout endpoint motion. */
  readonly angularContacts?: 'support' | 'occupied'
  /** Alternative decision paths after batch and local repair in occupied
   * compact mode. Positive safe integer, or 'all' for a potentially
   * exponential search. Default scales with input size, at most 64.
   * Exhausting this budget with a pending branch reports
   * precision_exhausted with contactSearch set to 'truncated' unless
   * the optional ranked recovery succeeds. */
  readonly maxContactBranches?: number | 'all'
  /** 'ranked' tries joint placement for compact occupied contacts.
   * 'adjacent' retries neighbouring dyadic sites under support policy.
   * 'grid' also tries all ordered dyadic sites within the chord budget
   * at the cap, in a separate audited trial. Disabled by default. */
  readonly contactRecovery?: 'ranked' | 'adjacent' | 'grid'
  /** Maximum output fractional bits per non-exact ARC endpoint. Starts at 96,
   * doubling only for ambiguous comparisons. Default 6144. Exhaustion
   * refuses the network with precision_exhausted. */
  readonly maxAngularBits?: 96 | 192 | 384 | 768 | 1536 | 3072 | 6144 | 12288 | 24576
}

export interface KJPlanarContourApplyOptions extends KJContourBackendOptions {
  readonly author?: unknown
  /** Host-supplied provenance only; it cannot replace the operation or geometry receipt. */
  readonly commandEnvelope?: KJCommandEnvelopeContext | null
}

const OPERATIONS = ['offset', 'union', 'intersection', 'difference'] as const
const MAX_CONTOURS = 64
const MAX_VERTICES = 4096
// A network line uses ten JSON nodes (two XYZ tuples, a bulge and
// the record). Allow ring containers, operand metadata and up to 1,024
// expression steps too. Keep the ordinary rounded request guard separate.
const ARRANGEMENT_NODES = 12 * arrangementSpanLimit + 8192
const MAX_RESULT_CONTOURS = 256
const MAX_RESULT_VERTICES = 32768
const MAX_COORDINATE = 1e9
const STYLE_KEYS = ['layerId', 'color', 'trueColor', 'linetypeId', 'linetypeName', 'linetypeScale', 'lineweight', 'transparency', 'visible'] as const

function plainData(value: unknown, nodeLimit = 100000): void {
  let nodes = 0
  const visit = (entry: unknown, depth: number): void => {
    if (++nodes > nodeLimit && nodeLimit>=ARRANGEMENT_NODES) algebraicLimit('Arrangement data traversal budget')
    if (nodes > nodeLimit || depth > 12) throw new KJValidationError('Contour input exceeds the data traversal budget')
    if (entry === null || typeof entry === 'string' || typeof entry === 'boolean' || (typeof entry === 'number' && Number.isFinite(entry))) return
    if (!entry || typeof entry !== 'object') throw new KJValidationError('Contours require finite JSON data')
    const array = Array.isArray(entry)
    if (array ? Object.getPrototypeOf(entry) !== Array.prototype : ![Object.prototype, null].includes(Object.getPrototypeOf(entry))) throw new KJValidationError('Contours require plain objects and arrays')
    for (const key of Reflect.ownKeys(entry)) {
      if (array && key === 'length') continue
      const descriptor = Object.getOwnPropertyDescriptor(entry, key)!
      if (typeof key !== 'string' || ['__proto__', 'constructor', 'prototype'].includes(key) || !('value' in descriptor) || !descriptor.enumerable) throw new KJValidationError('Contours reject accessors, symbols and hidden fields')
      if (array && (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= (entry as unknown[]).length)) throw new KJValidationError('Contour arrays reject custom properties')
      visit(descriptor.value, depth + 1)
    }
    if (array) for (let index = 0; index < (entry as unknown[]).length; index++) if (!Object.hasOwn(entry, index)) throw new KJValidationError('Contour arrays must be dense')
  }
  visit(value, 0)
}

function keys(value: unknown, allowed: readonly string[], label: string): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !allowed.includes(key))) throw new KJValidationError(`${label} contains unsupported fields or is not an object`)
}

function finite(value: unknown, label: string, bound = MAX_COORDINATE): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > bound) throw new KJValidationError(`${label} must be finite and within +/-${bound}`)
  return Object.is(value, -0) ? 0 : value
}

function operation(value: unknown): KJPlanarContourOperation {
  if (!OPERATIONS.includes(value as KJPlanarContourOperation)) throw new KJValidationError('Contour operation must be offset, union, intersection or difference')
  return value as KJPlanarContourOperation
}

function tolerance(value: unknown): number {
  const result = value === undefined ? 1e-7 : finite(value, 'Contour tolerance', 1e-2)
  if (result < 1e-9) throw new KJValidationError('Contour tolerance must be between 1e-9 and 1e-2 drawing units')
  return result
}

// Round a positive budget outwards/inwards by one binary64 step. This prevents
// subtraction rounding from granting more total tolerance than the caller gave.
function adjacentPositive(value: number, upwards: boolean): number {
  if (value === 0) return upwards ? Number.MIN_VALUE : 0
  const bytes = new DataView(new ArrayBuffer(8))
  bytes.setFloat64(0, value)
  bytes.setBigUint64(0, bytes.getBigUint64(0) + (upwards ? 1n : -1n))
  return bytes.getFloat64(0)
}

// Knuth TwoSum: the residual recovers the exact rounding error of a + b.
// Subtracting the source center from the rounded endpoint can lose this error
// again when a small center is combined with a much larger radius.
function additionResidual(a: number, b: number, sum: number): number {
  const roundedB = sum - a, roundedA = sum - roundedB
  return (a - roundedA) + (b - roundedB)
}

function normalizeVertices(value: unknown, maximum = MAX_VERTICES): KJPlanarContourVertex[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > maximum) throw new KJValidationError(`A contour requires between 2 and ${maximum} vertices`)
  return value.map((entry, index) => {
    keys(entry, ['point', 'bulge'], `Contour vertex ${index}`)
    const point = entry.point
    if (!Array.isArray(point) || point.length !== 3 || point[2] !== 0) throw new KJValidationError('Contours require XY points [x, y, 0]')
    const bulge = entry.bulge === undefined ? 0 : finite(entry.bulge, 'Contour bulge', 1e6)
    return { point: [finite(point[0], 'Contour x'), finite(point[1], 'Contour y'), 0], bulge }
  })
}

function normalizeRequest(input: KJPlanarContourRequest, algebraic=false): { operation: KJPlanarContourOperation; contours: KJPlanarContour[]; distance?: number; tolerance: number } {
  plainData(input,algebraic ? ARRANGEMENT_NODES : undefined)
  const maximum=algebraic ? arrangementSpanLimit : MAX_VERTICES
  keys(input, ['operation', 'contours', 'distance', 'tolerance'], 'Contour request')
  const op = operation(input.operation), tol = tolerance(input.tolerance)
  if (!Array.isArray(input.contours) || !input.contours.length || input.contours.length > MAX_CONTOURS || (op !== 'offset' && input.contours.length !== 2)) throw new KJValidationError('Offset requires 1-64 contours; boolean operations require exactly two simple closed contours')
  const contours = input.contours.map((entry: unknown) => {
    keys(entry, ['closed', 'vertices'], 'Contour')
    if (entry.closed !== true) throw new KJValidationError('Contours must be explicitly closed')
    if (algebraic && Array.isArray(entry.vertices) && entry.vertices.length>maximum)
      algebraicLimit('Arrangement exceeds '+maximum+' input vertices')
    return { closed: true as const, vertices: normalizeVertices(entry.vertices,maximum) }
  })
  if (contours.reduce((count, contour) => count + contour.vertices.length, 0) > maximum) {
    if (algebraic) algebraicLimit('Arrangement exceeds '+maximum+' input vertices')
    throw new KJValidationError('Contour request exceeds 4096 total vertices')
  }
  if (op !== 'offset' && input.distance !== undefined) throw new KJValidationError('Boolean contour operations do not accept a distance')
  const distance = op === 'offset' ? finite(input.distance, 'Contour offset distance') : undefined
  if (distance === 0) throw new KJValidationError('Contour offset distance must be nonzero')
  return { operation: op, contours, ...(distance === undefined ? {} : { distance }), tolerance: tol }
}

// Categorize synchronous request validation only. Backend and revision
// failures carry their own diagnostics and must not be reported as bad input.
function algebraicInput<T>(parse: () => T): T {
  try {
    return parse()
  } catch (error) {
    if (!(error instanceof KJValidationError) || error.details !== null) throw error
    throw new KJValidationError(error.message, {status:'refused', code:'invalid_input', reason:error.message})
  }
}

function algebraicLimit(reason: string): never {
  throw new KJValidationError(reason, {status:'refused', code:'unsupported_geometry', reason})
}

/** Construct a JSON-safe algebraic boundary for two simple line/arc rings.
 * Uses exact binary64 inputs, without snapping to the requested tolerance.
 * Up to 131072 spans including subdivisions and repetitions. Requires
 * a WASM asset supporting unrounded events. Does not emit DXF. */
export async function computeAlgebraicBoolean(input: KJPlanarContourRequest, options: KJContourBackendOptions = {}): Promise<KJAlgebraicBoundary> {
  return constructBoundary(algebraicInput(() => normalizeRequest(input,true)),options)
}

export interface KJPlanarApproximationOptions extends KJContourBackendOptions {
  /** Default cumulative sums L1 over distinct graph vertices. Explicit boundary
   * caps the largest L1 instead, so the sum may exceed the requested tolerance. */
  readonly budget?: 'cumulative' | 'boundary'
}

/** Opt-in world-coordinate approximation for two simple straight rings.
 * Rebuild the unrounded WASM event graph directly from the source. Never
 * used by computePlanarContours, document edits or exact certification. */
export async function computePlanarContourApproximation(input: KJPlanarContourRequest,
  options: KJPlanarApproximationOptions = {}): Promise<KJPlanarApproximation> {
  return checkedApproximation(input,options)
}

function approximationOptions(options: KJPlanarApproximationOptions) {
  keys(options, ['budget', 'wasmBytes', 'wasmUrl'], 'Approximation options')
  const descriptor = Object.getOwnPropertyDescriptor(options,'budget')
  if ('budget' in options && (!descriptor?.enumerable || !('value' in descriptor)))
    throw new KJValidationError('Expected an explicit data property for the approximation budget')
  const { budget = 'cumulative', ...backend } = options
  if (budget !== 'cumulative' && budget !== 'boundary') throw new KJValidationError('Unknown approximation budget')
  return {budget,...backend} as const
}

async function checkedApproximation(input: KJPlanarContourRequest, options: KJPlanarApproximationOptions,
  reopened?: readonly KJPlanarContour[]): Promise<KJPlanarApproximation> {
  const request = normalizeRequest(input)
  const {budget,...backend} = approximationOptions(options)
  if (request.operation === 'offset' || request.contours.some(c => c.vertices.some(v => v.bulge)))
    return { status: 'refused', reason: 'straight-boolean-required' }
  if (request.contours.reduce((count, c) => count + c.vertices.length, 0) > 64)
    return { status: 'refused', reason: 'input-budget' }
  const graph = await constructBoundary(request, backend)
  let result = roundLinearBoundary(graph, request.tolerance, budget)
  if (result.status === 'refused') return result
  // Select from the original graph alone. A file being verified cannot
  // nominate its own geometry or resolve an ambiguous correspondence.
  let direct = checkRoundingReplay(graph,result.contours,request.tolerance,budget)
  if (direct.status === 'refused' && direct.reason === 'ambiguous-replay') {
    const other = roundLinearBoundary(graph,request.tolerance,budget,result)
    if (other.status === 'verified_checked') {
      result = other
      direct = checkRoundingReplay(graph,result.contours,request.tolerance,budget)
    }
  }
  if (reopened !== undefined && !matchesRounding(result.contours,reopened))
    return { status: 'refused', reason: 'readback-mismatch' }
  if (direct.status === 'refused') return direct
  const replay = reopened === undefined ? direct : checkRoundingReplay(graph,reopened,request.tolerance,budget)
  if (replay.status === 'refused') return replay
  for (const key of ['maxDistanceUpper','cumulativeDistanceUpper','symmetricDifferenceUpper'] as const) {
    if (replay[key].n !== result[key].n || replay[key].d !== result[key].d)
      return {status: 'refused',reason: 'bound-disagreement'}
  }
  return deepFreeze({...result,checksPassed: [...result.checksPassed,'independent-motion-and-bounds']}) as KJPlanarApproximation
}

/** Replay the deterministic approximation against the original request and
 * compare actual oriented XY/bulge cycles. No stored proof fields are trusted.
 * Units, entity styles and widths must be checked by the file consumer. */
export async function verifyPlanarContourApproximation(input: KJPlanarContourRequest,
  reopened: readonly KJPlanarContour[], options: KJPlanarApproximationOptions = {}): Promise<KJPlanarApproximation> {
  plainData(reopened, 4096)
  return checkedApproximation(input,options,clone(reopened))
}

// A file may omit hole flags. If present they must match the oriented
// ring, even when the file permutes rings and rotates their start points.
function matchesRounding(expected: readonly KJPlanarContour[], actual: readonly KJPlanarContour[]) {
  if (comparePlanarContourReadback(expected,actual).status !== 'verified_checked') return false
  return actual.every(ring => {
    if (('elevation' in ring && ring.elevation !== 0) || ('thickness' in ring && ring.thickness !== 0)) return false
    if ('normal' in ring && (!Array.isArray(ring.normal) || ring.normal.length !== 3 ||
        ring.normal[0] !== 0 || ring.normal[1] !== 0 || ring.normal[2] !== 1)) return false
    if (!('hole' in ring)) return true
    const [a,b] = ring.vertices
    return expected.some(other => 'hole' in other && other.hole === ring.hole &&
      other.vertices.some((v,i) => {
        const w = other.vertices[(i+1)%other.vertices.length]!
        return v.point[0] === a!.point[0] && v.point[1] === a!.point[1] &&
          w.point[0] === b!.point[0] && w.point[1] === b!.point[1]
      }))
  })
}

/** A translated representation. Never add origin to local vertices in
 * binary64 for storage. For DXF use a zero-base BLOCK and one unscaled,
 * unrotated INSERT at origin. A flattened polyline needs its own checks. */
export interface KJPlanarContourFrame {
  readonly origin: readonly [number, number, 0]
  readonly localContours: readonly KJPlanarContour[]
}

export type KJPlanarFrameResult =
  | { readonly status: 'refused'; readonly reason: string }
  | (KJPlanarContourFrame & {
    readonly schema: 'kjdraw.planar-contour-frame.v1'
    readonly status: 'verified_checked'
    readonly tolerance: number
    readonly cumulativeDistanceUpper: 0
    readonly symmetricDifferenceUpper: 0
  })

// A dense contact graph can fit the frame limits but exceed the general
// certificate's combined input and output edge budget. Only that specific
// refusal is eligible for the separate straight-line coverage proof.
function certifiedFrame(input: KJPlanarContourRequest, contours: readonly KJPlanarContour[]) {
  const proof = certifyPlanarBoolean(input,contours)
  return proof.status === 'verified_exact' ||
    (proof.reason === 'edge-budget' && checkFrameCoverage(input,contours))
}

/** Keep a separate exact translation when world binary64 vertices lose
 * topology. Only emit a frame if all input differences are exact, native
 * local output matches the unrounded graph with zero displacement and the
 * local regularized Boolean passes an independent exact certificate. */
export async function computePlanarContourFrame(input: KJPlanarContourRequest,
  options: KJContourBackendOptions = {}): Promise<KJPlanarFrameResult> {
  const request = normalizeRequest(input)
  const vertices = request.contours.flatMap(c => c.vertices)
  if (request.operation === 'offset' || vertices.some(v => v.bulge))
    return { status: 'refused', reason: 'straight-boolean-required' }
  if (vertices.length > 64) return { status: 'refused', reason: 'input-budget' }
  const localized = exactLinearFrames(await constructBoundary(request,options),request.tolerance)
  if (localized.status === 'refused') return localized
  let reason = 'native-precision', attempts = 0
  for (const {origin,localContours,split} of localized.candidates) {
    const local = { ...request, contours: request.contours.map(c => ({
      closed: true as const,
      vertices: c.vertices.map(({point: [x,y]}) => ({ point: [x-origin[0],y-origin[1],0] as const, bulge: 0 })),
    })) }
    // A subdivision is only a construction aid. Certify against the
    // original translated operands, including every unsplit source edge.
    for (const trial of linearFrameTrials(local.contours,localContours,local.tolerance,split)) {
      if (++attempts > 16) return {status:'refused',reason}
      let contours: readonly KJPlanarContour[]
      try {
        const tolerance = trial.tolerance ?? local.tolerance
        const construction = {...local,contours:trial.contours,tolerance}
        const native = (await computePlanarContours(construction,options)).contours
        if (trial.undo && !certifiedFrame(construction,native)) continue
        const original = trial.undo ? trial.undo(native) : native
        if (!original) continue
        contours = original
      } catch (error) {
        const detail = error instanceof KJValidationError ? error.details : null
        if (detail && typeof detail === 'object' && 'code' in detail &&
            (detail.code === 'precision_exhausted' ||
             (trial.canRetry && (detail.code === 'invalid_input' || detail.code === 'validation_failed')))) continue
        throw error
      }
      const restored = trial.restore(contours)
      if (!matchesRounding(trial.expected,restored) || !certifiedFrame(local,contours) ||
          ((trial.expected !== localContours || restored !== contours) &&
            !certifiedFrame(local,localContours))) {
        reason = 'local-certificate'
        continue
      }
      return deepFreeze({
        schema: 'kjdraw.planar-contour-frame.v1', status: 'verified_checked', tolerance: request.tolerance,
        origin, localContours, cumulativeDistanceUpper: 0, symmetricDifferenceUpper: 0,
      } as const)
    }
  }
  return {status: 'refused',reason}
}

/** Recheck origin and oriented local cycles together. The file reader is
 * responsible for units, space, block base point and INSERT transform. */
export async function verifyPlanarContourFrame(input: KJPlanarContourRequest, reopened: KJPlanarContourFrame,
  options: KJContourBackendOptions = {}): Promise<KJPlanarFrameResult> {
  plainData(reopened,4096)
  const snapshot = clone(reopened)
  const frame = await computePlanarContourFrame(input,options)
  if (frame.status === 'refused') return frame
  if (!Array.isArray(snapshot?.origin) || snapshot.origin.length !== 3 ||
      frame.origin.some((x,i) => x !== snapshot.origin[i]) ||
      !matchesRounding(frame.localContours,snapshot.localContours))
    return { status: 'refused', reason: 'frame-mismatch' }
  return frame
}

async function planarAdapter(format: 'DXF' | 'KJD') {
  if (format === 'DXF') return (await import('./dxf-adapter.js')).createDXFFileAdapter()
  if (format === 'KJD') return (await import('./kjd-adapter.js')).createKJDFileAdapter()
  throw new KJValidationError('Expected DXF or KJD output')
}

function straightPolyline(entity: KJReadonlyObjectRecord, maximum: number): KJPlanarContour {
  if (entity.type !== 'LWPOLYLINE') throw new KJValidationError('Expected a planar LWPOLYLINE')
  validatePlanarAttributes(entity.payload)
  const ring = polylineContour(entity.payload,maximum)
  if (ring.vertices.some(v => v.bulge)) throw new KJValidationError('Expected straight planar geometry')
  return ring
}

async function writePlanarDocument(doc: KJDocument, format: 'DXF' | 'KJD') {
  const adapter = await planarAdapter(format)
  const context = format === 'DXF' ? { format,version: '2018' } : { format }
  return adapter.write!(doc,context)
}

async function readPlanarDocument(data: string, format: 'KJD' | 'DXF', units: string, framed: boolean) {
  if (typeof data !== 'string') throw new KJValidationError('Expected original planar drawing text')
  let source: unknown = data, count: number | undefined
  if (format === 'DXF') count = framed ? checkFrameDXF(data) : checkWorldDXF(data)
  if (format === 'KJD') {
    const state = parseRoundingJSON(data)
    plainData(state)
    count = checkRoundingKJD(state,units)
    source = state
  }
  const adapter = await planarAdapter(format)
  const doc = await adapter.read!(source,{format})
  if (typeof units !== 'string' || !units.trim() || doc.header.units !== units)
    throw new KJValidationError('Planar drawing requires matching units')
  const entities = doc.listEntities()
  if ((count !== undefined && entities.length !== count) || entities.length > (framed ? 65 : 64))
    throw new KJValidationError('Unexpected planar drawing entity count')
  // The registry indexes ownership independently of each block's member
  // list. A reader following either path must see exactly the same rings.
  const unmatched = new Map(entities.map(e => [e.id,e.ownerId]))
  for (const block of doc.listObjects({type:'BLOCK_RECORD'})) {
    const ids = block.payload.entityIds
    if (!Array.isArray(ids)) throw new KJValidationError('Expected planar block membership')
    for (const id of ids) {
      if (unmatched.get(id) !== block.id) throw new KJValidationError('Inconsistent planar block membership')
      unmatched.delete(id)
    }
  }
  if (unmatched.size) throw new KJValidationError('Missing planar block membership')
  return doc
}

export type KJPlanarContourFileFormat = 'JSON' | 'KJD' | 'DXF'
export type KJPlanarApproximationFormat = KJPlanarContourFileFormat
export type KJPlanarApproximationExport =
  | { readonly status: 'refused'; readonly reason: string }
  | { readonly status: 'verified_checked'; readonly format: KJPlanarApproximationFormat; readonly units: string
      readonly data: string; readonly geometry: Extract<KJPlanarApproximation,{status: 'verified_checked'}> }

const worldSchema = 'kjdraw.planar-world-contours.v1'
const localSchema = 'kjdraw.planar-local-contours.v1'
function checkPlanarFormat(format: KJPlanarContourFileFormat, units: string) {
  if (format !== 'JSON' && format !== 'KJD' && format !== 'DXF') throw new KJValidationError('Expected JSON, KJD or DXF')
  if (typeof units !== 'string' || !units.trim()) throw new KJValidationError('Expected explicit drawing units')
}

function jsonRings(contours: unknown, maximum: number): KJPlanarContour[] {
  if (!Array.isArray(contours) || contours.length > 64) throw new KJValidationError('Expected up to 64 planar contours')
  return contours.map((ring: unknown) => {
    keys(ring,['closed','vertices','hole'],'Planar contour')
    if (ring.closed !== true || ('hole' in ring && typeof ring.hole !== 'boolean'))
      throw new KJValidationError('Expected closed planar contours')
    const vertices = normalizeVertices(ring.vertices,maximum)
    return {closed: true,vertices,...('hole' in ring ? {hole: ring.hole} : {})}
  })
}

async function readWorldContours(data: string, format: KJPlanarApproximationFormat, units: string) {
  if (format === 'JSON') {
    const file = parseRoundingJSON(data)
    plainData(file,4096)
    keys(file,['schema','units','contours'],'World contour file')
    if (file.schema !== worldSchema || file.units !== units)
      throw new KJValidationError('Expected standalone world contours with matching units')
    return jsonRings(file.contours,64)
  }
  const doc = await readPlanarDocument(data,format,units,false)
  const entities = doc.listEntities()
  if (entities.some(e => e.ownerId !== doc.spaces.modelSpaceId))
    throw new KJValidationError('Expected standalone model space geometry')
  return entities.map(entity => straightPolyline(entity,64))
}

/** Rebuild the source graph and replay actual world coordinates from the
 * standalone file. Units are supplied independently. Styles are outside
 * this geometry check. No stored proof or implicit budget is accepted. */
export async function verifyPlanarContourApproximationFile(input: KJPlanarContourRequest, data: string,
  format: KJPlanarApproximationFormat, units: string, options: KJPlanarApproximationOptions = {}): Promise<KJPlanarApproximation> {
  checkPlanarFormat(format,units)
  const request = normalizeRequest(input), snapshot = approximationOptions(options)
  const actual = await readWorldContours(data,format,units)
  const proof = await checkedApproximation(request,snapshot,actual)
  if (proof.status === 'refused') return proof
  return deepFreeze({...proof,checksPassed: [...proof.checksPassed,'file-readback','drawing-units'],
    omitted: proof.omitted.filter(item => item !== 'file-readback')}) as KJPlanarApproximation
}

/** Opt-in approximate world coordinates. Return bytes only after reopening
 * the emitted text and verifying it against the original request. */
export async function exportPlanarContourApproximation(input: KJPlanarContourRequest, format: KJPlanarApproximationFormat,
  units: string, options: KJPlanarApproximationOptions = {}): Promise<KJPlanarApproximationExport> {
  checkPlanarFormat(format,units)
  const request = normalizeRequest(input), snapshot = approximationOptions(options)
  const result = await checkedApproximation(request,snapshot)
  if (result.status === 'refused') return result
  let data: string
  if (format === 'JSON') {
    data = JSON.stringify({schema: worldSchema,units,contours: result.contours})
  } else {
    const { KJDocument } = await import('./document.js')
    const doc = KJDocument.create({units})
    await doc.transact('Create approximate world contours',tx => {
      for (const ring of result.contours) {
        const vertices = ring.vertices.map(({point}) => ({point: [...point],bulge: 0}))
        tx.createEntity('LWPOLYLINE',{closed: true,vertices})
      }
    })
    data = await writePlanarDocument(doc,format)
  }
  const geometry = await verifyPlanarContourApproximationFile(request,data,format,units,snapshot)
  if (geometry.status === 'refused') return geometry
  return Object.freeze({status:'verified_checked',format,units,data,geometry})
}

/** Decode native standalone frame text before potentially lossy document
 * normalization. Use verifyPlanarContourFrame against the original request
 * for the geometry checks. This reader does not certify general CAD files. */
export async function readPlanarContourFrame(data: string, format: KJPlanarContourFileFormat, units: string): Promise<KJPlanarContourFrame> {
  checkPlanarFormat(format,units)
  if (format === 'JSON') {
    const file = parseRoundingJSON(data)
    plainData(file,4096)
    keys(file,['schema','units','origin','localContours'],'Local contour file')
    if (file.schema !== localSchema || file.units !== units)
      throw new KJValidationError('Expected standalone local contours with matching units')
    const [x,y] = algebraicXY(file.origin)
    const localContours = jsonRings(file.localContours,128)
    if (localContours.some(c => c.vertices.length < 3 || c.vertices.some(v => v.bulge)))
      throw new KJValidationError('Expected straight local rings')
    return {origin:[x,y,0],localContours}
  }
  const document = await readPlanarDocument(data,format,units,true)
  const root = document.listEntities({ownerId: document.spaces.modelSpaceId})
  const insert = root[0]
  if (root.length !== 1 || insert?.type !== 'INSERT') throw new KJValidationError('Expected one model space INSERT')
  validatePlanarAttributes(insert.payload)
  const {position,scale,rotation,blockRecordId} = insert.payload
  if (rotation !== 0 || !Array.isArray(scale) || scale.length !== 3 || scale.some(x => x !== 1))
    throw new KJValidationError('Expected an unscaled unrotated INSERT')
  const [x,y] = algebraicXY(position)
  const block = typeof blockRecordId === 'string' && document.getObject(blockRecordId)
  if (!block || block.type !== 'BLOCK_RECORD' || block.payload.isSpace || block.payload.importedPlaceholder ||
      !Array.isArray(block.payload.basePoint) || block.payload.basePoint.length !== 3 ||
      block.payload.basePoint.some(x => x !== 0))
    throw new KJValidationError('Expected a zero-base block definition')
  const contents = document.listEntities({ownerId: block.id})
  if (contents.length > 64 || document.listEntities().length !== contents.length+1)
    throw new KJValidationError('Unexpected planar frame entities')
  const localContours = contents.map(entity => straightPolyline(entity,128))
  return { origin: [x,y,0],localContours }
}

export type KJPlanarFrameExport =
  | { readonly status: 'refused'; readonly reason: string }
  | { readonly status: 'verified_checked'; readonly format: KJPlanarContourFileFormat; readonly units: string
      readonly data: string; readonly frame: Extract<KJPlanarFrameResult,{status: 'verified_checked'}> }

async function writePlanarFrame(frame: KJPlanarContourFrame, format: KJPlanarContourFileFormat, units: string) {
  if (format === 'JSON') {
    return JSON.stringify({schema:localSchema,units,origin:frame.origin,localContours:frame.localContours})
  }
  const { KJDocument } = await import('./document.js')
  const doc = KJDocument.create({ units })
  await doc.transact('Create local planar contour frame', tx => {
    const block = tx.upsertTableRecord('blockRecords', {
      name: 'PLANAR_FRAME', payload: { basePoint: [0,0,0], entityIds: [] },
    })
    for (const ring of frame.localContours) {
      const vertices = ring.vertices.map(({point}) => ({point: [...point],bulge: 0}))
      tx.createEntity('LWPOLYLINE',{closed: true,vertices},{ownerId: block.id})
    }
    tx.createEntity('INSERT',{blockRecordId: block.id,position: [...frame.origin],scale: [1,1,1],rotation: 0})
  })
  return writePlanarDocument(doc,format)
}

/** Verify standalone frame text against the original source, keeping the
 * translation and local coordinates separate throughout reconstruction. */
export async function verifyPlanarContourFrameFile(input: KJPlanarContourRequest, data: string,
  format: KJPlanarContourFileFormat, units: string, options: KJContourBackendOptions = {}): Promise<KJPlanarFrameResult> {
  const request = normalizeRequest(input), backend = {...options}
  const actual = await readPlanarContourFrame(data,format,units)
  return verifyPlanarContourFrame(request,actual,backend)
}

/** Emit only after reopening the standalone drawing and replaying the
 * original request. Store the translation explicitly in JSON or as a
 * single unexpanded block reference in a native KJD or DXF drawing. */
export async function exportPlanarContourFrame(input: KJPlanarContourRequest, format: KJPlanarContourFileFormat,
  units: string, options: KJContourBackendOptions = {}): Promise<KJPlanarFrameExport> {
  checkPlanarFormat(format,units)
  const request = normalizeRequest(input), backend = {...options}
  const frame = await computePlanarContourFrame(request,backend)
  if (frame.status === 'refused') return frame
  const data = await writePlanarFrame(frame,format,units)
  const checked = await verifyPlanarContourFrameFile(request,data,format,units,backend)
  if (checked.status === 'refused') return checked
  return Object.freeze({ status: 'verified_checked',format,units,data,frame: checked })
}

function regionOperation(value: unknown): value is KJRegionOperation {
  return value==='union' || value==='intersection' || value==='difference' || value==='xor'
}

function algebraicXY(p: unknown): [number,number,number] {
  if (!Array.isArray(p) || p.length!==3 || p[2]!==0) throw new KJValidationError('Expected XY coordinates')
  return [finite(p[0],'Curve x'),finite(p[1],'Curve y'),0]
}

function normalizeCircle(entry: unknown): KJAlgebraicCircle {
  keys(entry,['center','radius','clockwise'],'Circle')
  const center=algebraicXY(entry.center)
  const radius=finite(entry.radius,'Circle radius')
  if (radius<=0 || typeof entry.clockwise!=='boolean')
    throw new KJValidationError('A circle requires a positive radius and an explicit clockwise flag')
  return {center,radius,clockwise:entry.clockwise}
}

function isCircle(entry: unknown): boolean {
  return !!entry && typeof entry==='object' && Object.hasOwn(entry,'center')
}

function normalizeOperands(input: readonly KJRegionOperand[]) {
  let count = 0
  const normalize = (operand: KJRegionOperand): KJRegionOperand => {
    keys(operand,['fillRule','contours'],'Region operand')
    const {fillRule,contours} = operand
    if ((fillRule!=='evenodd' && fillRule!=='nonzero') || !Array.isArray(contours))
      throw new KJValidationError('Expected contours with an explicit evenodd or nonzero fill rule')
    return {fillRule, contours:contours.map(entry=>{
      if (isCircle(entry)) {
        count+=2
        if (count>arrangementSpanLimit) algebraicLimit('Region request exceeds '+arrangementSpanLimit+' total vertices')
        return normalizeCircle(entry)
      }
      keys(entry,['vertices','closed'],'Region contour')
      if (entry.closed!==true) throw new KJValidationError('Region contours must be explicitly closed')
      if (Array.isArray(entry.vertices) && entry.vertices.length>arrangementSpanLimit)
        algebraicLimit('Region request exceeds '+arrangementSpanLimit+' total vertices')
      const vertices=normalizeVertices(entry.vertices,arrangementSpanLimit)
      count+=vertices.length
      if (count>arrangementSpanLimit) algebraicLimit('Region request exceeds '+arrangementSpanLimit+' total vertices')
      return {closed:true as const,vertices}
    })}
  }
  return input.map(normalize)
}

/** Regularized Boolean of two sets of closed walks. Accepts self-crossing
 * and retraced paths. The explicit fill rule applies across each operand. */
export async function computeAlgebraicRegion(input: KJAlgebraicRegionRequest, options: KJContourBackendOptions = {}): Promise<KJAlgebraicRegion> {
  return algebraicInput(() => {
    plainData(input,ARRANGEMENT_NODES)
    keys(input,['operation','operands'],'Region request')
    if (!regionOperation(input.operation) ||
        !Array.isArray(input.operands) || input.operands.length!==2)
      throw new KJValidationError('Expected a region operation and two operands')
    const operands = normalizeOperands(input.operands)
    return constructRegion({operation:input.operation,operands:[operands[0]!,operands[1]!]},options)
  })
}

/** Evaluate an ordered Boolean expression directly on exact source curves.
 * Result i has index operands.length+i. The final step is returned. */
export async function computeAlgebraicSequence(input: KJAlgebraicSequenceRequest, options: KJContourBackendOptions = {}): Promise<KJAlgebraicSequence> {
  return algebraicInput(() => {
    plainData(input,ARRANGEMENT_NODES)
    keys(input,['operands','steps'],'Region sequence')
    if (!Array.isArray(input.operands) || !input.operands.length || input.operands.length>256 ||
        !Array.isArray(input.steps) || !input.steps.length || input.steps.length>1024)
      throw new KJValidationError('Expected 1–256 operands and 1–1024 steps')
    const operands = normalizeOperands(input.operands)
    const steps = input.steps.map((step,i)=>{
      keys(step,['operation','left','right'],'Region step')
      const {operation,left,right} = step
      const available = operands.length+i
      const valid = (value: unknown): value is number => typeof value==='number' && Number.isInteger(value) && value>=0 && value<available
      if (!regionOperation(operation) || !valid(left) || !valid(right))
        throw new KJValidationError('Invalid region operation or forward reference at step '+i)
      return {operation,left,right}
    })
    return constructSequence({operands,steps},options)
  })
}

function networkInputLimit(options:KJNetworkOptions):number {
  const limit=options?.maxInputSpans
  if (limit===undefined) return arrangementSpanLimit
  if (!Number.isSafeInteger(limit) || limit<1 || limit>1048576)
    throw new KJValidationError('invalid maxInputSpans')
  return limit
}

// Per source: a record, up to two XYZ arrays, and primitive fields.
// Keep the normal traversal budget for small caps so over-budget inputs
// are still diagnosed by the span counter.
function networkData(input:unknown,options:KJNetworkOptions) {
  const limit=networkInputLimit(options)
  plainData(input,Math.max(ARRANGEMENT_NODES,12*limit+8192))
  return limit
}

function networkCurves(input: readonly KJNetworkSource[],closed: boolean,limit=arrangementSpanLimit): KJNetworkSource[] {
  if (!Array.isArray(input)) throw new KJValidationError('A network requires an array of curves')
  if (input.length>limit) algebraicLimit('A network accepts at most '+limit+' curves')
  let count=input.length
  return input.map(entry=>{
    if (isCircle(entry)) {
      if (Object.hasOwn(entry,'startAngle') || Object.hasOwn(entry,'endAngle')) {
        keys(entry,['center','radius','clockwise','startAngle','endAngle','startAngleDegrees','endAngleDegrees'],'Network ARC')
        const circle=normalizeCircle({center:entry.center,radius:entry.radius,clockwise:entry.clockwise})
        const startAngle=finite(entry.startAngle,'ARC start angle',Number.MAX_VALUE)
        const endAngle=finite(entry.endAngle,'ARC end angle',Number.MAX_VALUE)
        const degree = (field: 'startAngleDegrees'|'endAngleDegrees',angle:number) => {
          if (!Object.hasOwn(entry,field)) return {}
          const d=finite(entry[field],field,Number.MAX_VALUE)
          if (arcRadians(d)!==angle) throw new KJValidationError('ARC degrees disagree with SDK radians')
          return {[field]:d}
        }
        return {...circle,startAngle,endAngle,...degree('startAngleDegrees',startAngle),...degree('endAngleDegrees',endAngle)}
      }
      if (++count>limit) algebraicLimit('A network accepts at most '+limit+' spans')
      return normalizeCircle(entry)
    }
    keys(entry,['start','end','bulge'],'Network curve')
    const start=algebraicXY(entry.start), end=algebraicXY(entry.end)
    const bulge=finite(entry.bulge,'Network bulge',1e6)
    if (start[0]===end[0] && start[1]===end[1] && (bulge!==0 || !closed)) {
      const reason=bulge ? 'zero-length circular chord' : 'zero-length segment'
      throw new KJValidationError('Invalid network curve: '+reason,{status:'refused',code:'invalid_input',reason})
    }
    return {start,end,bulge}
  })
}

/** Split open line or arc segments at contacts. Preserve every use of a
 * coincident edge and walk each side, including both sides of bridges. */
export async function computeAlgebraicNetwork(input: readonly KJNetworkSource[], options: KJNetworkOptions = {}): Promise<KJAlgebraicNetwork> {
  return algebraicInput(() => {
    const limit=networkData(input,options)
    const curves=networkCurves(input,false,limit)
    return constructNetwork(curves,options)
  })
}

/** Recheck directed subdivisions, vertex rotations and face ownership.
 * Dense contact products switch to an exact atomic sweep. If transverse
 * sections exhaust their visit budget, recompute the face witnesses
 * from ordered slab crossings. Neither switch skips verification. */
export async function computeAuditedAlgebraicNetwork(input: readonly KJNetworkSource[], options: KJNetworkOptions = {}) {
  return algebraicInput(() => {
    const limit=networkData(input,options)
    const curves=networkCurves(input,false,limit)
    return constructAuditedNetwork(curves,options)
  })
}

type StreamBox = { source:number; low:[bigint,bigint]; high:[bigint,bigint] }

function streamBox(curve:KJNetworkSource,source:number,lift:(value:number)=>bigint):StreamBox {
  if ('center' in curve) {
    const x=lift(curve.center[0]),y=lift(curve.center[1]),r=lift(curve.radius)
    // Keep the entire support even when a tip moves on its circle.
    return {source,low:[x-r,y-r],high:[x+r,y+r]}
  }
  const x=lift(curve.start[0]),y=lift(curve.start[1])
  const u=lift(curve.end[0]),v=lift(curve.end[1])
  const left=x<u?x:u,right=x<u?u:x,bottom=y<v?y:v,top=y<v?v:y
  // Chord-box expansion by an upper bound on sagitta, also for major arcs.
  const [m,p]=dyadic(Math.abs(curve.bulge))
  const numerator=(m<<BigInt(Math.max(0,p)))*(right-left+top-bottom)
  const denominator=2n<<BigInt(Math.max(0,-p))
  const pad=(numerator+denominator-1n)/denominator
  return {source,low:[left-pad,bottom-pad],high:[right+pad,top+pad]}
}

function splitStreamAxis(boxes:StreamBox[],axis:0|1):StreamBox[][] {
  boxes.sort((a,b)=>a.low[axis]<b.low[axis]?-1:a.low[axis]>b.low[axis]?1:a.source-b.source)
  const runs:StreamBox[][]=[]
  let high:bigint|undefined
  for (const box of boxes) {
    if (high===undefined || box.low[axis]>high) runs.push([])
    runs[runs.length-1]!.push(box)
    if (high===undefined || high<box.high[axis]) high=box.high[axis]
  }
  return runs
}

function streamBlocks(curves:readonly KJNetworkSource[]):number[][] {
  let exponent=0
  for (const curve of curves) {
    const values='center' in curve ? [...curve.center,curve.radius] : [...curve.start,...curve.end]
    for (const value of values) exponent=Math.min(exponent,dyadic(value)[1])
  }
  const lift=(value:number)=>{
    const [m,p]=dyadic(value)
    return m<<BigInt(p-exponent)
  }
  const boxes=curves.map((curve,i)=>streamBox(curve,i,lift))
  return splitStreamAxis(boxes,0).flatMap(strip=>
    splitStreamAxis(strip,1).map(run=>run.map(box=>box.source).sort((a,b)=>a-b)))
}

export type KJNetworkBlock = Awaited<ReturnType<typeof computeAuditedAlgebraicNetwork>> & {
  readonly sourceIds: readonly number[]
  readonly pointBase: number
  readonly edgeBase: number
  readonly walkBase: number
  /** Add only to positive face indices. All local faces zero share one exterior. */
  readonly faceBase: number
}

/** Stream strictly separated blocks with per-block budgets. A rejected promise
 * invalidates the prefix as a complete result. Callbacks run in sequence. */
export async function streamAuditedAlgebraicNetwork(
  input: readonly KJNetworkSource[], onBlock:(block:KJNetworkBlock)=>void|PromiseLike<void>,
  options:KJNetworkOptions={}
) {
  const curves=algebraicInput(()=>{
    if (typeof onBlock!=='function' || !options || typeof options!=='object' || Array.isArray(options))
      throw new KJValidationError('Expected a network block callback and options')
    const limit=networkData(input,options)
    return networkCurves(input,false,limit)
  })
  const policy={...options}
  if (policy.wasmBytes instanceof Uint8Array) policy.wasmBytes=new Uint8Array(policy.wasmBytes)
  else if (policy.wasmBytes instanceof ArrayBuffer) policy.wasmBytes=policy.wasmBytes.slice(0)
  if (policy.wasmUrl instanceof URL) policy.wasmUrl=new URL(policy.wasmUrl.href)
  const groups=streamBlocks(curves)
  if (!groups.length) await constructAuditedNetwork([],policy)
  let points=0,edges=0,walks=0,faces=1,uses=0
  for (const sourceIds of groups) {
    const result=await constructAuditedNetwork(sourceIds.map(i=>curves[i]!),policy)
    await onBlock(Object.freeze({...result,sourceIds:Object.freeze(sourceIds),
      pointBase:points,edgeBase:edges,walkBase:walks,faceBase:faces-1}))
    const {network}=result
    points+=network.points.length
    edges+=network.edges.length
    walks+=network.walks.length
    faces+=network.faces.length-1
    for (const edge of network.edges) uses+=edge.uses.length
  }
  return Object.freeze({blocks:groups.length,sources:curves.length,points,edges,walks,faces,uses})
}

export interface KJNetworkJoinOptions extends KJNetworkOptions {
  /** Split along constant X or constant Y. Cuts are strictly increasing. */
  readonly axis: 'x'|'y'
  readonly cuts: readonly number[]
  /** True adds an exact midpoint to every bounded gap (at least two cuts).
   * Adaptive adds rational fences only in overflowing slabs, including
   * exterior slabs. Both modes construct one globally audited network. */
  readonly refineCuts?: boolean|'adaptive'
  /** Extra fences allowed only with adaptive refinement. Default 64,
   * range 0 through 4096. The result counts only actual blocks. */
  readonly maxExtraCuts?: number
}

/** Reconstruct one network from audited slabs, removing artificial vertices
 * and fences. Whole-source overlays handle arcs and algebraic crossings.
 * Coincident portions on a cut preserve all original occurrences. */
export async function computeJoinedAlgebraicNetwork(
  input:readonly KJNetworkSource[], options:KJNetworkJoinOptions
) {
  const {curves,axis,cuts,refineCuts,maxExtraCuts,policy}=algebraicInput(()=>{
    if (!options || typeof options!=='object' || Array.isArray(options))
      throw new KJValidationError('Expected network join options')
    const {axis,cuts:raw,refineCuts=false,maxExtraCuts,...policy}=options
    if ((axis!=='x' && axis!=='y') || !Array.isArray(raw) || !raw.length)
      throw new KJValidationError('Expected an axis and nonempty list of cuts')
    if (refineCuts!=='adaptive' && (typeof refineCuts!=='boolean' || (refineCuts && raw.length<2)))
      throw new KJValidationError('Expected boolean refineCuts or adaptive and at least two cuts for midpoint refinement')
    if (maxExtraCuts!==undefined && (refineCuts!=='adaptive' || !Number.isSafeInteger(maxExtraCuts) ||
        maxExtraCuts<0 || maxExtraCuts>4096))
      throw new KJValidationError('Expected maxExtraCuts from 0 to 4096 with adaptive refinement')
    plainData(raw,ARRANGEMENT_NODES)
    const cuts=raw.map(x=>finite(x,'Network cut'))
    if (cuts.some((x,i)=>i>0 && x<=cuts[i-1]!))
      throw new KJValidationError('Expected strictly increasing network cuts')
    if (policy.wasmBytes instanceof Uint8Array) policy.wasmBytes=new Uint8Array(policy.wasmBytes)
    else if (policy.wasmBytes instanceof ArrayBuffer) policy.wasmBytes=policy.wasmBytes.slice(0)
    if (policy.wasmUrl instanceof URL) policy.wasmUrl=new URL(policy.wasmUrl.href)
    const limit=networkData(input,policy)
    return {curves:networkCurves(input,false,limit),axis,cuts,refineCuts,maxExtraCuts,policy}
  })
  const confirm=slabTipOrder(curves,axis,cuts,refineCuts===true)
  if (refineCuts==='adaptive') {
    const adaptive={maxExtraCuts:maxExtraCuts??64,blocks:cuts.length+1}
    const network=await constructSlabNetwork(curves,policy,{axis:axis==='x'?0:1,cuts,adaptive})
    confirm?.(network)
    return Object.freeze({network,blocks:adaptive.blocks})
  }
  if (refineCuts) {
    const levels:(number|readonly [number,number])[]=[]
    for (const [i,x] of cuts.entries()) {
      if (i) levels.push([cuts[i-1]!,x])
      levels.push(x)
    }
    const network=await constructSlabNetwork(curves,policy,{axis:axis==='x'?0:1,cuts:levels})
    confirm?.(network)
    return Object.freeze({network,blocks:levels.length+1})
  }
  // Physical clipping adds synthetic seam edges and overlay adds fences.
  // Above the legacy admission bound use the existing global audit with
  // exact per-slab recounts. No synthetic curve consumes user input slots.
  if (curves.length>arrangementSpanLimit/2) {
    let spans=curves.length
    for (const c of curves) if ('center' in c && !('startAngle' in c)) spans++
    if (spans>arrangementSpanLimit) {
      const network=await constructSlabNetwork(curves,policy,{axis:axis==='x'?0:1,cuts})
      confirm?.(network)
      return Object.freeze({network,blocks:cuts.length+1})
    }
  }
  const result=await joinAuditedSlabs(curves,axis==='x'?0:1,cuts,policy,streamBox)
  confirm?.(result.network)
  return result
}

/** Boolean of two directed, closed curve networks. Retains the network's
 * ARC endpoint bounds. No implicit snapping or gap repair. */
export async function computeAlgebraicNetworkRegion(input: KJNetworkRegionRequest, options: KJNetworkOptions = {}): Promise<KJAlgebraicNetworkRegion> {
  const {operation,operands,curves}=algebraicInput(()=>{
    const limit=networkData(input,options)
    keys(input,['operation','operands'],'Network region')
    if (!regionOperation(input.operation) || !Array.isArray(input.operands) || input.operands.length!==2)
      throw new KJValidationError('Expected a network operation and two operands')
    const curves:KJNetworkSource[]=[]
    const operands=input.operands.map((operand:KJNetworkOperand)=>{
      keys(operand,['fillRule','curves'],'Network operand')
      const {fillRule,curves:list}=operand
      if ((fillRule!=='nonzero' && fillRule!=='evenodd') || !Array.isArray(list))
        throw new KJValidationError('Expected a fill rule and an array of curves')
      if (curves.length+list.length>limit) algebraicLimit('A network accepts at most '+limit+' curves')
      for (const curve of list) curves.push(curve)
      return {fillRule,count:list.length}
    })
    return {operation:input.operation,operands,curves:networkCurves(curves,true,limit)}
  })
  const network=await constructNetwork(curves,options)
  return fillNetwork(network,operation,operands)
}

/** Pure native contour computation. It never reads or modifies a document. */
export async function computePlanarContours(input: KJPlanarContourRequest, options: KJContourBackendOptions = {}): Promise<KJPlanarContourGeometry> {
  const request = normalizeRequest(input)
  const raw = await runContourWasm({ ...request, contours: request.contours.map(contour => contour.vertices.map(vertex => [vertex.point[0], vertex.point[1], vertex.bulge ?? 0])) }, options)
  keys(raw, ['contours', 'area', 'validation'], 'Native contour result')
  let validation: KJPlanarContourReceipt['validation']
  if (raw.validation !== undefined) {
    const data = raw.validation
    keys(data, ['escalationLevel', 'maxTranslationError'], 'Native contour validation')
    const { escalationLevel, maxTranslationError } = data
    if ((escalationLevel !== 2 && escalationLevel !== 3 && escalationLevel !== 4) || typeof maxTranslationError !== 'number' || !Number.isFinite(maxTranslationError) || maxTranslationError < 0 || maxTranslationError > request.tolerance) throw new KJValidationError('Invalid native precision report')
    validation = { status: 'unverified', escalationLevel, maxTranslationError,
      checksPassed: ['source-localization', 'translation-budget', 'world-edge-length', 'straight-turns', 'ring-area', 'ring-intersections'],
      omitted: ['independent-set-equivalence', 'cross-ring-topology', 'dxf-readback'] }
  }
  if (!Array.isArray(raw.contours) || raw.contours.length > MAX_RESULT_CONTOURS) throw new KJValidationError('Native contour result exceeds the 256 contour budget')
  const contours: KJPlanarContourResult[] = raw.contours.map((entry: unknown) => {
    keys(entry, ['vertices', 'area', 'hole'], 'Native contour')
    if (!Array.isArray(entry.vertices) || typeof entry.hole !== 'boolean') throw new KJValidationError('Native contour result is invalid')
    const vertices = normalizeVertices(entry.vertices.map((vertex: unknown) => {
      if (!Array.isArray(vertex) || vertex.length !== 3) throw new KJValidationError('Native contour vertex ABI is invalid')
      return { point: [vertex[0], vertex[1], 0], bulge: vertex[2] }
    }), MAX_RESULT_VERTICES)
    const area = finite(entry.area, 'Native contour area', 1e20)
    if (area === 0 || (entry.hole ? area >= 0 : area <= 0)) throw new KJValidationError('Native contour area disagrees with ring orientation')
    return { closed: true, vertices, area, hole: entry.hole }
  })
  if (contours.reduce((count, contour) => count + contour.vertices.length, 0) > MAX_RESULT_VERTICES) throw new KJValidationError('Native contour result exceeds 32768 total vertices')
  const area = finite(raw.area, 'Native filled area', 1e20)
  if (area < 0 || (!contours.length && area !== 0)) throw new KJValidationError('Native contour filled area is invalid')
  const summed = contours.reduce((sum, contour) => sum + contour.area, 0)
  if (Math.abs(summed - area) > Math.max(request.tolerance ** 2, Math.abs(area) * 1e-10)) throw new KJValidationError('Native contour ring areas do not match the filled area')
  // Unsplit major arcs require an exact certificate for the entire result.
  // Check the supplied binary64 rings independently before accepting it.
  if (contours.some(r => r.vertices.some(v => Math.abs(v.bulge ?? 0) > 1)) &&
      certifyPlanarBoolean(request, contours).status !== 'verified_exact') {
    throw new KJValidationError('Major arc failed exact Boolean validation', { status: 'refused', code: 'validation_failed' })
  }
  const independent = checkDiskBoolean(request.operation, request.contours, contours, area, request.tolerance)
  if (validation && independent) {
    validation = {
      ...validation, status: 'verified_checked', maxObservedError: independent.maxObservedError,
      checksPassed: [...validation.checksPassed, ...independent.checksPassed],
      omitted: ['exhaustive-symmetric-difference', 'formal-proof', 'dxf-readback'],
    }
  }
  const geometryDigest = stableHash({ contours, area })
  return deepFreeze({ contours, area, receipt: { schema: 'kjdraw.planar-contours.v1', backend: 'cavalier-contours-wasm', abi: KJ_CONTOUR_WASM_ABI, operation: request.operation, tolerance: request.tolerance, sourceBoundaryError: 0, backendTolerance: request.tolerance, inputDigest: stableHash(request), geometryDigest, resultCount: contours.length, ...(validation ? { validation } : {}) } }) as KJPlanarContourGeometry
}

function normalizeEditRequest(input: KJPlanarContourEditRequest): KJPlanarContourEditRequest {
  plainData(input)
  keys(input, ['operation', 'ids', 'units', 'expectedRevision', 'distance', 'tolerance', 'expectedGeometryDigest'], 'Contour edit request')
  operation(input.operation)
  if (!Array.isArray(input.ids) || !input.ids.length || input.ids.length > MAX_CONTOURS || input.ids.some(id => typeof id !== 'string' || !id.trim()) || new Set(input.ids).size !== input.ids.length) throw new KJValidationError('Contour edit requires distinct source entity IDs')
  if (typeof input.units !== 'string' || !input.units || input.units === 'unitless') throw new KJValidationError('Contour edit requires explicit drawing units')
  if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) throw new KJValidationError('Contour edit requires a nonnegative integer expectedRevision')
  if (input.expectedGeometryDigest !== undefined && (typeof input.expectedGeometryDigest !== 'string' || !input.expectedGeometryDigest)) throw new KJValidationError('expectedGeometryDigest must be a nonempty string')
  return clone(input)
}

function validateContourEntity(entity: KJReadonlyObjectRecord): void {
  if (entity.kind !== 'entity' || entity.erased || !['LWPOLYLINE', 'CIRCLE'].includes(entity.type)) throw new KJValidationError('Contour sources must be live LWPOLYLINE or CIRCLE entities')
  validatePlanarAttributes(entity.payload)
}

function validatePlanarAttributes(payload: KJReadonlyObjectRecord['payload'],allowPlinegen=false): void {
  if (payload.normal !== undefined && (!Array.isArray(payload.normal) || payload.normal.length !== 3 || payload.normal[0] !== 0 || payload.normal[1] !== 0 || payload.normal[2] !== 1)) throw new KJValidationError('Contour sources require the positive XY normal [0, 0, 1]')
  for (const key of ['thickness', 'elevation', 'constantWidth', 'width', 'startWidth', 'endWidth']) if (payload[key] !== undefined && payload[key] !== 0) throw new KJValidationError(`Contour sources do not support nonzero ${key}`)
  for (const key of ['materialId', 'plotStyleId', 'parentInsertId']) if (payload[key] != null) throw new KJValidationError(`Contour sources do not support ${key}`)
  if (payload.dxfFlags !== undefined && payload.dxfFlags !== 0 && payload.dxfFlags !== 1 &&
      !(allowPlinegen && (payload.dxfFlags === 128 || payload.dxfFlags === 129))) throw new KJValidationError('Contour sources do not support fitted, spline or 3D polyline flags')
}

function polylineContour(payload: KJReadonlyObjectRecord["payload"],maximum=MAX_VERTICES): KJPlanarContour {
  if (payload.closed !== true || !Array.isArray(payload.vertices)) throw new KJValidationError('Contour polylines must be closed')
  return { closed: true, vertices: polylineVertices(payload,maximum) }
}

function polylineVertices(payload: KJReadonlyObjectRecord['payload'],maximum=MAX_VERTICES) {
  if (!Array.isArray(payload.vertices)) throw new KJValidationError('Expected polyline vertices')
  if (maximum>MAX_VERTICES && payload.vertices.length>maximum) algebraicLimit('Polyline exceeds the arrangement span budget')
  const vertices = payload.vertices.map((entry: unknown) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new KJValidationError('Contour source vertices require native point/bulge objects')
    const value = entry as Record<string, unknown>
    for (const key of ['startWidth', 'endWidth']) if (value[key] !== undefined && value[key] !== 0) throw new KJValidationError('Contour sources do not support polyline widths')
    return { point: value.point, ...(value.bulge === undefined ? {} : { bulge: value.bulge }) }
  })
  return normalizeVertices(vertices,maximum)
}

function sourceContour(entity: KJReadonlyObjectRecord, tol: number): { contour: KJPlanarContour; sourceBoundaryError: number } {
  validateContourEntity(entity)
  const payload=entity.payload
  if (entity.type === 'CIRCLE') {
    const center = payload.center
    if (!Array.isArray(center) || center.length !== 3 || center[2] !== 0) throw new KJValidationError('Contour circles require an XY center')
    const x = finite(center[0], 'Circle center x'), y = finite(center[1], 'Circle center y'), radius = finite(payload.radius, 'Circle radius')
    if (radius <= 0) throw new KJValidationError('Contour circles require a positive radius')
    const positiveX = x + radius, negativeX = x - radius
    // At large world coordinates, adding a small radius can round either endpoint.
    // The two horizontal endpoint errors bound circle Hausdorff distance:
    // |center drift| + |radius drift| equals max(|positive error|, |negative error|).
    const measuredRadialError = Math.max(Math.abs(additionResidual(x, radius, positiveX)), Math.abs(additionResidual(x, -radius, negativeX)))
    const radialError = measuredRadialError === 0 ? 0 : adjacentPositive(measuredRadialError, true)
    if (radialError > tol) throw new KJValidationError('Circle contour endpoints cannot preserve the source radius within the requested tolerance', { radius, tolerance: tol, radialError })
    return { contour: { closed: true, vertices: [{ point: [positiveX, y, 0], bulge: 1 }, { point: [negativeX, y, 0], bulge: 1 }] }, sourceBoundaryError: radialError }
  }
  return { contour: polylineContour(payload), sourceBoundaryError: 0 }
}

export interface KJNetworkSelection {
  readonly expectedRevision: number
  readonly ids: readonly string[]
}

export interface KJNetworkPreview {
  readonly revision: number
  readonly units: string
  /** One ID per graph source, repeated for spans from a polyline. */
  readonly sourceIds: readonly string[]
  /** Outgoing polyline vertex index, or zero for a standalone curve. */
  readonly segmentIndices: readonly number[]
  readonly graph: KJAlgebraicNetwork
}

/** Read an arrangement without modifying its source entities. ARC angles
 * are in SDK radians. Use graph.angleBounds to inspect endpoint witnesses. */
export async function previewAlgebraicNetwork(document: KJDocument, input: KJNetworkSelection,
    options: KJNetworkOptions = {}): Promise<KJNetworkPreview> {
  const {revision,sourceIds,segmentIndices,curves}=algebraicInput(()=>{
    const limit=networkData(input,options)
    keys(input,['expectedRevision','ids'],'Network preview')
    const {expectedRevision:revision,ids}=input
    if (!Number.isSafeInteger(revision) || revision<0) throw new KJValidationError('Expected a nonnegative revision')
    assertRevision(document,revision)
    if (!Array.isArray(ids) || !ids.length || new Set(ids).size!==ids.length)
      throw new KJValidationError('Expected distinct curve IDs')
    if (ids.length>limit) algebraicLimit('A network accepts at most '+limit+' curves')
    const sourceIds: string[]=[], segmentIndices: number[]=[], curves: KJNetworkSource[]=[]
    const owners=new Set()
    for (const id of ids) {
      if (typeof id!=='string' || !id.trim()) throw new KJValidationError('Invalid curve ID')
      const entity=document.getObject(id)
      if (!entity || entity.kind!=='entity' || entity.erased)
        throw new KJValidationError('Curve is missing or erased')
      owners.add(entity.ownerId)
      if (owners.size>1) throw new KJValidationError('Network sources must have the same owner')
      validatePlanarAttributes(entity.payload,entity.type==='POLYLINE' || entity.type==='LWPOLYLINE')
      const p=entity.payload
      const append=(curve: KJNetworkSource,i=0)=>{
        if (curves.length>=limit) algebraicLimit('A network accepts at most '+limit+' spans')
        sourceIds.push(id)
        segmentIndices.push(i)
        curves.push(curve)
      }
      switch (entity.type) {
        case 'LINE':
          append({start:algebraicXY(p.start),end:algebraicXY(p.end),bulge:0})
          break
        case 'CIRCLE':
          append(normalizeCircle({center:p.center,radius:p.radius,clockwise:false}))
          break
        case 'ARC': {
          const clockwise=p.clockwise===undefined ? false : p.clockwise
          const circle=normalizeCircle({center:p.center,radius:p.radius,clockwise})
          const startAngle=finite(p.startAngle,'ARC start angle',Number.MAX_VALUE)
          const endAngle=finite(p.endAngle,'ARC end angle',Number.MAX_VALUE)
          const original=resolveArcDegrees(entity.source,p,startAngle,endAngle)
          // These ordinary octant values already have exactly the same
          // turn fraction in SDK radians. Keep existing graph encodings.
          for (const key of ['startAngleDegrees','endAngleDegrees'] as const) {
            const d=original[key]
            if (d!==undefined && Math.abs(d)<=360 && d%45===0) delete original[key]
          }
          append({...circle,startAngle,endAngle,...original})
          break
        }
        case 'POLYLINE':
        case 'LWPOLYLINE': {
          if (entity.type==='POLYLINE' && Array.isArray(p.vertices)) {
            for (const vertex of p.vertices) {
              if (vertex?.dxfFlags!==undefined && vertex.dxfFlags!==0)
                throw new KJValidationError('Expected ordinary 2D POLYLINE vertices')
            }
          }
          if (p.closed!==undefined && typeof p.closed!=='boolean') throw new KJValidationError('Invalid closure flag')
          const vertices=polylineVertices(p,limit+(p.closed ? 0 : 1))
          for (let i=0;i<vertices.length-(p.closed ? 0 : 1);i++) {
            const {point:start,bulge}=vertices[i]!
            append({start,end:vertices[(i+1)%vertices.length]!.point,bulge:bulge??0},i)
          }
          break
        }
        default: throw new KJValidationError('Expected LINE, ARC, CIRCLE, LWPOLYLINE or 2D POLYLINE')
      }
    }
    return {revision,sourceIds,segmentIndices,curves}
  })
  // Inspection reports regions from these walks. Audit the graph before
  // handing it to the document consumer, even for a small selection.
  const {network:graph}=await computeAuditedAlgebraicNetwork(curves,options)
  assertRevision(document,revision)
  return deepFreeze({revision,units:document.header.units,sourceIds,segmentIndices,graph}) as KJNetworkPreview
}

export interface KJRegionSelection {
  readonly fillRule: KJRegionFillRule
  /** A drawing CIRCLE is counterclockwise. Polyline winding is retained. */
  readonly ids: readonly string[]
}

export interface KJAlgebraicPreviewRequest {
  readonly expectedRevision: number
  readonly operation: KJRegionOperation
  readonly operands: readonly [KJRegionSelection,KJRegionSelection]
}

export interface KJAlgebraicPreview {
  readonly revision: number
  readonly units: string
  readonly sourceIds: readonly string[]
  readonly graph: KJAlgebraicRegion
}

/** Read-only region preview from a drawing. Keeps CIRCLE centers and radii
 * in world coordinates and never commits rounded replacement entities. */
export async function previewAlgebraicRegion(document: KJDocument, input: KJAlgebraicPreviewRequest,
    options: KJContourBackendOptions = {}): Promise<KJAlgebraicPreview> {
  const {operation,expectedRevision,sourceIds,operands} = algebraicInput(() => {
    plainData(input,ARRANGEMENT_NODES)
    keys(input,['operation','expectedRevision','operands'],'Algebraic preview')
    const {operation,expectedRevision,operands}=input
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision<0 || !regionOperation(operation)
        || !Array.isArray(operands) || operands.length!==2)
      throw new KJValidationError('Expected a revision, Boolean operation and two selections')
    assertRevision(document,expectedRevision)
    const owners=new Set(), sourceIds: string[]=[]
    let count=0
    const read=(selection: KJRegionSelection): KJRegionOperand => {
      keys(selection,['fillRule','ids'],'Region selection')
      const {fillRule,ids}=selection
      if ((fillRule!=='evenodd' && fillRule!=='nonzero') || !Array.isArray(ids) ||
          ids.length>arrangementSpanLimit/2 || new Set(ids).size!==ids.length)
        throw new KJValidationError('Expected a fill rule and distinct IDs within each operand')
      const contours=ids.map(id=>{
        if (typeof id!=='string' || !id.trim()) throw new KJValidationError('Invalid contour ID')
        const entity=document.getObject(id)
        if (!entity) throw new KJValidationError('Contour source is missing or erased')
        owners.add(entity.ownerId)
        if (owners.size>1) throw new KJValidationError('Contour sources must have the same owner')
        sourceIds.push(id)
        validateContourEntity(entity)
        const source=entity.type==='CIRCLE'
          ? normalizeCircle({center:entity.payload.center,radius:entity.payload.radius,clockwise:false})
          : polylineContour(entity.payload,arrangementSpanLimit)
        count+='center' in source ? 2 : source.vertices.length
        if (count>arrangementSpanLimit) algebraicLimit('Region request exceeds '+arrangementSpanLimit+' total vertices')
        return source
      })
      return {fillRule,contours}
    }
    return {operation,expectedRevision,sourceIds,operands:[read(operands[0]),read(operands[1])] as const}
  })
  const graph=await constructRegion({operation,operands},options)
  assertRevision(document,expectedRevision)
  return deepFreeze({revision:expectedRevision,units:document.header.units,sourceIds,graph}) as KJAlgebraicPreview
}

function assertRevision(document: KJDocument, revision: number): void {
  if (document.revision !== revision) throw new KJRevisionConflictError(revision, document.revision, { documentId: document.id })
}

function sources(document: KJDocument, request: KJPlanarContourEditRequest): { entities: KJReadonlyObjectRecord[]; contours: KJPlanarContour[]; style: KJObjectPayload; sourceBoundaryError: number; backendTolerance: number } {
  assertRevision(document, request.expectedRevision)
  const state = document.snapshot()
  if (state.header.units !== request.units) throw new KJValidationError('Contour edit units do not match the drawing', { expected: request.units, actual: state.header.units })
  const entities = request.ids.map(id => {
    const entity = document.getObject(id)
    if (!entity) throw new KJValidationError(`Contour source is missing or erased: ${id}`)
    return entity
  })
  const tol = tolerance(request.tolerance)
  const converted = entities.map(entity => sourceContour(entity, tol))
  const contours = converted.map(source => source.contour)
  const sourceBoundaryError = Math.max(...converted.map(source => source.sourceBoundaryError))
  if (sourceBoundaryError > 0) {
    // Intersections near tangency can amplify source quantization arbitrarily;
    // subtracting the input error from the backend budget cannot bound that.
    if (request.operation !== 'offset' || entities.length !== 1) throw new KJValidationError('Inexact CIRCLE conversion is supported only for a single-source offset; boolean and multi-source operations require exactly representable circle endpoints', { sourceBoundaryError, operation: request.operation, sourceCount: entities.length })
    const distance = finite(request.distance, 'Contour offset distance')
    const resultRadius = (entities[0]!.payload.radius as number) + distance
    if (distance < 0 && Math.abs(resultRadius) <= sourceBoundaryError) throw new KJValidationError('CIRCLE erosion is within the source conversion uncertainty at the disappearance threshold', { sourceBoundaryError, radius: entities[0]!.payload.radius, distance, resultRadius })
  }
  const backendTolerance = sourceBoundaryError === 0 ? tol : adjacentPositive(tol - sourceBoundaryError, false)
  if (backendTolerance < 1e-9) throw new KJValidationError('Source conversion leaves less than the minimum native tolerance budget', { tolerance: tol, sourceBoundaryError, backendTolerance })
  const styleOf = (entity: KJReadonlyObjectRecord): KJObjectPayload => Object.fromEntries(STYLE_KEYS.filter(key => entity.payload[key] !== undefined).map(key => [key, clone(entity.payload[key])]))
  const style = styleOf(entities[0]!)
  if (style.layerId === undefined && state.tables.layers.currentId) style.layerId = state.tables.layers.currentId
  if (!style.layerId) throw new KJValidationError('Contour source requires a valid drawing layer')
  const layer = document.getObject(style.layerId)
  if (!layer || layer.type !== 'LAYER' || layer.payload.locked === true || layer.payload.frozen === true || layer.payload.visible === false) throw new KJValidationError('Contour destination layer must exist and be visible, thawed and unlocked')
  for (const entity of entities) {
    const ownStyle = styleOf(entity)
    if (ownStyle.layerId === undefined && state.tables.layers.currentId) ownStyle.layerId = state.tables.layers.currentId
    if (entity.ownerId !== entities[0]!.ownerId || stableHash(ownStyle) !== stableHash(style)) throw new KJValidationError('Contour sources must have the same owner and compatible drawing styles')
  }
  return { entities, contours, style, sourceBoundaryError, backendTolerance }
}

async function prepare(document: KJDocument, input: KJPlanarContourEditRequest, options: KJContourBackendOptions): Promise<{ request: KJPlanarContourEditRequest; preview: KJPlanarContourPreview; entities: KJReadonlyObjectRecord[]; style: KJObjectPayload }> {
  const request = normalizeEditRequest(input), read = sources(document, request)
  const geometry = await computePlanarContours({ operation: request.operation, contours: read.contours, ...(request.distance === undefined ? {} : { distance: request.distance }), tolerance: read.backendTolerance }, options)
  assertRevision(document, request.expectedRevision)
  if (request.expectedGeometryDigest !== undefined && request.expectedGeometryDigest !== geometry.receipt.geometryDigest) throw new KJValidationError('Contour geometry differs from the reviewed preview')
  const receipt = { ...geometry.receipt, tolerance: tolerance(request.tolerance), sourceBoundaryError: read.sourceBoundaryError, backendTolerance: read.backendTolerance }
  const preview = deepFreeze({ ...geometry, receipt, sourceIds: [...request.ids], sourceDigest: stableHash(read.entities), units: request.units, revisionBefore: request.expectedRevision }) as KJPlanarContourPreview
  return { request, preview, ...read }
}

/** Read-only preview: source records, revision, serialization and undo history are unchanged. */
export async function previewPlanarContourEdit(document: KJDocument, request: KJPlanarContourEditRequest, options: KJContourBackendOptions = {}): Promise<KJPlanarContourPreview> {
  return (await prepare(document, request, options)).preview
}

/** Preserve every source; create all result rings as native bulged polylines in one transaction. */
export async function applyPlanarContourEdit(document: KJDocument, input: KJPlanarContourEditRequest, options: KJPlanarContourApplyOptions = {}): Promise<KJPlanarContourEditResult> {
  keys(options, ['wasmBytes', 'wasmUrl', 'author', 'commandEnvelope'], 'Contour apply options')
  const { author, commandEnvelope, ...backendOptions } = options
  if (commandEnvelope != null) keys(commandEnvelope, ['id', 'schema', 'schemaVersion', 'origin'], 'Contour command envelope provenance')
  const { request, preview, entities, style } = await prepare(document, input, backendOptions)
  if (preview.contours.length === 0) {
    assertRevision(document, request.expectedRevision)
    return deepFreeze({ ...preview, resultIds: [], revisionAfter: document.revision }) as KJPlanarContourEditResult
  }
  const commandId = request.operation === 'offset' ? 'CONTOUROFFSET' : 'CONTOURBOOLEAN'
  const resultIds = await document.transact('Create planar contour result', transaction => {
    const scope = createCommandEditScope(transaction, commandId)
    if (stableHash(request.ids.map(id => transaction.getObject(id))) !== preview.sourceDigest) throw new KJValidationError('Contour source records changed before commit')
    const ids = preview.contours.map(contour => scope.transaction.createEntity('LWPOLYLINE', {
      ...clone(style), closed: true, elevation: 0, normal: [0, 0, 1],
      vertices: contour.vertices.map(vertex => ({ point: [...vertex.point], bulge: vertex.bulge ?? 0, startWidth: 0, endWidth: 0 })),
    }, { ownerId: entities[0]!.ownerId, source: { derivedFromIds: [...request.ids], contourOperation: request.operation, geometryDigest: preview.receipt.geometryDigest } }).id)
    scope.validate()
    return ids
  }, {
    expectedRevision: request.expectedRevision, author, source: `command:${commandId}`,
    metadata: {
      commandId,
      commandEnvelopeId: commandEnvelope?.id ?? null,
      commandProtocol: commandEnvelope ? `${commandEnvelope.schema}@${commandEnvelope.schemaVersion}` : null,
      commandOrigin: commandEnvelope?.origin ?? null,
      sourceIds: [...request.ids], geometryReceipt: clone(preview.receipt),
    },
  })
  return deepFreeze({ ...preview, resultIds, revisionAfter: request.expectedRevision + 1 }) as KJPlanarContourEditResult
}

/** One read-only operation on the entire preceding filled region. */
export type KJPlanarContourStep =
  | { readonly operation: 'offset'; readonly distance: number }
  | { readonly operation: Exclude<KJPlanarContourOperation, 'offset'>; readonly operand: KJPlanarContour }

export interface KJPlanarContourSequence {
  readonly initial: readonly KJPlanarContour[]
  readonly steps: readonly KJPlanarContourStep[]
  /** Per-step precision budget in drawing units. */
  readonly tolerance?: number
  /** Optional cap on summed output frame error, excluding construction error. */
  readonly translationBudget?: number
}

export interface KJPlanarContourSequenceResult {
  readonly geometry: KJPlanarContourGeometry
  readonly steps: readonly KJPlanarContourReceipt[]
  /** Null when the selected backend lacks the optional measurement. */
  readonly translationErrorSum: number | null
}

/**
 * Compute a series without modifying the caller's document or dropping islands.
 * A failure reports the zero-based step. The translation sum is a cost counter,
 * not a positional bound on a later, potentially ill-conditioned construction.
 */
export async function computePlanarContourSequence(input: KJPlanarContourSequence, options: KJContourBackendOptions = {}): Promise<KJPlanarContourSequenceResult> {
  plainData(input)
  keys(input, ['initial', 'steps', 'tolerance', 'translationBudget'], 'Contour sequence')
  const tol = tolerance(input.tolerance)
  const limit = input.translationBudget === undefined ? undefined : finite(input.translationBudget, 'Translation budget')
  if (limit !== undefined && limit < 0) throw new KJValidationError('Translation budget must be nonnegative')
  if (!Array.isArray(input.initial) || !input.initial.length || !Array.isArray(input.steps) || !input.steps.length || input.steps.length > 128) throw new KJValidationError('A sequence needs input contours and 1-128 steps')
  // Snapshot all operands before the first await, even the last cutter.
  const plan = clone(input)
  let contours: readonly KJPlanarContour[] = plan.initial
  const steps: KJPlanarContourReceipt[] = []
  let geometry: KJPlanarContourGeometry | undefined
  let translationErrorSum: number | null = 0
  for (const [index, step] of plan.steps.entries()) {
    try {
      keys(step, ['operation', 'operand', 'distance'], 'Contour step')
      const offset = operation(step.operation) === 'offset'
      if (!contours.length) throw new KJValidationError('The previous result is empty')
      if (!offset && (contours.length !== 1 || geometry?.contours[0]?.hole)) throw new KJValidationError('A Boolean step needs exactly one filled exterior without holes')
      if (offset ? Object.hasOwn(step, 'operand') : Object.hasOwn(step, 'distance')) throw new KJValidationError('Unexpected argument for this step')
      geometry = await computePlanarContours(step.operation === 'offset'
        ? { operation: step.operation, contours, distance: step.distance, tolerance: tol }
        : { operation: step.operation, contours: [contours[0]!, step.operand], tolerance: tol }, options)
      const error = geometry.receipt.validation?.maxTranslationError
      if (error === undefined || translationErrorSum === null) translationErrorSum = null
      else {
        const sum: number = translationErrorSum + error
        translationErrorSum = additionResidual(translationErrorSum, error, sum) > 0 ? adjacentPositive(sum, true) : sum
      }
      if (limit !== undefined && (translationErrorSum === null || translationErrorSum > limit)) throw new KJValidationError('The sequence translation budget cannot be met or measured')
      steps.push(geometry.receipt)
      contours = geometry.contours.map(({ closed, vertices }) => ({ closed, vertices }))
    } catch (error) {
      throw new KJValidationError(`Contour step ${index + 1} refused: ${error instanceof Error ? error.message : String(error)}`, {
        stepIndex: index, completedSteps: steps.length,
        diagnostic: error instanceof KJValidationError ? error.details : null,
      })
    }
  }
  return deepFreeze({ geometry: geometry!, steps, translationErrorSum }) as KJPlanarContourSequenceResult
}

export interface KJPlanarReadbackReport {
  /** Only certifies that the same oriented XY/bulge cycles were recovered. */
  readonly status: 'verified_checked' | 'unverified'
  readonly checksPassed: readonly string[]
  readonly omitted: readonly string[]
  readonly missingExpected: readonly number[]
  readonly unmatchedReadback: readonly number[]
}

/**
 * Compare native cycles after decoding a file. Accept new IDs, a different ring
 * order or a cyclic start shift. Any coordinate, winding or bulge change needs
 * further review, even if a renderer would hide it. No fuzzy vertex snapping.
 */
export function comparePlanarContourReadback(expected: readonly KJPlanarContour[], reopened: readonly KJPlanarContour[]): KJPlanarReadbackReport {
  function cycles(input: readonly KJPlanarContour[]): string[] {
    plainData(input, 300000)
    if (!Array.isArray(input) || input.length > MAX_RESULT_CONTOURS) throw new KJValidationError('Readback exceeds ring count or has invalid structure')
    let total = 0
    return input.map(ring => {
      if (ring?.closed !== true) throw new KJValidationError('Readback requires explicitly closed contours')
      // Native KJD and decoded DXF LWPOLYLINE vertices also carry widths.
      // This profile only certifies the oriented centreline.
      if (!Array.isArray(ring.vertices)) throw new KJValidationError('Invalid readback vertices')
      const v = normalizeVertices(ring.vertices.map((vertex: unknown) => {
        keys(vertex, ['point', 'bulge', 'startWidth', 'endWidth'], 'Readback vertex')
        return { point: vertex.point, bulge: vertex.bulge }
      }), MAX_RESULT_VERTICES)
      total += v.length
      if (total > MAX_RESULT_VERTICES) throw new KJValidationError('Readback exceeds the vertex budget')
      const positions = new Set<string>()
      let start = 0
      for (let i = 0; i < v.length; i++) {
        const [x, y] = v[i]!.point
        const key = x + ',' + y
        if (positions.has(key)) throw new KJValidationError('Readback requires rings without repeated vertices')
        positions.add(key)
        const [u, w] = v[start]!.point
        if (x < u || (x === u && y < w)) start = i
      }
      return JSON.stringify(v.slice(start).concat(v.slice(0, start)).map(({ point, bulge }) => [point[0], point[1], bulge]))
    })
  }
  const before = cycles(expected), after = cycles(reopened)
  const available = new Map<string, number[]>()
  for (const [index, cycle] of after.entries()) {
    const bucket = available.get(cycle) ?? []
    bucket.push(index)
    available.set(cycle, bucket)
  }
  const missingExpected: number[] = []
  for (const [index, cycle] of before.entries()) {
    if (available.get(cycle)?.pop() === undefined) missingExpected.push(index)
  }
  const unmatchedReadback = Array.from(available.values()).flat().sort((a,b) => a-b)
  const matched = !unmatchedReadback.length && !missingExpected.length
  return deepFreeze({
    status: matched ? 'verified_checked' : 'unverified',
    checksPassed: ['closed-xy', 'finite-vertices', ...(matched ? ['exact-oriented-bulge-cycles'] : [])],
    omitted: ['source-validity', 'units', 'widths', 'styles', 'independent-set-equivalence'],
    missingExpected, unmatchedReadback,
  }) as KJPlanarReadbackReport
}

/** Independently compare a regularized Boolean result with the supplied
 * binary64 source rings. Supports up to 128 line and native circular
 * arc edges in total. No tolerance-based snapping. */
export function certifyPlanarBoolean(input: KJPlanarContourRequest, contours: readonly KJPlanarContour[]): KJPlanarBooleanCertificate {
  try {
    plainData(input, 4096)
    plainData(contours, 4096)
    input = clone(input)
    contours = clone(contours)
  } catch {
    return {status:'unverified', reason:'invalid-data', slabs:0, checksPassed:[], omitted:['exact-set-equivalence']}
  }
  return checkExactBoolean(input, contours)
}
