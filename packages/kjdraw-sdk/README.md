# @kanjieteam/kjdraw

**The open-source CAD engine for the AI era.**

Create, edit and reopen CAD drawings in Node.js, embed a browser editor, or give an AI agent drawing tools with approval controls. KJDraw ships as ES modules with TypeScript declarations and WebAssembly assets.

[Open the editor](https://kanjieteam.github.io/kjdraw/) · [Developer docs](https://kanjieteam.github.io/kjdraw/docs/latest/) · [GitHub](https://github.com/KanJieTeam/kjdraw)

## Install and run

Use Node.js 22 or newer. Run these commands from your project directory. The example runs locally without a browser or an API key.

```sh
npm install @kanjieteam/kjdraw
node node_modules/@kanjieteam/kjdraw/examples/quickstart.mjs
```

The example draws a 100 mm line, moves it, then saves and reopens a KJD drawing in memory. Look for revision `2` and one line from `[25, 10, 0]` to `[125, 10, 0]`.

## Cut a hole and check the DXF

Save this as `washer.mjs` and run `node washer.mjs`. The example subtracts an 8 mm radius circle from a 20 mm radius circle. It checks the area before applying the edit, then reopens the DXF and checks that both boundaries still use semicircular arcs.

```js
import assert from 'node:assert/strict'
import { createKJDrawSDK } from '@kanjieteam/kjdraw'
import { previewPlanarContourEdit, applyPlanarContourEdit } from '@kanjieteam/kjdraw/planar-contours'

const sdk = createKJDrawSDK()
const doc = sdk.createDocument({ documentId: 'washer', units: 'millimeter' })
const ids = []
for (const radius of [20, 8]) {
  const circle = await sdk.executeCommand('CREATE', {
    type: 'CIRCLE',
    payload: { center: [0, 0, 0], radius },
  })
  ids.push(circle.id)
}

const request = {
  operation: 'difference', ids, units: 'millimeter', expectedRevision: doc.revision,
}
const preview = await previewPlanarContourEdit(doc, request)
assert.ok(Math.abs(preview.area - Math.PI * (20 ** 2 - 8 ** 2)) < 1e-7)
assert.equal(doc.revision, request.expectedRevision)

await applyPlanarContourEdit(doc, {
  ...request,
  expectedGeometryDigest: preview.receipt.geometryDigest,
})

const dxf = await sdk.writeDocument(doc, { format: 'DXF' })
const reopened = await createKJDrawSDK().readDocument(dxf, { format: 'DXF' })
const rings = reopened.listEntities().filter(e => e.type === 'LWPOLYLINE')
const bulges = rings.map(ring => ring.payload.vertices.map(v => v.bulge))
assert.deepEqual(bulges.sort((a, b) => a[0] - b[0]), [[-1, -1], [1, 1]])
console.log(preview.area.toFixed(3), 'mm²')
```

Expected output is `1055.575 mm²`. The edit keeps the two source circles and adds both result rings in one undoable transaction. DXF bulges of `1` and `-1` encode semicircles with opposite winding for the exterior and the hole.

[Try this in the browser](https://kanjieteam.github.io/kjdraw/examples/geometry/index.html). From an embedded editor, select both circles and call `editor.workbench.openInspection({ view: 'contours', operation: 'difference', preview: true })`. [Inspect a drawing](https://kanjieteam.github.io/kjdraw/docs/latest/geometry/) covers read-only hosts, audit and local DXF checks.

For geometry alone, use `computePlanarContours` from the same module. It supports offset, union, intersection and difference on closed XY contours. The kernel can refuse unsupported geometry or a tolerance it cannot meet. See [contour inputs and limits](https://github.com/KanJieTeam/kjdraw/blob/main/docs/planar-contours.md).

## Embed the editor

Use the editor in a browser application with a bundler. Give the host element a height and wait for `editor.ready` before issuing commands.

### Vanilla TypeScript

```html
<div id="kjdraw" style="height: 720px"></div>
```

```ts
import { createKJDrawEditor } from '@kanjieteam/kjdraw/editor'

const editor = createKJDrawEditor(document.querySelector('#kjdraw')!, {
  document: 'sample',
  locale: 'en',
  theme: 'dark',
  layout: 'classic',
})

await editor.ready
```

Switch between `classic`, `compact` and `focus` with calls such as `editor.setLayout('compact')`. The editor keeps the drawing and undo history when the layout changes. See the [workbench guide](https://kanjieteam.github.io/kjdraw/docs/latest/workbench/).

### React

```tsx
import { useRef } from 'react'
import { KJDraw, type KJDrawEditor } from '@kanjieteam/kjdraw/react'

export function DrawingEditor() {
  const editor = useRef<KJDrawEditor | null>(null)
  return <KJDraw ref={editor} document="sample" layout="compact" style={{ height: 720 }} />
}
```

### Vue

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { KJDraw, type KJDrawExposed } from '@kanjieteam/kjdraw/vue'

const editor = ref<KJDrawExposed | null>(null)
</script>

<template>
  <KJDraw ref="editor" document="sample" layout="compact" style="height: 720px" />
</template>
```

[Explore the live components](https://kanjieteam.github.io/kjdraw/examples/components/). Connect `createDrawingSummary(host, editor)` and `createEntityBrowser(host, editor)` to an existing editor. See [mounting and cleanup](https://kanjieteam.github.io/kjdraw/docs/latest/components/).

React 18–19 and Vue 3.4–3.x are optional peers. For bundled browser contour commands, serve the package's `src/assets/kjcontour.wasm` at a URL your app controls. Pass `contourBackend: { wasmUrl: '/assets/kjcontour.wasm' }` to `createKJDrawSDK` and supply that SDK to `createKJDrawEditor(host, { sdk })`.

## Connect an agent

Your application supplies the model. Use `KJAgentToolSession` from `@kanjieteam/kjdraw/agent-tools` to expose drawing queries and proposals. Show the proposed changes to an authorized reviewer and keep approval in the host application. The built-in Agent Demo runs preset scenarios.

For text-only clients, `agent-compact-tool-surface` selects relevant tools and `agent-skill-json` builds and parses their JSON contract. The host still validates calls, supplies the current revision and units, and controls approval. See the [agent guide](https://kanjieteam.github.io/kjdraw/docs/latest/agent/).

## Files and releases

- Use [KJD drawings and KJP projects](https://kanjieteam.github.io/kjdraw/docs/latest/files/) to save work. Check the [DXF compatibility guide](https://github.com/KanJieTeam/kjdraw/blob/main/docs/dxf-compatibility.md) for exchange limits. Direct DWG support is unavailable.
- `npm install` uses the `latest` channel by default. Check `npm view @kanjieteam/kjdraw dist-tags` before choosing a prerelease. The `next` tag may be older. See [release status](https://github.com/KanJieTeam/kjdraw/blob/main/docs/status.md) for differences between npm and the source checkout.

[Contribute](https://github.com/KanJieTeam/kjdraw#contributing) · Apache-2.0 · Built by [KanJieTeam](https://github.com/KanJieTeam)

## Working with existing files

- [Compare two bases](https://kanjieteam.github.io/kjdraw/examples/base-review/) to preview revision clouds and carry selected notes onto a new drawing.
- [Edit linked dimensions](https://kanjieteam.github.io/kjdraw/examples/parameter-drive/) or open [drawing tools](https://github.com/KanJieTeam/kjdraw/blob/main/docs/base-review.md) for offline review, tiled printing and GeoPackage export.

- [Open a large DXF in the embedded editor](https://github.com/KanJieTeam/kjdraw/blob/main/docs/large-dxf.md#embedded-editors) with a one-file budget and cancellation.
- [Edit selected TEXT records on the original bytes](https://github.com/KanJieTeam/kjdraw/blob/main/docs/dxf-preserve.md) and download a separate copy.
- [Try local drawing recovery](https://kanjieteam.github.io/kjdraw/examples/components/) and reopen the last saved KJD checkpoint.
- [Set up a single coding agent](https://github.com/KanJieTeam/kjdraw/blob/main/docs/client-setup.md) with `kjdraw setup`.
