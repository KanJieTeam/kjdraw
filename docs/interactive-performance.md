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
reuses the renderer index for eligible line scenes. It schedules separate
preparation for other large documents. See also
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

## Reusing a prepared scene

The built-in workbench queries the existing canvas grid for ordinary LINE
drawings. It still evaluates snaps in document order, including the same layer,
selection and exclusion rules. Curves can have snap points outside the visible
stroke. Mixed geometry, tiny segments, extreme coordinates, custom providers
and stale scenes fall back to SDK snapping.

For local views, the renderer reuses an expanded window of cells. It tests
exact bounds every frame. It packs at most 131,072 same-style lines per window.
The fast paint path needs visible, unselected solid lines with ordinary
compositing. Disjoint butt-cap strokes can share a path. Lines covering a common
device column start separate strokes. A browser may antialias grouped paths
differently from individual ones. The index does not simplify the source drawing.

## Local Chrome measurements

Windows, headless Chrome 159, 1,278 × 610 CSS pixels, 8× fit scale, grid off,
eight default snap modes and a 10 pixel aperture. Each run imports a DXF and
mounts a fresh workbench. The first query measures the SDK call after the
initial render. Import and mount are timed separately. Each run then samples
120 warm queries, a 120-frame pointer sweep and 120 frames per camera trace.
Pan and zoom call the renderer. The last trace also dispatches a pointer move
at a known endpoint on every pan. All 120 combined queries must hit and every
camera step must publish a fresh render report.

The last two columns list **pan / zoom / pan with snapping**. The same-machine
baseline at `b4f82bda` predates the combined trace. The earlier
[development run](https://github.com/KanJieTeam/kjdraw/blob/b4f82bdac2e36e39481e6c5a7068632df9dcae72/docs/interactive-performance.md)
measured a different baseline. System load affects these results.

| Input | First query ms | Warm query P95 ms | Callbacks/s | P95 frame interval ms |
| --- | ---: | ---: | ---: | ---: |
| Before, 1M | 537.5 | 1.7 | 19.3 / 21.8 | 66.8 / 66.7 |
| Lower Manhattan, 107,213 | 2.2 | 0.3 | 60.0 / 60.0 / 60.0 | 16.8 / 16.8 / 16.9 |
| Synthetic, 500,000 | 1.9 | 0.5 | 60.0 / 60.0 / 60.0 | 16.8 / 16.8 / 16.8 |
| Synthetic, 1M · 1 | 2.0 | 0.5 | 60.0 / 60.0 / 60.0 | 16.9 / 16.8 / 16.8 |
| Synthetic, 1M · 2 | 4.5 | 1.9 | 60.0 / 60.0 / 60.0 | 17.6 / 17.0 / 16.8 |
| Synthetic, 1M · 3 | 3.3 | 1.8 | 59.7 / 60.0 / 60.0 | 16.9 / 17.0 / 16.9 |

For the million-line fixtures, DXF import and workbench mount together
took 26.4 to 43.5 seconds before interaction. The cold-query
numbers exclude that cost. All 360 moving endpoint queries hit.

In the three million-line runs, 5 of 1,080 camera frame intervals exceeded
20 ms. The longest was 27.4 ms. The camera traces rendered between
21,016 and 31,494 lines per frame. The synthetic fixture is a regular array of short
segments on one layer. The real city drawing has 107,213 lines.

The city and half-million rows were recorded in isolation. During a separate
run while WebKit tests were active, combined pan and snap averaged
54.1 and
60.0 callbacks/s respectively.
The JSON includes both conditions.

[Timing reports](interactive-performance.json) include import and mount,
pointer handlers, synchronous action time, render counts and frame outliers.
Animation callbacks do not measure physical display presentation. These runs
do not establish a frame rate for fit-to-screen navigation, arbitrary mixed
geometry, very dense intersections, other browsers or other devices.
