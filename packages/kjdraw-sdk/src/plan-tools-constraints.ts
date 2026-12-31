import type { KJDocument } from './document.js'
import type { KJDocumentState, KJObjectRecord, KJObjectPayload } from './schema.js'
import type { KJTransaction } from './transaction.js'
import { KJValidationError } from './errors.js'
import { createCommandEditScope } from './edit-policy.js'
import { lookupRecord } from './object-registry.js'
import { transformEntityPayload } from './geometry/transform.js'
import { rotationAround3, translation3 } from './geometry/matrix3.js'
import { clone, canonicalStringify } from './utils.js'
import { solvePlanConstraints, type KJPlanConstraint } from './plan-tools-solve.js'

export type KJPlanArray =
  | { kind: 'rectangular'; source: string; rows: number; columns: number; dx: number; dy: number }
  | { kind: 'polar'; source: string; center: [number, number]; count: number; stepDegrees: number }

export interface KJPlanModel {
  constraints: KJPlanConstraint[]
  arrays: (KJPlanArray & { id: string; instances: string[] })[]
}

const KEY = 'KJDRAW_PLAN_RELATIONS'
// _draft() returns a read-only proxy, while object-registry overlays are keyed
// by the real state. Never pass that proxy to lookupRecord or access its objects.
const prepared = new WeakSet<object>()
const memberships = new WeakMap<KJObjectRecord, Set<string>>()
function linkedIds(record: KJObjectRecord) {
  let ids = memberships.get(record)
  if (!ids) {
    const model = read(record)
    ids = new Set([
      record.id,
      ...model.constraints.flatMap((c) => c.entities),
      ...model.arrays.flatMap((a) => [a.source, ...a.instances]),
    ])
    memberships.set(record, ids)
  }
  return ids
}
const fail = (m: string): never => {
  throw new KJValidationError(m)
}
function read(
  record: Pick<KJObjectRecord, 'kind' | 'type' | 'payload'> | undefined | null,
): KJPlanModel {
  if (!record) return { constraints: [], arrays: [] }
  if (record.kind !== 'custom' || record.type !== KEY || record.payload.contractVersion !== 1)
    fail('Invalid plan relations')
  const model = clone(record.payload.model) as KJPlanModel
  if (!Array.isArray(model?.constraints) || !Array.isArray(model?.arrays))
    fail('Invalid plan model')
  return model
}
export function readPlanModel(doc: KJDocument): KJPlanModel {
  const key = doc.getObject(doc.namedObjectsDictionaryId)?.payload.entries?.[KEY]
  return read(typeof key === 'string' ? (doc.getObject(key) as KJObjectRecord) : null)
}
function recordOf(tx: KJTransaction) {
  const key = tx.getObject(tx._draft().namedObjectsDictionaryId)?.payload.entries?.[KEY]
  return typeof key === 'string' ? tx.getObject(key) : null
}
function save(tx: KJTransaction, model: KJPlanModel) {
  const record = recordOf(tx),
    ownerId = tx._draft().namedObjectsDictionaryId
  if (record) tx.updateObject(record.id, { payload: { model } })
  else {
    const id = tx.createObject({
      kind: 'custom',
      ownerId,
      type: KEY,
      name: KEY,
      payload: { contractVersion: 1, model },
    }).id
    tx.addDictionaryEntry(ownerId, KEY, id)
  }
  prepared.add(tx._draft())
}
function get(tx: KJTransaction, id: string) {
  const entity = tx.getObject(id)
  if (
    !entity ||
    entity.kind !== 'entity' ||
    entity.ownerId !== tx._draft().spaces.modelSpaceId ||
    entity.erased ||
    entity.id.startsWith('kj.plate:')
  )
    return fail('Expected editable model geometry: ' + id)
  return entity
}
function check(model: KJPlanModel) {
  const copies = new Set(model.arrays.flatMap((a) => a.instances))
  if (
    copies.size !== model.arrays.reduce((n, a) => n + a.instances.length, 0) ||
    [...model.constraints.flatMap((c) => c.entities), ...model.arrays.map((a) => a.source)].some(
      (id) => copies.has(id),
    )
  )
    fail('An array instance cannot drive another relation')
}
function updateArray(tx: KJTransaction, a: KJPlanModel['arrays'][number]) {
  const source = get(tx, a.source)
  if (
    ![
      'LINE',
      'CIRCLE',
      'ARC',
      'POINT',
      'LWPOLYLINE',
      'POLYLINE',
      'ELLIPSE',
      'SPLINE',
      'TEXT',
      'MTEXT',
    ].includes(source.type)
  )
    fail('Unsupported array source')
  const valid = (n: number) => Number.isSafeInteger(n) && n > 0
  const count = a.kind === 'polar' ? a.count : a.rows * a.columns
  if (!valid(count) || count > 1000) fail('Array size must be 1–1000')
  if (a.kind === 'polar') {
    if (
      a.center?.length !== 2 ||
      !a.center.every(Number.isFinite) ||
      !Number.isFinite(a.stepDegrees) ||
      a.stepDegrees === 0
    )
      fail('Invalid polar array')
  } else if (
    a.kind !== 'rectangular' ||
    !valid(a.rows) ||
    !valid(a.columns) ||
    ![a.dx, a.dy].every(Number.isFinite) ||
    (a.columns > 1 && !a.dx) ||
    (a.rows > 1 && !a.dy)
  )
    fail('Invalid rectangular array')
  for (let i = 1; i < count; i++) {
    const matrix =
      a.kind === 'polar'
        ? rotationAround3((i * a.stepDegrees * Math.PI) / 180, a.center)
        : translation3((i % a.columns) * a.dx, Math.floor(i / a.columns) * a.dy)
    const payload = transformEntityPayload(source.type, source.payload, matrix) as KJObjectPayload
    const id = a.instances[i - 1]
    if (id) {
      if (get(tx, id).type !== source.type) fail('Array instance mismatch')
      tx.updateObject(id, { payload })
    } else a.instances.push(tx.createEntity(source.type, payload).id)
  }
  for (const id of a.instances.splice(count - 1)) tx.eraseObject(id)
}

