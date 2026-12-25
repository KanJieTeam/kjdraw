# Native planar comparison adapters

This standalone Cargo workspace calls [CavalierContours 0.9.0](https://crates.io/crates/cavalier_contours/0.9.0) and [Clipper2 2.0.1](https://crates.io/crates/clipper2-src/2.0.1) directly. Its dependencies stay outside the product builds.

Use stable Rust with edition 2024 support, a native C++17 toolchain and Node.js 22 or newer. From this directory, build the adapters and invoke the parent benchmark. The driver generates its own fixtures, runs both Cavalier modes and skips disk offsets for Clipper2.

```sh
cargo test --locked --release
cargo build --locked --release
KJDRAW_COMPARE="$PWD/target/release/planar-compare" node ../run.mjs report.json
```

In PowerShell, use these commands after the Cargo build. If `CARGO_TARGET_DIR` is set, use the corresponding release directory.

```powershell
$env:KJDRAW_COMPARE = (Resolve-Path ./target/release/planar-compare.exe).Path
node ../run.mjs report.json
```

## Input and output

The standalone command `planar-compare cavalier|cavalier-local|clipper2 [--summary]` reads and writes UTF-8 JSON lines. Use the synthetic benchmark family. Each input ring is simple, counterclockwise and implicitly closed. Each vertex contains Cartesian x, y and the outgoing DXF bulge. Disks use two horizontal diameter endpoints, left first, both bulges equal to 1.

Boolean operations take two rings. The example intersection has area 9, one exterior and zero holes. Other operations are `union` and `difference` (first minus second).

```json
{"id":"example","operation":"intersection","contours":[[[0,0,0],[6,0,0],[6,4,0],[0,4,0]],[[3,1,0],[9,1,0],[9,5,0],[3,5,0]]],"tolerance":1e-7}
```

Offsets take one ring and a signed distance. Positive values grow the region with round joins, negative values erode it. The example has area 32 + π. At distance −2 this square disappears, giving a valid empty result.

```json
{"id":"grow","operation":"offset","distance":1,"contours":[[[0,0,0],[4,0,0],[4,4,0],[0,4,0]]],"tolerance":1e-7}
```

Check `id` and `ok` before comparing `area`, `exteriors`, `holes` and `contours` with an independent reference. Successful execution alone cannot certify geometry. The adapters retain the raw ring counts, including any zero-area retraced segments. For example, the shared-edge intersection of two squares may include a two-vertex ring even though regularization requires an empty region.

The output contains `{hole, vertices}` rings in world coordinates. The optional `--summary` flag omits these rings. To bound JSON volume, Clipper2 always omits them for disk Booleans. Those cases support only area and count comparisons. Avoid summary mode when scoring boundaries.

Timing in `micros` includes geometry conversion, calculation, measurement and building output values. It excludes process startup, input parsing and final JSON string serialization. These timings describe each adapter call and do not isolate the algorithms.

## Coordinate and curve handling

- `cavalier` operates in the original coordinates. `cavalier-local` subtracts the first input vertex from all coordinates before computing and restores it on output. Both retain circular arcs, set `pos_equal_eps` to the requested tolerance and otherwise retain the default Boolean options. Offsets also set `offset_dist_eps` to the tolerance. Positive Cavalier offsets go left, so the adapter negates the requested distance for CCW input.
- Cavalier Boolean exterior and hole counts come from positive and negative result polylines. For offsets, signed area determines ring roles. To reduce cancellation, `area` subtracts absolute hole areas from absolute exterior areas after translating each result ring to its first vertex. `nativeArea` records the same calculation before that final translation.
- `clipper2` uses the same local origin as `cavalier-local`. Each Boolean disk becomes a regular inscribed polygon with a multiple of four edges. For radius *r* and *n* edges, the sagitta is `2r sin²(π/(2n))`. The adapter targets at most half the input tolerance and rejects disks requiring more than 200,000 edges. `segments` counts all input segments and `sagitta` reports the largest pre-rounding chord error. Disk offsets are outside this adapter's profile because dense input chords make inward offsets expensive. Direct requests return an explicit refusal.
- The Clipper2 adapter rounds local coordinates times `scale = 10⁹` to the nearest integer and rejects scaled coordinates outside ±10¹⁵. Clipper64 uses the nonzero fill rule. ClipperOffset treats the input as a closed polygon with round joins, sets `arcTolerance` to half the input tolerance in scaled units and reports the setting in drawing units. Signed triangle fans around each result ring's first vertex provide orientation and net area, divided by the squared scale. Chord error excludes grid rounding and intersection effects.
