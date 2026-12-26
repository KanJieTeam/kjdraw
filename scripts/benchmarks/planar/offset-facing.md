# Facing arcs at the first offset contact

An exterior gap, a single contact and a positive overlap are distinct
events. Consider the CCW square with corners at (±128, ±128) and two
clockwise holes. Each row gives x, y and the outgoing bulge.

```text
   7  -10  -0.5        -7   10  -0.5
   7   10   0          -7  -10   0
```

Erode the material by a distance d with tolerance 1e-7. The facing
supports have radius 12.5 and centers (±14.5, 0). At the binary64
predecessor of 2 there are two disjoint holes. At 2 they share the
origin. At its successor 2.0000000000000004 there is a single hole.
The two intersections have coordinates (0, ±sqrt((d-2)(d+27))).
Adding 12.5 to the distance in binary64 first gives 14.5 and erases
the distinction. The former kernel returned two disjoint holes in all
three cases with an unverified receipt.

## Construction

The dispatch window uses the tolerance to select near encounters.
The sign test compares the original supports at the requested distance.
The homogeneous quadratic coefficients avoid rounding circle centers.
For two growing radii R, S and center distance squared C, set
T = C + R² - S². The squared transverse numerator is 4CR² - T².
The [cut solver](../../../runtime/kjcore-rs/crates/kjcontour-wasm/src/neck.rs)
compares each coordinate against dyadic candidates using exact signs
of nested radicals. It compares the final midpoint and breaks ties
towards the even significand.

The [front assembler](../../../runtime/kjcore-rs/crates/kjcontour-wasm/src/offset_guard/freeform/facing.rs)
orders the cuts along each directed minor arc. A crossing removes
the interior spans and joins the remaining walks. A point contact
keeps two separate rings with one shared vertex. At a gap or contact
a bounded sagitta adjustment can keep the emitted arcs on the required
side. The ordinary distance, winding and world writeback guards still
run. The receipt remains subject to the existing validation policy.

## Reproduction

Rebuild the locked contour WASM, then run the tests from the repository
root. The short run includes input order and start vertex permutations.

```sh
node scripts/build-contour-wasm.mjs
node --test scripts/benchmarks/planar/offset-facing.test.mjs
KJDRAW_FACING_FULL=1 node --test scripts/benchmarks/planar/offset-facing.test.mjs
```

For PowerShell set `$env:KJDRAW_FACING_FULL='1'` before the full run.
The oracle compares squared distances on the binary64 integer grid.
It checks the number and roles of the rings, extra boundary incidents,
and the exact location of a shared point. The symmetric cases also
check an independent area integral against the expanded circular
segments with their common lens subtracted.

| Synthetic family | Baseline correct | Baseline wrong | Baseline refused | Correct after fix |
| --- | ---: | ---: | ---: | ---: |
| Adjacent distances and translated frames | 198 | 838 | 3,764 | 4,800 / 4,800 |
| Wide gap, contact and overlap | 960 | 198 | 282 | 1,440 / 1,440 |
| Integer-scale rotations, unequal radii, islands | 1,907 | 574 | 2,379 | 4,860 / 4,860 |
| Irrational scales | 520 | 333 | 1,847 | 2,700 / 2,700 |

Baseline commit `cb88aa62` used WASM `e85a7191`. The first fix used
WASM `365ea745`. Families overlap and must be reported separately.
All new runs have zero refusals and zero observed wrong answers in
these families. A refusal is counted separately from a valid result.

## Limits

The new path handles one isolated pair of strictly convex parallel
fronts, either two growing components or two holes inside one surviving
shell. Each source front can have up to 32 edges, with straight segments
and minor arcs up to a semicircle. A surviving shell must have at most
64 vertices. Strict turns and a unique facing encounter are required.
Other inputs retain the existing offset paths. Several simultaneous
interactions, contacts at tips and subsequent reuse of touching rings
require separate verification. Correctly rounding a support intersection
does not certify the exact tangents or the full geometric distance of
the written bulge arcs. These tests cover finite synthetic families.

## Feeding the written rings into a second inset

The full run also checks 960 two-step sequences. The first inset stops
one binary64 step before contact, at contact, or one step after it.
The second inset consumes the returned vertices and bulges, including
coordinate rounding. Each of the three groups contains 320 sequences
across two origins, two shell shapes, eight cap shapes, five gaps and
two further distances (0.125 and 0.5).

| First inset | Returned by `19cf6303` | Returned after the fix |
| --- | ---: | ---: |
| Gap | 0 / 320 | 320 / 320 |
| Shared vertex | 0 / 320 | 320 / 320 |
| Overlap | 240 / 320 | 320 / 320 |

In the gap case the offset may form two intersecting holes in one
walk. The kernel joins them only when it can identify the two interior
arcs and preserve all remaining directed edges. At a shared tip the
kernel checks the incident edges and a separate containment witness
on each cycle. It uses that same relation when building the nesting
tree. After a merger the kernel trims the facing finite arcs at the
two narrow corners.

The regression checks contact topology and winding after each step.
These counts describe the synthetic inputs above. They give no bound
on cumulative drift. Near tangency a small change to the first written
arc can move the next intersection farther than the tolerance of an
individual step. A single inset at the sum of both distances can
therefore produce different coordinates.
