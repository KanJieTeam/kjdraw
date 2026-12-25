# Geometry Bench v0.1 comparator audit

This check reproduces the six shared-edge differences in the raw
CavalierContours profile and accounts for the Clipper2 denominator in track C.
It leaves the original [benchmark](README.md) results unchanged.

## Reproduce

Run the [suite](README.md#run-the-suite) with `KJDRAW_COMPARE` set to the
[built adapter](compare/README.md). Then run the commands below from
`scripts/benchmarks/planar` using stable Rust with edition 2024 support
and Node.js 22+. Adjust the final path if the suite used a different directory.

```sh
cargo build --locked --release --manifest-path compare/Cargo.toml --target-dir compare/target -p cavalier_contours
rustc --edition=2024 -O comparator-audit.rs -L dependency=compare/target/release/deps --extern cavalier_contours=compare/target/release/libcavalier_contours.rlib -o compare/target/probe.exe
node comparator-audit.mjs compare/target/probe.exe ../../../dist/geometry-bench/A-C.json
```

The [Rust probe](comparator-audit.rs) links directly to the locked
`cavalier_contours` 0.9.0 library and calls `Polyline::boolean_opt`.
It bypasses the benchmark adapter and KJDraw. The [driver](comparator-audit.mjs)
matches all 480 requests with the fixture generator and checks the original
profile's failure IDs. It replays each pair of squares in both coordinate
frames and scores both option settings with the same [verifier](verify.mjs).
The twelve JSON lines show the native signed areas, vertices and overlapping
slice flags. Add the recorded origin to local XY values to recover world
coordinates. The final line lists the omitted Clipper2 inputs. An assertion
failure means the evidence changed and warrants review.

## CavalierContours · one shared-edge configuration

Each input consists of two adjacent counterclockwise squares of side *s*.
The entire right edge of the first square is the left edge of the second.
The table lists the native positive rings. All six calls report zero negative
rings. Both coordinates of the vertical edge are given by its X and Y range.

| Fixture ID | s | Shared X | Shared Y range | Signed areas of returned rings |
| --- | ---: | ---: | --- | --- |
| `square-0-1-union` | 22 | 22.875 | 0.3125 to 22.3125 | 968, 0 |
| `square-0-1-intersection` | 22 | 22.875 | 0.3125 to 22.3125 | 0 |
| `square-1048576-1-union` | 26 | 1048602.125 | −1048575.4375 to −1048549.4375 | 1352, 0 |
| `square-1048576-1-intersection` | 26 | 1048602.125 | −1048575.4375 to −1048549.4375 | 0 |
| `square-99000000-1-union` | 22 | 99000022.375 | −98999999.1875 to −98999977.1875 | 968, 0 |
| `square-99000000-1-intersection` | 22 | 99000022.375 | −98999999.1875 to −98999977.1875 | 0 |

In the raw profile, `pos_equal_eps = 1e-7` and `collapsed_area_eps = None`
(the library default for area filtering). The extra closed polyline has two
distinct endpoints, both bulges zero. The closing segment retraces the same
edge in reverse. Both native subslices are marked `overlapping`. Union also
returns a six-vertex rectangle of area 2*s*². Intersection returns only the
retraced edge. All filled areas agree with the analytic answer.

The [regularized region contract](../../../docs/geometry-specification.md)
expects one exterior for union and no region for intersection. Counting the
raw positive rings therefore fails only `components and holes`. The same six
IDs occur in world and local coordinates. The last two also appear in track C
as a subset of A. Counting those rows again would overstate the evidence.

**Sensitivity check.** Changing only `collapsed_area_eps` to `Some(1e-14)`
drops the zero-area walk and preserves every other vertex. All six cases
then pass in both frames. This option can also suppress genuinely small areas.
The check covers these six fixtures only and supplies no general accuracy
ranking or recommended area cutoff.

## Clipper2 · account for all 168 large-coordinate inputs

| Category | Count | Treatment |
| --- | ---: | --- |
| Polygon Booleans and square offsets | 108 + 12 | Main C table |
| Disk Booleans | 36 | Separate chord comparison with summary checks only |
| Disk offsets | 12 | Omitted before invocation |

The omitted radii are 1/1024, 2 and 16. Each uses signed distances
*r*/4, −*r*/4, −*r* and −2*r*. The [driver](run.mjs) excludes disk offsets
before launching the adapter. The [adapter](compare/main.rs) also guards this
case with `disk offset outside Clipper2 benchmark` because the profile avoids
offsetting densely tessellated circles. These omissions contribute neither
passes nor refusals. They say nothing about whether Clipper2 can offset a
polygonal approximation of a circle.
