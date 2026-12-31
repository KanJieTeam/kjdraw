import { yieldImportTask } from '../import-scheduler.js'
import { KJValidationError } from '../errors.js'
import type { KJDocumentState, KJObjectRecord } from '../schema.js'

const EXPECTED_ABI_MAGIC = 0x4b4a4301
const EXPECTED_MODEL_VERSION = 1
const MODEL_ERRORS: Readonly<Record<number, string>> = Object.freeze({
  101: 'KJD JSON/UTF-8 解析失败',
  102: 'KJD 对象图校验失败',
  103: '文档修订冲突',
  104: '对象标识重复',
  105: '文档会话或对象不存在',
  106: 'KJCore 文档操作无效',
})

type WasmNumberFunction = (...values: number[]) => number | bigint

export interface KJCoreDocumentExports {
  memory: WebAssembly.Memory
  kjcore_abi_magic: WasmNumberFunction
  kjcore_document_model_version: WasmNumberFunction
  kjcore_alloc_u8: WasmNumberFunction
  kjcore_free_u8: WasmNumberFunction
  kjcore_document_open_kjd: WasmNumberFunction
  kjcore_document_close: WasmNumberFunction
  kjcore_document_validate: WasmNumberFunction
  kjcore_document_revision: WasmNumberFunction
  kjcore_document_serialize_kjd: WasmNumberFunction
  kjcore_document_fingerprint: WasmNumberFunction
  kjcore_document_commit_kjd: WasmNumberFunction
  kjcore_byte_result_len: WasmNumberFunction
  kjcore_byte_result_ptr?: WasmNumberFunction
  kjcore_byte_result_value: WasmNumberFunction
  kjcore_last_error?: WasmNumberFunction
  kjcore_document_export_page?: WasmNumberFunction
  kjcore_document_import_begin?: WasmNumberFunction
  kjcore_document_import_append?: WasmNumberFunction
  kjcore_document_import_validate_step?: WasmNumberFunction
  kjcore_document_import_finish?: WasmNumberFunction
  kjcore_document_import_abort?: WasmNumberFunction
  kjcore_document_object_delta_version?: WasmNumberFunction
  kjcore_document_commit_object_delta?: WasmNumberFunction
}

export type KJCoreDocumentModule = KJCoreDocumentExports | { exports: KJCoreDocumentExports }
export type KJCoreDocumentInput = string | Record<string, unknown>
type WorkerPage = KJCoreDocumentInput | Uint8Array

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object'
}

function rawExports(source: unknown): Record<string, unknown> {
  if (!isRecord(source)) return {}
  const nested = source.exports
  return isRecord(nested) ? nested : source
}

function lastError(exports: KJCoreDocumentExports): number {
  return Number(exports.kjcore_last_error?.() ?? 0)
}

function failure(exports: KJCoreDocumentExports, operation: string, result: number): KJValidationError {
  const code = Math.abs(Number(result) || lastError(exports))
  return new KJValidationError(`KJCore ${operation} 失败：${MODEL_ERRORS[code] ?? `错误 ${code || 'unknown'}`}`, { code, operation })
}

function assertDocumentAbi(source: unknown): KJCoreDocumentExports {
  const candidate = rawExports(source)
  if (typeof candidate.kjcore_abi_magic !== 'function') throw new KJValidationError('KJCore WASM 导出缺失')
  const magic = Number(candidate.kjcore_abi_magic()) >>> 0
  if (magic !== EXPECTED_ABI_MAGIC) throw new KJValidationError(`KJCore WASM ABI 不兼容：0x${magic.toString(16)}`)
  if (typeof candidate.kjcore_document_model_version !== 'function') throw new KJValidationError('KJCore 文档模型版本不兼容：missing')
  const modelVersion = Number(candidate.kjcore_document_model_version())
  if (modelVersion !== EXPECTED_MODEL_VERSION) throw new KJValidationError(`KJCore 文档模型版本不兼容：${modelVersion || 'missing'}`)
  for (const name of [
    'kjcore_alloc_u8', 'kjcore_free_u8', 'kjcore_document_open_kjd', 'kjcore_document_close',
    'kjcore_document_validate', 'kjcore_document_revision', 'kjcore_document_serialize_kjd',
    'kjcore_document_fingerprint', 'kjcore_document_commit_kjd', 'kjcore_byte_result_len', 'kjcore_byte_result_value',
  ]) if (typeof candidate[name] !== 'function') throw new KJValidationError(`KJCore 文档 ABI 缺失 ${name}`)
  if (!(candidate.memory instanceof WebAssembly.Memory)) throw new KJValidationError('KJCore 文档 ABI 缺失共享内存')
  return candidate as unknown as KJCoreDocumentExports
}

