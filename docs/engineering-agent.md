# Review an AI-proposed mounting plate edit

A host can opt in to the [mounting plate Skill](../skills/kjdraw-mounting-plate/README.md) for a millimeter document. The agent reads the drawing, inspects one named plate and proposes one operation. The host shows the actual geometry and schedule to an authenticated reviewer. Approval commits a single undoable revision.

## Register with the SDK

Register once **before** constructing a full session. The session supplies its tool definitions to the existing runner. Keep the SDK, document, approval methods and reviewer identity on the trusted side of your application.

```js
import {
  createKJDrawSDK, KJAgentToolSession, registerPlateAgent, runKJAgentTask
} from '@kanjieteam/kjdraw'

const sdk = createKJDrawSDK()
const document = sdk.createDocument({ units: 'millimeter' })
const unregister = registerPlateAgent(sdk)
const session = new KJAgentToolSession(sdk, document)

async function requestEdit(model, prompt, reviewerId, showReview) {
  const run = await runKJAgentTask({
    session, model, prompt,
    toolNames: ['cad_read_drawing', 'cad_read_plate', 'cad_propose_plate'],
    expectReadEvidence: true, expectProposal: true
  })
  if (run.status !== 'awaiting-approval') return run

  const plans = run.outputs
    .filter(output => output.name === 'cad_propose_plate' && output.result.ok)
    .map(output => output.result.value)
  if (plans.length !== 1 || run.proposalIds.length !== 1 ||
      plans[0].planId !== run.proposalIds[0]) {
    for (const id of run.proposalIds) session.reject(id, reviewerId)
    throw new Error('Request a single plate edit for review')
  }

  const plan = plans[0]
  let approved = false
  try {
    approved = (await showReview(plan)) === true
  } finally {
    if (!approved) session.reject(plan.planId, reviewerId)
  }
  if (!approved) return { status: 'rejected' }
  const result = await session.approve(plan.planId, reviewerId)
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}
```

Supply a `KJAgentModel` and the [Skill instructions](../skills/kjdraw-mounting-plate/SKILL.md) through your host. For example, ask it to create A1 at the origin, 200 × 120 mm, with two rows of three Ø10 holes and a 20 mm edge margin. After approval, ask it to move hole 2 to (110, 28) mm. Call `requestEdit` separately for each prompt on the same document. Use `unregister()` after resolving pending proposals when the host no longer needs the tool.

## What the reviewer sees

Render `plan.preview.before` and `plan.preview.after` together with the operation in `plan.arguments.plateOperation`, the plate ID and the expected document revision. Show the schedule, quantities, ID changes and warnings from `plan.engineeringEvidence`. In the second request the circle, label, X cell and Y cell change. All other drawing entities retain their values. Repeat the checks against the returned receipt's `engineeringEvidence` before reporting success.

Both the preview fork and the committed document must pass structural validation. The tool compares circles with their schedule, checks the entity diff against the plate's managed IDs, and audits changed entities using `auditDrawing` with spatial checks disabled. The receipt follows a comparison of the live geometry and fingerprint with the preview. At most 16 warning details accompany the warning count. Use a separate review for drawing-wide clearances or manufacturing suitability.

## Tool contract

| Call | Arguments and behavior |
| --- | --- |
| `cad_read_drawing` | Pass `{}` to obtain the current revision and units. |
| `cad_read_plate` | Pass `{ id, expectedRevision }`. A missing plate returns `plate: null`. A broken relationship fails the read. |
| `cad_propose_plate` | Pass `{ expectedRevision, units: 'millimeter', operation }`. The most recent successful plate read must match the ID and revision. |

Use one of the [five operation examples](../skills/kjdraw-mounting-plate/assets/operations.json) as `operation`. The [plate editing rules](engineering-plate.md) explain grid changes, absolute coordinates, numbering and diameter overrides. A plate has at most 256 holes. A preview response is limited to 4 MiB.

Use fresh reads after every edit, undo, redo or reopen. Preserve the relationships in KJD. A rejected, stale or already consumed proposal cannot commit an edit. On an uncertain approval outcome, inspect the live drawing and revision before requesting another proposal. Registration is local to this SDK instance. The default tool list, restricted sessions, CLI and MCP remain unchanged.

## Verify the SDK locally

Run `npm run check:skill -- skills/kjdraw-mounting-plate` from the repository root. The [test](../tests/community-mounting-plate.spec.mjs) calls session tools directly to verify the proposal ledger, preview, host approval, rejection, stale revisions, undo, redo and KJD reopen. It also verifies two approved operations with the repository's Rust/WASM authority. This check makes zero model requests.

## Verify five edits with DeepSeek

The [live check](../scripts/verify-plate-deepseek.mjs) uses the real model adapter and runner on an isolated synthetic drawing. Supply `DEEPSEEK_API_KEY` through the process environment. The default model is `deepseek-flash` at `https://api.deepseek.com/chat/completions`. Optional `DEEPSEEK_MODEL` and `DEEPSEEK_BASE_URL` override those choices. Only specify a trusted HTTPS endpoint because it receives the credential.

```sh
node scripts/verify-plate-deepseek.mjs --run
```

The flag authorizes up to 30 billable requests over five rounds, with a two-minute limit per round. Without it the script prints usage and exits. For each round the automated test reviewer requires fresh drawing and plate reads, one proposed operation matching the fixture, a geometry preview, six checked holes and zero audit warnings. The host then approves through the session and verifies the committed evidence, KJD reopen and DXF geometry, dimensions and text. DXF is read back by KJDraw. The script prints summary counts and stages only. It writes no drawings or provider responses. This automated reviewer is limited to these fixed synthetic edits. Keep human review in your application.
