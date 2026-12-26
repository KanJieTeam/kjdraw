import { KJValidationError } from '../errors.js'
import { KJD_SCHEMA, KJD_SCHEMA_VERSION } from '../constants.js'

// JSON.parse takes the last duplicate member. An independent reader may
// choose the first, including when a key is spelled with Unicode escapes.
// Scan only after the standard parser has established valid token syntax.
export function parseRoundingJSON(data: string): unknown {
  if (typeof data !== 'string' || data.length > 4*1024*1024) throw new KJValidationError('Expected bounded original contour text')
  let parsed: unknown
  try { parsed = JSON.parse(data) }
  catch { throw new KJValidationError('Expected valid planar JSON') }
  const objects: Set<string>[] = []
  const path: string[] = []
  for (const [token] of data.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]|-?\d+(?:\.\d+)?(?:[Ee][+-]?\d+)?/g)) {
    if (token === '{') {
      if (objects.length > 12) throw new KJValidationError('Contour JSON exceeds the data traversal budget')
      objects.push(new Set())
      path.push('')
    } else if (token === '}') {
      objects.pop()
      path.pop()
    } else if (token.endsWith(':')) {
      const key: string = JSON.parse(token.slice(0,-1))
      const keys = objects[objects.length-1]!
      if (keys.has(key)) throw new KJValidationError('Duplicate planar JSON field')
      keys.add(key)
      path[path.length-1] = key
    } else if (!token.startsWith('"')) {
      const value = Number(token)
      if (value === 0 && /[1-9]/.test(token.split(/[Ee]/)[0]!))
        throw new KJValidationError('Planar JSON number underflows binary64')
      // Discrete KJD fields and identity transforms require exact unity.
      // When binary64 gives one, the decimal is exactly one iff the
      // significand is a power of ten. Coordinates retain f64 semantics.
      if (value === 1 && requiresExactOne(parsed,path) &&
          !/^0*10*$/.test(token.split(/[Ee]/)[0]!.replace('.','')))
        throw new KJValidationError('Expected an exact unit value for planar KJD ' + path.at(-1))
    }
  }
  return parsed
}

function requiresExactOne(parsed: unknown, path: string[]) {
  if (path.length === 1) return path[0] === 'schemaVersion'
  if (path.length !== 4 || path[0] !== 'objects' || path[2] !== 'payload') return false
  const key = path[3]!
  if (!['contractVersion','normal','dxfFlags','scale'].includes(key)) return false
  const entries = record(record(parsed).objects)
  const entry = record(entries[path[1]!])
  return entry.kind === 'entity' && (key !== 'scale' || entry.type === 'INSERT')
}

function invalid(): never {
  throw new KJValidationError('Expected standalone native KJD with explicit units, model space and entity contracts')
}

function record(value: unknown): Record<string,unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid()
  return value as Record<string,unknown>
}

// The general KJD reader also accepts legacy scenes and migrates old
// payloads. A standalone replay cannot infer units or default missing data.
export function checkRoundingKJD(value: unknown, units: string) {
  const state = record(value)
  if (state.schema !== KJD_SCHEMA || state.schemaVersion !== KJD_SCHEMA_VERSION ||
      record(state.header).units !== units) invalid()
  const spaces = record(state.spaces), objects = record(state.objects)
  const model = spaces.modelSpaceId, paper = spaces.paperSpaceIds
  const registered = record(record(state.tables).blockRecords).recordIds
  if (typeof model !== 'string' || !Array.isArray(paper) || paper.includes(model) ||
      !Array.isArray(registered) || !registered.includes(model) || !Array.isArray(spaces.layoutIds)) invalid()
  const block = record(objects[model])
  if (block.name !== '*MODEL_SPACE' || block.type !== 'BLOCK_RECORD' || block.erased !== false ||
      record(block.payload).isSpace !== true) invalid()
  // A frame definition must remain a block on every replay. A layout
  // reference would also expose its rings through model or paper space.
  if (paper.some(id => typeof id !== 'string')) invalid()
  const spaceIds = new Set<string>([model,...paper])
  if (spaceIds.size !== paper.length+1) invalid()
  const linked = new Set<string>()
  for (const id of spaces.layoutIds) {
    if (typeof id !== 'string') invalid()
    const layout = record(objects[id])
    const owner = record(layout.payload).blockRecordId
    if (layout.type !== 'LAYOUT' || layout.erased !== false || typeof owner !== 'string' ||
        !spaceIds.has(owner) || linked.has(owner) || (owner === model && layout.name !== 'Model')) invalid()
    linked.add(owner)
  }
  if (!linked.has(model)) invalid()
  const definitions: string[] = []
  let count = 0
  for (const [id,entry] of Object.entries(objects)) {
    const item = record(entry)
    if (item.id !== id) invalid()
    if (item.type === 'BLOCK_RECORD' && (!registered.includes(id) || !Array.isArray(record(item.payload).entityIds))) invalid()
    if (item.type === 'LAYOUT' && item.erased === false) {
      const owner = record(item.payload).blockRecordId
      if (typeof owner !== 'string') invalid()
      spaceIds.add(owner)
    }
    if (item.kind !== 'entity') continue
    const payload = record(item.payload)
    if (item.erased !== false || payload.contractVersion !== 1 || ++count > 65) invalid()
    if (item.type === 'INSERT') {
      if (typeof payload.blockRecordId !== 'string') invalid()
      definitions.push(payload.blockRecordId)
      continue
    }
    if (item.type !== 'LWPOLYLINE')
      throw new KJValidationError('Only planar LWPOLYLINE entities and a frame INSERT are supported')
    if (payload.closed !== true || !Array.isArray(payload.vertices)) invalid()
    for (const vertex of payload.vertices) {
      const v = record(vertex)
      if (Object.keys(v).some(key => !['point','bulge','startWidth','endWidth'].includes(key)) ||
          !Array.isArray(v.point) || v.point.length !== 3 || v.point.some(x => typeof x !== 'number') ||
          v.point[2] !== 0 || [v.bulge,v.startWidth,v.endWidth].some(x => x !== undefined && x !== 0)) invalid()
    }
  }
  for (const id of definitions) {
    if (spaceIds.has(id)) invalid()
    // The DXF writer emits these flags on the referenced block. A frame
    // must remain a local definition with group 70 equal to zero.
    const definition = record(objects[id]), name = definition.name
    // KJD references a block by ID. A DXF round trip resolves it by
    // name and routes reserved aliases directly to model or paper space.
    if (typeof name !== 'string' || !name || name.trim() !== name ||
        /[\x00-\x1f\x7f]/.test(name) || name.startsWith('*') ||
        /^\$(?:MODEL_SPACE|PAPER_SPACE(?:_?\d+)?)$/.test(name.toUpperCase())) invalid()
    const flags = record(definition.payload).dxfFlags
    if (flags !== undefined && flags !== 0) invalid()
  }
  return count
}
