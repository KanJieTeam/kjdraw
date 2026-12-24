# Draw from a table

Start with [plate.csv](../examples/engineering/plate.csv) and [revise.json](../examples/engineering/revise.json). Run these commands from a source checkout with Node.js 22 or newer. Each output directory must be new. With the SDK installed, use `kjdraw` in place of `node packages/kjdraw-sdk/bin/kjdraw.mjs`.

```sh
node packages/kjdraw-sdk/bin/kjdraw.mjs batch examples/engineering/plate.csv initial
node packages/kjdraw-sdk/bin/kjdraw.mjs batch examples/engineering/revise.json revised --base initial/drawing.kjd
node packages/kjdraw-sdk/bin/kjdraw.mjs diff initial/drawing.kjd revised/drawing.kjd
node packages/kjdraw-sdk/bin/kjdraw.mjs audit revised/drawing.kjd
node packages/kjdraw-sdk/bin/kjdraw.mjs batch examples/engineering/plan.csv workshop
```

Each batch writes an editable **drawing.kjd**, **drawing.dxf**, **drawing.svg**, **print.html** and **report.json**. Open the print page to preview or save a PDF from your browser. The plot fits the model on A3. Elevated points retain Z in KJD and DXF and project onto XY for plotting. The report lists projected point IDs, drawing changes, [audit findings and DXF verification](drawing-review.md). Review warnings before using a drawing. A drawing audit error or failed DXF verification stops the batch before creating files.

Use a visible, unlocked and printable model layer. Hidden content is excluded from the fitted plot window. The CLI rejects changes to non-printable entities. Compare successive revisions of the same KJD. Separately generated primitive drawings receive different entity IDs even when their coordinates match.

## Data format

Use a UTF-8 CSV or TSV header, a JSON array of flat objects, or a single visible worksheet in an XLSX file. Use literal text and numbers. XLSX needs Python 3.9+ on PATH or an executable path in `KJDRAW_PYTHON`. Export values first if the workbook has formulas, hidden rows or columns, merged cells or macros. The converter reads raw numbers and ignores display formats. Store identifiers with leading zeroes as text.

Every row has a case-sensitive `kind`. Leave unused cells empty. New documents use millimeters. Dimensions and coordinates are in model units.

| kind | Fields |
| --- | --- |
| line | x, y, x2, y2 |
| circle | x, y, radius |
| room, equipment | x, y, width, height and optional label, textHeight |
| point | x, y and optional z, label, textHeight |
| create | id, width, height, rows, columns, diameter and optional margin and origin pair x, y |
| update | id and one or more of width, height, rows, columns, diameter, margin |
| moveHole, editRow | id, hole, x, y in absolute coordinates |
| setDiameter | id, holes (one-based numbers separated by `|`), diameter |

The [workshop sample](../examples/engineering/plan.csv) draws a room, two pieces of equipment and two labeled points. The [plate operations](engineering-plate.md) update the same drawing across batches when you supply the previous KJD with `--base`. Keep that file to preserve links between holes and table rows.

Input limits are 4 MiB, 10,000 data rows, 64 columns, 2,048 characters per text cell and 64 plate operations per batch. XLSX conversion also bounds individual XML parts and converted JSON to 4 MiB. Split larger tables into batches.

## Use the SDK

```js
import { parseDrawingData, applyDrawingData } from '@kanjieteam/kjdraw'

const rows = parseDrawingData('kind\tx\ty\tz\npoint\t100\t200\t12.5', 'tsv')
await applyDrawingData(drawing, rows, { expectedRevision: drawing.revision })
```

The SDK accepts `csv`, `tsv` (including Excel paste) and `json`. Workbook conversion is a CLI feature. A batch is one undoable transaction. Unknown operations, invalid rows and stale revisions prevent the entire commit. An optional AbortSignal is checked between rows.

To add your own operation, supply trusted synchronous callbacks in `recipes`. The [crosshair example](../examples/engineering/custom-recipe.mjs) draws two marks as four editable lines in one revision. Run `node examples/engineering/custom-recipe.mjs` to try it. Callbacks have application privileges. Only register code you trust and keep side effects within the transaction. Tables contain data only and cannot register functions or replace built-in operations.
