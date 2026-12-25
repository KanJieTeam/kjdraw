# Mixed major-arc seams and exact contacts

This separate supplement contains 222 synthetic two-input Boolean requests.
Run from the repository root after building the [standalone CGAL oracle](cgal/README.md).
Set `KJDRAW_CGAL` to the executable path and choose a new output filename.

```sh
node --test scripts/benchmarks/planar/major-seams.test.mjs
node scripts/benchmarks/planar/major-seams.mjs seams.json
```

Two positive native bulges a and b on one circle combine to
k = (a+b)/(1−ab) when ab < 1. The pairs (3/4,1/2) and (5/4,3/4)
give k = 2 and 32. Scale the second construction by 1, 125 and 625.
Each cap uses endpoints (±2ks,(k²−1)s) and radius (k²+1)s. The split
point is the right endpoint rotated back by 4 atan(b). Integer arithmetic
checks the supporting centre and radius before the engine runs.

Eight constructions per cap cover two equivalent seams, an extra chord
split, a tab in both operand orders, circle and line contacts, and whole
and partial shared chords. The remaining five constructions intersect
straight tabs on two major-arc caps. Their exact overlap areas range from
2⁻²⁶ through 2⁻⁶⁴. Every construction has a reflected counterpart and
three Boolean operations. The requested length tolerance is 1e-7.
Four tiny positive intersections fall below the usual area floor of
1e-14. They qualify only with zero translation cost, exact support
and endpoint witnesses for every straight side and an exactly
representable signed area. A positive bulged sliver or a non-dyadic
intersection has no such exemption.

The fixed analytic witnesses must pass the SDK exact set checker and
CGAL exterior, hole, area and sampled boundary comparisons. The thin-tab
comparison cyclically reorders the first input only for the local area
integration anchor. The kernel and oracle receive the original order.

Each successful result must retain the prescribed numbers of simple
exterior and hole rings, pass the SDK exact checker and agree with CGAL
within the existing comparison tolerances. For tangent pairs a separate
BigInt test evaluates the full rational arc projection against the contact
line. A strict separating support certifies lost contact. Touching the
same support alone cannot prove a shared point. The test distinguishes
changed ring counts, proven contact loss, refusal, unverified geometry
and other comparison failures. It exits with code 1 if any request fails.
Input and executable hashes are recorded in the JSON report.

Run the broader cut supplement with the same CGAL executable.

```sh
node scripts/benchmarks/planar/major-cuts.mjs cuts.json
```

For each of eight bulges from 2 to 128, ten displacements and six
second operands, the SDK runs all three regularized Boolean operations.
The 1,440 cases include cuts with irrational coordinates. CGAL checks
the number of exteriors and holes, the area and the sampled directed
distances in both directions. Structural failures from the exact cell
checker also fail the test. A discrepancy between simple boundaries can
pass the sampled comparison, so the report counts exact sets separately.

A regression illustrates the gap. Subtract the cap [(8,−5,2),(0,−5,0)]
from [(−4,3,2),(4,3,0)]. Nearest rounding of the negative subarc at
(4,3) creates a second crossing of y = 3 very near the endpoint.
The area and boundary samples still match. For a certified tangent
join the kernel tries the adjacent bulge toward zero and checks the
intersection count again. Both endpoints stay fixed. This can preserve
a simple ring without making the two represented sets identical.
