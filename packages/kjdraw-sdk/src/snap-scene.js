// Generated from snap-scene.ts by scripts/build-typescript.mjs. Do not edit directly.
const requests = new WeakMap();
export function sceneCursor(point, renderer) {
    const cursor = [
        point[0],
        point[1]
    ];
    requests.set(cursor, renderer);
    return cursor;
}
export function takeSnapScene(cursor) {
    const renderer = requests.get(cursor);
    if (renderer) requests.delete(cursor);
    return renderer;
}
