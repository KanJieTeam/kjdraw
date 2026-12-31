// Generated from worker-document.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJValidationError } from '../errors.js';
export class KJCoreWorkerDocumentSession {
    #revision;
    #busy = false;
    #claimed = false;
    #prepared;
    #transport;
    objectDeltaVersion;
    constructor(options){
        const { revision, commit, serialize, close, commitObjectDelta, preparedDrawing, objectDeltaVersion } = options;
        if (!Number.isSafeInteger(revision) || revision < 0 || typeof commit !== 'function' || typeof serialize !== 'function' || typeof close !== 'function') throw new KJValidationError('Invalid worker document transport');
        this.#revision = revision;
        this.#prepared = preparedDrawing && {
            ...preparedDrawing
        };
        this.#transport = {
            commit,
            serialize,
            close,
            ...commitObjectDelta && {
                commitObjectDelta
            }
        };
        this.objectDeltaVersion = objectDeltaVersion === 1 && typeof commitObjectDelta === 'function' ? 1 : 0;
    }
    get closed() {
        return !this.#transport;
    }
    get revision() {
        return this.#revision;
    }
    get supportsObjectDelta() {
        return !this.closed && this.objectDeltaVersion === 1;
    }
    claimDeferred() {
        this.#ready();
        if (this.#claimed) throw new KJValidationError('Worker document session is already attached');
        this.#prepared = undefined;
        this.#claimed = true;
    }
    claimPrepared(source, documentId, revision, fingerprint) {
        this.#ready();
        if (this.#claimed) throw new KJValidationError('Worker document session is already attached');
        const expected = this.#prepared;
        if (!expected || expected.source !== source || expected.documentId !== documentId || revision !== this.#revision || expected.fingerprint !== fingerprint) {
            this.#invalidate();
            throw new KJValidationError('Prepared worker drawing does not match its source, revision or fingerprint');
        }
        this.#prepared = undefined;
        this.#claimed = true;
    }
    async serialize() {
        this.#ready();
        this.#busy = true;
        try {
            return await this.#read(this.#revision);
        } catch (error) {
            this.#invalidate();
            throw error;
        } finally{
            this.#busy = false;
        }
    }
    async #read(revision) {
        if (!this.#transport) throw new KJValidationError('Worker document session is closed');
        const text = await this.#transport.serialize();
        if (this.closed || typeof text !== 'string' || JSON.parse(text)?.revision !== revision) {
            throw new KJValidationError('Invalid or obsolete worker document snapshot');
        }
        return text;
    }
    async commit(source, expectedRevision = this.#revision) {
        const result = await this.#write(source, expectedRevision, false);
        if (typeof result !== 'string') throw new KJValidationError('Missing worker document snapshot');
        return result;
    }
    async commitObjectDelta(source, expectedRevision = this.#revision) {
        return this.#write(source, expectedRevision, true);
    }
    async #write(source, expectedRevision, delta) {
        const transport = this.#ready();
        const send = delta ? transport.commitObjectDelta : transport.commit;
        if (!send || delta && !this.supportsObjectDelta) throw new KJValidationError('Worker object deltas unavailable');
        if (expectedRevision !== this.#revision || !Number.isSafeInteger(expectedRevision + 1)) throw new KJValidationError('Invalid worker base revision');
        const next = expectedRevision + 1;
        this.#busy = true;
        try {
            let result = await send(source, expectedRevision);
            if (this.closed || (typeof result === 'string' ? JSON.parse(result)?.revision : result) !== next) {
                throw new KJValidationError('Invalid or obsolete worker commit response');
            }
            if (!delta && typeof result === 'number') result = await this.#read(next);
            if (this.closed) throw new KJValidationError('Worker closed during commit');
            this.#revision = next;
            return result;
        } catch (error) {
            this.#invalidate();
            throw error;
        } finally{
            this.#busy = false;
        }
    }
    #ready() {
        if (!this.#transport || this.#busy) throw new KJValidationError('Worker document session is closed or busy');
        return this.#transport;
    }
    #invalidate() {
        try {
            this.close();
        } catch  {}
    }
    close() {
        const transport = this.#transport;
        if (!transport) return;
        this.#transport = undefined;
        this.#prepared = undefined;
        transport.close();
    }
}
