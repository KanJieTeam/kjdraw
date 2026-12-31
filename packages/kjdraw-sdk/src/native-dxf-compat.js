// Generated from native-dxf-compat.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJValidationError } from './errors.js';
function fail(message) {
    throw new KJValidationError(message);
}
function handle(raw) {
    return /^[a-f0-9]{1,16}$/i.test(raw) ? raw.toUpperCase().replace(/^0+(?=.)/, '') : '';
}
function reference(code) {
    return code >= 320 && code <= 369 || code >= 390 && code <= 399 || code === 480 || code === 481 || code === 1005;
}
function* scan(source) {
    if (typeof source !== 'string') fail('Expected DXF text');
    const lines = /[^\r\n]*(?:\r\n?|\n|$)/gy;
    lines.lastIndex = source.charCodeAt(0) === 0xfeff ? 1 : 0;
    let section = '', opening = false, eof = false, line = 0;
    const sections = new Set();
    function next() {
        if (lines.lastIndex >= source.length) fail(`Missing DXF value at line ${line + 1}`);
        const raw = lines.exec(source)[0];
        line++;
        if (raw.includes('\0')) fail('Binary DXF is not supported');
        return raw.trim();
    }
    while(lines.lastIndex < source.length){
        const start = lines.lastIndex;
        const token = next();
        if (eof && !token) continue;
        if (!/^\+?\d+$/.test(token) || Number(token) > 1071) fail(`Invalid DXF group code at line ${line}`);
        const code = Number(token), value = next(), key = value.toUpperCase(), end = lines.lastIndex;
        if (code === 999) {
            if (section && !opening) yield {
                code,
                value,
                section,
                start,
                end
            };
            continue;
        }
        if (eof) fail('Unexpected record after DXF EOF');
        if (opening) {
            if (code !== 2 || !key || sections.has(key)) fail('Invalid or duplicate DXF section');
            sections.add(key);
            section = key;
            yield {
                code,
                value,
                start: end,
                end,
                section
            };
            opening = false;
            continue;
        }
        if (code === 0 && key === 'SECTION') {
            if (section) fail('Nested DXF sections');
            opening = true;
            continue;
        }
        if (code === 0 && key === 'EOF') {
            if (section) fail('Unclosed DXF section');
            eof = true;
            continue;
        }
        if (!section) fail('DXF record outside a section');
        yield {
            code,
            value,
            section,
            start,
            end
        };
        if (code === 0 && key === 'ENDSEC') section = '';
    }
    if (!eof || opening || section) fail('Incomplete DXF document');
}
function project(tags, out) {
    const type = tags[0]?.value.toUpperCase();
    if (type === 'SPATIAL_FILTER') {
        for (const tag of tags)out.push(tag);
    } else if (type === 'DICTIONARY') {
        const kept = [];
        let unknown = false, links = 0;
        for(let i = 0; i < tags.length; ++i){
            const tag = tags[i];
            if (tag.code === 3) {
                const link = tags[++i];
                if (!link || ![
                    350,
                    360
                ].includes(link.code) || !handle(link.value)) return;
                if ([
                    'ACAD_FILTER',
                    'SPATIAL'
                ].includes(tag.value.toUpperCase())) {
                    kept.push(tag, link);
                    links++;
                } else unknown = true;
            } else if ([
                0,
                5,
                330,
                100,
                280,
                281
            ].includes(tag.code)) kept.push(tag);
            else return;
        }
        if (!unknown || links) for (const tag of kept)out.push(tag);
    }
}
export async function locateNativeDxfObjects(source, options = {}) {
    const tags = [];
    let start = -1, end = -1, maxHandle = 0n, nextYield = 1024 * 1024;
    let record = [];
    options.signal?.throwIfAborted();
    for (const pair of scan(source)){
        if (pair.start >= nextYield) {
            nextYield = pair.start + 1024 * 1024;
            await new Promise((resolve)=>setTimeout(resolve, 0));
            options.signal?.throwIfAborted();
        }
        if (pair.section !== 'OBJECTS' || pair.code === 999) continue;
        if (start < 0) {
            start = pair.start;
            continue;
        }
        const { code, value } = pair;
        if (code === 0) {
            if (record.length) project(record, tags);
            record = [];
            if (value.toUpperCase() === 'ENDSEC') {
                end = pair.start;
                continue;
            }
        }
        if (options.reserveHandles && (code === 5 || code === 105 || reference(code))) {
            const id = handle(value);
            if (!id) fail('Invalid DXF OBJECTS handle');
            const n = BigInt('0x' + id);
            if (n > maxHandle) maxHandle = n;
        }
        if (options.projection && (code === 0 || record.length)) record.push({
            code,
            value
        });
    }
    return start < 0 ? null : {
        start,
        end,
        maxHandle,
        tags
    };
}
function fields(record, code) {
    return record.pairs.filter((pair)=>pair.code === code);
}
function single(record, code) {
    const rows = fields(record, code);
    return rows.length === 1 ? rows[0].value : '';
}
function planIndex(source) {
    const definitions = new Set(), layers = new Map();
    const styles = new Map(), dictionaries = new Map();
    const leaders = [], models = new Set(), textStyles = new Set();
    let dimensionStyle = false;
    let current;
    function finish(next) {
        if (!current) return;
        current.end = next;
        const name = single(current, 2).toUpperCase();
        const id = current.id = handle(single(current, 5));
        if (current.type === 'LAYER') {
            const flags = single(current, 70);
            const writable = !!name && !layers.has(name) && !name.includes('|') && /^\d+$/.test(flags) && Number(flags) <= 127 && (Number(flags) & 21) === 0;
            layers.set(name, writable);
        }
        if (!id || id === '0') return;
        switch(current.type){
            case 'STYLE':
                textStyles.add(id);
                break;
            case 'BLOCK_RECORD':
                if (name === '*MODEL_SPACE') models.add(id);
                break;
            case 'DICTIONARY':
                dictionaries.set(id, current);
                break;
            case 'MLEADERSTYLE':
                styles.set(id, current);
                break;
            case 'MLEADER':
            case 'MULTILEADER':
                leaders.push(current);
                break;
        }
    }
    for (const pair of scan(source)){
        if (pair.code === 0) {
            const type = pair.value.toUpperCase();
            finish(pair.start);
            dimensionStyle = pair.section === 'TABLES' && type === 'DIMSTYLE';
            const retain = pair.section === 'TABLES' && (type === 'LAYER' || type === 'BLOCK_RECORD' || type === 'STYLE') || pair.section === 'ENTITIES' && (type === 'MULTILEADER' || type === 'MLEADER') || pair.section === 'OBJECTS' && (type === 'MLEADERSTYLE' || type === 'DICTIONARY');
            current = retain ? {
                type,
                start: pair.start,
                end: pair.end,
                id: '',
                pairs: [],
                comments: []
            } : undefined;
            continue;
        }
        if (pair.section !== 'HEADER' && (pair.code === 5 && !dimensionStyle || pair.code === 105)) {
            const id = handle(pair.value);
            if (!id || definitions.has(id)) fail('Missing or duplicate DXF object identity');
            definitions.add(id);
        }
        if (current && pair.code === 999) current.comments.push({
            start: pair.start,
            end: pair.end
        });
        else if (current) current.pairs.push(pair);
    }
    return {
        styles,
        dictionaries,
        leaders,
        models,
        layers,
        textStyles
    };
}
function ownedChain(leader, dictionaries) {
    const refs = fields(leader, 360);
    const groups = fields(leader, 102);
    if (!refs.length && !groups.length) return [];
    if (groups.length !== 2 || refs.length !== 1 || groups[0].value.toUpperCase() !== '{ACAD_XDICTIONARY' || groups[1].value !== '}') return null;
    const bracket = leader.pairs.indexOf(groups[0]);
    if (leader.pairs[bracket + 1] !== refs[0] || leader.pairs[bracket + 2] !== groups[1]) return null;
    const chain = [];
    let parent = leader.id, id = handle(refs[0].value);
    for (const key of [
        'ACDBCONTEXTDATAMANAGER',
        'ACDB_ANNOTATIONSCALES',
        ''
    ]){
        const record = dictionaries.get(id);
        if (!record || chain.includes(record)) return null;
        const control = fields(record, 102), owners = fields(record, 330);
        if (!owners.length || owners.some((item)=>handle(item.value) !== parent)) return null;
        if (control.length) {
            if (control.length !== 2 || control[0].value.toUpperCase() !== '{ACAD_REACTORS' || control[1].value !== '}' || owners.length !== 2 || owners[0].start < control[0].end || owners[0].end > control[1].start || owners[1].start < control[1].end) return null;
        } else if (owners.length !== 1) return null;
        if (record.pairs.some((p)=>![
                5,
                100,
                102,
                330,
                280,
                281,
                3,
                350,
                360
            ].includes(p.code))) return null;
        chain.push(record);
        const links = record.pairs.filter((p)=>p.code === 350 || p.code === 360);
        if (!key) return links.length === 0 && !fields(record, 3).length ? chain : null;
        if (single(record, 3).toUpperCase() !== key || links.length !== 1 || record.pairs[record.pairs.indexOf(links[0]) - 1]?.code !== 3) return null;
        parent = id;
        id = handle(links[0].value);
    }
    return null;
}
function erasePlans(source) {
    const { styles, dictionaries, leaders, models, layers, textStyles } = planIndex(source);
    const plans = new Map(), targets = new Map();
    const blocked = new Set();
    if (models.size !== 1) return new Map();
    for (const leader of leaders){
        if (!models.has(handle(single(leader, 330))) || !layers.get(single(leader, 8).toUpperCase())) continue;
        if (leader.pairs.some((p)=>p.code === 67 && p.value !== '0' || p.code === 410 && p.value.toUpperCase() !== 'MODEL' || p.code >= 1000 || p.code === 105 || p.code >= 350 && p.code <= 369 && p.code !== 360)) continue;
        const refs = fields(leader, 340).map((p)=>handle(p.value));
        const styleIds = refs.filter((id)=>styles.has(id));
        if (styleIds.length !== 1 || refs.length > 2 || refs.some((id)=>!styles.has(id) && !textStyles.has(id))) continue;
        const style = styles.get(styleIds[0]);
        const children = ownedChain(leader, dictionaries);
        if (!children) continue;
        const plan = {
            records: [
                leader,
                ...children
            ],
            reactors: [],
            style
        };
        plans.set(leader.id, plan);
        for (const item of plan.records){
            const other = targets.get(item.id);
            if (other) {
                blocked.add(other);
                blocked.add(plan);
            }
            targets.set(item.id, plan);
        }
    }
    if (!plans.size) return new Map();
    let start = -1, reactor = false;
    const reactorStyles = new Set();
    for (const style of styles.values()){
        const groups = fields(style, 102);
        if (groups.length === 2 && groups[0].value.toUpperCase() === '{ACAD_REACTORS' && groups[1].value === '}') reactorStyles.add(style.start);
    }
    for (const pair of scan(source)){
        if (pair.code === 0) {
            start = pair.start;
            reactor = false;
        }
        if (pair.code === 102) reactor = pair.value.toUpperCase() === '{ACAD_REACTORS';
        if (!reference(pair.code)) continue;
        const target = handle(pair.value);
        if (!target) fail('Invalid DXF reference handle');
        const plan = targets.get(target);
        if (!plan) continue;
        if (plan.records.some((row)=>row.start === start)) continue;
        if (pair.code === 330 && reactor && start === plan.style.start && target === plan.records[0].id && reactorStyles.has(start) && !plan.reactors.length) {
            plan.reactors.push({
                start: pair.start,
                end: pair.end
            });
        } else blocked.add(plan);
    }
    const allowed = new Map();
    for (const [id, plan] of plans){
        if (blocked.has(plan)) continue;
        const ranges = [];
        for (const row of plan.records){
            let start = row.start;
            for (const comment of row.comments){
                if (start < comment.start) ranges.push({
                    start,
                    end: comment.start
                });
                start = comment.end;
            }
            if (start < row.end) ranges.push({
                start,
                end: row.end
            });
        }
        ranges.push(...plan.reactors);
        allowed.set(id, {
            ranges
        });
    }
    return allowed;
}
export function nativeMultiLeaderErasePlans(source) {
    try {
        return erasePlans(source);
    } catch (error) {
        if (error instanceof KJValidationError) return new Map();
        throw error;
    }
}
export function eraseNativeMultiLeaders(source, ids) {
    if (typeof ids === 'string') fail('Expected a collection of DXF leader handles');
    const requested = new Set();
    for (const raw of ids){
        const id = typeof raw === 'string' ? handle(raw) : '';
        if (!id || requested.has(id)) fail('Invalid or duplicate DXF leader handle');
        requested.add(id);
    }
    if (!requested.size) return source;
    const plans = erasePlans(source);
    const ranges = [];
    for (const id of requested){
        const plan = plans.get(id);
        if (!plan) fail('DXF multileader cannot be safely erased');
        ranges.push(...plan.ranges);
    }
    const chunks = [];
    let cursor = 0;
    for (const range of ranges.sort((a, b)=>a.start - b.start)){
        if (range.start < cursor) fail('Overlapping DXF deletion ranges');
        chunks.push(source.slice(cursor, range.start));
        cursor = range.end;
    }
    chunks.push(source.slice(cursor));
    return chunks.join('');
}
