# Native geometry timing

Measure the Rust path for the [A/B fixtures](cases.mjs) in one release
executable. Run this separately from the browser suite, on an idle machine.
Use Node.js 22+ and a stable Rust toolchain for the host with its native linker.
No npm dependencies, installed SDK or WASM build are needed.

```sh
# Once, if the locked crates are missing from the Cargo cache
cargo fetch --locked --manifest-path runtime/kjcore-rs/Cargo.toml

node --test scripts/benchmarks/planar/native.test.mjs
node scripts/benchmarks/planar/native.mjs dist/native.json
```

Use a new file each time. Omit the path to write JSON to stdout. Cargo builds
offline with the existing lockfile in a temporary workspace. The runner copies
the contour crate root into a binary target there and appends a private entry
point. It removes the temporary build after the run. The production API, Cargo
workspace, target directory and npm package stay unchanged.

## Timed operation

Each engine consumes the same owned Rust request. The timer starts immediately
before the function call and stops with the returned geometry or refusal.
Successful results contain materialized world-coordinate rings with bulges,
hole flags, ring areas and total area. The timer includes internal validation,
coordinate handling, allocations, input destruction and output construction.
Input cloning, JSON, I/O, independent verification and dropping returned
geometry are outside the interval. No elapsed time is subtracted.

- **kjdraw** calls the crate's private `run_geometry` with its normal checks.
- **cavalier** runs CavalierContours 0.9.0 at world coordinates.
- **cavalier-local** subtracts the first input vertex and adds it back on output.

KJDraw itself uses CavalierContours. The last two paths call its
`boolean_opt` or `parallel_offset_opt` directly with the same positional
tolerance as the [standalone adapter](compare/main.rs). Both recenter each
returned ring before measuring its area to reduce cancellation. Offset inputs
are single CCW rings with positive distances pointing outward. KJDraw includes
its own safeguards and specialized geometry paths, so the difference measures
the complete native implementations. It cannot isolate any one safeguard.

## Reading the JSON

The schema is `kjdraw.geometry.native.v1`. The hash of the request stream
matches `fixturesSha256` in A–C reports generated from the same fixtures.
The report records toolchain, CPU, OS, script hashes, crate sources and lockfile
hashes. Include your Git revision, custom compiler settings and power profile
when sharing results.

Each fixture runs six warm-ups and 21 timed calls per engine on one thread.
The three engines rotate starting positions each round. The runner checks
that all 21 timed responses serialize identically before passing one through
[the independent fixture checks](verify.mjs). A panic, unstable output or
incomplete run aborts the comparison. KJDraw also has to pass its winding
and pinch checks. A KJDraw failure sets exit code 1 and preserves the report.
Failures in a reference remain visible without failing the KJDraw gate.

- `reports[].tracks.A` and `.B` show full coverage by engine. The
  `checkedTiming` subset can have different membership between engines.
- `paired.A.ids` and `paired.B.ids` contain only fixtures passing all three
  paths. Any wrong, refused, unverified or noncanonical KJDraw output excludes
  that ID for everyone. An empty set has null timing estimates.
- The console prints `paired[track].timings[engine].caseMedians` in
  microseconds. For each case take its median first, then report the median
  and p95 across cases using nearest rank. The separate `calls` entry pools
  all individual accepted trials and includes scheduling outliers.
- `reports[].rows` stores IDs, verifier findings and raw nanoseconds in trial
  order. Failed rows also include the input and returned answer for inspection.

These small, synthetic, warm operations measure neither cold startup nor
throughput on arbitrary drawings. Timer resolution, background work and CPU
frequency can affect microsecond measurements. Repeat the command before
drawing conclusions from small differences. The verifier samples boundaries
and checks analytic invariants. Passing it provides limited evidence, with
omitted checks listed alongside each result. Keep these figures separate
from browser latency and the standalone JSON adapter timings.
