# Strict clearance for nested line and arc offsets

Run on Node 22 from the root of a checkout with a built WASM.

```sh
node --test scripts/benchmarks/planar/offset-clearance.test.mjs
node scripts/benchmarks/planar/offset-directions.mjs ../directions.json
node scripts/benchmarks/planar/offset-clearance.mjs ../directions.json ../clearance.json
```

The checker replays all 480 `below` requests with the same WASM.
Each distance lies one binary64 step below the collapse threshold.
The mathematical gap on a critical straight side is strictly positive.
A regularized difference of zero area still admits boundary contact.
This test checks strict containment of every adjacent pair in the nesting
chain. The raw geometry is retained with the input row numbers.

## Witness

Each endpoint and bulge must lift without rounding onto the integer grid
of step 2⁻⁹⁶. All support tests use BigInt. Ring order uses the reported
area as a hint only. The nesting proof itself uses directed boundaries.

- Orient each ring counterclockwise and check that its chords form a strictly
  convex polygon. Require outward minor arcs. Certify that the open arc
  stays strictly between rays from the vertex mean to the two endpoints.
  Every wedge belongs to a single edge. This proves simplicity and ensures
  the polygon lies within the curved ring.
- Prove that the entire next ring lies in the open interior half-plane of
  each outer chord. Every such half-plane has support F. At arc endpoints
  a and b let A and B be its values. With k the bulge and D the projection
  of the clockwise chord normal onto the support gradient, write
  M = (1−k²)(A+B) + 2kD. The rational arc has positive denominator and
  numerator A(1+k²)(1−t)² + M(1−t)t + B(1+k²)t². For A,B positive,
  strict positivity on [0,1] is equivalent to M ≥ 0 or
  M² < 4AB(1+k²)². Each wedge test has one zero endpoint, one positive
  endpoint and requires M ≥ 0.
- To quantify clearance, move each supporting line inward by a power of
  two times the L1 norm of its normal in the support equation.
  The L1 norm bounds the Euclidean norm from above. Repeating the strict
  tests yields a conservative lower bound of 2^`clearancePower` drawing
  units. It is capped at 1. A null exponent means only the strict test
  was successful at the available grid resolution.

This proves separation and nesting of the emitted rings for this family.
It does not certify deviation from the ideal offset, curvature preservation
or arbitrary nonconvex contours. A refused operation and an inconclusive
certificate are separate nonpassing outcomes. The process exits nonzero
for either. Output files must be new.

## Independent support distances

With Python 3 available, run the following commands from the same root.

```sh
node scripts/benchmarks/planar/offset-grid.mjs ../directions.json
node scripts/benchmarks/planar/offset-rectangles.mjs ../rectangles.json
```

The first driver checks 216 approaching large-coordinate bands. The second
generates 2,520 off-center rectangles in ten directions with two to seven
alternating rings, unequal side lengths and cyclic reindexing. It retains
all refusals and exits nonzero for any refusal or unproven result.
The 210 widening two-ring cases use the strict nesting check alone.

For the remaining approaching cases the Python verifier derives outward
normal intervals of the emitted convex boundary. On each interval pair
the support difference is a dot product with a unit normal plus a radius
difference. Its extrema occur at interval endpoints or a stationary
normal parallel to the center displacement. The checker uses rational
comparisons for incidence, convexity and nesting, and 80-digit decimal
arithmetic for the error measurement. It checks both the requested
tolerance and the native reported displacement. The decimal measurement
is not an interval proof. The inputs must be rectangles in nesting order
with exactly representable side lengths. The output must alternate
between sharp and rounded convex loops.

## Reading the rectangular area results

The rectangular driver now integrates the emitted lines and arcs and
compares both this integral and the returned area with the analytic
parallel-body formula. It also counts errors above 10⁻⁷ square units
separately in `area.aboveAbsoluteAreaTarget`. That fixed target is strict
in the original 1,440 direction cases. In the extended rectangular report
the geometric area allowance for each convex ring is Pε + πε² with an
additional 64 binary64 epsilons times its area for numerical evaluation.
Here P is the ideal offset perimeter and ε the absolute distance tolerance.
The two bounding parallel bodies give the outer and inner area bounds.
Allowances add over alternating rings. A successful distance check alone
does not establish any fixed absolute area target. Inspect both columns.

## Coarser world grids

Run the extra stress set with Python 3.10 or newer.

```sh
node scripts/benchmarks/planar/offset-rectangles.mjs ../world.json --world
```

This mode uses 1,100 seeded cases at five origins up to 901 million.
All have approaching sides. For this corpus both support error and
absolute filled area error must stay at or below 10⁻⁷, in drawing units
and square drawing units respectively. The Python support count includes
all emitted boundaries. The summary excludes area mismatches from the
pass count. Any refusal, area mismatch or missing proof fails the run.
The file is written before the nonzero exit, so failures can be replayed.

Run `node scripts/benchmarks/planar/offset-rectangles.mjs ../eccentric.json --eccentric`
for 120 additional asymmetric nests with six or seven rings. These
use the same two strict limits as the world corpus. The engine gets a
permutation of the request rings. The independent checks retain their
original nesting order. The four scales are 1, 5, 13 and 29.

### Separate origin diagnostic

For the 22 axis-aligned world cases near 901 million, run
`python -B scripts/benchmarks/planar/axis_obstruction.py`. It checks
rational inequalities from the [geometric argument](axis-obstruction.md)
with no dependency on kernel results. Its conclusions depend on convexity,
the boundary tolerance and the specified containment or radius condition.

Run `node scripts/benchmarks/planar/offset-local-frame.mjs ../local.json`
to keep the origin separate across JSON and repeat the independent checks.
It also converts the result to absolute binary64 coordinates and requires
that the strict nesting witness fail for every such flattened case.
This diagnostic uses its own representation. It does not change the
public API, the absolute coordinate result or the world score.
