// Generated from dxf-adapter.ts by scripts/build-typescript.mjs. Do not edit directly.
import { isBinaryDXF, decodeBinaryDXF } from './format-tools-binary.js';
import { planArcExports } from './geometry/arc-degree-plan.js';
import { arcDegrees, arcRadians, resolveArcDegrees } from './geometry/arc-angle-units.js';
import { missingLinksKey, rememberRecoverySource, writeRecoveryCopy } from './dxf-recovery.js';
import { captureDxfGroups, DXF_GROUPS_KEY, prepareDxfGroups } from './dxf-groups.js';
import { KJDocument } from './document.js';
import { createId } from './ids.js';
import { attachDxfAttributes, collectLinePages, dxfImportTransaction } from './import-scheduler.js';
import { readDxfInWorker } from './dxf-worker-client.js';
import { KJValidationError } from './errors.js';
import { defineFileAdapter } from './file-adapters.js';
import { createEmptyDocumentState } from './schema.js';
import { projectDimension, resolveDimensionAnnotationStyle } from './geometry/annotation.js';
import { normalizeSplineDefinition, splinePoint2 } from './geometry/curves.js';
import { hatchPatternLines } from './geometry/hatch.js';
import { normalizeStandardEntityPayload } from './standard-entities.js';
import { normalizeDimensionAssociations } from './dimension-associations.js';
import { hashChunks } from './hash-chunks.js';
import { canonicalStringify, normalizeName, fromHexHandle, toHexHandle } from './utils.js';
import { PLOT_SETTING_FIELDS, validatePlotSettings } from './plot-settings.js';
import { DXF_ALIGNED_CONTEXT, DXF_VIEWPORT_METADATA_KEY, DXF_VIEWPORT_METADATA_UNSUPPORTED_KEY, captureViewportMetadata, prepareViewportMetadata, viewportMetadataReferenceMap, isViewportMetadataReference } from './dxf-viewport-metadata.js';
import { validateDxfLayoutGeometry } from './layout-geometry.js';
function leaderAnnotationFlag(type) {
    switch(type){
        case 'MTEXT':
            return 0;
        case 'TOLERANCE':
            return 1;
        case 'INSERT':
            return 2;
        default:
            return null;
    }
}
function readDimensionAssociationHandles(record) {
    const starts = record.tags.map((tag, index)=>tag.code === 1001 && tag.value === 'KJDRAW' ? index : -1).filter((index)=>index >= 0);
    if (!starts.length) return null;
    if (starts.length !== 1) throw new KJValidationError('Duplicate KJDRAW DIMENSION association XDATA');
    let index = starts[0] + 1;
    if (record.tags[index]?.code !== 1000 || record.tags[index]?.value !== 'DIMASSOC1') throw new KJValidationError('Unsupported KJDRAW DIMENSION association XDATA');
    const chunks = [];
    while(record.tags[++index]?.code === 1000){
        chunks.push(record.tags[index].value);
        if (chunks.length > 20) throw new KJValidationError('KJDRAW DIMENSION association XDATA exceeds its chunk budget');
    }
    if (!chunks.length) throw new KJValidationError('KJDRAW DIMENSION association XDATA is empty');
    let parsed;
    try {
        parsed = JSON.parse(chunks.join(''));
    } catch  {
        throw new KJValidationError('Malformed KJDRAW DIMENSION association XDATA');
    }
    if (!Array.isArray(parsed) || !parsed.length || parsed.length > 4) throw new KJValidationError('KJDRAW DIMENSION association XDATA requires 1-4 references');
    return parsed.map((candidate, offset)=>{
        if (!Array.isArray(candidate) || candidate.length < 3 || candidate.length > 5) throw new KJValidationError(`Malformed KJDRAW DIMENSION association ${offset}`);
        const [definitionPointIndex, entityHandle, feature, parameter] = candidate;
        if (typeof entityHandle !== 'string' || !/^[0-9A-F]+$/.test(entityHandle)) throw new KJValidationError(`Invalid KJDRAW DIMENSION association handle ${offset}`);
        const normalized = normalizeDimensionAssociations([
            {
                definitionPointIndex,
                entityId: 'pending',
                feature,
                ...feature === 'vertex' ? {
                    vertexIndex: parameter
                } : {},
                ...feature === 'curve' ? {
                    angle: parameter
                } : {}
            }
        ])[0];
        const { entityId: _pending, ...association } = normalized;
        return {
            ...association,
            entityHandle
        };
    });
}
function readDimensionOverrides(record) {
    const result = {};
    let acad = false;
    for(let index = 0; index < record.tags.length; index++){
        const tag = record.tags[index];
        if (tag.code === 1001) {
            acad = tag.value === 'ACAD';
            continue;
        }
        if (!acad || tag.code !== 1000 || tag.value !== 'DSTYLE' || record.tags[index + 1]?.code !== 1002 || record.tags[index + 1]?.value !== '{') continue;
        index += 2;
        while(index < record.tags.length){
            const key = record.tags[index], value = record.tags[index + 1];
            if (key.code === 1002 && key.value === '}') break;
            if (key.code !== 1070 || !value) throw new KJValidationError('Malformed DIMENSION DSTYLE override');
            const code = Number(key.value), number = Number(value.value);
            const lengthProperty = {
                40: 'overallScale',
                41: 'arrowSize',
                42: 'extensionOffset',
                44: 'extensionBeyond'
            }[code];
            if (lengthProperty) {
                if (value.code !== 1040 || !value.value.trim() || !Number.isFinite(number) || result[lengthProperty] !== undefined) throw new KJValidationError('Invalid or duplicate DIMENSION annotation style override');
                result[lengthProperty] = number;
            }
            const precisionCode = [
                2,
                5
            ].includes(Number(first(record, 70, '0')) & 7) ? 179 : 271;
            if (code === 140 || code === precisionCode) {
                if (!value.value.trim() || !Number.isFinite(number) || (code === 140 ? value.code !== 1040 || number <= 0 : value.code !== 1070 || !Number.isInteger(number) || number < (code === 179 ? -1 : 0) || number > 8)) throw new KJValidationError('Invalid DIMENSION text height or precision override');
                const property = code === 140 ? 'textHeight' : 'precision';
                if (result[property] !== undefined) throw new KJValidationError('Duplicate DIMENSION DSTYLE override');
                result[property] = number;
            }
            if (precisionCode === 179 && code === 271) {
                if (value.code !== 1070 || !Number.isInteger(number) || number < 0 || number > 8) throw new KJValidationError('Invalid DIMENSION inherited linear precision override');
                result.linearPrecision = number;
            }
            if (code === 275) {
                if (value.code !== 1070 || !Number.isInteger(number) || number < 0 || number > 3 || result.angularUnits !== undefined) throw new KJValidationError('Invalid DIMENSION angular units override');
                result.angularUnits = number;
            }
            index += 2;
        }
    }
    return result;
}
function readPlotSettings(record) {
    const start = record.tags.findIndex((tag)=>tag.code === 100 && tag.value === 'AcDbPlotSettings');
    if (start < 0) return undefined;
    const end = record.tags.findIndex((tag, index)=>index > start && tag.code === 100);
    const tags = record.tags.slice(start + 1, end < 0 ? undefined : end);
    const result = {};
    for (const [key, [code, kind]] of Object.entries(PLOT_SETTING_FIELDS)){
        const matches = tags.filter((tag)=>tag.code === code);
        if (matches.length > 1) throw new KJValidationError(`Duplicate DXF plot setting: ${key}`);
        const tag = matches[0];
        if (tag) result[key] = kind === 'string' ? tag.value : tag.value.trim() ? Number(tag.value) : NaN;
    }
    validatePlotSettings(result);
    return Object.keys(result).length ? result : undefined;
}
function dxfPayload(record) {
    return record.payload ?? {};
}
function dxfEntity(record) {
    return {
        type: record.type,
        handle: record.handle,
        ownerId: record.ownerId,
        source: record.source,
        payload: dxfPayload(record)
    };
}
function dxfNamedRecord(record) {
    return {
        id: record.id,
        name: String(record.name ?? ''),
        type: record.type,
        handle: record.handle,
        payload: dxfPayload(record)
    };
}
function vertexPoint(vertex) {
    if (Array.isArray(vertex)) return [
        Number(vertex[0]),
        Number(vertex[1]),
        Number(vertex[2] ?? 0)
    ];
    return vertex.point;
}
function documentTableRecords(document, name) {
    const table = document.getTable(name);
    if (!table) throw new KJValidationError(`KJDocument table is unavailable: ${name}`);
    return table.records;
}
const PRODUCT_VERSIONS = Object.freeze([
    'R14',
    '2000',
    '2004',
    '2010',
    '2013',
    '2018',
    '2024'
]);
const VERSIONS = Object.freeze([
    'R12',
    '2007',
    ...PRODUCT_VERSIONS
]);
const ACADVER = Object.freeze({
    R12: 'AC1009',
    R14: 'AC1014',
    2000: 'AC1015',
    2004: 'AC1018',
    2007: 'AC1021',
    2010: 'AC1024',
    2013: 'AC1027',
    2018: 'AC1032',
    2024: 'AC1032'
});
const VERSION_BY_CODE = Object.freeze({
    AC1009: 'R12',
    AC1014: 'R14',
    AC1015: '2000',
    AC1018: '2004',
    AC1021: '2007',
    AC1024: '2010',
    AC1027: '2013',
    AC1032: '2018'
});
const READ_TYPES = Object.freeze([
    'LINE',
    'XLINE',
    'RAY',
    'POINT',
    'CIRCLE',
    'ARC',
    'LWPOLYLINE',
    'POLYLINE',
    'ELLIPSE',
    'SPLINE',
    'TEXT',
    'MTEXT',
    'ATTDEF',
    'ATTRIB',
    'INSERT',
    'HATCH',
    'LEADER',
    'DIMENSION',
    'TOLERANCE',
    'SOLID',
    'VIEWPORT',
    'WIPEOUT',
    'PROXY_ENTITY'
]);
const WRITE_TYPES = new Set([
    'LINE',
    'XLINE',
    'RAY',
    'POINT',
    'CIRCLE',
    'ARC',
    'LWPOLYLINE',
    'POLYLINE',
    'ELLIPSE',
    'SPLINE',
    'TEXT',
    'MTEXT',
    'ATTDEF',
    'ATTRIB',
    'INSERT',
    'HATCH',
    'LEADER',
    'DIMENSION',
    'TOLERANCE',
    'SOLID',
    'VIEWPORT',
    'WIPEOUT',
    'PROXY_ENTITY'
]);
function lightweightPolylineFlags(payload) {
    const flags = payload.dxfFlags ?? 0;
    if (![
        0,
        1,
        128,
        129
    ].includes(flags)) throw new KJValidationError('DXF LWPOLYLINE dxfFlags must contain only the Closed and Plinegen bits');
    return flags & 128 | (payload.closed ? 1 : 0);
}
const DIMENSION_TYPE_BY_CODE = Object.freeze({
    0: 'ROTATED',
    1: 'ALIGNED',
    2: 'ANGULAR',
    3: 'DIAMETER',
    4: 'RADIUS',
    5: 'ANGULAR_3_POINT',
    6: 'ORDINATE'
});
const DIMENSION_CODE_BY_TYPE = Object.freeze(Object.fromEntries(Object.entries(DIMENSION_TYPE_BY_CODE).map(([code, type])=>[
        type,
        Number(code)
    ])));
