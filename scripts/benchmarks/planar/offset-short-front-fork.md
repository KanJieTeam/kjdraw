# Short ends on four-hole bands

Run from the repository root after rebuilding the contour WASM.
The default test reproduces a pair of opposing convex corners.

```sh
node scripts/build-contour-wasm.mjs
node --test scripts/benchmarks/planar/offset-short-front-fork.test.mjs
```

Set `KJDRAW_SHORT_FRONT_FORK_FULL=1` to run all 640 cases.

```powershell
$env:KJDRAW_SHORT_FRONT_FORK_FULL='1'
node --test scripts/benchmarks/planar/offset-short-front-fork.test.mjs
```

## Why the two corners matter

Nine circular lobes on a square grid enclose four holes. Two leaves
extend to the left of the top and bottom rows. The gap between their
flat ends is 30 units wide, the same width as each neck inside the band.
After a rotation of 0.323 radians, a vector joining the convex corners
can pass both normal direction tests on the exterior side of the band.
The earlier matcher treated this exterior gap as a closing neck.

The revised matcher checks the turn of the original vertices at each
line-to-line corner. Only a reflex turn can generate an inward joining
arc. The determinant filter escalates to an exact sign if necessary.
The [short-side construction](offset-short-front.md) then fits the two
ends without changing the internal neck graph.

## Checks and local results

The full set varies the number of leaves, translation, nesting, neck
widths and rotation independently. Each combination has four end
profiles and five distances. The distances include the reference
half-width and its two adjacent binary64 values. The absolute tolerance
is 10⁻⁷. The default case belongs to this set.

The test measures each neck on the actual binary64 endpoints with
integers, connects strictly open pairs of lobes and computes the hole
count from the resulting graph. It compares all shared endpoints and
checks every output line and arc pair for extra intersections. For flat
ends on unstaggered shoulders it also solves for both end vertices
from the inset circle and line equations.

| Implementation | Matched | Refused | Other mismatches |
| --- | ---: | ---: | ---: |
| Baseline at `c5c6693c` | 246 | 394 | 0 |
| Short-side clipping alone | 624 | 16 | 0 |
| Clipping with the turn check | 640 | 0 | 0 |

These measurements cover the generated four-hole profiles and their
nested variants. They do not establish completeness for arbitrary
neck graphs, adjacent collapses or all possible offsets.
