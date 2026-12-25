# Nested offset and continuity challenge

Run from the repository root with Node 22+, Python 3 and Shapely 2.
Set `KJDRAW_GEOS_PYTHON` to the Python executable if needed.
Use a fresh output file on each run.

```sh
node scripts/benchmarks/planar/offset-depth.mjs ../offset-depth.json
```

Only synthetic data are used. A refusal or a mismatched result stops the
current sequence, counts once in its own category and causes a nonzero
exit. The report records how many operations were actually attempted.
The full workload comprises 856 cases and 1,128 calls.

* 640 circular stacks with 3 to 64 alternating rings use exact radial
  interval operations followed by floating-point area evaluation. A band
  of zero width contributes no area. A common radius between adjacent
  filled intervals disappears from the boundary.
* 120 concentric square stacks use GEOS round joins. At exact frame
  collapse, rounded corners can leave separate islands.
* 96 sequences cover eight assemblies, six distance sequences and two
  origins. They include a bridge, nested cutouts, multiple islands and a
  detached bar. Every call after the first uses the previous native output.
  At full coverage the sequences execute 368 operations.

## Independent expectations

The Python generator never queries the engine under test. It constructs
references near the local origin, with GEOS using 2,048 chords per quadrant.
The transferred inputs also exercise an origin of (99000000, -99000000).
For steps of the same sign, a single reference buffer at their cumulative
distance avoids repeated tessellation. For +2, -1, +2 the expected result
is a dilation by 3. Indeed the middle erosion contains the dilation by 1,
and dilating that erosion by 1 stays inside the dilation by 2. Dilating
both inclusions gives the same final set.

For the remaining reversal prefixes the first operation has absolute
distance 2 or 3. It leaves circular fillets of that radius and sharp
corners facing the other side. Reversing by 1 rounds those sharp corners
and shrinks the existing fillets. An optional half step back retains
positive radii on both sides. These fixed assemblies have no intervening
ring merger, split or disappearance on those intervals. Repeated GEOS
buffers independently check the ring and hole counts. Counts alone cannot
establish that arbitrary input satisfies the parallel-strip assumptions.

Let A be a signed ring area, L its positive perimeter, s the sign of A and
d the signed displacement relative to the **first** offset. A parallel
strip contributes dL on straight and curved edges plus half the signed
total turning angle times d². This follows by integrating the Jacobian
1 + tκ along each normal and adding the circular sectors at sharp turns.
The directed turn around a simple ring is 2πs. The fixed reversal cases
therefore use A + dL + sπd² and L + 2πsd. Each extremum moves outward by
sd. The first-step area, perimeter and extents still include GEOS chord
error. This calculation is deliberately limited to the listed prefixes.

For example, in chain-0-2-0 the 96 by 70 exterior expands by 2 and then
erodes by 1. Its exact area is 6720 + 332 + π, about 7055.14159265359.
GEOS 3.14.1 with repeated buffering returned 7055.140159796359 in one
run. Rebuffering polygonized fillets can change the area beyond the error
of the first tessellation. The parallel-strip reference avoids using that
second area. It does not change the acceptance threshold.

## Scope of checks

Each ring is matched by role and local bounding box. The harness
reintegrates line and arc areas and compares both the integrated and
reported values to the reference. The GEOS-based checks allow 2×10⁻⁶ for
each extremum and for area error divided by reference perimeter. The
engine receives 10⁻⁷ throughout. Circular stacks use 10⁻⁷ for extrema
and normalized ring area and 10⁻⁸ for total area. The tolerances are
comparison budgets, not mathematical bounds on arbitrary geometry.
The checks cannot prove pointwise equality or detect every equal-area
boundary substitution.
