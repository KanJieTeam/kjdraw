# Mixed writeback across independent groups

The [two-ring test](writeback-mixed.md) uses 1,152 upper half disk and tilted
rectangle pairs with a strictly positive sub-ULP gap after expansion. This
extension puts several islands in a single WASM request. It checks whether
an unrelated boundary or another near contact interferes with recovery.

- `third` adds a copy of the half disk translated by (16384, 0).
- `three` adds copies of the full pair at (16384, 0) and (32768, 0).

Every original request appears once in each family. All translations are
exact. Neither the distance nor the original tolerance changes. The first
counterexample is `3-4-99000000-1-1-0-third` in the output. Each request
contains the complete geometry and the actual WASM result or refusal.

Run from the repository root on Node 22 with a built checkout.

```sh
node --test scripts/benchmarks/planar/writeback-multi.test.mjs
node scripts/benchmarks/planar/writeback-multi.mjs ../writeback-multi.json
```

This extension uses the independent BigInt check, with no CGAL process.
The boundary of each group must stay strictly inside its own vertical strip
of half-width 8192. The checker bounds the horizontal excursion from each
chord by half its L1 length because absolute bulges are at most one.
It checks this strict inequality on a lossless integer grid. Every pair
within a strip must also pass the exact rational quadratic separator
from the two-ring test. A failed search is reported as unproven.
This test alone does not verify offset shape, area or distance. It does
not cover nested holes, arbitrary interacting islands or exact contacts.
