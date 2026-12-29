import { KJValidationError } from './errors.js'
import type { KJDocumentState } from './schema.js'

export const DXF_GROUPS_KEY = 'dxf:groups:v1'
interface Tag { code: number; value: string }
interface ObjectRecord { type: string; tags: readonly Tag[] }
interface GroupGraph {
  root: string
  code: number
  dictionary: ObjectRecord
  groups: ObjectRecord[]
  members: { handle: string; id: string }[]
}
interface Parsed {
  dictionary: string
  groups: Map<string, Set<string>>
}
function fail(message: string): never { throw new KJValidationError('DXF GROUP: ' + message) }
function validHandle(value: string): boolean { return typeof value === 'string' && /^[0-9A-F]{1,32}$/i.test(value) && !/^0+$/.test(value) }
function handle(record: ObjectRecord): string { return record.tags.find(tag => tag.code === 5)?.value.toUpperCase() ?? '' }

// Retain the original name, description, flags, member order and dictionary
// pointer class. Only the handles are rewritten at export.
function payloadStart(record: ObjectRecord, owner: string, subclass: string): number {
  const tags = record.tags
  if (!Array.isArray(tags) || tags.some(tag => !tag || typeof tag.value !== 'string' || /[\r\n\0]/.test(tag.value))) fail('invalid record')
  if (tags[0]?.code !== 5 || !validHandle(tags[0]!.value)) fail('invalid object handle')
  let index = 1
  if (tags[index]?.code === 102) {
    if (tags[index++]!.value !== '{ACAD_REACTORS' || tags[index]?.code !== 330 ||
        tags[index++]!.value.toUpperCase() !== owner || tags[index]?.code !== 102 || tags[index++]!.value !== '}') fail('invalid owner reactor')
  }
  // Some writers use the null owner for a top-level dictionary even when
  // both its root registration and its reactor identify the named dictionary.
  const direct = tags[index++]
  if (direct?.code !== 330 || (direct.value.toUpperCase() !== owner &&
      !(subclass === 'AcDbDictionary' && index === 5 && direct.value === '0')) ||
      tags[index]?.code !== 100 || tags[index++]!.value !== subclass) fail('invalid object owner or subclass')
  return index
}

function parseGraph(graph: GroupGraph): Parsed {
  if (!validHandle(graph.root) || ![350, 360].includes(graph.code) || graph.dictionary?.type !== 'DICTIONARY' ||
      !Array.isArray(graph.groups) || !Array.isArray(graph.members)) fail('invalid group graph')
  const dict = graph.dictionary, tags = dict.tags
  let i = payloadStart(dict, graph.root, 'AcDbDictionary')
  const dictionary = handle(dict)
  if (dictionary === graph.root) fail('dictionary handle collision')
  if (tags[i]?.code === 280 && !/^[01]$/.test(tags[i++]!.value.trim())) fail('invalid ownership flag')
  if (tags[i]?.code === 281 && !/^[0-5]$/.test(tags[i++]!.value.trim())) fail('invalid duplicate record flag')
  const entries = new Set<string>(), names = new Set<string>()
  for (; i < tags.length; i += 2) {
    const name = tags[i]!, target = tags[i + 1]
    if (name.code !== 3 || !name.value || names.has(name.value.toUpperCase()) || !target ||
        ![350,360].includes(target.code) || !validHandle(target.value) || entries.has(target.value.toUpperCase())) fail('invalid group registration')
    entries.add(target.value.toUpperCase()); names.add(name.value.toUpperCase())
  }
  const groups = new Map<string, Set<string>>()
  for (const group of graph.groups) {
    if (group?.type !== 'GROUP') fail('invalid group object')
    let pos = payloadStart(group, dictionary, 'AcDbGroup')
    const key = handle(group)
    if (!entries.delete(key) || key === dictionary || key === graph.root) fail('unregistered group or handle collision')
    const t = group.tags
    if (t[pos]?.code === 300) pos++
    for (const flag of [70,71]) {
      if (t[pos]?.code !== flag || !/^[01]$/.test(t[pos++]!.value.trim())) fail('invalid group flags')
    }
    const members = new Set<string>()
    for (; pos < t.length; pos++) {
      const tag = t[pos]!, member = tag.value.toUpperCase()
      if (tag.code !== 340 || !validHandle(member) || members.has(member)) fail('invalid or duplicate member')
      members.add(member)
    }
    groups.set(key, members)
  }
  if (entries.size) fail('missing group object')
  return { dictionary, groups }
}

