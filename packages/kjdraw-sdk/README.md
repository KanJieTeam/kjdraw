# @kanjieteam/kjdraw

**The open-source CAD engine for the AI era.**

An open-source CAD engine and ready-to-use editor.
Create, edit, and automate engineering drawings — with code, with an agent, or by hand.

[Live Demo](https://kanjieteam.github.io/kjdraw/) · [Developer Docs](https://kanjieteam.github.io/kjdraw/docs/latest/) · [GitHub](https://github.com/KanJieTeam/kjdraw)

## Why KJDraw?

- **Give your agent CAD tools.** Read drawing objects, call drawing commands, and review proposed changes through a programmable API.
- **Add CAD without starting from scratch.** Bring drawing tools, layers, properties and file operations into your JavaScript, React or Vue application.
- **Use the editor. Extend the engine.** Start with the packaged interface, customize the workspace, or build your own tools on the CAD engine.

## Install

```sh
npm install @kanjieteam/kjdraw
node node_modules/@kanjieteam/kjdraw/examples/quickstart.mjs
```

Use Node.js 22 or newer. The quickstart creates a drawing, saves it, reopens it and prints one line entity. No browser or API key is required. The SDK ships as ESM with TypeScript declarations.

The default install uses the stable `latest` channel. Check `npm view @kanjieteam/kjdraw dist-tags` before opting into a prerelease. The `next` tag may point to an older build. See [release status](https://github.com/KanJieTeam/kjdraw/blob/main/docs/status.md) for the difference between npm and the source checkout.

## Vanilla TypeScript

```html
<div id="kjdraw" style="height: 720px"></div>
```

```ts
import { createKJDrawEditor } from '@kanjieteam/kjdraw/editor'

const editor = createKJDrawEditor(
  document.querySelector('#kjdraw')!,
  {
    document: 'sample',
    locale: 'en', // or 'zh-CN'
    theme: 'dark',
    layout: 'classic', // 'classic' | 'compact' | 'focus'
  },
)

await editor.ready
```

The editor includes drawing and modification tools, layers, properties, command input, file open/save, DXF export, and English/Chinese UI. Move or copy a selection using a base and destination point, drag selected objects, or enter an exact displacement such as `MOVE 10 0`. Undo and Redo restore geometry.

Choose Classic, Compact or Focus from the app bar, or call `editor.setLayout('compact')`. Layout changes keep the same drawing and undo history. The right-center navigation toolbar provides Select, Pan, Fit view and Zoom controls. See the [workbench guide](https://kanjieteam.github.io/kjdraw/docs/latest/workbench/) for the complete interaction.

## React

```tsx
import { useRef } from 'react'
import { KJDraw, type KJDrawEditor } from '@kanjieteam/kjdraw/react'

export function DrawingEditor() {
  const editor = useRef<KJDrawEditor | null>(null)
  return <KJDraw ref={editor} document="sample" layout="compact" style={{ height: 720 }} />
}
```

## Vue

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

## CAD engine

Use the framework-independent engine when you want to compose your own UI or automation pipeline.

```ts
import { createKJDrawSDK } from '@kanjieteam/kjdraw'

const sdk = createKJDrawSDK()
const drawing = sdk.createDocument({ documentId: 'demo', units: 'millimeter' })

await sdk.executeCommand('CREATE', {
  type: 'LINE',
  payload: { start: [0, 0, 0], end: [100, 0, 0] },
})

const dxf = await sdk.writeDocument(drawing, { format: 'DXF' })
```

Explore complete React, Vue and Vanilla TypeScript examples in the package's `examples` directory.

## Give your agent CAD tools

Your application supplies the AI model; KJDraw supplies the CAD tools. Connect your agent to create and modify drawing objects, preview supported changes for approval, and apply edits that users can continue working on or undo. Follow the [Agent guide](https://kanjieteam.github.io/kjdraw/docs/latest/agent/) to get started.

For a text-only model client, the opt-in [`agent-skill-json`](https://github.com/KanJieTeam/kjdraw/blob/main/packages/kjdraw-sdk/src/agent-skill-json.js) interface generates a concise JSON operation contract from real SDK tool definitions. Use `routeCompactCadTools({ prompt, hasEditableSeed })` from [`agent-compact-tool-surface`](https://github.com/KanJieTeam/kjdraw/blob/main/packages/kjdraw-sdk/src/agent-compact-tool-surface.js) to select the supported plate/slot tools from the public user request, then `buildCadSkillJsonContract({ definitions: session.definitions, names })` as the system instruction. Parse the model's `{"calls":[{"tool":"...","args":{...}}]}` with `parseCadSkillJsonResponse({ content, names })`. Map stable feature IDs and supply the current document revision and units in the host before calling the original `KJAgentToolSession`; parsing does **not** validate geometry, execute a proposal, or grant approval. A real user or authorized review gate must approve a proposal before it is applied. This is an opt-in integration API, not the default Skill or CLI behavior.

The built-in Agent Demo uses preset scenarios, not a connected language model.

## Files and automation

Read, edit and save drawings from code or the CLI, without an AI model. See the [file guide](https://kanjieteam.github.io/kjdraw/docs/latest/files/) for examples.

KJDraw supports native KJD drawings and KJP projects, plus a documented [DXF compatibility range](https://github.com/KanJieTeam/kjdraw/blob/main/docs/dxf-compatibility.md). Direct DWG support is not included.

The source [planar contour module](https://github.com/KanJieTeam/kjdraw/blob/main/docs/planar-contours.md) offsets and combines closed XY contours while retaining native arcs. Its tolerance includes CIRCLE-to-arc conversion and backend rounding. When circle endpoints cannot represent the original center and radius exactly, only a single-circle offset is supported: boolean and multi-source operations refuse that conversion because near-tangent intersections can amplify its error. Erosion within the conversion uncertainty of a circle's disappearance threshold also refuses. Native polylines and circles with exactly representable endpoints retain the documented boolean and multi-ring support.

For bundled browser commands, create the SDK with `contourBackend: { wasmUrl: '/assets/kjcontour.wasm' }` (or `wasmBytes: localBytes`) and pass it to `createKJDrawEditor(host, { sdk })` or the workbench. All three contour commands inherit that host configuration, including approved command envelopes. Use `sdk.contourBackend` for matching read-only previews; configure each new SDK when reopening a drawing. Asset bytes and URLs are not embedded in saved drawings or command arguments.

## Contributing

Our mission is to make KJDraw the default open-source CAD engine for the AI era. Explore the [roadmap](https://github.com/KanJieTeam/kjdraw/blob/main/docs/roadmap.md) or [contribute](https://github.com/KanJieTeam/kjdraw#contributing).

Apache-2.0 · Built by [KanJieTeam](https://github.com/KanJieTeam)
