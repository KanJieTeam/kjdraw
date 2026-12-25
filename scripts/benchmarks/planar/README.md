# KJDraw Geometry Bench v0.1

Run five tracks and a separate disk and offset stress test on synthetic inputs.
The suite uses the checked-in contour WASM and SDK. It needs no private drawings,
model credentials or external geometry libraries.

## Run the suite

Start at the repository root with Node.js 22+ and npm. Install dependencies and
Playwright Chromium once. If a compatible browser is already installed, set
`KJDRAW_CHROME_PATH` to its absolute executable path and skip the browser install.

```sh
npm ci
npx playwright install chromium
node scripts/benchmarks/planar/suite.mjs dist/geometry-bench
```

Open `dist/geometry-bench/index.html` locally. The optional directory argument
defaults to `dist/geometry-bench` relative to the working directory. Use a fresh
directory for each run. The suite refuses to overwrite existing report files.
Keep generated reports out of version control.

After setup, the run works offline. Track D serves the SDK over loopback and
runs alone, after A–C. The two E drivers and stress tests then run concurrently.
Keep the SDK, WASM and adapters unchanged throughout the run.

| Evidence | What to inspect |
| --- | --- |
| `index.json` | Run environment, build hashes, fixture hashes, driver exit codes and SHA-256 of the evidence files |
| `A-C.json`, `stress.json` | Join per-engine rows to the generated requests by `row.id` and `fixture.request.id` |
| `D.json`, `E.json` | Individual browser trials, rotation checkpoints and every DXF round trip |
| `identities.json` | Seeded edit sequences, stage, checks, residuals and first failure ID |
| `exceptions.jsonl` | Diagnostics from all builds and references, with replay inputs or identity IDs |

Read `index.json` and the individual counts together. A completed run with
`ok: true` passed the following gates.

- **Geometry** requires every current KJDraw A/B result to pass semantic and
  canonical checks.
- **Stress** requires every current result to pass and any enabled primary
  oracle to agree. GEOS direct-buffer differences are diagnostic.
- **Identities** fails on a detected wrong result or execution error. An
  explicit refusal appears separately and reduces checked coverage.

A failed gate sets exit code 1 and still produces evidence. An infrastructure
error, failed browser or endurance assertion, or inconsistent build can abort
the run before a complete report exists. Baseline scores and other engines'
A/B scores do not determine KJDraw's gates. A case can appear in several
exception groups, including incomplete checks and format differences.

## Compare builds and engines

Set any of these variables to **trusted absolute paths** and repeat the suite
command. Unset variables omit that comparison. The standalone adapters use
JSON Lines over standard I/O and receive generated requests only.

