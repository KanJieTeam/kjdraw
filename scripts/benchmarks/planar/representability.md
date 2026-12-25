# Exact representability of the fixed arrangement challenges

This supplement analyzes 512 specific constructions from the original
1,968 requests. It accepts two existing full reports and writes a new file.
It never rewrites the scores or labels a geometrically different output exact.

```sh
export KJDRAW_ARRANGEMENT_REPORT=arrangement.json
export KJDRAW_EXACT_REPORT=exact-arrangement.json
node scripts/benchmarks/planar/representability.mjs representability.json
node --test scripts/benchmarks/planar/representability.test.mjs
```

Use the same build in both reports. The script checks fixture order, the
frozen request hash, the actual inputs and the WASM hash. The classifications
apply to finite sets of simple, closed binary64 line/bulge rings under
regularized Boolean semantics, with no overlapping or canceling boundary
edges. They do not apply to implicit or algebraic curve formats.

## 384 corners with irrational coordinates

The `four-events` strip, the `notch-cross` cut and six near-crossing
families have transverse intersections strictly inside their edges.
For union, intersection and subtraction, a surviving corner switches
supports there. Smooth interiors of lines and arcs cannot represent that
corner, so an explicit vertex is necessary. For the selected fixtures the
source positions are integer multiples of 2⁻²⁵. In that lattice a coordinate
is a rational translation plus or minus the square root of R² − h²,
with an extra factor of 1/2 for equal circles. Each reported integer square
root strictly brackets a nonsquare. Any nonzero rational rescaling and
rational translation retain irrationality.

## 80 angular obstructions and 16 simple-ring obstructions

For a rational bulge k and signed sweep θ, both cos(θ/2) and sin(θ/2)
are rational, given by (1−k²)/(1+k²) and 2k/(1+k²). Finite products of
these rotations are rational in both coordinates. This holds for major
arcs too. A maximal circular boundary piece between two forced support
switches therefore needs rational half-angle components, even after
subdivision. A different circle cannot trace an open part of this piece.

- The perpendicular half-disks require either a quarter or three quarters
  of a circle. Both give sin²(θ/2) = 1/2.
- In the two radius-five cuts, the boundary from (5,0) to (4,3) has
  cos θ = 4/5, hence sin²(θ/2) = 1/10.
- In the notch-touch intersection, deleting any contact disconnects the
  adjacent lobes. A simple loop cannot cover both through the same point.
  At a notch bottom a mandatory switch from the base to a quarter circle
  gives the first obstruction again. A self-touching walk changes this
  representation requirement.

The script records the rational n/d and a strict integer bracket for
√(nd). This proves √(n/d) irrational without trigonometric approximation.

## 32 constructive witnesses

At the four comb contacts the interiors of the two regions are disjoint.
Keep both original exterior cycles. In the two-pinches subtraction the disk
lies inside the half-disk with two isolated contacts. Keep the half-disk and
reverse the disk as a hole. Each returned ring remains simple. The exact
checker also verifies every witness independently in the test file.
A consumer requiring completely disjoint rings, or a separate simple
exterior for every open connected component, imposes a stronger condition.
