# Reviewing a proposal after a manual CAD edit

A proposal is tied to the exact drawing revision it previewed. If an engineer moves a hole while an assistant is proposing another move, `session.approve` returns `KJDOCUMENT_REVISION_CONFLICT` before executing the stale command. For supported explicit edits the session retains the pending preview for inspection. Other proposals keep their existing command-specific preflight checks and may be consumed on an approval attempt.

Use `cad_review_proposal` in a full Agent session or the same full MCP stdio session. Supply its `planId` and the **current** drawing revision. The read returns `previewRevision`, `revision`, `status`, `changedTargets`, `commandChanged` and `canRepreview`. For example, changing a circle center produces a change such as `{ id: "left", type: "CIRCLE", change: "edited", fields: ["center"] }`.

The comparison covers entity types, removals and top-level payload fields in the original preview’s `before` list. Unrelated edits, owner or layer policy changes and changed dependencies may leave that list empty. Any revision change still prevents approval. Use the same in-memory session, since a new process cannot recover pending previews from a ledger. Stdio inspects the document loaded by its host and does not watch external file changes.

## Host workflow

Assume the host already has a bound `session`, its `document`, and an active unbound `planId`. After a manual edit, show the engineer the comparison. On their request, create a fresh preview.

```js
const revision = document.revision
const review = await session.call('cad_review_proposal', { planId, expectedRevision: revision })
if (!review.ok) throw new Error(review.error.message)
console.log(review.value.changedTargets)

if (review.value.canRepreview) {
  const next = await session.repreview(planId, revision)
  if (!next.ok) throw new Error(next.error.message)
  // Display next.value.preview and request a new, independent review.
  console.log(next.value.planId, next.value.preview)
}
```

Only explicit-ID move, rotate, scale and circle-radius proposals support this shortcut. Relative moves start from the current position. A radius request remains absolute. Re-preview validates the original request against current edit permissions, units and geometry. A changed command, missing target, changed target type or selection-set request requires a new request. Persisted tasks retain their separate approval path.

Only the authenticated host can reject the old plan with `session.reject(planId, reviewerId)` or approve the newly reviewed ID with `await session.approve(newPlanId, reviewerId)`. Re-preview itself never changes the drawing. If the drawing changes again, repeat review. After approval, one `await document.undo()` restores the state immediately preceding that command, preserving the prior manual edit.

Run `node --test tests/agent-handoff.spec.mjs` to exercise the real SDK session and MCP stdio host.
