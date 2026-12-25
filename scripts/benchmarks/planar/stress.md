# Native disk and offset stress tests

Run from this directory in a source checkout with Node.js 22 or newer.

```sh
node --test stress.test.mjs
node stress.mjs stress-report.json
```

The report path is optional. Keep generated reports outside version control.
A strict run requires every current request to pass. A refusal remains visible
in a separate counter. A crash or adapter failure terminates the run. Previous
versions are measured independently and do not affect the exit code.

## Inputs and checks

The 4,917 synthetic operations use no uploaded drawings or remote services.
Inputs include two families drawn from reproducible regressions.

| Family | Cases | Independent expectation |
| --- | ---: | --- |
| Native disks | 4,578 | Exact integer comparison of squared center distances with the squared sum and difference of the radii. Areas use two circular segments evaluated in binary64. |
| Merging and separated islands | 51 | Sum of rounded-square areas minus pairwise overlap of adjacent strips and circular caps. |
| Rotated narrow strips | 216 | Rectangle erosion subtracts twice the offset from each dimension. A positive surviving width requires an exterior even when area is small. |
| Three isolated strips | 24 | Two survivors, including one narrow satellite. |
| Narrow necks | 24 | Two lobes, an optional connecting strip and the integral over four circular shoulders. |
| Square frame | 24 | One shell and a hole or four corner remnants. |

The disk set includes concentric and nearly concentric inputs, unequal radii,
exact contacts, near contacts, tilted diameters and translations to
(99,000,000, -99,000,000). The two-point disk encoding uses positive
semicircle bulges. Point contact on union uses two exterior rings. An
internally tangent subtraction can leave a hole touching the exterior at a
single point. The canonical count applies to separate simple rings.

The checker integrates output edges and compares both the measured and
reported area to the analytic answer. Its absolute area budget is 24 times
a fixture length scale times the requested length tolerance. The scale is
the sum of the disk radii, or the local template dimension recorded as
`scale` for offsets. Check winding, noncollapsed chords, arc retention on
disks, and eight boundary points per edge. Offsets use signed distances to
the original edges with an independent crossing-parity test. The checks are
finite samples and invariants. They cannot certify every point, arbitrary
input topology or complete symmetric difference.

## Optional references

Set environment variables to trusted absolute paths before running the same
command. Unset variables skip their corresponding checks.

- `KJDRAW_BASELINE` selects a source checkout containing a separate SDK and
  WASM, such as a checkout of v1.1.1.
- `KJDRAW_CGAL` selects the [separate CGAL executable](cgal/README.md) for
  disk Booleans. Each request uses the same binary64 inputs as the WASM.
- `KJDRAW_GEOS_PYTHON` selects a Python interpreter with Shapely 2 installed.
  The standalone [offset checker](stress-geos.py) compares the analytic
  results with GEOS clipping. It intersects inward half-planes for convex
  erosion, including individual disjoint rectangles. Other cases use a
  round buffer whose chord sagitta is bounded by one eighth of tolerance.

A primary oracle disagreement on area or loop counts fails the run. For
diagnostics the GEOS checker also runs the direct round buffer on every
convex erosion. Extreme slivers can vanish in that operation. The report
lists every such disagreement separately under `bufferDifferences` even
when the half-plane check passed. These are operation-specific comparisons.
Missing optional tools do not change the KJDraw check counts.

The JSON includes every generated request, expected geometry summary, input
digest, WASM digests and matching per-case verdicts. Recover a specific
input by joining its row ID with `fixtures[].request.id`. Remove the ID
before sending a raw request to the contour WASM.
