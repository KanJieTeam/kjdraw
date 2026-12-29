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

## Read-only agent tools

The full session tool set exposes `cad_extract_regions`, `cad_region_at`,
`cad_holes_of` and `cad_net_area`. Reuse the same document revision and selection
when querying a region ID. These queries do not infer room names or create fills.

## Reproduce the checks

```sh
node --test tests/planar-drawing-regions.spec.mjs tests/planar-region-fill.spec.mjs tests/agent-region-tools.spec.mjs tests/planar-document-split.spec.mjs
```

The document split suite also injects invalid intermediate results to exercise
the checks. Those cases measure detection of deliberate faults.
