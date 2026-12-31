import { KJ_TABLE_NAMES, type KJTableName } from './constants.js'
import { createId } from './ids.js'
import type { KJDocument } from './document.js'
import { KJValidationError } from './errors.js'
import type { KJObjectRecord, KJResourceCollectionName } from './schema.js'

function fail(reason: string): never {
  throw new KJValidationError(reason)
}
function unique(names: Set<string>, source: string) {
  let name = source,
    i = 1
  while (names.has(name.toUpperCase())) name = source + '$' + i++
  names.add(name.toUpperCase())
  return name
}

/** Migrate a selected space and the transitive closure of its owned graphics.
 * Viewports in a paper layout look into the destination's model space. */
async function transfer(
  target: KJDocument,
  source: KJDocument,
  choice: { xref: string } | { layout: string },
) {
  if (target === source) fail('Choose a separate source drawing')
  const input = source.toJSON({ includeRevisions: false }),
    dest = target.snapshot()
  const layout = 'layout' in choice ? input.objects[choice.layout] : undefined
  const xref =
    'xref' in choice
      ? (dest.resources.externalReferences[choice.xref] as Record<string, unknown> | undefined)
      : undefined
  if ('xref' in choice && (!Object.hasOwn(dest.resources.externalReferences, choice.xref) || !xref))
    fail('Unknown external reference')
  const rootId = layout?.payload.blockRecordId ?? input.spaces.modelSpaceId
  if (
    'layout' in choice &&
    (!layout ||
      !input.spaces.layoutIds.includes(layout.id) ||
      !input.spaces.paperSpaceIds.includes(rootId))
  )
    fail('Select a source paper layout')
  if (xref && Object.keys(input.resources.externalReferences).length)
    fail('Bind nested external references in the source drawing first')
  const tables = new Map<string, KJTableName>()
  const used = new Map<KJTableName, Set<string>>()
  const layerNames = new Map(
    dest.tables.layers.recordIds.map((id) => [dest.objects[id]!.name!.toUpperCase(), id]),
  )
  // Viewport freeze settings refer to the destination model's existing layers by name.
  const frozenLayers = new Set<string>()
  for (const table of KJ_TABLE_NAMES) {
    for (const id of input.tables[table].recordIds) tables.set(id, table)
    used.set(
      table,
      new Set(dest.tables[table].recordIds.map((id) => dest.objects[id]!.name!.toUpperCase())),
    )
  }
  const ids = new Map<string, string>(),
    names = new Map<string, string>()
  const blocks: KJObjectRecord[] = [],
    records: KJObjectRecord[] = [],
    entities: KJObjectRecord[] = [],
    custom: KJObjectRecord[] = []
  const resources = new Map<string, { collection: KJResourceCollectionName; id: string }>()
  const todo = [rootId]
  function inspect(value: unknown, key = '') {
    if (Array.isArray(value)) {
      for (const v of value) inspect(v, key)
      return
    }
    if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) inspect(v, k)
      return
    }
    if (typeof value !== 'string' || !value || !/Ids?$/.test(key)) return
    if (Object.hasOwn(input.objects, value)) {
      if (layout && key === 'frozenLayerIds') frozenLayers.add(value)
      todo.push(value)
      return
    }
    if (resources.has(value)) return
    for (const collection of Object.keys(input.resources) as KJResourceCollectionName[]) {
      if (!Object.hasOwn(input.resources[collection], value)) continue
      if (collection === 'externalReferences') fail('Unsupported nested external reference')
      resources.set(value, { collection, id: createId('resource') })
      inspect(input.resources[collection][value])
      return
    }
    if (/ResourceId$/.test(key)) fail('Missing resource ' + value)
  }
  if (layout) {
    ids.set(layout.id, createId('layout'))
    ids.set(input.spaces.modelSpaceId, dest.spaces.modelSpaceId)
    inspect(layout.payload)
  }
  for (let i = 0; i < todo.length; i++) {
    const id = todo[i]!
    if (ids.has(id)) continue
    const record = input.objects[id] ?? fail('Missing dependency ' + id)
    if (record.erased) continue
    const table = tables.get(id)
    if (id !== rootId && record.payload.isSpace) fail('Unexpected additional space dependency')
    if (record.kind === 'entity') entities.push(record)
    else if (table) {
      if (table === 'blockRecords') blocks.push(record)
      else records.push(record)
      if (id !== rootId || xref) {
        const requested =
          id === rootId
            ? String(xref?.name || 'Bound').replace(/[<>/\\":;?*|=,]/g, '_')
            : String(record.name)
        names.set(id, unique(used.get(table)!, requested))
      }
    } else if (record.type === 'SEQEND') custom.push(record)
    else fail('Unsupported linked record ' + record.type)
    ids.set(id, createId(record.kind))
    inspect(record.payload)
    inspect(record.extension)
  }
  const root = ids.get(rootId) ?? fail('Missing source space')
  const frozenOverrides = new Map<string, string>()
  for (const id of frozenLayers) {
    const local = layerNames.get(input.objects[id]!.name!.toUpperCase())
    if (local) frozenOverrides.set(id, local)
  }
  function rewrite<T>(value: T, key = ''): T {
    if (typeof value === 'string' && key === 'frozenLayerIds' && frozenOverrides.has(value))
      return frozenOverrides.get(value) as T
    if (typeof value === 'string' && /Ids?$/.test(key))
      return (ids.get(value) ?? resources.get(value)?.id ?? value) as T
    if (Array.isArray(value)) return value.map((v) => rewrite(v, key)) as T
    if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
      const result = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rewrite(v, k)]))
      for (const field of ['linetype', 'style', 'dimensionStyle', 'blockRecord', 'layer']) {
        const ref = (value as Record<string, unknown>)[field + 'Id']
        if (typeof ref === 'string' && names.has(ref) && field + 'Name' in result)
          result[field + 'Name'] = names.get(ref)
      }
      return result as T
    }
    return value
  }
  return target.transact(
    layout ? 'Import paper layout' : 'Bind external reference',
    (tx) => {
      let layoutId: string | null = null,
        insertId: string | null = null
      if (layout) {
        const existing = new Set(
          dest.spaces.layoutIds.map((id) => dest.objects[id]!.name!.toUpperCase()),
        )
        const out = tx.createLayout({
          name: unique(existing, layout.name!),
          id: ids.get(layout.id)!,
          blockRecordId: root,
          paper: layout.payload.paper,
        })
        layoutId = out.id
        tx.updateObject(out.id, {
          payload: {
            ...rewrite(layout.payload),
            tabOrder: out.payload.tabOrder,
            blockRecordId: root,
            viewportIds: entities
              .filter((r) => r.ownerId === rootId && r.type === 'VIEWPORT')
              .map((r) => ids.get(r.id)!),
          },
        })
      }
      for (const [old, { collection, id }] of resources)
        tx.putResource(collection, id, rewrite(input.resources[collection][old]))
      for (const record of [...records, ...blocks]) {
        if (layout && record.id === rootId) continue
        const payload = rewrite(record.payload)
        if (record.kind === 'block-record') {
          payload.entityIds = []
          payload.isSpace = false
          if (record.id === rootId)
            payload.basePoint = input.header.systemVariables.INSBASE ?? [0, 0, 0]
        }
        tx.upsertTableRecord(tables.get(record.id)!, {
          id: ids.get(record.id)!,
          name: names.get(record.id)!,
          type: record.type,
          payload,
          extension: rewrite(record.extension),
        })
      }
      for (const record of [...entities, ...custom]) {
        const ownerId = ids.get(record.ownerId!) ?? fail('Missing source owner')
        if (layout && ownerId === dest.spaces.modelSpaceId)
          fail('Paper entity links directly to a model entity')
        tx.createObject({
          id: ids.get(record.id)!,
          type: record.type,
          kind: record.kind,
          name: record.name,
          ownerId,
          payload: rewrite(record.payload),
          extension: rewrite(record.extension),
        })
      }
      if (xref && 'xref' in choice) {
        const layer = dest.objects[dest.tables.layers.currentId!]!.payload
        if (layer.locked || layer.frozen || layer.visible === false)
          fail('Choose an editable current layer')
        insertId = tx.createEntity('INSERT', {
          blockRecordId: root,
          position: xref.insertionPoint,
          scale: xref.scale,
          rotation: xref.rotation,
        }).id
        tx.removeResource('externalReferences', choice.xref)
      }
      return {
        layoutId,
        insertId,
        blockRecordId: root,
        entityCount: entities.length,
        idMap: Object.fromEntries(ids),
      }
    },
    { expectedRevision: dest.revision },
  )
}

export function bindXref(target: KJDocument, xrefId: string, source: KJDocument) {
  return transfer(target, source, { xref: xrefId })
}
export function importPaperLayout(target: KJDocument, source: KJDocument, layoutId: string) {
  return transfer(target, source, { layout: layoutId })
}
