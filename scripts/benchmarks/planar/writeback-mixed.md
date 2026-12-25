# Mixed boundary writeback

Run from the repository root with Node 22 and the [offline CGAL adapter](cgal/README.md).
The script loads the local SDK bridge and calls `runContourWasm` on the built WASM.
It writes a new JSON report and refuses to replace previous evidence.

```sh
export KJDRAW_CGAL=/absolute/path/to/oracle
node --test scripts/benchmarks/planar/writeback-mixed.test.mjs
node scripts/benchmarks/planar/writeback-mixed.mjs ../writeback-mixed.json
```

## Clearance construction

An upper half disk of radius R and a tilted rectangle are initially separated
by a gap g. Their common supporting normal n = (a,b)/c comes from a Pythagorean
triple. The rectangle's near side lies on n·p = R+g in local coordinates.
It spans the normal foot strictly in its interior. Both closed regions expand
by d = g/2 − k·ULP/16. Their mathematically required clearance k·ULP/8 is
positive even when adding that distance to the world origin rounds it away.

The 1,152 synthetic requests cross six normals, two world origins (99 million
and 900 million), eight radius multipliers, four gaps and three k values.
The first case uses (3,4,5), R=5, g=0.5 and k=1 at 99 million. Its final
clearance is 2⁻²⁹. All requests retain the same length tolerance of 2×10⁻⁷.
The script pins the SHA-256 of the JSON Lines requests including the last LF.

## Independent evidence

Each checked result needs two native outer rings, an empty regularized CGAL
intersection of the emitted rings and a strict separating line. The latter
also excludes point contact. The search tries normals of emitted rectangle
sides with bounded dyadic displacements. It never infers separation from
area, sampled vertices or tolerance alone.

Each witness contains three decimal integers nx, ny and h. With S = 2⁶⁴,
the line is nx·(Sx) + ny·(Sy) = h. Each binary64 coordinate and bulge must
lift losslessly to that grid. Orient the line so that the signed projection
is positive for the ring under test. Given projected endpoint values A and B,
bulge k and signed projected chord normal D, the numerator of the projected
rational quadratic arc is

```text
(1+k²)A(1−t)² + M t(1−t) + (1+k²)B t²
M = (1−k²)(A+B) + 2kD
```

The denominator 1 + k²(1−2t)² is positive. With A,B positive the numerator
is positive throughout [0,1] exactly when M ≥ 0 or M² < 4AB(1+k²)².
The implementation clears denominators and checks these signs with BigInt.
Reverse the sign for the other ring. This witnesses strict separation of
the emitted shapes. It does not certify the exact clearance, offset distance,
source coverage, serialization to another format or every possible topology.

All reports retain the request, output and available reference or error.
A failed witness search is inconclusive. Refusals, unresolved references,
engine errors, unproven separation and detected silent errors are separate
nonpassing outcomes. Exit code 1 indicates a nonpassing case and 2 a harness
failure. These correlated edge cases remain separate from historical scores.