export function captureDxfGroups(objects: readonly ObjectRecord[], entityIds: ReadonlyMap<string, string>): GroupGraph | null {
  const groups = objects.filter(record => record.type === 'GROUP')
  if (!groups.length) return null
  const roots = objects.filter(record => record.type === 'DICTIONARY' && record.tags.some(tag => tag.code === 3 && tag.value.toUpperCase() === 'ACAD_GROUP') && record.tags.some(tag => tag.code === 330 && tag.value === '0'))
  if (roots.length !== 1) fail('missing or ambiguous named object dictionary')
  const root = roots[0]!, entries = root.tags.flatMap((tag, i) => tag.code === 3 && tag.value.toUpperCase() === 'ACAD_GROUP' ? [root.tags[i+1]] : [])
  const entry = entries[0]
  if (entries.length !== 1 || !entry || !validHandle(entry.value)) fail('missing or ambiguous ACAD_GROUP entry')
  const dictionary = objects.find(record => handle(record) === entry.value.toUpperCase())
  if (!dictionary) fail('missing group dictionary')
  const graph: GroupGraph = { root: handle(root), code: entry.code, dictionary, groups, members: [] }
  const parsed = parseGraph(graph)
  const reserved = new Set([graph.root, parsed.dictionary, ...parsed.groups.keys()])
  const occupied = new Set<string>()
  for (const record of objects) {
    const key = handle(record)
    if (reserved.has(key) && (occupied.has(key) || entityIds.has(key))) fail('ambiguous object handle')
    if (key) occupied.add(key)
  }
  const seen = new Set<string>()
  for (const members of parsed.groups.values()) for (const key of members) {
    if (seen.has(key)) continue
    const id = entityIds.get(key)
    if (!id || occupied.has(key)) fail('missing or ambiguous member')
    graph.members.push({ handle: key, id })
    seen.add(key)
  }
  return graph
}

export function prepareDxfGroups(state: KJDocumentState, allocate: () => string, reactorHandles: Map<string, string>, supported: boolean, root: string | null): { code: number; dictionary: string; records: ObjectRecord[] } | null {
  const graph = state.opaquePayloads[DXF_GROUPS_KEY] as GroupGraph | undefined
  if (graph == null) return null
  if ('unsupported' in graph) fail('unresolved or unsupported source group')
  if (!supported || !root) fail('requires DXF 2000 or later')
  const parsed = parseGraph(graph)
  const dictionary = allocate(), mapping = new Map([[parsed.dictionary, dictionary]])
  const members = new Map<string, string>()
  for (const {handle: source, id} of graph.members) {
    const entity = state.objects[id]
    const alias = entity?.source && typeof entity.source === 'object' ? (entity.source as Record<string, unknown>).originalHandle : undefined
    if (!entity || entity.kind !== 'entity' || entity.erased || typeof alias !== 'string' || alias.toUpperCase() !== source ||
        members.has(source) || parsed.groups.has(source) || source === parsed.dictionary || source === graph.root) fail('member erased or alias inconsistent')
    members.set(source, id)
    mapping.set(source, entity.handle)
  }
  // Every recorded member needs exactly one reactor back to that group. A
  // copied reactor, missing member or deleted link cannot be guessed safely.
  const expected = new Map<string, Set<string>>()
  for (const [key, handles] of parsed.groups) {
    if (reactorHandles.has(key)) fail('metadata handle collision')
    const current = allocate()
    reactorHandles.set(key, current); mapping.set(key, current)
    let owner: string | null | undefined
    for (const source of handles) {
      const id = members.get(source)
      if (!id) fail('unknown member alias')
      const member = state.objects[id]!
      if (owner !== undefined && member.ownerId !== owner) fail('members span multiple spaces')
      owner = member.ownerId
      if (!expected.has(id)) expected.set(id, new Set())
      expected.get(id)!.add(key)
    }
  }
  for (const entity of Object.values(state.objects)) {
    if (entity.kind !== 'entity' || entity.erased) continue
    const links = entity.payload.dxfReactorReferences
    if (!Array.isArray(links)) continue
    for (const link of links) {
      const key = link?.metadataHandle
      if (parsed.groups.has(key) && !expected.get(entity.id)?.delete(key)) fail('unexpected group reactor')
    }
  }
  if (members.size !== expected.size || [...expected.values()].some(set => set.size)) fail('missing group reactor')
  return { code: graph.code, dictionary, records: [graph.dictionary, ...graph.groups].map(record => ({
    type: record.type, tags: record.tags.map(tag => {
      if (![5,330,340,350,360].includes(tag.code)) return tag
      const key = tag.value.toUpperCase()
      return { code: tag.code, value: key === '0' ? key : key === graph.root ? root : mapping.get(key) ?? fail('unresolved handle') }
    }),
  })) }
}
