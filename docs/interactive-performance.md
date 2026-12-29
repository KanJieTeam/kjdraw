# Large drawings in the browser

Use the normal line tool with object snaps enabled. The editor filters by
active space, visible layers and visible entities. Omitting `entityIds` lets the
SDK search the current space. To skip the object being dragged, pass
`excludeEntityIds: [id]`. A supplied inclusion list still restricts the query.

For a custom canvas, prepare a large document after opening it. The call is
optional. It yields between small batches and accepts an AbortSignal. A query
can finish an incomplete index synchronously. Editing, undoing or redoing
invalidates the cached list. A dense cursor neighbourhood or unbounded
geometry may still require substantial work.

```js
import { prepareSnapIndex, findSnapCandidates, KJ_DEFAULT_SNAP_MODES } from '@kanjieteam/kjdraw'

async function snapAt(document, point, scale, signal) {
  await prepareSnapIndex(document, { signal })
  return findSnapCandidates(document, point, {
    modes: KJ_DEFAULT_SNAP_MODES, radius: 10 / scale
  })
}
```

In an interactive host call `prepareSnapIndex` once per revision and use
`findSnapCandidates` directly for pointer events. The built-in workbench
already schedules preparation for large documents. See also
[region inspection](drawing-regions.md), [DWG import](dwg-conversion.md) and
[agent handoff](agent-handoff.md).

## Reproduce the interaction test

With repo dependencies and Playwright Chromium installed, run

```sh
npx playwright test tests/browser/workbench-interactive-snaps.spec.mjs --project=chromium
```

The default smoke test generates 1,000 lines. Set one environment variable
before running the same command for a larger test.

| Variable | Meaning |
| --- | --- |
| `KJDRAW_SNAP_DXF` | Local path to the [recorded Lower Manhattan DXF](media/lower-manhattan/run.json). The test verifies its SHA-256 before use. |
| `KJDRAW_SNAP_LINES` | Synthetic straight segment count, up to 1,000,000. The test raises the entity and tag budgets only for the known generated fixture. |
| `KJDRAW_SNAP_REPORT` | Optional output path for timing JSON. |
| `KJDRAW_CHROME_PATH` | Optional local Chrome executable. |

The default import limit remains 250,000 entities. Set explicit per-input
budgets only after assessing memory requirements. Browser tab memory,
hardware and drawing density affect results.

## One local Chrome run

Windows, headless Chrome, 1,278 × 610 CSS pixel canvas, 8× fit scale,
eight default snap modes, 10 pixel aperture. Per drawing the test records
one initial query, 120 more hover events around one endpoint, a separate
120-frame sweep and 120 animation frames each of renderer pan and zoom.
The sweep dispatches pointer events. Pan and zoom call the renderer directly.
Frame rates measure animation callbacks, not physical display presentation.

| Input | First query ms | Warm snap P95 ms | Pointer handler P95 ms | Sweep / pan / zoom FPS |
| --- | ---: | ---: | ---: | ---: |
| Lower Manhattan, 107,213 lines | 29.7 | 0.5 | 1.4 | 60.0 / 60.0 / 60.0 |
| Synthetic, 500,000 lines | 146.9 | 0.6 | 1.5 | 60.0 / 60.0 / 60.0 |
| Synthetic, 1,000,000 lines | 313.7 | 0.6 | 1.2 | 60.0 / 50.7 / 52.9 |

On the first two drawings the P95 frame interval was 16.8 ms in all three
traces. The million-line pan and zoom reached 33.4 and 33.3 ms at P95.
The first pointer query can arrive while the index is still building.
This run does not cover fit-to-screen navigation, all snap modes, mixed
curves at this scale, or every device. Correctness comparisons against an
ordered full scan are in `tests/sdk-snap-index.spec.mjs`.
