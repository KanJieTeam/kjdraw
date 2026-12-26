# Offset joins and branches

Run the following from the repository root with the committed contour WASM.

```sh
node --test scripts/benchmarks/planar/offset-junction.test.mjs scripts/benchmarks/planar/offset-branching.test.mjs scripts/benchmarks/planar/offset-side-gap.test.mjs
node scripts/benchmarks/planar/offset-depth.mjs
```

The second command needs Python with Shapely. Set `KJDRAW_GEOS_PYTHON` to select the interpreter. The depth suite checks 856 synthetic cases over 1,128 operations. Its 96 sequences now check all 368 intermediate results for additional arc contacts and adjacent line returns. A line through an arc endpoint has at most one other intersection with its support circle. The independent checker substitutes the line in the circle equation, removes the known root and tests segment and arc membership using integer arithmetic. It does not check arbitrary nonincident lines. The area and extent comparisons use separate tolerances.

## Why the final coordinates matter

A corner with points (32, 1), (35, 5), (31, 8) and closing bulge −0.4142135623730951 has a second intersection next to a shared endpoint. The adjacent binary64 value −0.41421356237309503 avoids it. In a rotated rectangular frame the constructor can select that value for a quarter turn with exact chord components. For an offset join, a change to the emitted bulge consumes the error budget and must pass a new intersection check.

## Scope

- The branch constructor targets normalized rings of 6 to 48 positive minor arcs with unambiguous neck pairs. Tests include simultaneous closures on three and four axes, holes, large translated coordinates and the two representable distances on either side of closure.
- A separate retry keeps expanding fronts in one frame for selected failed two- or three-ring operations. A tiny positive gap cannot excuse an actual crossing at input.
- Near-smooth joins can develop a small gap or overlap when the neck widths differ. Moving both joins to a common endpoint also requires an adjustment of their sweeps. The branch constructor accepts that adjustment only within a local error budget. Exact contacts use the emitted neighboring endpoints when those have exact preimages in the local frame.

## Earlier measurements at a33d9d62

- In an additional local stress run of 3,096 synthetic requests, 2,054 returned the expected topology. The kernel rejected 108 self-crossing inputs and 934 valid tree-shaped cases. Of 97 earlier outputs with extra crossings, 88 returned the expected topology and 9 were refused. This exploratory run is separate from the reproducible depth suite. Staggered neck closures and some large-coordinate gaps remain unsupported.

## Reproduce staggered necks

Run the 40-case subset with the normal offset suite. For all 1,800 tree cases, set the environment variable below.

```sh
KJDRAW_STAGGERED_FULL=1 node --test scripts/benchmarks/planar/offset-staggered.test.mjs
```

The fixtures cover five trees, two coordinate origins, both ring roles, five directions, simultaneous and staggered necks, and nine offset distances. The staggered half-widths differ from 15 by up to 2^-22 before rotation and scaling. Each cut of a tree edge adds one component. The test compares squared distances of the actual binary64 tips to the squared offset diameter using integers, then checks every contact midpoint and additional arc intersection.

A separate local run covered 3,096 synthetic requests, including these trees. All 2,988 valid inputs produced the expected topology. The other 108 inputs had self-intersections and were refused. The earlier version rejected 934 valid trees and all 108 invalid inputs. This is a targeted topology check, separate from the depth suite.

## Closed bands

The same environment flag enables 448 closed-band cases. Without it, the test runs 28 cases. Both modes also check 52, 132, 236, 942 and 943 arcs, including a refusal above the direct construction budget.

```sh
KJDRAW_STAGGERED_FULL=1 node --test scripts/benchmarks/planar/offset-band-necks.test.mjs
```

A ring of necks calls for a different component count. The first cut opens the band. Each later cut adds a component. If none are cut, the hole must remain. The test measures each gap from the actual input coordinates, checks shared points and verifies all output arc pairs independently.

In the four-neck example with eight outer arcs and four hole arcs, the
opposed tips (25,20) and (55,20) leave a gap 2^-48 wide when the
offset distance is one binary64 step below 15. Returning (40,20)
as a shared vertex incorrectly adds a third component. The corrected
result has two components. In a local run, 448 closed bands returned
the predicted topology, including 16 previously misclassified cases.
The check is specific to identified necks. Other synthetic tests with
576 rotated, unequal-radius trees produced 403 checked results and
173 explicit refusals. Refusals are kept separate.

The constructor handles one outer boundary and one or more holes, with up to 942 segments in total, consisting of positive minor arcs and optional straight edges after orientation. Each hole must have at least three paired tips. A smooth intermediate vertex can remain unpaired if its parallel arcs meet within the local construction budget. Two neighboring holes may share a neck. The matcher starts with tips facing each other whose separation differs from the target diameter by at most 0.02 times the offset distance. If only part of a band matches, a second pass looks for unique opposed partners among the remaining tips within three times the offset distance. These windows select a construction. The squared gap determines each actual closure. Once the full set of pairs is identified, failure to preserve its topology causes an explicit refusal.

