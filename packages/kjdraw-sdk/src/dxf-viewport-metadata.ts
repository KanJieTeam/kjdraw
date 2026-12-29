import { KJValidationError } from './errors.js'
import type { KJDocumentState } from './schema.js'
import { clone, stableHash } from './utils.js'
import type { ReadonlyDeep } from './utils.js'

export const DXF_VIEWPORT_METADATA_KEY = 'dxf:viewport-metadata:v1'
export const DXF_VIEWPORT_METADATA_UNSUPPORTED_KEY = 'dxf:viewport-metadata-unsupported:v1'
interface Tag { code: number; value: string }
interface RecordData { type: string; tags: readonly Tag[] }
export interface DxfLinkedVertex {
  id: string
  index: number
  tags: readonly Tag[]
}
interface Metadata {
  linkedVertices?: DxfLinkedVertex[]
  schema: 'kjdraw.dxf.viewport-metadata.v1'
  sourceVersion: string
  rootHandle: string | null
  rootEntries: { name: string; code: number; handle: string }[]
  records: RecordData[]
  entityReferences: { handle: string; id: string }[]
  viewports: { id: string; fingerprint: string }[]
  dimensionAssociationEntities?: { id: string; fingerprint: string }[]
}
export const DXF_ALIGNED_CONTEXT = 'ACDB_ALDIMOBJECTCONTEXTDATA_CLASS'
const metadataTypes = [DXF_ALIGNED_CONTEXT, 'DICTIONARY', 'XRECORD', 'SCALE', 'VISUALSTYLE', 'DIMASSOC']
function associationFingerprint(payload: Readonly<Record<string, unknown>>, ownerId: string | null, children?: readonly DxfLinkedVertex[]): string {
  // Reactor aliases are resolved after capture. They are transport references,
  // not permission to change geometry governed by the opaque association.
  return stableHash({ ownerId, ...(children?.length ? { children } : {}), payload: Object.fromEntries(Object.entries(payload).filter(([key]) =>
    !['dxfReactorIds', 'dxfReactorReferences', 'unresolvedDxfReactorHandles'].includes(key))) })
}
const handle = (record: RecordData): string => record.tags.find(tag => tag.code === 5)?.value.toUpperCase() ?? ''
const referenceCode = (code: number): boolean => code >= 320 && code <= 369 || code >= 390 && code <= 399 || code === 480 || code === 481
const references = (record: RecordData): string[] => record.tags.filter(tag => referenceCode(tag.code) && tag.value !== '0').map(tag => tag.value.toUpperCase())
const fail = (message: string): never => { throw new KJValidationError('DXF viewport metadata: ' + message) }

function groupVertices(vertices: readonly DxfLinkedVertex[]): Map<string, DxfLinkedVertex[]> {
  const result = new Map<string, DxfLinkedVertex[]>()
  for (const link of vertices) {
    const entries = result.get(link.id) ?? []
    entries.push(link)
    result.set(link.id, entries)
  }
  return result
}

// Only the native aligned dimension context has a known class declaration.
// The accompanying dictionary and annotation scale must be in the same graph.
function validateContext(record: RecordData, types: ReadonlyMap<string, string>, blocks: ReadonlySet<string>): void {
  const classes = record.tags.filter(t => t.code === 100).map(t => t.value)
  const owner = record.tags.filter(t => t.code === 330).map(t => t.value.toUpperCase())
  const scale = record.tags.filter(t => t.code === 340)
  const block = record.tags.filter(t => t.code === 2)
  if (classes.join(',') !== 'AcDbObjectContextData,AcDbAnnotScaleObjectContextData,AcDbDimensionObjectContextData,AcDbAlignedDimensionObjectContextData' ||
      owner.length !== 2 || owner[0] !== owner[1] || types.get(owner[0]!) !== 'DICTIONARY' ||
      scale.length !== 1 || types.get(scale[0]!.value.toUpperCase()) !== 'SCALE' ||
      block.length !== 1 || !blocks.has(block[0]!.value.toUpperCase()) ||
      record.tags.some(t => referenceCode(t.code) && ![330,340].includes(t.code))) return fail('invalid aligned dimension context')
}

