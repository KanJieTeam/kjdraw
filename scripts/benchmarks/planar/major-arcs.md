# Major-arc arrangements

Run this supplement separately from the original arrangement suite.
From the repository root, point `KJDRAW_CGAL` at the separately built
[CGAL executable](cgal/README.md). Use a fresh report filename every time.

```sh
node --test scripts/benchmarks/planar/major-arcs.test.mjs
node scripts/benchmarks/planar/major-arcs.mjs major.json
```

For each of eight powers of two k from 2 through 256, the test uses
x = 2k, h = k² − 1 and r = k² + 1. The identity x² + h² = r² puts
both (−x,h) and (x,h) on the same circle. From left to right the
counterclockwise major arc has sagitta r + h = kx and thus bulge k.
The complementary return arc has sagitta r − h = x/k and bulge 1/k.
The original endpoints, the circle diameter and both bulges are exact
binary64 numbers. Eleven constructions per k give 88 cases at 10⁻⁷.

The fixed witnesses include cuts by a chord, matching circles expressed
with different seams, cap complements, holes, two crossing circles and
crescent subtraction. Each witness must pass the exact SDK checker and
separate CGAL area, topology and sampled boundary checks before scoring.
For outputs, `changedSupport` counts arcs on a different circle than every
input arc, using integer products of binary64 values. A support match
alone cannot establish the correct sweep, winding or Boolean operation.

An unchanged count of exteriors and holes is necessary here. The report
distinguishes refused operations, topology disagreements, other CGAL
comparison failures, geometrically unverified outputs and exact results.
Only the last category passes this exact-representation challenge. The
original arrangement scores and tolerances are unchanged.

Run `node scripts/benchmarks/planar/arrangement-readback.mjs reopen-major.json --major`
with ezdxf 1.4.4 for the 88 JSON, KJD and DXF round trips. The Node tests
also apply 12 transformations per construction, including the identity,
reflections, rotations with scale, reordered vertices and reversed rings.
