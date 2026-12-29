# Pick a region and measure its net area

Open **Drawing inspection** and run region analysis on the selected geometry.
Pick a face in the preview or choose it from the list. Check its area and hole
count before adding a solid hatch. The original geometry stays editable.
Undo removes the hatch in a single step. Read-only hosts can inspect faces.

## Try it with the SDK

On this branch, import the functions from the SDK entry point. The example
assumes a document with a 40 × 30 mm rectangle, a divider at x = 20 mm and a
circle of radius 5 mm centered at (10, 15). The lower left corner is (0, 0).

```js
import { extractRegions, regionAt, fillRegion } from '@kanjieteam/kjdraw'

async function hatchLeft(document) {
  const report = await extractRegions(document, { expectedRevision: document.revision })
  const face = regionAt(report, [1, 1])
  if (!face) return
  console.log(face.netArea, face.holes.length, face.sourceEntityIds)
  await fillRegion(document, report, face.id)
}
```

This produces three bounded faces. The left side measures 600 − 25π ≈ 521.46 mm²,
the right side 600 mm² and the disk 25π mm². The disk is a separate face.
Choosing which faces represent material is up to the caller.

- Supply `ids` to limit analysis to a selection. The default scans model-space lines,
  arcs, circles and polylines. Use a small selection on a large drawing.
- A pick outside the bounded faces returns `null`. A boundary pick is ambiguous
  and throws. Open gaps stay open. Handle a failed extraction separately from
  a successful result with zero bounded faces.
- `verified_checked` covers the checks in `checksPassed`. Areas use the returned
  floating-point rings in squared drawing units. A report does not certify all
  input geometries or the precision of an exported file.
- A fill rechecks the report and creates one editable SOLID HATCH. Touching
  holes may be measurable but unsafe to hatch. After an edit, extract again.

## Embed a cancellable region preview

For a read-only panel, pass live getters for the active document and selected
IDs. Keep the selection order stable. The example requires a module worker
even for small selections. Omit `regionWorker` to use automatic mode.

```js
import { openDrawingInspection } from '@kanjieteam/kjdraw'

function inspectSelection(root, getDocument, getSelection) {
  const controller = new AbortController()
  openDrawingInspection({
    root, getDocument, getSelection,
    view: 'network', preview: true, regionWorker: true,
    signal: controller.signal,
  })
  return () => controller.abort()
}
```

Call the returned function when the host unmounts. **Cancel analysis** stops
the worker and keeps the panel open for a retry. Closing the panel also stops
the worker. A different document, revision or selection invalidates the
preview. Reopen the panel on the current selection. Omitting `apply` hides
write actions. The editable workbench rechecks the selected region on the
current document before creating a hatch. Cancellation applies to analysis,
not an edit already submitted for commit.

The inspector automatically starts its local module worker at 64 selected
objects or an estimated 64 vertices. Selected records travel in batches of
up to 128 objects. The worker receives geometry and original DXF arc angles
without the editor, document history or unselected objects. Serve
`drawing-region.worker.js` and its module dependencies with the SDK, and
allow the worker URL in the site's content security policy. If a worker
cannot start, automatic mode falls back to local analysis. Set
`regionWorker: true` to report startup errors instead, or
`regionWorker: false` for foreground-only analysis.

The host thread still copies selected records, builds the SVG and checks
picks. Large individual polylines and dense output can therefore still
affect interaction. Calls to `extractRegions` outside this panel retain their
existing execution model.

## Read-only agent tools

The full session tool set exposes `cad_extract_regions`, `cad_region_at`,
`cad_holes_of` and `cad_net_area`. Reuse the same document revision and selection
when querying a region ID. These queries do not infer room names or create fills.

## Reproduce the checks

```sh
npx playwright test tests/browser/drawing-inspection-regions.spec.mjs --project=chromium
node --test tests/planar-drawing-regions.spec.mjs tests/planar-region-fill.spec.mjs tests/agent-region-tools.spec.mjs tests/planar-document-split.spec.mjs
```

The document split suite also injects invalid intermediate results to exercise
the checks. Those cases measure detection of deliberate faults.
