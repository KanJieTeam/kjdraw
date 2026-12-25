# Degenerate line and arc arrangements

This standalone challenge uses the contour WASM and the [offline CGAL
adapter](cgal/README.md). It runs outside the five historical tracks. All
coordinates are synthetic. No drawing files or network service are needed.

## Reproduce

Use Node.js 22 or newer. Follow the adapter instructions to build the CGAL
executable separately. Point `KJDRAW_CGAL` at that trusted local executable.
Optionally set `KJDRAW_BASELINE` to an earlier trusted checkout containing
the SDK and its WASM file. Run from the current repository root.

```sh
export KJDRAW_CGAL=/absolute/path/to/oracle
export KJDRAW_BASELINE=/absolute/path/to/earlier/checkout
node --test scripts/benchmarks/planar/arrangement.test.mjs
node scripts/benchmarks/planar/arrangement.mjs ../arrangements.json
node scripts/benchmarks/planar/arrangement.mjs ../one.json --case unit-line-line-cross-intersection-ccw
```

In PowerShell use `$env:KJDRAW_CGAL = 'C:\path\to\oracle.exe'` and
`$env:KJDRAW_BASELINE = 'C:\path\to\earlier\checkout'`. Use a new output
file each time. Keep earlier reports to compare the exact binary and inputs.

## Fixed corpus

[The generator](arrangement-cases.mjs) produces **1,968 requests** from
41 families, four frames, three operations and four winding variants.
These are correlated regressions. The 492 distinct frame, family and
operation combinations share references across winding variants. The
SHA-256 of the complete UTF-8 JSON Lines request stream, including its
final LF, is `d3039f7e97c5ba961ec11b247aa42115688e84774163f88c9b8b60212ac3bb0b`.

- Families include semicircles closed by chords, capsules, rounded corners,
  identical contours with different starting vertices, common line intervals,
  shared arcs in both directions, nested point contacts and nonconvex combs.
  A chord from `(4,3)` to `(-4,3)` with bulge 1/2 lies on the radius-five
  circle centred at the origin. This gives an exactly coincident partial arc.
- The unit frame is untranslated. The world frame adds `(99000000,-99000000)`.
  The tiny and large frames multiply base dimensions by 1/64 and 1024.
  Intentional separations and overlaps stay at 2⁻²⁵ or 2⁻²⁰ drawing units.
  The smallest displacement is two ULPs at the world origin. All operations
  use an absolute tolerance of 10⁻⁷ drawing units.
- Intersection, union and A minus B use simple implicit-closure rings.
  Source fixtures use distinct vertices with nonzero-length edges. The
  tests check positive signed area and disjoint conservative bounding boxes
  for every nonadjacent edge pair. The notches and teeth occupy separate
  intervals. No self-crossing input is needed to create a pinch.
- KJDraw receives both CCW, only A reversed, only B reversed or both reversed.
  Reversal transfers each bulge to the former target with opposite sign.
  CGAL requires CCW rings and always receives the canonical input for that ID.

## Short-edge replay

Run a separate, fixed diagnostic for the 32 `line-line-cross` intersections
and differences. Four frames and four winding variants are used for each
operation. The selection stays fixed regardless of the current engine's
outcomes. Only the requested tolerance changes, from 10⁻⁷ to 10⁻⁸.

```sh
node scripts/benchmarks/planar/arrangement.mjs ../short-edges.json --tight-replay
```

The overlap height is exactly 2⁻²⁵, about 2.98 × 10⁻⁸ drawing units.
Both the intersection strip and the notch in the difference have vertical
edges of this length. The kernel's `check_world_ring` requires each emitted
chord to be strictly longer than the requested tolerance. The standard run
therefore exposes a writeback limit even when all vertices are representable.
In the replay, inspect `oracles[id].minProjectedChord` and
`tightReplay.standardSubsetSha256` to verify the minimum and the hash of the
same rows at the original tolerance. The replay has its own input hash,
tighter distance checks and tighter area budget. Keep both reports separate.
A smaller tolerance can cause other failures on different inputs and machines.

## Checks and interpretation

The [checker](arrangement-check.mjs) uses the [mixed-curve checks](mixed.md)
for projected area, integrated area, winding, ring counts, arc presence and
eight samples per edge in both directions. Area residuals are bounded by
tolerance times the larger of one and the reference perimeter. The directed
boundary sample limit equals the tolerance.

