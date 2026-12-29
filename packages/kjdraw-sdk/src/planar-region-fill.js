// Generated from planar-region-fill.ts by scripts/build-typescript.mjs. Do not edit directly.
import { createCommandEditScope } from './edit-policy.js';
import { KJRevisionConflictError, KJValidationError } from './errors.js';
import { computeAuditedAlgebraicNetwork } from './planar-contours.js';
import { extractRegions } from './planar-regions.js';
import { canonicalStringify } from './utils.js';
function invalid(message) {
    throw new KJValidationError(message);
}
function snapshot(value, depth = 0) {
    if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return value;
    if (!value || typeof value !== 'object' || depth > 12) invalid('Expected a JSON region report');
    const array = Array.isArray(value);
    const proto = Object.getPrototypeOf(value);
    if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) invalid('Expected plain region data');
    const fields = Object.create(null);
    const entries = [];
    let count = 0;
    for (const key of Reflect.ownKeys(value)){
        if (array && key === 'length') continue;
        const d = Object.getOwnPropertyDescriptor(value, key);
        if (typeof key !== 'string' || !d?.enumerable || !('value' in d) || array && key !== String(count)) invalid('Expected dense arrays and plain region fields');
        const data = snapshot(d.value, depth + 1);
        if (array) entries.push(data);
        else fields[key] = data;
        count++;
    }
    if (array && count !== value.length) invalid('Sparse region array');
    return array ? entries : fields;
}
async function checkedLoops(region, options) {
    const segments = [];
    const ringOf = [];
    const loops = [
        region.outer,
        ...region.holes
    ].map((ring, index)=>{
        const vertices = ring.vertices.map(({ x, y, bulge })=>({
                point: [
                    x,
                    y,
                    0
                ],
                bulge
            }));
        if (vertices.length < 2) invalid('Incomplete HATCH boundary');
        for (const [i, v] of vertices.entries()){
            segments.push({
                start: v.point,
                end: vertices[(i + 1) % vertices.length].point,
                bulge: v.bulge
            });
            ringOf.push(index);
        }
        return {
            vertices,
            external: index === 0,
            closed: true
        };
    });
    const { network } = await computeAuditedAlgebraicNetwork(segments, options);
    if (network.points.length !== segments.length || network.edges.length !== segments.length || network.edges.some((e)=>e.uses.length !== 1) || network.faces.length !== loops.length + 1) invalid('Cannot fill touching, crossing or overlapping HATCH loops');
    function owner(walk) {
        const edge = network.edges[network.walks[walk][0] >> 1];
        return ringOf[edge.uses[0].source];
    }
    const face = network.faces.find((f)=>f.shell !== null && owner(f.shell) === 0);
    const holes = new Set(face?.holes.map(owner));
    if (!face || holes.size !== region.holes.length || holes.has(0) || network.faces[0].holes.length !== 1) invalid('HATCH holes must lie separately and strictly inside the outer boundary');
    return loops;
}
export async function fillRegion(document, report, regionId, options = {}) {
    const prior = snapshot(report);
    if (!prior || prior.status !== 'verified_checked' || prior.documentId !== document.id || prior.units !== document.header.units || !Number.isSafeInteger(prior.revision) || !Array.isArray(prior.sourceIds) || !Array.isArray(prior.regions) || typeof regionId !== 'string') invalid('Expected a checked region report from this drawing and its units');
    const revision = prior.revision;
    if (document.revision !== revision) throw new KJRevisionConflictError(revision, document.revision, {
        documentId: document.id
    });
    const selected = prior.regions.filter((r)=>r?.id === regionId);
    if (selected.length !== 1) invalid('Expected exactly one matching region');
    const fresh = await extractRegions(document, {
        ids: prior.sourceIds,
        expectedRevision: revision
    }, options);
    const region = fresh.regions.find((r)=>r.id === regionId);
    if (!region || fresh.status !== 'verified_checked' || canonicalStringify(fresh) !== canonicalStringify(prior)) invalid('Region geometry or sources no longer match the drawing');
    const boundaryLoops = await checkedLoops(region, options);
    const hatchId = await document.transact('Fill drawing region', (tx)=>{
        const ownerId = tx.getObject(fresh.sourceIds[0])?.ownerId;
        if (!ownerId) invalid('Missing region source owner');
        const scope = createCommandEditScope(tx, 'FILLREGION');
        const hatch = scope.transaction.createEntity('HATCH', {
            boundaryLoops,
            patternName: 'SOLID',
            solid: true,
            associative: false
        }, {
            ownerId,
            source: {
                derivedFromIds: [
                    ...region.sourceIds
                ],
                regionId
            }
        });
        scope.validate();
        return hatch.id;
    }, {
        expectedRevision: revision,
        source: 'command:FILLREGION',
        metadata: {
            regionId,
            sourceIds: [
                ...fresh.sourceIds
            ]
        }
    });
    return Object.freeze({
        hatchId,
        regionId,
        revisionBefore: revision,
        revisionAfter: revision + 1
    });
}
