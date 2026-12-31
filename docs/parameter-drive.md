# Dimension-driven editing

[Open the pavilion sample](../examples/parameter-drive/index.html) · [中文示例](../examples/parameter-drive/index.html?lang=zh-CN)

Run `node scripts/serve.mjs` from the checkout and open `/examples/parameter-drive/` on the local server.
The sample is an original schematic. Set the diameter from 12 to 40 metres.
Preview the roof beams and the section, then apply the edit. The horizontal projection on
one side falls from 26 to 12 metres. Undo returns both views and their dimensions to their starting geometry.

## In an embedded editor

Select a line or circle first, then select any dependent entities. Open **Parameters**
from the workbench or call `editor.workbench.openParameters()`. For an existing design, select
the design and enter values. The preview runs on a detached document. Dashed geometry shows
the original. The solid outline shows proposed geometry. The preview uses a local origin and
draws lines, circles, polyline segments including bulge arcs, and aligned dimensions with
extension lines and arrows. Read dimension changes below the preview. It does not render
all CAD annotations, fills or styles.

A new binding records the existing shape. It requires a supported relationship already
satisfied by the selection. The parameter update is a separate undoable operation.
Changing a field invalidates the previous preview. A revision change requires a new review.
Read-only and paper-space views cannot apply edits. To stop driving a design, confirm **Unlink**.
It keeps the current geometry, including any manual edits, and supports undo. Save in KJD
or a KJP containing the KJD to preserve bindings. DXF carries the resulting geometry only.

## SDK example

```js
import {
  KJDocument, dimensionDriveDefinition, createDesignRelations, updateDesignRelations,
} from '@kanjieteam/kjdraw'

const doc = KJDocument.create({ units: 'millimeter' })
await doc.transact('Rings', tx => {
  for (const [id, radius] of [['outer', 20], ['inner', 14]]) {
    tx.createEntity('CIRCLE', { center: [0, 0, 0], radius }, { id })
  }
})
const definition = dimensionDriveDefinition(doc, {
  driverId: 'outer', min: 7, max: 50,
  dependents: [{ id: 'inner', relationship: 'concentric' }],
})
await doc.transact('Bind rings', tx => createDesignRelations(doc, tx, 'Rings', definition, 'rings'))
await doc.transact('Resize', tx => updateDesignRelations(doc, tx, 'rings', { radius: 30 }))
console.log(doc.getObject('inner').payload.radius) // 24
await doc.undo()
```

Use the SDK from this checkout until the matching version is published.
These directed planar bindings use the existing design relation engine and support up to 64
entities including the driver. They do not solve arbitrary simultaneous equations.

| Driver | Relationship | Preserved geometry |
| --- | --- | --- |
| Line length | parallel, perpendicular | Start, direction and signed length ratio |
| Line length | alignedDimension | Matching endpoints in driver order, with updated measurement |
| Circle radius | concentric | Centre and radial gap |
| Circle radius | externalTangent | Follower radius and side of contact |
| Circle radius | lineTangent | Segment length and side, with contact on the segment |

## Host integration checks

- `createEntityBatch` runs inside a caller-owned transaction. Supply explicit `replaceIds` to replace editable model entities. The document must own this exact transaction, even if another open copy has the same ID and revision. Let errors abort the transaction.
- Use `listEntityIds` and `listEntityPayloadFields` for narrow reads. `copyEntitiesProgressively` captures one revision and can be cancelled. For import provenance, `getNativeDxfTableRecords` and `someEntitySourceTag` can only report records retained at import.
- `serializeObjectBatches` and `openObjectBatches` support partitioned object data. Use `openBytes` for a complete KJD byte buffer.
- `prepareKjpPackage` snapshots project entries and returns a replayable chunk stream for writing backups. Inputs and archive parts still occupy memory. When writing through a browser file handle, abort the writable stream on error and close only after all chunks succeed.
- `KJCoreWorkerDocumentSession` connects a host-owned transport to the document. A lost acknowledgement can leave the remote revision uncertain. Reopen or resynchronize before further edits.
- `locateNativeDxfObjects`, `nativeMultiLeaderErasePlans` and `eraseNativeMultiLeaders` operate on supported DXF text. Only use deletion plans for the exact source that produced them. Keep the original when references cannot be resolved.

Run the targeted suites from the repository root after installing development dependencies.

```sh
node --test tests/dimension-drive.spec.mjs tests/batch-backup-compat.spec.mjs tests/native-dxf-compat.spec.mjs tests/worker-document-compat.spec.mjs tests/document-context.spec.mjs tests/document-native-fields.spec.mjs tests/document-entity-copy.spec.mjs
npx playwright test tests/browser/parameter-panel.spec.mjs --project=chromium
```

To exercise a 100,000-line synthetic project in Chromium, run the following from PowerShell.
The test interrupts a replacement, compares the previous file byte for byte, reopens the
project and verifies a linked edit and undo. A normal run uses 5,000 lines.

```powershell
$env:KJDRAW_BACKUP_ENTITIES='100000'
npx playwright test tests/browser/project-opfs.spec.mjs --project=chromium
```
