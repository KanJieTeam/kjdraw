# Short sides on mixed offset fronts

Run from the repository root after rebuilding the contour WASM.

```sh
node scripts/build-contour-wasm.mjs
node --test scripts/benchmarks/planar/offset-short-front.test.mjs
cargo test --locked --lib --manifest-path runtime/kjcore-rs/Cargo.toml -p kjcontour-wasm disappearing_side
```

## Geometry

A straight side joins a circular shoulder smoothly and meets a flat end
at a convex corner. An inward offset can move the corner past the smooth
join. For example, start with a shoulder of radius 25, a side of length
10 and a perpendicular end. An inset of 15 leaves a shoulder of radius
10. The end lies five units beyond the original tangent point. Its
endpoints relative to the shoulder center are (5, ±√75).

For a reversed side longer than twice the tolerance, the constructor
requires exactly one intersection on the remaining finite arc and line.
It fits a new minor arc using the old radius and the shortened chord.
An end that consumes both sides must still leave a forward segment.
The convex miter is limited to √5 times the offset distance.

The same corner can leave a positive side too short to emit, including
after translation back to drawing coordinates. When the side fails the
length check and its endpoints are within twice the tolerance, the
constructor keeps the miter and fits the arc there. Changes to the
supporting circle, numerical roundoff and the short tangent span all
consume the construction budget. The output still has to preserve the
predicted components, holes and contacts and pass the intersection,
translation and nearest-boundary checks.

## Independent checks

The Node test uses seven lobes joined by eight necks, all of width 30
before scaling. Two holes remain below a distance of 15. Seven lobes
survive at and above 15, with eight shared points only at equality.
The test solves for the two oriented end vertices from the shifted end
line, the two parallel sides and the circle equation. It also checks
all line and arc pairs using the integer intersection audit.

The 112 tests cover 84 single offsets at 15 and its two neighboring
binary64 values, plus 28 rotated sequences of three offsets. Each
sequence passes the previous output directly into the next request and
checks the cumulative distances at 14.9, 15.1 and 15.25 before scaling.
All 168 operations use an absolute tolerance of 10⁻⁷. Cases include
opposite slants, large translations and nested contours with reversed
roles. The baseline at `c5c6693c` passed 40 tests and refused 72.
The revised constructor passed all 112.

This construction applies to identified mixed bands with a smooth
arc-to-line join opposite a convex line corner. It cannot bypass a
matched neck or a joining fillet. Multiple intersections, exhausted
neighboring arcs and successive collapses of adjacent sides may still
require the general solver or an explicit refusal.
