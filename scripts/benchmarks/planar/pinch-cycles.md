# Repeated isolated contacts

Run with Node 22 from the checkout root.

```sh
node scripts/benchmarks/planar/pinch-cycles.mjs ../new-report.json
```

Alternatively pass the repository root and an optional local WASM path after the output filename. The generator draws no external data. Six dyadic bulges and n in {2,3,5} give 18 analytical differences A minus B. Five companion operations per construction exercise a one-sided tangent union, intersection and difference plus the two-sided union and intersection. This gives 432 cases in four frames, including 72 two-sided differences. The four variants rotate starting vertices, transform coordinates exactly and reverse neither, only A, only B or both. Operand order stays fixed for subtraction and alternates for intersection and union.

A is a rectangle. An interior strip B touches its upper and lower sides at n distinct points apiece. Each top contact consists of two arcs joining offsets (+x,-h), (0,0), (-x,-h), with x=1-k^2, h=2k and bulge k. The shared center is (0,-(1+k^2)^2/(4k)). The lower row is reflected. Adjacent contact sites are four units apart.

There are n-1 open gaps above, n-1 below and two end pockets, totaling 2n interior components. The closures share isolated points. The same regularized set can be traced as either 2n exterior loops or one exterior with a touching hole. The script certifies both sets independently and requires identical oriented edges including endpoints, bulges and multiplicities. It records the different walks separately. This test does not imply that every downstream consumer permits touching holes.

The original arrangement comparison accepts equivalent walks. This
supplement separately requires an exterior for each open component
in the 72 two-sided differences. The contacts here are existing
arc endpoints on straight segments, so no rounded arc subdivision
is necessary. The rule does not cover implicit circular contact
points or a single tangent hole.
