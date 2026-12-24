# Drawing review

Review a KJD revision before issuing a drawing. The audit, repair proposal, comparison and DXF check leave the document unchanged. Only an explicitly approved repair writes a revision.

```js
import {
  auditDrawing, planDrawingRepairs, applyDrawingRepairs,
  diffDrawings, renderDrawingDiff, verifyDrawingDXF,
} from '@kanjieteam/kjdraw'

const before = drawing.fork()
const issues = auditDrawing(drawing, { minSpacing: 0.5 })
const plan = planDrawingRepairs(drawing)

// Have the host show the exact proposed IDs and ask the reviewer.
if (plan.entityIds.length && await confirmRepairs(plan)) {
  await applyDrawingRepairs(drawing, plan, { approved: true })
}

const changes = diffDrawings(before, drawing)
const result = await verifyDrawingDXF(drawing)
if (!result.ok) console.error(result.issues)
```

Here `drawing` is a KJDocument and `confirmRepairs` belongs to the host application. Present the issues alongside the plan. Some issues require a drafting decision.

## Checks and scope

Each result has `code`, `severity`, `entityIds` and `message`. Geometry checks use drawing units. Set `spatial: false` to omit intersections, clearances and label collisions when reviewing a large command batch.

| Code | Meaning |
| --- | --- |
| `duplicate` | Same exact geometry in the same owner and layer for lines, circles, arcs, points and ordered polylines. Reversing a line still produces a warning. |
| `zero-length` | A line or straight polyline segment is at or below the length tolerance, which defaults to 1e-9. |
| `open-contour` | A polyline with at least three vertices has its closed flag unset. Open paths may be intentional. |
| `intersection` | Segments or circles cross, overlap or touch. A simple joint between line endpoints is allowed. |
| `clearance` | Positive separation is below `minSpacing`. The default of zero disables this check. |
| `label-overlap` | Projected text boxes for TEXT, MTEXT, ATTRIB or dimension labels overlap. Font metrics are approximate. |
| `invalid-label` | The text layout cannot be calculated. |
| `missing-association` | A dimension, hatch, leader, insert or clipping boundary has an unresolved reference. |
| `audit-truncated` | The check reached its candidate or issue limit. More issues may remain. |

The three error codes are `zero-length`, `invalid-label` and `missing-association`. Other built-in codes are warnings. Handle `audit-truncated` explicitly before treating a result as complete.

Spatial checks compare entities in the same owner at the same elevation. They cover flat XY lines, straight polyline segments and circles parallel to the XY plane. They skip bulged edges, splines, arcs and 3D projections. A table generator can give its grid lines a shared, nonempty `payload.reviewGridId`. This permits crossings between horizontal and vertical lines of that grid. Collinear overlap, duplicates and contact with other entities remain reportable.

A spatial grid indexes up to 64 buckets per shape. Oversized shapes use a separate bounded scan. `maxPairs` defaults to 1,000,000 candidate visits and `maxIssues` to 5,000 findings. The truncation warning is additional. For project-specific conventions, supply trusted rules returning an iterable of issues. The rules receive immutable, active entities and control their own computation cost.

```js
const issues = auditDrawing(drawing, {
  rules: [function* requireText(entities) {
    for (const entity of entities) {
      if (entity.type === 'TEXT' && !String(entity.payload.text).trim()) {
        yield { code: 'empty-text', severity: 'warning',
          entityIds: [entity.id], message: 'Enter the missing label' }
      }
    }
  }],
})
```

## Approving repairs

The plan lists exact zero-length LINE entities and redundant LINE or CIRCLE entities with matching direction, payload and drawing space. It preserves the first eligible copy. Different styles, reversed geometry, nonzero short segments and open paths remain available for manual review.

The planner skips locked, frozen and hidden layers, hidden entities, block definition contents, named or extended records, marked grid lines, generated non-DXF sources and known incoming ID references in record payloads, extensions, sources or document metadata. Review any links kept outside the document separately.

The SDK requires the original frozen plan object on the same live document and revision. It checks the candidates again inside the transaction queue. Recompute and reconfirm after any edit or reload. A successful repair returns the soft-deleted IDs. Undo and redo apply to the entire set. Empty proposals create no revision.

## Comparing versions

`diffDrawings(before, after)` compares active entities by KJD ID and complete record content. Its four arrays contain IDs. A soft deletion appears in `removed`. A newly created ID appears in `added` even if it reuses old geometry. Compare revisions that share KJD identity. Separate imports of one DXF may allocate different IDs.

```js
const changes = renderDrawingDiff(canvas, before, after)
```

The browser helper fits a single model-space frame to a sized HTML canvas. Added entities appear green, removed red, modified yellow and unchanged gray. It displays the current geometry of a modified entity and the previous geometry of a removal. The renderer uses the current document's resources. Removed block definitions, unsupported geometry and paper-space details may require inspecting the original drawing. Redraw after resizing. The return value includes the full document diff across owners.

## Local review reports

The [drawing review example](../examples/drawing-review/README.md) compares DXF or KJD files and writes an interactive HTML report with JSON and CSV exports. Choose semantic comparison for independent imports. Only use handle matching when both files share a drawing history. Layer filters disable previews because a rendered layout can include other layers. Resource information still covers the whole drawing. Check the report before sharing it.

## DXF readback

`verifyDrawingDXF(drawing)` writes and reads ASCII DXF through the SDK on an isolated revision. It returns `ok`, `sourceCount`, `reopenedCount` and `issues`. It checks record counts, handles, types, layer and owner names, reopened graph validity and unresolved associations. It also compares key geometry fields of lines, circles, arcs, points, text, polylines, dimensions and inserts. Dimension references are compared by source handle. Numeric comparisons allow 1e-9 absolute plus 1e-12 relative error.

DXF may add anonymous dimension picture blocks. The verifier reports their child count separately as `generatedPictureEntities` only for newly allocated `*Dn` blocks referenced by a matching dimension handle with the expected ordered primitive types. Existing block contents stay in the comparison.

This is an SDK consistency check. It does not establish compatibility with a specific CAD program, exact visual fidelity, every extended field or the validity of an engineering design. Use an independent reader for exchange acceptance.
