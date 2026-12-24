# Large DXF files in the browser

Pass the original File or Blob to the SDK. Both the embedded workbench and Playground use this path. The current drawing stays available until import succeeds. Press Escape in Playground to cancel the file open.

```js
import { createKJDrawSDK } from '@kanjieteam/kjdraw'

const sdk = createKJDrawSDK()
const controller = new AbortController()
cancelButton.onclick = () => controller.abort()

const drawing = await sdk.readDocument(file, {
  format: 'DXF',
  dxfWorker: 'auto',
  signal: controller.signal,
  onProgress({ phase, completed, total, unit }) {
    progress.textContent = [phase, completed, total ?? '', unit].join(' ')
  },
  onDxfPreview(segments) {
    // Each group contains x1, y1, x2, y2 in drawing units.
    // Draw into a temporary layer and discard the batch.
    drawWireframe(segments)
  },
})
```

Use `try/finally` around the read to remove custom previews on success, cancellation or error. A host can omit both callbacks. `readDocument` registers the finished drawing with the SDK. Release it with `sdk.closeDocument(drawing.id)` when closing a tab.

## Worker selection

- `'auto'` is the default. A browser File or Blob of at least 1 MiB uses a dedicated module Worker. An unavailable Worker or bootstrap failure falls back to the cooperative reader. A failed import after startup propagates its error without replaying the file.
- `true` requires a Worker, including for small inputs, text or bytes. The caller retains its byte buffer.
- `false` uses the cooperative reader. Large Blobs still use the sliced decoder.

Serve `src/dxf-reader.worker.js` with its relative module dependencies on the application origin. Bundlers need to preserve the module URL used by `new Worker(new URL(..., import.meta.url))`. Allow the worker origin in the host's content security policy. Drawing data stays in the browser.

## Preview and final drawing

The reader decodes 256 KiB slices. The first pass indexes definitions, ownership hints, handles and layout data, including sections after ENTITIES. It also emits a partial wireframe. The second pass imports complete records in order, keeping attached sequences together. Progress counts are per phase. Source and parse events can interleave. Reaching the last entity precedes validation and display.

The wireframe samples model-space LINE, CIRCLE, ARC and LWPOLYLINE geometry. Circular geometry uses chord approximations. Layer styling, block expansion, text, paper layouts and exact visibility are resolved in the final drawing. Preview batches contain up to 4,096 segments, with a maximum of 524,288 segments across a file. The built-in overlay keeps a 32,768-segment sample (1 MiB of coordinates) and coalesces paints on animation frames. It has no editable entities or undo history.

The worker transfers one JSON object map at a time, up to 512 objects per page. With a compatible KJCore WASM authority, each page enters native staging directly. The host reads the accepted state back in pages. Both paths validate a complete object graph before exposing a document. Cancellation releases the worker and any pending native import. Final validation yields between groups of objects. Native finalization, complex individual objects and fitting the full scene can still produce long frames.

The default read limits remain 64 MiB, 4,000,000 tags and 250,000 entities. Playground retains its 20 MiB file limit. Resident drawing objects, non-entity sections, large compound records and optional WASM memory still scale with content. The existing ASCII DXF compatibility scope applies.

## Reproduce the benchmark

Run from a checkout with dependencies and Chrome or Playwright Chromium installed. Set `KJDRAW_CHROME_PATH` for a local browser executable.

```sh
node scripts/benchmarks/dxf-browser.mjs --entities=100000 --worker=auto --runs=3 --out=worker.json
node scripts/benchmarks/dxf-browser.mjs --entities=100000 --worker=false --runs=3 --out=inline.json
node scripts/benchmarks/dxf-browser.mjs --entities=100000 --worker=auto --wasm --runs=3 --out=native.json
node scripts/benchmarks/dxf-browser.mjs --entities=120000 --worker=auto --out=larger.json
```

The fixture contains four lines for every circle. The script checks geometry, handles, rendered count, a local edit, undo, redo, unchanged geometry and worker cleanup. It measures the first partial canvas frame, completed SDK read, fitted drawing, frame gaps and edit latency. The SDK and optional WASM module load before the timer starts. The inline command measures the current cooperative implementation. For version comparisons use the same fixture hash, browser, viewport and machine.

V8 heap peaks are sampled separately in the page and worker. They can occur at different times and exclude graphics allocations and WASM linear memory. Forced-GC readings describe retained JavaScript memory at the stated checkpoints. These measurements do not represent total browser memory or performance on every drawing.
