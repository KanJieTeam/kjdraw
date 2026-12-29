# Import a converted DWG

KJDraw delegates DWG conversion to an explicitly configured provider. The host
chooses the converter, its deployment and its data handling. KJDraw reads the
returned DXF or KJD. Native DWG writing is unavailable.

```js
import { createDwgConversionFileAdapter, getDwgConversionProvenance } from '@kanjieteam/kjdraw'

async function openForReview(provider, source, signal) {
  const adapter = createDwgConversionFileAdapter({ provider })
  const document = await adapter.read(source, {
    targetFormat: 'DXF', rejectApproximations: true, signal
  })
  return { document, conversion: getDwgConversionProvenance(document) }
}
```

The optional `rejectApproximations` flag stops import if the converter reports
approximated geometry. The default retains these diagnostics in the provenance.
Review warnings separately. Empty diagnostics cannot prove that all entities
survived conversion. The byte hashes identify the input and converted files.

The DXF envelope check accepts leading group 999 comments and CRLF pairs,
rejects nested or unnamed sections and requires a final EOF. The reader
retains responsibility for geometry interpretation. For a delivery check,
reopen the exported DXF independently and compare units, entity counts,
coordinates, circular segments, holes and the intended edits.

Run `node --test packages/kjdraw-sdk/test/dwg-conversion.test.mjs` to check
the adapter contract using synthetic provider responses. The test does not
require a commercial converter.