// A SCALE can carry application strings. Do not generalize these to handle,
// coordinate or control codes, which require their own interpretation.
function validateXdata(record: RecordData): void {
  const start = record.tags.findIndex(tag => tag.code >= 1000)
  if (start < 0) return
  const tail = record.tags.slice(start)
  const utf8 = new TextEncoder()
  if (record.type !== 'SCALE' || tail[0]!.code !== 1001 || !/^[A-Za-z_][A-Za-z0-9_]{0,30}$/.test(tail[0]!.value) ||
      tail.length < 2 || tail.slice(1).some(t => t.code !== 1000 || utf8.encode(t.value).length > 255) ||
      tail.reduce((size, t) => size + utf8.encode(t.value).length + 4, 0) > 16384) return fail('referenced object contains unsupported XDATA')
}

// A single ACAD_SCALELIST can contain thousands of annotation scales.
// Keep the ordinary graph limit, with a separate bounded allowance only
// for a registered scale dictionary and its directly owned scale records.
const graphLimit = 4096, scaleLimit = 12288, bytesLimit = 2 * 1024 * 1024
function checkBudget(metadata: Metadata): void {
  const size = JSON.stringify(metadata).length
  if (size > 4 * bytesLimit) return fail('reference graph exceeds total budget')
  const oversized = metadata.records.filter(r => r.tags.length > 8192)
  if (metadata.records.length <= graphLimit && size <= bytesLimit && !oversized.length) return
  const scaleRoot = metadata.rootEntries.find(e => e.name.toUpperCase() === 'ACAD_SCALELIST')?.handle
  const dictionary = metadata.records.find(r => handle(r) === scaleRoot)
  if (!dictionary || dictionary.type !== 'DICTIONARY' || oversized.some(r => r !== dictionary)) return fail('reference graph exceeds its bounded budget')
  const scales = new Set<string>()
  const firstEntry = dictionary.tags.findIndex(t => t.code === 3)
  if (firstEntry < 0 || firstEntry > 10 || !dictionary.tags.some(t => t.code === 330 && t.value.toUpperCase() === metadata.rootHandle)) return fail('invalid scale list owner')
  for (let i = firstEntry; i < dictionary.tags.length; i += 2) {
    const name = dictionary.tags[i]!, target = dictionary.tags[i + 1]
    if (name.code !== 3 || !name.value || target?.code !== 350 || scales.has(target.value.toUpperCase())) return fail('invalid scale list registration')
    scales.add(target.value.toUpperCase())
  }
  if (scales.size > scaleLimit) return fail('scale list exceeds its bounded budget')
  const ordinary = metadata.records.filter(record => {
    if (record === dictionary) return false
    if (!scales.delete(handle(record))) return true
    if (record.type !== 'SCALE' || record.tags.length > 512 || !record.tags.some(t => t.code === 330 && t.value.toUpperCase() === scaleRoot)) return fail('invalid scale list member')
    return false
  })
  if (scales.size || ordinary.length > graphLimit || JSON.stringify({ ...metadata, records: ordinary }).length > bytesLimit) return fail('reference graph exceeds its bounded budget')
}
const recordLimit = (record: RecordData): number => record.type === 'DICTIONARY' ? 2 * scaleLimit + 10 : 8192

function viewportReferences(tags: readonly Tag[]): { handle: string; type: 'DICTIONARY' | 'VISUALSTYLE' | null }[] {
  const result: { handle: string; type: 'DICTIONARY' | 'VISUALSTYLE' | null }[] = []
  let group: string | null = null
  for (const tag of tags) {
    if (tag.code === 102) {
      if (tag.value === '}') { if (!group) return fail('unbalanced reference group'); group = null }
      else {
        if (group || !['{ACAD_XDICTIONARY', '{ACAD_REACTORS'].includes(tag.value)) return fail('unsupported reference group')
        group = tag.value
      }
    } else if ((group && referenceCode(tag.code) || !group && tag.code === 348) && tag.value !== '0') {
      const key = tag.value.toUpperCase()
      if (!/^[0-9A-F]{1,32}$/.test(key)) return fail('invalid viewport reference handle')
      if (group === '{ACAD_XDICTIONARY' && tag.code !== 360 || group === '{ACAD_REACTORS' && tag.code !== 330) return fail('unsupported viewport reference code')
      result.push({ handle: key, type: group === '{ACAD_XDICTIONARY' ? 'DICTIONARY' : !group ? 'VISUALSTYLE' : null })
    }
  }
  if (group) return fail('unterminated reference group')
  return result
}

