import { KJValidationError } from '../errors.js'

export interface KJWorkerBatchOptions {
  metadata: string | object
  objectCount: number
  byteLengths: readonly number[]
  batches: Iterable<Uint8Array> | AsyncIterable<Uint8Array>
  signal?: AbortSignal
}

type Awaitable<T> = T | Promise<T>
type Commit = (source: string, expectedRevision: number) => Awaitable<string | number>
export interface KJWorkerDocumentOptions {
  revision: number
  createFingerprintAccumulator?: () => unknown
  preparedDrawing?: { source: string | Blob; documentId: string; fingerprint: string }
  objectDeltaVersion?: number
  commit: Commit
  commitObjectDelta?: Commit
  serialize: () => Awaitable<string>
  close: () => void
}

/** The host owns the Worker and the RPC transport. Each session belongs to
 * one drawing. A lost reply may have advanced the Worker, so fail closed. */
export class KJCoreWorkerDocumentSession {
  #revision: number
  #busy = false
  #claimed = false
  #prepared: KJWorkerDocumentOptions['preparedDrawing']
  #transport: Pick<KJWorkerDocumentOptions, 'commit' | 'commitObjectDelta' | 'serialize' | 'close'> | undefined
  readonly objectDeltaVersion: number

  constructor(options: KJWorkerDocumentOptions) {
    const { revision, commit, serialize, close, commitObjectDelta, preparedDrawing, objectDeltaVersion } = options
    if (!Number.isSafeInteger(revision) || revision < 0 || typeof commit !== 'function' ||
        typeof serialize !== 'function' || typeof close !== 'function') throw new KJValidationError('Invalid worker document transport')
    this.#revision = revision
    this.#prepared = preparedDrawing && { ...preparedDrawing }
    this.#transport = { commit, serialize, close, ...(commitObjectDelta && { commitObjectDelta }) }
    this.objectDeltaVersion = objectDeltaVersion === 1 && typeof commitObjectDelta === 'function' ? 1 : 0
  }

  get closed(): boolean { return !this.#transport }
  get revision(): number { return this.#revision }
  get supportsObjectDelta(): boolean { return !this.closed && this.objectDeltaVersion === 1 }

  /** Reserve a previously unbound session until the full readback validates. */
  claimDeferred(): void {
    this.#ready()
    if (this.#claimed) throw new KJValidationError('Worker document session is already attached')
    this.#prepared = undefined
    this.#claimed = true
  }

  /** Release the prepared source immediately after checking the one-time handoff. */
  claimPrepared(source: string | Blob, documentId: string, revision: number, fingerprint: string): void {
    this.#ready()
    if (this.#claimed) throw new KJValidationError('Worker document session is already attached')
    const expected = this.#prepared
    if (!expected || expected.source !== source || expected.documentId !== documentId ||
        revision !== this.#revision || expected.fingerprint !== fingerprint) {
      this.#invalidate()
      throw new KJValidationError('Prepared worker drawing does not match its source, revision or fingerprint')
    }
    this.#prepared = undefined
    this.#claimed = true
  }

  async serialize(): Promise<string> {
    this.#ready()
    this.#busy = true
    try { return await this.#read(this.#revision) }
    catch (error) { this.#invalidate(); throw error }
    finally { this.#busy = false }
  }

  async #read(revision: number): Promise<string> {
    if (!this.#transport) throw new KJValidationError('Worker document session is closed')
    const text = await this.#transport.serialize()
    if (this.closed || typeof text !== 'string' || JSON.parse(text)?.revision !== revision) {
      throw new KJValidationError('Invalid or obsolete worker document snapshot')
    }
    return text
  }

  async commit(source: string, expectedRevision = this.#revision): Promise<string> {
    const result = await this.#write(source, expectedRevision, false)
    if (typeof result !== 'string') throw new KJValidationError('Missing worker document snapshot')
    return result
  }

  /** A numeric acknowledgment requires an independent full-document readback. */
  async commitObjectDelta(source: string, expectedRevision = this.#revision): Promise<string | number> {
    return this.#write(source, expectedRevision, true)
  }

  async #write(source: string, expectedRevision: number, delta: boolean): Promise<string | number> {
    const transport = this.#ready()
    const send = delta ? transport.commitObjectDelta : transport.commit
    if (!send || (delta && !this.supportsObjectDelta)) throw new KJValidationError('Worker object deltas unavailable')
    if (expectedRevision !== this.#revision || !Number.isSafeInteger(expectedRevision + 1)) throw new KJValidationError('Invalid worker base revision')
    const next = expectedRevision + 1
    this.#busy = true
    try {
      let result = await send(source, expectedRevision)
      if (this.closed || (typeof result === 'string' ? JSON.parse(result)?.revision : result) !== next) {
        throw new KJValidationError('Invalid or obsolete worker commit response')
      }
      if (!delta && typeof result === 'number') result = await this.#read(next)
      if (this.closed) throw new KJValidationError('Worker closed during commit')
      this.#revision = next
      return result
    } catch (error) { this.#invalidate(); throw error }
    finally { this.#busy = false }
  }

  #ready() {
    if (!this.#transport || this.#busy) throw new KJValidationError('Worker document session is closed or busy')
    return this.#transport
  }
  #invalidate(): void {
    try { this.close() } catch { /* Keep the original transport error. */ }
  }
  close(): void {
    const transport = this.#transport
    if (!transport) return
    // A failed session can remain attached as a write barrier. Release the
    // host callbacks and any source buffers even if its close hook throws.
    this.#transport = undefined
    this.#prepared = undefined
    transport.close()
  }
}
