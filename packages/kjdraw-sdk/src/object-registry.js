// Generated from object-registry.ts by scripts/build-typescript.mjs. Do not edit directly.
const overlays = new WeakMap();
const dimensions = new WeakMap();
const maxReplacements = 1024;
export function envelope(state) {
    return Object.fromEntries(Object.keys(state).filter((key)=>key !== 'objects').map((key)=>[
            key,
            state[key]
        ]));
}
export function forkRegistry(source, fields) {
    const parent = overlays.get(source);
    const registry = {
        base: parent?.base ?? source.objects,
        replacements: new Map(parent?.replacements),
        published: false
    };
    const draft = fields;
    overlays.set(draft, registry);
    Object.defineProperty(draft, 'objects', {
        configurable: true,
        enumerable: true,
        get () {
            const objects = {
                ...registry.base
            };
            for (const [key, value] of registry.replacements)objects[key] = value;
            Object.defineProperty(draft, 'objects', {
                configurable: true,
                enumerable: true,
                writable: true,
                value: objects
            });
            if (!registry.published) overlays.delete(draft);
            return objects;
        }
    });
    return draft;
}
export function publishRegistry(state) {
    const registry = overlays.get(state);
    if (registry) registry.published = true;
}
export function registryKeys(state) {
    return Object.keys(overlays.get(state)?.base ?? state.objects);
}
export function lookupRecord(state, id) {
    const registry = overlays.get(state);
    return registry ? registry.replacements.get(id) ?? registry.base[id] : state.objects[id];
}
export function replaceRecord(state, record) {
    const registry = overlays.get(state);
    if (registry && registry.replacements.size < maxReplacements && record.kind === 'entity' && (record.type === 'LINE' || record.type === 'CIRCLE')) {
        registry.replacements.set(record.id, record);
    } else {
        state.objects[record.id] = record;
    }
}
export function replacementIds(before, after) {
    const current = overlays.get(after);
    if (!current) return;
    const prior = overlays.get(before);
    if (current.base !== (prior?.base ?? before.objects)) return;
    const ids = new Set(current.replacements.keys());
    if (prior) for (const id of prior.replacements.keys())ids.add(id);
    return [
        ...ids
    ].filter((id)=>lookupRecord(before, id) !== lookupRecord(after, id));
}
export function associatedDimensionIds(state) {
    const registry = overlays.get(state);
    const records = registry?.base ?? state.objects;
    const cached = registry && dimensions.get(records);
    if (cached) return cached;
    const ids = [];
    for (const id of Object.keys(records)){
        const object = records[id];
        if (object.kind === 'entity' && object.type === 'DIMENSION' && !object.erased && Array.isArray(object.payload.dimensionAssociations)) ids.push(id);
    }
    if (registry) dimensions.set(records, Object.freeze(ids));
    return ids;
}
