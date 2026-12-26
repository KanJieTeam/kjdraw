# Planar geometry regression record

Each entry identifies a source revision by the change introducing it and the
WASM built with that change. Use `git log -- docs/geometry-progress.md` to
locate each revision. The counts are correlated synthetic regressions. They
do not establish global correctness or rank other libraries.

## 1. Mixed boundary reconstruction

WASM `bef4d5710a77559f286d69499b5eaa1140e735522da87c64c4cfd7edacbc901c`.
Compare with source `1ee0c380` following the
[arrangement instructions](../scripts/benchmarks/planar/arrangement.md).
The independent CGAL process computes the reference geometry. A finite
boundary comparison and contact checks can miss errors between probes.

| Run at tolerance 10⁻⁷ | Checked | Refused | Silent errors | Unresolved |
| --- | ---: | ---: | ---: | ---: |
| Earlier WASM | 1840 | 16 | 112 | 0 |
| Mixed arrangement | 1936 | 32 | 0 | 0 |

The 32 refusals are intersections and differences with positive short
edges of length 2⁻²⁵. A separate replay at 10⁻⁸ checked all 32 on both builds. These
do not increase the first run's checked count. The
[operation contract](planar-contours.md#mixed-line-and-arc-booleans)
describes scope, budgets and a disjointness counterexample.

Additional checks from `scripts/benchmarks/planar/` using the same WASM
and the corresponding offline adapters from the [suite](../scripts/benchmarks/planar/README.md)
include the following.

- `mixed.mjs out.json --seed 92328183 --pairs 180` checked 1,080 of 1,080.
- `orthogonal.mjs out.json` checked 118 of 120 with two expected refusals.
- `identities.mjs out.json` checked 60 groups covering 450 operations.
- `localization.mjs out.json` checked 10,000 of 10,000.
- `chain.mjs out.json` checked eight sequences of 300 operations.
- The locked Rust contour crate passed 71 tests. All five suite tracks ran.

Use distinct output paths and retain the original evidence when rerunning.

## 2. Adaptive line and arc calculations

Predecessor [83391f3f](https://github.com/KanJieTeam/kjdraw/commit/83391f3f2f805f70f70ee2f7210b2ea4e4d6c88b).
WASM `3aa4a2c244e468161486282a4e851019330a70a46ba6f517098384d7b84b15de`.

Two-component interval filters bound segment incidence and rounding. A
nonempty filtered result needs a unique binary64 rounding cell for each
coordinate. Uncertain pairs go through the dyadic and quadratic solver.
Point classification can escalate to an exact rational probe on the original
arc. The probe must lie strictly between the two cuts along the parent chord.
A case where two different circular caps have the same rounded midpoint is
in `exact_caps_resolve_equal_rounded_midpoints_on_distinct_supports`.

- Run `python scripts/benchmarks/planar/event_oracle.py` with rustc on PATH.
  All 12,000 nondegenerate pairs agreed with a separate 130-digit Decimal
  calculation, including 2,695 single and 127 double hits. This tests the
  Rust event module in isolation. The reference uses finite precision.
- Run `cargo test --locked --manifest-path runtime/kjcore-rs/Cargo.toml -p kjcontour-wasm`.
  All 78 tests passed. The filter differential matched the unfiltered
  implementation on 84,000 comparisons. These include 669 collapsed inputs
  rejected by both, not 84,000 successful geometric constructions.
- 101 targeted Node tests passed. The WASM ran all five public tracks and
  reproduced the stage 1 arrangement counts, including all 32 refusals.

No universal guarantee applies to offset construction, area integration,
trigonometric bulges, DXF output or resource-limit refusals. Precision level
is a record of work performed, independent of verification status.

## 3. Nested offsets and changes of topology

Predecessor `3f959202`. WASM
`133e879aa8edbe7d0510a8e361a4bfa791c0f67b9c6c45a63e58d82265eeda38`.
Eroding concentric square boundaries of half-widths 6, 4 and 2 by one
unit produces four corner islands plus a central square. The signed
area is 8 − π. A surviving sub-tolerance circle must never silently vanish.

The [nested suite](../scripts/benchmarks/planar/offset-depth.md) checked
640 circular stacks, 120 square stacks and 96 chains (368 steps), with no
refusals or observed mismatches. Repeated GEOS buffers initially disagreed
in 48 chains. The linked reference documents the counterexample and the
parallel-strip calculation used on fixed reversal prefixes. The original
thresholds are unchanged. All five tracks, 82 Rust and 101 targeted Node
tests passed. General diagonal or curved seams and arbitrary repeated
offsets remain outside these checks.

## 4. World coordinates and file exchange

Predecessor `819bfc2a`. WASM
`acaa439112ce2c38c4c353bf5740d262c30a35206ad4d63d82c724470fe4a81c`.
An offset of 0.24999999906867743 near 99 million leaves a positive gap
of 2⁻²⁹ between a half disk and a tilted box. Rounding the closest points
independently could introduce overlap. Of 1,152 synthetic cases, 608
previously overlapped. Now all 1,152 pass both the
[exact separating-line and CGAL checks](../scripts/benchmarks/planar/writeback-mixed.md).

Run `node scripts/benchmarks/planar/dxf-cycles.mjs ../cycles.json` with
`KJDRAW_PYTHON` pointing to Python with ezdxf. The checked KJD and DXF
exports passed 224 cases. ezdxf 1.4.4 independently recovered 352 rings,
64 holes and 480 arc segments in DXF with matching XY and bulge values.
The 87 Rust tests, 107 targeted Node tests, five tracks and nested suite
passed. Arrangement counts matched stage 1 including 32 refusals.

Repair is restricted to two separate offset islands of up to 128 vertices
each. More complex contact changes can be refused. File readback covers
the exported standalone geometry and canonical units only.

## 5. Independent evidence for Boolean results

Predecessor `e9de22b1`. This change uses the same WASM as stage 4.
The verifier operates on decoded binary64 coordinates independently of
the native solver. See [scope and proof](planar-contours.md#exact-boolean-certificates).

Run `node scripts/benchmarks/planar/exact-boolean.mjs ../proof.json` in the
repository root. This separate run certified 6,000 linear and 300 disk
results. None of the 6,300 deliberately changed controls received an exact
certificate. No engine refusals occurred in this family. Run
`node --test tests/planar-exact.spec.mjs` with `KJDRAW_EXACT_STRESS=64`
for affine transforms, holes, contacts, wrong answers and tiny areas.
116 targeted Node tests passed and all five benchmark tracks ran.

A triangular clip with an intersection at 1/3 has no exact binary64
vertex there. The nearest rounded polygon remains unverified even if
its drawing error is acceptable. The checker also declines unsupported
profiles or budgets. This is a property-specific result, not a claim of
formal program verification or exactness for all Boolean operations.

## Additional writeback checks for multiple islands

Predecessor `35c88d5f`. WASM
`5c7bbf474618e338473dd2d1974fbf27ac8a90a9c2508fccecb599f444fad1f7`.
Adding a distant third island could prevent repair of an otherwise
repairable pair. Isolate independent conflicting pairs, charge each
translation to its own ring and check the entire drawing again. A ring
in two conflicting pairs is still outside this repair strategy. The
[multi-island checks](../scripts/benchmarks/planar/writeback-multi.md)
went from 1,088 checked and 1,216 refused to 2,304 checked. The original
1,152 two-island CGAL and separator cases still pass.

## Additional offset checks in rotated frames

Predecessor `9f35be60`. WASM
`282cf3d5a03890f11b01834511e827a38b9d95d92b7a283e1f02eaa45a1fb29b`.
Map the concentric squares in stage 3 by (3x − 4y, 4x + 3y)
and erode by 5. Their five components have area 25(8 − π) in total.
The earlier path refused this exact collapse. A lossless rotation and
optional reversible unit change allow the same support cancellation
as for axis-aligned boundaries. Residual checks are required in both
directions. Rounded projections do not establish exact coincidence.

Run `node scripts/benchmarks/planar/offset-directions.mjs ../directions.json`.
All 480 exact cases passed count, winding and analytic area checks.
Changing the distance by one binary64 step in either direction yielded
48 checked and 432 refused on each side, with no detected silent errors.
The area comparison uses the limiting formula only as a numerical reference
for the neighbors. Their topology expectations differ. General rotations
and these near-critical cases remain open. All five tracks, the 1,128
nested offset operations, 90 Rust and 118 targeted Node tests passed.

## One representable step before and after contact

Predecessor `b17e0266`. WASM
`ebdda720947bbc645a9dc3ef90134bc7a443cbc342affc32b9b5b41cc785dffb`.

| Rotated box cases | Checked | Refused | Detected silent errors |
| --- | ---: | ---: | ---: |
| One step below | 264 | 216 | 0 |
| At contact | 480 | 0 | 0 |
| One step above | 480 | 0 | 0 |

Reproduce with `node scripts/benchmarks/planar/offset-directions.mjs ../directions.json`.
Then set `KJDRAW_CGAL` to the [offline adapter](../scripts/benchmarks/planar/cgal/README.md)
and run `node scripts/benchmarks/planar/offset-topology.mjs ../directions.json ../relations.json`.
For 744 successful off-threshold operations, all 8,520 ring pairs had
the expected containment or empty regularized intersection. This comparison
cannot exclude every isolated point contact. The 216 remaining refusals
are at world coordinates of magnitude 99 million, where projection would
change the relationship between two boundaries.

For rectangles strictly before first contact, the kernel checks separation
and looks for a common directed displacement with exact endpoint sums.
After a band splits, an inset side cuts the adjacent corner circle at a
transverse distance √(w(2r − w)), with w the original strip width and r
the absolute offset. Evaluating the product avoids cancellation between
squared lengths near tangency. This path requires nested rectangles in a
lossless orthogonal frame, adequate corner clearance and at least one
closed side for each affected band.

For a separated corner, rounding can change ring area. A bounded bulge
adjustment can reduce this residual before distance and contact checks.
At fixed chord length L the rational arc at parameter t has derivative
magnitude 2Lt(1−t)/(1+k²(2t−1)²) with respect to bulge k. Thus L/2
times the bulge change bounds this adjustment. This bound alone does
not certify total offset error. It is charged separately from translation.

The five tracks ran with all gates passing. The 1,128 nested offset
operations, 3,456 writeback cases, 224 interchange cases, 6,300 exact
checks with negative controls, 92 Rust and 118 targeted Node tests passed.
The wider clean build and test run on `35c88d5f` had 5,722 passes, no
failures and 21 skips. The later offset changes received focused regression
runs. Skipped cases do not count as passes.

## Exact verification of mixed circular boundaries

The verifier now checks simple oriented line and bulge rings, including
major arcs. See the [certificate contract](planar-contours.md#exact-boolean-certificates).
Reproduce with KJDRAW_ARC_EXACT_STRESS=24 and KJDRAW_CGAL pointing to
the standalone oracle. Run `node --test tests/planar-arc-exact.spec.mjs`.
All 3,192 transformed constructions certified, including 2,112 major-arc
cases. All 3,192 translations or added components failed certification.
Independent CGAL area, boundary samples and ring counts agreed. For
large bulges the secondary floating area check now computes the signed
radius directly from the chord and bulge to avoid subtractive loss near
a full turn. The exact checker uses neither area nor boundary samples.

On WASM `ebdda720` run
`node scripts/benchmarks/planar/exact-arrangement.mjs ../cells.json`.
Of 1,968 actual SDK operations, 1,360 had exact set equality, 576 had
a differing open cell and 32 were refused. No translated control was
certified. For example, splitting a semicircle into quarter arcs with
binary64 bulges can preserve topology while changing the exact region.
This stricter test does not revise the historical tolerance scores.
The earlier 6,300 exact cases and their negative controls passed again.
The five-track run passed its gates. These checks neither certify offsets
nor establish a uniform bound for the 576 differing results.

## Single tangencies and positive short Boolean spans

WASM `e9dcfa9854f6a4dc7047fb90a342cc1b94b257baa003df9bec42886817d81d82`.
Repeat the mixed arrangement, exact arrangement and orthogonal drivers
on the same original requests. The 1,968 mixed and 120 orthogonal cases
passed the CGAL checks with zero refusals. The 32 previously refused
mixed cases also received zero symmetric difference certificates, at
10⁻⁷ and with no tolerance retry. A separate 10⁻⁸ replay passed 32/32.
The short-line rule adds a mandatory exact comparison for either side
of the reference check. It rejected 128 mutations including a half-strip
translation and a missing strip. Input minimum length remains unchanged.

At isolated tangencies, restoring the source arc avoids approximating
the contact with two rounded bulges. Retaining explicit junctions at
multiple contacts preserves pinch decomposition. Compared with
`b65322c6`, 48 tangent results and 32 thin regions newly certified.
Of 1,968, 1,440 certified exactly and 528 differed in at least one open
cell. No translated negative control certified. The full mixed corpus
passes tolerance checks only. See [limits](planar-contours.md#mixed-line-and-arc-booleans).
The Rust suite passed 93 tests and the focused Node run passed 124.

## World-coordinate bands below the first collapse

WASM `8fd5be920cb17554924aab27161ee9a46ccd2e334d01ea7ee70d7a828f8bedbb`.
See [reproduction and limits](../scripts/benchmarks/planar/offset-clearance.md).
At a distance one binary64 step below contact a valid local solution
can round onto its neighbor near 99 million. Directed support shifts
and native circular fillets resolved all 216 previous refusals.
The direction corpus passed 1,440/1,440. The 480 pre-contact rows
had 1,152 strictly nested adjacent pairs. The separate high-precision
support check on 216 cases measured maximum error 8.820 × 10⁻⁸ or less
against a 10⁻⁷ budget. The 1,128 nested operations, 94 Rust and
127 focused Node tests passed, as did the five-track gates.

The additional rectangular stress driver passed 1,887 of 2,520, with
633 refusals and zero inconclusive nesting results. Its 1,677 accepted
approaching cases gave 5,971 strictly nested pairs and maximum measured
support error below 9.964 × 10⁻⁸. The remaining 210 accepted cases widened.
The finite lattice search can fail even when other solutions exist.

## Longer rectangles and lattice projection

WASM `26a1ee3d2ab9b9b3c1c2aca8bd33b859354a4778aef2b7b02a153d3addea6e1c`.
The old square search could miss both admissible tangent positions near
19 million for normal (7,24). A primitive normal and an integer Bézout
solution now generate candidate pairs along parallel lattice lines.
For (33,56) at 99 million, the first support lacks a valid pair, so the
second support matters. Long sides may require limiting the area fit
by the support distance. The solver checks convexity, distance, area
allowance and the representability of the resulting vertices.

Reproduce with the [rectangular driver](../scripts/benchmarks/planar/offset-clearance.md).
All 2,520 cases passed strict nesting and the perimeter-scaled area
check, up from 1,887 at `612ad056`. The 2,310 approaching cases passed
continuous support checks with 8,610 strictly nested adjacent pairs.
Maximum measured support error was 9.999546 × 10⁻⁸ or less at 10⁻⁷.
Only 1,973 met a separate fixed area target of 10⁻⁷ square units.
547 exceeded it, up to 0.00020105 square units. The original 1,440
direction cases retained their fixed area threshold and passed.
The 1,128 nested operations, 95 Rust tests, 127 targeted Node tests
and five-track gates passed. Arbitrary concave inputs and unbounded
lattice searches remain outside this construction.

## Reconstructing circular spans without angle subtraction

WASM `90ff578482a2277c2a3b5b1330e51e173cee26d1abb1ee481de04fb0f2f8d5a1`.
The radius-five semicircle clipped to the chord from (4,3) to (−4,3)
produced bulge 0.4999999999999999 instead of exactly 0.5. When both
endpoints lie on the parent circle, scale both radius vectors U,V by a
common positive factor. With D = |U−V|² and S = 2|cross(U,V)|, the minor
arc bulge magnitude solves Dk² + 2Sk − D = 0. The construction compares
the positive root against the exact rounding midpoints at level 4.
It does not project rounded endpoints back onto the original circle.

Run `node --test tests/planar-arc-exact.spec.mjs` for 288 end-to-end
cap constructions with independent exact set checks. The 1,968 CGAL
comparisons passed again, including 16 additional exact matches over
`817cb212`. The exact driver counted 1,456 exact and 512 differing
results with zero refusals and zero accepted forgeries. A quarter
circle requires an irrational bulge, so a correct binary64 rounding
can still differ from the ideal region. The five-track gates and
96 Rust and 128 focused Node tests passed.

## Reopening the entire mixed arrangement corpus

On `ce6b95c4`, run
`node scripts/benchmarks/planar/arrangement-readback.mjs ../exchange.json`
with Python and ezdxf 1.4.4. All 1,968 operations survived each of
JSON, KJD and DXF with the same directed cycles and exact checker outcome.
304 results were empty and the other 1,664 contained 2,464 rings.
An independent ezdxf read recovered those rings and 3,600 arcs from
the 1,968 DXF files, including their orientation and millimeter units.

This checks fidelity to the emitted representation. All 1,456 exact
results remained exact. The same 512 rounded results still differed
from their mathematical targets. The test uses closed LWPOLYLINE
entities and makes no claims about styles or other entity types.

## Coarse world grids with oblique supports

WASM `d4cbd9236a6dedf838d91c7368a8b22819cc3d3517f6521291634ee39e7d2ecc`.
At 901 million, one coordinate step is about 1.19 × 10⁻⁷. A support
normal proportional to (33,56) can move by just one sixty-fifth of a
step. The solver now considers longer tangential moves in this regime
and checks the final normal error and per-ring area. For the axis-aligned
normal (5,0) the projection still cannot fit within 10⁻⁷.

In the [world-grid stress test](../scripts/benchmarks/planar/offset-clearance.md#coarser-world-grids),
the original solver at `5d6583ff` had 870 passes, 220 refusals and 10
area mismatches. Now 1,024 pass, 66 refuse and the same 10 exceed the
absolute area target. All 154 newly accepted cases passed both limits.
The run still exits 1. The 1,034 emitted cases had 3,824 strictly nested
pairs. The 2,520 rectangular results retained their previous counts,
including 547 above the separate fixed area target. The 1,440 direction
cases and 1,128 nested operations passed.

All five track gates, 97 Rust and 128 focused Node tests passed. The
1,968 mixed comparisons and file reopens, 120 orthogonal cases, 3,456
writeback checks, 6,300 exact controls and 224 independent interchange
cases were rerun. Exact mixed coverage remains 1,456 of 1,968.
An isolated full build and Node run on the earlier intermediate WASM
`99ca9cc8` passed 5,727 tests with 21 skips. Later changes received
focused runs only.

## Measuring the 512 rounded results

On WASM `d4cbd923` the 1,968 standard and 32 tight mixed comparisons
passed the CGAL checks. Of the standard results 1,456 were exactly
equivalent. All 512 remaining results had a positive lower bound on
symmetric difference area, with maximum upper bound below 3.214e-8
square drawing units. A separate 100-digit horizontal integration
landed inside all 512 intervals. The certificates and intervals survived
JSON, KJD and DXF reopening. ezdxf checked 2,464 rings with 3,600 arcs.

The separate continuous test bounded the distance from each of those
512 output boundaries to the combined input boundaries by 1e-7.
None of 512 translated controls passed. Missing edges can escape this
directed check. The 512 results still count as unverified for exact set
equality. See [reproduction](../scripts/benchmarks/planar/arrangement.md)
and the one-ULP circular cap in `tests/planar-difference-bounds.spec.mjs`.

## Area compensation at nested box corners

At origin 77 million, shrink six alternating concentric squares of
side lengths 120 through 20 in steps of 20 by the predecessor of 5.
A straight support can lose a full world grid step. With no free
inner side, trimming the paired sharp corners supplies an additional
degree of freedom. Each new corner removes the product of the arm
length and the inward step. The fit targets net filled area only.
Each corner still has to fit its own displacement and clearance limits.

On WASM `90311c9d` all 10 previous world area failures passed, with
1,034 checked, 66 refused, and 3,824 strict pairs. The world run still
exits 1. All 120 eccentric cases passed, including 672 strict pairs.
The 2,520 extended rectangles passed the perimeter-scaled checks.
The separate count exceeding the fixed absolute area target dropped
from 547 to 508. All 1,440 direction cases, 1,128 nested operations
and 98 Rust tests passed. Reproduce with the
[clearance checks](../scripts/benchmarks/planar/offset-clearance.md).

## Locating discrepancy cells

With the same WASM `90311c9d`, the mixed corpus has 5,272 differing
cells in 512 non-exact results. For every point in those cells the
maximum upper bounds were below 3.54e-9 to the combined input boundaries
and 7.08e-9 to the output boundary. No translated control qualified.
All 1,456 exact results remained exact and all 512 mismatches remained
unverified. Run the [mixed comparison](../scripts/benchmarks/planar/arrangement.md)
and `node --test tests/planar-difference-bounds.spec.mjs`. The two-comb
case deliberately exhausts the distance budget, retaining area only.

## Exact shared-chord arrangements

Subtract a disk centered at (0, −16383) with radius 16385 from the
two-edge region joining (−256, 0) and (256, 0) with both bulges 128.
WASM `90311c9d` returned a spurious hole. The correct result is a
single crescent with bulges −1/128 and 128. The previous split into
half angles changed a coincident support.

The [major-arc supplement](../scripts/benchmarks/planar/major-arcs.md)
previously had 1 exact result, 50 approximations, 36 refusals and
1 topology error. On `2645b7d4` all 88 agreed with the CGAL checks
and exact cell checker, including after file interchange. The independent
DXF reader recovered 128 arcs. All 1,056 transformed comparisons passed.
This covers exact two-node constructions, with no claim for general
arrangements of multiple major arcs. The original 1,968 comparisons
still passed with 1,456 exact. A separate 3,948-case minor-arc probe
found 42 non-exact results when combining a disk and its subarc.

## Preserve complete source rings through coincident splits

Union of a disk with its own circular segment used to depend on
operand order. For bulge 3/128, take r = 1 + (3/128)² and cut the
disk at height 1 − (3/128)². Copy the intact disk when all its
directed pieces survive and no extra piece is selected. This avoids
introducing an unnecessary rounded seam. Reversed or missing pieces
disqualify the source.

Run `node scripts/benchmarks/planar/minor-arcs.mjs ../minor.json`.
The 329 analytic fixtures cover internal and external tangencies,
partial coincidences, microgaps and holes. Twelve transformations
per fixture gave 3,948 exact matches on WASM `c5edd215`, including
the previously non-exact 42. The 88 major cases and 1,056 transformed
major comparisons also passed. The independent reference here checks
binary64 regularized sets and ring roles, without guaranteeing measured
area or arbitrary input equivalence.

## Conserve net area by moving fillets together

The [extended rectangle run](../scripts/benchmarks/planar/offset-clearance.md)
on WASM `78c75d8d` passed all 2,520 cases. The additional fixed
1e-7 square-unit target had 508 misses on the prior build and zero
here. The maximum net area residual was below 1.274e-9 square units.
The independent support check covered the 2,310 critical cases.
It excludes 210 widening pairs. Individual ring areas do not have
the fixed absolute bound. This change only accepts improvements within
the original displacement tolerance. See the regression for long
asymmetric boxes in `offset_depth.rs`.

All 120 eccentric cases, 1,440 direction cases, 1,128 nested operations,
101 Rust tests and 144 focused Node tests passed. The world run remains
at 1,034 of 1,100 with 66 explicit refusals.

## Nearly touching oblique rectangles on coarse grids

For two nested squares rotated by the vector (4,3) near 901 million,
an axis step can exceed the entire allowed displacement. The projection
of that step on a side normal can be smaller. The construction checks
integral normals, transition arcs, area residuals and translation before
acceptance. The restricted tilt construction additionally requires a
concentric stack with exact band widths.

On WASM `8bb04e99`, 44 previously refused oblique cases passed the
[world comparison](../scripts/benchmarks/planar/offset-clearance.md).
There were 1,078 successes and 22 explicit refusals, with 4,018 strictly
nested pairs in the successes. No net area mismatches. The run exits 1.
The remaining cases are axis-aligned. Retaining the origin separately
gave 22 successful local computations with 82 strict pairs and maximum
support error below 1e-13. All 22 lost the strict nesting witness when
flattened. They remain excluded from the world success count.

The 2,520 extended rectangles still met the fixed area target.
The 120 asymmetric nests, 1,440 direction cases and 1,128 nested
operations passed. The live WASM passed the 3,948 minor comparisons
and the 88 major cases including interchange. The standard mixed
corpus still has 512 non-exact results.

## Preserve implicit contacts on complete semicircles

On WASM `d74d5459` the exact count increased from 1,456 to 1,488 of
1,968 with the same inputs. The 32 improvements are four comb tips
touching a box and a disk touching the diameter and rim of a half-disk,
each in 16 frames and windings. Repeated points on the same walk still
split. All 1,968 CGAL comparisons and 32 tight replays passed, including
the documented alternative walks. JSON, KJD and DXF reopening retained
the results. ezdxf counted 3,488 arcs. All 102 Rust and 148 focused Node
tests passed.

The remaining 480 are unverified for exact set equality. A separate
[integer analysis](../scripts/benchmarks/planar/representability.md)
finds 384 requiring irrational vertices, 80 requiring irrational
half-angle components and 16 more with that obstruction under the simple
ring requirement. These limits apply to the current finite binary64
line and bulge representation. They do not apply to algebraic coordinates.

## Major arcs through arrangement and writeback

WASM `a340f5e6` keeps original major supports until Boolean faces have
been classified. Line and arc cuts use the signed chord side. The
ordered probes use bounds on the ratio of the two endpoint distances.
Offset subdivision is unchanged. See the [reproduction commands and
fixtures](../scripts/benchmarks/planar/major-seams.md).

On `9c667c0c` the 222 seam cases had 32 exact answers, 23 wrong ring
counts, seven lost contacts, 111 further unverified results and 49
refusals. For example, subtracting the same cap expressed as bulges
1.25 and 0.75 from bulge 32 could leave a spurious component. Now
all 222 are exact, including four tiny straight tab intersections.
Both SDK and WASM agree with the witnesses and CGAL checks.

A separate 1,440 general cuts passed the CGAL comparisons with no
refusals at length tolerance 1e-7. Of these, 233 were exact. The
other 1,207 have cell discrepancies. Their sampled boundary checks
cannot certify an everywhere distance bound. The structural gate
also caught an extra near-tangent crossing missed by those samples.
A partial sweep over a half turn in a rounded walk can use two
native arcs, with no splitting during intersection discovery.
The SDK still requires exact set equality for unsplit major outputs.

The original 1,968 cases retained 1,488 exact sets and 480 bounded
discrepancies. The 32 tight replays, 88 major and 3,948 minor cases,
109 Rust tests and 151 focused Node tests passed. The remaining
limits include finite precision at irrational cuts, the SDK certificate
budget and small curved regions below the area floor.

## Complementary circular segments

On `42c94eae`, 376 of 440 disk-minus-segment cases in the
[small-arc suite](../scripts/benchmarks/planar/small-arc-cycles.md)
changed the circular support. For example, a disk centred at
(0, −2.44140625) of radius 2.44140625 minus the segment from
(−2.34375, −3.125) to (2.34375, −3.125) with bulge 0.75 should leave
two bulges of 0.5 meeting at the origin and the closing chord.

WASM `860bcea6` recovered all 376. All 2,420 requests now have exact
set certificates and matching ring counts. The implementation tries
a single minor arc or a pair of arcs whose bulges sum to one. Each
candidate must share the original support by exact substitution. The
tests perturb the source bulge by one binary64 step in both directions
to ensure an almost matching circle cannot use this shortcut.
The rule is limited to a disk and a single straight chord on the same
circle. It does not guarantee a representable seam for every chord.

The 222 seam cases remained exact. All 1,440 general cuts passed the
CGAL checks with 233 exact sets. The Rust and Node suites passed 110
and 151 tests respectively.

## Exact clipping of disks by one active polygon side

On `6174a53c` the separate [disk clip tests](../scripts/benchmarks/planar/small-arc-cycles.md#exact-disk-cuts)
had 420 exact sets in 528 requests. For instance a disk with centre
(0, −0.78125) and radius 0.78125 clipped above y = −1 has a cap
that can be represented by two half-sweeps of bulge 0.5. The other
part uses one bulge of 0.75. A horizontal or vertical disk seam can
produce unnecessary rounded fragments on either side.

WASM `40bc35b5` recovered all 108 discrepancies. All 528 analytical
witnesses and actual outputs passed the exact verifier. The single
active side restriction excludes corner cuts. Candidate seams use
equal halves or the existing asymmetric construction. Every emitted
support in the shortcut must agree exactly with the source circle.

The 2,420 small-arc cases, 222 major seam cases, and 1,440 sampled
CGAL cuts (233 exact) retained their results. The Rust and focused
Node suites passed 111 and 151 tests respectively.

## Independent faces at repeated explicit contacts

A rectangle minus a contained strip touching each horizontal edge
at n isolated arc vertices has 2n open components. One outer walk
and one hole can encode the same regularized set. WASM `2d82d4fa`
traces the components individually when a nested difference retains
both complete boundaries and every junction is already an endpoint
or lies exactly on a straight edge. This changes contour counts for
these inputs. A single contact or a cut requiring subdivision of
an arc can still keep the outer and hole representation.

The [contact suite](../scripts/benchmarks/planar/pinch-cycles.md)
passed 432 exact comparisons. For the 72 two-sided differences, all
4, 6 or 10 exterior walks matched the analytic component counts and
the directed edge multiset, including bulges. The prior grouping
already had correct set geometry. These 72 are representation changes.
Along with the 2,420 arc cases and 528 disk cuts this gives 3,380
exact comparisons in three correlated synthetic suites.

The 222 major seam cases remained exact. Of 1,440 CGAL cut comparisons
all passed within tolerance and 233 were exact. The original 1,968
cases retained 1,488 exact sets. The Rust and Node suites passed 112
and 151 tests respectively.

## Unrounded intersections for two simple rings

At x = 99,000,000, intersect a radius-0.125 semicircle with the
half-plane above y = 0.125 − 2⁻⁵⁶. Both ends of the remaining cap
round to the same binary64 point. The new
[algebraic boundary API](planar-contours.md#preserve-intersections-before-rounding)
retains the two roots and their parent curves, including across JSON.
The original floating-point API remains separate.

WASM `d77c3c0b` emits quadratic roots before rounding. The SDK compares
the trimmed contact sets and walks the selected line and arc spans.
A reported budget failure on identical 683-edge convex polygons came
from counting shared endpoints several times. Ownership at the start
vertex and a limit on actual subdivisions allow two identical 2,048-edge
rings. The 35-by-35 crossing comb has 4,900 crossings. Its intersection
has 1,225 exteriors, its union one exterior and 1,224 holes.

The [reproduction guide](../scripts/benchmarks/planar/algebraic-boundary.md)
separates the independent two-axis graph check from the approximate
CGAL projection comparison. All 3,994 main cases passed the graph
check and all 1,968 projections met the CGAL comparison criteria.
The stress replay checked 1,890 additional cases. It recorded
36 invalid and 12 over-budget rejections separately. Chrome preserved all 60 same-cell pairs through JSON. The ordinary
DXF run still has 1,488 exact sets and 480 bounded discrepancies
over 1,968 cases, all reopened with ezdxf 1.4.4.

## Self-intersecting walks and Boolean sequences

The simple-ring interface keeps the same input contract. Two
[additional interfaces](planar-contours.md#self-intersections-holes-and-chained-operations)
take closed walks with explicit even-odd or nonzero filling.
A straight path retraced in reverse has zero winding. A circular
walk traversed twice distinguishes the two rules. A repeated closing
point with zero bulge contributes no edge. Source indices remain
stable across these degenerate inputs.

The arrangement compares winding on both sides of each atomic span
using symbolic perturbation. At contacts it orders outgoing tangents
by exact cross products and breaks ties by signed curvature. This
replaces the two-ring continuation heuristic. The same Rust/WASM
event export supports both paths. Boolean programs evaluate the
original source curves in one arrangement. In the oblique cap test,
two distinct endpoints round to the same point near 99 million.
A second split and a union recover the cap without rounding either
endpoint.

The [region replay](../scripts/benchmarks/planar/algebraic-boundary.md#multi-ring-walks-and-sequences)
covers 2,451 additional closed-walk or sequence requests. The browser
check replays a subset. Inputs with ambiguous zero-length arcs remain
invalid.
The new closed-walk paths passed these 2,451 cases. The ordinary
DXF output remains subject to its separate rounding checks.

## Faces from open line and circular networks

A spanning line cuts a circle into two bounded faces. A branch
ending inside a face contributes a pair of directed half-edges to
one walk. The [network API](planar-contours.md#open-line-and-arc-networks)
preserves these incidences even when several source spans overlap.

The constructor sorts directed edges at each vertex, walks the left
faces and joins boundary components via empty intervals of exact
sections. It checks Euler's identity before returning. Disjoint
segments use an active interval set during sectioning. This permits
the 4,096-curve horizontal and vertical disjoint tests without
quadratic full scans. The [network replay](../scripts/benchmarks/planar/algebraic-boundary.md#open-curve-networks)
checks 1,054 synthetic arrangements independently, including all
source directions and the assignment of detached trees and islands.

The interfaces use finite binary64 source coordinates and bulges.
They require matching unrounded WASM events and enforce explicit
work limits. A network walk is not necessarily a simple polyline.
These results do not imply lossless export to other CAD formats.

## World-coordinate circles and dense contacts

Adding `1 + 2**-28` and adding `1` to a center coordinate of
99,000,000 give the same binary64 value. An annulus with these radii
survives in the [algebraic graph](planar-contours.md#exact-circles-and-drawing-previews).
It also survives a read-only preview from KJD. Existing floating
edit and exchange limits still apply.

The [public replay](../scripts/benchmarks/planar/algebraic-boundary.md)
with WASM `eb536b92` checked 3,994 basic cases, 1,902 stress cases,
3,035 region or sequence cases and 1,124 networks. The 10,055 cases
include the original twelve 46-tooth budget rejections, now checked
by a directed comb construction. They exclude 36 invalid inputs,
12 new 54-tooth budget rejections and all browser repetitions.
The verifier also distinguishes four components from a single
touching hole when a square surrounds its inscribed circle.

These finite tests cover endpoint and bulge arcs and exact center
and radius circles. The initial version required angle-based ARC entities to be converted
before entering the network API. The public corpus contains synthetic data only.

## Angular ARC and coincident inputs

The [network API](planar-contours.md#center-and-angle-arc-networks)
now accepts center, radius and angular limits directly. The public
network runner checks 1,920 cases, including 284 analytic ARC
arrangements and 512 seeded mixtures. Together with the other
unchanged groups this gives 10,851 checked requests. The browser
repeats 1,381 of them. The CGAL projection comparison remains limited
to the original 1,968 cases. Ordinary angular endpoints have explicit
error bounds. This does not give exact angular coordinates in DXF.

Previously, repeated copies could exhaust the 250,000 candidate-pair
budget before a single transversal was processed. The network now
groups matching intervals on the common integer grid, using exact
angular phases for partial sweeps. It restores all source references
and directions after splitting. Resource limits remain for distinct
crossings and expanded uses.

## Winding propagation through mixed-curve intersections

Previously, 54 perpendicular teeth per comb produced 11,664
crossings and exceeded the closed arrangement budget. All twelve
requests now pass the independent directed-edge check. The original
requests and identifiers remain in the stress generator.

The solver performs one exact ray query per connected component,
including the contribution from enclosing components. It transports
winding around each vertex in tangent and signed-curvature order.
Coincident intervals update all operands before the fill rule is
evaluated. Reaching an interval from the other end must reproduce the
same winding vector and the same side classification. Each vertex
must return to its starting vector. Integer incidence arrays replace
the persistent collection of full tangent vectors.

The [dense replay](../scripts/benchmarks/planar/algebraic-boundary.md#dense-arrangements)
adds 69 analytic checks. The five public runners now cover 3,994
basic cases, 1,914 stress cases, 3,035 regions and sequences, 1,920
networks and 69 dense arrangements. There are 10,932 checked cases
and 36 separate invalid-input controls. The browser repeats 1,398.

## Open network face assignment

The [network scale checks](../scripts/benchmarks/planar/algebraic-boundary.md#dense-open-networks)
add eight cases. A 91-circle network used to exhaust the subdivision
budget. A 256-circle network now returns 65,280 proper crossings,
512 diameter endpoints, 131,072 edges and 65,282 faces including the
exterior. The largest rotated grid has the same edge count. Checks
cover individual source uses and the face on each side of every edge.
Including this suite gives 10,940 checked cases. Chromium repeats
1,402 of them. Resource refusals are separate negative controls.

## Separating overlapping boxes from actual contacts

The first 354 concentric circles used to require 250,278 half-circle
pair tests, exhausting the native event budget without one crossing.
The integer filter now returns 354 connected components and 355 faces.
Another family has 1,024 circles tangent at a single oblique contact.
The independent checker finds 2,049 vertices, 3,072 edges and 1,025
faces. A rotated fan of 4,095 segments and one crossbar reaches the
input limit. All 4,094 bounded triangular faces are checked.

The scale runner now adds 12 nested-circle and eight fan cases to
the original eight networks. Across six runners, 10,960 cases are
checked and Chromium repeats 1,407. The angle regressions separately
cover 236 disconnected trimmed arcs and one-ulp perturbations on
either side of a tangency. Input and subdivision caps still apply.

## Interior intersections shared by many lines

The 708 segments from (−1, −i) to (1, i) for i from 0 to 707
previously exhausted the pair budget despite having just one
interior crossing. All 4,096 inputs can now share that crossing.
A second construction uses the exact common point (1/3, 1/3).
A transverse cut across 4,095 such lines produces 4,094 bounded
triangles. A separate regression places a horizontal segment one
minimum positive binary64 unit above the origin. It verifies all
707 distinct rational cuts before any coordinate rounding.

Eight analytic checks bring the public total to 10,968. Chromium
repeats 1,409. Neither count includes the subnormal unit test or
the negative controls.
## Repeated contacts on circles, arcs and segments

The previous candidate limit rejected 354 circles sharing two
crossings and 708 different arcs sharing one chord. Both now pass.
An independent analytic oracle verifies 2,048 full circles at two
vertices of degree 4,096. A second family uses two irrational roots.
For 4,095 arcs sharing both endpoints, a transverse line produces
8,188 bounded faces. These tests verify each directed interval
and face assignment after JSON serialization.

The [scale runner](../scripts/benchmarks/planar/algebraic-boundary.md#repeated-circular-contacts)
adds 14 cases for 50 in total. The six public runners cover 10,982
cases, including 1,413 repeated in Chromium. The 4,096 input and
131,072 subdivision bounds still apply. These results concern the
algebraic arrangement interfaces only.

## Shared angular endpoints

A chain of arcs on one circle now shares a phase table. The checked
ordering on each semicircle determines the cuts for all of its arcs.
The exact source direction and every copy survive splitting.
One near-quadrant endpoint may use 1,536 bits while the other uses
96. The common bound remains valid for existing readers.

Nine additional [angular chains](../scripts/benchmarks/planar/algebraic-boundary.md#angular-chains-and-near-contacts)
bring the six public runners to 10,991 checked cases. Chromium repeats
1,417. A separate set of 264 contact checks and 18 forged junctions
covers rational proxy collisions, nearly equal angles and three
intersecting lines. The independent check now uses Euclidean distance
for the displacement bound. These checks do not certify rounded
exchange formats.

## Closed curve networks

The [closed-network runner](../scripts/benchmarks/planar/algebraic-boundary.md#closed-networks)
checked 256 analytic cases and replayed 1,968 arrangements with
independent winding checks and a rounded CGAL comparison. The second
group reuses the earlier mixed line and bulge corpus. Chromium
repeated 256 analytic variants alongside the 1,417 previous checks.
A separate test distinguished a closed chain of 4,096 arcs from a
one-step gap and a one-step overlap. This API takes directed cycles
and retains the angular endpoint bounds. It does not infer closure
between nearby endpoints or validate a DXF export.

At a center of (2²⁹, 2²⁹), a separate xor test preserved all 2,048
alternating shell and hole boundaries even though each circle's
horizontal diameter would round to one point in binary64. An explicit
closure vertex on a polyline can add a zero-length straight use. It
keeps its source ID and contributes no winding. A zero-length bulge
chord remains invalid.

## Section scheduling for disconnected networks

The scan now shares a section among components with overlapping
projections. An integer test skips pairs of strictly nested supports
in the event search. Adjacent hole walks are listed in ascending walk
order. In a replay of 1,920 networks, 1,327 graph hashes matched and
593 differed only in the order of hole references. The 2,224 results
from the closed-network runner matched without reordering.

The scale runner now checks 63 arrangements. Four new constructions
cover 2,048 line/arc caps, 4,096 isolated vertical segments and two
frames of 157 nested groups. A separate [angle stress runner](../scripts/benchmarks/planar/algebraic-boundary.md#component-sections-and-endpoint-separation)
checks 3,618 additional cases. Chromium repeats 1,676 checks.
The rational separator now derives a precision bound from the
quadratic coefficients. That bound applies to quadratic slab
endpoints only. The angular endpoint precision limit is unchanged.

## Large line and circular arrangements

The algebraic interfaces accept up to 131,072 input spans and up to
131,072 uses after splitting. The rounded contour limits are unchanged.
A concurrent-line shortcut reduces work at a shared vertex. The
[large runner](../scripts/benchmarks/planar/algebraic-boundary.md#large-arrangements)
checked 27 constructed cases and separated three budget refusals.
Node and Chrome produced identical graph hashes for the two large
assemblies. This measures geometry construction on prepared data.
The section visit bound and worst-case quadratic pair search remain.

## Shared radical axes

The [large runner](../scripts/benchmarks/planar/algebraic-boundary.md#large-arrangements)
now includes two arrangements of 32,768 circles sharing two contacts.
Each reaches 131,072 uses and has 65,535 bounded faces. Both entire
graphs matched across Node and Chrome. The small independent checker
also covers a single tangent point, no real roots, partial sweeps,
repeated supports and an outlier. The optimization applies to a
detected family. Other dense inputs can still cost quadratic work.

## Indexed face ownership

A network of 4,001 full-width and 4,001 short wires previously hit
the 16 million visit limit despite having no contacts. After a
bounded number of direct sections the solver now indexes the remaining
queries by projected interval. The [large runner](../scripts/benchmarks/planar/algebraic-boundary.md#large-arrangements)
checks each bridge and each nested hole. The subdivision and angular
precision limits still apply.

## Long chains of circular arcs

The [large runner](../scripts/benchmarks/planar/algebraic-boundary.md#large-arrangements)
now checks a circle split into 131,072 arcs, two nearly tangent
segmented circles and overlapping arcs with reversed copies. The
solver caches each phase by its exact hexadecimal digits. This avoids
slow map lookups when many phase integers share low zero bits. A
support pass certifies tip order before individual arc boxes prune
candidates. On eight large inputs, Node and Chrome produced identical
serialized graphs. The analytic checks cover these constructions.
Other support families can still require quadratic work.

## Local refinement of ARC contacts

The [short-arc strip](../scripts/benchmarks/planar/algebraic-arc-strip.mjs)
exercises 65,536 distinct supporting circles with more than two
billion intersecting support pairs and no contacts on the trims.
The solver uses a squared-distance interval to exclude whole groups
of circles when certifying endpoint order. On ambiguous inputs it
groups external contact requests by circle and endpoint phase. A
[regression](../scripts/benchmarks/planar/algebraic-angle-contacts.test.mjs)
checks that distant contacts leave an unrelated arc's rational
endpoints unchanged even when the shared coordinate grid changes.
The [same-circle regression](../tests/planar-angle-arcs.spec.mjs)
checks a line contact in both traversal orders. The affected arc
needs 1,536 bits while a distant arc on that circle stays at 96 bits.
The 6,144-bit isolation limit still applies.

## DXF arc contacts and endpoint edits

Two concentric arcs starting at 68.99999999999999° and 69° and
ending at 90° must keep three vertices and two edges after exchange.
The [DXF regressions](../tests/planar-dxf-degrees.spec.mjs) check
KJD, R12 and 2018. They also cover a 202.5° junction that previously
split after an endpoint edit. The [bounds regression](../tests/planar-arc-radical-box.spec.mjs)
cuts a radius-five arc at (4, 3) and (3, 4) in both directions and all
four quadrants. The [conversion argument](../scripts/benchmarks/planar/algebraic-boundary.md#angular-endpoints-on-a-fixed-circle)
explains the finite scope of the export test. Radian endpoints without
an exact binary64 degree equivalent still require a round-trip check.

## DXF contacts after a radian edit

A radius-two ARC ending at 0.4636476090008061 radians stops just
before the ray from (0, 0) to (2, 1). Ordinary degree rounding moved
it beyond the ray. A second line starting at (0, −2⁻⁵¹) and ending at
the same point leaves no representable degree in the required open
interval. The [writeback tests](../tests/planar-arc-writeback.spec.mjs)
check both the corrected single-line result and the two-line refusal.
They also cover simultaneous edits to two circles, signed bulges,
clockwise export, and inactive roots on trimmed neighbors. See
[the scope and limitations](planar-contours.md#native-arc-angle-writeback).

## Mixed line and ARC network acceptance

This run uses contour WASM
`eb536b92baa272e47542061ffbae0d15bb90143acd74b2ca4ddc2b0d2da2b9ce`.
It checks the [network contract](planar-contours.md) for XY segments,
signed bulges, native angular arcs and circles. It compares source
coverage, directed edges, contacts and face boundaries. Repeated or
opposite uses of one edge count separately against the subdivision
budget. Open networks retain dangling edges. For closed networks,
equivalent directed boundaries can have different walk decompositions
at a shared vertex.

| Synthetic suite | Checked | Explicit refusals | Unexpected failures |
| --- | ---: | ---: | ---: |
| Angular ordering | 3,618 | 0 | 0 |
| Analytic, grid and mixed networks | 1,920 | 0 | 0 |
| Network scaling | 63 | 0 | 0 |
| Dense contacts | 69 | 0 | 0 |
| Large arrangements including budget controls | 43 | 3 | 0 |
| DXF contact order after endpoint edits | 2,776 | 8 | 0 |

These suites overlap. The large controls exceed the input or split-use
limit of 131,072. The eight DXF cases could not preserve contact order
on the available degree grid. None of the eleven refusals produced a
checked result. Chrome repeated 1,697 checks, including nine large
networks whose input and graph hashes matched Node. A separate offline
CGAL replay matched the directed boundary intervals for 288 closed
cases. Three had a different grouping into walks. This comparison
covers the shared representable inputs only.

To rerun the synthetic suites from the repository root, use fresh
output paths. Set `KJDRAW_CHROME_PATH` to an installed Chrome executable
if Playwright's Chromium is unavailable.

```sh
node scripts/benchmarks/planar/algebraic-angle-stress.mjs angles.json
node scripts/benchmarks/planar/algebraic-networks.mjs networks.json
node scripts/benchmarks/planar/algebraic-network-scale.mjs scale.json
node scripts/benchmarks/planar/algebraic-dense.mjs dense.json
node --expose-gc scripts/benchmarks/planar/algebraic-large.mjs large.json
KJDRAW_LARGE_NETWORK=1 node scripts/benchmarks/planar/browser.mjs > browser.json
python -B scripts/benchmarks/planar/arc-dxf-reference.py angles-dxf.json
node scripts/benchmarks/planar/arc-dxf-contacts.mjs dxf.json angles-dxf.json
```

The [near-tip regression](../tests/planar-angle-arcs.spec.mjs) separates
two same-circle endpoints at `2^-740` and `2^-740 + 2^-792` without
raising the precision of an unrelated arc. A general angular endpoint
has a certified enclosure. Its displayed point is a representative.
The 6,144-bit isolation cap and the input and output budgets still
apply. Neither a successful construction nor the browser replay
guarantees that an arbitrary binary64 projection or DXF export
preserves topology.

## Adaptive predicates, intersections and measurements

The [precision suite](../tests/precision-oracle/README.md) compares
the same binary64 inputs against a separate Python reference in Node,
Chrome and native Rust. Both JavaScript and WebAssembly run in each
JavaScript host. Run `node tests/precision-oracle/verify.mjs` after
installing the prerequisites. The comparisons below count each case
once per implementation. Empty intersections are valid results.

| Operation | Inputs | Matched results | Matched refusals | Mismatches |
| --- | ---: | ---: | ---: | ---: |
| Orientation | 492 | 489 | 3 | 0 |
| Line, ray and segment intersections | 1,872 | 1,762 | 110 | 0 |
| Line and circle | 628 | 585 | 43 | 0 |
| Two circles | 656 | 651 | 5 | 0 |
| Total per implementation | 3,648 | 3,487 | 161 | 0 |

The SDK filters clear misses before exact evaluation. Uncertain cases
use dyadic arithmetic and round rational or quadratic constructions to
binary64. Degenerate directions, invalid tolerances or radii, and
unrepresentable intersections are counted separately. Close projected
segments must satisfy the gap rule on both applicable axes. The first
operand still determines the ordering and representative of a short
positive overlap.

The [measurement regressions](../tests/precision-measure.spec.mjs)
include a unit square translated by `2^27` and a horizontal segment
of length `2^600`. The signed area stays one. Projecting (1, 1) onto
that segment starting at the origin gives (1, 0) and distance one in
either direction. The nearest point and distance are computed before
rounding the parameter. Reconstructing a point from a rounded parameter
can lose information. JS and the raw WASM distance API retain their
respective thresholds for treating a short segment as degenerate.

The [straight-path tests](../tests/precision-line-length.spec.mjs)
cover the JS reference, the raw Rust/WASM function, the WASM adapter
and the registered SDK backend. For example, appending two unit edges
to a segment of length `2^53` must give `2^53 + 2` in either direction.
Rounding each addition independently would lose both short edges.

For straight paths, `polylineLength2` and Rust
[`polyline_length`](../runtime/kjcore-rs/crates/kjcore/tests/path_length.rs)
filter well-separated results using compensated differences, products,
square roots and sums. When the final rounding is ambiguous, they
recompute from the original binary64 vertices, bound the sum of the
square roots and refine until both bounds round to the same value.
The closing edge participates in the same sum. Unresolved bounds at
the precision limit produce an error. A custom backend can still
supply its own length implementation. The accuracy checks described
here apply to the built-in implementations and finite results.

This validation covers the listed predicates, constructions and
measurement examples. Arc segment area still uses transcendental
functions. The suite makes no claim about spline intersections, exact
DXF writeback or arbitrary contour offsets.
