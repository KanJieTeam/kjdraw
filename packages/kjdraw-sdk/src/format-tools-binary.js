// Generated from format-tools-binary.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJValidationError } from './errors.js';
const binarySignature = new TextEncoder().encode('AutoCAD Binary DXF\r\n\x1a\0');
const bytes = (value)=>value instanceof Uint8Array ? value : new Uint8Array(value);
const fail = (message)=>{
    throw new KJValidationError('Binary DXF: ' + message);
};
export function isBinaryDXF(source) {
    const view = bytes(source);
    return binarySignature.every((v, i)=>view[i] === v);
}
function kind(code) {
    const between = (a, b)=>code >= a && code <= b;
    if (between(310, 319) || code === 1004) return 'hex';
    if (between(290, 299)) return 'byte';
    if (between(60, 79) || between(170, 179) || between(270, 289) || between(370, 389) || between(400, 409) || between(1060, 1070)) return 'short';
    if (between(90, 99) || between(420, 429) || between(440, 459) || code === 1071) return 'int';
    if (between(160, 169)) return 'long';
    if (between(10, 59) || between(110, 149) || between(210, 239) || between(460, 469) || between(1010, 1059)) return 'real';
    if (code > 1071 || code < 0 || !Number.isInteger(code)) fail('bad group code');
    return 'text';
}
export function decodeBinaryDXF(source, limits = {}) {
    const data = bytes(source);
    if (!isBinaryDXF(data)) fail('missing signature');
    const maxBytes = limits.maxBytes ?? 64 * 1024 ** 2;
    if (data.length > maxBytes) fail('input exceeds byte limit');
    let position = binarySignature.length, count = 0, length = 0;
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const legacy = data[position + 1] !== 0 && data[position] !== 255;
    const take = (size)=>{
        const start = position;
        position += size;
        if (position > data.length) fail('truncated tag at byte ' + start);
        return start;
    };
    let decoder = new TextDecoder('utf-8', {
        fatal: true
    }), variable = '', version = 0;
    const parts = [];
    let chunk = '';
    while(position < data.length){
        if (++count > (limits.maxTags ?? 4_000_000)) fail('too many tags');
        const first = legacy ? view.getUint8(take(1)) : 255;
        const code = first === 255 ? view.getUint16(take(2), true) : first;
        let value;
        switch(kind(code)){
            case 'real':
                {
                    const number = view.getFloat64(take(8), true);
                    if (!Number.isFinite(number)) fail('non-finite coordinate');
                    value = String(number);
                    break;
                }
            case 'long':
                value = String(view.getBigInt64(take(8), true));
                break;
            case 'int':
                value = String(view.getInt32(take(4), true));
                break;
            case 'short':
                value = String(view.getInt16(take(2), true));
                break;
            case 'byte':
                value = String(view.getUint8(take(1)));
                break;
            case 'hex':
                {
                    const size = view.getUint8(take(1)), offset = take(size);
                    value = Array.from(data.subarray(offset, offset + size), (n)=>n.toString(16).padStart(2, '0')).join('').toUpperCase();
                    break;
                }
            default:
                {
                    const end = data.indexOf(0, position);
                    if (end < 0) fail('unterminated string');
                    value = decoder.decode(data.subarray(position, end));
                    if (version && version < 1021) value = value.replace(/\\U\+([\da-f]{4})/gi, (escape, hex)=>{
                        const n = parseInt(hex, 16);
                        return n >= 32 ? String.fromCharCode(n) : escape;
                    });
                    if (/[\r\n]/.test(value)) fail('line break in string');
                    position = end + 1;
                    if (code === 1 && variable === '$ACADVER') {
                        version = Number(value.slice(2));
                        if (version < 1021) decoder = new TextDecoder('windows-1252', {
                            fatal: true
                        });
                    }
                    if (code === 3 && variable === '$DWGCODEPAGE' && version < 1021) {
                        const cp = value.toUpperCase().replace(/^ANSI_/, '');
                        const labels = {
                            '936': 'gbk',
                            '950': 'big5',
                            '932': 'shift_jis',
                            '949': 'euc-kr',
                            '874': 'windows-874',
                            'UTF-8': 'utf-8',
                            '65001': 'utf-8'
                        };
                        decoder = new TextDecoder(labels[cp] ?? 'windows-' + cp, {
                            fatal: true
                        });
                    }
                }
        }
        variable = code === 9 ? value : '';
        const line = String(code) + '\n' + value + '\n';
        length += line.length;
        if (length > maxBytes * 4) fail('expanded text exceeds limit');
        chunk += line;
        if (chunk.length > 65536) {
            parts.push(chunk);
            chunk = '';
        }
        if (code === 0 && value === 'EOF') {
            if (position !== data.length) fail('unexpected data after EOF');
            parts.push(chunk);
            return parts.join('');
        }
    }
    return fail('missing EOF');
}
export function encodeBinaryDXF(ascii) {
    if (ascii.length > 64 * 1024 ** 2 || ascii.includes('\0')) fail('invalid or oversized input');
    const version = Number(/\$ACADVER\s+1\s+AC(\d{4})/i.exec(ascii)?.[1] ?? 1032);
    const legacy = version <= 1009;
    const encoder = new TextEncoder();
    let data = new Uint8Array(Math.max(256, ascii.length)), view = new DataView(data.buffer), pos = 0;
    const reserve = (size)=>{
        if (pos + size > data.length) {
            const next = new Uint8Array(Math.max(pos + size, data.length * 2));
            next.set(data);
            data = next;
            view = new DataView(data.buffer);
        }
        pos += size;
        return pos - size;
    };
    const append = (blob)=>{
        const start = reserve(blob.length);
        data.set(blob, start);
    };
    append(binarySignature);
    const lines = ascii.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
    for(let i = 0; i + 1 < lines.length; i += 2){
        const raw = lines[i].trim(), code = Number(raw), value = lines[i + 1];
        if (!/^\d+$/.test(raw) || i >= 8_000_000) fail('invalid group on line ' + (i + 1));
        const type = kind(code);
        if (code === 999) continue;
        if (legacy && code < 255) {
            const offset = reserve(1);
            data[offset] = code;
        } else {
            if (legacy) {
                const offset = reserve(1);
                data[offset] = 255;
            }
            const offset = reserve(2);
            view.setUint16(offset, code, true);
        }
        if (type === 'text') {
            const text = version < 1021 ? value.replace(/[^\x00-\x7F]/g, (c)=>'\\U+' + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')) : value;
            append(encoder.encode(text + '\0'));
        } else if (type === 'hex') {
            if (!/^(?:[a-f0-9]{2}){0,255}$/i.test(value)) fail('bad binary chunk');
            const offset = reserve(1 + value.length / 2);
            data[offset] = value.length / 2;
            for(let j = 0; j < value.length; j += 2)data[offset + 1 + j / 2] = parseInt(value.slice(j, j + 2), 16);
        } else if (type === 'real') {
            if (!value.trim() || !Number.isFinite(Number(value))) fail('invalid coordinate');
            const offset = reserve(8);
            view.setFloat64(offset, Number(value), true);
        } else {
            if (!/^[+-]?\d{1,20}$/.test(value.trim())) fail('invalid integer');
            const size = type === 'long' ? 8 : type === 'int' ? 4 : type === 'short' ? 2 : 1;
            const number = BigInt(value), offset = reserve(size);
            if (size === 1) {
                if (number < 0n || number > 255n) fail('invalid byte');
                data[offset] = Number(number);
            } else {
                if (BigInt.asIntN(size * 8, number) !== number) fail('integer overflow');
                if (size === 8) view.setBigInt64(offset, number, true);
                else if (size === 4) view.setInt32(offset, Number(number), true);
                else view.setInt16(offset, Number(number), true);
            }
        }
        if (code === 0 && value === 'EOF') {
            if (lines.slice(i + 2).some((line)=>line.trim())) fail('unexpected data after EOF');
            return data.slice(0, pos);
        }
    }
    return fail('missing EOF');
}
