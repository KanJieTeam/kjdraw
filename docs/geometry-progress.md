# Planar geometry regression record

Each entry identifies a source revision by the change introducing it and the
WASM built with that change. Use `git log -- docs/geometry-progress.md` to
locate each revision. The counts are correlated synthetic regressions. They
do not establish global correctness or rank other libraries.

## 1. Mixed boundary reconstruction

WASM `bef4d5710a77559f286d69499b5eaa1140e735522da87c64c4cfd7edacbc901c`.
Compare with source `1ee0c380` following the
[arrangement instructions](../scripts/benchmarks/planar/arrangement.md).
The independent CGAL process computes the reference geometry. A finite
boundary comparison and contact checks can miss errors between probes.

| Run at tolerance 10⁻⁷ | Checked | Refused | Silent errors | Unresolved |
| --- | ---: | ---: | ---: | ---: |
| Earlier WASM | 1840 | 16 | 112 | 0 |
| Mixed arrangement | 1936 | 32 | 0 | 0 |

The 32 refusals are intersections and differences with positive short
edges of length 2⁻²⁵. A separate replay at 10⁻⁸ checked all 32 on both builds. These
do not increase the first run's checked count. The
[operation contract](planar-contours.md#mixed-line-and-arc-booleans)
describes scope, budgets and a disjointness counterexample.

Additional checks from `scripts/benchmarks/planar/` using the same WASM
and the corresponding offline adapters from the [suite](../scripts/benchmarks/planar/README.md)
include the following.

- `mixed.mjs out.json --seed 92328183 --pairs 180` checked 1,080 of 1,080.
- `orthogonal.mjs out.json` checked 118 of 120 with two expected refusals.
- `identities.mjs out.json` checked 60 groups covering 450 operations.
- `localization.mjs out.json` checked 10,000 of 10,000.
- `chain.mjs out.json` checked eight sequences of 300 operations.
- The locked Rust contour crate passed 71 tests. All five suite tracks ran.

Use distinct output paths and retain the original evidence when rerunning.
