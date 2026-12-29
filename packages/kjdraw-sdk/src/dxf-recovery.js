// Generated from dxf-recovery.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJValidationError } from './errors.js';
import { canonicalStringify } from './utils.js';
export const missingLinksKey = 'dxf:missing-references:v1';
const originals = new WeakMap();
export function rememberRecoverySource(doc, text) {
    if (doc.header.sourceVersion === '2018') {
        originals.set(doc, {
            text,
            state: doc.snapshot(),
            damaged: Boolean(doc.getOpaquePayload(missingLinksKey))
        });
    }
}
export function hasRecoverySource(doc) {
    return originals.get(doc)?.damaged === true;
}
function fail(reason) {
    throw new KJValidationError('DXF recovery copy: ' + reason + '. Save KJD to keep all edits.');
}
function nonEntityState({ objects, revisions, revision, metadata, ...state }) {
    const { modifiedAt, ...rest } = metadata;
    return canonicalStringify([
        state,
        rest
    ]);
}
function sameSnapshotData(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    const prototype = Object.getPrototypeOf(a);
    if (prototype !== Object.getPrototypeOf(b) || prototype !== Array.prototype && prototype !== Object.prototype && prototype !== null) return false;
    if (Array.isArray(a) && (!Array.isArray(b) || a.length !== b.length)) return false;
    const keys = Object.keys(a);
    if (keys.length !== Object.keys(b).length) return false;
    for (const key of keys){
        if (!Object.hasOwn(b, key) || !sameSnapshotData(a[key], b[key])) return false;
    }
    return true;
}
function coordinateChanges(before, after, damaged) {
    if (before === after && Object.isFrozen(before)) return new Map();
    if (nonEntityState(before) !== nonEntityState(after) || Object.keys(before.objects).length !== Object.keys(after.objects).length) {
        fail('drawing structure changed');
    }
    const changes = new Map();
    for (const [id, old] of Object.entries(before.objects)){
        const current = after.objects[id];
        if (!current) fail('object removed');
        if (sameSnapshotData(current, old)) continue;
        const handle = old.source?.originalHandle;
        if (old.kind !== 'entity' || old.ownerId !== before.spaces.modelSpaceId || !handle || handle !== old.handle || changes.has(handle)) fail('ambiguous source identity');
        const values = new Map();
        const allowed = {
            ...old.payload
        };
        function replace(field, base) {
            const from = old.payload[field], to = current.payload[field];
            if (!Array.isArray(from) || !Array.isArray(to) || from.length !== 3 || to.length !== 3) fail('expected XYZ coordinates');
            for(let i = 0; i < 3; i++){
                if (!Number.isFinite(from[i]) || !Number.isFinite(to[i])) fail('non-finite coordinate');
                if (from[i] !== to[i]) values.set(base + i * 10, [
                    from[i],
                    to[i]
                ]);
            }
            allowed[field] = to;
        }
        if (old.type === 'LINE') {
            replace('start', 10);
            replace('end', 11);
        } else if (old.type === 'TEXT' && !damaged) {
            replace('position', 10);
            if (old.payload.alignmentPoint) replace('alignmentPoint', 11);
        } else if (old.type === 'POINT') replace('position', 10);
        else if (old.type === 'CIRCLE' || old.type === 'ARC') replace('center', 10);
        else fail('unsupported entity or edit');
        if (!values.size || canonicalStringify({
            ...old,
            payload: allowed
        }) !== canonicalStringify(current)) {
            fail('additional object changes');
        }
        changes.set(handle, {
            kind: old.type,
            values
        });
    }
    return changes;
}
export function writeRecoveryCopy(doc, version, damaged) {
    const source = originals.get(doc);
    if (!source || String(version ?? '2018') !== '2018') fail('requires the original imported 2018 drawing');
    if (source.damaged !== damaged) fail(source.damaged ? 'explicit missing-reference recovery required' : 'use coordinate-only export');
    const changes = coordinateChanges(source.state, doc.snapshot(), damaged);
    const text = source.text;
    const output = [];
    const seen = new Set();
    let cursor = 0, copied = 0, kind = '', section = '', target;
    let eof = false, groups = 0, awaitingName = false, identity = false;
    let sortTable = false;
    const applied = new Set();
    function line() {
        const start = cursor;
        const lf = text.indexOf('\n', cursor);
        cursor = lf < 0 ? text.length : lf + 1;
        const end = lf < 0 ? cursor : lf;
        return text.slice(start, text[end - 1] === '\r' ? end - 1 : end);
    }
    function finish() {
        if (target && (groups || target.values.size)) fail('missing coordinate or unterminated group');
        applied.clear();
        target = undefined;
        sortTable = false;
        identity = false;
        groups = 0;
    }
    while(cursor < text.length){
        const codeLine = line().trim();
        if (!codeLine && !text.slice(cursor).trim()) break;
        if (cursor >= text.length || !/^[0-9]+$/.test(codeLine)) fail('incomplete group pair');
        const code = Number(codeLine), start = cursor, raw = line(), value = raw.trim();
        if (eof) fail('unexpected record after EOF');
        if (code === 0) {
            finish();
            kind = value.toUpperCase();
            if (kind === 'SECTION') {
                if (section) fail('nested section');
                awaitingName = true;
            } else if (kind === 'ENDSEC') section = '';
            else if (kind === 'EOF') {
                if (section) fail('unclosed section before EOF');
                eof = true;
            }
        } else if (awaitingName) {
            if (code !== 2) fail('missing section name');
            section = value.toUpperCase();
            awaitingName = false;
        } else if (code === 102) {
            if (value.startsWith('{')) groups++;
            if (value === '}') groups--;
        } else if (!groups && code === 100 && section === 'OBJECTS' && kind === 'SORTENTSTABLE' && identity && value === 'AcDbSortentsTable') {
            sortTable = true;
        } else if (!groups && (code === 5 && !sortTable || code === 105)) {
            const key = value.toUpperCase();
            const change = changes.get(key);
            if (change) {
                if (seen.has(key) || identity || code !== 5 || section !== 'ENTITIES' || kind !== change.kind) fail('ambiguous entity handle');
                seen.add(key);
                target = change;
            } else if (target) fail('multiple entity handles');
            identity = true;
        } else if (target && !groups) {
            if (applied.has(code)) fail('duplicate coordinate');
            const pair = target.values.get(code);
            if (pair) {
                if (!value || Number(value) !== pair[0]) fail('coordinate mismatch');
                output.push(text.slice(copied, start), String(pair[1]));
                copied = start + raw.length;
                applied.add(code);
                target.values.delete(code);
            }
        }
    }
    finish();
    if (changes.size !== seen.size) fail('edit could not be located');
    output.push(text.slice(copied));
    if (!eof) {
        if (!damaged) fail('missing file terminators');
        if (section && section !== 'ENTITIES') fail('incomplete non-entity section');
        const nl = text.includes('\r\n') ? '\r\n' : '\n';
        if (!text.endsWith('\n')) output.push(nl);
        if (section) output.push([
            '0',
            'ENDSEC',
            ''
        ].join(nl));
        output.push([
            '0',
            'EOF',
            ''
        ].join(nl));
    }
    return output.join('');
}
