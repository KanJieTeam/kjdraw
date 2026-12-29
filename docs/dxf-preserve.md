# Edit literal DXF text in the original byte stream

Use this narrow operation to change a known TEXT label while preserving original line endings, comments, unknown entities and every byte outside the selected group 1 values. Supply the original file bytes. A document that has already been re-exported cannot reconstruct the original bytes.

## Browser panel

```ts
import { createDXFTextPanel } from '@kanjieteam/kjdraw'

const panel = createDXFTextPanel(document.querySelector<HTMLElement>('#text-edit')!, {
  locale: 'en', theme: 'light',
})
// Call panel.reset() to clear the file or panel.dispose() when unmounting.
```

Choose the original DXF, enter its hexadecimal TEXT handle, then copy the current label exactly, including spaces. Enter a new label and select **Preview**. Review the old and new text, then select **Download copy**. The panel prepares a local Blob and never uploads the document or writes to the source file. Changing an input invalidates the download. The panel works independently of an editor and does not include edits from an active document. Use `locale: 'zh-CN'` and `theme: 'dark'` for Chinese and dark mode.

## SDK batch review

```ts
import { applyDXFTextPatch, previewDXFTextPatch } from '@kanjieteam/kjdraw'

const plan = await previewDXFTextPatch(new Uint8Array(await file.arrayBuffer()), [
  { handle: 'AF', expectedText: 'COLUMN 1', text: 'COLUMN 2' },
])
// Show plan.edits and the input and output digests to the reviewer.
// Store the reviewed plan on the trusted host until the reviewer approves it.
if (await approve(plan)) {
  const current = new Uint8Array(await file.arrayBuffer())
  const copy = await applyDXFTextPatch(current, plan)
  await saveAsNewFile(copy)
}
```

The host supplies `file`, `approve` and `saveAsNewFile`. Use source handles from the original file. An internal entity ID or an assigned handle from a later export can differ. Preview and apply each re-scan the candidate to check the targeted values. Apply verifies the source and output digests. These checks detect changes and do not grant approval. A rejected batch produces no output.

## Limits

- ASCII DXF containers with an explicit R14 through 2018-family header, including AC1032 files with 2024 labels. Up to 64 MiB input and output, 8 million tags, 256 unique targets. The operation allocates both source and result buffers.
- Only plain, nonempty, single-line TEXT values in ENTITIES. Each old and new label can use up to 255 encoded bytes. Pre-2007 edits require ASCII. Later files require UTF-8.
- Unsupported targets include block definitions, MTEXT, ATTRIB, field expressions, formatting escapes, extension dictionaries, duplicate handles and ambiguous values. These cases should be handled separately.
- The check verifies the selected raw values and preserves unrelated bytes. It cannot certify visual fit, fonts, associative field updates, unrelated object validity or third-party application behavior. Keep the original and verify the copy in the intended CAD application.
