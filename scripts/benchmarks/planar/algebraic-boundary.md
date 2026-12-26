# Unrounded Boolean boundaries

Run from the repository root with Node 22, the matching SDK and the
rebuilt contour WASM. Use a fresh output filename for each run. Set
`KJDRAW_CGAL` to the absolute executable path of the
[standalone CGAL adapter](cgal/README.md) for the first report.
The stress report has no external geometry dependency.

```sh
node --test tests/planar-algebraic.spec.mjs scripts/benchmarks/planar/algebraic-*.test.mjs
node scripts/benchmarks/planar/algebraic-boundary.mjs ../algebraic.json
node scripts/benchmarks/planar/algebraic-stress.mjs ../algebraic-stress.json
node scripts/benchmarks/planar/browser.mjs
```

The browser check uses Playwright Chromium or `KJDRAW_CHROME_PATH`.
It returns the actual browser JSON to Node for 60 same-cell checks
in a separate page outside the performance trials.

## What each check establishes

The production path sends candidate pairs to Rust through WASM.
Rust returns unrounded quadratic roots on the trimmed curves or a
coincident-support marker. The SDK recalculates the trimmed roots
with integer arithmetic before ordering cuts and selecting spans.
JSON carries the input sources, exact vertices, edge directions and
loop memberships. See [the API example](../../../docs/planar-contours.md#preserve-intersections-before-rounding).

The offline verifier imports no SDK geometry. After a JSON round trip
it reconstructs the implicit source equations, checks incidence,
simple inputs, nonoverlap and simple directed loops. It compares
the result winding with the requested Boolean of the input parities
in every open slab along both axes. The second direction also observes
vertical edges. Larger inputs use clipped contacts between operands
after proving source simplicity. Sorted nonoverlapping intervals allow
a binary search for the active part of each source.

The independent check is bounded to 320 input edges, 8,192 output edges,
4,096 loops and further work limits. The 4,096-input-edge SDK tests use
separate analytic expectations. A rejected or inconclusive check
never counts as a verified result.

| Cases | Independent evidence |
| --- | --- |
| 1,968 arrangements | Exact graph checks plus a rounded projection compared to CGAL |
| 276 analytic contacts | Expected topology and [root witnesses](algebraic-contacts.md), including 60 distinct pairs sharing one rounded point |
| 88 major arcs, 222 seams and 1,440 cuts | Exact graph checks |
| 756 mixed, 288 extreme and 54 wide cases | Exact graph checks including subnormal inputs and four frames of a 35-by-35 crossing comb |
| 12 dense combs | Direct edge oracle on 46-by-46 crossings |
| 792 junctions | Graph checks and expected numbers of source arcs in each exterior and hole |
| 12 former subdivision controls | Direct edge oracle on 54-by-54 crossings |
| 36 invalid controls | Explicit rejection with the expected category, separately counted |

The CGAL adapter reuses 492 reference requests across transformed
cases. Projection checks use a finite tolerance. They cannot establish
that an algebraic vertex fits a binary64 coordinate or that a DXF
export preserves the same set. The groups include related transforms
and reversals. Report them as regression counts. They do not estimate an
independent random sample success rate.

## Multi-ring walks and sequences

```sh
node --test tests/planar-regions.spec.mjs scripts/benchmarks/planar/algebraic-graph-check.test.mjs
node scripts/benchmarks/planar/algebraic-regions.mjs ../regions.json
```

The independent verifier includes intersections within each input
walk. It uses signed crossings in two directions, then applies the
requested fill rules to the accumulated winding. Its separate
instruction evaluator caches by cell membership. Source metadata,
orientation, step references and output simplicity are checked after
JSON serialization. Region checks allow up to 320 source edges.
Sequence checks allow 1,024 source edges, at most 512 in each walk,
and 32 million writes to the independent evaluation table. Other
work limits can cause an earlier failure.

| Group | Requests | Extra evidence |
| --- | ---: | --- |
| Analytic | 864 | Sector, radial and interval counts, including tangencies and retracing |
| Integer grid | 1,280 | Unit sides, occupied cells, signed areas, connected components and winding |
| Mixed walks | 192 | Seed 0x4f5e8627, signed bulges and repeated nodes |
| Sequences | 115 | 1,732 instructions total, expected loop counts, same-cell roots, self-intersections and a 256-operand program |

The runner records the input, graph digest, sweep counts and failures.
It checks the final boundary of each program. It does not materialize
and certify a separate graph for each intermediate instruction. The
browser driver also executes 46 analytic requests and all 115 programs
outside the timed trials. The standalone CGAL results above cover the
two-simple-ring corpus only.

## Open curve networks

```sh
node --test tests/planar-networks.spec.mjs scripts/benchmarks/planar/algebraic-network-check.test.mjs
node scripts/benchmarks/planar/algebraic-networks.mjs ../networks.json
```

Each source is a line, bulge arc, angle-based ARC or full circle. After JSON round trip
the independent verifier enumerates all contacts, checks each source
partition and the direction of every use. It checks half-edge rotation,
Euler's identity and face ownership across all horizontal and vertical
slabs. Its limits include 512 sources, 16,384 vertices and edges,
three million vertex-source checks and four million source visits
per scan direction. A larger analytic test checks disjoint segments
through the SDK without invoking this verifier.

The report includes 222 analytic cases with prescribed vertex, edge
and bounded face counts, 512 orthogonal networks checked by flooding
the unit cells between line barriers, and 320 mixed networks generated
with seed 81293. Chromium also runs the 222 analytic cases outside the
timing window.

### Sparse network audit

The supplemental offline checker in `algebraic-network-audit.mjs` accepts
`auditNetwork(raw, graph, {sparse:true})`. The default exhaustive checker
and the separately maintained comparison checker keep their original limits.

For a line the sweep encloses all input segments on that support. For any
arc it encloses the entire supporting circle, since even an unoccupied
part can affect the ordering of an angular endpoint. The sweep compares
quadratic radicals exactly, retains equal endpoints and visits the remaining
pairs in their original order. The proof's `pairs` counts all support pairs.
The added `sweep` record gives the selected axis, the number of closed
interval overlaps on that axis and the candidate count after both axes.

The opt-in mode allows at most 4,096 sources and 4,096 expanded spans,
subject to 130,816 projected overlaps and separate three-million limits on
vertex-span products, angular-source/span products and estimated cut work.
Existing output and face-section budgets still apply. Exceeding a budget
is inconclusive. These limits apply to independent verification only.

```sh
node --test scripts/benchmarks/planar/algebraic-audit-sparse.test.mjs
```

## Center and radius inputs

```sh
node --test tests/planar-circles.spec.mjs scripts/benchmarks/planar/algebraic-dense-comb.test.mjs
```

The region runner adds 560 single operations and 24 programs with
circle sources. The network runner adds 70 cases. Both use the
original center and radius to reconstruct exact seams after JSON.
The browser replays all 654 in addition to the 443 earlier checks.
These 1,097 browser runs repeat cases already counted in the public
corpus. The angular extension below adds another 284 browser runs.

## Contact connectivity and dense crossings

Subtract the unit disk from the square with corners (±1, ±1).
The four open corner components require four exterior loops. One
outer square and a touching circular hole give the same winding on
every open cell. The verifier now orders incident branches by their
implicit gradients and signed curvature, inserting missing contact
points temporarily. It rejects a loop joining distinct left-face
walks and allows a single walk to split at a repeated vertex.

The former `oversize` rows keep their IDs. Two perpendicular 46-tooth
combs have 376 source edges, 8,464 crossings and 17,304 split spans.
The [analytic checker](algebraic-dense-comb.mjs) accounts for each
successor, source index, direction and integer crossing, and bounds
the effect of tip arcs on the sign of each loop area. It runs beyond
the general slab checker's size limit. The intersection contains
2,116 islands, the difference 2,117 islands and the union one exterior
with 2,115 holes. All three operations run in four frames. The 54-tooth
requests keep the original `subdivision-limit` IDs and require valid
graphs for all 11,664 crossings per request. A refusal fails the run.

### Dense arrangements

```sh
node --test tests/planar-winding.spec.mjs scripts/benchmarks/planar/algebraic-dense-*.test.mjs
node scripts/benchmarks/planar/algebraic-dense.mjs ../dense.json
```

The dense runner adds 69 cases. It records the input and graph
digests, output sizes, solver times and independent checks after
JSON serialization. Counts exclude the original 54-tooth cases,
which remain in the stress runner.

| Inputs | Cases | Evidence |
| --- | ---: | --- |
| 72 and 96 teeth, three pairs of unequal combs | 60 | Four frames with reflections, all directed edges, hole and component labels |
| 127 teeth | 3 | One frame, 64,516 intersections per operation |
| Circles with collinear centers | 6 | Exact radicals, signed intervals, winding, connected components, clip and tangency cases |

The [circle checker](algebraic-dense-circles.mjs) uses radius R = 2n + 1
and centers (2i, 0). Each distinct pair meets at x = i + j and
y = ±√(R² − (i − j)²). No third circle contains that point on its
boundary. Coverage on a semicircle follows the index order of these
cuts. This gives an independent label for each span and each expected
loop. Smaller instances also pass both general cell sweeps.

With 256 circles and odd parity, the expected arrangement has 65,280
transverse crossings and 512 seam vertices. Its 131,072 directed
intervals bound 32,768 components. The 257-circle case exceeds the
documented interval limit and runs separately as a refusal test.
The browser repeats the twelve original 54-tooth arrangements and
five dense circle cases, transferring one graph at a time.

## Angular endpoints on a fixed circle

Run the [DXF regressions](../../../tests/planar-dxf-degrees.spec.mjs)
and [arc bounds tests](../../../tests/planar-arc-radical-box.spec.mjs)
with `node --test tests/planar-dxf-degrees.spec.mjs tests/planar-arc-radical-box.spec.mjs`.
They distinguish an exact 30° contact from the next degree value on
either side. The [phase argument](phase-contact.md) describes when
a tip lies on another support.

For the edited-radian export check, binary64 π equals
5 × 176855943800711 × 2⁻⁴⁸. A nonzero input has a dyadic degree image
exactly when its integer significand is divisible by 176855943800711,
which is odd and coprime to 36. After removing powers of two, the
remaining multiplier can be any odd integer from 1 to 49. The test
covers both signs and every scale from 2⁻¹⁰⁷⁴ to 2⁹⁷¹ for these
multipliers, including modulo 360 when the unreduced degrees overflow.

```sh
node --test tests/planar-angle-arcs.spec.mjs tests/planar-angular-interval.spec.mjs scripts/benchmarks/planar/algebraic-network-check.test.mjs
python -B scripts/benchmarks/planar/angular-reference.py
node scripts/benchmarks/planar/algebraic-networks.mjs ../networks-with-arcs.json
```

The network runner adds 284 [analytic cases](algebraic-arc-cases.mjs)
and 512 seeded arrangements (seed 0x5eedaa). The browser repeats
the analytic cases. A separate Python cross-check uses a Chudnovsky
series for π and Lambert's continued fraction for tangent. It checks
168 intervals at seven working precisions. This is a numerical check.

The kernel splits a sweep at horizontal seams. Rust supplies the
unrounded contacts of the enclosing semicircles. Each quadrant uses
the parameter t = tan(local angle / 2). Integer bounds on π and
alternating series enclose t. The rational map
(1 − t², 2t) / (1 + t²) has speed at most 2 on the unit circle.
The interval width is at most four units of 2^−bits. Any parameter
inside that interval moves the tip by at most 8 × radius × 2^−bits.
On a horizontal half-circle, x is strictly monotone. Overlapping
bounds during ordering trigger refinement before any output is exposed.

The independent verifier derives the start and end from net directed
use counts and encloses sine and cosine of the full quadrant angle.
It bounds Euclidean distance at all four corners of this rectangle.
Convexity of squared distance bounds every point inside the rectangle.
One negative control moves a tip by about 7.25 and 7.04 units of
2^−96 on each axis. Each component is within eight units, but the
displacement is over ten. The verifier also compares true tip order with
contacts and coincident arcs. A negative control shortens a sweep of
2^−120 radians enough to miss a line at y = 2^−121 while staying
inside the reported coordinate bound. The order check must reject it.

Dense duplicate tests compare every source use and direction against
a one-curve reference crossed by a line. Coverage includes 1,024
segments, 384 circles and 384 partial arcs. A separate test checks
that expanded incidence counts can still exhaust the subdivision limit.

## Ordering contacts during DXF writeback

Run `node --test tests/planar-arc-writeback.spec.mjs` for the
[native ARC export contract](../../../docs/planar-contours.md#native-arc-angle-writeback).
The test examines the numeric DXF fields and the reopened graph.

For a provisional tip move on a single semicircle, x is monotone.
The y range includes the vertical extremum whenever the move crosses
the vertical diameter. On a unit circle the endpoints are enclosed
on the 2⁻⁵⁰ grid. Division truncates by less than one grid unit and
rounding a quadratic radical downward costs at most one because its
coefficient has magnitude at most one. A proxy at 96 bits displaces
the unit tip by at most 2⁻⁹³. Three grid units cover all terms.
After outward scaling and translation a strict gap from the entire
motion rectangle excludes an event. Otherwise the solver uses the
unfiltered candidates when picking a new angle.

### Reproduce the DXF contact benchmark

Use two new file paths in an existing directory. Only the optional
ordinary-angle cases require Python 3.10+ (standard library).

```sh
python -B scripts/benchmarks/planar/arc-dxf-reference.py ../arc-reference.json
node scripts/benchmarks/planar/arc-dxf-contacts.mjs ../arc-contacts.json ../arc-reference.json
```

Omit the reference argument for 2,016 cases at multiples of 30° or
45°, with adjacent binary64 angles on three turns and both traversal
directions. The oracle compares the exact fractions of a turn using
integers. It checks a straight segment, a second ARC with an unchanged
degree endpoint, and a second ARC edited in radians.

The optional [decimal generator](arc-dxf-reference.py) selects 64
oblique rays and 64 eccentric circles where ordinary nearest-degree
conversion reverses incidence. It uses a Machin series for π and
half-angle reduction for arctangent. Each input is run in both
directions with the two neighboring radian values as controls, adding
768 cases. The 125-digit reference is numerical. The runner uses 90
decimal places and flags an inconclusive comparison within 10⁻⁷⁵
degrees. These are deliberately selected cases, so their failure rate
cannot estimate the frequency of problems in a drawing corpus.

The [runner](arc-dxf-contacts.mjs) compares shared source vertices
and shared edges before export, the raw DXF 50/51 fields, and the
reopened graph. Each row retains the input, status evidence and
endpoint data available at that step. A precision refusal is separate
from a checked result. The runner checks that each refusal has a
locked endpoint one representable degree step from the horizontal seam
and the edited phase strictly inside that gap. An unexpected refusal
or a failed comparison sets a nonzero exit code.

## Dense open networks

Run from the repository root with a fresh output path.

```sh
node scripts/benchmarks/planar/algebraic-network-scale.mjs ../network-scale.json
node --test scripts/benchmarks/planar/algebraic-dense-network.test.mjs scripts/benchmarks/planar/algebraic-grid-network.test.mjs
```

Each of 90, 91, 128 and 256 circles crosses every other circle
twice. The checker reconstructs the analytic contacts and verifies
incidence, oriented face walks and the exterior after a JSON round trip.
The four grid checks cover disconnected components, holes, hanging
edges, rotation and the last two admissible subdivision counts.
The browser repeats two circle cases and two grids. Refusing 257
circles or a grid requiring 131,073 spans is tested separately.
Neither refusal contributes to the computed cases.

The same runner now also checks 12 nested-circle networks and eight
line fans. For strictly decreasing nested disks, any contact between
nonadjacent circles must pass through every intervening boundary.
The oracle derives all contacts from adjacent centers and radii,
including a shared oblique contact, and checks the resulting annuli.
Fan endpoints have distinct slopes. Crossbar intersections have
known rational coordinates. The validator reconstructs the triangle
walks and every exterior bridge, including after integer rotation and
translation. The largest fan has 4,095 rays and one crossbar. Chromium
repeats three nested families and two fans in addition to the four
cases above. Run the negative controls separately.

```sh
node --test scripts/benchmarks/planar/algebraic-fan-network.test.mjs scripts/benchmarks/planar/algebraic-nested-network.test.mjs
```

### Interior concurrence

The scale runner also checks eight arrangements of segments meeting
at an interior point. Lines y = i x meet at the origin. Lines
y = (3i + 1)x − i meet at (1/3, 1/3) and cross y = 0 at i/(3i + 1).
The oracle compares rational coordinates without a binary64
projection, then verifies the ordered exterior walk and every triangle.
It covers rotation, translation, reversed source directions and a
transverse cut. Two of these cases run in Chromium.

```sh
node --test scripts/benchmarks/planar/algebraic-concurrent-network.test.mjs tests/planar-networks.spec.mjs
```

### Repeated circular contacts

The scale runner adds six full-circle and eight common-chord cases.
For positive divisors d of N, circles with center ((d−N/d)/2, 0)
and radius (d+N/d)/2 meet at (0, ±√N). The nonsquare construction
uses N = 19,363,639,680,000. The reference checks the squared
ordinates with integers and reconstructs the incident faces from
the ordering of centers. Another family rescales the construction
with a square N. A separate arc family uses fixed endpoints and
varying signed sagitta. A transverse cut meets the apex of each arc.
The browser repeats two circle and two arc cases.

```sh
node --test scripts/benchmarks/planar/algebraic-coaxial-network.test.mjs scripts/benchmarks/planar/algebraic-pencil-network.test.mjs scripts/benchmarks/planar/algebraic-coaxial-region.test.mjs
```

### Angular chains and near contacts

The scale runner includes nine angular chains. They cover a complete
turn, an opening or overlap of one representable angle, a seam, reversed
copies, subnormal angles and small circles at large coordinates. The
oracle compares exact phase coverage against each source use, reconstructs
the walks, and checks endpoint displacement with independent trigonometric
intervals. Chromium repeats four cases.

Run these additional controls separately from the scale totals.

```sh
node --test scripts/benchmarks/planar/algebraic-angle-contacts.test.mjs scripts/benchmarks/planar/algebraic-tips-network.test.mjs
```

For t = 2^−k, k from 44 through 52, one arc starts at angle 2t on
the unit circle. Another starts at π/2 + 2t on a circle of radius t
centered at (1, t). In isolation their 96-bit rational witnesses can
coincide. When both supports are present, their true endpoints must
be separated from each other and from the intersection. Eighteen
negative controls replace the two endpoints by a single junction
while keeping consistent walk and Euler counts. The independent
order check must reject each of these graphs.

## Closed networks

```sh
node --test tests/planar-closed-networks.spec.mjs
node scripts/benchmarks/planar/algebraic-closed.mjs ../closed-networks.json
```

The second command uses the standalone CGAL adapter specified above.
It exercises the closed-network API on 256 analytic variants plus
1,968 mixed line/bulge inputs from the arrangement suite. These are
repeated inputs on a separate path, so do not count them as new
independent geometries. Track D repeats the 256 analytic variants.

The solver transports signed multiplicities between adjacent faces.
The offline checker reconstructs the supporting curves and integrates
winding from outside along slabs in both directions. Within its work
budget it checks every face and every selected dart after JSON
serialization. It also checks the network witness and the simple
cycles at contact points. Only the mixed line/bulge group has an
additional rounded CGAL comparison. For 4,096 angular spans use the
separate analytic phase-coverage test. It checks the intact chain
and requires explicit refusal for a one-step gap or overlap.

The concentric xor test defaults to 64 circles. Set
`KJDRAW_NESTED_STRESS=1` to run it at 2,048 circles (4,096 input
halves). The center is at (2²⁹, 2²⁹) and even the largest radius
vanishes when added to or subtracted from the center in binary64.
The independent nested-circle oracle checks the relative ordering and
all face memberships. The result must contain alternating outer and
hole loops, one for each radius. Repeated straight vertices in a
closed operand contribute zero winding and keep their source indices.

## Component sections and endpoint separation

```sh
node --test tests/planar-separation.spec.mjs scripts/benchmarks/planar/algebraic-scan-network.test.mjs
node scripts/benchmarks/planar/algebraic-angle-stress.mjs ../angle-stress.json
```

The network scale runner includes four further analytic arrangements.
A transverse section can meet all 2,048 disjoint line/arc caps or all
4,096 vertical segments. Two frames of a 4,082-edge fixture have 785
bounded faces and 942 isolated segments. The checker matches directed
walks and the immediate host of every inner boundary and wire. Negative
controls include exchanging two wires or inner rings between owners,
which preserves Euler counts. Chromium repeats three of these cases.

For an unseen component with positive projected width, store the right
endpoint of its projection, including arc extrema. Choose the earliest
such endpoint and a section in the open slab immediately before it.
Every remaining component whose projection starts strictly before that
endpoint crosses this slab, since all projected endpoints delimit slabs.
The remaining positive-width intervals start at or after that endpoint.
No generic section meeting this earliest-ending interval could cover
any of those remaining intervals. This proves minimal section count
for this projection. Rotate to handle zero-width components.
The argument concerns section count, not pair enumeration time.

For two ordered quadratic values, clearing positive denominators gives
a nonzero difference D = A + B√r + C√s. The four choices of radical
signs are roots of the monic integer polynomial
`((t-A)^2 - B²r - C²s)^2 - 4B²C²rs`. Divide out any factors of t.
The absolute product of the remaining roots is at least one. If
M = 2^e exceeds |A| + |B|√r + |C|√s, then |D| > M^-3. In this scale
inward square-root rounding contributes less than M × 2^(-bits) of
error, so 4e fractional bits suffice. A regression brackets √2 with
17,002-bit dyadic bounds using independent digit extraction. It also
checks two distinct radicals and coinciding conjugates. This test
directly exercises the internal separator, without asserting a public
drawing reaches this bit count.

The separate angular runner checks 360 extreme scales and phases,
756 near-contact variants, 2,500 seeded mixed inputs and two 144-arc
networks with close cross-circle tips. The [endpoint contact proof](phase-contact.md)
explains which exact phases can meet another support. The numerical
isolation limit for angular tips still applies.

## Large arrangements

Run from the repository root with a fresh output filename.

```sh
node --expose-gc scripts/benchmarks/planar/algebraic-large.mjs ../large.json
KJDRAW_LARGE_NETWORK=1 node scripts/benchmarks/planar/browser.mjs
```

The standalone run checks twenty networks and 21 winding cases. Three
additional requests exceed the input or subdivision limit. Their
expected refusals are counted separately. The browser option adds the
first eight networks to the standard checks. Compare the input and full
graph SHA-256 values for the two environments. Timings measure an SDK
call with prepared geometry, excluding file import and rendering.

The two assemblies contain 100,000 and 102,400 line and circular inputs.
The latter is rotated and translated and reaches 131,072 uses. The
analytic checker derives source intervals, bridge and face membership
from the placement of each part.

Two additional fixtures each contain 32,768 distinct circles. Choose
positive integer factors p and q with p q = D², where D = 1163962800.
The center ordinate is (p − q)/1024 and the radius is (p + q)/1024.
All pairs share just two points (±D/512, 0) before translation and
rotation. The levels −2q and 2p in units of 1/1024 on the center
line order the lower and upper arcs. The oracle checks every band,
the central lens, both contacts and each source interval. The two
fixtures place both roots on one diameter half or one root on each.

For a section stress case, put n full-width wires over n wires with
pairwise disjoint horizontal projections. The former direct scan
needed n(n+1) visits, exceeding its previous limit at n = 4,000.
The runner uses n = 4,001 and n = 65,536. The second of these two
sizes is Node only. A separate fixture puts wires in nested disks,
annuli, group frames, an outer frame and the exterior. The checker
matches each bridge and each hole to its expected host after JSON
round trip. A rotated frame case runs in Node as well.

The segmented-circle fixtures include two radius-five circles at
center distances 8, 10, and 10 ± 2⁻²³. Each arc is a separate input.
The oracle brackets sine and cosine directly using atan(1/2) +
atan(1/3) for π/4. It derives the two crossing positions from the
radical axis and checks the complete directed boundaries. A second
family overlaps arcs with reversed copies, a long trim, two bulge
semicircles, a whole circle and two transverse lines. A third family
takes the upper half of every coaxial circle plus one reversed copy.
Only half the semicircles pass through the two shared points.

For an approximate unit-circle tip the checker takes the maximum
distance along each axis to either end of its trigonometric interval.
It compares the sum of their squares with the squared displacement
budget. A rational point on the same circle can pass two separate
coordinate tests while violating the Euclidean bound. The
[negative control](algebraic-wheel-network.test.mjs) constructs one
at a nominal angle of 9π/32 using independent half-angle enclosures.
Per-tip precision fields must appear together, apply to two
approximate endpoints and have different values. The common precision
is their minimum.

The [short-arc strip](algebraic-arc-strip.mjs) has 65,536 circles of
radius 2²⁶, with consecutive centers four units apart. All pairs of
supporting circles intersect. Every angle is within 7 × 2⁻³¹ of the
upper pole under the binary64 turn convention. The entire arc stays
within 7/16 of its center in x, so distinct arcs have no contacts.
The oracle checks both endpoints of each arc, its directed use and
its two-edge walk in the exterior face. A second input adds a reversed
copy. These cases measure narrow angular domains. Dense sets of actual
contacts can still require quadratic work.

For a precision regression let t = 2⁻⁴⁸. One arc has center (0,0),
radius 1 and angles 2t to π/4. Another has center (1,t), radius t
and angles 0 to π/4. Add a reversed copy of the first. The actual
trims are disjoint but a 96-bit tip coincides with a contact of the
support circles. The regression requires refinement before any trim
boxes can exclude the pair.

Other fixtures exercise a rational
junction, transverse cuts and a fan with up to 131,072 rays. Repeated
or reversed contours test signed winding beyond 16-bit range. These
oracles rely on the fixture constructions. The small exhaustive
network checker retains its separate work limits.

## Oblique line and arc bundles

Run the standalone benchmark with Node 22 or newer and a fresh output path.

```sh
node --expose-gc scripts/benchmarks/planar/algebraic-oblique-strips.mjs strips.json
node --test scripts/benchmarks/planar/algebraic-oblique-*.test.mjs scripts/benchmarks/planar/algebraic-tangent-ulp.test.mjs
```

The benchmark times network construction on prepared curves, including
the first WASM call. It checks graph structure after timing. The mixed
case contains 100,000 chords along (3,4). Consecutive supporting lines
are five units apart, and each circular segment has sagitta below 0.08.
The angle case uses 16,384 short native arcs near 135 degrees. The
normal spacing exceeds five units and the radial variation is below
0.126. In both cases each input contributes one isolated wire.

The search samples chord slopes only to choose an axis. It encloses
each arc's projection using its endpoints and the two possible
interior extrema. The integer line-offset bounds are widened by one
unit on each side to cover fractional offsets. Disjoint intervals
cannot meet. Equal endpoints, reversed uses and potential contacts
remain eligible for native checks. A dense projection falls back to
the existing search. Worst-case pair work can still be quadratic.

The small cases check a tangent and its two neighboring translations,
a transversal meeting a major arc twice, and 108 mixed arrangements
at adjacent circle separations. Analytic counts and a separate network
audit check different properties. These fixtures do not establish
accuracy for arbitrary curves or measure browser rendering.

## Curved bundles with overlapping projections

```sh
node --expose-gc scripts/benchmarks/planar/algebraic-crowns.mjs crowns.json
node --test scripts/benchmarks/planar/algebraic-crowns.test.mjs scripts/benchmarks/planar/algebraic-monotone-contact.test.mjs
```

A stack of closely spaced arcs can overlap in every straight projection
without any pair touching. For network construction, try the horizontal
and vertical axes and a direction along a curved chord. Every candidate
must be a single-valued graph in that direction, and all domains must
share an open interval. Native angle trims use their supporting half
circles as conservative bounds. The exact midpoint of the common
interval gives a single ordering of heights.

On each side of that section, insert curves in decreasing order of
reach. Every earlier graph spans the new half-domain. Test the entire
neighboring group for contacts and join groups that can meet. A
disjoint group separates the new curve from all farther groups by
continuity. Inserting inside an existing group preserves its joins.
This ordering handles a short intervening segment that ends before
two longer curves meet. A failed projection, exhausted pair budget
or lack of a common section falls back to the existing search. Dense
networks can still require quadratic work.

Using Node 22.18.0, the median construction time over three local
trials on 1,280 mixed wires went from 910 ms at `80b6ba5e` to 93 ms.
The corresponding oblique and native angle cases went from 3,144 to
147 ms and 1,465 to 369 ms. Each output matched its baseline byte for
byte. A separate 100,000-wire mixed run took 4.88 seconds. The harness
times graph construction on synthetic wires, then checks topology and
hashes the output. These timings exclude DXF loading and rendering.

## Cross-loop projection

For the comparison with a floating drawing, keep one vertex-ID map
across all output loops. Shared tips reuse the same graph vertex. Two
different vertices that round to one XY pair invalidate the projection.
The [regression](algebraic-projection.test.mjs) intersects a V-shaped
notch with a horizontal band at x = 500,000,000. The tips are separated
by a quarter of one binary64 spacing. A local area computation can
remain accurate even when the projected topology is wrong. An additional test has eight distinct rounded points and
a proper crossing between two nonadjacent straight edges.

The offline projector reconstructs every rounded support on an
integer grid and checks all pairs for non-vertex contacts and shared
intervals. When a subdivided arc rounds across a contact, it tries
the two adjacent binary64 bulges. Vertices and full input arcs stay
fixed. The search permits 512 candidate trials in total. Each trial
rechecks the entire boundary before any CGAL comparison. Failure
remains a failed projection. The area uses the final projected
coordinates and bulges.

The comparison rows record each change in `projectionAdjustments`.
The zero-based edge number follows flattened output loop order.
Of 1,968 comparison cases, 80 needed adjustments in the current
corpus. The original and adjusted graphs share the exact same source
data. Adjusted projections are approximate and can lose tangency.
These checks do not certify tangent continuity or a global distance
bound. They do not modify SDK geometry, DXF output or CGAL inputs.