const VERSION_RANK = Object.freeze({
    R12: 0,
    R14: 1,
    2000: 2,
    2004: 3,
    2007: 3.5,
    2010: 4,
    2013: 5,
    2018: 6,
    2024: 6
});
const MIN_ENTITY_VERSION = Object.freeze({
    ELLIPSE: 'R14',
    SPLINE: 'R14',
    MTEXT: 'R14',
    LEADER: 'R14',
    HATCH: 'R14',
    WIPEOUT: '2000',
    XLINE: '2000',
    RAY: '2000',
    VIEWPORT: 'R14'
});
const CODE_PAGE_LABELS = Object.freeze({
    'ANSI_936': 'gb18030',
    'ANSI_950': 'big5',
    'ANSI_932': 'shift_jis',
    'ANSI_949': 'euc-kr',
    'ANSI_1252': 'windows-1252',
    'UTF-8': 'utf-8',
    'UTF8': 'utf-8'
});
export const DXF_DEFAULT_READ_LIMITS = Object.freeze({
    maxBytes: 64 * 1024 ** 2,
    maxTags: 4_000_000,
    maxEntities: 250_000
});
function abortDXF(options) {
    if (options.signal?.aborted) throw new KJValidationError('DXF read aborted');
}
function reportDXF(options, phase, completed, unit, total) {
    options.onProgress?.(Object.freeze({
        phase,
        completed,
        ...total === undefined ? {} : {
            total
        },
        unit
    }));
    abortDXF(options);
}
const yieldDXF = ()=>new Promise((resolve)=>setTimeout(resolve, 0));
function readLimits(options = {}) {
    const source = 'limits' in options && options.limits ? options.limits : options;
    const limits = {
        maxBytes: Math.max(1, Number(source.maxBytes ?? DXF_DEFAULT_READ_LIMITS.maxBytes)),
        maxTags: Math.max(1, Number(source.maxTags ?? DXF_DEFAULT_READ_LIMITS.maxTags)),
        maxEntities: Math.max(1, Number(source.maxEntities ?? DXF_DEFAULT_READ_LIMITS.maxEntities))
    };
    if (!Object.values(limits).every(Number.isFinite)) throw new KJValidationError('DXF read limits must be finite positive numbers');
    return limits;
}
function assertSourceSize(size, limits) {
    if (size !== undefined && Number.isFinite(size) && size > limits.maxBytes) throw new KJValidationError(`DXF source exceeds the ${limits.maxBytes} byte read limit`);
}
function dxfDecoder(bytes) {
    const probe = new TextDecoder('windows-1252').decode(bytes.subarray(0, Math.min(bytes.length, 65536)));
    const version = probe.match(/\$ACADVER\s*\r?\n\s*1\s*\r?\n\s*AC(\d+)/i);
    if (version && Number(version[1]) >= 1021) {
        return new TextDecoder('utf-8', {
            fatal: true,
            ignoreBOM: true
        });
    }
    const match = probe.match(/\$DWGCODEPAGE\s*\r?\n\s*3\s*\r?\n\s*([^\r\n]+)/i);
    const codePage = normalizeName(match?.[1] ?? 'UTF-8');
    const label = CODE_PAGE_LABELS[codePage] ?? 'utf-8';
    try {
        return new TextDecoder(label);
    } catch  {
        return new TextDecoder();
    }
}
function decodeBytes(bytes, decoder = dxfDecoder(bytes), stream = false) {
    try {
        return decoder.decode(bytes, {
            stream
        });
    } catch  {
        throw new KJValidationError('Modern DXF requires valid UTF-8 bytes; decode a nonstandard source explicitly before importing');
    }
}
async function sourceText(source, options = {}) {
    const limits = readLimits(options);
    const readOptions = options;
    const decode = (bytes)=>isBinaryDXF(bytes) ? decodeBinaryDXF(bytes, limits) : decodeBytes(bytes);
    abortDXF(readOptions);
    if (typeof source === 'string') {
        const size = new TextEncoder().encode(source).byteLength;
        assertSourceSize(size, limits);
        reportDXF(readOptions, 'source', size, 'bytes', size);
        return source;
    }
    if (source instanceof Uint8Array) {
        assertSourceSize(source.byteLength, limits);
        reportDXF(readOptions, 'source', source.byteLength, 'bytes', source.byteLength);
        return decode(source);
    }
    if (source instanceof ArrayBuffer) {
        assertSourceSize(source.byteLength, limits);
        reportDXF(readOptions, 'source', source.byteLength, 'bytes', source.byteLength);
        return decode(new Uint8Array(source));
    }
    if (source !== null && typeof source === 'object' && 'stream' in source && typeof source.stream === 'function') {
        const streamed = source;
        assertSourceSize(streamed.size, limits);
        const reader = streamed.stream().getReader(), chunks = [];
        let completed = 0, reported = -1;
        try {
            while(true){
                abortDXF(readOptions);
                const next = await reader.read();
                if (next.done) break;
                const chunk = next.value;
                completed += chunk.byteLength;
                assertSourceSize(completed, limits);
                chunks.push(chunk);
                if (completed - reported >= 1024 * 1024 || completed === streamed.size) {
                    reportDXF(readOptions, 'source', completed, 'bytes', streamed.size);
                    reported = completed;
                }
            }
        } catch (error) {
            await reader.cancel().catch(()=>undefined);
            throw error;
        }
        const bytes = new Uint8Array(completed);
        let offset = 0;
        for (const chunk of chunks){
            bytes.set(chunk, offset);
            offset += chunk.byteLength;
        }
        if (reported !== completed) reportDXF(readOptions, 'source', completed, 'bytes', streamed.size ?? completed);
        return decode(bytes);
    }
    if (source !== null && typeof source === 'object' && 'arrayBuffer' in source && typeof source.arrayBuffer === 'function') {
        const sized = source;
        assertSourceSize(sized.size, limits);
        const bytes = new Uint8Array(await sized.arrayBuffer());
        abortDXF(readOptions);
        assertSourceSize(bytes.byteLength, limits);
        reportDXF(readOptions, 'source', bytes.byteLength, 'bytes', sized.size ?? bytes.byteLength);
        return decode(bytes);
    }
    if (source !== null && typeof source === 'object' && 'text' in source && typeof source.text === 'function') {
        const sized = source;
        assertSourceSize(sized.size, limits);
        const text = await sized.text();
        abortDXF(readOptions);
        assertSourceSize(new TextEncoder().encode(text).byteLength, limits);
        reportDXF(readOptions, 'source', sized.size ?? text.length, 'bytes', sized.size);
        return text;
    }
    throw new KJValidationError('DXF source must be text, bytes, or Blob/File');
}
async function tagsFromText(text, options = {}) {
    const limits = readLimits(options);
    const tags = [];
    let cursor = text.charCodeAt(0) === 0xFEFF ? 1 : 0, lineNumber = 1, lastYield = cursor;
    const line = ()=>{
        if (cursor >= text.length) return null;
        const end = text.indexOf('\n', cursor), value = text.slice(cursor, end < 0 ? text.length : end);
        cursor = end < 0 ? text.length : end + 1;
        return value.endsWith('\r') ? value.slice(0, -1) : value;
    };
    while(cursor < text.length){
        const codeLine = line(), valueLine = line();
        if (codeLine === null || valueLine === null) break;
        const code = Number(codeLine.trim());
        if (!Number.isInteger(code)) throw new KJValidationError(`Invalid DXF group code at line ${lineNumber}`);
        if (tags.length >= limits.maxTags) throw new KJValidationError(`DXF tag count exceeds the ${limits.maxTags} read limit`);
        tags.push({
            code,
            value: code === 1 || code === 3 || code === 1000 ? valueLine : valueLine.trimEnd()
        });
        lineNumber += 2;
        if (cursor - lastYield >= 256 * 1024) {
            reportDXF(options, 'parse', tags.length, 'tags');
            await yieldDXF();
            abortDXF(options);
            lastYield = cursor;
        }
    }
    reportDXF(options, 'parse', tags.length, 'tags', tags.length);
    return tags;
}
function section(tags, name) {
    const normalizedName = normalizeName(name);
    for(let index = 0; index < tags.length - 1; index += 1){
        if (tags[index].code === 0 && normalizeName(tags[index].value) === 'SECTION' && tags[index + 1].code === 2 && normalizeName(tags[index + 1].value) === normalizedName) {
            const end = tags.findIndex((tag, position)=>position > index + 1 && tag.code === 0 && normalizeName(tag.value) === 'ENDSEC');
            return tags.slice(index + 2, end < 0 ? tags.length : end);
        }
    }
    return [];
}
function records(tags) {
    const output = [];
    let current = null;
    for (const tag of tags){
        if (tag.code === 0) {
            if (current) output.push(current);
            current = {
                type: normalizeName(tag.value),
                tags: []
            };
        } else if (current) current.tags.push(tag);
    }
    if (current) output.push(current);
    return output;
}
function recordOwner(record) {
    let depth = 0;
    for (const tag of record.tags){
        if (tag.code === 102) {
            if (String(tag.value).startsWith('{')) depth++;
            else if (tag.value === '}') depth = Math.max(0, depth - 1);
        } else if (tag.code === 330 && depth === 0) return String(tag.value).trim().toUpperCase();
    }
    return '';
}
function reactorHandles(record) {
    const handles = [];
    let active = false;
    for (const tag of record.tags){
        if (tag.code === 102) {
            if (tag.value === '{ACAD_REACTORS') {
                if (active) throw new KJValidationError('Malformed DXF entity reactor group');
                active = true;
            } else if (active && tag.value === '}') active = false;
            else if (active) throw new KJValidationError('Unsupported nested DXF entity reactor group');
        } else if (active) {
            const handle = tag.value.trim().toUpperCase();
            if (tag.code !== 330 || !/^[0-9A-F]+$/.test(handle) || handle === '0' || handles.length >= 4096) throw new KJValidationError('Invalid DXF entity reactor reference');
            handles.push(handle);
        }
    }
    if (active) throw new KJValidationError('Unclosed DXF entity reactor group');
    return handles;
}
function readHatchStyle(record) {
    const tags = values(record, 75), style = tags.length ? Number(tags[0]) : 0;
    if (tags.length > 1 || tags.length && !/^[ \t]*[+-]?\d+[ \t]*$/.test(String(tags[0])) || ![
        0,
        1,
        2
    ].includes(style)) throw new KJValidationError('DXF HATCH island style must be 0, 1 or 2');
    return style;
}
function nativeHatchStyle(payload) {
    const style = payload.hatchStyle === undefined ? payload.rawTags ? readHatchStyle({
        type: 'HATCH',
        tags: [
            ...payload.rawTags
        ]
    }) : 0 : payload.hatchStyle;
    if (typeof style !== 'number' || ![
        0,
        1,
        2
    ].includes(style)) throw new KJValidationError('DXF HATCH island style must be 0, 1 or 2');
    return style;
}
function isSpaceBlock(name) {
    return /^[*$](MODEL_SPACE|PAPER_SPACE(?:_?\d+)?)$/.test(normalizeName(name));
}
function collapseLegacyPolylines(source) {
    const output = [];
    for(let index = 0; index < source.length; index += 1){
        const record = source[index];
        if (record.type !== 'POLYLINE') {
            output.push(record);
            continue;
        }
        const vertices = [];
        let cursor = index + 1;
        while(cursor < source.length && source[cursor].type === 'VERTEX'){
            vertices.push(source[cursor]);
            cursor += 1;
        }
        const sequenceEnd = source[cursor]?.type === 'SEQEND' ? source[cursor] : null;
        output.push({
            ...record,
            vertices,
            sequenceEnd
        });
        index = sequenceEnd ? cursor : cursor - 1;
    }
    return output;
}
function collapseInsertAttributes(source) {
    const output = [];
    for(let index = 0; index < source.length; index++){
        const record = source[index];
        if (record.type !== 'INSERT' || number(record, 66) !== 1) {
            output.push(record);
            continue;
        }
        const attributes = [];
        const insertHandle = String(first(record, 5, '')).toUpperCase(), spaceHandle = recordOwner(record);
        let cursor = index + 1;
        while(source[cursor]?.type === 'ATTRIB')attributes.push(source[cursor++]);
        const sequenceEnd = source[cursor];
        if (sequenceEnd?.type !== 'SEQEND') throw new KJValidationError('DXF INSERT attribute sequence is missing SEQEND');
        for (const child of [
            ...attributes,
            sequenceEnd
        ]){
            const owner = recordOwner(child);
            if (owner && owner !== insertHandle && owner !== spaceHandle) throw new KJValidationError('DXF INSERT attribute sequence references a different owner');
            if (values(child, 67).length && number(child, 67) !== number(record, 67)) throw new KJValidationError('DXF INSERT attribute sequence has a conflicting space hint');
            if (first(child, 410) && first(record, 410) && normalizeName(first(child, 410)) !== normalizeName(first(record, 410))) throw new KJValidationError('DXF INSERT attribute sequence has a conflicting layout hint');
            if (child.type === 'ATTRIB' && child.tags.some((tag)=>tag.code === 100 && tag.value === 'AcDbMText')) throw new KJValidationError('Embedded multiline DXF ATTRIB is not supported; import stopped to preserve its content');
        }
        output.push({
            ...record,
            attributes,
            sequenceEnd
        });
        index = cursor;
    }
    return output;
}
function indexHandle(index, tag) {
    if (tag.code !== 5 && tag.code !== 105 || !/^[0-9a-f]+$/i.test(tag.value)) return;
    const value = BigInt('0x' + tag.value);
    if (value > index.highestHandle) index.highestHandle = value;
}
const DXF_STREAM_CHUNK = 256 * 1024;
async function* blobEntityBatches(source, options, index, firstChunk) {
    const limits = readLimits(options), chunkSize = DXF_STREAM_CHUNK;
    assertSourceSize(source.size, limits);
    let decoder, partial = '', codeLine;
    let tagCount = 0, sectionStart = false, inEntities = false, doneEntities = false;
    const pending = [];
    let current = null, ready = 0;
    function finishRecord(nextType) {
        if (!current) return;
        pending.push(current);
        current = null;
        if (nextType !== 'VERTEX' && nextType !== 'ATTRIB' && nextType !== 'SEQEND') ready = pending.length;
    }
    function acceptLine(line) {
        if (line.endsWith('\r')) line = line.slice(0, -1);
        if (codeLine === undefined) {
            codeLine = line;
            return;
        }
        const code = Number(codeLine.trim());
        codeLine = undefined;
        if (!Number.isInteger(code)) throw new KJValidationError('Invalid DXF group code at line ' + (tagCount * 2 + 1));
        if (tagCount >= limits.maxTags) throw new KJValidationError('DXF tag count exceeds the ' + limits.maxTags + ' read limit');
        tagCount++;
        const tag = {
            code,
            value: code === 1 || code === 3 || code === 1000 ? line : line.trimEnd()
        };
        if (index) indexHandle(index, tag);
        if (inEntities) {
            if (code !== 0) {
                current?.tags.push(tag);
                return;
            }
            const type = normalizeName(tag.value);
            finishRecord(type);
            if (type !== 'ENDSEC') {
                current = {
                    type,
                    tags: []
                };
                return;
            }
            inEntities = false;
            doneEntities = true;
        }
        index?.tags.push(tag);
        if (!doneEntities && sectionStart && code === 2 && normalizeName(tag.value) === 'ENTITIES') inEntities = true;
        sectionStart = code === 0 && normalizeName(tag.value) === 'SECTION';
    }
    for(let start = 0; start < source.size; start += chunkSize){
        abortDXF(options);
        const end = Math.min(source.size, start + chunkSize), final = end === source.size;
        const bytes = start === 0 && firstChunk ? firstChunk : new Uint8Array(await source.slice(start, end).arrayBuffer());
        abortDXF(options);
        if (index) {
            index.bytesRead = end;
            reportDXF(options, 'source', end, 'bytes', source.size);
        }
        decoder ??= dxfDecoder(bytes);
        const text = decodeBytes(bytes, decoder, !final);
        let cursor = 0;
        for(let lineEnd = text.indexOf('\n'); lineEnd >= 0; lineEnd = text.indexOf('\n', cursor)){
            acceptLine(partial + text.slice(cursor, lineEnd));
            partial = '';
            cursor = lineEnd + 1;
        }
        partial += text.slice(cursor);
        if (final) {
            if (partial) acceptLine(partial);
            finishRecord('');
        }
        if (index) reportDXF(options, 'parse', tagCount, 'tags', final ? tagCount : undefined);
        if (ready) {
            yield collapseInsertAttributes(collapseLegacyPolylines(pending.splice(0, ready)));
            ready = 0;
        }
        if (!index && doneEntities) break;
    }
    if (index && source.size === 0) {
        reportDXF(options, 'source', 0, 'bytes', 0);
        reportDXF(options, 'parse', 0, 'tags', 0);
    }
}
function dxfPreview(options) {
    const emit = options.onDxfPreview;
    if (!emit) return;
    const buffer = new Float64Array(4096 * 4);
    let length = 0, sent = 0, ceiling = 0;
    const flush = ()=>{
        if (!length) return;
        emit(buffer.slice(0, length));
        length = 0;
        abortDXF(options);
    };
    const segment = (x, y, u, v)=>{
        if (sent >= ceiling || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(u) || !Number.isFinite(v)) return;
        buffer[length++] = x;
        buffer[length++] = y;
        buffer[length++] = u;
        buffer[length++] = v;
        sent++;
        if (length === buffer.length) flush();
    };
    return (batch, fraction)=>{
        ceiling = Math.floor(512 * 1024 * fraction);
        for (const record of batch){
            if (sent >= ceiling) break;
            if (Number(first(record, 67, 0)) || normalizeName(first(record, 410, 'MODEL')) !== 'MODEL' || Number(first(record, 60, 0))) continue;
            const x = Number(first(record, 10, 0)), y = Number(first(record, 20, 0));
            if (record.type === 'LINE') segment(x, y, Number(first(record, 11, 0)), Number(first(record, 21, 0)));
            else if (record.type === 'CIRCLE' || record.type === 'ARC') {
                const radius = Number(first(record, 40, 0));
                if (!(radius > 0)) continue;
                const start = record.type === 'CIRCLE' ? 0 : Number(first(record, 50, 0));
                const end = record.type === 'CIRCLE' ? 360 : Number(first(record, 51, 0));
                const sweep = end < start ? end + 360 - start : end - start;
                let px = x + radius * Math.cos(start * Math.PI / 180), py = y + radius * Math.sin(start * Math.PI / 180);
                for(let step = 1; step <= 12; step++){
                    const angle = (start + sweep * step / 12) * Math.PI / 180;
                    const u = x + radius * Math.cos(angle), v = y + radius * Math.sin(angle);
                    segment(px, py, u, v);
                    px = u;
                    py = v;
                }
            } else if (record.type === 'LWPOLYLINE') {
                let px = NaN, py = NaN, u = NaN;
                for (const tag of record.tags){
                    if (tag.code === 10) u = Number(tag.value);
                    if (tag.code !== 20) continue;
                    const v = Number(tag.value);
                    segment(px, py, u, v);
                    px = u;
                    py = v;
                }
                if (Number(first(record, 70, 0)) & 1) segment(px, py, x, y);
            }
        }
        flush();
    };
}
function blockDefinitions(tags) {
    const source = records(tags);
    const output = [];
    for(let index = 0; index < source.length; index += 1){
        if (source[index].type !== 'BLOCK') continue;
        const header = source[index];
        const inner = [];
        index += 1;
        while(index < source.length && source[index].type !== 'ENDBLK')inner.push(source[index++]);
        const name = String(first(header, 2, first(header, 3, ''))).trim();
        if (name) output.push({
            name,
            header,
            basePoint: point(header),
            flags: number(header, 70, 0),
            records: collapseInsertAttributes(collapseLegacyPolylines(inner))
        });
    }
    return output;
}
function values(record, code) {
    return record.tags.filter((tag)=>tag.code === code).map((tag)=>tag.value);
}
function first(record, code, fallback = null) {
    for (const tag of record.tags)if (tag.code === code) return tag.value;
    return fallback;
}
function number(record, code, fallback = 0) {
    const value = Number(first(record, code, fallback));
    if (!Number.isFinite(value)) throw new KJValidationError(`Invalid DXF numeric group ${code} in ${record.type}`);
    return value;
}
function point(record, xCode = 10, yCode = 20, zCode = 30) {
    return [
        number(record, xCode),
        number(record, yCode),
        number(record, zCode)
    ];
}
function readLayoutGeometry(record) {
    const hasLimits = [
        10,
        20,
        11,
        21
    ].map((code)=>values(record, code).length > 0);
    if (hasLimits.some(Boolean) && !hasLimits.every(Boolean)) throw new KJValidationError('DXF AcDbLayout has incomplete limits');
    const suppliedLimits = hasLimits.every(Boolean) ? {
        minimum: [
            number(record, 10),
            number(record, 20)
        ],
        maximum: [
            number(record, 11),
            number(record, 21)
        ]
    } : null;
    const limits = suppliedLimits && suppliedLimits.maximum[0] > suppliedLimits.minimum[0] && suppliedLimits.maximum[1] > suppliedLimits.minimum[1] ? suppliedLimits : null;
    const hasExtents = [
        14,
        24,
        15,
        25
    ].map((code)=>values(record, code).length > 0);
    if (hasExtents.some(Boolean) && !hasExtents.every(Boolean)) throw new KJValidationError('DXF AcDbLayout has incomplete extents');
    const rawMinimum = hasExtents.every(Boolean) ? point(record, 14, 24, 34) : null;
    const rawMaximum = hasExtents.every(Boolean) ? point(record, 15, 25, 35) : null;
    const unset = rawMinimum !== null && rawMaximum !== null && rawMinimum.slice(0, 2).every((value)=>value >= 1e19) && rawMaximum.slice(0, 2).every((value)=>value <= -1e19);
    const extents = rawMinimum && rawMaximum && !unset ? {
        minimum: rawMinimum,
        maximum: rawMaximum
    } : null;
    const geometry = {
        limits,
        extents
    };
    validateDxfLayoutGeometry(geometry);
    return geometry;
}
function repeatedPoints(record, xCode = 10, yCode = 20, zCode = 30) {
    const result = [];
    for(let index = 0; index < record.tags.length; index += 1){
        if (record.tags[index].code !== xCode) continue;
        const value = [
            Number(record.tags[index].value),
            0,
            0
        ];
        for(let cursor = index + 1; cursor < record.tags.length && record.tags[cursor].code !== xCode; cursor += 1){
            if (record.tags[cursor].code === yCode) value[1] = Number(record.tags[cursor].value);
            else if (record.tags[cursor].code === zCode) value[2] = Number(record.tags[cursor].value);
        }
        if (!value.every(Number.isFinite)) throw new KJValidationError(`Invalid repeated point ${xCode}/${yCode}/${zCode} in ${record.type}`);
        result.push(value);
    }
    return result;
}
function optionalPoint(record, xCode, yCode, zCode) {
    return values(record, xCode).length ? point(record, xCode, yCode, zCode) : null;
}
function polylineVertices(record) {
    const vertices = [];
    for(let index = 0; index < record.tags.length; index += 1){
        if (record.tags[index].code !== 10) continue;
        const vertex = {
            point: [
                Number(record.tags[index].value),
                0,
                0
            ],
            bulge: 0,
            startWidth: 0,
            endWidth: 0
        };
        for(let cursor = index + 1; cursor < record.tags.length && record.tags[cursor].code !== 10; cursor += 1){
            const tag = record.tags[cursor];
            if (tag.code === 20) vertex.point[1] = Number(tag.value);
            else if (tag.code === 30) vertex.point[2] = Number(tag.value);
            else if (tag.code === 42) vertex.bulge = Number(tag.value);
            else if (tag.code === 40) vertex.startWidth = Number(tag.value);
            else if (tag.code === 41) vertex.endWidth = Number(tag.value);
        }
        if (!vertex.point.every(Number.isFinite) || ![
            vertex.bulge,
            vertex.startWidth,
            vertex.endWidth
        ].every(Number.isFinite)) throw new KJValidationError('Invalid LWPOLYLINE vertex');
        vertices.push(vertex);
    }
    return vertices;
}
function legacyPolylineVertices(record) {
    const defaultStartWidth = number(record, 40, 0);
    const defaultEndWidth = number(record, 41, 0);
    return (record.vertices ?? []).map((vertex, index)=>{
        const value = {
            point: point(vertex),
            bulge: number(vertex, 42, 0),
            startWidth: number(vertex, 40, defaultStartWidth),
            endWidth: number(vertex, 41, defaultEndWidth),
            dxfFlags: number(vertex, 70, 0)
        };
        if (!value.point.every(Number.isFinite)) throw new KJValidationError(`Invalid POLYLINE vertex ${index}`);
        return value;
    });
}
function hatchBoundaryLoops(record, omitted) {
    const tags = record.tags;
    const loops = [];
    let cursor = tags.findIndex((tag)=>tag.code === 91);
    const loopCount = cursor < 0 ? 0 : Number(tags[cursor].value);
    cursor += 1;
    for(let loopIndex = 0; loopIndex < loopCount; loopIndex += 1){
        while(cursor < tags.length && tags[cursor].code !== 92)cursor += 1;
        if (cursor >= tags.length) break;
        const flags = Number(tags[cursor++].value);
        const external = Boolean(flags & 1 || flags & 16);
        if (flags & 2) {
            let closed = true, vertexCount = 0;
            while(cursor < tags.length && tags[cursor].code !== 93){
                if (tags[cursor].code === 73) closed = Number(tags[cursor].value) !== 0;
                cursor += 1;
            }
            if (tags[cursor]?.code === 93) vertexCount = Number(tags[cursor++].value);
            const vertices = [];
            while(cursor < tags.length && vertices.length < vertexCount){
                if (tags[cursor].code !== 10) {
                    cursor += 1;
                    continue;
                }
                const vertex = {
                    point: [
                        Number(tags[cursor++].value),
                        0,
                        0
                    ],
                    bulge: 0,
                    startWidth: 0,
                    endWidth: 0
                };
                while(cursor < tags.length && tags[cursor].code !== 10 && tags[cursor].code !== 97 && tags[cursor].code !== 92){
                    if (tags[cursor].code === 20) vertex.point[1] = Number(tags[cursor].value);
                    else if (tags[cursor].code === 42) vertex.bulge = Number(tags[cursor].value);
                    cursor += 1;
                }
                vertices.push(vertex);
            }
            loops.push({
                external,
                flags,
                closed,
                vertices
            });
        } else {
            while(cursor < tags.length && tags[cursor].code !== 93)cursor += 1;
            const edgeCount = tags[cursor]?.code === 93 ? Number(tags[cursor++].value) : 0;
            const edges = [];
            for(let edgeIndex = 0; edgeIndex < edgeCount && cursor < tags.length; edgeIndex += 1){
                while(cursor < tags.length && tags[cursor].code !== 72)cursor += 1;
                if (cursor >= tags.length) break;
                const edgeType = Number(tags[cursor++].value);
                if (edgeType === 1) {
                    const edge = {
                        type: 'LINE',
                        start: [
                            0,
                            0,
                            0
                        ],
                        end: [
                            0,
                            0,
                            0
                        ]
                    };
                    while(cursor < tags.length && ![
                        72,
                        92,
                        97
                    ].includes(tags[cursor].code)){
                        const tag = tags[cursor++];
                        if (tag.code === 10) edge.start[0] = Number(tag.value);
                        else if (tag.code === 20) edge.start[1] = Number(tag.value);
                        else if (tag.code === 11) edge.end[0] = Number(tag.value);
                        else if (tag.code === 21) edge.end[1] = Number(tag.value);
                    }
                    edges.push(edge);
                } else if (edgeType === 2) {
                    const edge = {
                        type: 'ARC',
                        center: [
                            0,
                            0,
                            0
                        ],
                        radius: 0,
                        startAngle: 0,
                        endAngle: 0,
                        counterClockwise: true
                    };
                    while(cursor < tags.length && ![
                        72,
                        92,
                        97
                    ].includes(tags[cursor].code)){
                        const tag = tags[cursor++];
                        if (tag.code === 10) edge.center[0] = Number(tag.value);
                        else if (tag.code === 20) edge.center[1] = Number(tag.value);
                        else if (tag.code === 40) edge.radius = Number(tag.value);
                        else if (tag.code === 50) edge.startAngle = Number(tag.value) * Math.PI / 180;
                        else if (tag.code === 51) edge.endAngle = Number(tag.value) * Math.PI / 180;
                        else if (tag.code === 73) edge.counterClockwise = Number(tag.value) !== 0;
                    }
                    edges.push(edge);
                } else if (edgeType === 3) {
                    const edge = {
                        type: 'ELLIPSE',
                        center: [
                            0,
                            0,
                            0
                        ],
                        majorAxis: [
                            0,
                            0,
                            0
                        ],
                        ratio: 0,
                        startAngle: 0,
                        endAngle: 0,
                        counterClockwise: true
                    };
                    while(cursor < tags.length && ![
                        72,
                        92,
                        97
                    ].includes(tags[cursor].code)){
                        const tag = tags[cursor++];
                        if (tag.code === 10) edge.center[0] = Number(tag.value);
                        else if (tag.code === 20) edge.center[1] = Number(tag.value);
                        else if (tag.code === 11) edge.majorAxis[0] = Number(tag.value);
                        else if (tag.code === 21) edge.majorAxis[1] = Number(tag.value);
                        else if (tag.code === 40) edge.ratio = Number(tag.value);
                        else if (tag.code === 50) edge.startAngle = Number(tag.value) * Math.PI / 180;
                        else if (tag.code === 51) edge.endAngle = Number(tag.value) * Math.PI / 180;
                        else if (tag.code === 73) edge.counterClockwise = Number(tag.value) !== 0;
                    }
                    edges.push(edge);
                } else if (edgeType === 4) {
                    const edge = {
                        type: 'SPLINE',
                        degree: 0,
                        periodic: false,
                        controlPoints: [],
                        knots: [],
                        weights: [],
                        fitPoints: []
                    };
                    let rational = false, knotCount = 0, controlCount = 0;
                    while(cursor < tags.length && ![
                        72,
                        92
                    ].includes(tags[cursor].code)){
                        const tag = tags[cursor];
                        if (tag.code === 94) {
                            edge.degree = Number(tag.value);
                            cursor++;
                        } else if (tag.code === 73) {
                            rational = Number(tag.value) !== 0;
                            cursor++;
                        } else if (tag.code === 74) {
                            edge.periodic = Number(tag.value) !== 0;
                            cursor++;
                        } else if (tag.code === 95) {
                            knotCount = Number(tag.value);
                            cursor++;
                            break;
                        } else cursor++;
                    }
                    while(cursor < tags.length && tags[cursor].code !== 96)cursor++;
                    if (tags[cursor]?.code === 96) {
                        controlCount = Number(tags[cursor++].value);
                    }
                    while(cursor < tags.length && edge.knots.length < knotCount){
                        if (tags[cursor].code === 40) edge.knots.push(Number(tags[cursor].value));
                        cursor++;
                    }
                    while(cursor < tags.length && edge.controlPoints.length < controlCount){
                        if (tags[cursor].code !== 10) {
                            cursor++;
                            continue;
                        }
                        const control = [
                            Number(tags[cursor++].value),
                            0,
                            0
                        ];
                        let weight;
                        while(cursor < tags.length && tags[cursor].code !== 10 && tags[cursor].code !== 97 && ![
                            72,
                            92
                        ].includes(tags[cursor].code)){
                            const tag = tags[cursor++];
                            if (tag.code === 20) control[1] = Number(tag.value);
                            else if (tag.code === 42) weight = Number(tag.value);
                        }
                        edge.controlPoints.push(control);
                        if (rational) edge.weights.push(Number(weight));
                    }
                    if (tags[cursor]?.code === 97 && !(Number(tags[cursor].value) > 0 && tags[cursor + 1]?.code === 330)) {
                        const fitCount = Number(tags[cursor++].value);
                        while(cursor < tags.length && edge.fitPoints.length < fitCount){
                            if (tags[cursor].code !== 11) {
                                cursor++;
                                continue;
                            }
                            const fit = [
                                Number(tags[cursor++].value),
                                0,
                                0
                            ];
                            while(cursor < tags.length && tags[cursor].code !== 11 && ![
                                12,
                                13,
                                72,
                                92,
                                97
                            ].includes(tags[cursor].code)){
                                const tag = tags[cursor++];
                                if (tag.code === 21) fit[1] = Number(tag.value);
                            }
                            edge.fitPoints.push(fit);
                        }
                    }
                    const tangent = (xCode, yCode)=>{
                        if (tags[cursor]?.code !== xCode) return undefined;
                        const value = [
                            Number(tags[cursor++].value),
                            0,
                            0
                        ];
                        if (tags[cursor]?.code === yCode) value[1] = Number(tags[cursor++].value);
                        return value;
                    };
                    const startTangent = tangent(12, 22), endTangent = tangent(13, 23);
                    if (startTangent) edge.startTangent = startTangent;
                    if (endTangent) edge.endTangent = endTangent;
                    edges.push(edge);
                } else {
                    const rawTags = [];
                    while(cursor < tags.length && ![
                        72,
                        92,
                        97
                    ].includes(tags[cursor].code))rawTags.push(tags[cursor++]);
                    edges.push({
                        type: 'UNKNOWN',
                        dxfEdgeType: edgeType,
                        rawTags
                    });
                }
            }
            loops.push({
                external,
                flags,
                edges
            });
        }
        if (tags[cursor]?.code === 97) {
            const sourceCount = Number(tags[cursor++].value);
            if (!Number.isInteger(sourceCount) || sourceCount < 0 || sourceCount > 4096) throw new KJValidationError('Invalid DXF HATCH source boundary count');
            if (sourceCount > 0 && tags[cursor]?.code === (loopIndex + 1 < loopCount ? 92 : 75)) {
                omitted.set(cursor - 1, loopIndex);
                continue;
            }
            const sourceBoundaryHandles = [];
            for(let sourceIndex = 0; sourceIndex < sourceCount; sourceIndex++){
                const tag = tags[cursor++], handle = tag?.value.trim().toUpperCase();
                if (tag?.code !== 330 || !handle || !/^[0-9A-F]+$/.test(handle) || handle === '0') throw new KJValidationError('Invalid DXF HATCH source boundary handle');
                sourceBoundaryHandles.push(handle);
            }
            if (sourceBoundaryHandles.length) loops.at(-1).sourceBoundaryHandles = sourceBoundaryHandles;
        }
    }
    if (!loops.length) throw new KJValidationError('DXF HATCH contains no boundary loops');
    return loops;
}
function importedHatchPatternLines(record) {
    const tags = record.tags;
    const start = tags.findIndex((tag)=>tag.code === 78);
    if (start < 0) return undefined;
    let cursor = start + 1;
    const familyCount = Number(tags[start].value);
    if (!Number.isInteger(familyCount) || familyCount < 0 || familyCount > 1024) throw new KJValidationError('DXF HATCH pattern family count is invalid');
    const field = (code)=>{
        const tag = tags[cursor++];
        if (tag?.code !== code) throw new KJValidationError(`DXF HATCH pattern expected group ${code}`);
        const value = Number(tag.value);
        const limit = code === 43 || code === 44 ? Number.MAX_SAFE_INTEGER : 1e12;
        if (!Number.isFinite(value) || Math.abs(value) > limit) throw new KJValidationError(`DXF HATCH pattern group ${code} is invalid`);
        return value;
    };
    const lines = [];
    for(let index = 0; index < familyCount; index++){
        const angle = field(53) * Math.PI / 180;
        const base = [
            field(43),
            field(44)
        ];
        const offset = [
            field(45),
            field(46)
        ];
        const dashCount = field(79);
        if (!Number.isInteger(dashCount) || dashCount < 0 || dashCount > 128) throw new KJValidationError('DXF HATCH pattern dash count is invalid');
        const dashes = Array.from({
            length: dashCount
        }, ()=>field(49));
        lines.push({
            angle,
            base,
            offset,
            dashes
        });
    }
    return lines;
}
function entityPayload(record, blockIds, resources = {}) {
    switch(record.type){
        case 'LINE':
            return {
                type: 'LINE',
                payload: {
                    start: point(record),
                    end: point(record, 11, 21, 31)
                }
            };
        case 'XLINE':
        case 'RAY':
            return {
                type: record.type,
                payload: {
                    origin: point(record),
                    direction: point(record, 11, 21, 31)
                }
            };
        case 'POINT':
            return {
                type: 'POINT',
                payload: {
                    position: point(record)
                }
            };
        case 'CIRCLE':
            return {
                type: 'CIRCLE',
                payload: {
                    center: point(record),
                    radius: number(record, 40)
                }
            };
        case 'ARC':
            return {
                type: 'ARC',
                payload: {
                    center: point(record),
                    radius: number(record, 40),
                    startAngle: arcRadians(number(record, 50)),
                    endAngle: arcRadians(number(record, 51))
                }
            };
        case 'LWPOLYLINE':
            {
                const dxfFlags = number(record, 70, 0);
                lightweightPolylineFlags({
                    dxfFlags
                });
                return {
                    type: 'LWPOLYLINE',
                    payload: {
                        vertices: polylineVertices(record),
                        closed: (dxfFlags & 1) === 1,
                        elevation: number(record, 38, 0),
                        ...dxfFlags & 128 ? {
                            dxfFlags
                        } : {}
                    }
                };
            }
        case 'POLYLINE':
            return {
                type: 'POLYLINE',
                payload: {
                    vertices: legacyPolylineVertices(record),
                    closed: (number(record, 70, 0) & 1) === 1,
                    elevation: number(record, 30, 0),
                    dxfFlags: number(record, 70, 0)
                }
            };
        case 'ELLIPSE':
            return {
                type: 'ELLIPSE',
                payload: {
                    center: point(record),
                    majorAxis: point(record, 11, 21, 31),
                    ratio: number(record, 40),
                    startParameter: number(record, 41, 0),
                    endParameter: number(record, 42, Math.PI * 2)
                }
            };
        case 'SPLINE':
            {
                const weights = values(record, 41).map(Number), startTangent = optionalPoint(record, 12, 22, 32), endTangent = optionalPoint(record, 13, 23, 33);
                return {
                    type: 'SPLINE',
                    payload: {
                        degree: number(record, 71),
                        knots: values(record, 40).map(Number),
                        weights: weights.length ? weights : undefined,
                        controlPoints: repeatedPoints(record),
                        fitPoints: repeatedPoints(record, 11, 21, 31),
                        closed: (number(record, 70, 0) & 1) === 1,
                        periodic: (number(record, 70, 0) & 2) === 2,
                        ...startTangent ? {
                            startTangent
                        } : {},
                        ...endTangent ? {
                            endTangent
                        } : {}
                    }
                };
            }
        case 'TEXT':
            return {
                type: 'TEXT',
                payload: {
                    ...readSingleLineText(record, resources),
                    verticalAlignment: number(record, 73, 0)
                }
            };
        case 'MTEXT':
            {
                const width = values(record, 41).length ? number(record, 41) : null;
                return {
                    type: 'MTEXT',
                    payload: {
                        position: point(record),
                        text: values(record, 3).join('') + first(record, 1, ''),
                        height: number(record, 40, 2.5),
                        rotation: number(record, 50, 0) * Math.PI / 180,
                        attachmentPoint: number(record, 71, 1),
                        ...values(record, 72).length ? {
                            flowDirection: number(record, 72)
                        } : {},
                        ...width !== null && width !== 0 ? {
                            width
                        } : {},
                        styleId: resources.textStyleIds?.get(normalizeName(first(record, 7, 'STANDARD'))) ?? null
                    }
                };
            }
        case 'ATTDEF':
        case 'ATTRIB':
            {
                if (record.tags.some((tag)=>tag.code === 100 && tag.value === 'AcDbMText')) throw new KJValidationError('Embedded multiline DXF attributes require an MTEXT-aware adapter');
                const attribute = recordSubclass(record, record.type === 'ATTDEF' ? 'AcDbAttributeDefinition' : 'AcDbAttribute');
                const extra = attribute === record ? [] : attribute.tags.filter((tag)=>![
                        2,
                        3,
                        70,
                        73,
                        74,
                        280
                    ].includes(tag.code));
                return {
                    type: record.type,
                    payload: {
                        ...readSingleLineText(record, resources),
                        verticalAlignment: number(attribute, 74, 0),
                        tag: first(attribute, 2, ''),
                        prompt: first(attribute, 3, ''),
                        flags: number(attribute, 70, 0),
                        lockPosition: Number(values(attribute, 280).at(-1) ?? 0) === 1,
                        ...extra.length ? {
                            dxfAttributeExtraTags: extra
                        } : {}
                    }
                };
            }
        case 'INSERT':
            return {
                type: 'INSERT',
                payload: {
                    blockRecordId: blockIds.get(normalizeName(first(record, 2))),
                    position: point(record),
                    scale: [
                        number(record, 41, 1),
                        number(record, 42, 1),
                        number(record, 43, 1)
                    ],
                    rotation: number(record, 50, 0) * Math.PI / 180
                }
            };
        case 'HATCH':
            {
                const patternLines = importedHatchPatternLines(record);
                const patternAngle = number(record, 52, 0) * Math.PI / 180;
                const patternScale = number(record, 41, 1);
                const hatchStyle = readHatchStyle(record);
                const omitted = new Map();
                const boundaryLoops = hatchBoundaryLoops(record, omitted);
                const rawTags = omitted.size ? record.tags.map((tag, index)=>omitted.has(index) ? {
                        code: 97,
                        value: '0'
                    } : tag) : record.tags;
                const diagnostics = omitted.size ? {
                    dxfOmittedBoundaryHandles: Array.from(omitted, ([index, loop])=>({
                            loop,
                            declared: Number(record.tags[index].value)
                        }))
                } : {};
                return {
                    type: 'HATCH',
                    payload: {
                        boundaryLoops,
                        ...diagnostics,
                        patternName: first(record, 2, 'SOLID'),
                        solid: number(record, 70, 0) === 1,
                        associative: number(record, 71, 0) === 1,
                        ...hatchStyle ? {
                            hatchStyle
                        } : {},
                        patternAngle,
                        patternScale,
                        ...patternLines ? {
                            patternLines,
                            patternDefinitionAngle: patternAngle,
                            patternDefinitionScale: patternScale
                        } : {},
                        rawTags
                    }
                };
            }
        case 'LEADER':
            return {
                type: 'LEADER',
                payload: {
                    vertices: repeatedPoints(record),
                    annotationHandle: first(record, 340) || null,
                    arrowEnabled: number(record, 71, 1) !== 0,
                    pathType: number(record, 72, 0),
                    annotationType: number(record, 73, 3),
                    hookLineDirection: values(record, 74).length ? number(record, 74) : null,
                    hookLineEnabled: values(record, 75).length ? number(record, 75) !== 0 : null,
                    ...values(record, 40).length ? {
                        textHeight: number(record, 40)
                    } : {},
                    ...values(record, 41).length ? {
                        textWidth: number(record, 41)
                    } : {},
                    ...optionalPoint(record, 211, 221, 231) ? {
                        horizontalDirection: optionalPoint(record, 211, 221, 231)
                    } : {},
                    ...optionalPoint(record, 212, 222, 232) ? {
                        blockOffset: optionalPoint(record, 212, 222, 232)
                    } : {},
                    ...optionalPoint(record, 213, 223, 233) ? {
                        annotationOffset: optionalPoint(record, 213, 223, 233)
                    } : {}
                }
            };
        case 'DIMENSION':
            {
                const dxfDimensionType = number(record, 70, 0);
                const subtype = dxfDimensionType & 7;
                const incompleteAngularDefinition = [
                    2,
                    5
                ].includes(subtype) && (subtype === 2 ? [
                    10,
                    13,
                    14,
                    15,
                    16
                ] : [
                    10,
                    13,
                    14,
                    15
                ]).some((code)=>!optionalPoint(record, code, code + 10, code + 20));
                const definitionPoints = [
                    optionalPoint(record, 10, 20, 30),
                    optionalPoint(record, 13, 23, 33),
                    optionalPoint(record, 14, 24, 34),
                    optionalPoint(record, 15, 25, 35),
                    optionalPoint(record, 16, 26, 36)
                ].filter((value)=>Boolean(value));
                const styleName = first(record, 3, 'STANDARD');
                return {
                    type: 'DIMENSION',
                    payload: {
                        dimensionType: DIMENSION_TYPE_BY_CODE[dxfDimensionType & 7] ?? 'ROTATED',
                        ...incompleteAngularDefinition ? {
                            incompleteAngularDefinition: true
                        } : {},
                        ...readDimensionOverrides(record),
                        dxfDimensionType,
                        definitionPoints,
                        textPosition: optionalPoint(record, 11, 21, 31),
                        textOverride: first(record, 1),
                        styleName,
                        styleId: resources.dimensionStyleIds?.get(normalizeName(styleName)) ?? null,
                        blockName: first(record, 2),
                        measurement: values(record, 42).length ? number(record, 42) : null,
                        rotation: (subtype === 6 ? -number(record, 51, 0) : number(record, 50, 0)) * Math.PI / 180,
                        rawTags: record.tags
                    }
                };
            }
        case 'TOLERANCE':
            {
                const styleName = first(record, 3, 'STANDARD');
                return {
                    type: 'TOLERANCE',
                    payload: {
                        position: point(record),
                        text: first(record, 1, ''),
                        styleName,
                        styleId: resources.dimensionStyleIds?.get(normalizeName(styleName)) ?? null,
                        normal: optionalPoint(record, 210, 220, 230) ?? [
                            0,
                            0,
                            1
                        ],
                        xAxisDirection: optionalPoint(record, 11, 21, 31) ?? [
                            1,
                            0,
                            0
                        ]
                    }
                };
            }
        case 'SOLID':
            return {
                type: 'SOLID',
                payload: {
                    vertices: [
                        point(record),
                        point(record, 11, 21, 31),
                        point(record, 12, 22, 32),
                        point(record, 13, 23, 33)
                    ]
                }
            };
        case 'VIEWPORT':
            return {
                type: 'VIEWPORT',
                payload: {
                    center: point(record),
                    width: number(record, 40),
                    height: number(record, 41),
                    viewCenter: point(record, 12, 22, 32),
                    viewHeight: number(record, 45),
                    twistAngle: number(record, 51, 0) * Math.PI / 180,
                    viewTarget: optionalPoint(record, 17, 27, 37) ?? [
                        0,
                        0,
                        0
                    ],
                    viewDirection: optionalPoint(record, 16, 26, 36) ?? [
                        0,
                        0,
                        1
                    ],
                    status: number(record, 68, 0),
                    viewportId: number(record, 69, 2),
                    flags: number(record, 90, 0),
                    lensLength: number(record, 42, 50),
                    frontClipDistance: number(record, 43, 0),
                    backClipDistance: number(record, 44, 0),
                    rawTags: record.tags
                }
            };
        case 'WIPEOUT':
            {
                const position = point(record), u = point(record, 11, 21, 31), v = point(record, 12, 22, 32);
                const clipBoundary = repeatedPoints(record, 14, 24, 34), boundaryType = number(record, 71, clipBoundary.length === 2 ? 1 : 2);
                const worldClips = boundaryType === 1 && clipBoundary.length === 2 ? [
                    clipBoundary[0],
                    [
                        clipBoundary[1][0],
                        clipBoundary[0][1],
                        0
                    ],
                    clipBoundary[1],
                    [
                        clipBoundary[0][0],
                        clipBoundary[1][1],
                        0
                    ]
                ] : clipBoundary;
                const vertices = worldClips.map(([x, y])=>[
                        position[0] + u[0] * (x + .5) + v[0] * (.5 - y),
                        position[1] + u[1] * (x + .5) + v[1] * (.5 - y),
                        position[2] + u[2] * (x + .5) + v[2] * (.5 - y)
                    ]);
                return {
                    type: 'WIPEOUT',
                    payload: {
                        vertices,
                        closed: true,
                        position,
                        uVector: u,
                        vVector: v,
                        clipBoundary,
                        boundaryType,
                        flags: number(record, 70, 7),
                        clipping: number(record, 280, 1) !== 0,
                        brightness: number(record, 281, 50),
                        contrast: number(record, 282, 50),
                        fade: number(record, 283, 0),
                        clipMode: number(record, 290, 0) !== 0
                    }
                };
            }
        default:
            return {
                type: 'PROXY_ENTITY',
                payload: {
                    originalType: record.type,
                    rawTags: record.tags
                }
            };
    }
}
function entityDrawingProperties(record, resources) {
    const payload = {};
    for (const [code, key] of [
        [
            62,
            'color'
        ],
        [
            420,
            'trueColor'
        ],
        [
            48,
            'linetypeScale'
        ],
        [
            370,
            'lineweight'
        ],
        [
            39,
            'thickness'
        ]
    ]){
        if (first(record, code) == null) continue;
        const value = number(record, code);
        if (code === 48 && value === 0 && /^[+-]?(?:0+\.?0*|\.0+)(?:[eE][+-]?\d+)?$/.test(first(record, code, '').trim())) {
            payload.dxfZeroLinetypeScale = true;
        } else payload[key] = value;
    }
    if (first(record, 60) != null) payload.visible = number(record, 60) === 0;
    const name = first(record, 6);
    if (name != null) {
        payload.linetypeName = name;
        const id = resources.linetypeIds?.get(normalizeName(name));
        if (id) payload.linetypeId = id;
    }
    if (first(record, 210) != null || first(record, 220) != null || first(record, 230) != null) payload.normal = [
        number(record, 210),
        number(record, 220),
        number(record, 230, 1)
    ];
    return payload;
}
function dxfVersion(tags) {
    const index = tags.findIndex((tag)=>tag.code === 9 && normalizeName(tag.value) === '$ACADVER');
    const code = index >= 0 ? tags.slice(index + 1).find((tag)=>tag.code === 1)?.value : null;
    return VERSION_BY_CODE[normalizeName(code)] ?? 'UNKNOWN';
}
function dxfCodePage(tags) {
    const index = tags.findIndex((tag)=>tag.code === 9 && normalizeName(tag.value) === '$DWGCODEPAGE');
    return index >= 0 ? String(tags.slice(index + 1).find((tag)=>tag.code === 3)?.value ?? 'UTF-8').trim() : 'UTF-8';
}
const DXF_UNIT_NAMES = [
    'unitless',
    'inch',
    'foot',
    'mile',
    'millimeter',
    'centimeter',
    'meter',
    'kilometer',
    'microinch',
    'mil',
    'yard',
    'angstrom',
    'nanometer',
    'micron',
    'decimeter',
    'decameter',
    'hectometer',
    'gigameter',
    'astronomical-unit',
    'light-year',
    'parsec',
    'us-survey-foot',
    'us-survey-inch',
    'us-survey-yard',
    'us-survey-mile'
];
const DXF_UNIT_ALIASES = {
    mm: 'millimeter',
    cm: 'centimeter',
    m: 'meter',
    km: 'kilometer',
    in: 'inch',
    inches: 'inch',
    ft: 'foot',
    feet: 'foot',
    yd: 'yard',
    millimeters: 'millimeter',
    millimetres: 'millimeter',
    millimetre: 'millimeter',
    meters: 'meter',
    metres: 'meter',
    metre: 'meter'
};
function dxfHeaderInteger(tags, name) {
    const header = section(tags, 'HEADER');
    const index = header.findIndex((tag)=>tag.code === 9 && normalizeName(tag.value) === name);
    if (index < 0) return undefined;
    const value = header[index + 1];
    if (!value || value.code !== 70 || !/^\s*\d+\s*$/.test(String(value.value))) throw new KJValidationError(`Invalid DXF ${name} header value`);
    return Number(value.value);
}
function dxfHeaderNumber(tags, name, fallback) {
    const header = section(tags, 'HEADER');
    const index = header.findIndex((tag)=>tag.code === 9 && normalizeName(tag.value) === name);
    if (index < 0) return fallback;
    const value = header[index + 1];
    if (!value || value.code !== 40 || !String(value.value).trim()) throw new KJValidationError(`Invalid DXF ${name} header value`);
    const result = Number(value.value);
    if (!Number.isFinite(result) || result <= 0) throw new KJValidationError(`Invalid DXF ${name} header value`);
    return result;
}
function dxfHeaderReal(tags, name, fallback) {
    const header = section(tags, 'HEADER');
    const index = header.findIndex((tag)=>tag.code === 9 && normalizeName(tag.value) === name);
    if (index < 0) return fallback;
    const value = header[index + 1];
    if (!value || value.code !== 40 || !String(value.value).trim()) throw new KJValidationError(`Invalid DXF ${name} header value`);
    const result = Number(value.value);
    if (!Number.isFinite(result)) throw new KJValidationError(`Invalid DXF ${name} header value`);
    return result;
}
function dxfHeaderText(tags, name) {
    const header = section(tags, 'HEADER');
    const index = header.findIndex((tag)=>tag.code === 9 && normalizeName(tag.value) === name);
    if (index < 0) return undefined;
    const value = header[index + 1];
    if (!value || value.code !== 7 || !String(value.value).trim()) throw new KJValidationError(`Invalid DXF ${name} header value`);
    return String(value.value).trim();
}
function dxfDrawingUnits(tags) {
    const code = dxfHeaderInteger(tags, '$INSUNITS') ?? 0;
    const units = DXF_UNIT_NAMES[code];
    if (!units) throw new KJValidationError(`Unsupported DXF insertion unit code: ${code}`);
    const measurement = dxfHeaderInteger(tags, '$MEASUREMENT');
    if (measurement !== undefined && measurement !== 0 && measurement !== 1) throw new KJValidationError('Invalid DXF $MEASUREMENT value');
    return {
        units,
        measurement: measurement === 0 ? 'imperial' : 'metric'
    };
}
function dxfUnitCode(units) {
    const name = units.trim().toLowerCase();
    const code = DXF_UNIT_NAMES.indexOf(DXF_UNIT_ALIASES[name] ?? name);
    if (code < 0) throw new KJValidationError(`Cannot export unrecognized drawing units to DXF: ${units}`);
    return code;
}
const placeholderComment = 'KJDraw placeholder: source definition missing';
function isPlaceholder(record) {
    return record.tags.some((tag)=>tag.code === 999 && tag.value === placeholderComment);
}
function importResourceTables(transaction, tableRecords, document) {
    const linetypeIds = new Map(documentTableRecords(document, 'linetypes').map((record)=>[
            normalizeName(record.name),
            record.id
        ]));
    const textStyleIds = new Map(documentTableRecords(document, 'textStyles').map((record)=>[
            normalizeName(record.name),
            record.id
        ]));
    const dimensionStyleIds = new Map(documentTableRecords(document, 'dimensionStyles').map((record)=>[
            normalizeName(record.name),
            record.id
        ]));
    for (const record of tableRecords.filter((value)=>value.type === 'LTYPE')){
        const name = String(first(record, 2, 'CONTINUOUS')).trim() || 'CONTINUOUS';
        const imported = transaction.upsertTableRecord('linetypes', {
            name,
            type: 'LINETYPE',
            payload: {
                ...isPlaceholder(record) && !values(record, 49).length ? {
                    importedPlaceholder: true
                } : {},
                description: first(record, 3, ''),
                pattern: values(record, 49).map(Number),
                totalPatternLength: number(record, 40, 0),
                dxfFlags: number(record, 70, 0)
            }
        });
        linetypeIds.set(normalizeName(name), imported.id);
    }
    for (const record of tableRecords.filter((value)=>value.type === 'STYLE')){
        const name = String(first(record, 2, 'STANDARD')).trim() || 'STANDARD';
        const imported = transaction.upsertTableRecord('textStyles', {
            name,
            type: 'TEXT_STYLE',
            payload: {
                ...isPlaceholder(record) && !first(record, 3) && !first(record, 4) ? {
                    importedPlaceholder: true
                } : {},
                fontFamily: first(record, 3, 'sans-serif'),
                fontFile: first(record, 3, null),
                bigFontFile: first(record, 4, null),
                fixedHeight: number(record, 40, 0),
                widthFactor: number(record, 41, 1),
                obliqueAngle: number(record, 50, 0) * Math.PI / 180,
                dxfFlags: number(record, 70, 0),
                generationFlags: number(record, 71, 0)
            }
        });
        textStyleIds.set(normalizeName(name), imported.id);
    }
    for (const record of tableRecords.filter((value)=>value.type === 'DIMSTYLE')){
        const name = String(first(record, 2, 'STANDARD')).trim() || 'STANDARD';
        const imported = transaction.upsertTableRecord('dimensionStyles', {
            name,
            type: 'DIM_STYLE',
            payload: {
                overallScale: number(record, 40, 1),
                arrowSize: number(record, 41, 2.5),
                extensionOffset: number(record, 42, 0.625),
                baselineSpacing: number(record, 43, 3.75),
                extensionBeyond: number(record, 44, 1.25),
                rounding: number(record, 45, 0),
                textHeight: number(record, 140, 2.5),
                ...values(record, 271).length ? {
                    decimalPlaces: number(record, 271)
                } : {},
                ...values(record, 179).length ? {
                    angularDecimalPlaces: number(record, 179)
                } : {},
                ...values(record, 275).length ? {
                    angularUnits: number(record, 275)
                } : {},
                centerMarkSize: number(record, 141, 2.5),
                textGap: number(record, 147, 0.625),
                dxfFlags: number(record, 70, 0)
            }
        });
        dimensionStyleIds.set(normalizeName(name), imported.id);
    }
    for (const record of tableRecords.filter((value)=>value.type === 'UCS')){
        const name = String(first(record, 2, '')).trim();
        if (name) transaction.upsertTableRecord('ucs', {
            name,
            type: 'UCS',
            payload: {
                origin: point(record),
                xAxis: point(record, 11, 21, 31),
                yAxis: point(record, 12, 22, 32),
                dxfFlags: number(record, 70, 0)
            }
        });
    }
    for (const record of tableRecords.filter((value)=>value.type === 'VIEW')){
        const name = String(first(record, 2, '')).trim();
        if (name) transaction.upsertTableRecord('views', {
            name,
            type: 'VIEW',
            payload: {
                center: point(record),
                height: number(record, 40, 1),
                width: number(record, 41, 1),
                direction: point(record, 11, 21, 31),
                target: point(record, 12, 22, 32),
                twistAngle: number(record, 50, 0) * Math.PI / 180,
                viewMode: number(record, 71, 0),
                renderMode: number(record, 281, 0),
                ucsAssociated: number(record, 72, 0),
                dxfFlags: number(record, 70, 0)
            }
        });
    }
    return {
        linetypeIds,
        textStyleIds,
        dimensionStyleIds
    };
}
class ModelLines {
    coordinates = [];
    layers = new Map();
    handles = null;
    count = 0;
    add(batch) {
        const values = new Float64Array(batch.length * 7);
        let i = 0;
        for (const record of batch){
            if (record.type !== 'LINE') return false;
            for (const tag of record.tags){
                switch(tag.code){
                    case 5:
                    case 8:
                    case 100:
                    case 10:
                    case 20:
                    case 30:
                    case 11:
                    case 21:
                    case 31:
                        break;
                    default:
                        return false;
                }
            }
            const handle = first(record, 5);
            if (handle !== null) {
                if (!/^[0-9a-f]+$/i.test(handle) || !this.handles && this.count) return false;
                this.handles ??= [];
                this.handles.push(handle.toUpperCase());
            } else if (this.handles) return false;
            const layer = normalizeName(first(record, 8, '0'));
            if (!this.layers.has(layer)) this.layers.set(layer, this.layers.size);
            for (const code of [
                10,
                20,
                30,
                11,
                21,
                31
            ]){
                const value = Number(first(record, code, 0));
                if (!Number.isFinite(value)) return false;
                values[i++] = value || 0;
            }
            if (!Number.isFinite(values[i - 3] - values[i - 6]) || !Number.isFinite(values[i - 2] - values[i - 5])) return false;
            values[i++] = this.layers.get(layer);
            this.count++;
        }
        this.coordinates.push(values);
        return true;
    }
    packet(document, layers) {
        const { objects, ...metadata } = structuredClone(document.snapshot());
        const revision = metadata.revisions.at(-1);
        const prefix = createId('entity') + '-';
        const startHandle = metadata.header.handseed;
        const seed = fromHexHandle(startHandle);
        const operations = revision.operations;
        const byType = {};
        for (const op of operations){
            const { type } = op;
            byType[type] = (byType[type] ?? 0) + 1;
        }
        const ownerId = metadata.spaces.modelSpaceId;
        const { count, handles } = this;
        function* chunks() {
            yield '[';
            if (operations.length) yield canonicalStringify(operations).slice(1, -1) + ',';
            for(let start = 0; start < count; start += 512){
                const batch = [];
                for(let i = start; i < Math.min(count, start + 512); i++){
                    const id = prefix + i.toString(36);
                    const handle = handles?.[i] ?? toHexHandle(seed + BigInt(i));
                    batch.push({
                        handle,
                        id,
                        kind: 'entity',
                        objectType: 'LINE',
                        ownerId,
                        type: 'object.create'
                    });
                }
                yield (start ? ',' : '') + JSON.stringify(batch).slice(1, -1);
            }
            yield ']';
        }
        byType['object.create'] = (byType['object.create'] ?? 0) + this.count;
        const operationCount = operations.length + count;
        if (!this.handles) metadata.header.handseed = toHexHandle(seed + BigInt(this.count));
        metadata.revisions = [
            {
                ...revision,
                operationCount,
                operations: [
                    {
                        type: 'operations.compacted',
                        operationCount,
                        byType,
                        digest: hashChunks(chunks())
                    }
                ]
            }
        ];
        return {
            type: 'lines',
            metadata: JSON.stringify(metadata),
            objects: JSON.stringify(objects),
            count: this.count + Object.keys(objects).length,
            prefix,
            startHandle,
            layers,
            handles: this.handles,
            coordinates: this.coordinates
        };
    }
}
async function readDXF(source, options = {}) {
    const limits = readLimits(options);
    abortDXF(options);
    let blob = null;
    let firstChunk;
    if (typeof Blob !== 'undefined' && source instanceof Blob && (source.size >= 1024 ** 2 || options.onDxfPreview)) {
        assertSourceSize(source.size, limits);
        firstChunk = new Uint8Array(await source.slice(0, Math.min(source.size, DXF_STREAM_CHUNK)).arrayBuffer());
        abortDXF(options);
        if (!isBinaryDXF(firstChunk)) blob = source;
        else if (source.size === firstChunk.length) source = firstChunk;
    }
    const index = {
        tags: [],
        highestHandle: 0n,
        bytesRead: 0
    };
    const buffered = [];
    if (!blob) {
        const text = await sourceText(source, options);
        source = text;
        index.tags = await tagsFromText(text, options);
        for (const tag of index.tags)indexHandle(index, tag);
        buffered.push(collapseInsertAttributes(collapseLegacyPolylines(records(section(index.tags, 'ENTITIES')))));
    }
    const collect = options[collectLinePages];
    let compact = collect && blob && blob.size >= 1024 ** 2 ? new ModelLines() : null;
    let compactLayers;
    const preview = dxfPreview(options);
    const insertNames = new Set(), layoutHints = new Map();
    const paperHints = [];
    const handles = new Set(), repeatedHandles = new Set();
    const referencedArrowBlocks = new Set();
    let entityCount = 0, sourceCount = 0, needsReferenceMap = false;
    const referencedLayers = new Set();
    const referencedStyles = new Set(), referencedLinetypes = new Set();
    const rememberResources = (record)=>{
        const name = first(record, 8);
        if (name && name !== '0') referencedLayers.add(name);
        const linetype = first(record, 6);
        if (linetype) referencedLinetypes.add(linetype);
        if (record.type === 'TEXT' || record.type === 'MTEXT' || record.type === 'ATTDEF' || record.type === 'ATTRIB') {
            const style = first(record, 7);
            if (style) referencedStyles.add(style);
        }
    };
    const countRecord = (record)=>{
        if (record.type === 'MULTILEADER') {
            const arrow = first(record, 342);
            if (arrow) referencedArrowBlocks.add(arrow.toUpperCase());
        }
        rememberResources(record);
        if (record.attributes) for (const attribute of record.attributes)rememberResources(attribute);
        if (record.sequenceEnd) rememberResources(record.sequenceEnd);
        if (!needsReferenceMap && (record.type !== 'LINE' && record.type !== 'CIRCLE' || first(record, 102) != null)) needsReferenceMap = true;
        entityCount += 1 + (record.attributes?.length ?? 0) + Number(Boolean(record.attributes && record.sequenceEnd));
        if (entityCount > limits.maxEntities) throw new KJValidationError('DXF entity count exceeds the ' + limits.maxEntities + ' read limit');
        const handle = String(first(record, 5, '')).toUpperCase();
        if (handle) {
            if (handles.has(handle)) repeatedHandles.add(handle);
            else handles.add(handle);
        }
        if (record.type === 'INSERT') {
            const name = normalizeName(first(record, 2));
            if (name) insertNames.add(name);
        }
    };
    for await (const batch of blob ? blobEntityBatches(blob, options, index, firstChunk) : buffered){
        if (compact && !compact.add(batch)) compact = null;
        sourceCount += batch.length;
        for (const record of batch){
            countRecord(record);
            const layout = first(record, 410);
            if (!layout) continue;
            const owner = recordOwner(record);
            if (!layoutHints.has(owner)) layoutHints.set(owner, layout);
            if (normalizeName(layout) !== 'MODEL') paperHints.push({
                owner,
                layout
            });
        }
        preview?.(batch, blob?.size ? index.bytesRead / blob.size : 1);
    }
    const tags = index.tags;
    if (!tags.some((tag)=>tag.code === 0 && normalizeName(tag.value) === 'SECTION')) throw new KJValidationError('DXF has no valid SECTION structure');
    const version = dxfVersion(tags);
    const currentTextStyleName = dxfHeaderText(tags, '$TEXTSTYLE');
    const initial = createEmptyDocumentState({
        sourceFormat: 'DXF',
        sourceVersion: version,
        codePage: dxfCodePage(tags),
        ...dxfDrawingUnits(tags),
        systemVariables: {
            LTSCALE: dxfHeaderNumber(tags, '$LTSCALE', 1),
            PDMODE: dxfHeaderInteger(tags, '$PDMODE') ?? 0,
            PDSIZE: dxfHeaderReal(tags, '$PDSIZE', 0)
        },
        title: 'Imported DXF'
    });
    let resourceHandle = index.highestHandle + 1n;
    for (const object of Object.values(initial.objects))object.handle = (resourceHandle++).toString(16).toUpperCase();
    initial.header.handseed = resourceHandle.toString(16).toUpperCase();
    const document = new KJDocument(initial);
    const importOptions = dxfImportTransaction(options.signal);
    await document.transact('Import ASCII DXF', async (transaction)=>{
        const tableRecords = records(section(tags, 'TABLES'));
        const resources = importResourceTables(transaction, tableRecords, document);
        if (currentTextStyleName) {
            const currentTextStyleId = resources.textStyleIds.get(normalizeName(currentTextStyleName));
            if (!currentTextStyleId) throw new KJValidationError(`DXF current text style does not exist: ${currentTextStyleName}`);
            transaction.setCurrentTableRecord('textStyles', currentTextStyleId);
        }
        const definitions = blockDefinitions(section(tags, 'BLOCKS'));
        const noArrowBlocks = definitions.filter((definition)=>normalizeName(definition.name) === '_NONE');
        const emptyNoArrowBlock = noArrowBlocks.length === 1 && !noArrowBlocks[0].records.length;
        for (const definition of definitions)for (const record of definition.records)countRecord(record);
        for (const record of tableRecords)if (record.type === 'LAYER') {
            const linetype = first(record, 6);
            if (linetype) referencedLinetypes.add(linetype);
        }
        for (const raw of referencedStyles){
            const name = raw.trim(), key = normalizeName(name);
            if (!key || resources.textStyleIds.has(key)) continue;
            const style = transaction.upsertTableRecord('textStyles', {
                name,
                type: 'TEXT_STYLE',
                payload: {
                    importedPlaceholder: true,
                    fontFile: '',
                    bigFontFile: ''
                }
            });
            resources.textStyleIds.set(key, style.id);
        }
        for (const raw of referencedLinetypes){
            const name = raw.trim(), key = normalizeName(name);
            if (!key || key === 'BYLAYER' || key === 'BYBLOCK' || resources.linetypeIds.has(key)) continue;
            const linetype = transaction.upsertTableRecord('linetypes', {
                name,
                type: 'LINETYPE',
                payload: {
                    importedPlaceholder: true,
                    description: placeholderComment,
                    pattern: []
                }
            });
            resources.linetypeIds.set(key, linetype.id);
        }
        referencedStyles.clear();
        referencedLinetypes.clear();
        const defaultLayerId = document.snapshot().tables.layers.currentId;
        if (!defaultLayerId) throw new KJValidationError('DXF import requires the default layer');
        const layerIds = new Map([
            [
                '0',
                defaultLayerId
            ]
        ]);
        const layerHandleIds = new Map();
        for (const record of tableRecords.filter((record)=>record.type === 'LAYER')){
            const name = String(first(record, 2, '0')).trim() || '0';
            const color = number(record, 62, 7);
            const linetypeName = first(record, 6, 'CONTINUOUS');
            const layer = transaction.upsertTableRecord('layers', {
                name,
                type: 'LAYER',
                payload: {
                    color: Math.abs(color),
                    linetypeName,
                    linetypeId: resources.linetypeIds.get(normalizeName(linetypeName)) ?? null,
                    lineweight: number(record, 370, -1),
                    visible: color >= 0,
                    frozen: (number(record, 70, 0) & 1) === 1,
                    locked: (number(record, 70, 0) & 4) === 4,
                    plottable: number(record, 290, 1) !== 0
                }
            });
            layerIds.set(normalizeName(name), layer.id);
            const sourceHandle = String(first(record, 5, '')).toUpperCase();
            if (sourceHandle) layerHandleIds.set(sourceHandle, layer.id);
        }
        for (const raw of referencedLayers){
            const name = raw.trim();
            const key = normalizeName(name);
            if (!key || layerIds.has(key)) continue;
            const layer = transaction.upsertTableRecord('layers', {
                name,
                type: 'LAYER',
                payload: {
                    color: 7,
                    linetypeName: 'CONTINUOUS',
                    linetypeId: resources.linetypeIds.get('CONTINUOUS') ?? null,
                    lineweight: -1,
                    visible: true,
                    frozen: false,
                    locked: false,
                    plottable: true
                }
            });
            layerIds.set(key, layer.id);
        }
        referencedLayers.clear();
        handles.clear();
        abortDXF(options);
        const importTotal = sourceCount + definitions.reduce((total, definition)=>total + definition.records.length, 0);
        const inWorker = typeof globalThis.document === 'undefined' && typeof globalThis.postMessage === 'function';
        let importCompleted = 0;
        const importCheckpoint = async ()=>{
            reportDXF(options, 'import', importCompleted, 'entities', importTotal);
            if (!inWorker) await yieldDXF();
            abortDXF(options);
        };
        reportDXF(options, 'import', 0, 'entities', importTotal);
        const blockNames = new Set([
            ...definitions.map((definition)=>normalizeName(definition.name)),
            ...insertNames
        ]);
        const blockIds = new Map();
        const noArrowRecords = emptyNoArrowBlock && referencedArrowBlocks.size ? tableRecords.filter((record)=>record.type === 'BLOCK_RECORD' && normalizeName(first(record, 2)) === '_NONE') : [];
        const arrowHandle = noArrowRecords.length === 1 ? first(noArrowRecords[0], 5)?.toUpperCase() : null;
        const keepArrowHandle = arrowHandle && /^[1-9A-F][0-9A-F]{0,15}$/.test(arrowHandle) && referencedArrowBlocks.has(arrowHandle) && !handles.has(arrowHandle) && tableRecords.filter((record)=>first(record, record.type === 'DIMSTYLE' ? 105 : 5)?.toUpperCase() === arrowHandle).length === 1;
        for (const block of documentTableRecords(document, 'blockRecords'))blockIds.set(normalizeName(block.name), block.id);
        for (const name of blockNames){
            if (isSpaceBlock(name)) continue;
            const definition = definitions.find((value)=>normalizeName(value.name) === name);
            const block = transaction.upsertTableRecord('blockRecords', {
                ...name === '_NONE' && keepArrowHandle ? {
                    handle: arrowHandle
                } : {},
                name: definition?.name ?? name,
                type: 'BLOCK_RECORD',
                payload: {
                    entityIds: [],
                    isSpace: name.startsWith('*MODEL_SPACE') || name.startsWith('*PAPER_SPACE'),
                    basePoint: definition?.basePoint ?? [
                        0,
                        0,
                        0
                    ],
                    dxfFlags: definition?.flags ?? 0,
                    importedPlaceholder: !definition
                }
            });
            blockIds.set(name, block.id);
        }
        const modelSpaceId = document.spaces.modelSpaceId;
        const paperSpaceIds = new Map();
        const defaultPaperLayoutId = document.spaces.layoutIds.find((id)=>document.getObject(id)?.name !== 'Model');
        const defaultPaperLayout = defaultPaperLayoutId ? document.getObject(defaultPaperLayoutId) : null;
        const sourceLayouts = records(section(tags, 'OBJECTS')).filter((record)=>record.type === 'LAYOUT').map((record)=>{
            const marker = record.tags.findIndex((tag)=>tag.code === 100 && tag.value === 'AcDbLayout');
            const layout = {
                ...record,
                tags: marker < 0 ? record.tags : record.tags.slice(marker + 1)
            };
            return {
                name: String(first(layout, 1) ?? '').trim(),
                handle: String(first(record, 5) ?? '').toUpperCase(),
                blockHandle: recordOwner(layout),
                order: number(layout, 71, 0),
                plotSettings: readPlotSettings(record),
                geometry: readLayoutGeometry(layout)
            };
        }).filter((layout)=>layout.name).sort((a, b)=>a.order - b.order);
        const layoutNames = new Set(), layoutOwners = new Set();
        for (const layout of sourceLayouts){
            const key = normalizeName(layout.name);
            if (layoutNames.has(key) || layout.blockHandle && layoutOwners.has(layout.blockHandle)) throw new KJValidationError('DXF contains duplicate layout names or block ownership');
            layoutNames.add(key);
            if (layout.blockHandle) layoutOwners.add(layout.blockHandle);
        }
        const ensurePaperSpace = (layoutName, order)=>{
            const key = normalizeName(layoutName);
            const existing = paperSpaceIds.get(key);
            if (existing) return existing;
            const layout = paperSpaceIds.size === 0 && defaultPaperLayout ? defaultPaperLayout : transaction.createLayout({
                name: layoutName
            });
            transaction.updateObject(layout.id, {
                name: layoutName,
                ...order === undefined ? {} : {
                    payload: {
                        tabOrder: order
                    }
                }
            });
            if (typeof layout.payload.blockRecordId !== 'string') throw new KJValidationError('DXF paper-space layout has no block record');
            paperSpaceIds.set(key, layout.payload.blockRecordId);
            return layout.payload.blockRecordId;
        };
        for (const layout of sourceLayouts)if (normalizeName(layout.name) !== 'MODEL') ensurePaperSpace(layout.name, layout.order);
        for (const layout of sourceLayouts){
            const id = transaction._draft().spaces.layoutIds.find((id)=>normalizeName(transaction.getObject(id)?.name) === normalizeName(layout.name));
            if (!id) throw new KJValidationError('DXF page configuration has no layout');
            transaction.updateObject(id, {
                payload: {
                    ...layout.plotSettings ? {
                        dxfPlotSettings: layout.plotSettings
                    } : {},
                    dxfLayoutGeometry: layout.geometry
                }
            });
        }
        const sourceLayoutByBlock = new Map(sourceLayouts.map((layout)=>[
                layout.blockHandle,
                layout.name
            ]));
        const sourceLayoutByHandle = new Map(sourceLayouts.map((layout)=>[
                layout.handle,
                layout.name
            ]));
        const ownerSpaces = new Map();
        for (const layout of sourceLayouts)if (layout.blockHandle) ownerSpaces.set(layout.blockHandle, normalizeName(layout.name) === 'MODEL' ? modelSpaceId : paperSpaceIds.get(normalizeName(layout.name)));
        for (const record of tableRecords.filter((record)=>record.type === 'BLOCK_RECORD')){
            const name = normalizeName(first(record, 2)), handle = String(first(record, 5) ?? '').toUpperCase();
            const layoutName = sourceLayoutByBlock.get(handle) ?? sourceLayoutByHandle.get(String(first(record, 340) ?? '').toUpperCase());
            const hint = layoutHints.get(handle);
            const ownerId = isSpaceBlock(name) && name.includes('MODEL_SPACE') ? modelSpaceId : layoutName ? ensurePaperSpace(layoutName) : isSpaceBlock(name) ? ensurePaperSpace((hint || name.replace(/^[*$]PAPER_SPACE/, 'Layout') || 'Layout1').replace(/^Layout$/, 'Layout1')) : blockIds.get(name);
            if (ownerId) {
                blockIds.set(name, ownerId);
                ownerSpaces.set(handle, ownerId);
            }
        }
        for (const definition of definitions)if (isSpaceBlock(definition.name)) {
            const name = normalizeName(definition.name), handle = recordOwner(definition.header);
            const ownerId = ownerSpaces.get(handle) ?? blockIds.get(name) ?? (name.includes('MODEL_SPACE') ? modelSpaceId : ensurePaperSpace(name.replace(/^[*$]PAPER_SPACE/, 'Layout').replace(/^Layout$/, 'Layout1')));
            blockIds.set(name, ownerId);
            if (handle) ownerSpaces.set(handle, ownerId);
        }
        for (const { owner, layout } of paperHints)if (!ownerSpaces.has(owner)) ensurePaperSpace(layout);
        const resourceHandleIds = new Map();
        const registerResourceHandle = (handle, id)=>{
            if (handle) resourceHandleIds.set(handle, resourceHandleIds.has(handle) ? '' : id);
        };
        const resourceDraft = transaction._draft();
        const resourceIdsByTable = new Map();
        const lookupResource = (table, name)=>{
            let index = resourceIdsByTable.get(table);
            if (!index) {
                index = new Map();
                for (const id of resourceDraft.tables[table].recordIds){
                    const key = normalizeName(resourceDraft.objects[id]?.name);
                    if (!index.has(key)) index.set(key, id);
                }
                resourceIdsByTable.set(table, index);
            }
            return index.get(name);
        };
        const resourceTables = {
            LAYER: 'layers',
            LTYPE: 'linetypes',
            STYLE: 'textStyles',
            DIMSTYLE: 'dimensionStyles',
            UCS: 'ucs',
            VIEW: 'views'
        };
        for (const record of tableRecords){
            const tableName = resourceTables[record.type], handle = String(first(record, record.type === 'DIMSTYLE' ? 105 : 5) ?? '').toUpperCase();
            const id = record.type === 'BLOCK_RECORD' ? ownerSpaces.get(handle) ?? blockIds.get(normalizeName(first(record, 2))) : tableName ? lookupResource(tableName, normalizeName(first(record, 2))) : undefined;
            if (id) registerResourceHandle(handle, id);
        }
        for (const layout of sourceLayouts){
            const id = transaction._draft().spaces.layoutIds.find((id)=>normalizeName(transaction.getObject(id)?.name) === normalizeName(layout.name));
            if (id) registerResourceHandle(layout.handle, id);
        }
        const occupiedHandles = new Set(Object.values(transaction._draft().objects).map((object)=>object.handle));
        const entityHandleIds = new Map();
        const linkedVertices = [];
        const viewportReferences = [];
        const leaderReferences = [];
        const dimensionReferences = [];
        let missingBoundaries = 0, missingReactors = 0;
        const hatchReferences = [];
        const reactorReferences = [];
        const importRecord = (record, index, ownerId, scope, parentInsertId)=>{
            const layerName = normalizeName(first(record, 8, '0'));
            const layerId = layerIds.get(layerName) ?? defaultLayerId;
            const converted = entityPayload(record, blockIds, resources);
            if (record.type === 'MULTILEADER' && converted.type === 'PROXY_ENTITY') {
                const arrow = first(record, 342);
                const blockId = arrow && resourceHandleIds.get(arrow.toUpperCase());
                if (blockId && blockIds.get('_NONE') === blockId && keepArrowHandle) converted.payload.dxfMLeaderNoArrow = true;
            }
            const dimensionAssociations = record.type === 'DIMENSION' ? readDimensionAssociationHandles(record) : null;
            const sourceHandle = String(first(record, 5, '')).toUpperCase();
            const handleAvailable = /^[0-9A-F]+$/.test(sourceHandle) && !occupiedHandles.has(sourceHandle);
            const importedReactorHandles = !needsReferenceMap || converted.type === 'VIEWPORT' || converted.type === 'PROXY_ENTITY' ? [] : reactorHandles(record);
            let created;
            try {
                created = transaction._createImportedEntity(converted.type, {
                    ...converted.payload,
                    ...entityDrawingProperties(record, resources),
                    layerId,
                    ...parentInsertId ? {
                        parentInsertId
                    } : {}
                }, {
                    ...ownerId === undefined ? {} : {
                        ownerId
                    },
                    ...handleAvailable ? {
                        handle: sourceHandle
                    } : {},
                    source: {
                        format: 'DXF',
                        scope,
                        entityIndex: index,
                        originalHandle: sourceHandle || null,
                        ...record.type === 'ARC' ? {
                            arcDegrees: [
                                number(record, 50),
                                number(record, 51)
                            ]
                        } : {}
                    }
                });
                occupiedHandles.add(created.handle);
                if (needsReferenceMap && sourceHandle) entityHandleIds.set(sourceHandle, entityHandleIds.has(sourceHandle) ? '' : created.id);
                if (created.type === 'POLYLINE' && record.vertices) {
                    record.vertices.forEach((vertex, index)=>{
                        if (vertex.tags.some((tag)=>tag.code === 102 && tag.value === '{ACAD_REACTORS')) linkedVertices.push({
                            id: created.id,
                            index,
                            tags: vertex.tags
                        });
                    });
                }
                if (created.type === 'VIEWPORT') viewportReferences.push({
                    id: created.id,
                    record
                });
                if (created.type === 'DIMENSION' && dimensionAssociations) dimensionReferences.push({
                    id: created.id,
                    associations: dimensionAssociations
                });
                if (created.type === 'LEADER') leaderReferences.push({
                    id: created.id,
                    annotationHandle: converted.payload.annotationHandle ? String(converted.payload.annotationHandle).toUpperCase() : null
                });
                if (created.type === 'HATCH') hatchReferences.push(created.id);
                if (importedReactorHandles.length) reactorReferences.push({
                    id: created.id,
                    handles: importedReactorHandles
                });
            } catch (error) {
                if (record.attributes || parentInsertId) throw error;
                created = transaction.createEntity('PROXY_ENTITY', {
                    originalType: record.type,
                    rawTags: record.tags,
                    importError: error instanceof Error ? error.message : String(error),
                    layerId
                }, {
                    ...ownerId === undefined ? {} : {
                        ownerId
                    },
                    source: {
                        format: 'DXF',
                        scope,
                        entityIndex: index,
                        originalHandle: sourceHandle || null
                    }
                });
                occupiedHandles.add(created.handle);
                if (needsReferenceMap && sourceHandle) entityHandleIds.set(sourceHandle, entityHandleIds.has(sourceHandle) ? '' : created.id);
            }
            if (record.attributes && record.sequenceEnd) {
                const attributes = record.attributes.map((attribute, childIndex)=>importRecord(attribute, childIndex, ownerId, `${scope}:attributes`, created.id));
                const end = record.sequenceEnd, sourceEndHandle = String(first(end, 5, '')).toUpperCase();
                const endHandleAvailable = /^[0-9A-F]+$/.test(sourceEndHandle) && !occupiedHandles.has(sourceEndHandle);
                const sequenceEnd = transaction.createObject({
                    kind: 'custom',
                    type: 'SEQEND',
                    ownerId: created.id,
                    ...endHandleAvailable ? {
                        handle: sourceEndHandle
                    } : {},
                    payload: {
                        layerId: layerIds.get(normalizeName(first(end, 8, '0'))) ?? defaultLayerId,
                        dxfOwnerMode: recordOwner(end) && recordOwner(end) === recordOwner(record) ? 'space' : 'insert'
                    },
                    source: {
                        format: 'DXF',
                        scope: `${scope}:attributes`,
                        originalHandle: sourceEndHandle || null
                    }
                });
                occupiedHandles.add(sequenceEnd.handle);
                transaction[attachDxfAttributes](importOptions, created.id, attributes.map((attribute)=>attribute.id), sequenceEnd.id);
            }
            return created;
        };
        const importedSpaceHandles = new Map();
        const importSpaceRecord = (record, index, ownerId, scope)=>{
            const handle = String(first(record, 5) ?? '').toUpperCase();
            if (repeatedHandles.has(handle)) {
                const previous = importedSpaceHandles.get(handle);
                if (previous && previous.scope !== scope) {
                    if (previous.ownerId === ownerId && JSON.stringify(previous.record) === JSON.stringify(record)) return;
                    throw new KJValidationError('DXF contains conflicting duplicate space entity handles');
                }
                importedSpaceHandles.set(handle, {
                    ownerId,
                    record,
                    scope
                });
            }
            importRecord(record, index, ownerId, scope);
        };
        for (const definition of definitions){
            const ownerId = blockIds.get(normalizeName(definition.name));
            for(let index = 0; index < definition.records.length; index += 1){
                const record = definition.records[index];
                if (isSpaceBlock(definition.name)) importSpaceRecord(record, index, ownerId, `block:${definition.name}`);
                else importRecord(record, index, ownerId, `block:${definition.name}`);
                if (++importCompleted % 512 === 0) await importCheckpoint();
            }
        }
        if (compact && compact.count >= 8192 && compact.count === sourceCount && !definitions.length && !section(tags, 'OBJECTS').length && !repeatedHandles.size && transaction.operationCount <= 1000) {
            compactLayers = Array.from(compact.layers.keys(), (name)=>layerIds.get(name) ?? defaultLayerId);
            importCompleted = sourceCount;
        }
        let entityIndex = compactLayers ? sourceCount : 0;
        for await (const batch of compactLayers ? [] : blob ? blobEntityBatches(blob, options) : buffered)for (const record of batch){
            const layoutName = String(first(record, 410, 'Layout1')).trim() || 'Layout1';
            const paperSpace = number(record, 67, 0) === 1 || first(record, 410) && normalizeName(first(record, 410)) !== 'MODEL';
            const fallbackPaperSpaceId = typeof defaultPaperLayout?.payload.blockRecordId === 'string' ? defaultPaperLayout.payload.blockRecordId : modelSpaceId;
            const sourceOwner = recordOwner(record);
            if (sourceOwner && !ownerSpaces.has(sourceOwner) && !first(record, 410) && !values(record, 67).length) throw new KJValidationError('DXF entity references an unknown owner without a space hint');
            const ownerId = ownerSpaces.get(sourceOwner) ?? (paperSpace ? paperSpaceIds.get(normalizeName(layoutName)) ?? fallbackPaperSpaceId : modelSpaceId);
            importSpaceRecord(record, entityIndex++, ownerId, paperSpace ? `paper-space:${layoutName}` : 'model-space');
            if (++importCompleted % 512 === 0) await importCheckpoint();
        }
        if (entityIndex !== sourceCount) throw new KJValidationError('DXF source changed during import');
        const linkObjects = transaction._draft().objects;
        for (const id of hatchReferences){
            const hatch = transaction.getObject(id), unresolved = [];
            const boundaryLoops = hatch.payload.boundaryLoops.map((loop)=>{
                if (!loop.sourceBoundaryHandles?.length) return loop;
                const sourceBoundaryIds = loop.sourceBoundaryHandles.map((handle)=>{
                    const boundaryId = entityHandleIds.get(handle), boundary = boundaryId ? linkObjects[boundaryId] : null;
                    if (!boundary || boundary.kind !== 'entity' || boundary.erased || boundary.ownerId !== hatch.ownerId) {
                        unresolved.push(handle);
                        return '';
                    }
                    return boundary.id;
                });
                return {
                    ...loop,
                    sourceBoundaryIds
                };
            });
            missingBoundaries += unresolved.length;
            transaction.updateObject(id, {
                payload: {
                    boundaryLoops,
                    ...unresolved.length ? {
                        unresolvedHatchBoundaryHandles: unresolved
                    } : {}
                }
            });
        }
        for (const { id, associations } of dimensionReferences){
            const resolved = associations.map(({ entityHandle, ...association })=>{
                const entityId = entityHandleIds.get(entityHandle);
                if (!entityId) throw new KJValidationError(`DXF DIMENSION association references an unavailable or duplicate handle: ${entityHandle}`);
                return {
                    ...association,
                    entityId
                };
            });
            transaction.updateObject(id, {
                payload: {
                    dimensionAssociations: resolved
                }
            });
        }
        for (const { id, annotationHandle } of leaderReferences){
            const leader = linkObjects[id];
            if (annotationHandle === null || annotationHandle === '0') {
                continue;
            }
            const annotationId = entityHandleIds.get(annotationHandle), annotation = annotationId ? transaction.getObject(annotationId) : null;
            if (!annotation || annotation.erased || annotation.kind !== 'entity' || leaderAnnotationFlag(annotation.type) === null) {
                transaction.updateObject(id, {
                    payload: {
                        unresolvedLeaderAnnotation: annotationHandle
                    }
                });
                continue;
            }
            if (leader.ownerId !== annotation.ownerId) {
                transaction.updateObject(id, {
                    payload: {
                        unresolvedLeaderAnnotation: `${annotationHandle}:wrong-owner`
                    }
                });
                continue;
            }
            transaction.updateObject(id, {
                payload: {
                    annotationId: annotation.id,
                    annotationHandle: null,
                    textPosition: annotation.payload.position
                }
            });
        }
        for (const { id, record } of viewportReferences){
            const unresolved = [], frozenLayerIds = [];
            for (const handle of values(record, 331).map((value)=>String(value).toUpperCase())){
                const layerId = layerHandleIds.get(handle);
                if (!layerId) unresolved.push(`frozen-layer:${handle}`);
                else if (!frozenLayerIds.includes(layerId)) frozenLayerIds.push(layerId);
            }
            const clipHandle = String(first(record, 340, '')).toUpperCase();
            let clippingBoundaryId = null;
            if (clipHandle && clipHandle !== '0') {
                clippingBoundaryId = entityHandleIds.get(clipHandle) || null;
                if (!clippingBoundaryId) unresolved.push(`clipping-boundary:${clipHandle}`);
            }
            const current = transaction._draft().objects[id];
            if (clippingBoundaryId && transaction._draft().objects[clippingBoundaryId]?.ownerId !== current.ownerId) unresolved.push('clipping-boundary:wrong-owner');
            transaction.updateObject(id, {
                payload: {
                    frozenLayerIds,
                    clippingBoundaryId,
                    ...unresolved.length ? {
                        unresolvedViewportReferences: unresolved
                    } : {}
                }
            });
        }
        const viewportObjects = records(section(tags, 'OBJECTS'));
        let viewportMetadata = null;
        try {
            const dimensionAssociationHandles = new Set(viewportObjects.filter((record)=>record.type === 'DIMASSOC').map((record)=>String(first(record, 5) ?? '').toUpperCase()));
            const dimensionAssociationHosts = reactorReferences.filter((reference)=>reference.handles.some((handle)=>dimensionAssociationHandles.has(handle)));
            const dimensionAssociationRoots = dimensionAssociationHosts.flatMap((reference)=>reference.handles.filter((handle)=>dimensionAssociationHandles.has(handle)));
            viewportMetadata = captureViewportMetadata(transaction._draft(), viewportObjects, viewportReferences, dimensionAssociationRoots, dimensionAssociationHosts.map((reference)=>reference.id), linkedVertices);
            if (viewportMetadata) transaction.putOpaquePayload(DXF_VIEWPORT_METADATA_KEY, viewportMetadata);
        } catch (error) {
            if (!(error instanceof KJValidationError)) throw error;
            transaction.putOpaquePayload(DXF_VIEWPORT_METADATA_UNSUPPORTED_KEY, {
                schema: 'kjdraw.dxf.viewport-metadata-unsupported.v1',
                sourceVersion: transaction._draft().header.sourceVersion,
                reason: error.message,
                records: viewportObjects
            });
        }
        const metadataHandles = new Set(viewportMetadata?.records.map((record)=>String(record.tags.find((tag)=>tag.code === 5)?.value ?? '').toUpperCase()) ?? []);
        if (viewportMetadata?.rootHandle) metadataHandles.add(viewportMetadata.rootHandle);
        try {
            const groups = captureDxfGroups(viewportObjects, entityHandleIds);
            if (groups) {
                for (const group of groups.groups){
                    const key = group.tags.find((tag)=>tag.code === 5).value.toUpperCase();
                    if (metadataHandles.has(key)) throw new KJValidationError('Duplicate DXF group metadata handle');
                    metadataHandles.add(key);
                }
                transaction.putOpaquePayload(DXF_GROUPS_KEY, groups);
            }
        } catch (error) {
            if (!(error instanceof KJValidationError)) throw error;
            transaction.putOpaquePayload(DXF_GROUPS_KEY, {
                unsupported: error.message,
                records: viewportObjects
            });
        }
        for (const { id, handles } of reactorReferences){
            const unresolved = [], dxfReactorIds = [], references = [];
            for (const handle of handles){
                const ambiguous = Number(entityHandleIds.has(handle)) + Number(resourceHandleIds.has(handle)) + Number(metadataHandles.has(handle)) > 1;
                const targetId = entityHandleIds.has(handle) ? entityHandleIds.get(handle) : resourceHandleIds.get(handle);
                const target = targetId ? linkObjects[targetId] : null;
                if (!ambiguous && target && !target.erased) {
                    dxfReactorIds.push(target.id);
                    references.push({
                        id: target.id
                    });
                } else if (!ambiguous && metadataHandles.has(handle)) references.push({
                    metadataHandle: handle
                });
                else unresolved.push(handle);
            }
            missingReactors += unresolved.length;
            transaction.updateObject(id, {
                payload: {
                    dxfReactorIds,
                    ...references.some((reference)=>'metadataHandle' in reference) ? {
                        dxfReactorReferences: references
                    } : {},
                    ...unresolved.length ? {
                        unresolvedDxfReactorHandles: unresolved
                    } : {}
                }
            });
        }
        if (missingBoundaries || missingReactors) transaction.putOpaquePayload(missingLinksKey, {
            missingBoundaries,
            missingReactors
        });
        reportDXF(options, 'import', importCompleted, 'entities', importTotal);
    }, importOptions);
    abortDXF(options);
    await document.clearHistory({
        expectedRevision: document.revision
    });
    if (!collect && (options.dxfSourceEdits === 'coordinates' || document.getOpaquePayload(missingLinksKey))) {
        rememberRecoverySource(document, typeof source === 'string' ? source : await sourceText(source, options));
        abortDXF(options);
    }
    if (compact && compactLayers) collect(compact.packet(document, compactLayers));
    return document;
}
function decodeDxfTextSymbols(text) {
    return text.replace(/%%([cdp])/gi, (_, code)=>({
            c: 'Ø',
            d: '°',
            p: '±'
        })[code.toLowerCase()]);
}
function readDxfText(record) {
    const dxfText = String(first(record, 1, '')), text = decodeDxfTextSymbols(dxfText);
    return text === dxfText ? {
        text
    } : {
        text,
        dxfText
    };
}
function recordSubclass(record, name) {
    const start = record.tags.findIndex((tag)=>tag.code === 100 && tag.value === name);
    if (start < 0) return record;
    const next = record.tags.findIndex((tag, index)=>index > start && tag.code === 100);
    return {
        type: record.type,
        tags: record.tags.slice(start + 1, next < 0 ? undefined : next)
    };
}
function readSingleLineText(source, resources) {
    const record = recordSubclass(source, 'AcDbText');
    const alignmentPoint = optionalPoint(record, 11, 21, 31);
    return {
        position: point(record),
        ...alignmentPoint ? {
            alignmentPoint
        } : {},
        ...readDxfText(record),
        height: number(record, 40, 2.5),
        rotation: number(record, 50) * Math.PI / 180,
        horizontalAlignment: number(record, 72),
        ...values(record, 41).length ? {
            widthFactor: number(record, 41)
        } : {},
        ...values(record, 51).length ? {
            obliqueAngle: number(record, 51) * Math.PI / 180
        } : {},
        ...values(record, 71).length ? {
            generationFlags: number(record, 71)
        } : {},
        styleId: resources.textStyleIds?.get(normalizeName(first(record, 7, 'STANDARD'))) ?? null
    };
}
function writeDxfText(payload) {
    return typeof payload.dxfText === 'string' && decodeDxfTextSymbols(payload.dxfText) === payload.text ? payload.dxfText : payload.text;
}
function emit(output, code, value) {
    output.push(String(code), String(value));
}
function emitPoint(output, pointValue, base = 10) {
    emit(output, base, pointValue[0]);
    emit(output, base + 10, pointValue[1]);
    emit(output, base + 20, pointValue[2] ?? 0);
}
function isSubclassDXF(version) {
    return version !== 'R12';
}
function createHandleAllocator(handles) {
    let next = handles.reduce((maximum, handle)=>{
        if (!/^[0-9A-F]+$/i.test(handle)) return maximum;
        const numeric = BigInt(`0x${handle}`);
        return numeric > maximum ? numeric : maximum;
    }, 0n) + 1n;
    return ()=>{
        const handle = next.toString(16).toUpperCase();
        next += 1n;
        return handle;
    };
}
const NATIVE_DIMENSION_SUBTYPES = new Set([
    0,
    1,
    2,
    3,
    4,
    5,
    6
]);
function nativeDimensionCode(payload) {
    const namedType = normalizeName(payload.dimensionType);
    const mapped = namedType === 'LINEAR' ? 0 : DIMENSION_CODE_BY_TYPE[namedType];
    const value = payload.dxfDimensionType == null ? mapped : Number(payload.dxfDimensionType);
    if (!Number.isInteger(value) || value < 0 || !NATIVE_DIMENSION_SUBTYPES.has(value & 7)) {
        throw new KJValidationError(`DXF export requires a valid ALIGNED, ROTATED, ANGULAR, ANGULAR_3_POINT, RADIUS, DIAMETER, or ORDINATE dimension; received ${payload.dimensionType ?? payload.dxfDimensionType ?? 'unknown'}`);
    }
    return value;
}
function assertNativeDimensionIsXY(payload, handle) {
    const points = [
        ...payload.definitionPoints ?? [],
        ...payload.textPosition ? [
            payload.textPosition
        ] : []
    ];
    if (points.some((value)=>Math.abs(Number(value[2] ?? 0)) > 1e-12)) {
        throw new KJValidationError(`DXF native dimension ${handle} is outside the supported XY plane`);
    }
    for (const key of [
        'normal',
        'extrusionDirection'
    ]){
        const value = payload[key];
        if (!Array.isArray(value)) continue;
        const normal = [
            Number(value[0] ?? 0),
            Number(value[1] ?? 0),
            Number(value[2] ?? 1)
        ];
        if (!normal.every(Number.isFinite) || Math.abs(normal[0]) > 1e-12 || Math.abs(normal[1]) > 1e-12 || Math.abs(normal[2] - 1) > 1e-12) {
            throw new KJValidationError(`DXF native dimension ${handle} uses an unsupported tilted OCS`);
        }
    }
}
function pointsMatch(firstValue, secondValue) {
    if (!firstValue || !secondValue) return firstValue == null && secondValue == null;
    return [
        0,
        1,
        2
    ].every((index)=>Math.abs(Number(firstValue[index] ?? 0) - Number(secondValue[index] ?? 0)) <= 1e-9);
}
function dimensionRawTagsMatchPayload(payload, dimensionStyles) {
    if (!payload.rawTags?.length) return false;
    const raw = entityPayload({
        type: 'DIMENSION',
        tags: [
            ...payload.rawTags
        ]
    }, new Map()).payload;
    const points = payload.definitionPoints ?? [];
    const rawPoints = raw.definitionPoints ?? [];
    if (points.length !== rawPoints.length || points.some((value, index)=>!pointsMatch(value, rawPoints[index]))) return false;
    if (!pointsMatch(payload.textPosition, raw.textPosition)) return false;
    const angleDelta = Math.atan2(Math.sin(Number(payload.rotation ?? 0) - Number(raw.rotation ?? 0)), Math.cos(Number(payload.rotation ?? 0) - Number(raw.rotation ?? 0)));
    if (Math.abs(angleDelta) > 1e-9) return false;
    const currentStyleName = (payload.styleId ? dimensionStyles.find((record)=>record.id === payload.styleId)?.name : undefined) ?? payload.styleName ?? 'STANDARD';
    if (normalizeName(currentStyleName) !== normalizeName(raw.styleName ?? 'STANDARD')) return false;
    if ((payload.textOverride ?? null) !== (raw.textOverride ?? null)) return false;
    if ((payload.angularUnits ?? null) !== (raw.angularUnits ?? null) || (payload.linearPrecision ?? null) !== (raw.linearPrecision ?? null)) return false;
    if ([
        'textHeight',
        'precision',
        'overallScale',
        'arrowSize',
        'extensionOffset',
        'extensionBeyond'
    ].some((key)=>(payload[key] ?? null) !== (raw[key] ?? null))) return false;
    if (normalizeName(payload.blockName) !== normalizeName(raw.blockName)) return false;
    if (Number(payload.dxfDimensionType ?? DIMENSION_CODE_BY_TYPE[normalizeName(payload.dimensionType)] ?? 0) !== Number(raw.dxfDimensionType ?? 0)) return false;
    return true;
}
function assertAngularPictureSector(document, block, payload, style) {
    const raw = entityPayload({
        type: 'DIMENSION',
        tags: [
            ...payload.rawTags
        ]
    }, new Map()).payload;
    const original = projectDimension(raw, style), expected = original?.arcs[0];
    const fail = ()=>{
        throw new KJValidationError('Cannot regenerate imported angular DIMENSION: original picture and definition sector are inconsistent or ambiguous');
    };
    if (!expected) return fail();
    const turn = Math.PI * 2, positive = (angle)=>(angle % turn + turn) % turn;
    const candidates = document.listEntities({
        ownerId: block.id
    }).filter((entity)=>{
        const p = entity.payload;
        return entity.type === 'ARC' && Array.isArray(p.center) && Math.hypot(Number(p.center[0]) - expected.center[0], Number(p.center[1]) - expected.center[1]) <= 1e-7 * Math.max(1, expected.radius) && Math.abs(Number(p.radius) - expected.radius) <= 1e-7 * Math.max(1, expected.radius);
    });
    if (!candidates.length) return fail();
    const originalStyle = resolveDimensionAnnotationStyle(raw, style);
    const margin = Math.min(.25, Math.max(1e-8, originalStyle.arrowSize * originalStyle.overallScale / expected.radius * 1.5));
    const span = expected.endAngle - expected.startAngle;
    for (const entity of candidates){
        const p = entity.payload, start = Number(p.startAngle), end = Number(p.endAngle);
        const sweep = positive(end - start), offset = positive(start - expected.startAngle + margin);
        if (![
            start,
            end,
            sweep,
            offset
        ].every(Number.isFinite) || sweep < 1e-12 || offset + sweep > span + 2 * margin + 1e-8) return fail();
    }
}
function angularExportPoints(payload, projection, subtype) {
    if (subtype !== 2 && subtype !== 5) return undefined;
    const p = payload.definitionPoints, arc = projection.arcs[0], direction = [
        Math.cos(arc.startAngle),
        Math.sin(arc.startAngle)
    ];
    if (subtype === 5) {
        const ray = [
            p[1][0] - p[3][0],
            p[1][1] - p[3][1]
        ], norm = Math.hypot(...ray);
        return (ray[0] * direction[0] + ray[1] * direction[1]) / norm > 1 - 1e-9 ? p : [
            p[0],
            p[2],
            p[1],
            ...p.slice(3)
        ];
    }
    let first = [
        p[1],
        p[2]
    ], second = [
        p[3],
        p[0]
    ];
    const aligned = (line, angle)=>{
        const d = [
            line[1][0] - line[0][0],
            line[1][1] - line[0][1]
        ];
        return (d[0] * Math.cos(angle) + d[1] * Math.sin(angle)) / Math.hypot(...d);
    };
    if (Math.abs(aligned(first, arc.startAngle)) < 1 - 1e-9) [first, second] = [
        second,
        first
    ];
    if (aligned(first, arc.startAngle) < 0) first = [
        first[1],
        first[0]
    ];
    if (aligned(second, arc.endAngle) < 0) second = [
        second[1],
        second[0]
    ];
    return [
        second[1],
        first[0],
        first[1],
        second[0],
        p[4]
    ];
}
function buildDimensionExportBlocks(document, entities, sourceBlocks, dimensionStyles, context) {
    const sourceBlocksByName = new Map(sourceBlocks.map((block)=>[
            normalizeName(block.name),
            block
        ]));
    const populatedSourceBlocks = new Set(sourceBlocks.filter((block)=>!block.payload?.isSpace && !block.payload?.importedPlaceholder && document.listEntities({
            ownerId: block.id
        }).length > 0).map((block)=>block.id));
    const usedNames = new Set(sourceBlocks.map((block)=>normalizeName(block.name)));
    const dimensions = new Map();
    const blocks = [];
    let sequence = 1;
    const allocateName = ()=>{
        while(usedNames.has(normalizeName(`*D${sequence}`)))sequence += 1;
        const name = `*D${sequence}`;
        sequence += 1;
        usedNames.add(normalizeName(name));
        return name;
    };
    for (const entity of entities){
        if (entity.type !== 'DIMENSION') continue;
        const payload = entity.payload ?? {};
        if (VERSION_RANK[context.version] < VERSION_RANK['2000'] && payload.precision != null) throw new KJValidationError('Explicit dimension precision requires DXF 2000 or newer');
        const referencedBlock = payload.blockName ? sourceBlocksByName.get(normalizeName(payload.blockName)) : undefined;
        if (payload.rawTags?.length && referencedBlock && populatedSourceBlocks.has(referencedBlock.id) && dimensionRawTagsMatchPayload(payload, dimensionStyles)) {
            dimensions.set(entity.handle, {
                blockName: referencedBlock.name,
                preserveRaw: true
            });
            continue;
        }
        const dimensionCode = nativeDimensionCode(payload);
        const subtype = dimensionCode & 7;
        const dimensionType = DIMENSION_TYPE_BY_CODE[subtype];
        assertNativeDimensionIsXY(payload, entity.handle);
        const style = (payload.styleId ? dimensionStyles.find((record)=>record.id === payload.styleId) : undefined)?.payload ?? {};
        if (VERSION_RANK[context.version] < VERSION_RANK['2000'] && (payload.precision != null || style.decimalPlaces != null)) throw new KJValidationError('Explicit dimension precision requires DXF 2000 or newer');
        const angularPrecision = Number(style.angularDecimalPlaces) >= 0 ? style.angularDecimalPlaces : style.decimalPlaces;
        const precision = [
            2,
            5
        ].includes(subtype) ? Number(payload.precision) === -1 ? payload.linearPrecision ?? style.decimalPlaces : payload.precision ?? angularPrecision : payload.precision ?? style.decimalPlaces;
        const projection = projectDimension({
            ...payload,
            dimensionType
        }, style);
        if (!projection) throw new KJValidationError(`DXF ${dimensionType} dimension ${entity.handle} has incomplete, non-finite, or degenerate definition points`);
        if ([
            2,
            5
        ].includes(subtype) && payload.rawTags?.length && referencedBlock && populatedSourceBlocks.has(referencedBlock.id)) assertAngularPictureSector(document, referencedBlock, payload, style);
        let pictureText = projection.label.text;
        if (subtype === 3) {
            const measured = projectDimension({
                ...payload,
                dimensionType,
                textOverride: null
            }, style).label.text;
            const encoded = `%%c${measured.slice(1)}`;
            pictureText = payload.textOverride == null || payload.textOverride === '' ? encoded : String(payload.textOverride).replaceAll('<>', encoded);
        }
        const blockName = allocateName();
        const blockHandle = context.allocateHandle();
        const geometry = [
            ...projection.lines.map(([start, end])=>({
                    type: 'LINE',
                    handle: context.allocateHandle(),
                    payload: {
                        start: [
                            start[0],
                            start[1],
                            0
                        ],
                        end: [
                            end[0],
                            end[1],
                            0
                        ]
                    }
                })),
            ...projection.arcs.map((arc)=>({
                    type: 'ARC',
                    handle: context.allocateHandle(),
                    payload: {
                        center: [
                            arc.center[0],
                            arc.center[1],
                            0
                        ],
                        radius: arc.radius,
                        startAngle: arc.startAngle,
                        endAngle: arc.endAngle
                    }
                })),
            ...projection.arrows.map(([tip, rearA, rearB])=>({
                    type: 'SOLID',
                    handle: context.allocateHandle(),
                    payload: {
                        vertices: [
                            [
                                tip[0],
                                tip[1],
                                0
                            ],
                            [
                                rearA[0],
                                rearA[1],
                                0
                            ],
                            [
                                rearB[0],
                                rearB[1],
                                0
                            ],
                            [
                                rearB[0],
                                rearB[1],
                                0
                            ]
                        ]
                    }
                })),
            {
                type: 'TEXT',
                handle: context.allocateHandle(),
                payload: {
                    position: [
                        projection.label.position[0],
                        projection.label.position[1],
                        0
                    ],
                    text: pictureText,
                    height: projection.label.height,
                    rotation: projection.label.rotation,
                    alignmentPoint: [
                        projection.label.position[0],
                        projection.label.position[1],
                        0
                    ],
                    horizontalAlignment: 1,
                    verticalAlignment: 1
                }
            }
        ];
        const record = {
            id: `dxf-export-dimension-${blockHandle}`,
            name: blockName,
            type: 'BLOCK_RECORD',
            handle: blockHandle,
            payload: {
                dxfFlags: 1,
                basePoint: [
                    0,
                    0,
                    0
                ],
                isSpace: false
            }
        };
        blocks.push({
            record,
            entities: geometry
        });
        dimensions.set(entity.handle, {
            blockName,
            preserveRaw: false,
            measurement: projection.measurement,
            ...[
                2,
                5
            ].includes(subtype) ? {
                definitionPoints: angularExportPoints(payload, projection, subtype)
            } : {},
            ...resolveDimensionAnnotationStyle(payload, style),
            precision: Math.max(0, Math.min(8, Math.trunc(Number.isFinite(Number(precision)) && precision != null ? Number(precision) : 2))),
            ...[
                2,
                5
            ].includes(subtype) ? {
                angularUnits: Number(payload.angularUnits ?? style.angularUnits ?? 0)
            } : {},
            textPosition: [
                projection.label.position[0],
                projection.label.position[1],
                0
            ]
        });
    }
    return {
        blocks,
        dimensions
    };
}
function emitSubclass(output, version, name) {
    if (isSubclassDXF(version)) emit(output, 100, name);
}
function emitEntityHeader(output, type, handle, layerName, ownerHandle, space, version, payload, linetypeNames, referenceGroups) {
    emit(output, 0, type);
    emit(output, 5, handle);
    for (const tag of referenceGroups ?? [])emit(output, tag.code, tag.value);
    if (isSubclassDXF(version) && ownerHandle) emit(output, 330, ownerHandle);
    emitSubclass(output, version, 'AcDbEntity');
    emit(output, 8, layerName);
    emitSpaceOwnership(output, space, version);
    if (payload) emitEntityDrawingProperties(output, payload, version, linetypeNames);
}
function emitEntityDrawingProperties(output, payload, version, linetypeNames) {
    if (payload.color != null) {
        const text = String(payload.color).toUpperCase();
        const color = text === 'BYLAYER' ? 256 : text === 'BYBLOCK' ? 0 : Number(payload.color);
        if (!Number.isInteger(color) || color < -256 || color > 256) throw new KJValidationError('DXF entity color must be an ACI index, BYLAYER or BYBLOCK; use trueColor for RGB');
        emit(output, 62, color);
    }
    if (payload.trueColor != null) {
        if (!Number.isInteger(payload.trueColor) || payload.trueColor < 0 || payload.trueColor > 0xffffff) throw new KJValidationError('DXF trueColor must be a 24-bit RGB integer');
        if (VERSION_RANK[version] < VERSION_RANK['2004']) throw new KJValidationError(`DXF ${version} cannot preserve entity trueColor; minimum target is 2004`);
        emit(output, 420, payload.trueColor);
    }
    if (payload.linetypeId != null || payload.linetypeName != null) {
        const name = payload.linetypeId == null ? payload.linetypeName : linetypeNames?.get(payload.linetypeId);
        if (!name) throw new KJValidationError(`DXF entity references an unavailable linetype: ${payload.linetypeId}`);
        emit(output, 6, name);
    }
    if (payload.linetypeScale != null) {
        if (!Number.isFinite(payload.linetypeScale) || payload.linetypeScale <= 0) throw new KJValidationError('DXF entity linetypeScale must be positive and finite');
        emit(output, 48, payload.linetypeScale);
    } else if (payload.dxfZeroLinetypeScale === true) emit(output, 48, 0);
    if (payload.lineweight != null) {
        if (!Number.isInteger(payload.lineweight)) throw new KJValidationError('DXF entity lineweight must be an integer');
        if (VERSION_RANK[version] < VERSION_RANK['2000']) {
            if (payload.lineweight !== -1) throw new KJValidationError(`DXF ${version} cannot preserve entity lineweight; minimum target is 2000`);
        } else emit(output, 370, payload.lineweight);
    }
    if (payload.visible != null) emit(output, 60, payload.visible ? 0 : 1);
}
function emitEntityExtrusion(output, payload) {
    if (payload.thickness != null) {
        if (!Number.isFinite(payload.thickness)) throw new KJValidationError('DXF entity thickness must be finite');
        emit(output, 39, payload.thickness);
    }
    if (payload.normal != null) {
        if (!payload.normal.every(Number.isFinite)) throw new KJValidationError('DXF entity normal must be finite');
        emitPoint(output, payload.normal, 210);
    }
}
function emitLegacyPolyline(output, entity, layerName, ownerHandle, space, context) {
    const { version } = context;
    const p = entity.payload ?? {};
    emitEntityHeader(output, 'POLYLINE', entity.handle, layerName, ownerHandle, space, version, p, context.linetypeNames, context.reactorGroups?.get(entity.handle));
    emitSubclass(output, version, 'AcDb2dPolyline');
    emitPoint(output, [
        0,
        0,
        p.elevation ?? 0
    ]);
    emit(output, 70, Number(p.dxfFlags ?? 0) & ~1 | (p.closed ? 1 : 0));
    emitEntityExtrusion(output, p);
    let index = 0;
    for (const vertex of p.vertices ?? []){
        const linked = context.linkedVertices?.get(entity.handle + '/' + index++);
        if (linked) {
            emit(output, 0, 'VERTEX');
            for (const [i, tag] of linked.entries())emit(output, tag.code, i === 4 ? entity.handle : tag.value);
            continue;
        }
        const pointValue = vertexPoint(vertex);
        const details = Array.isArray(vertex) ? null : vertex;
        emitEntityHeader(output, 'VERTEX', context.allocateHandle(), layerName, ownerHandle, space, version);
        emitSubclass(output, version, 'AcDbVertex');
        emitSubclass(output, version, 'AcDb2dVertex');
        emitPoint(output, pointValue);
        if (details?.startWidth) emit(output, 40, details.startWidth);
        if (details?.endWidth) emit(output, 41, details.endWidth);
        if (details?.bulge) emit(output, 42, details.bulge);
        if (details?.dxfFlags) emit(output, 70, details.dxfFlags);
    }
    emitEntityHeader(output, 'SEQEND', context.allocateHandle(), layerName, ownerHandle, space, version);
}
function emitSpaceOwnership(output, space, version) {
    if (!space?.paper) return;
    emit(output, 67, 1);
    if (VERSION_RANK[version] >= VERSION_RANK['2000']) emit(output, 410, space.layoutName ?? 'Layout1');
}
function nativeHatchPatternLines(payload) {
    return hatchPatternLines(payload).map((line)=>({
            angleDegrees: (line.angle * 180 / Math.PI % 360 + 360) % 360,
            base: line.base,
            offset: line.offset,
            dashes: line.dashes
        }));
}
function referencedEntityHandle(id, ownerId, context, label) {
    const target = context.objects?.get(id);
    if (!target || target.erased || target.kind !== 'entity' || target.ownerId !== ownerId) throw new KJValidationError(`DXF ${label} requires a live entity in the same owner space`);
    return target.handle;
}
function hatchBoundaryHandles(loop, entity, context) {
    const ids = loop.sourceBoundaryIds ?? loop.sourceBoundaryHandles?.map((handle)=>context.sourceEntityIds?.get(handle) ?? '') ?? [];
    if (!Array.isArray(ids) || ids.length > 4096 || ids.some((id)=>typeof id !== 'string' || !id)) throw new KJValidationError('DXF HATCH has an unavailable or duplicate source boundary reference');
    if (loop.sourceBoundaryHandles && loop.sourceBoundaryHandles.length !== ids.length) throw new KJValidationError('DXF HATCH source boundary reference count changed without its source metadata');
    return ids.map((id)=>referencedEntityHandle(id, entity.ownerId, context, 'HATCH source boundary'));
}
function hasUnchangedHatchGeometry(payload, context) {
    if (!payload.rawTags?.length) return false;
    const imported = entityPayload({
        type: 'HATCH',
        tags: [
            ...payload.rawTags
        ]
    }, new Map()).payload;
    const normalized = normalizeStandardEntityPayload('HATCH', imported);
    const sourceLoops = imported.boundaryLoops;
    if (payload.boundaryLoops?.some((loop, index)=>loop.sourceBoundaryIds !== undefined && canonicalStringify(loop.sourceBoundaryIds) !== canonicalStringify(sourceLoops[index]?.sourceBoundaryHandles?.map((handle)=>context.sourceEntityIds?.get(handle) ?? '') ?? []))) return false;
    const state = (value)=>canonicalStringify([
            normalizeName(value.patternName),
            Boolean(value.solid),
            Boolean(value.associative),
            nativeHatchStyle(value),
            Number(value.patternScale ?? 1),
            Number(value.patternAngle ?? 0),
            value.boundaryLoops?.map(({ sourceBoundaryIds: _ids, sourceBoundaryHandles: _handles, ...geometry })=>geometry),
            value.patternLines,
            value.patternDefinitionAngle,
            value.patternDefinitionScale
        ]);
    return state(payload) === state(normalized);
}
function hatchSourceMetadata(entity, references, dictionaries, version) {
    const result = {
        groups: [],
        header: [],
        body: [],
        xdata: [],
        applications: [],
        nativeTail: [],
        doublePattern: 0,
        spatialXdata: false
    };
    const raw = entity.payload?.rawTags ?? [];
    const fail = (reason)=>{
        throw new KJValidationError('DXF HATCH source metadata cannot be exported without loss: ' + reason);
    };
    const common = new Set([
        5,
        6,
        8,
        48,
        60,
        62,
        67,
        330,
        370,
        410,
        420
    ]);
    const integer = (tag, min, max)=>/^[ \t]*[+-]?\d+[ \t]*$/.test(tag.value) && Number.isSafeInteger(Number(tag.value)) && Number(tag.value) >= min && Number(tag.value) <= max;
    const scalar = (tag)=>/^[ \t]*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[ \t]*$/.test(tag.value) && Number.isFinite(Number(tag.value));
    const hasSubclass = raw.some((tag)=>tag.code === 100 && tag.value === 'AcDbHatch');
    let inBody = false, inXdata = false, depth = 0;
    const groups = new Set(), apps = new Set();
    for(let index = 0; index < raw.length; index++){
        const tag = raw[index];
        if (!tag || !Number.isInteger(tag.code) || typeof tag.value !== 'string' || /[\r\n\0]/.test(tag.value)) fail('invalid source tag');
        if (tag.code === 102) {
            if (inXdata || ![
                '{ACAD_REACTORS',
                '{ACAD_XDICTIONARY'
            ].includes(tag.value) || groups.has(tag.value)) fail('unsupported or duplicate reference group');
            groups.add(tag.value);
            const start = tag.value, entries = [];
            while(++index < raw.length && raw[index].code !== 102)entries.push(raw[index]);
            if (raw[index]?.value !== '}') fail('unclosed reference group');
            if (start === '{ACAD_REACTORS') {
                if (entries.some((entry)=>entry.code !== 330 || !/^[0-9A-F]+$/i.test(entry.value.trim()))) fail('invalid reactor group');
                continue;
            }
            if (VERSION_RANK[version] < VERSION_RANK['2000']) fail('extension dictionary requires DXF 2000 or newer');
            if (entries.length !== 1 || entries[0].code !== 360) fail('invalid extension dictionary group');
            const target = dictionaries.get(entries[0].value.trim().toUpperCase());
            if (!target) return fail('extension dictionary target or owner is unavailable');
            if (target.owner !== entity.handle) fail('extension dictionary target or owner is unavailable');
            result.groups.push({
                code: 102,
                value: start
            }, {
                code: 360,
                value: target.handle
            }, {
                code: 102,
                value: '}'
            });
            continue;
        }
        if (tag.code === 1001) {
            if (depth || !tag.value.trim() || tag.value.length > 255 || apps.has(normalizeName(tag.value))) fail('invalid or duplicate XDATA application');
            apps.add(normalizeName(tag.value));
            result.applications.push(tag.value);
            result.xdata.push(tag);
            inXdata = true;
            continue;
        }
        if (inXdata) {
            if (result.xdata.length >= 4096) fail('XDATA exceeds its bounded budget');
            if (tag.code === 1002) {
                if (tag.value === '{') depth++;
                else if (tag.value === '}') depth--;
                else fail('invalid XDATA control string');
                if (depth < 0 || depth > 16) fail('unbalanced XDATA control strings');
            } else if (tag.code === 1005) {
                const handle = tag.value.trim().toUpperCase(), mapped = handle === '0' ? '0' : references.get(handle);
                if (!mapped) return fail('XDATA handle target is unavailable');
                result.xdata.push({
                    ...tag,
                    value: mapped
                });
                continue;
            } else if (tag.code >= 1010 && tag.code <= 1013) {
                const pointTags = raw.slice(index, index + 3);
                if (pointTags.length !== 3 || pointTags.some((entry, axis)=>entry.code !== tag.code + axis * 10 || !scalar(entry))) fail('invalid XDATA point');
                result.spatialXdata = true;
                result.xdata.push(...pointTags);
                index += 2;
                continue;
            } else if (!(tag.code === 1000 && tag.value.length <= 255 || tag.code === 1004 && tag.value.length <= 254 && /^(?:[0-9A-F]{2})*$/i.test(tag.value) || [
                1040,
                1041,
                1042
            ].includes(tag.code) && scalar(tag) || tag.code === 1070 && integer(tag, -32768, 32767) || tag.code === 1071 && integer(tag, -2147483648, 2147483647))) fail('unsupported XDATA value or reference');
            result.xdata.push(tag);
            continue;
        }
        if (tag.code >= 1000) fail('XDATA value without an application');
        if (tag.code === 100) {
            if (![
                'AcDbEntity',
                'AcDbHatch'
            ].includes(tag.value)) fail('unsupported subclass');
            if (tag.value === 'AcDbHatch') inBody = true;
            continue;
        }
        if (!hasSubclass && tag.code === 10) inBody = true;
        if (common.has(tag.code) && !(inBody && tag.code === 330)) continue;
        if (!inBody) {
            if (tag.code === 430 && tag.value.length <= 255) {
                if (VERSION_RANK[version] < VERSION_RANK['2004']) fail('color name requires DXF 2004 or newer');
            } else if (tag.code === 440 && integer(tag, 0, 0xffffffff)) {
                if (VERSION_RANK[version] < VERSION_RANK['2004']) fail('transparency requires DXF 2004 or newer');
            } else if (tag.code === 284 && integer(tag, 0, 3)) {
                if (VERSION_RANK[version] < VERSION_RANK['2007']) fail('shadow mode requires DXF 2007 or newer');
            } else if (!(isViewportMetadataReference(tag.code) && tag.value === '0' || tag.code === 999)) fail('unsupported entity header field');
            result.header.push(tag);
            continue;
        }
        if (isViewportMetadataReference(tag.code) && tag.code !== 330) fail('unsupported hatch reference');
        result.body.push(tag);
    }
    if (depth) fail('unclosed XDATA control string');
    if (result.xdata.reduce((total, tag)=>total + tag.value.length + 4, 0) > 16384) fail('XDATA exceeds 16 KiB');
    const record = {
        type: 'HATCH',
        tags: result.body
    };
    const doubles = values(record, 77);
    if (doubles.length > 1 || doubles.length && !integer({
        code: 77,
        value: doubles[0]
    }, 0, 1)) fail('invalid double-pattern flag');
    result.doublePattern = doubles.length ? Number(doubles[0]) : 0;
    const pixels = values(record, 47);
    if (pixels.length > 1 || pixels.length && (!scalar({
        code: 47,
        value: pixels[0]
    }) || Number(pixels[0]) < 0)) fail('invalid pixel size');
    if (pixels.length) result.nativeTail.push({
        code: 47,
        value: pixels[0]
    });
    const seeds = result.body.flatMap((tag, index)=>tag.code === 98 ? [
            index
        ] : []);
    if (seeds.length > 1) fail('duplicate seed count');
    if (seeds.length) {
        const start = seeds[0], count = result.body[start];
        if (!integer(count, 0, 4096)) fail('invalid seed count');
        const points = result.body.slice(start + 1, start + 1 + Number(count.value) * 2);
        if (points.length !== Number(count.value) * 2 || points.some((entry, index)=>entry.code !== (index % 2 ? 20 : 10) || !scalar(entry))) fail('invalid seed points');
        result.nativeTail.push(count, ...points);
    }
    return result;
}
function emitHatch(output, entity, layerName, ownerHandle, space, context) {
    const { version } = context;
    const p = entity.payload ?? {};
    const hatchStyle = nativeHatchStyle(p);
    const metadata = context.hatchMetadata?.get(entity.handle);
    const referenceGroups = [
        ...context.reactorGroups?.get(entity.handle) ?? [],
        ...metadata?.groups ?? []
    ];
    if (metadata?.spatialXdata && p.rawTags?.length) {
        const record = {
            type: 'HATCH',
            tags: [
                ...p.rawTags
            ]
        };
        const original = normalizeStandardEntityPayload('HATCH', entityPayload(record, new Map()).payload);
        const sourceNormal = [
            number(record, 210),
            number(record, 220),
            number(record, 230, 1)
        ];
        const geometry = (payload)=>canonicalStringify(payload.boundaryLoops?.map(({ sourceBoundaryIds: _ids, sourceBoundaryHandles: _handles, ...loop })=>loop));
        if (geometry(p) !== geometry(original) || Number(p.elevation ?? number(record, 30)) !== number(record, 30) || canonicalStringify(p.normal ?? sourceNormal) !== canonicalStringify(sourceNormal) || Number(p.thickness ?? number(record, 39)) !== number(record, 39)) throw new KJValidationError('DXF HATCH source metadata cannot be exported without loss: spatial XDATA requires unchanged boundary geometry and coordinate system');
    }
    if (p.unresolvedHatchBoundaryHandles?.length) throw new KJValidationError('DXF HATCH has unresolved source boundary references; export stopped to prevent data loss');
    for (const loop of p.boundaryLoops ?? [])hatchBoundaryHandles(loop, entity, context);
    if (hasUnchangedHatchGeometry(p, context)) {
        const properties = {
            ...entityDrawingProperties({
                type: 'HATCH',
                tags: [
                    ...p.rawTags
                ]
            }, {}),
            ...p
        };
        emitEntityHeader(output, 'HATCH', entity.handle, layerName, ownerHandle, space, version, properties, context.linetypeNames, referenceGroups);
        for (const tag of metadata?.header ?? [])emit(output, tag.code, tag.value);
        emitSubclass(output, version, 'AcDbHatch');
        for (const tag of metadata?.body ?? []){
            if (tag.code === 330) {
                const id = context.sourceEntityIds?.get(tag.value.trim().toUpperCase()) ?? '';
                emit(output, 330, referencedEntityHandle(id, entity.ownerId, context, 'HATCH source boundary'));
            } else emit(output, tag.code, tag.value);
        }
        for (const tag of metadata?.xdata ?? [])emit(output, tag.code, tag.value);
        return;
    }
    if (p.rawTags?.length) {
        const record = {
            type: 'HATCH',
            tags: [
                ...p.rawTags
            ]
        };
        if (number(record, 30) !== 0 || number(record, 210) !== 0 || number(record, 220) !== 0 || number(record, 230, 1) !== 1) {
            throw new KJValidationError('Edited non-planar DXF HATCH geometry requires an OCS-aware adapter');
        }
        const supported = new Set([
            10,
            20,
            30,
            2,
            70,
            71,
            91,
            92,
            72,
            73,
            93,
            42,
            97,
            330,
            11,
            21,
            40,
            50,
            51,
            74,
            94,
            95,
            96,
            12,
            22,
            13,
            23,
            75,
            76,
            52,
            41,
            77,
            78,
            53,
            43,
            44,
            45,
            46,
            79,
            49,
            98,
            47,
            210,
            220,
            230
        ]);
        if (metadata?.body.some((tag)=>!supported.has(tag.code))) throw new KJValidationError('DXF HATCH source metadata cannot be exported without loss: unsupported hatch subclass field');
    }
    const requireXY = (value)=>{
        if (value.some((component)=>!Number.isFinite(component)) || (value[2] ?? 0) !== 0) throw new KJValidationError('Native DXF HATCH geometry must use finite XY points at Z=0');
    };
    for (const loop of p.boundaryLoops ?? []){
        for (const vertex of loop.vertices ?? [])requireXY(vertexPoint(vertex));
        for (const edge of loop.edges ?? []){
            if (edge.type === 'LINE') {
                requireXY(edge.start);
                requireXY(edge.end);
            } else if (edge.type === 'ARC') {
                requireXY(edge.center);
                if (!Number.isFinite(edge.radius) || edge.radius <= 0 || !Number.isFinite(edge.startAngle) || !Number.isFinite(edge.endAngle)) throw new KJValidationError('Native DXF HATCH arc edges require a positive radius and finite angles');
            } else if (edge.type === 'ELLIPSE') {
                requireXY(edge.center);
                requireXY(edge.majorAxis);
                if (Math.hypot(edge.majorAxis[0], edge.majorAxis[1]) <= 1e-15 || !Number.isFinite(edge.ratio) || edge.ratio <= 0 || edge.ratio > 1 || !Number.isFinite(edge.startAngle) || !Number.isFinite(edge.endAngle)) throw new KJValidationError('Native DXF HATCH ellipse edges require a non-zero XY major axis, ratio in (0,1], and finite angles');
            } else if (edge.type === 'SPLINE') {
                if (!Number.isInteger(edge.degree) || edge.degree < 1 || edge.degree > 10 || edge.controlPoints.length < edge.degree + 1 || edge.controlPoints.length > 4096 || edge.knots.length !== edge.controlPoints.length + edge.degree + 1 || edge.knots.some((value, index)=>!Number.isFinite(value) || index > 0 && value < edge.knots[index - 1]) || edge.weights.length && edge.weights.length !== edge.controlPoints.length || edge.weights.some((value)=>!Number.isFinite(value) || value <= 0)) throw new KJValidationError('Native DXF HATCH spline edge has an invalid degree, knot, control-point or weight contract');
                for (const value of [
                    ...edge.controlPoints,
                    ...edge.fitPoints
                ])requireXY(value);
                if (edge.startTangent) requireXY(edge.startTangent);
                if (edge.endTangent) requireXY(edge.endTangent);
            } else throw new KJValidationError(`Native DXF HATCH edge type ${edge.type} is not supported; use LINE, ARC, ELLIPSE or SPLINE boundaries`);
        }
    }
    emitEntityHeader(output, 'HATCH', entity.handle, layerName, ownerHandle, space, version, p, context.linetypeNames, referenceGroups);
    for (const tag of metadata?.header ?? [])emit(output, tag.code, tag.value);
    emitSubclass(output, version, 'AcDbHatch');
    emitPoint(output, [
        0,
        0,
        0
    ]);
    emit(output, 2, p.patternName ?? 'SOLID');
    emit(output, 70, p.solid ? 1 : 0);
    emit(output, 71, p.associative ? 1 : 0);
    emit(output, 91, p.boundaryLoops?.length ?? 0);
    for (const loop of p.boundaryLoops ?? []){
        const originalFlags = Number(loop.flags ?? 0);
        const external = loop.external ?? (loop.flags == null || Boolean(originalFlags & 17));
        const pathFlags = external ? originalFlags & 17 ? originalFlags : originalFlags | 1 : originalFlags & ~17;
        if (loop.vertices?.length) {
            emit(output, 92, pathFlags | 2);
            emit(output, 72, loop.vertices.some((vertex)=>Number(vertex.bulge)) ? 1 : 0);
            emit(output, 73, loop.closed === false ? 0 : 1);
            emit(output, 93, loop.vertices.length);
            for (const vertex of loop.vertices){
                const value = vertexPoint(vertex);
                emit(output, 10, value[0]);
                emit(output, 20, value[1]);
                if (vertex.bulge) emit(output, 42, vertex.bulge);
            }
        } else {
            emit(output, 92, pathFlags & ~2);
            emit(output, 93, loop.edges?.length ?? 0);
            for (const edge of loop.edges ?? []){
                if (edge.type === 'LINE') {
                    emit(output, 72, 1);
                    emit(output, 10, edge.start[0]);
                    emit(output, 20, edge.start[1]);
                    emit(output, 11, edge.end[0]);
                    emit(output, 21, edge.end[1]);
                } else if (edge.type === 'ARC') {
                    emit(output, 72, 2);
                    emit(output, 10, edge.center[0]);
                    emit(output, 20, edge.center[1]);
                    emit(output, 40, edge.radius);
                    emit(output, 50, edge.startAngle * 180 / Math.PI);
                    emit(output, 51, edge.endAngle * 180 / Math.PI);
                    emit(output, 73, edge.counterClockwise === false ? 0 : 1);
                } else if (edge.type === 'ELLIPSE') {
                    emit(output, 72, 3);
                    emit(output, 10, edge.center[0]);
                    emit(output, 20, edge.center[1]);
                    emit(output, 11, edge.majorAxis[0]);
                    emit(output, 21, edge.majorAxis[1]);
                    emit(output, 40, edge.ratio);
                    emit(output, 50, edge.startAngle * 180 / Math.PI);
                    emit(output, 51, edge.endAngle * 180 / Math.PI);
                    emit(output, 73, edge.counterClockwise === false ? 0 : 1);
                } else if (edge.type === 'SPLINE') {
                    emit(output, 72, 4);
                    emit(output, 94, edge.degree);
                    emit(output, 73, edge.weights.length ? 1 : 0);
                    emit(output, 74, edge.periodic ? 1 : 0);
                    emit(output, 95, edge.knots.length);
                    emit(output, 96, edge.controlPoints.length);
                    for (const knot of edge.knots)emit(output, 40, knot);
                    for (const [index, control] of edge.controlPoints.entries()){
                        emit(output, 10, control[0]);
                        emit(output, 20, control[1]);
                        if (edge.weights.length) emit(output, 42, edge.weights[index]);
                    }
                    emit(output, 97, edge.fitPoints.length);
                    for (const fit of edge.fitPoints){
                        emit(output, 11, fit[0]);
                        emit(output, 21, fit[1]);
                    }
                    if (edge.startTangent) {
                        emit(output, 12, edge.startTangent[0]);
                        emit(output, 22, edge.startTangent[1]);
                    }
                    if (edge.endTangent) {
                        emit(output, 13, edge.endTangent[0]);
                        emit(output, 23, edge.endTangent[1]);
                    }
                } else throw new KJValidationError(`DXF HATCH writer does not support ${edge.type} boundary edges`);
            }
        }
        const sourceHandles = hatchBoundaryHandles(loop, entity, context);
        emit(output, 97, sourceHandles.length);
        for (const handle of sourceHandles)emit(output, 330, handle);
    }
    emit(output, 75, hatchStyle);
    emit(output, 76, 1);
    if (!p.solid) {
        const lines = nativeHatchPatternLines(p);
        emit(output, 52, (p.patternAngle ?? 0) * 180 / Math.PI);
        emit(output, 41, p.patternScale ?? 1);
        emit(output, 77, metadata?.doublePattern ?? 0);
        emit(output, 78, lines.length);
        for (const line of lines){
            emit(output, 53, line.angleDegrees);
            emit(output, 43, line.base[0]);
            emit(output, 44, line.base[1]);
            emit(output, 45, line.offset[0]);
            emit(output, 46, line.offset[1]);
            emit(output, 79, line.dashes.length);
            for (const dash of line.dashes)emit(output, 49, dash);
        }
    }
    for (const tag of metadata?.nativeTail ?? [])emit(output, tag.code, tag.value);
    for (const tag of metadata?.xdata ?? [])emit(output, tag.code, tag.value);
}
function validateViewportBoundary(boundary) {
    const p = dxfPayload(boundary);
    if (boundary.type === 'CIRCLE') return;
    if (boundary.type === 'LWPOLYLINE' || boundary.type === 'POLYLINE') {
        if (p.closed !== true) throw new KJValidationError('VIEWPORT clipping polyline must be explicitly closed');
        if (boundary.type === 'POLYLINE' && Number(p.dxfFlags ?? 0) & (8 | 16 | 64)) throw new KJValidationError('VIEWPORT clipping boundary requires a 2D polyline');
        return;
    }
    if (boundary.type === 'ELLIPSE') {
        const span = Number(p.endParameter ?? Math.PI * 2) - Number(p.startParameter ?? 0);
        if (Math.abs(span - Math.PI * 2) > 1e-12) throw new KJValidationError('VIEWPORT clipping ellipse must be complete; elliptic arcs are not supported');
        return;
    }
    if (boundary.type === 'SPLINE') {
        if (p.closed !== true) throw new KJValidationError('VIEWPORT clipping spline must be explicitly closed');
        if (!p.knots?.length) throw new KJValidationError('VIEWPORT clipping spline requires explicit native knots');
        if ((p.controlPoints?.length ?? 0) > 16384 || (p.degree ?? 0) > 64) throw new KJValidationError('VIEWPORT clipping spline exceeds the closure validation budget');
        const spline = normalizeSplineDefinition(p);
        const start = spline.knots[spline.degree], end = spline.knots[spline.controlPoints.length];
        const xyStart = splinePoint2(spline, start), xyEnd = splinePoint2(spline, end);
        const yz = {
            ...spline,
            controlPoints: p.controlPoints.map((point)=>[
                    point[1],
                    point[2]
                ])
        };
        const yzStart = splinePoint2(yz, start), yzEnd = splinePoint2(yz, end);
        if (Math.hypot(xyEnd[0] - xyStart[0], xyEnd[1] - xyStart[1], yzEnd[1] - yzStart[1]) > 1e-9) throw new KJValidationError('VIEWPORT clipping spline endpoints are not closed');
        return;
    }
    throw new KJValidationError(`VIEWPORT clipping boundary type ${boundary.type} is unsupported; requires a verified closed native curve`);
}
function emitRawEntity(output, entity, layerName, ownerHandle, space, context) {
    const { version } = context;
    const properties = {
        ...entityDrawingProperties({
            type: entity.type,
            tags: [
                ...entity.payload?.rawTags ?? []
            ]
        }, {}),
        ...entity.payload
    };
    emitEntityHeader(output, entity.type, entity.handle, layerName, ownerHandle, space, version, properties, context.linetypeNames, context.reactorGroups?.get(entity.handle));
    let inReactors = false;
    for (const tag of entity.payload?.rawTags ?? []){
        if (tag.code === 102 && (tag.value === '{ACAD_REACTORS' || tag.value === '{ACAD_XDICTIONARY') && context.reactorGroups?.get(entity.handle)?.some((entry)=>entry.code === 102 && entry.value === tag.value)) {
            inReactors = true;
            continue;
        }
        if (inReactors) {
            if (tag.code === 102 && tag.value === '}') inReactors = false;
            continue;
        }
        if ([
            5,
            6,
            8,
            48,
            60,
            62,
            67,
            330,
            370,
            410,
            420
        ].includes(tag.code)) continue;
        else if (tag.code === 100 && (!isSubclassDXF(version) || normalizeName(tag.value) === 'ACDBENTITY')) continue;
        else emit(output, tag.code, tag.value);
    }
}
function emitTable(output, name, records, context, tableHandle, emitRecord) {
    emit(output, 0, 'TABLE');
    emit(output, 2, name);
    if (isSubclassDXF(context.version)) {
        emit(output, 5, tableHandle);
        emit(output, 330, '0');
        emit(output, 100, 'AcDbSymbolTable');
    }
    emit(output, 70, records.length);
    if (isSubclassDXF(context.version) && name === 'DIMSTYLE') emit(output, 100, 'AcDbDimStyleTable');
    for (const record of records)emitRecord(record, tableHandle, context.version);
    emit(output, 0, 'ENDTAB');
}
function emitSymbolTableRecordHeader(output, type, record, ownerHandle, version, subclass) {
    emit(output, 0, type);
    emit(output, type === 'DIMSTYLE' && isSubclassDXF(version) ? 105 : 5, record.handle);
    if (isSubclassDXF(version)) {
        emit(output, 330, ownerHandle);
        emit(output, 100, 'AcDbSymbolTableRecord');
        emit(output, 100, subclass);
    }
}
function emitLinetypeTable(output, records, context, tableHandle) {
    emitTable(output, 'LTYPE', records, context, tableHandle, (record, ownerHandle, version)=>{
        const pattern = record.payload?.pattern ?? [];
        emitSymbolTableRecordHeader(output, 'LTYPE', record, ownerHandle, version, 'AcDbLinetypeTableRecord');
        emit(output, 2, record.name);
        emit(output, 70, record.payload?.dxfFlags ?? 0);
        emit(output, 3, record.payload?.description ?? '');
        emit(output, 72, 65);
        emit(output, 73, pattern.length);
        emit(output, 40, record.payload?.totalPatternLength ?? pattern.reduce((sum, value)=>sum + Math.abs(Number(value)), 0));
        for (const value of pattern){
            emit(output, 49, value);
            emit(output, 74, 0);
        }
        if (record.payload?.importedPlaceholder && !pattern.length) emit(output, 999, placeholderComment);
    });
}
function emitTextStyleTable(output, records, context, tableHandle) {
    emitTable(output, 'STYLE', records, context, tableHandle, (record, ownerHandle, version)=>{
        const payload = record.payload ?? {};
        emitSymbolTableRecordHeader(output, 'STYLE', record, ownerHandle, version, 'AcDbTextStyleTableRecord');
        emit(output, 2, record.name);
        emit(output, 70, payload.dxfFlags ?? 0);
        emit(output, 40, payload.fixedHeight ?? 0);
        emit(output, 41, payload.widthFactor ?? 1);
        emit(output, 50, (payload.obliqueAngle ?? 0) * 180 / Math.PI);
        emit(output, 71, payload.generationFlags ?? 0);
        emit(output, 42, payload.lastHeight ?? 2.5);
        emit(output, 3, payload.fontFile ?? payload.fontFamily ?? 'txt');
        emit(output, 4, payload.bigFontFile ?? '');
        if (payload.importedPlaceholder && !payload.fontFile && !payload.bigFontFile) emit(output, 999, placeholderComment);
    });
}
function emitDimensionStyleTable(output, records, context, tableHandle) {
    emitTable(output, 'DIMSTYLE', records, context, tableHandle, (record, ownerHandle, version)=>{
        const payload = record.payload ?? {};
        emitSymbolTableRecordHeader(output, 'DIMSTYLE', record, ownerHandle, version, 'AcDbDimStyleTableRecord');
        if (payload.decimalPlaces != null && (VERSION_RANK[version] < VERSION_RANK['2000'] || !Number.isInteger(payload.decimalPlaces) || Number(payload.decimalPlaces) < 0 || Number(payload.decimalPlaces) > 8)) throw new KJValidationError('Dimension style decimalPlaces requires an integer 0–8 and DXF 2000 or newer');
        if (payload.decimalPlaces != null) emit(output, 271, payload.decimalPlaces);
        for (const [field, code, min, max] of [
            [
                'angularDecimalPlaces',
                179,
                -1,
                8
            ],
            [
                'angularUnits',
                275,
                0,
                3
            ]
        ]){
            const value = payload[field];
            if (value == null) continue;
            if (VERSION_RANK[version] < VERSION_RANK['2000'] || !Number.isInteger(value) || Number(value) < min || Number(value) > max) throw new KJValidationError(`Dimension style ${field} requires a valid native value and DXF 2000 or newer`);
            emit(output, code, value);
        }
        emit(output, 2, record.name);
        emit(output, 70, payload.dxfFlags ?? 0);
        emit(output, 40, payload.overallScale ?? 1);
        emit(output, 41, payload.arrowSize ?? 2.5);
        emit(output, 42, payload.extensionOffset ?? 0.625);
        emit(output, 43, payload.baselineSpacing ?? 3.75);
        emit(output, 44, payload.extensionBeyond ?? 1.25);
        if (payload.rounding) emit(output, 45, payload.rounding);
        emit(output, 140, payload.textHeight ?? 2.5);
        emit(output, 141, payload.centerMarkSize ?? 2.5);
        emit(output, 147, payload.textGap ?? 0.625);
    });
}
function emitUcsTable(output, records, context, tableHandle) {
    emitTable(output, 'UCS', records, context, tableHandle, (record, ownerHandle, version)=>{
        const payload = record.payload ?? {};
        emitSymbolTableRecordHeader(output, 'UCS', record, ownerHandle, version, 'AcDbUCSTableRecord');
        emit(output, 2, record.name);
        emit(output, 70, payload.dxfFlags ?? 0);
        emitPoint(output, payload.origin ?? [
            0,
            0,
            0
        ]);
        emitPoint(output, payload.xAxis ?? [
            1,
            0,
            0
        ], 11);
        emitPoint(output, payload.yAxis ?? [
            0,
            1,
            0
        ], 12);
    });
}
function emitViewTable(output, records, context, tableHandle) {
    emitTable(output, 'VIEW', records, context, tableHandle, (record, ownerHandle, version)=>{
        const payload = record.payload ?? {};
        emitSymbolTableRecordHeader(output, 'VIEW', record, ownerHandle, version, 'AcDbViewTableRecord');
        emit(output, 2, record.name);
        emit(output, 70, payload.dxfFlags ?? 0);
        emitPoint(output, payload.center ?? [
            0,
            0,
            0
        ]);
        emit(output, 40, payload.height ?? 1);
        emit(output, 41, payload.width ?? 1);
        emitPoint(output, payload.direction ?? [
            0,
            0,
            1
        ], 11);
        emitPoint(output, payload.target ?? [
            0,
            0,
            0
        ], 12);
        emit(output, 50, (payload.twistAngle ?? 0) * 180 / Math.PI);
        emit(output, 71, payload.viewMode ?? 0);
        if (VERSION_RANK[version] >= VERSION_RANK['2000']) {
            emit(output, 281, payload.renderMode ?? 0);
            emit(output, 72, payload.ucsAssociated ?? 0);
        }
    });
}
function emitBlockRecordTable(output, records, context, tableHandle, layoutHandles) {
    emitTable(output, 'BLOCK_RECORD', records, context, tableHandle, (record, ownerHandle, version)=>{
        emitSymbolTableRecordHeader(output, 'BLOCK_RECORD', record, ownerHandle, version, 'AcDbBlockTableRecord');
        emit(output, 2, record.name);
        emit(output, 70, record.payload?.dxfFlags ?? 0);
        emit(output, 280, 1);
        emit(output, 281, 0);
        if (layoutHandles.has(record.id)) emit(output, 340, layoutHandles.get(record.id));
    });
}
function emitEntity(output, entity, layerName, ownerHandle, context, blockNames = new Map(), space = null, resources = {}) {
    const { version } = context;
    const p = entity.payload ?? {};
    const entityVertices = p.vertices ?? [];
    if (!WRITE_TYPES.has(entity.type)) throw new KJValidationError(`ASCII DXF writer does not support ${entity.type}; export stopped to prevent data loss`);
    if (entity.type === 'LWPOLYLINE') lightweightPolylineFlags(p);
    if (entity.type === 'POLYLINE' || version === 'R12' && entity.type === 'LWPOLYLINE') {
        emitLegacyPolyline(output, entity, layerName, ownerHandle, space, context);
        return;
    }
    if (entity.type === 'HATCH') {
        emitHatch(output, entity, layerName, ownerHandle, space, context);
        return;
    }
    if (entity.type === 'DIMENSION' && p.rawTags?.length && resources.dimensions?.get(entity.handle)?.preserveRaw) {
        emitRawEntity(output, entity, layerName, ownerHandle, space, context);
        return;
    }
    if (entity.type === 'PROXY_ENTITY') {
        emitRawEntity(output, {
            ...entity,
            type: p.originalType ?? 'PROXY_ENTITY'
        }, layerName, ownerHandle, space, context);
        return;
    }
    emitEntityHeader(output, entity.type, entity.handle, layerName, ownerHandle, space, version, p, context.linetypeNames, context.viewportGroups?.get(entity.handle) ?? context.reactorGroups?.get(entity.handle));
    if (entity.type === 'LINE') {
        emitSubclass(output, version, 'AcDbLine');
        emitPoint(output, p.start);
        emitPoint(output, p.end, 11);
    } else if (entity.type === 'XLINE' || entity.type === 'RAY') {
        const direction = p.direction, magnitude = Math.max(...direction.map(Math.abs));
        const scaled = direction.map((value)=>value / magnitude), length = Math.hypot(...scaled);
        if (!(length > 0) || !Number.isFinite(length)) throw new KJValidationError(`${entity.type} requires a finite nonzero direction`);
        emitSubclass(output, version, entity.type === 'XLINE' ? 'AcDbXline' : 'AcDbRay');
        emitPoint(output, p.origin);
        emitPoint(output, scaled.map((value)=>value / length), 11);
    } else if (entity.type === 'POINT') {
        emitSubclass(output, version, 'AcDbPoint');
        emitPoint(output, p.position);
    } else if (entity.type === 'WIPEOUT') {
        let position = p.position, uVector = p.uVector, vVector = p.vVector, clipBoundary = p.clipBoundary, boundaryType = p.boundaryType;
        if (!position || !uVector || !vVector || !Array.isArray(clipBoundary)) {
            const points = entityVertices.map(vertexPoint), xs = points.map((value)=>value[0]), ys = points.map((value)=>value[1]);
            const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys), width = maxX - minX, height = maxY - minY;
            if (!(width > 0) || !(height > 0)) throw new KJValidationError('DXF WIPEOUT boundary must span a nonzero area');
            position = [
                minX,
                minY,
                0
            ];
            uVector = [
                width,
                0,
                0
            ];
            vVector = [
                0,
                height,
                0
            ];
            clipBoundary = points.map((value)=>[
                    (value[0] - minX) / width - .5,
                    .5 - (value[1] - minY) / height,
                    0
                ]);
            boundaryType = points.length === 2 ? 1 : 2;
        }
        if (clipBoundary.length < 2 || clipBoundary.length > 128) throw new KJValidationError('DXF WIPEOUT clipBoundary requires 2 to 128 points');
        emitSubclass(output, version, 'AcDbWipeout');
        emit(output, 90, 0);
        emitPoint(output, position);
        emitPoint(output, uVector, 11);
        emitPoint(output, vVector, 12);
        emit(output, 13, 1);
        emit(output, 23, 1);
        emit(output, 340, '0');
        emit(output, 70, p.flags ?? 7);
        emit(output, 280, p.clipping === false ? 0 : 1);
        emit(output, 281, p.brightness ?? 50);
        emit(output, 282, p.contrast ?? 50);
        emit(output, 283, p.fade ?? 0);
        emit(output, 360, '0');
        emit(output, 71, boundaryType ?? (clipBoundary.length === 2 ? 1 : 2));
        emit(output, 91, clipBoundary.length);
        for (const value of clipBoundary){
            emit(output, 14, value[0]);
            emit(output, 24, value[1]);
        }
        if (VERSION_RANK[version] >= VERSION_RANK['2010']) emit(output, 290, p.clipMode === true ? 1 : 0);
    } else if (entity.type === 'CIRCLE') {
        emitSubclass(output, version, 'AcDbCircle');
        emitPoint(output, p.center);
        emit(output, 40, p.radius);
    } else if (entity.type === 'ARC') {
        emitSubclass(output, version, 'AcDbCircle');
        emitPoint(output, p.center);
        emit(output, 40, p.radius);
        emitSubclass(output, version, 'AcDbArc');
        const angles = resources.arcAngles?.get(entity.handle);
        const original = angles ? undefined : resolveArcDegrees(entity.source, p, Number(p.startAngle), Number(p.endAngle));
        const start = angles?.[0] ?? original?.startAngleDegrees ?? arcDegrees(Number(p.startAngle));
        const end = angles?.[1] ?? original?.endAngleDegrees ?? arcDegrees(Number(p.endAngle));
        emit(output, 50, p.clockwise ? end : start);
        emit(output, 51, p.clockwise ? start : end);
    } else if (entity.type === 'ELLIPSE') {
        emitSubclass(output, version, 'AcDbEllipse');
        emitPoint(output, p.center);
        emitPoint(output, p.majorAxis, 11);
        emit(output, 40, p.ratio);
        emit(output, 41, p.startParameter);
        emit(output, 42, p.endParameter);
    } else if (entity.type === 'SPLINE') {
        emitSubclass(output, version, 'AcDbSpline');
        const flags = (p.closed ? 1 : 0) | (p.periodic ? 2 : 0) | (p.weights?.length ? 4 : 0);
        emit(output, 70, flags);
        emit(output, 71, p.degree);
        emit(output, 72, p.knots?.length ?? 0);
        emit(output, 73, p.controlPoints?.length ?? 0);
        emit(output, 74, p.fitPoints?.length ?? 0);
        if (p.startTangent) emitPoint(output, p.startTangent, 12);
        if (p.endTangent) emitPoint(output, p.endTangent, 13);
        for (const knot of p.knots ?? [])emit(output, 40, knot);
        for (const weight of p.weights ?? [])emit(output, 41, weight);
        for (const value of p.controlPoints ?? [])emitPoint(output, value);
        for (const value of p.fitPoints ?? [])emitPoint(output, value, 11);
    } else if (entity.type === 'LWPOLYLINE') {
        emitSubclass(output, version, 'AcDbPolyline');
        emit(output, 90, entityVertices.length);
        emit(output, 70, lightweightPolylineFlags(p));
        emit(output, 38, p.elevation ?? 0);
        for (const vertex of entityVertices){
            const pointValue = vertexPoint(vertex);
            const details = Array.isArray(vertex) ? null : vertex;
            emit(output, 10, pointValue[0]);
            emit(output, 20, pointValue[1]);
            if (details?.bulge) emit(output, 42, details.bulge);
            if (details?.startWidth) emit(output, 40, details.startWidth);
            if (details?.endWidth) emit(output, 41, details.endWidth);
        }
    } else if (entity.type === 'MTEXT') {
        emitSubclass(output, version, 'AcDbMText');
        emitPoint(output, p.position);
        emit(output, 40, p.height);
        emit(output, 1, p.text);
        emit(output, 71, p.attachmentPoint ?? 1);
        if (p.flowDirection != null) {
            if (![
                1,
                3,
                5
            ].includes(p.flowDirection)) throw new KJValidationError('DXF MTEXT flowDirection must be 1, 3, or 5');
            emit(output, 72, p.flowDirection);
        }
        ;
        if (p.width != null) emit(output, 41, p.width);
        if (p.styleId) emit(output, 7, resources.textStyleNames?.get(p.styleId) ?? 'STANDARD');
        if (p.rotation) emit(output, 50, p.rotation * 180 / Math.PI);
    } else if (entity.type === 'TEXT') {
        emitSingleLineText(output, p, version, resources);
        emitSubclass(output, version, 'AcDbText');
        if (p.verticalAlignment) emit(output, 73, p.verticalAlignment);
    } else if (entity.type === 'ATTDEF' || entity.type === 'ATTRIB') {
        emitSingleLineText(output, p, version, resources);
        emitSubclass(output, version, entity.type === 'ATTDEF' ? 'AcDbAttributeDefinition' : 'AcDbAttribute');
        if (entity.type === 'ATTDEF') emit(output, 3, p.prompt);
        emit(output, 2, p.tag);
        emit(output, 70, p.flags ?? 0);
        if (p.verticalAlignment) emit(output, 74, p.verticalAlignment);
        if (p.lockPosition) emit(output, 280, 1);
        if (p.dxfAttributeExtraTags != null) {
            attributeExtraApplications(p.dxfAttributeExtraTags, p.alignmentPoint, (p.horizontalAlignment ?? 0) === 0 && (p.verticalAlignment ?? 0) === 0);
            for (const tag of p.dxfAttributeExtraTags){
                emit(output, tag.code, tag.value);
            }
        }
    } else if (entity.type === 'INSERT') {
        const blockName = p.blockRecordId ? blockNames.get(p.blockRecordId) : undefined;
        if (!blockName) throw new KJValidationError(`DXF INSERT references an unavailable block record: ${p.blockRecordId}`);
        emitSubclass(output, version, 'AcDbBlockReference');
        if (p.sequenceEndId) emit(output, 66, 1);
        emit(output, 2, blockName);
        emitPoint(output, p.position);
        emit(output, 41, p.scale?.[0] ?? 1);
        emit(output, 42, p.scale?.[1] ?? 1);
        emit(output, 43, p.scale?.[2] ?? 1);
        if (p.rotation) emit(output, 50, p.rotation * 180 / Math.PI);
    } else if (entity.type === 'SOLID') {
        emitSubclass(output, version, 'AcDbTrace');
        entityVertices.forEach((value, index)=>emitPoint(output, vertexPoint(value), 10 + index));
    } else if (entity.type === 'LEADER') {
        if (p.unresolvedLeaderAnnotation) throw new KJValidationError(`DXF LEADER has an unresolved annotation reference: ${p.unresolvedLeaderAnnotation}`);
        const annotation = p.annotationId ? resources.objects?.get(String(p.annotationId)) : null;
        if (p.annotationId && (!annotation || annotation.erased || annotation.kind !== 'entity' || leaderAnnotationFlag(annotation.type) === null || annotation.ownerId !== entity.ownerId)) throw new KJValidationError('DXF LEADER annotation must reference live MTEXT, TOLERANCE or INSERT in the same owner space');
        if (!p.annotationId && p.annotationHandle && p.annotationHandle !== '0') throw new KJValidationError(`DXF LEADER has an unresolved annotation handle: ${p.annotationHandle}`);
        const annotationType = p.annotationType ?? (annotation ? 0 : 3);
        const textHeight = (annotation?.type === 'MTEXT' ? annotation.payload.height : undefined) ?? p.textHeight, textWidth = (annotation?.type === 'MTEXT' ? annotation.payload.width : undefined) ?? p.textWidth;
        emitSubclass(output, version, 'AcDbLeader');
        emit(output, 3, 'STANDARD');
        emit(output, 71, p.arrowEnabled === false ? 0 : 1);
        emit(output, 72, p.pathType ?? 0);
        emit(output, 73, annotationType);
        if (p.hookLineDirection !== null) emit(output, 74, p.hookLineDirection ?? 0);
        if (p.hookLineEnabled !== null) emit(output, 75, p.hookLineEnabled === true ? 1 : 0);
        if (textHeight != null) emit(output, 40, textHeight);
        if (textWidth != null) emit(output, 41, textWidth);
        emit(output, 76, entityVertices.length);
        for (const value of entityVertices)emitPoint(output, vertexPoint(value));
        if (p.horizontalDirection) emitPoint(output, p.horizontalDirection, 211);
        if (p.blockOffset) emitPoint(output, p.blockOffset, 212);
        if (p.annotationOffset) emitPoint(output, p.annotationOffset, 213);
        if (annotation) emit(output, 340, annotation.handle);
        else if (p.annotationHandle === '0') emit(output, 340, '0');
    } else if (entity.type === 'DIMENSION') {
        if (!p.definitionPoints?.length) throw new KJValidationError('DXF DIMENSION requires at least one definition point');
        const dimension = resources.dimensions?.get(entity.handle);
        if (!dimension || dimension.preserveRaw) throw new KJValidationError(`DXF DIMENSION ${entity.handle} has no export geometry block`);
        const dimensionCode = nativeDimensionCode(p);
        emitSubclass(output, version, 'AcDbDimension');
        if (VERSION_RANK[version] >= VERSION_RANK['2010']) emit(output, 280, 0);
        emit(output, 2, dimension.blockName);
        const definitionPoints = dimension.definitionPoints ?? p.definitionPoints;
        emitPoint(output, definitionPoints[0]);
        emitPoint(output, dimension.textPosition ?? p.textPosition ?? p.definitionPoints[0], 11);
        emit(output, 3, (p.styleId ? resources.dimensionStyleNames?.get(p.styleId) : undefined) ?? p.styleName ?? 'STANDARD');
        emit(output, 70, isSubclassDXF(version) ? dimensionCode | 32 : dimensionCode);
        if (VERSION_RANK[version] >= VERSION_RANK['2000']) {
            const attachmentPoint = Number(p.attachmentPoint ?? 5);
            if (!Number.isInteger(attachmentPoint) || attachmentPoint < 1 || attachmentPoint > 9) throw new KJValidationError('DXF DIMENSION attachmentPoint must be an integer from 1 to 9');
            emit(output, 71, attachmentPoint);
        }
        if (p.textOverride != null) emit(output, 1, p.textOverride);
        if ((dimensionCode & 7) === 6 && p.rotation) emit(output, 51, -Number(p.rotation) * 180 / Math.PI);
        if (dimension.measurement != null && ![
            2,
            5
        ].includes(dimensionCode & 7)) emit(output, 42, dimension.measurement);
        const subtype = dimensionCode & 7;
        const subclass = [
            'AcDbAlignedDimension',
            'AcDbAlignedDimension',
            'AcDb2LineAngularDimension',
            'AcDbDiametricDimension',
            'AcDbRadialDimension',
            'AcDb3PointAngularDimension',
            'AcDbOrdinateDimension'
        ][subtype];
        if (subclass) emitSubclass(output, version, subclass);
        const codes = subtype === 3 || subtype === 4 ? [
            15
        ] : [
            13,
            14,
            15,
            16
        ];
        definitionPoints.slice(1, codes.length + 1).forEach((value, index)=>emitPoint(output, value, codes[index]));
        const alignedStart = p.definitionPoints[1], alignedEnd = p.definitionPoints[2];
        const dimensionRotation = subtype === 1 && alignedStart && alignedEnd ? Math.atan2(Number(alignedEnd[1]) - Number(alignedStart[1]), Number(alignedEnd[0]) - Number(alignedStart[0])) : Number(p.rotation ?? 0);
        if (dimensionRotation && [
            0,
            1
        ].includes(subtype)) emit(output, 50, dimensionRotation * 180 / Math.PI);
        if (subtype === 0) emitSubclass(output, version, 'AcDbRotatedDimension');
    } else if (entity.type === 'TOLERANCE') {
        if (VERSION_RANK[version] < VERSION_RANK['2000']) throw new KJValidationError('DXF TOLERANCE requires DXF 2000 or newer');
        emitSubclass(output, version, 'AcDbFcf');
        emit(output, 3, (p.styleId ? resources.dimensionStyleNames?.get(p.styleId) : undefined) ?? p.styleName ?? 'STANDARD');
        emitPoint(output, p.position);
        emit(output, 1, p.text ?? '');
        emitPoint(output, p.normal ?? [
            0,
            0,
            1
        ], 210);
        emitPoint(output, p.xAxisDirection ?? [
            1,
            0,
            0
        ], 11);
    } else if (entity.type === 'VIEWPORT') {
        if (p.unresolvedViewportReferences?.length) throw new KJValidationError('Cannot export VIEWPORT with unresolved source references');
        if (p.viewCenter?.[2]) throw new KJValidationError('VIEWPORT viewCenter must be a two-dimensional DCS point');
        emitSubclass(output, version, 'AcDbViewport');
        emitPoint(output, p.center);
        emit(output, 40, p.width);
        emit(output, 41, p.height);
        emit(output, 68, p.status ?? 1);
        emit(output, 69, resources.viewportIds?.get(entity.handle) ?? p.viewportId ?? 2);
        emit(output, 12, p.viewCenter[0]);
        emit(output, 22, p.viewCenter[1]);
        emitPoint(output, p.viewDirection ?? [
            0,
            0,
            1
        ], 16);
        emitPoint(output, p.viewTarget ?? [
            0,
            0,
            0
        ], 17);
        emit(output, 42, p.lensLength ?? 50);
        emit(output, 43, p.frontClipDistance ?? 0);
        emit(output, 44, p.backClipDistance ?? 0);
        emit(output, 45, p.viewHeight);
        emit(output, 51, (p.twistAngle ?? 0) * 180 / Math.PI);
        emit(output, 90, p.flags ?? 0);
        for (const id of p.frozenLayerIds ?? []){
            const layer = resources.objects?.get(id);
            if (!layer || layer.type !== 'LAYER' || layer.erased) throw new KJValidationError('VIEWPORT frozen layer reference is missing or is not a layer');
            emit(output, 331, layer.handle);
        }
        if (p.clippingBoundaryId) {
            const boundary = resources.objects?.get(p.clippingBoundaryId);
            if (!boundary || boundary.kind !== 'entity' || boundary.erased || boundary.ownerId !== entity.ownerId) throw new KJValidationError('VIEWPORT clipping boundary must reference an existing entity in the same space');
            validateViewportBoundary(boundary);
            emit(output, 340, boundary.handle);
        } else if (Number(p.flags ?? 0) & 65536) throw new KJValidationError('Nonrectangular VIEWPORT requires a clipping boundary');
        const canonical = new Set([
            5,
            6,
            8,
            48,
            60,
            62,
            67,
            330,
            370,
            410,
            420,
            100,
            10,
            20,
            30,
            40,
            41,
            68,
            69,
            12,
            22,
            32,
            16,
            26,
            36,
            17,
            27,
            37,
            42,
            43,
            44,
            45,
            51,
            90,
            331,
            340,
            210,
            220,
            230
        ]);
        let referenceGroup = false;
        for (const tag of p.rawTags ?? []){
            if (context.viewportMetadataHandles?.has(entity.handle)) {
                if (tag.code === 102) {
                    referenceGroup = tag.value !== '}';
                    continue;
                }
                if (referenceGroup) continue;
                if (tag.code === 348) {
                    emit(output, tag.code, tag.value);
                    continue;
                }
            }
            if (canonical.has(tag.code)) continue;
            if (tag.code === 102 || tag.code >= 1000 || (tag.code >= 320 && tag.code <= 369 || tag.code >= 390 && tag.code <= 399 || tag.code === 480 || tag.code === 481) && tag.value !== '0') throw new KJValidationError('Cannot safely export unsupported VIEWPORT raw reference or XDATA');
            emit(output, tag.code, tag.value);
        }
    }
    emitEntityExtrusion(output, p);
    const dimensionStyle = entity.type === 'DIMENSION' ? resources.dimensions?.get(entity.handle) : undefined;
    if (dimensionStyle && !dimensionStyle.preserveRaw) {
        emit(output, 1001, 'ACAD');
        emit(output, 1000, 'DSTYLE');
        emit(output, 1002, '{');
        emit(output, 1070, 140);
        emit(output, 1040, dimensionStyle.textHeight);
        for (const [code, value] of [
            [
                40,
                dimensionStyle.overallScale
            ],
            [
                41,
                dimensionStyle.arrowSize
            ],
            [
                42,
                dimensionStyle.extensionOffset
            ],
            [
                44,
                dimensionStyle.extensionBeyond
            ]
        ]){
            emit(output, 1070, code);
            emit(output, 1040, value);
        }
        emit(output, 1070, 144);
        emit(output, 1040, 1);
        emit(output, 1070, 78);
        emit(output, 1070, 8);
        if (VERSION_RANK[version] >= VERSION_RANK['2000']) {
            const angular = [
                2,
                5
            ].includes(nativeDimensionCode(p) & 7);
            emit(output, 1070, angular ? 179 : 271);
            emit(output, 1070, dimensionStyle.precision);
            if (angular) {
                emit(output, 1070, 275);
                emit(output, 1070, dimensionStyle.angularUnits ?? 0);
                emit(output, 1070, 79);
                emit(output, 1070, 2);
            }
            emit(output, 1070, 277);
            emit(output, 1070, 2);
            emit(output, 1070, 278);
            emit(output, 1070, 46);
        }
        emit(output, 1002, '}');
    }
    if (entity.type === 'DIMENSION' && p.dimensionAssociations != null) {
        const associations = normalizeDimensionAssociations(p.dimensionAssociations);
        const encoded = JSON.stringify(associations.map((association)=>{
            const source = resources.objects?.get(association.entityId);
            if (!source || source.kind !== 'entity' || source.erased || source.ownerId !== entity.ownerId) throw new KJValidationError(`DXF DIMENSION ${entity.handle} has an unavailable association source: ${association.entityId}`);
            return [
                association.definitionPointIndex,
                source.handle,
                association.feature,
                ...association.feature === 'vertex' ? [
                    association.vertexIndex
                ] : association.feature === 'curve' ? [
                    association.angle
                ] : []
            ];
        }));
        emit(output, 1001, 'KJDRAW');
        emit(output, 1000, 'DIMASSOC1');
        for(let offset = 0; offset < encoded.length; offset += 250)emit(output, 1000, encoded.slice(offset, offset + 250));
    }
}
function emitSingleLineText(output, p, version, resources) {
    emitSubclass(output, version, 'AcDbText');
    emitPoint(output, p.position);
    emit(output, 40, p.height);
    emit(output, 1, writeDxfText(p));
    if (p.styleId) emit(output, 7, resources.textStyleNames?.get(p.styleId) ?? 'STANDARD');
    if (p.rotation) emit(output, 50, p.rotation * 180 / Math.PI);
    if (p.widthFactor != null) emit(output, 41, p.widthFactor);
    if (p.obliqueAngle) emit(output, 51, p.obliqueAngle * 180 / Math.PI);
    if (p.generationFlags) emit(output, 71, p.generationFlags);
    if (p.horizontalAlignment) emit(output, 72, p.horizontalAlignment);
    if (p.alignmentPoint) emitPoint(output, p.alignmentPoint, 11);
}
function isDxfVersion(value) {
    return VERSIONS.includes(value);
}
function attributeExtraApplications(input, alignmentPoint, inactiveAlignment = false) {
    if (!Array.isArray(input) || input.length > 4096) throw new KJValidationError('Invalid opaque attribute subclass tags');
    const names = [];
    const applicationKeys = new Set();
    let inXdata = false;
    let seenAlignmentPoint = false;
    for(let index = 0; index < input.length; index++){
        const tag = input[index];
        if (!tag || typeof tag.value !== 'string' || /[\r\n\0]/.test(tag.value)) throw new KJValidationError('Invalid opaque attribute subclass tags');
        if (!inXdata && [
            71,
            72
        ].includes(tag.code) && /^\s*[+-]?\d+\s*$/.test(tag.value)) continue;
        if (!inXdata && tag.code === 11 && !seenAlignmentPoint) {
            const pointTags = input.slice(index, index + 3);
            const coordinatesValid = pointTags.length === 3 && pointTags.every((entry, axis)=>entry?.code === [
                    11,
                    21,
                    31
                ][axis] && typeof entry.value === 'string' && /^[ \t]*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[ \t]*$/.test(entry.value) && Number.isFinite(Number(entry.value)));
            const canonicalMatch = Array.isArray(alignmentPoint) && alignmentPoint.length === 3 && pointTags.every((entry, axis)=>typeof alignmentPoint[axis] === 'number' && Number.isFinite(alignmentPoint[axis]) && Number(entry?.value) === alignmentPoint[axis]);
            const inactiveZeroXY = alignmentPoint == null && inactiveAlignment && pointTags.slice(0, 2).every((entry)=>Number(entry?.value) === 0);
            const valid = coordinatesValid && (canonicalMatch || inactiveZeroXY);
            if (valid) {
                seenAlignmentPoint = true;
                index += 2;
                continue;
            }
        }
        if (tag.code === 1001 && tag.value.trim() && tag.value.length <= 255) {
            const key = normalizeName(tag.value);
            if (applicationKeys.has(key)) throw new KJValidationError('Unsupported attribute subclass metadata cannot be exported without loss: duplicate APPID segment');
            applicationKeys.add(key);
            inXdata = true;
            names.push(tag.value);
            continue;
        }
        if (inXdata && tag.code === 1000 && /^[\x20-\x7e]{1,255}$/.test(tag.value) && !/\\U\+[0-9a-f]{4}/i.test(tag.value)) continue;
        if (inXdata && [
            1070,
            1071
        ].includes(tag.code) && /^\s*[+-]?\d+\s*$/.test(tag.value)) {
            const value = Number(tag.value), limit = tag.code === 1070 ? 32768 : 2147483648;
            if (Number.isSafeInteger(value) && value >= -limit && value < limit) continue;
        }
        if (inXdata && tag.code === 1005 && tag.value === '0') continue;
        throw new KJValidationError('Unsupported attribute subclass metadata cannot be exported without loss');
    }
    return names;
}
function writeDXF(document, options = {}) {
    if (!(document instanceof KJDocument)) throw new KJValidationError('DXF writer requires a KJDocument');
    if (options.dxfSourceEdits === 'coordinates' || options.dxfMissingReferences === 'preserve') {
        return writeRecoveryCopy(document, options.version, options.dxfMissingReferences === 'preserve');
    }
    const state = document.toJSON({
        includeRevisions: false
    });
    const sourceVersion = state.header.sourceVersion;
    const viewportMetadata = prepareViewportMetadata(state);
    const preserveProxyVersion = (document.listEntities({
        type: 'PROXY_ENTITY'
    }).length > 0 || viewportMetadata !== null) && isDxfVersion(sourceVersion);
    const versionText = String(options.version ?? (preserveProxyVersion ? sourceVersion : '2018')).toUpperCase();
    if (!isDxfVersion(versionText)) throw new KJValidationError(`Unsupported ASCII DXF version: ${versionText}`);
    const version = versionText;
    if (viewportMetadata && (!isDxfVersion(viewportMetadata.sourceVersion) || ACADVER[viewportMetadata.sourceVersion] !== ACADVER[version])) throw new KJValidationError('DXF viewport metadata: can only be preserved at its known source DXF format code');
    if (viewportMetadata?.records.some((record)=>record.type === 'DIMASSOC') && VERSION_RANK[version] < VERSION_RANK['2000']) throw new KJValidationError('DXF dimension association metadata requires an OBJECTS-capable supported source version');
    const output = [];
    const layers = documentTableRecords(document, 'layers').map(dxfNamedRecord);
    const layerNames = new Map(layers.map((layer)=>[
            layer.id,
            layer.name
        ]));
    if (Object.values(state.objects).some((record)=>!record.erased && record.kind === 'custom' && record.type === 'DESIGN_RELATIONS') && options.designRelations !== 'flatten') {
        throw new KJValidationError('DXF cannot preserve KJDraw design relations; save KJD/KJP, or explicitly use designRelations: "flatten" to export editable geometry without parameter relations');
    }
    if (Object.values(state.objects).some((record)=>!record.erased && record.kind === 'custom' && record.type === 'AI_TASK') && options.aiTasks !== 'omit') {
        throw new KJValidationError('DXF cannot preserve KJDraw AI tasks; save KJD/KJP, or explicitly use aiTasks: "omit" to export geometry without task state');
    }
    const layouts = state.spaces.layoutIds.map((id)=>state.objects[id]).filter((layout)=>!layout.erased);
    const layoutHandles = new Map(layouts.map((layout)=>[
            String(layout.payload.blockRecordId),
            layout.handle
        ]));
    const objects = new Map(Object.values(state.objects).map((record)=>[
            record.id,
            record
        ]));
    const sourceEntityIds = new Map();
    for (const record of objects.values())if (record.kind === 'entity' && !record.erased) {
        const handle = String(record.source?.originalHandle ?? record.handle).toUpperCase();
        sourceEntityIds.set(handle, sourceEntityIds.has(handle) ? '' : record.id);
    }
    const context = {
        version,
        allocateHandle: createHandleAllocator([
            ...Object.values(state.objects).map((record)=>record.handle),
            ...viewportMetadata?.records.map((record)=>record.tags.find((tag)=>tag.code === 5).value) ?? [],
            ...viewportMetadata?.linkedVertices?.map((link)=>link.tags[0].value) ?? []
        ]),
        linetypeNames: new Map(documentTableRecords(document, 'linetypes').map((record)=>[
                record.id,
                String(record.name)
            ])),
        objects,
        sourceEntityIds
    };
    if (viewportMetadata?.linkedVertices) {
        context.linkedVertices = new Map(viewportMetadata.linkedVertices.map((link)=>[
                state.objects[link.id].handle + '/' + link.index,
                link.tags
            ]));
    }
    const reactorGroups = new Map();
    const metadataRootHandle = viewportMetadata ? context.allocateHandle() : null;
    const metadataReferences = viewportMetadata ? viewportMetadataReferenceMap(state, viewportMetadata, metadataRootHandle) : new Map();
    const metadataReactorHandles = new Map(viewportMetadata?.records.map((record)=>{
        const handle = String(record.tags.find((tag)=>tag.code === 5)?.value ?? '').toUpperCase();
        return [
            handle,
            metadataReferences.get(handle) ?? handle
        ];
    }) ?? []);
    if (viewportMetadata?.rootHandle) metadataReactorHandles.set(viewportMetadata.rootHandle, metadataRootHandle);
    const groupRoot = state.opaquePayloads[DXF_GROUPS_KEY] != null ? metadataRootHandle ?? context.allocateHandle() : null;
    const groupObjects = prepareDxfGroups(state, context.allocateHandle, metadataReactorHandles, VERSION_RANK[version] >= VERSION_RANK['2000'], groupRoot);
    if (groupObjects && viewportMetadata?.rootEntries.some((entry)=>entry.name.toUpperCase() === 'ACAD_GROUP')) throw new KJValidationError('Duplicate ACAD_GROUP dictionary');
    const reactorObjectIds = new Set([
        ...document.listEntities().map((entity)=>entity.id),
        ...[
            'layers',
            'linetypes',
            'textStyles',
            'dimensionStyles',
            'ucs',
            'views',
            'blockRecords'
        ].flatMap((name)=>documentTableRecords(document, name).map((record)=>record.id)),
        ...VERSION_RANK[version] >= VERSION_RANK['2000'] ? layouts.map((layout)=>layout.id) : []
    ]);
    for (const entity of document.listEntities()){
        const payload = dxfPayload(entity);
        if (payload.unresolvedDxfReactorHandles?.length) throw new KJValidationError('DXF entity has unresolved reactor references; export stopped to prevent data loss');
        if (payload.dxfReactorIds !== undefined || payload.dxfReactorReferences !== undefined) {
            if (!Array.isArray(payload.dxfReactorIds) || payload.dxfReactorIds.length > 4096 || payload.dxfReactorIds.some((id)=>typeof id !== 'string' || !id)) throw new KJValidationError('Invalid DXF entity reactor references');
            const references = payload.dxfReactorReferences ?? payload.dxfReactorIds.map((id)=>({
                    id
                }));
            if (!Array.isArray(references) || references.length > 4096 || references.some((reference)=>!reference || typeof reference !== 'object' || Object.keys(reference).length !== 1 || !('id' in reference && typeof reference.id === 'string' && reference.id || 'metadataHandle' in reference && typeof reference.metadataHandle === 'string' && /^[0-9A-F]+$/.test(reference.metadataHandle)))) throw new KJValidationError('Invalid DXF entity reactor reference graph');
            if (canonicalStringify(references.flatMap((reference)=>'id' in reference ? [
                    reference.id
                ] : [])) !== canonicalStringify(payload.dxfReactorIds)) throw new KJValidationError('DXF entity reactor reference graph is inconsistent');
            if (!references.length) continue;
            if (!isSubclassDXF(version)) throw new KJValidationError('DXF R12 cannot preserve entity reactor references');
            reactorGroups.set(entity.handle, [
                {
                    code: 102,
                    value: '{ACAD_REACTORS'
                },
                ...references.map((reference)=>{
                    if ('metadataHandle' in reference) {
                        const handle = metadataReactorHandles.get(reference.metadataHandle);
                        if (!handle) throw new KJValidationError('DXF entity reactor metadata target is unavailable');
                        return {
                            code: 330,
                            value: handle
                        };
                    }
                    const target = objects.get(reference.id);
                    if (!target || target.erased || !reactorObjectIds.has(reference.id)) throw new KJValidationError('DXF entity reactor requires a live exported DXF object');
                    return {
                        code: 330,
                        value: target.handle
                    };
                }),
                {
                    code: 102,
                    value: '}'
                }
            ]);
        }
    }
    if (viewportMetadata) {
        const sources = new Map(viewportMetadata.entityReferences.map((ref)=>[
                ref.handle,
                state.objects[ref.id]
            ]));
        for (const record of viewportMetadata.records){
            if (record.type !== 'DICTIONARY') continue;
            const owner = sources.get(recordOwner({
                type: record.type,
                tags: [
                    ...record.tags
                ]
            }));
            if (!owner || ![
                'DIMENSION',
                'LEADER'
            ].includes(owner.type)) continue;
            const dictionary = record.tags.find((tag)=>tag.code === 5).value;
            const groups = reactorGroups.get(owner.handle) ?? [];
            if (groups.some((t)=>t.code === 360)) throw new KJValidationError('Conflicting DXF annotation dictionaries');
            groups.push({
                code: 102,
                value: '{ACAD_XDICTIONARY'
            }, {
                code: 360,
                value: dictionary
            }, {
                code: 102,
                value: '}'
            });
            reactorGroups.set(owner.handle, groups);
        }
    }
    context.reactorGroups = reactorGroups;
    const hatchReferences = new Map(metadataReactorHandles);
    for (const [handle, id] of sourceEntityIds){
        const target = objects.get(id);
        if (target && reactorObjectIds.has(id)) hatchReferences.set(handle, target.handle);
    }
    const hatchDictionaries = new Map(viewportMetadata?.records.filter((record)=>record.type === 'DICTIONARY').map((record)=>{
        const handle = String(record.tags.find((tag)=>tag.code === 5)?.value ?? '').toUpperCase();
        const owner = recordOwner({
            type: record.type,
            tags: [
                ...record.tags
            ]
        });
        return [
            handle,
            {
                handle: metadataReferences.get(handle) ?? handle,
                owner: metadataReferences.get(owner) ?? owner
            }
        ];
    }) ?? []);
    context.hatchMetadata = new Map(document.listEntities({
        type: 'HATCH'
    }).map((entity)=>[
            entity.handle,
            hatchSourceMetadata(dxfEntity(entity), hatchReferences, hatchDictionaries, version)
        ]));
    if (viewportMetadata) {
        if (VERSION_RANK[version] < VERSION_RANK['2000']) throw new KJValidationError('DXF viewport metadata: requires DXF 2000 or newer');
        const groups = new Map();
        for (const viewport of viewportMetadata.viewports){
            const entity = state.objects[viewport.id], tags = [];
            let grouped = false;
            for (const tag of entity.payload.rawTags){
                if (tag.code === 102) {
                    tags.push(tag);
                    grouped = tag.value !== '}';
                } else if (grouped) {
                    if (!isViewportMetadataReference(tag.code)) throw new KJValidationError('Unsupported viewport reference group field');
                    tags.push({
                        ...tag,
                        value: metadataReferences.get(tag.value.toUpperCase()) ?? tag.value
                    });
                }
            }
            groups.set(entity.handle, tags);
        }
        context.viewportGroups = groups;
        context.viewportMetadataHandles = new Set(groups.keys());
    }
    const tableHandles = new Map([
        'LTYPE',
        'STYLE',
        'DIMSTYLE',
        'UCS',
        'VIEW',
        'LAYER',
        'BLOCK_RECORD',
        'APPID'
    ].map((name)=>[
            name,
            context.allocateHandle()
        ]));
    const sourceBlocks = documentTableRecords(document, 'blockRecords').map(dxfNamedRecord);
    const linetypes = documentTableRecords(document, 'linetypes').map(dxfNamedRecord);
    const textStyles = documentTableRecords(document, 'textStyles').map(dxfNamedRecord);
    const dimensionStyles = documentTableRecords(document, 'dimensionStyles').map(dxfNamedRecord);
    const ucsRecords = documentTableRecords(document, 'ucs').map(dxfNamedRecord);
    const views = documentTableRecords(document, 'views').map(dxfNamedRecord);
    const allEntities = document.listEntities().map(dxfEntity);
    const hasDimensionAssociations = allEntities.some((entity)=>entity.type === 'DIMENSION' && entity.payload?.dimensionAssociations != null);
    const viewportIds = new Map(), usedViewportIds = new Map();
    for (const entity of allEntities.filter((entity)=>entity.type === 'VIEWPORT')){
        const owner = String(entity.ownerId), used = usedViewportIds.get(owner) ?? new Set();
        usedViewportIds.set(owner, used);
        const id = entity.payload?.viewportId;
        if (id !== undefined) {
            if (id > 0 && used.has(id)) throw new KJValidationError('Conflicting explicit VIEWPORT IDs in the same space');
            if (id > 0) used.add(id);
            viewportIds.set(entity.handle, id);
        }
    }
    for (const entity of allEntities.filter((entity)=>entity.type === 'VIEWPORT' && !viewportIds.has(entity.handle))){
        const used = usedViewportIds.get(String(entity.ownerId));
        let id = 2;
        while(used.has(id))id += 1;
        if (id > 32767) throw new KJValidationError('VIEWPORT ID space exhausted');
        used.add(id);
        viewportIds.set(entity.handle, id);
    }
    const dimensionExports = buildDimensionExportBlocks(document, allEntities, sourceBlocks, dimensionStyles, context);
    const syntheticBlocks = new Map(dimensionExports.blocks.map((block)=>[
            block.record.id,
            block
        ]));
    const blocks = [
        ...sourceBlocks,
        ...dimensionExports.blocks.map((block)=>block.record)
    ];
    const blockNames = new Map(blocks.map((block)=>[
            block.id,
            block.name
        ]));
    const resources = {
        arcAngles: planArcExports(allEntities),
        objects,
        textStyleNames: new Map(textStyles.map((record)=>[
                record.id,
                record.name
            ])),
        dimensionStyleNames: new Map(dimensionStyles.map((record)=>[
                record.id,
                record.name
            ])),
        dimensions: dimensionExports.dimensions,
        viewportIds
    };
    const linetypeNames = new Map(linetypes.map((record)=>[
            record.id,
            record.name
        ]));
    const emitSpaceEntity = (sourceEntity, ownerHandle, space)=>{
        if (sourceEntity.type === 'ATTRIB' && sourceEntity.payload.parentInsertId) return;
        const entity = dxfEntity(sourceEntity), layerName = layerNames.get(entity.payload?.layerId ?? '') ?? '0';
        emitEntity(output, entity, layerName, ownerHandle, context, blockNames, space, resources);
        if (sourceEntity.type !== 'INSERT') return;
        const attributeIds = sourceEntity.payload.attributeIds;
        const endId = sourceEntity.payload.sequenceEndId;
        if (!endId && (!Array.isArray(attributeIds) || !attributeIds.length)) return;
        if (!Array.isArray(attributeIds) || typeof endId !== 'string') throw new KJValidationError('DXF INSERT has an incomplete attribute sequence');
        for (const id of attributeIds){
            const attribute = state.objects[String(id)];
            if (!attribute || attribute.type !== 'ATTRIB' || attribute.payload.parentInsertId !== sourceEntity.id || attribute.ownerId !== sourceEntity.ownerId) throw new KJValidationError('DXF INSERT has an invalid attached attribute');
            if (attribute.erased) continue;
            emitEntity(output, dxfEntity(attribute), layerNames.get(attribute.payload.layerId ?? '') ?? '0', sourceEntity.handle, context, blockNames, space, resources);
        }
        const end = state.objects[endId];
        if (!end || end.erased || end.type !== 'SEQEND' || end.ownerId !== sourceEntity.id || ![
            'insert',
            'space'
        ].includes(String(end.payload.dxfOwnerMode))) throw new KJValidationError('DXF INSERT has an invalid SEQEND');
        emitEntityHeader(output, 'SEQEND', end.handle, layerNames.get(end.payload.layerId ?? '') ?? layerName, end.payload.dxfOwnerMode === 'space' ? ownerHandle : sourceEntity.handle, space, version);
    };
    for (const entity of allEntities){
        const minimum = MIN_ENTITY_VERSION[entity.type];
        if (minimum && VERSION_RANK[version] < VERSION_RANK[minimum]) throw new KJValidationError(`DXF ${version} cannot represent ${entity.type} without data loss; minimum target is ${minimum}`);
        const sourceVersion = state.header.sourceVersion;
        const sourceCode = isDxfVersion(sourceVersion) ? ACADVER[sourceVersion] : undefined;
        if (entity.type === 'PROXY_ENTITY' && sourceVersion !== 'UNKNOWN' && sourceCode !== ACADVER[version]) throw new KJValidationError(`Opaque ${entity.payload?.originalType ?? 'DXF'} data can only be preserved at its source format code ${sourceCode ?? sourceVersion}`);
    }
    if (VERSION_RANK[version] < VERSION_RANK['2000'] && state.spaces.paperSpaceIds.length > 1) throw new KJValidationError(`DXF ${version} cannot preserve multiple named paper spaces without layout metadata`);
    if (VERSION_RANK[version] < VERSION_RANK['2000'] && layouts.some((layout)=>layout.payload.dxfPlotSettings && Object.keys(layout.payload.dxfPlotSettings).length)) throw new KJValidationError(`DXF ${version} cannot preserve layout plot settings; minimum target is 2000`);
    emit(output, 0, 'SECTION');
    emit(output, 2, 'HEADER');
    emit(output, 9, '$ACADVER');
    emit(output, 1, ACADVER[version]);
    emit(output, 9, '$DWGCODEPAGE');
    emit(output, 3, 'UTF-8');
    emit(output, 9, '$HANDSEED');
    emit(output, 5, '0');
    const handleSeedValueIndex = output.length - 1;
    const linetypeScale = Number(state.header.systemVariables.LTSCALE ?? 1);
    if (!Number.isFinite(linetypeScale) || linetypeScale <= 0) throw new KJValidationError('Cannot export invalid LTSCALE');
    emit(output, 9, '$LTSCALE');
    emit(output, 40, linetypeScale);
    const pointDisplayMode = Number(state.header.systemVariables.PDMODE ?? 0);
    if (!Number.isInteger(pointDisplayMode) || pointDisplayMode < 0 || pointDisplayMode > 100 || (pointDisplayMode & 31) > 4 || ![
        0,
        32,
        64,
        96
    ].includes(pointDisplayMode & ~31)) throw new KJValidationError('Cannot export invalid PDMODE');
    emit(output, 9, '$PDMODE');
    emit(output, 70, pointDisplayMode);
    const pointDisplaySize = Number(state.header.systemVariables.PDSIZE ?? 0);
    if (!Number.isFinite(pointDisplaySize) || pointDisplaySize < -100 || pointDisplaySize > 1_000_000) throw new KJValidationError('Cannot export invalid PDSIZE');
    emit(output, 9, '$PDSIZE');
    emit(output, 40, pointDisplaySize);
    const currentTextStyleId = state.tables.textStyles.currentId;
    const currentTextStyle = currentTextStyleId ? state.objects[currentTextStyleId] : undefined;
    if (!currentTextStyle || !state.tables.textStyles.recordIds.includes(currentTextStyle.id)) throw new KJValidationError('Cannot export an unresolved current text style');
    emit(output, 9, '$TEXTSTYLE');
    emit(output, 7, currentTextStyle.name ?? 'STANDARD');
    if (VERSION_RANK[version] >= VERSION_RANK['2000']) {
        emit(output, 9, '$INSUNITS');
        emit(output, 70, dxfUnitCode(state.header.units));
        if (![
            'metric',
            'imperial',
            'english'
        ].includes(state.header.measurement)) throw new KJValidationError('Cannot export unrecognized DXF measurement system');
        emit(output, 9, '$MEASUREMENT');
        emit(output, 70, state.header.measurement === 'metric' ? 1 : 0);
    }
    emit(output, 0, 'ENDSEC');
    const alignedContexts = viewportMetadata?.records.filter((record)=>record.type === DXF_ALIGNED_CONTEXT) ?? [];
    if (alignedContexts.length) {
        emit(output, 0, 'SECTION');
        emit(output, 2, 'CLASSES');
        emit(output, 0, 'CLASS');
        emit(output, 1, DXF_ALIGNED_CONTEXT);
        emit(output, 2, 'AcDbAlignedDimensionObjectContextData');
        emit(output, 3, 'ObjectDBX Classes');
        emit(output, 90, 1153);
        emit(output, 91, alignedContexts.length);
        emit(output, 280, 0);
        emit(output, 281, 0);
        emit(output, 0, 'ENDSEC');
    }
    emit(output, 0, 'SECTION');
    emit(output, 2, 'TABLES');
    emitLinetypeTable(output, linetypes, context, tableHandles.get('LTYPE'));
    emitTextStyleTable(output, textStyles, context, tableHandles.get('STYLE'));
    emitDimensionStyleTable(output, dimensionStyles, context, tableHandles.get('DIMSTYLE'));
    const applicationNames = [
        ...viewportMetadata?.records.flatMap((record)=>record.tags.filter((tag)=>tag.code === 1001).map((tag)=>tag.value)) ?? [],
        ...dimensionExports.dimensions.size ? [
            'ACAD'
        ] : [],
        ...hasDimensionAssociations ? [
            'KJDRAW'
        ] : [],
        ...[
            ...context.hatchMetadata.values()
        ].flatMap((metadata)=>metadata.applications),
        ...allEntities.flatMap((entity)=>entity.payload?.dxfAttributeExtraTags == null ? [] : attributeExtraApplications(entity.payload.dxfAttributeExtraTags, entity.payload.alignmentPoint, (entity.payload.horizontalAlignment ?? 0) === 0 && (entity.payload.verticalAlignment ?? 0) === 0))
    ];
    const applications = new Map();
    for (const name of applicationNames){
        const key = normalizeName(name), previous = applications.get(key);
        if (previous !== undefined && previous !== name) throw new KJValidationError('Unsupported attribute subclass metadata cannot be exported without loss: conflicting APPID spelling');
        applications.set(key, name);
    }
    const applicationRecords = [
        ...applications.values()
    ].map((name)=>({
            id: `dxf-appid-${name}`,
            type: 'APPID',
            name,
            handle: context.allocateHandle(),
            payload: {}
        }));
    if (applicationRecords.length) emitTable(output, 'APPID', applicationRecords, context, tableHandles.get('APPID'), (record, ownerHandle, version)=>{
        emitSymbolTableRecordHeader(output, 'APPID', record, ownerHandle, version, 'AcDbRegAppTableRecord');
        emit(output, 2, record.name);
        emit(output, 70, 0);
    });
    emitUcsTable(output, ucsRecords, context, tableHandles.get('UCS'));
    emitViewTable(output, views, context, tableHandles.get('VIEW'));
    emitTable(output, 'LAYER', layers, context, tableHandles.get('LAYER'), (layer, ownerHandle, tableVersion)=>{
        const payload = layer.payload ?? {};
        const flags = (payload.frozen ? 1 : 0) | (payload.locked ? 4 : 0);
        const color = Math.abs(Number(payload.color ?? 7));
        emitSymbolTableRecordHeader(output, 'LAYER', layer, ownerHandle, tableVersion, 'AcDbLayerTableRecord');
        emit(output, 2, layer.name);
        emit(output, 70, flags);
        emit(output, 62, payload.visible === false ? -color : color);
        emit(output, 6, (payload.linetypeId ? linetypeNames.get(payload.linetypeId) : undefined) ?? payload.linetypeName ?? 'CONTINUOUS');
        if (version !== 'R12') {
            emit(output, 290, payload.plottable === false ? 0 : 1);
            emit(output, 370, payload.lineweight ?? -1);
        }
    });
    if (isSubclassDXF(version)) emitBlockRecordTable(output, blocks, context, tableHandles.get('BLOCK_RECORD'), VERSION_RANK[version] >= VERSION_RANK['2000'] ? layoutHandles : new Map());
    emit(output, 0, 'ENDSEC');
    emit(output, 0, 'SECTION');
    emit(output, 2, 'BLOCKS');
    for (const block of blocks){
        emitEntityHeader(output, 'BLOCK', context.allocateHandle(), '0', block.handle, null, version);
        emitSubclass(output, version, 'AcDbBlockBegin');
        emit(output, 2, block.name);
        emit(output, 70, block.payload?.dxfFlags ?? 0);
        emitPoint(output, block.payload?.basePoint ?? [
            0,
            0,
            0
        ]);
        emit(output, 3, block.name);
        emit(output, 1, '');
        const synthetic = syntheticBlocks.get(block.id);
        if (synthetic) {
            for (const entity of synthetic.entities)emitEntity(output, entity, '0', block.handle, context, blockNames, null, resources);
        } else if (!block.payload?.isSpace || state.spaces.paperSpaceIds.includes(block.id) && block.id !== state.spaces.paperSpaceIds[0]) {
            const layout = layouts.find((layout)=>layout.payload.blockRecordId === block.id);
            const space = layout ? {
                paper: true,
                layoutName: String(layout.name)
            } : null;
            for (const sourceEntity of document.listEntities({
                ownerId: block.id
            })){
                emitSpaceEntity(sourceEntity, block.handle, space);
            }
        }
        emitEntityHeader(output, 'ENDBLK', context.allocateHandle(), '0', block.handle, null, version);
        emitSubclass(output, version, 'AcDbBlockEnd');
    }
    emit(output, 0, 'ENDSEC');
    emit(output, 0, 'SECTION');
    emit(output, 2, 'ENTITIES');
    for (const sourceEntity of document.listEntities({
        ownerId: state.spaces.modelSpaceId
    })){
        const ownerHandle = state.objects[state.spaces.modelSpaceId]?.handle ?? null;
        emitSpaceEntity(sourceEntity, ownerHandle, null);
    }
    const layoutsByBlock = new Map(state.spaces.layoutIds.flatMap((id)=>{
        const layout = state.objects[id];
        const blockRecordId = layout?.payload?.blockRecordId;
        return layout && typeof blockRecordId === 'string' ? [
            [
                blockRecordId,
                String(layout.name ?? 'Layout1')
            ]
        ] : [];
    }));
    for (const paperSpaceId of state.spaces.paperSpaceIds){
        if (VERSION_RANK[version] >= VERSION_RANK['2000'] && paperSpaceId !== state.spaces.paperSpaceIds[0]) continue;
        const space = {
            paper: true,
            layoutName: layoutsByBlock.get(paperSpaceId) ?? 'Layout1'
        };
        for (const sourceEntity of document.listEntities({
            ownerId: paperSpaceId
        })){
            const ownerHandle = state.objects[paperSpaceId]?.handle ?? null;
            emitSpaceEntity(sourceEntity, ownerHandle, space);
        }
    }
    emit(output, 0, 'ENDSEC');
    if (VERSION_RANK[version] >= VERSION_RANK['2000']) {
        const rootHandle = groupRoot ?? metadataRootHandle ?? context.allocateHandle(), dictionaryHandle = context.allocateHandle();
        emit(output, 0, 'SECTION');
        emit(output, 2, 'OBJECTS');
        emit(output, 0, 'DICTIONARY');
        emit(output, 5, rootHandle);
        emit(output, 330, '0');
        emit(output, 100, 'AcDbDictionary');
        emit(output, 281, 1);
        emit(output, 3, 'ACAD_LAYOUT');
        emit(output, 350, dictionaryHandle);
        if (groupObjects) {
            emit(output, 3, 'ACAD_GROUP');
            emit(output, groupObjects.code, groupObjects.dictionary);
        }
        for (const entry of viewportMetadata?.rootEntries ?? []){
            emit(output, 3, entry.name);
            emit(output, entry.code, entry.handle);
        }
        emit(output, 0, 'DICTIONARY');
        emit(output, 5, dictionaryHandle);
        emit(output, 330, rootHandle);
        emit(output, 100, 'AcDbDictionary');
        emit(output, 280, 1);
        emit(output, 281, 1);
        for (const layout of layouts){
            emit(output, 3, layout.name);
            emit(output, 350, layout.handle);
        }
        for (const [index, layout] of layouts.entries()){
            emit(output, 0, 'LAYOUT');
            emit(output, 5, layout.handle);
            emit(output, 102, '{ACAD_REACTORS');
            emit(output, 330, dictionaryHandle);
            emit(output, 102, '}');
            emit(output, 330, dictionaryHandle);
            emit(output, 100, 'AcDbPlotSettings');
            if (layout.payload.dxfPlotSettings !== undefined) {
                validatePlotSettings(layout.payload.dxfPlotSettings);
                for (const [key, [code]] of Object.entries(PLOT_SETTING_FIELDS)){
                    const value = layout.payload.dxfPlotSettings[key];
                    if (value !== undefined) emit(output, code, value);
                }
            }
            emit(output, 100, 'AcDbLayout');
            emit(output, 1, layout.name);
            emit(output, 70, 1);
            emit(output, 71, layout.payload.tabOrder ?? index);
            const geometry = layout.payload.dxfLayoutGeometry;
            if (geometry !== undefined) validateDxfLayoutGeometry(geometry);
            if (geometry?.limits) {
                emit(output, 10, geometry.limits.minimum[0]);
                emit(output, 20, geometry.limits.minimum[1]);
                emit(output, 11, geometry.limits.maximum[0]);
                emit(output, 21, geometry.limits.maximum[1]);
            }
            emitPoint(output, [
                0,
                0,
                0
            ], 12);
            emitPoint(output, geometry?.extents?.minimum ?? [
                1e20,
                1e20,
                1e20
            ], 14);
            emitPoint(output, geometry?.extents?.maximum ?? [
                -1e20,
                -1e20,
                -1e20
            ], 15);
            emitPoint(output, [
                0,
                0,
                0
            ], 13);
            emitPoint(output, [
                1,
                0,
                0
            ], 16);
            emitPoint(output, [
                0,
                1,
                0
            ], 17);
            emit(output, 330, state.objects[String(layout.payload.blockRecordId)].handle);
        }
        for (const record of groupObjects?.records ?? []){
            emit(output, 0, record.type);
            for (const tag of record.tags)emit(output, tag.code, tag.value);
        }
        for (const record of viewportMetadata?.records ?? []){
            emit(output, 0, record.type);
            for (const tag of record.tags)emit(output, tag.code, isViewportMetadataReference(tag.code) ? metadataReferences.get(tag.value.toUpperCase()) ?? tag.value : tag.value);
        }
        emit(output, 0, 'ENDSEC');
    }
    emit(output, 0, 'EOF');
    output[handleSeedValueIndex] = context.allocateHandle();
    return `${output.join('\r\n')}\r\n`;
}
export function createDXFFileAdapter(options = {}) {
    return defineFileAdapter({
        id: options.id ?? 'kanjie.dxf.ascii',
        vendor: 'Kanjie',
        priority: Number(options.priority ?? 500),
        formats: {
            DXF: {
                read: PRODUCT_VERSIONS,
                write: PRODUCT_VERSIONS,
                notes: [
                    'ASCII DXF core subset with public corpus and bidirectional ezdxf 1.4.4 interoperability evidence',
                    'R12 is accepted only through the explicit legacy adapter path and is not in the KJDraw 1.0 support matrix'
                ]
            }
        },
        capabilities: {
            certification: 'cross-implementation-subset',
            encoding: 'ascii',
            legacyMigrationVersions: [
                'R12'
            ],
            entityRead: READ_TYPES,
            entityWrite: [
                ...WRITE_TYPES
            ],
            unknownEntities: 'proxy-raw-tags',
            blocks: 'definitions-and-nested-inserts',
            spaces: 'model-and-paper-ownership',
            tables: [
                'LAYER',
                'LTYPE',
                'STYLE',
                'DIMSTYLE',
                'UCS',
                'VIEW'
            ],
            limitations: [
                'binary DXF compatibility subset',
                'layout object metadata',
                'not Autodesk certified'
            ]
        },
        preservation: {
            handles: 'best-effort',
            ownership: 'model-and-paper-space',
            opaqueObjects: 'raw-entity-tags',
            resources: 'standard-table-records'
        },
        sniff: async (source, readOptions = {})=>{
            try {
                const prefix = typeof Blob !== 'undefined' && source instanceof Blob ? await source.slice(0, 16384).arrayBuffer() : undefined;
                const bytes = prefix ?? source;
                if ((bytes instanceof ArrayBuffer || bytes instanceof Uint8Array) && isBinaryDXF(bytes)) return true;
                const text = prefix ? new TextDecoder().decode(prefix) : await sourceText(source, readOptions);
                return /\bSECTION\b/.test(text.slice(0, 4096)) && /\bHEADER\b|\bENTITIES\b/.test(text.slice(0, 16384));
            } catch  {
                return false;
            }
        },
        read: async (source, readOptions = {})=>{
            const settings = readOptions;
            abortDXF(settings);
            const forced = settings.dxfWorker === true;
            const blob = typeof Blob !== 'undefined' && source instanceof Blob;
            if (forced || blob && source.size >= 1024 ** 2 && settings.dxfWorker !== false && typeof Worker !== 'undefined') {
                const limits = readLimits(settings);
                if (!blob && typeof source !== 'string' && !(source instanceof Uint8Array) && !(source instanceof ArrayBuffer)) throw new KJValidationError('DXF Worker requires a Blob, text or bytes');
                const file = blob ? source : new Blob([
                    source instanceof Uint8Array ? source.slice().buffer : source
                ]);
                assertSourceSize(file.size, limits);
                const document = await readDxfInWorker(file, limits, settings);
                if (document) {
                    if (settings.dxfSourceEdits === 'coordinates' || document.getOpaquePayload(missingLinksKey)) rememberRecoverySource(document, await sourceText(file, settings));
                    abortDXF(settings);
                    return document;
                }
            }
            return readDXF(source, settings);
        },
        write: writeDXF
    });
}