1. For a union of two separated caps or a cap and a box, a new vertex shared
   by the two components fails even when its displacement fits the distance
   budget. This catches an unintended point contact across a positive gap.
2. CGAL may express a region as an exterior and holes, while another walk
   gives touching lobes. If the topology check differs, the checker permits
   an alternative walk only at shared vertices. It matches every oriented
   endpoint pair exactly once, checks bulge signs and limits absolute bulge
   differences to eight binary64 machine epsilons. It then repeats all checks
   on the original CGAL edges in that order. The original mismatch remains
   in `rawMismatch`. Distinct areas or missing edges cannot pass by changing
   the reported number of rings alone.
3. The original rounded corners use `Math.SQRT2 - 1`. CGAL's exact vertical
   splits can project distinct endpoints to the same binary64 point. When
   its own projection fails the repeated-vertex check, the driver also runs
   CGAL in the local frame `(u-v,u+v)`. This rotates 45 degrees and multiplies
   lengths by √2. Every input translation and sum is checked for zero rounding
   residual. Bulges stay unchanged. The retry must preserve all component and
   ring counts. Halving its area must match the original within 128 machine
   epsilons times the larger of one and the two areas. Its mapped-back
   contours must pass the oracle checks. This decision precedes any engine
   comparison. Both raw outputs, the transform and the reason are retained.

The JSON stores `inputs`, the keyed `oracles` and per-engine `reports`.
Use `row.id` to locate the exact KJDraw request and `row.oracleId` for
the canonical CGAL request, its raw response and any replay. Each engine
row includes the output or refusal and the verdict. Use `--case` with
`row.id` to reproduce a specific result. Report and compare the recorded
WASM, adapter, CGAL executable and fixture hashes.

A verified check is finite evidence. Sampling can miss a local deviation.
The challenge does not establish exact symmetric difference, complete
self-intersection detection or validity for arbitrary input. A nonempty
sliver can have a straight side shorter than tolerance. For short lines
in either result, the current driver additionally requires exact set
agreement against the original binary64 operands. It retains the original
area, reference, topology and distance checks and records shortLineProof.
Short arcs and zero lengths still fail the output length check.
A sliver with unresolvable endpoints can lead to an explicit
refusal. It remains outside checked coverage. Treat this separately from
a wrong result returned as successful.

| Exit | Meaning |
| --- | --- |
| 0 | All current results passed the stated checks |
| 1 | Current result mismatch, explicit refusal or execution error |
| 2 | Unresolved reference |
| 3 | Both conditions occurred |
| 4 | Invocation, setup, build consistency or output file failure |

Baseline results are informational. A successfully written report can carry
a nonzero exit code. The driver never replaces an existing report.

## Exact cells and file interchange

Run `node scripts/benchmarks/planar/exact-arrangement.mjs ../exact.json`
for a separate zero symmetric difference check with translated controls.
Run `node scripts/benchmarks/planar/arrangement-readback.mjs ../reopen.json`
for directed cycles, proof outcomes and independent DXF decoding. Install
ezdxf 1.4.4 and set KJDRAW_PYTHON to the interpreter if needed. Both
reports use new filenames. The interchange test requires every result
to reopen, including empty drawings. A faithful copy of an approximation
continues to count as unverified in the exact comparison.

Use a fresh standard arrangement report and its matching exact report
to cross-check the area intervals with
`python scripts/benchmarks/planar/difference-reference.py ../arrangement.json ../exact.json`.
This independent numerical test sweeps horizontally at 100 decimal digits
and integrates circular segments analytically. It is scoped to the fixed
corpus. The [continuous boundary test](boundary-band.md) separately checks
the distance from emitted edges to the two input boundaries combined.

### Implicit semicircle contacts

The original oriented edge comparison also accepts an implicit midpoint
on a native semicircle for regrouping. This path requires an exact
regularized-set certificate, an integer equality for the midpoint
and a shared CGAL node. It expands only the labels used for matching.
All directed CGAL pieces must still match once, and all geometric checks
use the original unsplit output. The report retains the raw disagreement.
A shifted contact and a one-ULP bulge change are negative controls.

See [exact representability](representability.md) for the separate
integer analysis of 512 cases from the original disagreement set.
