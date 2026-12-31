// Generated from canvas-mtext.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJValidationError } from '../errors.js';
import { layoutCadMText, textFontFamily } from './text-layout.js';
function reject() {
    throw new KJValidationError('Unsupported or malformed canvas MTEXT control');
}
function numeric(value, min = 0.01, max = 100) {
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) reject();
    const n = Number(value);
    if (!(n >= min && n <= max)) reject();
    return n;
}
function localFont(value, family, approximations) {
    if (value.length > 512) reject();
    value = value.replace(/\\U\+([0-9a-f]{4})/gi, (_, hex)=>String.fromCharCode(parseInt(hex, 16)));
    const name = value.split('|', 1)[0];
    if (!/^[\p{L}\p{N} _-]+$/u.test(name) && /^[\p{L}\p{N} _\p{Pd}\p{Pc}·、。!！?？（）-]{1,80}$/u.test(name) && /\p{L}/u.test(name)) {
        approximations.add('local-font-fallback');
        value = 'sans-serif' + value.slice(name.length);
    }
    const match = /^([\p{L}\p{N} _-]{1,80})(?:(?:\|b([01])\|i([01]))?\|c(\d{1,3})(?:\|p(\d{1,3}))?)?$/u.exec(value);
    if (!match || !match[1].trim() || Number(match[4]) > 255 || Number(match[5]) > 255) reject();
    const fontStyle = (match[3] === '1' ? 'italic ' : '') + (match[2] === '1' ? 'bold ' : '');
    return {
        family: textFontFamily({
            fontFamily: match[1].trim()
        }, family),
        fontStyle
    };
}
function paragraphs(raw, family, height, spacing, approximations) {
    let current = {
        spans: [],
        indent: 0,
        spacing
    };
    const result = [
        current
    ], scopes = [];
    let style = {
        family,
        fontStyle: '',
        height,
        stretch: 1,
        tracking: 1,
        align: 0
    };
    let pending = '', runs = 0;
    const flush = ()=>{
        if (!pending) return;
        if (++runs > 4096) reject();
        current.spans.push({
            ...style,
            text: pending
        });
        pending = '';
    };
    for(let i = 0; i < raw.length; i++){
        const c = raw[i];
        if (c === '{' || c === '}') {
            flush();
            if (c === '{') {
                if (scopes.length >= 8) reject();
                scopes.push({
                    ...style
                });
            } else style = scopes.pop() ?? reject();
            continue;
        }
        if (c !== '\\' && c !== '\n' && c !== '\r') {
            pending += c;
            continue;
        }
        const control = c === '\\' ? raw[++i] : 'P';
        if (control === '\\' || control === '{' || control === '}') {
            pending += control;
            continue;
        }
        flush();
        if (control === 'L' || control === 'l') {
            style.underline = control === 'L';
            continue;
        }
        if (control === 'P') {
            if (c === '\r' && raw[i + 1] === '\n') i++;
            if (result.length >= 4096) reject();
            current = {
                ...current,
                spans: []
            };
            result.push(current);
            continue;
        }
        let end = raw.indexOf(';', i + 1);
        if (end < 0 && control === 'S' && /^[^{}\\^#\/\r\n]+\/[^{}\\^#\/\r\n]+$/.test(raw.slice(i + 1))) end = raw.length;
        if (end < 0) reject();
        const arg = raw.slice(i + 1, end);
        i = end;
        switch(control){
            case 'F':
            case 'f':
                Object.assign(style, localFont(arg, family, approximations));
                break;
            case 'A':
                if (!/^[012]$/.test(arg)) reject();
                style.align = Number(arg);
                break;
            case 'W':
                style.stretch = numeric(arg);
                break;
            case 'H':
                if (!arg.endsWith('x')) reject();
                style.height *= numeric(arg.slice(0, -1));
                if (!(style.height >= height * .001 && style.height <= height * 1000)) reject();
                break;
            case 'T':
                style.tracking = numeric(arg, .75, 4);
                break;
            case 'C':
                if (!/^\d{1,3}$/.test(arg) || Number(arg) > 256) reject();
                style.color = Number(arg);
                break;
            case 'p':
                {
                    let stops = 0;
                    for (const setting of arg.replace(/^x/, '').split(',')){
                        if (setting.startsWith('t') || stops && /^[+.\d-]/.test(setting)) {
                            if (raw.includes('\t') || ++stops > 32) reject();
                            const stop = setting.replace(/^t/, '');
                            if (stop !== 'z') numeric(stop, 0, 10000);
                            continue;
                        }
                        if (/^q[lcr]$/.test(setting)) current.column = 'lcr'.indexOf(setting[1]);
                        else if (setting === 'q*') delete current.column;
                        else if (setting.startsWith('sm')) current.spacing = spacing * numeric(setting.slice(2), .25, 4);
                        else if (setting.startsWith('l')) current.left = height * numeric(setting.slice(1), 0, 10000);
                        else if (setting.startsWith('i')) current.indent = height * numeric(setting.slice(1), -10000, 10000);
                        else reject();
                    }
                    break;
                }
            case 'S':
                {
                    const fraction = /^([^\\^#/\r\n]+)\/([^\\^#/\r\n]+)$/.exec(arg);
                    if (fraction) {
                        if (!fraction[1].trim() || !fraction[2].trim() || ++runs > 4096) reject();
                        current.spans.push({
                            ...style,
                            text: fraction[1],
                            lower: fraction[2],
                            fraction: true
                        });
                        break;
                    }
                    const stack = /^([^\\^#/\r\n]*)\^ ?([^\\^#/\r\n]*)$/.exec(arg);
                    if (!stack || !(stack[1] || stack[2]) || ++runs > 4096) reject();
                    current.spans.push({
                        ...style,
                        text: stack[1],
                        lower: stack[2]
                    });
                    break;
                }
            default:
                reject();
        }
    }
    flush();
    if (scopes.length) {
        if (scopes.length !== 1 || raw.length > 512 || !/^\{\\f[^;{}\\]+\|[^;{}\\]+;\\C\d{1,3};$/.test(raw)) reject();
        approximations.add('unterminated-local-font-scope');
    }
    return result;
}
export function layoutCanvasMText(payload, style = {}, measure) {
    const raw = String(payload.text ?? '');
    if (raw.length > 65536 || raw.includes('\0')) reject();
    if (!/\\[AWHCTpSFLl]|\\f[^;]*\|/.test(raw)) return layoutCadMText(payload, style, measure);
    const approximations = new Set();
    const frame = layoutCadMText({
        ...payload,
        text: ''
    }, style);
    const { family, height, matrix } = frame;
    const attachment = Number(payload.attachmentPoint ?? 1) - 1;
    const column = attachment % 3, band = Math.floor(attachment / 3);
    const limit = payload.width == null ? Infinity : frame.width;
    const metric = (text, span)=>{
        if (!text) return 0;
        const advance = measure ? measure(text, span.height, span.family, span.fontStyle) : [
            ...text
        ].reduce((sum, c)=>sum + (c.codePointAt(0) > 255 ? 1 : .6), 0) * span.height;
        const width = advance * span.stretch;
        if (!Number.isFinite(width) || width < 0) reject();
        return width;
    };
    const rows = [];
    for (const p of paragraphs(raw, family, height, frame.lineAdvance / height, approximations)){
        let boxes = [], width = 0, indent = (p.left ?? 0) + p.indent;
        const push = ()=>{
            if (rows.length >= 4096) reject();
            rows.push({
                boxes,
                width,
                height: boxes.reduce((h, box)=>Math.max(h, box.height), height),
                column: p.column ?? column,
                spacing: p.spacing,
                indent
            });
            boxes = [];
            width = 0;
            indent = p.left ?? 0;
        };
        for (const span of p.spans){
            if (span.lower !== undefined) {
                const w = Math.max(metric(span.text, span), metric(span.lower, span));
                if (boxes.length && width + w + indent > limit) push();
                boxes.push({
                    span,
                    width: w,
                    height: span.height * (span.fraction ? 2.5 : 2)
                });
                width += w;
                continue;
            }
            const w = metric(span.text, span);
            if (span.tracking === 1 && width + w + indent <= limit) {
                boxes.push({
                    span,
                    width: w,
                    height: span.height
                });
                width += w;
                continue;
            }
            let chunk;
            for (const char of span.text){
                const w = metric(char, span) * span.tracking;
                if (boxes.length && width + w + indent > limit) {
                    push();
                    chunk = undefined;
                    if (char === ' ') continue;
                }
                if (!chunk || span.tracking !== 1) {
                    chunk = {
                        span: {
                            ...span,
                            text: ''
                        },
                        width: 0,
                        height: span.height
                    };
                    boxes.push(chunk);
                }
                chunk.width += w;
                chunk.span.text += char;
                width += w;
            }
        }
        push();
    }
    const boxWidth = Number.isFinite(limit) ? limit : Math.max(0, ...rows.map((row)=>row.width + row.indent));
    const boxHeight = rows.reduce((sum, row, i)=>sum + row.height * (i === rows.length - 1 ? 1 : row.spacing), 0);
    const left = -column * boxWidth / 2, top = band * boxHeight / 2;
    let y = top, min = left, max = left + boxWidth;
    const lines = rows.map((row)=>{
        const start = left + row.indent + row.column * (boxWidth - row.width - row.indent) / 2;
        min = Math.min(min, start);
        max = Math.max(max, start + row.width);
        const runs = [];
        let cursor = start;
        for (const box of row.boxes){
            const span = box.span, offset = (row.height - box.height) * span.align / 2;
            const append = (text, dy)=>{
                if (!text) return;
                if (runs.length >= 65536) reject();
                const width = span.fraction ? metric(text, span) : box.width;
                const run = {
                    text,
                    family: span.family,
                    left: cursor + (box.width - width) / 2,
                    width,
                    format: span,
                    offset: offset + dy
                };
                if (span.fraction && dy > 0) run.bar = {
                    left: cursor,
                    width: box.width,
                    offset: offset + span.height * 1.25
                };
                else if (span.underline && span.lower == null) run.bar = {
                    left: cursor,
                    width: box.width,
                    offset: offset - span.height * .12
                };
                runs.push(run);
            };
            append(span.text, span.lower == null ? 0 : span.height * (span.fraction ? 1.5 : 1));
            if (span.lower != null) append(span.lower, 0);
            cursor += box.width;
        }
        const baseline = y - row.height;
        y -= row.height * row.spacing;
        return {
            runs,
            baseline,
            width: row.width,
            left: start,
            text: runs.map((run)=>run.text).join('')
        };
    });
    const map = (x, y)=>[
            matrix[0] * x + matrix[2] * y + matrix[4],
            matrix[1] * x + matrix[3] * y + matrix[5]
        ];
    const bottom = top - boxHeight;
    const corners = [
        map(min, bottom),
        map(max, bottom),
        map(max, top),
        map(min, top)
    ];
    if (!corners.flat().every(Number.isFinite)) reject();
    return {
        ...frame,
        text: raw,
        width: boxWidth,
        corners,
        lines,
        ...approximations.size ? {
            approximations: [
                ...approximations
            ]
        } : {}
    };
}
