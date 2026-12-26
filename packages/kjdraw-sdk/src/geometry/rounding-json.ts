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
  for (const [token] of data.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]|-?\d+(?:\.\d+)?(?:[Ee][+-]?\d+)?/g)) {
    if (token === '{') {
      if (objects.length > 12) throw new KJValidationError('Contour JSON exceeds the data traversal budget')
      objects.push(new Set())
    } else if (token === '}') objects.pop()
    else if (token.endsWith(':')) {
      const key: string = JSON.parse(token.slice(0,-1))
      const keys = objects[objects.length-1]!
      if (keys.has(key)) throw new KJValidationError('Duplicate planar JSON field')
      keys.add(key)
    } else if (!token.startsWith('"') && Number(token) === 0 && /[1-9]/.test(token.split(/[Ee]/)[0]!)) {
      throw new KJValidationError('Planar JSON number underflows binary64')
    }
  }
  return parsed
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
  const layouts = spaces.layoutIds.map(id => record(objects[id])).filter(layout => record(layout.payload).blockRecordId === model)
  if (layouts.length !== 1 || layouts[0]!.name !== 'Model') invalid()
  let count = 0
  for (const [id,entry] of Object.entries(objects)) {
    const item = record(entry)
    if (item.id !== id) invalid()
    if (item.type === 'BLOCK_RECORD' && (!registered.includes(id) || !Array.isArray(record(item.payload).entityIds))) invalid()
    if (item.kind !== 'entity') continue
    const payload = record(item.payload)
    if (item.erased !== false || payload.contractVersion !== 1 || ++count > 65) invalid()
    if (item.type === 'INSERT') continue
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
  return count
}