/** Capture the complete graph reached by a viewport extension or a known native
 * DIMASSOC reactor. This is preservation, not a dimension/constraint solver.
 * Values are opaque data, never executable or geological facts. */
export function captureViewportMetadata(state: ReadonlyDeep<KJDocumentState>, objects: readonly RecordData[], viewports: readonly { id: string; record: RecordData }[], dimensionAssociationRoots: readonly string[] = [], dimensionAssociationOwners: readonly string[] = [], vertexLinks: readonly DxfLinkedVertex[] = []): Metadata | null {
  const roots: string[] = [...dimensionAssociationRoots], owners: Metadata['viewports'] = []
  for (const item of viewports) {
    const linked = viewportReferences(item.record.tags)
    roots.push(...linked.map(reference => reference.handle))
    if (linked.length) owners.push({ id: item.id, fingerprint: stableHash(state.objects[item.id]!.payload) })
  }
  if (!roots.length) return null
  const byHandle = new Map<string, RecordData>()
  for (const record of objects) {
    const key = handle(record)
    if (!key) continue
    if (byHandle.has(key)) return fail('duplicate source object handle')
    byHandle.set(key, record)
  }
  const entityHandles = new Map<string, string>()
  for (const object of Object.values(state.objects)) {
    const source = object.source && typeof object.source === 'object' ? (object.source as Readonly<Record<string, unknown>>).originalHandle : undefined
    if (object.kind !== 'entity' || typeof source !== 'string' || !source) continue
    const key = source.toUpperCase()
    entityHandles.set(key, entityHandles.has(key) ? '' : object.id)
  }
  const vertices = new Map<string, DxfLinkedVertex>()
  for (const vertex of vertexLinks) {
    const key = vertex.tags.find(t => t.code === 5)?.value.toUpperCase()
    if (!key || vertices.has(key) || byHandle.has(key) || entityHandles.has(key)) return fail('ambiguous VERTEX reference')
    vertices.set(key, vertex)
  }
  const linkedVertices = new Map<string, DxfLinkedVertex>()
  const selected = new Map<string, RecordData>(), entityReferences = new Map<string, string>()
  let rootHandle: string | null = null
  const visit = (key: string, depth = 0): void => {
    if (depth > 64) return fail('reference graph nesting exceeds 64')
    if (key === '0' || selected.has(key) || entityReferences.has(key) || key === rootHandle) return
    if (!/^[0-9A-F]{1,32}$/.test(key)) return fail('invalid reference handle')
    const entityId = entityHandles.get(key)
    if (entityId) { entityReferences.set(key, entityId); return }
    const vertex = vertices.get(key)
    if (vertex) {
      if (linkedVertices.has(key)) return
      linkedVertices.set(key, vertex)
      for (const ref of references({ type: 'VERTEX', tags: vertex.tags })) visit(ref, depth + 1)
      return
    }
    const record = byHandle.get(key)
    if (!record) return fail('referenced object is unavailable')
    if (!metadataTypes.includes(record.type)) return fail('referenced object type is unsupported: ' + record.type)
    if (record.type === 'DIMASSOC' && record.tags.some(tag => [301, 302].includes(tag.code) && tag.value !== '' && tag.value !== '0')) return fail('external dimension association cannot be resolved locally')
    if (record.type === 'DICTIONARY' && record.tags.some(tag => tag.code === 330 && tag.value === '0')) {
      if (rootHandle && rootHandle !== key) return fail('multiple source root dictionaries')
      rootHandle = key; return
    }
    if (selected.size >= graphLimit + scaleLimit + 1 || record.tags.length > recordLimit(record)) return fail('reference graph exceeds its bounded budget')
    validateXdata(record)
    selected.set(key, record)
    for (const reference of references(record)) visit(reference, depth + 1)
  }
  roots.forEach(root => visit(root))
  // Persistent reactor hosts are not necessarily a DIMASSOC's group-331
  // geometric targets. Capture the imported hosts too; only newly copied hosts
  // should be rejected later, not original records that were missing here.
  for (const id of dimensionAssociationOwners) {
    const object = state.objects[id]
    const source = object?.source && typeof object.source === 'object' ? (object.source as Readonly<Record<string, unknown>>).originalHandle : undefined
    if (typeof source !== 'string' || entityHandles.get(source.toUpperCase()) !== id) return fail('dimension association host has no unique source alias')
    visit(source.toUpperCase())
  }
  for (const item of viewports) for (const reference of viewportReferences(item.record.tags)) {
    if (reference.type && selected.get(reference.handle)?.type !== reference.type) return fail('viewport reference needs ' + reference.type)
  }
  const rootEntries: Metadata['rootEntries'] = []
  if (rootHandle) {
    const tags = byHandle.get(rootHandle)!.tags
    for (let i = 0; i < tags.length - 1; i++) {
      const tag = tags[i]!, next = tags[i + 1]!
      if (tag.code === 3 && [350, 360].includes(next.code) && selected.has(next.value.toUpperCase())) {
        if (!tag.value || tag.value.length > 255 || tag.value.toUpperCase() === 'ACAD_LAYOUT') return fail('unsupported source root entry')
        rootEntries.push({ name: tag.value, code: next.code, handle: next.value.toUpperCase() })
      }
    }
  }
  const vertexGroups = groupVertices([...linkedVertices.values()])
  const result: Metadata = { schema: 'kjdraw.dxf.viewport-metadata.v1', sourceVersion: state.header.sourceVersion,
    rootHandle, rootEntries, records: [...selected.values()].map(record => clone(record)),
    ...(linkedVertices.size ? { linkedVertices: [...linkedVertices.values()] } : {}),
    entityReferences: [...entityReferences].map(([handle, id]) => ({ handle, id })), viewports: owners,
    ...([...selected.values()].some(record => record.type === 'DIMASSOC') ? {
      dimensionAssociationEntities: [...entityReferences.values()].map(id => ({ id, fingerprint: associationFingerprint(state.objects[id]!.payload, state.objects[id]!.ownerId, vertexGroups.get(id)) })),
    } : {}),
  }
  checkBudget(result)
  return result
}