/** Count includes the original. Retained positions preserve their entity IDs, including after reopen. */
export function setPlanArray(transaction: KJTransaction, id: string, input: KJPlanArray | null) {
  const { transaction: tx } = createCommandEditScope(transaction, 'PLANARRAY')
  if (!id.trim() || id.length > 128) fail('Invalid array name')
  const model = read(recordOf(tx)),
    index = model.arrays.findIndex((a) => a.id === id),
    old = model.arrays[index]
  if (!input) {
    if (!old) fail('Unknown array')
    model.arrays.splice(index, 1)
  } else {
    if (old && old.source !== input.source) fail('Detach the old array before changing its source')
    const next = { ...clone(input), id, instances: old?.instances ?? [] }
    if (old) model.arrays[index] = next
    else model.arrays.push(next)
    check(model)
    updateArray(tx, next)
  }
  save(tx, model)
  return model
}
function solve(tx: KJTransaction, model: KJPlanModel, fixed: string[]) {
  const result = solvePlanConstraints(
    [...new Set(model.constraints.flatMap((c) => c.entities))].map((id) => get(tx, id)),
    model.constraints,
    fixed,
  )
  if (!result.converged)
    fail(
      'Unresolved constraints: ' +
        result.conflicts.join(', ') +
        '; try removing ' +
        result.release.join(', '),
    )
  for (const { id, payload } of result.updates) tx.updateObject(id, { payload })
  return result
}
export function setPlanConstraints(transaction: KJTransaction, constraints: KJPlanConstraint[]) {
  const { transaction: tx } = createCommandEditScope(transaction, 'PLANCONSTRAIN')
  const model = read(recordOf(tx))
  model.constraints = clone(constraints)
  check(model)
  const result = solve(tx, model, [])
  save(tx, model)
  return result
}

/** Called within the original transaction, before validation. A rejected solve never publishes a partial edit. */
export function syncPlanTools(transaction: KJTransaction, before: KJDocumentState) {
  const key = lookupRecord(before, before.namedObjectsDictionaryId)?.payload.entries?.[KEY]
  const prior = typeof key === 'string' ? lookupRecord(before, key) : undefined
  const updating = prepared.has(transaction._draft())
  if (!updating) {
    if (
      !prior ||
      prior.erased ||
      prior.kind !== 'custom' ||
      prior.type !== KEY ||
      prior.ownerId !== before.namedObjectsDictionaryId ||
      prior.payload.contractVersion !== 1
    )
      return
    const members = linkedIds(prior)
    let affected = false
    for (const id of transaction._editedObjectIds())
      if (members.has(id)) {
        affected = true
        break
      }
    if (!affected) return
  }
  const { transaction: tx } = createCommandEditScope(transaction, 'PLANLINK')
  const record = recordOf(tx)
  if (!record) return
  const model = read(record),
    edited = new Set(transaction._editedObjectIds())
  check(model)
  if (!updating) {
    for (const array of model.arrays)
      if (array.instances.some((id) => edited.has(id)))
        fail('Edit the array source or detach the array first: ' + array.id)
    const changed = [...new Set(model.constraints.flatMap((c) => c.entities))].filter((id) => {
      if (!edited.has(id)) return false
      const old = lookupRecord(before, id)?.payload,
        now = get(tx, id).payload
      return ['position', 'center', 'radius', 'start', 'end'].some(
        (field) => canonicalStringify(old?.[field]) !== canonicalStringify(now[field]),
      )
    })
    for (const c of model.constraints)
      if (c.kind === 'fix' && changed.includes(c.entities[0]!))
        fail('Remove the fixed constraint before moving: ' + c.id)
    if (changed.length) solve(tx, model, changed)
  }
  const touched = new Set(transaction._editedObjectIds())
  for (const a of model.arrays) if (touched.has(a.source)) updateArray(tx, a)
}