| Variable | Local target | Coverage |
| --- | --- | --- |
| `KJDRAW_BASELINE` | Earlier source checkout with its own SDK and WASM | A–C and stress |
| `KJDRAW_COMPARE` | [Native adapter](compare/README.md) for CavalierContours 0.9.0 and Clipper2 2.0.1 | A–C, with Cavalier in world and local coordinates |
| `KJDRAW_CGAL` | [Separate CGAL adapter](cgal/README.md) built against CGAL 6.0.1 | A–C Booleans and the disk stress oracle |
| `KJDRAW_GEOS_PYTHON` | Python interpreter with Shapely 2 | [GEOS offset cross-checks](stress.md#optional-references) |

For reproducible comparisons, share the source commit, CPU, OS, Node and
browser versions, compiler flags and library versions alongside the report.
The suite records supplied adapter hashes. The versions above identify the
documented builds. Verify which libraries your own executables use. Compare
WASM hashes even if two SDKs have the same package version.

## A–C · Accuracy and coverage

See the [geometry specification](../../../docs/geometry-specification.md).
These tracks call the WASM bridge directly. One drawing unit is one metre,
the absolute tolerance is 1e-7 m, and the smallest offset radius is 1/1024 m.
Three translations and twelve placements cover separation, coincidence,
touching, nesting and near contact. Cases are correlated.

| Track | KJDraw inputs |
| --- | --- |
| A | 324 polygon Booleans and 24 square offsets with round outer joins |
| B | 108 native disk Booleans and 24 disk offsets including complete erosion |
| C | 168 of those same 480 cases at coordinate magnitude 99,000,000 m |

The evaluator checks analytic area and component counts, reintegrates the
returned rings, samples eight positions per edge and searches the output for
required boundary points. Its absolute area budget is 12 times the sum of the
first contour width and twice the absolute offset, times length tolerance.
The largest observed distance is a sampled residual. Exact symmetric
difference and exhaustive topology remain outside this profile.

- Checked, refused, silent wrong and unverified partition each engine's cases.
  Silent wrong rate divides detected semantic failures by successful returns,
  including unverified returns. Read the unverified count and denominator first.
- Format counts winding and pinch failures separately for KJDraw. A point
  contact may have equivalent representations under the semantic checks.
- Clipper2 disk Booleans use a separate chord reference. Only area and counts
  are available, so passing these checks leaves the result unverified.
  Track C includes 108 polygon Booleans and 12 square offsets for Clipper2,
  plus 36 chord references. Its adapter skips all 12 disk offsets in C.
- The [comparator audit](comparator-audit.md) reproduces six zero-area
  retraced edges in CavalierContours and tests its optional cleanup setting.
  KJDraw uses CavalierContours internally.
- Timings describe each adapter. JS/WASM measurements include marshalling.
  Native measurements exclude JSON transport. Initialization can affect the
  first call. These costs differ too much for a throughput ranking.

The [stress set](stress.md) adds 4,578 disk Booleans and 339 offset operations
with separate analytic expectations, including thin strips, narrow necks,
hole collapse and island merges.

## Additional experiments

Run independently from the root. These do not change the five-track denominators.

- [Mixed line and arc fuzzing](mixed.md) compares nonconvex rings against
  an offline CGAL oracle with fixed seeds and replayable requests.
- `node scripts/benchmarks/planar/localization.mjs dist/localization.json`
  runs 10,000 rectangle operations on synthetic mixed-scale coordinates.
  Set KJDRAW_BASELINE to compare the same requests with an older checkout.
- `node scripts/benchmarks/planar/orthogonal.mjs dist/orthogonal.json`
  requires KJDRAW_CGAL. It compares two sets of micro-clearances and
  perpendicular combs with up to 15 teeth at two origins. Of 120 operations,
  two positive intersections have edges shorter than the writeback tolerance.
  These require an explicit short-edge refusal. They never count as checked
  geometry or a valid empty intersection.
- [Native Rust timing](native.md) compares paired cases in one release
  executable, excluding JSON, transport and validation by the test harness.
- `node scripts/benchmarks/planar/chain.mjs dist/chain.json` runs four
  deterministic seeds at two origins in millimetres. Each run feeds the
  actual output to the next operation for 100 rounds of positive offset,
  intersection with a clipping box and union with an extension. The
  dimensions vary in binary fractions. The analytic shape retains rounded
  corners on its left side. Check both emitted and integrated area, the
  presence of arcs and support in 64 directions after each operation.
  Support alone cannot detect interior defects. Every report includes the
  history, with the first failing input if applicable. Any refusal or
  disagreement exits nonzero. Use a fresh output file.

## D · Browser WASM

Three fresh Chromium pages measure module import plus the first disk
intersection. Warm p50 and p95 summarize 30 batch averages of ten calls each
for a lens and a 32-disk offset. The high-water mark covers WASM linear memory
only. It excludes the JS heap, renderer and other browser processes.

## E · Continuous editing

Track E uses **millimetres** and **mm²**. Both drivers exercise the actual SDK
at (0, 0) and (99,000,000, −99,000,000) mm.

**Round trips.** `endurance.mjs` rotates a rounded plate forward and back
1,000 times at each origin. Each forward leg must agree with an independent
rotation within 1e-5 mm so a no-op cannot pass. At rounds 10, 100 and 1,000,
compare vertex drift against the original with the worst return so far.
The separate DXF 2018 trial saves and reopens the previous drawing ten times
using KJDraw. Inspect vertex, area and bulge drift in `E.json`. This measures
SDK self-readback and leaves third-party CAD compatibility untested.

**Geometric identities.** `identities.mjs` generates 60 cases from a fixed
seed across three sizes and two origins. A full run attempts 450 SDK calls.
The case is the scoring unit. Each case stops at its first failing step.

| Path | Independent checks |
| --- | --- |
| Algebra | Idempotent union, empty self-difference, commutativity, inclusion–exclusion and scaling |
| Exclusion | The regularized intersection of A minus B with B must be empty |
| Chain | A convex intersection, twelve outward offsets and two rotations, each consuming the preceding output |
| Opening | Erosion then dilation rounds a square's corners and loses area. Complete erosion must return empty |

The driver reintegrates native rings and checks directional extrema in 24
directions on selected stages. The convex chains use the analytic parallel
area formula. Directional extrema alone cannot detect interior defects.
The request tolerance is 1e-7 mm. Comparison budgets account for operation
depth and scaling. The area budget also uses 24 times the fixture size
parameter `r`. A checked case covers the recorded assertions only. Arbitrary
nonconvex offsets and exact set equivalence remain outside these checks.

## Run one driver or replay a case

Run these commands **from this directory**. The A–C driver alone needs only
Node and the checked-in assets. The last example replays one seeded chain.
Substitute an ID from `identities.json` or `exceptions.jsonl` to investigate
another case in the same checkout.

```sh
node run.mjs report.json
node stress.mjs stress-report.json
node browser.mjs
node endurance.mjs
node identities.mjs identities-report.json
node identities.mjs --case lens-99000000-2-chain
```

Test the evaluators, including deliberately damaged outputs, with
`node --test coverage.test.mjs verify.test.mjs stress.test.mjs identities.test.mjs suite.test.mjs`.

To generate Boolean-only JSON Lines for the standalone CGAL command, run
the following from this directory.

```sh
node --input-type=module -e "import {booleans} from './cases.mjs'; for(const f of booleans())console.log(JSON.stringify(f.request))" > cases.jsonl
```
