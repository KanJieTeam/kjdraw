# Mirror axes at large coordinates

`reflectionAcrossLine3(start, end)` returns the six binary64 coefficients
used by `MIRROR`. Exchanging the two endpoints gives the same matrix.
For example, let `t = 2 ** 50` and choose the points `[t,t+1]` and
`[t+1,t+2]`. They describe the line `y = x + 1`. Its reflection sends
`[x,y]` to `[y-1,x+1]`, so a unit circle at the origin keeps radius one
and moves to `[-1,1]`. Normalizing the direction first used to move its
center to `[-0.75,1.25]` and reduce its radius to `0.9999999999999998`.

Horizontal and vertical spans strictly above the default length threshold
need only a coordinate doubling. For other inputs, the SDK puts the four
coordinates on a common integer grid before subtracting them. This also
handles spans larger than the largest finite binary64 number. A normal
`n` to the line and the constant `h = dot(n, start)` determine the image
of a point `X` through `X - 2*n*(dot(n,X)-h)/dot(n,n)`. Each matrix
coefficient rounds once, to nearest with ties to even. Exactly diagonal
axes exchange the two coordinates up to sign and translation.

## Command behavior

For `LINE` endpoints and `CIRCLE` and `ARC` centers, `MIRROR` uses the
original axis to round each final XY coordinate once. This keeps points
on the axis fixed, even on the line `y = 3*x` at `x = 2 ** 45`. The
command keeps Z coordinates and radii unchanged. The SDK rejects a
mirror axis at or below the default length threshold.

The command returns a validation error with
`details.code = 'precision_exhausted'` if a translation or one of these
coordinates would round to infinity, or if distinct endpoints would
become a single point. For example, reflecting a line from `[0,0]` to
`[1,0]` across `x = 2 ** 53` would round both ends to `[2 ** 54,0]`.
Rounding still can change a tangency. The command retains the
[selection contact checks](planar-contours.md#selected-objects-in-a-transform)
and rolls back a detected change, including any earlier copies.

The point guarantee is specific to these command paths. Other entity
types, arc angles and direct calls to `transformPoint3` with a stored
matrix still use the rounded coefficients.

## Reproduce the checks

Run these commands from the repository root. The second command requires
Python 3.9 or later with its standard library. Set `KJDRAW_PYTHON` to the
interpreter path if needed.

```sh
node --test tests/precision-mirror.spec.mjs
node scripts/benchmarks/planar/precision-mirror.mjs
```

The [regression tests](../tests/precision-mirror.spec.mjs) independently
project the origin and the two basis points onto the line. They compare
the exact reflected images and their differences with adjacent binary64
values, and check refusal, undo, redo and KJD and DXF write/read cycles.

The [Python reference](../scripts/benchmarks/planar/precision-mirror.py)
uses rational orthogonal projection. The Node runner checks 2,010 axes
in both endpoint orders, including 209 short axes and 25 overflowing
translations. It also checks 20 selections with and without erasing the
source. It compares the stored coordinates and radii for 24 successes.
For the 16 refusals it checks the cause and compares the serialized
drawing before and after the command. These include four collapsed
lines, ten changes to circle contacts and two coordinate overflows.
