# Mixed line and circular arc differential fuzzing

This opt-in experiment compares the repository's contour WASM with the [standalone CGAL oracle](./cgal/README.md). It uses generated shapes only, reads no CAD files and runs outside the historical Geometry Bench suite. The oracle stays in a separate local process.

## Reproduce

Use Node 22 or newer. Build the oracle separately as described in its README. Set `KJDRAW_CGAL` to the absolute path of the executable. From the repository root, choose a new output filename in an existing directory for each run.

```sh
export KJDRAW_CGAL=/absolute/path/to/oracle
node --test scripts/benchmarks/planar/mixed.test.mjs
node scripts/benchmarks/planar/mixed.mjs ../mixed-default.json
node scripts/benchmarks/planar/mixed.mjs ../mixed-wide.json --seed 92328183 --pairs 180
node scripts/benchmarks/planar/mixed.mjs ../mixed-one.json --case mixed-20261225-0-99000000-intersection
```

PowerShell users can set `$env:KJDRAW_CGAL = 'C:\path\to\oracle.exe'` before running the same Node commands. A case ID already identifies the seed, zero-based pair index, origin and operation. Use `--case` on its own. The full run accepts an unsigned 32-bit seed and 1 to 1,000 pairs.

## Corpus

The default seed `20261225` produces 36 pairs and 216 requests. The SHA-256 of their UTF-8 JSON Lines stream including final LF is `d4d06c22b6d788cfebe65106082647aacc3867bd591da5eb423f0383fc64101c`. Increasing the pair count retains the previous prefix.

- Each simple counterclockwise ring has 32, 64 or 128 edges, with straight lines, positive and negative DXF bulges and a reflex corner. The generator uses a seeded 32-bit linear congruential sequence and snaps input coordinates to multiples of 1/4096. Its arc construction bounds each rational quadratic inside a separate angular sector.
- Placements include densely interleaved, crossing, peripheral, nested and scattered shapes. Every pair is repeated at translations `(0,0)` and `(99000000,-99000000)` without changing the represented local input.
- Each placement runs intersection, union and A minus B. The wrapper sends both engines the same coordinates and bulges. The KJDraw tolerance is `1e-7` drawing units.

## Evidence and limits

CGAL computes the arrangement with exact predicates on the binary64 inputs. The oracle reports floating area and projects its output back to binary64 for boundary comparison. The checker compares exterior and hole counts, winding, repeated vertices, collapsed segments, reported area and independently integrated line and circular segment area. The area budget in drawing units squared is `1e-7 × max(1, projected oracle perimeter)`.

For each directed comparison the checker samples each edge at eight rational parameters from 0 through 7/8. It measures distance to the nearest line or arc of the same ring type on the other side. The budget is `1e-7` in both directions. These probes can miss local disagreements. Exact symmetric difference, exhaustive self-intersection checks, guaranteed arc-by-arc preservation, arbitrary invalid inputs and performance are outside this experiment.

The JSON report records fixture, WASM and oracle binary hashes, Node version, per-request metrics and failures. Each exception includes its complete request, both available responses and a single-case replay command. A process-level oracle failure invalidates its batch of up to 24 requests. Replay implicated cases individually to isolate them. An unavailable executable or WASM prevents comparison and yields a report with zero checked requests.

| Exit | Meaning |
| --- | --- |
| 0 | All selected requests passed the documented checks |
| 1 | Engine refusal, engine error or output mismatch |
| 2 | Oracle unavailable, rejected, malformed or inconsistent |
| 3 | Both engine and oracle failure bits set |
| 4 | Invalid invocation or report write failure, including an existing output file |

Keep the original reports when reducing a failure. Reuse the same checkout, Node and oracle build to compare runs. CGAL timings in exceptions can vary.
