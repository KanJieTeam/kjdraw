# Parametric mounting plates

Use a millimeter drawing to create a rectangular plate, label its holes and build a coordinate schedule. The width and height dimensions reference the plate outline. Editing a circle or its coordinate cells updates the drawing and diameter counts in the same undo step.

## Create a plate and edit one hole

```js
import { KJDocument, applyPlateOperation, readPlate } from '@kanjieteam/kjdraw'

const doc = KJDocument.create({ units: 'millimeter' })
await applyPlateOperation(doc, {
  kind: 'create', id: 'P01', width: 240, height: 120,
  rows: 2, columns: 3, margin: 18, diameter: 12, origin: [10, 20]
})
const revision = doc.revision
await applyPlateOperation(doc, {
  kind: 'moveHole', id: 'P01', hole: 2, x: 124.5, y: 40
}, revision)
await applyPlateOperation(doc, {
  kind: 'setDiameter', id: 'P01', holes: [2, 4], diameter: 16
})

const reopened = KJDocument.open(doc.serialize())
const second = readPlate(reopened, 'P01').holes[1]
await reopened.transact('Edit H02 X', tx => {
  tx.updateObject(second.rowIds[1], { payload: { text: '123.25' } })
})
console.log(reopened.getObject(second.entityId).payload.center) // [123.25, 40, 0]
console.log(readPlate(reopened, 'P01').quantities.map(q => [q.diameter, q.count]))
// [[12, 4], [16, 2]]
await reopened.undo() // H02 returns to [124.5, 40, 0]
await reopened.redo()
```

## Editing rules

Hole numbers start at 1 and run left to right, then bottom to top. Coordinates are absolute in the XY plane. The origin is the lower-left corner and defaults to `[0, 0]`. The margin measures from the plate edge to the outermost grid center on each axis. A single row or column is centered on that axis. The default margin is the greater of 55% of the diameter and one eighth of the shorter side.

| Operation | Effect |
| --- | --- |
| `create` | Creates the outline, dimensions, circles, labels, a schedule with up to 16 holes per panel and a count for each diameter. |
| `update` | Changes width, height, rows, columns, margin or default diameter. Grid centers follow the new layout. Manually moved centers keep their absolute coordinates until returned to their grid point. Supplying a diameter resets all hole diameters. |
| `moveHole` or `editRow` | Sets the absolute X and Y of one numbered hole. Both operations keep the circle, label and schedule synchronized. |
| `setDiameter` | Changes the diameter of a nonempty list of distinct hole numbers and refreshes counts. |

`readPlate(doc, id)` returns a detached snapshot, returns `null` for a missing plate and throws on conflicting geometry or broken component links. Each hole has a circle `entityId`, a `labelId` and four `rowIds` in the order hole number, X, Y and diameter. Use these IDs to select components. Surviving hole numbers keep their IDs across grid changes. Shrinking the grid removes trailing numbers.

You can also use the SDK's `MOVE` command on a circle or edit its center or radius in a transaction. The X, Y and diameter cells accept numeric text in millimeters. A conflicting change to the same value from both the circle and the table rejects the transaction. Use plate operations for outline and grid changes.

## Transactions and limits

Pass the revision used to prepare an edit as the third argument to `applyPlateOperation`. A stale revision aborts the edit. The default is the current revision at call time. For a single undo step across multiple operations, call `applyPlateInTransaction(tx, op)` inside one `doc.transact` callback.

- Use a unique ID of 1 to 48 ASCII letters, digits, hyphens or underscores, beginning with a letter or digit. JavaScript prototype names are reserved.
- Use 1 to 64 rows and columns with at most 256 holes per plate. Dimensions must be finite, positive and at most 1,000,000 mm. Each origin coordinate must lie within ±10,000,000 mm.
- Twice the margin must be less than the shorter side. Hole edges must clear the outline and other holes on the same plate. Check manufacturability and clearance to other components separately.
- Generated parts use the current layer on creation. Edits to parts on locked, hidden or frozen layers fail.

## Save and exchange

Save a KJD with `doc.serialize()` to retain parameters and live associations after reopening. DXF exports ordinary editable polylines, dimensions, circles, lines and text. Reimporting the DXF provides these graphics without the KJD plate recipe.

Run `node --test packages/kjdraw-sdk/test/engineering-plate.test.mjs` from the repository root to check the JS and WASM paths.
