# Continuous output-boundary check

The fixed arrangement and exact-Boolean runs answer different questions.
This diagnostic reads their JSON files and independently checks each
nonempty, non-exact result from the arrangement run. It proves a directed
distance bound in drawing units for all emitted edges, including endpoints.

Run Node.js 22+ from the repository root. Generate a full [arrangement
report](arrangement.md) and run `node scripts/benchmarks/planar/exact-arrangement.mjs exact.json`
on the same build. Use new filenames on every run.

```sh
export KJDRAW_ARRANGEMENT_REPORT=arrangement.json
export KJDRAW_EXACT_REPORT=exact.json
node --test scripts/benchmarks/planar/boundary-band.test.mjs
node scripts/benchmarks/planar/boundary-band.mjs band.json
```

Set both `KJDRAW_PREVIOUS_ARRANGEMENT_REPORT` and `KJDRAW_PREVIOUS_EXACT_REPORT`
to include an older pair in the same run. Each pair must agree on the
WASM hash, fixture order and IDs. The checker keeps the original hashes
and counts refusals separately. A refusal, unresolved bound or translated
negative control obtaining a bound gives a nonzero exit code.

## What a bound means

For every point on every emitted line or arc there exists a point on
one of the two input boundaries at distance at most the original request
tolerance. The algorithm lifts the input binary64 numbers to exact integers
with a shared power-of-two scale. It writes each output edge as a homogeneous
quadratic Bézier curve with a positive denominator. For every subinterval
it seeks a single witness from the following list.

- A source line segment whose orthogonal projection contains the full
  subcurve and whose squared perpendicular distance stays in budget.
- A source minor arc whose angular sector contains the subcurve and whose
  radius interval contains every projected radius. For source radius r,
  point radius d and budget e, the sufficient test is
  `(d² − r² − e²)² ≤ 4 e² r²`.
- A disk of radius e at a source endpoint containing the subcurve.

After clearing denominators each test reduces to polynomial inequalities.
Nonnegative Bernstein coefficients prove nonnegativity on the full interval.
Unknown cases subdivide at the exact midpoint, with 64 levels and 32,768
visits per result. The fixed corpus uses at most 128 edges per side and
absolute bulges up to 1. Inconclusive tests yield `unverified`.

A bound says nothing about missing pieces, wrong selection of a source
arc, topology, distance in the reverse direction, or set equality. In
particular it cannot certify that the symmetric difference lies in a
thin band. The separate area enclosure and exact-set diagnostics keep
their original statuses. Input and output are the recorded binary64
geometry, before any subsequent file export.
