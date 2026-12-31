// Generated from browser-geopackage.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJValidationError } from './errors.js';
const wgs = 'GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433],AUTHORITY["EPSG","4326"]]';
const mercator = 'PROJCS["WGS 84 / Pseudo-Mercator",' + wgs + ',PROJECTION["Mercator_1SP"],PARAMETER["central_meridian",0],PARAMETER["scale_factor",1],PARAMETER["false_easting",0],PARAMETER["false_northing",0],UNIT["metre",1],EXTENSION["PROJ4","+proj=merc +a=6378137 +b=6378137 +units=m +nadgrids=@null +wktext +no_defs"],AUTHORITY["EPSG","3857"]]';
const pageSize = 4096;
const maxPages = 32768;
const utf8 = new TextEncoder();
function fail(message) {
    throw new KJValidationError('GeoPackage: ' + message);
}
const schema = [
    [
        'gpkg_spatial_ref_sys',
        'srs_name TEXT NOT NULL,srs_id INTEGER NOT NULL PRIMARY KEY,organization TEXT NOT NULL,organization_coordsys_id INTEGER NOT NULL,definition TEXT NOT NULL,description TEXT'
    ],
    [
        'gpkg_contents',
        "table_name TEXT NOT NULL PRIMARY KEY,data_type TEXT NOT NULL,identifier TEXT UNIQUE,description TEXT DEFAULT '',last_change DATETIME NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')),min_x DOUBLE,min_y DOUBLE,max_x DOUBLE,max_y DOUBLE,srs_id INTEGER REFERENCES gpkg_spatial_ref_sys(srs_id)"
    ],
    [
        'gpkg_contents',
        1
    ],
    [
        'gpkg_contents',
        2
    ],
    [
        'gpkg_geometry_columns',
        'table_name TEXT NOT NULL REFERENCES gpkg_contents(table_name),column_name TEXT NOT NULL,geometry_type_name TEXT NOT NULL,srs_id INTEGER NOT NULL REFERENCES gpkg_spatial_ref_sys(srs_id),z TINYINT NOT NULL,m TINYINT NOT NULL,PRIMARY KEY(table_name,column_name),UNIQUE(table_name)'
    ],
    [
        'gpkg_geometry_columns',
        1
    ],
    [
        'gpkg_geometry_columns',
        2
    ],
    [
        'features',
        'fid INTEGER PRIMARY KEY,geom GEOMETRY NOT NULL,source_id TEXT,handle TEXT,layer TEXT'
    ]
];
const featuresRoot = schema.length + 1;
function varint(n) {
    if (n === -1) return Array(9).fill(255);
    if (!Number.isSafeInteger(n) || n < 0) fail('Invalid record size or row ID');
    const out = [
        n % 128
    ];
    while((n = Math.floor(n / 128)) !== 0)out.unshift(128 + n % 128);
    return out;
}
function record(values) {
    const serial = [], fields = [];
    let length = 0;
    for (const item of values){
        if (item === null) {
            serial.push(0);
            continue;
        }
        if (item === 0 || item === 1) {
            serial.push(8 + item);
            continue;
        }
        let bytes;
        if (typeof item === 'number') {
            if (!Number.isFinite(item)) fail('Invalid number');
            const integer = Number.isInteger(item) && Math.abs(item) < 2147483648;
            bytes = new Uint8Array(integer ? 4 : 8);
            const view = new DataView(bytes.buffer);
            if (integer) view.setInt32(0, item);
            else view.setFloat64(0, item);
            serial.push(integer ? 4 : 7);
        } else {
            if (typeof item === 'string' && (item.length > 65536 || item.includes('\0'))) fail('Invalid text field');
            bytes = typeof item === 'string' ? utf8.encode(item) : item;
            serial.push(...varint((typeof item === 'string' ? 13 : 12) + 2 * bytes.length));
        }
        fields.push(bytes);
        length += bytes.length;
    }
    const header = 1 + serial.length;
    if (header >= 128) fail('Record header is too large');
    const data = new Uint8Array(header + length);
    data.set([
        header,
        ...serial
    ]);
    let offset = header;
    for (const value of fields){
        data.set(value, offset);
        offset += value.length;
    }
    return data;
}
class PackageDatabase {
    pages = [];
    leaves = [];
    current = featuresRoot;
    last = 0;
    constructor(){
        this.allocate(13);
        schema.forEach(([table, definition], i)=>{
            const index = typeof definition === 'number';
            const root = this.allocate(index ? 10 : 13);
            const name = index ? 'sqlite_autoindex_' + table + '_' + definition : table;
            const sql = index ? null : 'CREATE TABLE ' + table + '(' + definition + ')';
            this.row(1, i + 1, [
                index ? 'index' : 'table',
                name,
                table,
                root,
                sql
            ]);
        });
    }
    allocate(type = 0) {
        if (this.pages.length >= maxPages) fail('Output exceeds 128 MiB');
        const data = new Uint8Array(pageSize);
        const start = this.pages.length === 0 ? 100 : 0;
        if (type) {
            data[start] = type;
            new DataView(data.buffer).setUint16(start + 5, pageSize);
        }
        return this.pages.push(data);
    }
    append(page, cell) {
        const data = this.pages[page - 1], view = new DataView(data.buffer);
        const start = page === 1 ? 100 : 0;
        const count = view.getUint16(start + 3);
        const pointer = start + (data[start] === 5 ? 12 : 8) + 2 * count;
        const offset = view.getUint16(start + 5) - cell.length;
        if (offset < pointer + 2) return false;
        view.setUint16(start + 3, count + 1);
        view.setUint16(start + 5, offset);
        view.setUint16(pointer, offset);
        data.set(cell, offset);
        return true;
    }
    cell(values, id) {
        const data = record(values);
        const prefix = [
            ...varint(data.length),
            ...id === null ? [] : varint(id)
        ];
        const max = id === null ? Math.floor((pageSize - 12) * 64 / 255) - 23 : pageSize - 35;
        let local = data.length;
        if (local > max) {
            const min = Math.floor((pageSize - 12) * 32 / 255) - 23;
            local = min + (data.length - min) % (pageSize - 4);
            if (local > max) local = min;
        }
        const overflow = data.length > local;
        const cell = new Uint8Array(prefix.length + local + (overflow ? 4 : 0));
        cell.set(prefix);
        cell.set(data.subarray(0, local), prefix.length);
        let previous = cell, pointer = prefix.length + local;
        for(let offset = local; offset < data.length; offset += pageSize - 4){
            const page = this.allocate();
            new DataView(previous.buffer).setUint32(pointer, page);
            previous = this.pages[page - 1];
            previous.set(data.subarray(offset, offset + pageSize - 4), 4);
            pointer = 0;
        }
        return cell;
    }
    row(page, id, values) {
        if (!this.append(page, this.cell(values, id))) fail('Metadata page overflow');
    }
    feature(values) {
        const cell = this.cell(values, this.last + 1);
        if (!this.append(this.current, cell)) {
            if (!this.last) fail('Feature cell does not fit');
            if (this.current === featuresRoot) {
                this.current = this.allocate(13);
                this.pages[this.current - 1].set(this.pages[featuresRoot - 1]);
                this.pages[featuresRoot - 1].fill(0);
            }
            this.leaves.push({
                page: this.current,
                last: this.last
            });
            this.current = this.allocate(13);
            if (!this.append(this.current, cell)) fail('Feature cell does not fit');
        }
        this.last++;
    }
    branch(page, children) {
        const data = this.pages[page - 1], right = children.at(-1);
        data[0] = 5;
        const view = new DataView(data.buffer);
        view.setUint16(5, pageSize);
        view.setUint32(8, right.page);
        for(let i = 0; i < children.length - 1; i++){
            const child = children[i], key = varint(child.last);
            const cell = new Uint8Array(4 + key.length);
            new DataView(cell.buffer).setUint32(0, child.page);
            cell.set(key, 4);
            if (!this.append(page, cell)) fail('Interior page overflow');
        }
        return {
            page,
            last: right.last
        };
    }
    finish() {
        if (!this.last) fail('No features on layer');
        if (this.leaves.length) {
            let level = [
                ...this.leaves,
                {
                    page: this.current,
                    last: this.last
                }
            ];
            while(level.length > 256){
                const next = [];
                const count = Math.ceil(level.length / 256);
                for(let i = 0; i < count; i++){
                    const group = level.slice(Math.floor(i * level.length / count), Math.floor((i + 1) * level.length / count));
                    next.push(this.branch(this.allocate(5), group));
                }
                level = next;
            }
            this.branch(featuresRoot, level);
        }
        const bytes = this.pages[0], header = new DataView(bytes.buffer);
        bytes.set(utf8.encode('SQLite format 3\0'));
        header.setUint16(16, pageSize);
        bytes.set([
            1,
            1,
            0,
            64,
            32,
            32
        ], 18);
        header.setUint32(24, 1);
        header.setUint32(28, this.pages.length);
        header.setUint32(40, 1);
        header.setUint32(44, 4);
        header.setUint32(56, 1);
        header.setUint32(60, 10300);
        header.setUint32(68, 0x47504b47);
        header.setUint32(92, 1);
        const result = new Uint8Array(pageSize * this.pages.length);
        this.pages.forEach((page, i)=>result.set(page, i * pageSize));
        return result;
    }
}
function geometry(entity, epsg, bounds) {
    const p = entity.payload;
    if ((p.elevation ?? 0) !== 0 || (p.thickness ?? 0) !== 0 || [
        p.extrusion,
        p.normal,
        p.extrusionDirection
    ].some((n)=>n != null && (!Array.isArray(n) || n.length !== 3 || n[0] !== 0 || n[1] !== 0 || n[2] !== 1))) fail('Expected flat XY geometry');
    let type, points;
    if (entity.type === 'POINT') {
        type = 1;
        points = [
            p.position
        ];
    } else if (entity.type === 'LINE') {
        type = 2;
        points = [
            p.start,
            p.end
        ];
    } else if (entity.type === 'LWPOLYLINE' && Array.isArray(p.vertices)) {
        if (p.vertices.length > 2_000_000) fail('Too many vertices');
        if (p.constantWidth || p.constWidth || p.vertices.some((v)=>v.bulge || v.startWidth || v.endWidth)) fail('Unsupported GeoPackage polyline width or bulge');
        type = p.closed ? 3 : 2;
        points = p.vertices.map((v)=>v.point);
        if (type === 3 && String(points[0]) !== String(points.at(-1))) points.push(points[0]);
    } else return fail('Unsupported GeoPackage entity ' + entity.type);
    if (points.length < (type === 3 ? 4 : type)) fail('Insufficient vertices');
    const data = new Uint8Array(13 + 4 * (type - 1) + 16 * points.length);
    const view = new DataView(data.buffer);
    data.set([
        0x47,
        0x50,
        0,
        1
    ]);
    view.setInt32(4, epsg, true);
    data[8] = 1;
    view.setUint32(9, type, true);
    let offset = 13;
    if (type === 3) {
        view.setUint32(offset, 1, true);
        offset += 4;
    }
    if (type !== 1) {
        view.setUint32(offset, points.length, true);
        offset += 4;
    }
    for (const point of points){
        if (!Array.isArray(point) || point.length < 2 || point.length > 3) fail('Invalid XY point');
        const [x, y, z = 0] = point;
        if (z !== 0 || !Number.isFinite(x) || !Number.isFinite(y) || epsg === 4326 && (Math.abs(x) > 180 || Math.abs(y) > 90) || epsg === 3857 && (Math.abs(x) > 20037509 || Math.abs(y) > 20048967)) fail('Coordinates outside target CRS');
        view.setFloat64(offset, x, true);
        view.setFloat64(offset + 8, y, true);
        offset += 16;
        bounds.minX = Math.min(bounds.minX, x);
        bounds.minY = Math.min(bounds.minY, y);
        bounds.maxX = Math.max(bounds.maxX, x);
        bounds.maxY = Math.max(bounds.maxY, y);
    }
    return data;
}
export function exportBrowserGeoPackage(doc, layerName, epsg) {
    if (![
        4326,
        3857
    ].includes(epsg) || typeof layerName !== 'string' || !layerName.trim()) fail('Specify EPSG 4326 or 3857 and a drawing layer');
    const layer = doc.getTable('layers')?.records.find((r)=>!r.erased && r.name === layerName);
    if (!layer) fail('Layer not found');
    const db = new PackageDatabase();
    const bounds = {
        minX: Infinity,
        minY: Infinity,
        maxX: -Infinity,
        maxY: -Infinity
    };
    let count = 0;
    for (const entity of doc.listEntities({
        ownerId: doc.modelSpaceId
    })){
        if (entity.erased || entity.payload.layerId !== layer.id) continue;
        const source = entity.source;
        const handle = typeof source?.originalHandle === 'string' ? source.originalHandle : entity.handle;
        db.feature([
            null,
            geometry(entity, epsg, bounds),
            entity.id,
            handle,
            layerName
        ]);
        count++;
    }
    if (!count) fail('No features on layer');
    db.row(2, -1, [
        'Undefined Cartesian',
        null,
        'NONE',
        -1,
        'undefined',
        null
    ]);
    db.row(2, 0, [
        'Undefined geographic',
        null,
        'NONE',
        0,
        'undefined',
        null
    ]);
    if (epsg === 3857) db.row(2, 3857, [
        'WGS 84 / Pseudo-Mercator',
        null,
        'EPSG',
        3857,
        mercator,
        null
    ]);
    db.row(2, 4326, [
        'WGS 84',
        null,
        'EPSG',
        4326,
        wgs,
        null
    ]);
    db.row(3, 1, [
        'features',
        'features',
        layerName,
        '',
        new Date().toISOString(),
        bounds.minX,
        bounds.minY,
        bounds.maxX,
        bounds.maxY,
        epsg
    ]);
    db.row(4, null, [
        'features',
        1
    ]);
    db.row(5, null, [
        layerName,
        1
    ]);
    db.row(6, 1, [
        'features',
        'geom',
        'GEOMETRY',
        epsg,
        0,
        0
    ]);
    db.row(7, null, [
        'features',
        'geom',
        1
    ]);
    db.row(8, null, [
        'features',
        1
    ]);
    return db.finish();
}
