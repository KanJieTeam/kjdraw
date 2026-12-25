# Exact small-arc complements

Requires Node.js 22 and a KJDraw checkout with the built SDK and contour WASM. No network, CGAL or private drawings are needed. From the KJDraw root run

```sh
node scripts/benchmarks/planar/small-arc-cycles.mjs ../small-arc-results.json
```

From a different directory use the optional repository root and, if needed, a pinned local WASM asset as the third argument.

```sh
node small-arc-cycles.mjs new-results.json /path/to/kjdraw /path/to/kjcontour.wasm
```

Use a new output filename for each run. The script writes one report and exits 1 if any result was refused, had the wrong topology or lacked an exact certificate. An invalid analytic answer aborts before comparison. A run using an explicit WASM asset keeps the checkout's SDK wrapper and verifier. The report stores both the script and WASM SHA-256, transformed input and reference triples, and the full geometry for discrepancies.

## Independent construction

For each positive dyadic a below 1 let b = 1 − a and c = 1 − ab. Then atan(a) + atan(b) + atan(c) = π/2 because the tangent of the sum of the first two angles is 1/c. The bulges a, b and c all lie in (0, 1) and describe a complete counterclockwise turn. The common radius is R = s(1+a²)²(1+b²)², with power-of-two scale s chosen to keep coordinates dyadic at the translated origins. Rotate the north point (0,0) about (0,−R) by +4 atan(a) and −4 atan(b) to obtain the left and right endpoints. The generator uses rational sine and cosine identities, with no trigonometric evaluation or native clipping.

The chord between those endpoints partitions the disk into a two-arc cap and a single-arc circular segment. Subtracting either closed segment from the disk leaves the other under regularized Boolean semantics. The other operand represents the same disk via horizontal or vertical semicircles or a rotated or mirrored copy of the three-arc construction. Every analytic answer passes through certifyPlanarBoolean before the solver runs. Each transformation asserts lossless translation, absolute bulge at most one and, after computation, the expected outer and hole counts are checked separately from exact cell equality.

The set has 11 parameter choices, five alternative disk boundaries and 11 Boolean requests per pair. Four coordinate, winding and ordering variants give 2,420 correlated requests. They include 440 complements. This is a focused regression, with no claim of general geometry coverage.

## Baseline

KJDraw a510dcf3, WASM 8bb04e99656b93125c8ddc296697924cf920cdb2d4296a499dc2c9abbdbd4aad. All 2,420 reference answers were accepted. There were 2,044 exact engine answers and 376 cell disagreements, all from complement requests. No refusals or ring-count discrepancies occurred. The expected baseline exit status is 1.
