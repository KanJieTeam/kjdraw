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

The same environment flag enables 448 closed-band cases. Without it, the test runs 28 cases. Both modes also check a 52-arc band and both accepted and refused offsets beyond the direct construction limit.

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

The constructor handles an outer boundary and a single hole, with up to 128 positive minor arcs in total after orientation. Every hole vertex must have a unique opposed tip on the outer boundary. Once the full set of pairs is identified, failure to preserve its topology causes an explicit refusal.

Above 128 arcs the general offset routine may still produce a candidate. Accept it only after independently counting the actual neck closures, checking component and hole counts, and testing the emitted rings for additional intersections or missing shared tips. The cross-ring check allows at most 250,000 candidate edge pairs.
