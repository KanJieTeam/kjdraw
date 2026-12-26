# Continuing an offset through point contact

A signed offset acts on the filled region. Positive distances grow it. Negative distances erode it. A zero-width band vanishes. At a point contact, separate simple rings can share a point. Their first vertex may lie on a neighbor and cannot determine containment.

For example, take two disks of radius 2 centered at (−3, 0) and (3, 0). A dilation by 1 gives two circles touching at the origin. From that same intermediate result, erosion by 0.5 gives two radius-2.5 circles. A further dilation by 0.5 instead gives one region whose area is the sum of two radius-3.5 disks less their overlap. The tests run both continuations. They also cover islands in holes, contacts between a hole and a rectangle, capsules on a common spine and a disk meeting a side between rounded corners.

## Scope

- A moving offset can classify two-semicircle disks by their support relation. This includes internal and external tangency. A crossing, coincident ring or inconsistent winding remains invalid. Strict source reads keep their own checks.
- A shifted diameter can cross a binary64 exponent boundary. For a bounded face the kernel can use a perpendicular diameter when the center, shifted radius and new endpoints are all exact.
- The circular chain solver handles opposed necks perpendicular to a common axis. It compares the squared gap with the squared diameter of the erosion disk. A narrowing passage closes at equality. After separation each lobe has its own boundary. An arbitrary free-form chain may fall outside this construction.
- The test oracle lifts emitted coordinates and bulges to dyadic integers. It checks arc pairs for unintended crossings and coincident spans. Shared endpoints need separate multiplicity and position checks. Area integrals and finite boundary probes do not prove a continuous distance bound. A near-tangent intersection with a fixed line can move much farther than the boundary itself.
- A diameter endpoint can touch the interior of a straight side in any orientation. For equal minor arcs with absolute bulge in [0.5, 1], use the exact diameter direction and perpendicularity test, then exclude other edges with outward-rounded bounds. The partner has 4–8 edges. A contact is distinct from a small positive gap. If one common coordinate frame fails, retry the component centers and their coordinate combinations, requiring lossless source and front translations before clipping. Check the final translation against the coordinate budget.
- For two such holes inside a polygon, use the complementary construction only if the eroded shell is convex and strictly contains the entire joined front. An unrelated exterior component can be treated separately only with disjoint padded boxes. The synthetic checks in `offset-side-frame.test.mjs` compare analytic areas and independently enumerate line and arc incidences. `offset-ring-audit.mjs` is quadratic and intended for small fixtures. It does not certify containment or distance along an entire curve.
- For an eroding circular chain with both convex and concave arcs, a shared output vertex can hide a nonzero clearance. Compare the original facing concave arcs by exact dyadic arithmetic before trying to reconstruct their parallel arcs. The fallback covers a single simple ring of 4–64 arcs with absolute bulge in [1e-8, 1]. It checks writeback, self-intersections and separation. `offset-freeform.test.mjs` independently bounds square roots and checks the two outcomes of the same four-step sequence at different origins. Rounding at a large origin can change the input to the next step.
- The rectangular solver clips an axis-aligned outer rectangle and expanding axial semicircle pairs together. It checks the sign of each corner relative to the disks and counts transverse cuts before stitching. It then checks the remaining contacts between rings. If a clipped arc has lost a tangency, it can try a perpendicular diameter after proving the represented disk is unchanged. Expanded centers must remain strictly inside the inset. Triple events, a contact exactly at a corner, or tangencies hidden by a third component can still require refusal. See `offset-rectangular-cuts.test.mjs`.
- Very small gaps, near-tangent intersections and unsupported joins can still yield explicit refusals. Count these separately from checked geometry. The finite distance probes and incidence tests do not constitute an exact offset proof.

## Reproduction

The replay uses 10 fixed shapes and 28 seeded shapes. Two origins, two windings and seven four-step paths give 1,064 sequences. It stops on the first refusal, unexpected arc incidence or empty output. Shared endpoints still need separate checks.

Use Node 22 or later and a built contour WASM. All fixtures are synthetic.

```sh
node scripts/benchmarks/planar/offset-replay.mjs
node --test scripts/benchmarks/planar/offset-*.test.mjs packages/kjdraw-sdk/test/contour-wasm-artifact.test.mjs
cargo test --locked --manifest-path runtime/kjcore-rs/Cargo.toml -p kjcontour-wasm
```

For independent comparisons see [nested offsets and GEOS](offset-depth.md) and [strict clearance](offset-clearance.md). The same inputs may occur in multiple suites. Keep each denominator separate.
