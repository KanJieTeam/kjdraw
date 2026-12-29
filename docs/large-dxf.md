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

## Lower Manhattan recording

[Watch the browser at normal speed](https://kanjieteam.github.io/kjdraw/docs/media/lower-manhattan/) or inspect the [timing and geometry checks](media/lower-manhattan/run.json). The DXF was converted from eight [NYC Open Data](https://opendata.cityofnewyork.us/) datasets, including [building footprints](https://data.cityofnewyork.us/d/5zhs-2jue) and [roadbeds](https://data.cityofnewyork.us/d/i36f-5ih7). The video page links every source. It shows 107,213 individual line segments across 11 populated layers. This workload exercises line geometry. Drawings containing blocks, hatches or text may behave differently.

On one Windows laptop with Chrome 159 and an i9-13900HX, preview updates started 108 ms after the file input changed. The editor left its busy state after 4.576 s. Two animation frames later the elapsed times were 140 ms and 4.583 s respectively. The editor was already loaded and used Rust/WASM with a module Worker. Object snap was disabled before import. With snap enabled, hover can still trigger an expensive scan of the drawing. The recording keeps the import and edits at their original speed. Only the first 2.24 s of browser startup were trimmed.

The separate benchmark below uses generated geometry so repeated runs can compare the exact same inputs.

## Worker selection

- `'auto'` is the default. A browser File or Blob of at least 1 MiB uses a dedicated module Worker. An unavailable Worker or bootstrap failure falls back to the cooperative reader. A failed import after startup propagates its error without replaying the file.
- `true` requires a Worker, including for small inputs, text or bytes. The caller retains its byte buffer.
- `false` uses the cooperative reader. Large Blobs still use the sliced decoder.

Serve `src/dxf-reader.worker.js` with its relative module dependencies on the application origin. Bundlers need to preserve the module URL used by `new Worker(new URL(..., import.meta.url))`. Allow the worker origin in the host's content security policy. Drawing data stays in the browser.

## Preview and final drawing

The reader decodes 256 KiB slices. The first pass indexes definitions, ownership hints, handles and layout data, including sections after ENTITIES. It also emits a partial wireframe. The second pass imports complete records in order, keeping attached sequences together. Progress counts are per phase. Source and parse events can interleave. Reaching the last entity precedes validation and display.

The wireframe samples model-space LINE, CIRCLE, ARC and LWPOLYLINE geometry. Circular geometry uses chord approximations. Layer styling, block expansion, text, paper layouts and exact visibility are resolved in the final drawing. Preview batches contain up to 4,096 segments, with a maximum of 524,288 segments across a file. The built-in overlay keeps a 32,768-segment sample (1 MiB of coordinates) and coalesces paints on animation frames. It has no editable entities or undo history.

The worker transfers one JSON object map at a time, up to 512 objects per page. It can serialize one page ahead while waiting for the host to request it. With a compatible KJCore WASM authority, each page enters native staging directly. Recent kernels validate the staged graph in bounded steps and expose a byte range for synchronous UTF-8 decoding of each page. The host checks that range again on every read, including after memory growth. Earlier kernels still support indexed reads and synchronous final validation. Both paths validate a complete object graph before exposing a document. Cancellation releases the worker and any pending native import. Final validation yields between groups of objects. Native finalization, complex individual objects and fitting the full scene can still produce long frames.

The default read limits remain 64 MiB, 4,000,000 tags and 250,000 entities. The desktop Playground starts with a 20 MiB limit and can request a larger budget for one DXF. Resident drawing objects, non-entity sections, large compound records and optional WASM memory still scale with content. The existing ASCII DXF compatibility scope applies.

## Fit and paint once

The workbench and Playground fit a newly opened document before its first full paint. Direct canvas integrations can use the same path.

```js
await renderer.prepareDocument(drawing, { spaceId: null, signal })
renderer.setDocument(drawing, { fit: true, spaceId: null })
```

The optional preparation step leaves the current canvas intact. It yields while indexing the new space and honors an AbortSignal. A change to the revision or target space causes the renderer to rebuild the index when attached. Custom scene providers retain control of their own indexes.

Large model spaces prepare immutable records and entity order in short batches before the read resolves. The reader can still be cancelled at this stage. The renderer uses spatial buckets for small viewports and ordered scans for wide ones. Objects that cross the original drawing extent remain candidates outside the old bounds. The renderer preserves draw order, independent strokes, layer visibility and selection styling. See [incremental editing](incremental-kernel.md) for the edit and history paths.

## Reproduce the benchmark

Run from a checkout with dependencies and Chrome or Playwright Chromium installed. Set `KJDRAW_CHROME_PATH` for a local browser executable.

```sh
node scripts/benchmarks/dxf-browser.mjs --entities=100000 --worker=auto --fit-on-open --runs=3 --out=worker.json
node scripts/benchmarks/dxf-browser.mjs --entities=100000 --worker=false --fit-on-open --runs=3 --out=inline.json
node scripts/benchmarks/dxf-browser.mjs --entities=100000 --worker=auto --fit-on-open --wasm --runs=3 --out=native.json
node scripts/benchmarks/dxf-browser.mjs --entities=120000 --worker=auto --fit-on-open --wasm --out=larger.json
```

The fixture contains four lines for every circle. The script checks geometry, handles, rendered count, a local edit, undo, redo, unchanged geometry and worker cleanup. It measures the first partial canvas frame, completed SDK read, fitted drawing, frame gaps and edit latency. The SDK and optional WASM module load before the timer starts. The inline command measures the current cooperative implementation. For version comparisons use the same fixture hash, browser, viewport and machine.

Omit `--fit-on-open` to measure separate attach and fit calls. The initial canvas timer starts after reading and includes spatial index preparation when enabled. With Long Tasks API support, the report also shows the count, maximum duration and time above the 50 ms threshold for main-thread tasks. Load phases include waiting time. Compare `editableFrameMs` for end-to-end timing. In the 100,000-entity fixture, the close-up shows 24 objects. The script checks the visible count, point picking and box selection before and after moving a line out of view. Edit time includes the synchronous redraw of that viewport. A fit showing the entire drawing, full application refresh or edits with dependencies can cost more.

V8 heap peaks are sampled separately in the page and worker. They can occur at different times and exclude graphics allocations and WASM linear memory. Forced-GC readings describe retained JavaScript memory at the stated checkpoints. These measurements do not represent total browser memory or performance on every drawing.

## Desktop Playground

Save your work first. Choose **Open** and select a trusted ASCII DXF.
A file above 20 MiB and up to 64 MiB prompts for **Open once**. A smaller
DXF that reaches the ordinary entity or tag limit can offer the same choice.
Cancel to keep the current drawing, or press Escape during the read.
KJD and KJP still have the 20 MiB limit.

In the desktop Playground, DXFs of at least 1 MiB use one JavaScript document
store when the browser supports Workers. This avoids copying the object graph
into WASM and reading it back. The WASM geometry backend remains registered.
The inspector shows the document backend for the current file. Smaller files
and explicit SDK authority settings keep their usual behavior.

**Open once** also uses this single store and allows up to 1,000,000
input entities and 8,000,000 tags for that open only. These are upper bounds,
not promises of available memory. A dense file can use several GB of RAM.

For eligible large model-space LINE drawings, the JS Worker transfers coordinate
buffers, layer indices and source handles. The receiving document builds the editable
objects once and validates the complete graph before attachment. Mixed geometry,
unsupported attributes, complex ownership and native WASM imports retain the
ordinary page path. Performance on simple lines does not predict loading time for
blocks, text, hatches or other mixed drawings.

### Agent on a large drawing

Open chat on the imported drawing and query a page with `cad_read_drawing`.
Use `cad_query_drawing` with the returned revision and a small set of IDs
for the next step. A filtered query with a distant offset can still scan many
objects. A stale revision requires another read.

The drawing's total entity count no longer disables chat. Individual tools
retain their own budgets. Pattern discovery handles up to 250,000 HATCH
entities and text search up to 100,000 text entities. A move still targets at
most 64 objects including the expanded selection, and its preview must fit
the change and byte limits. Approval checks the entire drawing content, even
when only one line moves. The first proposal on a revision serializes records
in pages of 512 and computes the full SHA-256 and document fingerprint. Even
on the compact LINE path this is a full drawing pass and can take seconds.
Further proposals on the same revision reuse its binding. An edit or undo
requires a fresh binding. The canonical UTF-8 input for approval is capped
at 1 GiB and requires contiguous memory for Web Crypto. Manual editing stays
available if an Agent operation is declined.

### Embedded editors

After the user chooses a trusted large file, call
`await editor.open(file, { largeDxf: true, signal })`. The built-in DXF reader
requires a Worker by default for this option. It uses at most 64 MiB, 1,000,000
entities and 8,000,000 tags for this read. Smaller explicit budgets and a
configured native document authority still apply. The last editor releases a
large import when switching documents or disposing. Save edits first.

For the built-in picker, pass `confirmLargeDxf` when creating the editor.
Only a return value of `true` grants a one-file increase. The callback receives
`fileName`, `bytes`, `reason` (size, entity or tag) and a cancellation signal.
Unconfigured hosts retain their defaults. The reader still parses the complete
file. A sampled preview can appear before editing is available.

The embedded SDK workbench displays
progress for each phase, labels sampled previews and supports cancellation
during import and spatial indexing. The entity count can finish before
document validation and indexing are complete.

### Reproduce a one-million-line desktop open

Run in a checkout with Playwright Chromium installed, on a machine with
sufficient free memory. The fixture is generated in the browser. No drawing
or model service is needed.

```sh
KJDRAW_DESKTOP_MILLION=1 npx playwright test tests/browser/playground-large-dxf.spec.mjs --project=chromium
```

This test uses the Playground file input, confirms the expanded budget,
zooms in, checks pointer feedback, creates a line and undoes it. It also
reads the first and last pages through the actual chat tools, checks revision
rejection, and opens a replacement drawing. Add `KJDRAW_DESKTOP_EDIT=1` to
preview a move of the last line, approve it in the UI, check both endpoints,
undo, and check the original coordinates. These checks use no model provider.
Use `KJDRAW_DESKTOP_AGENT=1` in place of `KJDRAW_DESKTOP_MILLION=1` to test
250,001 lines in a file smaller than 20 MiB, including the retry prompt.
Timing starts on confirmation, after the initial limit check.

[The separate workbench benchmark](interactive-performance.md) measures
camera movement in a fixed local view after the file has loaded.

## Pan, zoom and snap on mixed drawings

During import the workbench prepares the mixed drawing's snap index alongside
the scene. On large model-space drawings the workbench can reuse a raster
preview during middle-button drags and wheel zoom. Detail may soften while
the camera moves. After release or a pause in scrolling the renderer draws
the vector view again. Snapping uses geometry. Printing and direct SDK
renders do not use this temporary view. Fit-to-drawing can still require a
full redraw.

For changes that must retain original DXF records, see
[coordinate edits and recovery copies](dxf-compatibility.md#choose-how-to-save-an-imported-drawing).