Each input arc produces one parallel and at most two joining arcs. The direct construction budgets 4,000,000 candidate pairs, including the worst case when every output arc needs comparison. For 942 input arcs this bound is 3,991,725 pairs. At 943 the bound reaches 4,000,206. Larger inputs can still use the general offset routine, subject to the same checks of the resulting rings, shared points and crossings.

The limit on full cross-ring intersection tests remains 250,000. Only strictly separated bounding boxes can skip the test. A minor arc projects onto its chord segment. Its furthest normal displacement is the absolute bulge times half the chord length. Expand the chord box along each coordinate by the absolute bulge times half the other coordinate's chord difference, rounding every step outwards. A major arc, non-finite bound or overlapping box always requires the full test.

## Multiple connected bands

Run the default 76 cases or set the flag for the full set of 3,388. Both runs include 16 uneven bands with column spacings of 39.6 and 40.4. Another eight cases subdivide a hole arc before offsetting. Four cases exercise 146, 235, 258 and 288 arcs. The last two have over 250,000 cross-ring pairs before filtering.

```sh
node --test scripts/benchmarks/planar/offset-multi-band.test.mjs
KJDRAW_MULTI_BAND_FULL=1 node --test scripts/benchmarks/planar/offset-multi-band.test.mjs
```

In a six-lobe example with two holes, offsetting by one binary64 step below 15 used to split the material into four components with two spurious shared points. Two necks were still open. The correct result has two components and no shared points.

The constructor makes one graph vertex per boundary ring and an edge for each closing neck. An edge that connects previously separate regions of the complement opens a passage. A redundant edge splits the material. An exact contact that is a bridge in this graph keeps two simple rings touching at one point. The graph distinguishes parallel edges between the same pair of rings.

The independent test starts with the lobes instead. It connects them across strictly open necks, counts components and computes holes from cycles, including the effect of exact contacts that close a cycle. It checks all shared points and all pairs of output arcs. The full fixtures include two to 63 holes, staggered and simultaneous events, three directions, two coordinate origins and alternating outer layers. Nesting is handled by the existing decomposition. These tests cover the identified necks of synthetic circular lobes. Coverage of straight edges is described below. Ambiguous pairs and arbitrary offsets remain outside this guarantee.

## Checking the cross-ring bounds

Run `python scripts/benchmarks/planar/check-arc-bounds.py` with Python 3.9+
and a Rust compiler that supports `f64::next_up`. The script compiles
the two bounding functions from the working tree. A second calculation
uses the circle center and exact integer comparisons against the axis
extrema. It checks signed bulges, subnormal inputs, adjacent coordinates
and reversals. A local run checked 24,240 bounded arcs with 18,362
interior or endpoint extrema, plus 704 ordered tangencies. Another
4,104 inputs took the full event path because a finite minor-arc bound
was unavailable.

The 3,360 regular multi-band fixtures gave 676 matching results,
2,612 refusals and 72 mismatches at `80b6ba5e`. With the new construction
all 3,360 matched the topology and contact oracle. In a separate
942-arc fixture, 3,933,914 cross-ring pairs required 624 full tests.
The resulting 156 components passed the independent contact check.
The 943-arc case exhausted the direct construction budget and the
fallback was refused. These observations apply to the supplied
fixtures only.

## Straight edges in curved bands

Run the mixed cases with the committed WASM. The default subset has
60 single offsets and four three-step sequences. The full set has 4,320
single offsets and 288 sequences. The audit file also tests the checker.

```sh
KJDRAW_MIXED_BAND_FULL=1 node --test --test-name-pattern=mixed scripts/benchmarks/planar/offset-multi-band.test.mjs scripts/benchmarks/planar/offset-chain-audit.test.mjs
```

The fixtures add round and flat ends to a pair of parallel straight
edges, or replace two opposite hole arcs with their chords. All three
changes preserve the input neck endpoints. The reference uses their
actual binary64 positions and the surviving lobe graph. A separate
integer audit checks all line and arc pairs, including nonincident
edges. It solves the segment parameter on a line against a circle
using an integer discriminant. Shared endpoints are checked separately.

The sequences start just before closure, pass it and continue on the
returned contours. They compare each step with a cumulative erosion or
dilation of the original shape. Reversing the ring roles changes the
offset sign. No inverse relationship between dilation and erosion is
assumed. The fixtures include translations by 99 million drawing units.

The local construction handles smooth line-to-arc transitions, straight
edges between necks and convex line corners with turns up to 120 degrees.
It declines a reversed or collapsed straight segment. A general fallback
for recognized mixed bands still has to pass the same topology, contact
and intersection checks. Pure polygons keep their existing route.
These checks do not cover every mixed curve. Concave input arcs,
unpaired sharp vertices on holes and ambiguous necks can still require
the general offset path or an explicit refusal.
