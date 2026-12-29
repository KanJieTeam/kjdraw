import { KJValidationError } from './errors.js'
import { createChunkHash } from './hash-chunks.js'
import { yieldImportTask } from './import-scheduler.js'
import { envelope, lookupRecord, registryKeys } from './object-registry.js'
import type { KJDocumentState, KJObjectRecord } from './schema.js'
import { canonicalize, canonicalStringify } from './utils.js'

// Canonical JSON orders ordinary keys lexically, but JSON.stringify enumerates
// array-index property names first, in numeric order, even after sorting.
function orderedIds(state: KJDocumentState): string[] {
  const ids = registryKeys(state).sort()
  const integers: string[] = []
  let write = 0
  for (const id of ids) {
    if (id.length <= 10 && String(Number(id) >>> 0) === id && id !== '4294967295') integers.push(id)
    else ids[write++] = id
  }
  ids.length = write
  return integers.length ? integers.sort((a, b) => Number(a) - Number(b)).concat(ids) : ids
}

type FrozenRecords = WeakMap<KJObjectRecord, 'frozen' | 'canonical'>

// Other LINE records can also arrive in canonical order. Check them recursively
// before using the page serializer without sorting nested fields.
function orderedJson(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return true
  if (Array.isArray(value)) return value.every(orderedJson)
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) return false
  let previous = ''
  for (const name of Object.keys(value)) {
    if (name < previous || !orderedJson((value as Record<string, unknown>)[name])) return false
    previous = name
  }
  return true
}

// Same bytes as canonicalStringify(state). Only the three history fields
// differ for contentForFingerprint. Never materialize or clone the registry.
export function* documentParts(state: KJDocumentState, frozen?: FrozenRecords): Generator<[string, string?]> {
  const fields = envelope(state)
  const keys = [...Object.keys(fields), 'objects'].sort()
  let comma = '{'
  for (const key of keys) {
    const prefix = comma + JSON.stringify(key) + ':'
    if (key === 'objects') {
      const ids = orderedIds(state)
      yield [prefix + '{']
      for (let i = 0; i < ids.length; i += 512) {
        // Serialize the whole page in one call. The null prototype keeps
        // special IDs like "__proto__" as ordinary own properties. Canonical
        // ordering is already fixed across page boundaries by orderedIds.
        const page: Record<string, unknown> = Object.create(null)
        for (let j = i; j < Math.min(i + 512, ids.length); j++) {
          const id = ids[j]!
          const record = lookupRecord(state, id)!
          page[id] = record.type === 'LINE' && (frozen?.get(record) === 'canonical' || orderedJson(record)) ? record : canonicalize(record)
        }
        yield [(i ? ',' : '') + JSON.stringify(page).slice(1, -1)]
      }
      yield ['}']
    } else {
      const value = canonicalStringify(fields[key as keyof typeof fields])
      if (value === undefined) continue
      const fingerprint = key === 'revision' ? '0' : key === 'revisions' ? '[]' : key === 'metadata'
        ? canonicalStringify({ ...state.metadata, modifiedAt: null }) : undefined
      yield [prefix + value, fingerprint === undefined ? prefix + value : prefix + fingerprint]
    }
    comma = ','
  }
  yield ['}']
}

export function documentFingerprint(state: KJDocumentState, frozen?: FrozenRecords): string {
  const hash = createChunkHash(), encoder = new TextEncoder()
  for (const [value, identity] of documentParts(state, frozen)) hash.update(encoder.encode(identity ?? value))
  return hash.finish()
}

// Web Crypto requires one contiguous byte buffer. Build it from UTF-8 pages,
// retaining neither a complete JSON string nor a second graph. The digest
// covers the exact same bytes, including revisions, as the public serializer.
export async function planContent(state: KJDocumentState, frozen?: FrozenRecords) {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) throw new KJValidationError('Agent plan SHA-256 binding requires the Web Crypto API')
  const hash = createChunkHash(), encoder = new TextEncoder()
  const pages: Uint8Array[] = []
  let length = 0, deadline = performance.now() + 12
  for (const [value, identity] of documentParts(state, frozen)) {
    const data = encoder.encode(value)
    length += data.byteLength
    if (length > 1024 ** 3) throw new KJValidationError('Agent document binding exceeds 1 GiB')
    pages.push(data)
    hash.update(identity && identity !== value ? encoder.encode(identity) : data)
    if (typeof window !== 'undefined' && performance.now() >= deadline) {
      await yieldImportTask()
      deadline = performance.now() + 12
    }
  }
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const page of pages) {
    bytes.set(page, offset)
    offset += page.byteLength
  }
  pages.length = 0
  const digest = await subtle.digest('SHA-256', bytes)
  return { fingerprint: hash.finish(), digest: [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('') }
}
