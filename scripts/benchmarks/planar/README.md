# KJDraw Geometry Bench v0.1

Use Node.js 22+ from a source checkout. The default command needs no compiler,
model, network access or private drawings. Run from this directory.

```sh
node run.mjs report.json
```

It evaluates the packaged contour WASM against deterministic analytic fixtures
and prints independent track results. It exits nonzero for a KJDraw refusal,
failed check, missing evidence or noncanonical output. The report contains
fixture and WASM digests, per-case checks and failures. Keep generated reports
out of version control. Run `node --test coverage.test.mjs verify.test.mjs` to
test the evaluator with deliberately broken rings.

Run the [native disk and offset stress suite](stress.md) for an additional 4,917 operations, including nearly coincident disks, oblique thin strips, hole collapse and island merges.

## Optional comparisons

Build the [native adapters](compare/README.md) and [CGAL oracle](cgal/README.md)
separately. Set these environment variables to absolute paths before rerunning
the same command. Omitted adapters earn no score. Use trusted executables and
source trees only.

| Variable | Target |
| --- | --- |
| KJDRAW_COMPARE | planar-compare executable, CavalierContours world/local and Clipper2 |
| KJDRAW_CGAL | oracle executable for two-region booleans only |
| KJDRAW_BASELINE | older KJDraw checkout containing the SDK and its own WASM |

The native programs exchange JSON Lines over standard I/O. Only generated
requests go to the adapters. The reference programs, their external libraries
and all local engineering data stay outside the npm package. Give CGAL a
Boolean-only stream when testing its standalone CLI. From the bench directory
run this command to emit one.

```sh
node --input-type=module -e "import {booleans} from './cases.mjs'; for(const f of booleans())console.log(JSON.stringify(f.request))" > cases.jsonl
```

## Scope and scoring

Read the [geometry specification](../../../docs/geometry-specification.md).
The cases use one drawing unit per metre. Tolerance is 1e-7 units. The smallest
offset test radius is 1/1024 unit. Three translations and twelve placements
cover separated, coincident, touching, nested and near-contact pairs. The
inputs are synthetic and correlated. Counts express fixture coverage.

| Track | Inputs and measurement |
| --- | --- |
| A | 324 polygon booleans and 24 square offsets with round outer joins |
| B | 108 native disk booleans and 24 disk offsets including complete erosion |
| C | The 168 cases from A and B at magnitude 99,000,000. Do not add them twice |
| D | `node browser.mjs` with Playwright and Chromium or KJDRAW_CHROME_PATH |
| E | `node endurance.mjs` with actual SDK rotations and DXF 2018 readback |

D reports three fresh pages on a local server, import and first-call times,
warm batch timings, bytes and WASM linear memory high-water marks. This does
not measure total browser memory. E checks forward transforms, drift at 10,
100 and 1000 rotation round trips, native bulges, and ten DXF round trips at
each of two origins. It does not assume offsets are invertible.

The evaluator recomputes area by integrating emitted rings, compares analytic
area and component counts, tests eight samples per edge against the expected
boundary and searches the output for required target points. The absolute area
budget is 12 times (first contour width + twice the absolute offset) times
length tolerance. Independent positions matter even for equal-area rings.
Canonical KJDraw winding and pinch failures are counted separately from
semantic failures. Exact symmetric difference and exhaustive topology remain
outside this profile. Passing these tests does not certify arbitrary drawings.

* Checked, refused, silent wrong and unverified counts partition the cases.
  Silent wrong rate divides detected semantic failures by all successful
  returns. Check the unverified count before interpreting this fraction.
* Clipper2 disk booleans use a separate chord reference. Only summary checks
  are available for these, so they remain unverified. Disk offsets are omitted.
* Adapter times include different work. KJDraw includes JS/WASM marshalling,
  native measurements exclude JSON transport, and the first call may include
  initialization. Treat timings as diagnostics, never as a throughput ranking.
