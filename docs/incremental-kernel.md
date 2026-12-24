# Batched KJD import and incremental editing

The KJCore document backend accepts object batches and can commit a change to one object without sending the whole drawing across the WebAssembly boundary. Existing KJD files and the document model version stay unchanged.

## Use the SDK

Pass a document authority to the SDK. With a compatible KJCore module the SDK automatically batches new bindings and uses object deltas for eligible commits, undo and redo. Applications that use a JavaScript-only document need no new configuration.

```js
import { createKJCoreDocumentAuthority, createKJDrawSDK } from '@kanjieteam/kjdraw'

const { instance } = await WebAssembly.instantiateStreaming(fetch('/kjcore/kjcore.wasm'))
const sdk = createKJDrawSDK({ documentAuthority: createKJCoreDocumentAuthority(instance) })
const doc = sdk.createDocument({ units: 'millimeter' })
try {
  const line = await sdk.executeCommand('CREATE', {
    type: 'LINE', payload: { start: [0, 0], end: [100, 0] },
  })
  await sdk.executeCommand('MOVE', { id: line.id, dx: 4, dy: 2 })
  await doc.undo()
  await doc.redo()
} finally {
  sdk.closeDocument(doc.id)
}
```

Serve [kjcore.wasm](../web/public/kjcore/kjcore.wasm) at the URL used by your application with MIME type `application/wasm`. On this repository's development server the path is `/web/public/kjcore/kjcore.wasm`.

## Control the import

`document.objectBatches(512)` captures one revision. It returns a detached envelope in `metadata`, the total `objectCount` and a single-use iterable named `batches`. Each item is an object map keyed by ID. The envelope contains **all** root properties except `objects`, including the revision history. A custom producer can provide the envelope and each map as a JSON string. Split at record boundaries, never at arbitrary byte offsets.

```js
import { openKJCoreDocumentBatchStream } from '@kanjieteam/kjdraw'

async function validateStream(instance, metadata, objectCount, batches, signal) {
  const session = await openKJCoreDocumentBatchStream(instance, {
    metadata, objectCount, batches, signal,
  })
  try {
    session.validate()
    return session.revision
  } finally {
    session.close()
  }
}
```

- Use `openKJCoreDocumentBatches` for synchronous input. The asynchronous variant also accepts an async iterable. Pass the same abort signal to an I/O producer so it can stop its own reads.
- References can span batches. Duplicate keys, inconsistent IDs, empty batches, incorrect counts and invalid final graphs fail the import. A failed or cancelled import releases staging without publishing a session.
- `session.readState()` builds a JS snapshot from pages of at most 512 records. `session.serialize()` still returns a complete KJD string. A page limit counts objects, so one large object or a large envelope can still use substantial memory. The final graph must fit in memory.
- The SDK automatically selects full import on a legacy backend. Direct callers of the new batch functions need a module with all four import exports. The low-level functions reject an unsupported module before consuming the producer.

## Update rules

Delta version 1 sends document identity, next revision, one new history record, and a map of complete changed records. A null map value is a hard deletion. Changed header and metadata are optional. Changes to tables, spaces, resources or other unsupported root fields use the complete commit path. Ordinary edits can also change owner records, for example a block's ordered member list.

Rust checks the expected base revision, appends one record, validates the resulting graph, and restores the prior values on failure. The SDK verifies the normalized receipt before adopting the new revision. If a write result is uncertain the SDK detaches the backend and preserves the last confirmed local state. Reconcile before reconnecting. Never replay an uncertain write automatically. Custom authority implementations continue to use complete candidate verification.

A validated KJCore session can reuse graph checks when a primitive replacement preserves identity, ownership, handle, layer and other graph dependencies. The native session owns the validated graph. Structural changes and plain mutable Rust documents still use full validation. Fingerprints are computed lazily and invalidated after successful writes.

The SDK keeps up to 1,024 replaced LINE and CIRCLE records over a shared base registry. A structural write or a larger transaction can materialize a private registry. Undo, redo and forked documents keep their own view of the geometry. Snapshot and serialization APIs still return complete drawings.

When the SDK verifies in-place changes with stable membership, the `document:change` event includes a frozen `changedEntityIds` array. Consumers should invalidate their scene if the array is absent or an edit changes a dependency outside their space. The built-in renderer updates spatial buckets in draw order and can rebuild after extensive edits outside the original bounds. Performance depends on visible content and referenced geometry.

See [large browser drawings](large-dxf.md) for the DXF worker, first render and interactive benchmark.

## Reproduce the checks

From the repository root with Node 22+, the locked development dependencies and Rust's `wasm32-unknown-unknown` target installed, run

```sh
npm run build:wasm
cargo test --locked --workspace --manifest-path runtime/kjcore-rs/Cargo.toml
node --test packages/kjdraw-sdk/test/incremental-kernel.test.mjs
npm run test:browser -- tests/browser/incremental-kernel.spec.mjs
node scripts/benchmarks/incremental-kernel.mjs 100 1000 10000
```

The benchmark uses synthetic lines, the same WASM build and identical initial drawings for both paths. It disables the optional exports for the full-transfer control. One edit warms each path. The next five edits alternate execution order. The script reports median elapsed time and request bytes, then checks undo and redo. All eight serialized revisions must match. Times include SDK and kernel work but exclude rendering, filesystem access and the comparison itself. Request sizes exclude response bytes.