/** Validate stored metadata again after KJD reopen or caller edits. Refuse a
 * stale/erased target rather than writing dangling handles or stripping data. */
export function prepareViewportMetadata(state: KJDocumentState): Metadata | null {
  if (state.opaquePayloads[DXF_VIEWPORT_METADATA_UNSUPPORTED_KEY] != null) return fail('unsupported source metadata is preserved for viewing but cannot be safely exported')
  const input = state.opaquePayloads[DXF_VIEWPORT_METADATA_KEY]
  if (input == null) return null
  if (JSON.stringify(input).length > 4 * bytesLimit) return fail('stored graph exceeds total budget')
  const metadata = input as Metadata
  if (metadata.schema !== 'kjdraw.dxf.viewport-metadata.v1' || !Array.isArray(metadata.records) || metadata.records.length > graphLimit + scaleLimit + 1 ||
      !Array.isArray(metadata.viewports) || !Array.isArray(metadata.entityReferences) || !Array.isArray(metadata.rootEntries)) return fail('invalid stored graph')
  if (typeof metadata.sourceVersion !== 'string' || metadata.sourceVersion !== state.header.sourceVersion) return fail('stored source version is inconsistent')
  if (metadata.rootHandle !== null && (typeof metadata.rootHandle !== 'string' || !/^[0-9A-F]{1,32}$/.test(metadata.rootHandle))) return fail('invalid root handle')
  const handles = new Set<string>()
  const types = new Map<string, string>()
  const occupied = new Set(Object.values(state.objects).map(object => object.handle))
  for (const record of metadata.records) {
    if (!metadataTypes.includes(record.type) || !Array.isArray(record.tags) || record.tags.length > recordLimit(record) ||
        record.tags.some(tag => !tag || !Number.isInteger(tag.code) || tag.code <= 0 || tag.code > 1001 || typeof tag.value !== 'string' || /[\r\n\0]/.test(tag.value))) return fail('invalid stored object record')
    if (record.type === 'DIMASSOC' && record.tags.some(tag => [301, 302].includes(tag.code) && tag.value !== '' && tag.value !== '0')) return fail('external dimension association cannot be resolved locally')
    const key = handle(record)
    if (record.tags.filter(tag => tag.code === 5).length !== 1 || !/^[0-9A-F]{1,32}$/.test(key) || handles.has(key) || occupied.has(key) || key === metadata.rootHandle) return fail('stored object handle collision')
    validateXdata(record)
    handles.add(key)
    types.set(key, record.type)
  }
  if (metadata.records.some(record => record.type === DXF_ALIGNED_CONTEXT)) {
    const blocks = new Set(state.tables.blockRecords.recordIds.map(id => state.objects[id]?.name?.toUpperCase() ?? ''))
    for (const record of metadata.records) if (record.type === DXF_ALIGNED_CONTEXT) validateContext(record, types, blocks)
  }
  const refs = new Set<string>()
  for (const reference of metadata.entityReferences) {
    const object = state.objects[reference.id]
    if (!object || object.erased || object.kind !== 'entity' || typeof reference.handle !== 'string' || !/^[0-9A-F]{1,32}$/.test(reference.handle) || refs.has(reference.handle)) return fail('reference target is erased or unavailable')
    if (handles.has(reference.handle) || reference.handle === metadata.rootHandle) return fail('stored reference handle collision')
    const originalHandle = object.source && typeof object.source === 'object' ? (object.source as Record<string, unknown>).originalHandle : undefined
    if (typeof originalHandle !== 'string' || originalHandle.toUpperCase() !== reference.handle) return fail('stored reference alias does not match its source entity')
    refs.add(reference.handle)
  }
  if (metadata.linkedVertices !== undefined) {
    if (!Array.isArray(metadata.linkedVertices) || metadata.linkedVertices.length > 4096) return fail('invalid VERTEX list')
    const slots = new Set<string>()
    const byTarget = new Map(metadata.records.filter(record => record.type === 'DIMASSOC').map(record => [
      handle(record), new Set(record.tags.filter(t => [331, 332].includes(t.code)).map(t => t.value.toUpperCase())),
    ]))
    for (const link of metadata.linkedVertices) {
      const parent = state.objects[link.id], tags = link.tags
      const owner = metadata.entityReferences.find(ref => ref.id === link.id)
      const slot = link.id + '/' + link.index
      if (!owner || parent?.type !== 'POLYLINE' || !Array.isArray(parent.payload.vertices) ||
        !Number.isInteger(link.index) || link.index < 0 || link.index >= parent.payload.vertices.length || slots.has(slot) ||
        !Array.isArray(tags) || tags.length > 64 || tags.some(t => !t || typeof t.value !== 'string' || /[\r\n\0]/.test(t.value))) return fail('invalid linked VERTEX')
      const key = tags[0]?.value.toUpperCase(), reactor = tags[2]?.value.toUpperCase()
      if (!key || !reactor || !/^[0-9A-F]{1,32}$/.test(key) || key === '0' || handles.has(key) || occupied.has(key) || refs.has(key) || key === metadata.rootHandle ||
        tags.slice(0,5).map(t => t.code).join(',') !== '5,102,330,102,330' || tags[1]?.value !== '{ACAD_REACTORS' ||
        tags[3]?.value !== '}' || tags[4]?.value.toUpperCase() !== owner.handle || types.get(reactor) !== 'DIMASSOC' ||
        !byTarget.get(reactor)?.has(key) ||
        tags.slice(5).some(t => ![100,8,6,48,67,62,10,20,30,40,41,42,70].includes(t.code))) return fail('invalid VERTEX association')
      const vertex = parent.payload.vertices[link.index] as { point?: number[] }
      const xyz = [10, 20, 30].map(code => tags.filter(t => t.code === code))
      if (!Array.isArray(vertex?.point) || xyz.some((axis, index) => axis.length !== 1 ||
        !axis[0]!.value.trim() || Number(axis[0]!.value) !== vertex.point![index])) return fail('linked VERTEX coordinates changed')
      slots.add(slot)
      handles.add(key)
    }
  }
  if (metadata.records.some(record => record.type === 'DIMASSOC')) {
    const guards = metadata.dimensionAssociationEntities
    if (!Array.isArray(guards) || guards.length !== metadata.entityReferences.length) return fail('dimension association guards are missing')
    const guardedIds = new Set<string>()
    const vertexGroups = groupVertices(metadata.linkedVertices ?? [])
    for (const guard of guards) {
      const object = state.objects[guard.id]
      if (!object || guardedIds.has(guard.id) || !metadata.entityReferences.some(reference => reference.id === guard.id) ||
          associationFingerprint(object.payload, object.ownerId, vertexGroups.get(guard.id)) !== guard.fingerprint) return fail('dimension-associated entity changed; opaque association needs a graph-aware editor')
      guardedIds.add(guard.id)
    }
    const associations = new Set(metadata.records.filter(record => record.type === 'DIMASSOC').map(handle))
    for (const object of Object.values(state.objects)) {
      if (object.erased || object.kind !== 'entity') continue
      const reactors = object.payload.dxfReactorReferences
      if (Array.isArray(reactors) && reactors.some(reference => reference && typeof reference === 'object' &&
          'metadataHandle' in reference && typeof reference.metadataHandle === 'string' && associations.has(reference.metadataHandle)) &&
          !guardedIds.has(object.id)) return fail('dimension association owner is unregistered; copied reactors need a graph-aware editor')
    }
  }
  const viewportIds = new Set<string>()
  for (const viewport of metadata.viewports) {
    const object = state.objects[viewport.id]
    if (!object || object.erased || object.type !== 'VIEWPORT' || stableHash(object.payload) !== viewport.fingerprint) return fail('viewport changed; opaque metadata needs a graph-aware editor')
    if (viewportIds.has(viewport.id)) return fail('duplicate viewport metadata owner')
    viewportIds.add(viewport.id)
    if (!Array.isArray(object.payload.rawTags)) return fail('viewport source tags are unavailable')
    for (const reference of viewportReferences(object.payload.rawTags as Tag[])) {
      if (!handles.has(reference.handle) && !refs.has(reference.handle)) return fail('viewport reference is unresolved')
      if (reference.type && types.get(reference.handle) !== reference.type) return fail('viewport reference needs ' + reference.type)
    }
  }
  for (const object of Object.values(state.objects)) {
    if (!object.erased && object.type === 'VIEWPORT' && Array.isArray(object.payload.rawTags) &&
        viewportReferences(object.payload.rawTags as Tag[]).length && !viewportIds.has(object.id)) return fail('viewport metadata owner is missing')
  }
  for (const record of metadata.records) for (const reference of references(record)) {
    if (reference !== metadata.rootHandle && !handles.has(reference) && !refs.has(reference)) return fail('stored reference is unresolved')
  }
  const names = new Set<string>()
  for (const entry of metadata.rootEntries) {
    if (typeof entry.name !== 'string' || !entry.name || entry.name.length > 255 || /[\r\n\0]/.test(entry.name) || entry.name.toUpperCase() === 'ACAD_LAYOUT' || names.has(entry.name.toUpperCase()) || ![350,360].includes(entry.code) || !handles.has(entry.handle)) return fail('invalid root registration')
    names.add(entry.name.toUpperCase())
  }
  for (const record of metadata.records) {
    if (metadata.rootHandle && record.tags.some(tag => tag.code === 330 && tag.value.toUpperCase() === metadata.rootHandle) &&
        !metadata.rootEntries.some(entry => entry.handle === handle(record))) return fail('source root registration is missing')
  }
  checkBudget(metadata)
  return metadata
}

export function viewportMetadataReferenceMap(state: KJDocumentState, metadata: Metadata, rootHandle: string): ReadonlyMap<string, string> {
  return new Map([...(metadata.rootHandle ? [[metadata.rootHandle, rootHandle] as const] : []),
    ...metadata.entityReferences.map(reference => [reference.handle, state.objects[reference.id]!.handle] as const)])
}

export function isViewportMetadataReference(code: number): boolean { return referenceCode(code) }
