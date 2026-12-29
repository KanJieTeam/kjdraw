// Generated from utils.ts by scripts/build-typescript.mjs. Do not edit directly.
import { hashChunks } from './hash-chunks.js';
import { KJValidationError } from './errors.js';
export function clone(value) {
    return value === undefined ? value : structuredClone(value);
}
export function deepFreeze(value, seen = new WeakSet()) {
    if (!value || typeof value !== 'object' || seen.has(value)) return value;
    seen.add(value);
    for (const child of Object.values(value))deepFreeze(child, seen);
    return Object.freeze(value);
}
export function assertPlainObject(value, label) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new KJValidationError(`${label} must be an object`, {
            label,
            value
        });
    }
    return value;
}
export function normalizeName(value) {
    const text = String(value ?? '').trim();
    return /^[\x00-\x7f]*$/.test(text) ? text.toUpperCase() : text.toLocaleUpperCase('en-US');
}
export function canonicalize(value) {
    if (Array.isArray(value)) return value.map(canonicalize);
    if (!value || typeof value !== 'object') return value;
    const record = value;
    return Object.fromEntries(Object.keys(record).sort().map((key)=>[
            key,
            canonicalize(record[key])
        ]));
}
export function canonicalStringify(value, space = 0) {
    return JSON.stringify(canonicalize(value), null, space);
}
export function fnv1a64(text) {
    return hashChunks([
        String(text)
    ]);
}
function* canonicalArrayChunks(values) {
    yield '[';
    for(let start = 0; start < values.length; start += 512){
        if (start) yield ',';
        yield canonicalStringify(values.slice(start, start + 512)).slice(1, -1);
    }
    yield ']';
}
export function stableHash(value) {
    if (Array.isArray(value) && value.length > 1024) return hashChunks(canonicalArrayChunks(value));
    return fnv1a64(canonicalStringify(value));
}
export function toHexHandle(value) {
    const number = typeof value === 'bigint' ? value : BigInt(value);
    if (number < 1n) throw new KJValidationError('Handle counter must be positive');
    return number.toString(16).toUpperCase();
}
export function fromHexHandle(value) {
    const text = String(value ?? '').trim();
    if (!/^[0-9A-F]+$/i.test(text)) throw new KJValidationError(`Invalid handle: ${text}`);
    return BigInt(`0x${text}`);
}
export function nowIso(clock = Date) {
    return new clock().toISOString();
}