function withUtf8<Result>(exports: KJCoreDocumentExports, source: WorkerPage, callback: (pointer: number, length: number) => Result): Result {
  // Worker pages are already UTF-8. A view into the module itself must be
  // copied before allocating, because memory.grow can detach its buffer.
  const bytes = source instanceof Uint8Array
    ? source.buffer === exports.memory.buffer ? new Uint8Array(source) : source
    : new TextEncoder().encode(typeof source === 'string' ? source : JSON.stringify(source))
  const pointer = Number(exports.kjcore_alloc_u8(bytes.length))
  if (bytes.length && !pointer) throw new KJValidationError('KJCore 无法分配 KJD 输入缓冲区')
  try {
    new Uint8Array(exports.memory.buffer, pointer, bytes.length).set(bytes)
    return callback(pointer, bytes.length)
  } finally {
    exports.kjcore_free_u8(pointer, bytes.length)
  }
}

function readByteResult(exports: KJCoreDocumentExports, operation: string, result: number): string {
  if (!Number.isInteger(result) || result < 0) throw failure(exports, operation, result)
  const length = Number(exports.kjcore_byte_result_len())
  if (length !== result) throw new KJValidationError(`KJCore ${operation} 返回了不兼容的字节长度`)
  // Decode synchronously. No view escapes this call or survives memory.grow().
  if (typeof exports.kjcore_byte_result_ptr === 'function') {
    const raw = Number(exports.kjcore_byte_result_ptr())
    const pointer = raw >>> 0
    const memory = exports.memory.buffer
    if (!Number.isInteger(raw) || raw < -0x80000000 || raw > 0xffffffff ||
        (length && !pointer) || pointer + length > memory.byteLength) {
      throw new KJValidationError(`KJCore ${operation} returned an invalid byte range`)
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(memory, pointer, length))
  }
  const bytes = new Uint8Array(length)
  for (let index = 0; index < length; index += 1) {
    const value = Number(exports.kjcore_byte_result_value(index))
    if (!Number.isInteger(value) || value < 0 || value > 255) throw new KJValidationError(`KJCore ${operation} 返回了无效字节`)
    bytes[index] = value
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
}

export class KJCoreDocumentSession {
  #exports: KJCoreDocumentExports
  #handle: number

  constructor(exports: KJCoreDocumentExports, handle: number) {
    this.#exports = exports
    this.#handle = handle
  }

  get closed(): boolean { return this.#handle === 0 }

  get revision(): number {
    this.#assertOpen()
    const value = Number(this.#exports.kjcore_document_revision(this.#handle))
    if (!Number.isSafeInteger(value) || value < 0) throw failure(this.#exports, 'document_revision', lastError(this.#exports))
    return value
  }

  validate(): true {
    this.#assertOpen()
    const result = Number(this.#exports.kjcore_document_validate(this.#handle))
    if (result !== 1) throw failure(this.#exports, 'document_validate', result)
    return true
  }

  serialize(): string {
    this.#assertOpen()
    return readByteResult(this.#exports, 'document_serialize_kjd', Number(this.#exports.kjcore_document_serialize_kjd(this.#handle)))
  }

  /** Read a consistent snapshot without a document-sized UTF-8 or JSON buffer. */
  readState(): KJDocumentState {
    const pages = this.#readPages()
    let result = pages.next()
    while (!result.done) result = pages.next()
    return result.value
  }

  /** Allow input, cancellation and painting between native export pages. */
  async readStateAsync(signal?: AbortSignal): Promise<KJDocumentState> {
    const pages = this.#readPages()
    let deadline = performance.now() + 12
    while (true) {
      signal?.throwIfAborted()
      const result = pages.next()
      if (result.done) return result.value
      if (performance.now() >= deadline) {
        await yieldImportTask()
        deadline = performance.now() + 12
      }
    }
  }

  *#readPages(): Generator<void, KJDocumentState> {
    this.#assertOpen()
    const read = this.#exports.kjcore_document_export_page
    if (typeof read !== 'function') return JSON.parse(this.serialize()) as KJDocumentState
    const revision = this.revision
    const objects: KJDocumentState['objects'] = Object.create(null)
    let cursor: string | null = null
    let state: KJDocumentState | undefined
    let count = 0, loaded = 0
    do {
      const result = withUtf8(this.#exports, JSON.stringify(cursor), (p, n) => Number(read(this.#handle, p, n)))
      const page = JSON.parse(readByteResult(this.#exports, 'document_export_page', result)) as {
        metadata: Omit<KJDocumentState, 'objects'>; count: number; records: KJObjectRecord[]
      }
      if (!state) {
        count = page.count
        if (!Number.isSafeInteger(count) || count < 0 || page.metadata?.revision !== revision) {
          throw new KJValidationError('Invalid KJD page metadata')
        }
        state = { ...page.metadata, objects }
      }
      if (!Array.isArray(page.records) || page.records.length > 512 ||
        loaded + page.records.length > count || (!page.records.length && loaded < count)) {
        throw new KJValidationError('Invalid KJD page size')
      }
      for (const record of page.records) {
        if (typeof record?.id !== 'string' || Object.hasOwn(objects, record.id)) {
          throw new KJValidationError('Invalid or duplicate KJD page ID')
        }
        objects[record.id] = record
        cursor = record.id
        loaded++
      }
      if (loaded < count) {
        yield
        this.#assertOpen()
      }
    } while (loaded < count)
    if (this.revision !== revision) throw new KJValidationError('Document changed during paged read')
    return state
  }

  fingerprint(): string {
    this.#assertOpen()
    return readByteResult(this.#exports, 'document_fingerprint', Number(this.#exports.kjcore_document_fingerprint(this.#handle)))
  }

  commit(source: KJCoreDocumentInput, expectedRevision: number = this.revision): string {
    this.commitValidated(source, expectedRevision)
    return this.serialize()
  }

  /** Commit with native validation when the host requests a separate readback. */
  commitValidated(source: KJCoreDocumentInput, expectedRevision: number = this.revision): number {
    this.#assertOpen()
    expectedRevision = Number(expectedRevision)
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || expectedRevision >= Number.MAX_SAFE_INTEGER) {
      throw new KJValidationError('Invalid document base revision')
    }
    const result = withUtf8(this.#exports, source, (pointer, length) => Number(
      this.#exports.kjcore_document_commit_kjd(this.#handle, pointer, length, expectedRevision),
    ))
    if (result !== 1) throw failure(this.#exports, 'document_commit_kjd', result)
    const revision = this.revision
    if (revision !== expectedRevision + 1) throw new KJValidationError('KJCore 提交后的修订号不连续')
    return revision
  }

  /** The transport negotiates both capability and a known wire format. */
  get objectDeltaVersion(): 0 | 1 { return this.supportsObjectDelta ? 1 : 0 }

  get supportsObjectDelta(): boolean {
    return typeof this.#exports.kjcore_document_commit_object_delta === 'function' &&
      Number(this.#exports.kjcore_document_object_delta_version?.()) === 1
  }

  /** v1 returns the accepted change set as JSON, not a complete KJD. */
  commitObjectDelta(source: KJCoreDocumentInput, expectedRevision: number = this.revision): string {
    this.#assertOpen()
    if (!this.supportsObjectDelta) throw new KJValidationError('KJCore object deltas unavailable')
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || expectedRevision >= Number.MAX_SAFE_INTEGER) {
      throw new KJValidationError('Invalid object delta base revision')
    }
    const result = withUtf8(this.#exports, source, (pointer, length) => Number(
      this.#exports.kjcore_document_commit_object_delta!(this.#handle, pointer, length, expectedRevision),
    ))
    const receipt = readByteResult(this.#exports, 'document_commit_object_delta', result)
    if (this.revision !== expectedRevision + 1) throw new KJValidationError('KJCore 提交后的修订号不连续')
    return receipt
  }

  close(): boolean {
    if (this.closed) return false
    const handle = this.#handle
    this.#handle = 0
    const result = Number(this.#exports.kjcore_document_close(handle))
    if (result !== 1) throw failure(this.#exports, 'document_close', result)
    return true
  }

  #assertOpen(): void {
    if (this.closed) throw new KJValidationError('KJCore 文档会话已经关闭')
  }
}

export function openKJCoreDocumentSession(wasmModuleOrInstance: KJCoreDocumentModule | unknown, source: KJCoreDocumentInput): KJCoreDocumentSession {
  const exports = assertDocumentAbi(wasmModuleOrInstance)
  const handle = withUtf8(exports, source, (pointer, length) => Number(exports.kjcore_document_open_kjd(pointer, length)))
  if (!Number.isInteger(handle) || handle <= 0) throw failure(exports, 'document_open_kjd', handle)
  return new KJCoreDocumentSession(exports, handle)
}

export function canonicalizeKjdWithKJCore(wasmModuleOrInstance: KJCoreDocumentModule | unknown, source: KJCoreDocumentInput): string {
  const session = openKJCoreDocumentSession(wasmModuleOrInstance, source)
  try { return session.serialize() } finally { session.close() }
}

/** A KJD root without objects, followed by maps of complete records keyed by ID. */
export interface KJCoreDocumentBatches {
  metadata: KJCoreDocumentInput
  objectCount: number
  batches: Iterable<KJCoreDocumentInput>
  signal?: AbortSignal
}

export interface KJCoreDocumentBatchStream extends Omit<KJCoreDocumentBatches, 'batches'> {
  batches: Iterable<WorkerPage> | AsyncIterable<WorkerPage>
}

function supportsBatches(wasm: KJCoreDocumentExports): boolean {
  return [wasm.kjcore_document_import_begin, wasm.kjcore_document_import_append,
    wasm.kjcore_document_import_finish, wasm.kjcore_document_import_abort].every(fn => typeof fn === 'function')
}

function beginImport(module: unknown, { metadata, objectCount, signal }: KJCoreDocumentBatchStream) {
  const wasm = assertDocumentAbi(module)
  if (!supportsBatches(wasm)) throw new KJValidationError('KJCore batch import unavailable')
  if (!Number.isInteger(objectCount) || objectCount < 0 || objectCount > 0xffffffff) {
    throw new KJValidationError('Invalid KJD object count')
  }
  signal?.throwIfAborted()
  // Worker envelopes use an empty objects map. The native batch ABI requires
  // that key to be absent. Never discard records embedded in metadata.
  const root = typeof metadata === 'string' ? JSON.parse(metadata) as unknown : metadata
  if (root && typeof root === 'object' && 'objects' in root) {
    const { objects, ...fields } = root
    if (!objects || typeof objects !== 'object' || Array.isArray(objects) || Object.keys(objects).length) {
      throw new KJValidationError('Invalid KJD batch metadata')
    }
    metadata = fields
  }
  const handle = withUtf8(wasm, metadata, (p, n) => Number(wasm.kjcore_document_import_begin!(p, n, objectCount)))
  if (!Number.isInteger(handle) || handle <= 0) throw failure(wasm, 'document_import_begin', handle)
  let pending = true
  return {
    append(batch: WorkerPage) {
      signal?.throwIfAborted()
      const result = withUtf8(wasm, batch, (p, n) => Number(wasm.kjcore_document_import_append!(handle, p, n)))
      if (result !== 1) throw failure(wasm, 'document_import_append', result)
    },
    async validateAsync() {
      const step = wasm.kjcore_document_import_validate_step
      if (typeof step !== 'function') return
      let deadline = performance.now() + 9
      while (true) {
        signal?.throwIfAborted()
        const result = Number(step(handle, 2048))
        if (result === 1) return
        if (result !== 0) throw failure(wasm, 'document_import_validate_step', result)
        if (performance.now() >= deadline) {
          await yieldImportTask()
          deadline = performance.now() + 9
        }
      }
    },
    finish() {
      signal?.throwIfAborted()
      const id = Number(wasm.kjcore_document_import_finish!(handle))
      if (!Number.isInteger(id) || id <= 0) throw failure(wasm, 'document_import_finish', id)
      pending = false
      return new KJCoreDocumentSession(wasm, id)
    },
    dispose() { if (pending) wasm.kjcore_document_import_abort!(handle) },
  }
}

export function openKJCoreDocumentBatches(module: unknown, input: KJCoreDocumentBatches): KJCoreDocumentSession {
  const stage = beginImport(module, input)
  try {
    for (const batch of input.batches) stage.append(batch)
    return stage.finish()
  } finally { stage.dispose() }
}

export async function openKJCoreDocumentBatchStream(module: unknown, input: KJCoreDocumentBatchStream): Promise<KJCoreDocumentSession> {
  const stage = beginImport(module, input)
  const { signal } = input
  // A producer may be blocked on I/O. Cancellation must release the native
  // staging area without waiting for the next batch or a slow iterator.return().
  let iterator: AsyncIterator<WorkerPage> | Iterator<WorkerPage> | undefined
  let finished = false
  try {
    iterator = Symbol.asyncIterator in input.batches
      ? input.batches[Symbol.asyncIterator]()
      : input.batches[Symbol.iterator]()
    while (true) {
      signal?.throwIfAborted()
      const item = signal ? await nextBatch(iterator, signal) : await iterator.next()
      if (item.done) {
        finished = true
        await stage.validateAsync()
        return stage.finish()
      }
      stage.append(item.value)
    }
  } finally {
    stage.dispose()
    if (!finished) {
      try { void Promise.resolve(iterator?.return?.()).catch(() => {}) } catch { /* Preserve the import error. */ }
    }
  }
}

async function nextBatch(iterator: AsyncIterator<WorkerPage> | Iterator<WorkerPage>, signal: AbortSignal) {
  let onAbort: () => void
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason)
    signal.addEventListener('abort', onAbort, { once: true })
  })
  try { return await Promise.race([iterator.next(), aborted]) }
  finally { signal.removeEventListener('abort', onAbort!) }
}

export interface KJCoreDocumentAuthority {
  readonly id: 'kanjie.kjcore.document-wasm'
  readonly authoritative: true
  readonly modelVersion: number
  open(source: KJCoreDocumentInput): KJCoreDocumentSession
  openBatches?(source: KJCoreDocumentBatches): KJCoreDocumentSession
  openBatchStream?(source: KJCoreDocumentBatchStream): Promise<KJCoreDocumentSession>
}

export function createKJCoreDocumentAuthority(wasmModuleOrInstance: KJCoreDocumentModule | unknown): Readonly<KJCoreDocumentAuthority> {
  const wasm = assertDocumentAbi(wasmModuleOrInstance)
  return Object.freeze({
    ...(supportsBatches(wasm) ? {
      openBatches: (source: KJCoreDocumentBatches) => openKJCoreDocumentBatches(wasm, source),
      openBatchStream: (source: KJCoreDocumentBatchStream) => openKJCoreDocumentBatchStream(wasm, source),
    } : {}),
    id: 'kanjie.kjcore.document-wasm',
    authoritative: true,
    modelVersion: EXPECTED_MODEL_VERSION,
    open: (source: KJCoreDocumentInput) => openKJCoreDocumentSession(wasmModuleOrInstance, source),
  })
}

export const KJCORE_DOCUMENT_MODEL_VERSION = EXPECTED_MODEL_VERSION
