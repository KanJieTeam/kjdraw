import type { KJDocumentState, KJObjectRecord } from './schema.js'

type Records = KJDocumentState['objects']
interface Registry {
  base: Records
  replacements: Map<string, KJObjectRecord>
  published: boolean
}

// Keep a bounded, flat overlay over one immutable registry. Enumeration,
// structural writes and structuredClone see an ordinary own-key dictionary.
// Never link revisions into a lookup chain or mutate an earlier registry.
const overlays = new WeakMap<KJDocumentState, Registry>()
const dimensions = new WeakMap<Records, readonly string[]>()
const maxReplacements = 1024

export function envelope(state: KJDocumentState): Omit<KJDocumentState, 'objects'> {
  return Object.fromEntries(Object.keys(state).filter(key => key !== 'objects')
    .map(key => [key, state[key as keyof KJDocumentState]])) as Omit<KJDocumentState, 'objects'>
}

export function forkRegistry(source: KJDocumentState, fields: Omit<KJDocumentState, 'objects'>): KJDocumentState {
  const parent = overlays.get(source)
  const registry = { base: parent?.base ?? source.objects, replacements: new Map(parent?.replacements), published: false }
  const draft = fields as KJDocumentState
  overlays.set(draft, registry)
  Object.defineProperty(draft, 'objects', {
    configurable: true, enumerable: true,
    get() {
      const objects = { ...registry.base }
      for (const [key, value] of registry.replacements) objects[key] = value
      Object.defineProperty(draft, 'objects', { configurable: true, enumerable: true, writable: true, value: objects })
      // Public reads (snapshot, serialization, fingerprint) must not invalidate
      // the shared ancestry used to recognize later undo and redo operations.
      if (!registry.published) overlays.delete(draft)
      return objects
    },
  })
  return draft
}

export function publishRegistry(state: KJDocumentState): void {
  const registry = overlays.get(state)
  if (registry) registry.published = true
}

export function registryKeys(state: KJDocumentState): string[] {
  return Object.keys(overlays.get(state)?.base ?? state.objects)
}

export function lookupRecord(state: KJDocumentState, id: string): KJObjectRecord | undefined {
  const registry = overlays.get(state)
  return registry ? registry.replacements.get(id) ?? registry.base[id] : state.objects[id]
}

export function replaceRecord(state: KJDocumentState, record: KJObjectRecord): void {
  const registry = overlays.get(state)
  if (registry && registry.replacements.size < maxReplacements &&
    record.kind === 'entity' && (record.type === 'LINE' || record.type === 'CIRCLE')) {
    registry.replacements.set(record.id, record)
  } else {
    state.objects[record.id] = record
  }
}

// A changed registry identity means the transaction may have added, erased,
// moved or purged members. Such transactions use normal full graph validation.
export function replacementIds(before: KJDocumentState, after: KJDocumentState): string[] | undefined {
  const current = overlays.get(after)
  if (!current) return
  const prior = overlays.get(before)
  if (current.base !== (prior?.base ?? before.objects)) return
  const ids = new Set(current.replacements.keys())
  if (prior) for (const id of prior.replacements.keys()) ids.add(id)
  return [...ids].filter(id => lookupRecord(before, id) !== lookupRecord(after, id))
}

// An overlay only replaces LINE/CIRCLE. A dimension write materializes a
// private registry, so dimensions added earlier in this transaction are seen.
export function associatedDimensionIds(state: KJDocumentState): readonly string[] {
  const registry = overlays.get(state)
  const records = registry?.base ?? state.objects
  const cached = registry && dimensions.get(records)
  if (cached) return cached
  const ids: string[] = []
  for (const id of Object.keys(records)) {
    const object = records[id]!
    if (object.kind === 'entity' && object.type === 'DIMENSION' && !object.erased && Array.isArray(object.payload.dimensionAssociations)) ids.push(id)
  }
  if (registry) dimensions.set(records, Object.freeze(ids))
  return ids
}
