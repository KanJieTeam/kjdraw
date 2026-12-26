# Offset joins and branches

Run the following from the repository root with the committed contour WASM.

```sh
node --test scripts/benchmarks/planar/offset-junction.test.mjs scripts/benchmarks/planar/offset-branching.test.mjs scripts/benchmarks/planar/offset-side-gap.test.mjs
node scripts/benchmarks/planar/offset-depth.mjs
```

The second command needs Python with Shapely. Set `KJDRAW_GEOS_PYTHON` to select the interpreter. The depth suite checks 856 synthetic cases over 1,128 operations. Its 96 sequences now check all 368 intermediate results for additional arc contacts and adjacent line returns. A line through an arc endpoint has at most one other intersection with its support circle. The independent checker substitutes the line in the circle equation, removes the known root and tests segment and arc membership using integer arithmetic. It does not check arbitrary nonincident lines. The area and extent comparisons use separate tolerances.

## Why the final coordinates matter

A corner with points (32, 1), (35, 5), (31, 8) and closing bulge −0.4142135623730951 has a second intersection next to a shared endpoint. The adjacent binary64 value −0.41421356237309503 avoids it. In a rotated rectangular frame the constructor can select that value for a quarter turn with exact chord components. For an offset join, a change to the emitted bulge consumes the error budget and must pass a new intersection check.

## Scope

- The branch constructor targets normalized rings of 6 to 48 positive minor arcs with unambiguous neck pairs. Tests include simultaneous closures on three and four axes, holes, large translated coordinates and the two representable distances on either side of closure.
- A separate retry keeps expanding fronts in one frame for selected failed two- or three-ring operations. A tiny positive gap cannot excuse an actual crossing at input.
- In an additional local stress run of 3,096 synthetic requests, 2,054 returned the expected topology. The kernel rejected 108 self-crossing inputs and 934 valid tree-shaped cases. Of 97 earlier outputs with extra crossings, 88 returned the expected topology and 9 were refused. This exploratory run is separate from the reproducible depth suite. Staggered neck closures and some large-coordinate gaps remain unsupported.
