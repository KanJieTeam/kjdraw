# Minimum coordinate steps after a rounded vertex collision

Run from `scripts/benchmarks/planar` with Node 22 or newer. The writer
uses the SDK to generate the subjects. The reader checks the JSONL,
its manifest and all eleven suites independently.

```sh
node algebraic-audit-regression.mjs --jsonl | node algebraic-audit-replay.mjs --coverage --radius
node --test algebraic-audit-recovery*.test.mjs algebraic-audit-round*.test.mjs algebraic-audit-replay*.test.mjs
```

`--radius` includes `--recovery` and `--rounding`. The additional results
appear under `rounding.radius`. Each study has its own digest. A rejected
nearest projection remains rejected even when an alternative is found.

## Model and proof

Start from nearest-even binary64 coordinates and signed bulges of the
verified subdivision. A step moves one coordinate to an adjacent finite
binary64 value. The two zeros count as one site. The radius is the
largest number of steps along either axis of any vertex. This includes
original input vertices, even exactly representable ones. Shared vertices
and atoms move once for all uses. Lines remain lines. An arc may use
either adjacent finite bulge of the same sign. An underflowed arc must
regain its own turn with the smallest subnormal magnitude.

The wider study starts only after a verified Hall deficit. Some subset
of vertices has fewer distinct sites than vertices within one step.
For the same subset, [the capacity check](algebraic-audit-recovery-radius.mjs)
counts the union of integer rank rectangles at increasing radii. The
first radius with sufficient capacity gives a lower bound. Other subsets
and edge constraints may require more space.

For six concentric circles crossed by a horizontal diameter or two
perpendicular diameters, [the exclusion check](algebraic-audit-recovery-shell-proof.mjs)
can rule out radius two. It first verifies uniform grid spacing, the
bulge ranges, incident tips and straight connectors. It then enumerates
necessary nesting and exit conditions on the five-by-five grid. Zero
surviving configurations proves the exclusion. Unequal spacing at a
power of two disables this inference.

The candidate generators handle disjoint paths of very short arcs or
lines collapsed into one cell and certain six-ring arrangements. The
upper bound comes from the actual submitted coordinates. The reader
checks distinct sites, signed sweeps, contacts, half-edge order, face
ownership, tangent relations and the displacement bound. Equal lower
and upper bounds certify the minimum under these rules. A failed layout
search leaves the case unresolved.

## Observed results

On the synthetic corpus at `c5c6693c` with the audit changes and Node
22.18.0, all 2,110 exact graphs replayed. Nearest rounding certified
1,761 projections. Each of the 349 refusals had a local proof.

| Nearest refusal | Cases | One-step embeddings | One-step Hall deficits |
| --- | ---: | ---: | ---: |
| Vertex collision | 218 | 208 | 10 |
| Non-vertex contact | 105 | 105 | 0 |
| Bulge underflow | 26 | 26 | 0 |

With all vertex coordinates fixed, 38 cases recovered, 242 proved
impossible even with arbitrary bulge changes and 69 excluded adjacent
bulges. Of the 339 one-step embeddings, 36 retained the original tangent
relations and 303 changed them.

| Cases with Hall deficits | Count | Capacity bound | Proved minimum |
| --- | ---: | ---: | ---: |
| Six circles, no connecting lines | 2 | 2 | 2 |
| Six circles with diameter cuts, including reversed and repeated uses | 6 | 2 | 3 |
| 49 vertices of the micro chain | 1 | 3 | 3 |
| 129 vertices of the adjacent-angle chain | 1 | 6 | 6 |

Only the two unconnected ring layouts preserved tangent relations.
For the 49-vertex chain, a five-by-five grid has too few sites and
seven-by-seven suffices. For 129 vertices, eleven-by-eleven falls short
and thirteen-by-thirteen suffices. The diameter cuts illustrate a
different obstruction. Twenty-five available sites can fit the vertices,
but the connecting segments must also leave each inner ring correctly.

## Replaying an individual proof

For a network record with a one-step Hall deficit, use the following
functions from [the wider study](algebraic-audit-recovery-wide.mjs).
The proof contains the original one-step evidence and the proposed
coordinates and bulges. The reader checks those supplied values without
calling either placement generator.

```js
import {auditRadiusRecovery,replayRadiusRecovery} from './algebraic-audit-recovery-wide.mjs'

const proof=auditRadiusRecovery(raw,graph)
if (proof) {
  const submitted=JSON.parse(JSON.stringify(proof))
  const {result}=replayRadiusRecovery(raw,graph,submitted)
  console.log(result.lower,result.upper,result.tangents,result.drift.upper)
}
```

The drift bound is a dyadic value, `mantissa × 2^exponent`. A small
rank radius can still produce a large relative distortion of tiny arcs.
These offline checks establish an embedding for the subdivision. They
give no general guarantee of tangent continuity, preservation of input
supports, a particular drawing tolerance or DXF interoperability. They
leave production geometry and export behavior unchanged.

## Full KJD and DXF replay

To test each certified placement with the SDK and WASM, run both commands
from this directory in a single pipeline.

```sh
node algebraic-audit-regression.mjs --jsonl | node algebraic-span-regression.mjs
```

The second process first validates the input stream, suite counts,
digests and source manifest. It then creates and checks one placement
per network. See [the span format and exact frame](algebraic-span-readback.md)
for the raw group checks and the directed walk comparison. The offline graph reader has no SDK import. The exchange test itself imports
the SDK because it exercises the real file adapters and event kernel.

| Placement at write time | Same tangent relations | Changed tangent relations |
| --- | ---: | ---: |
| Nearest-even | 746 | 1,015 |
| Original one-step placement | 36 | 295 |
| Replacement one-step placement | 0 | 8 |
| Wider placement | 2 | 8 |

All 2,110 synthetic networks, totaling 83,538 directed spans, passed
this topology check with the selected placements. The unmodified
nearest-even model still refused 349. In 2,062 cases the reloaded
coordinates were used directly. Another 48 required an exactly
reversible translation for the bounded WASM evaluation. Eight of
those first required new one-step certificates. Neither the reader
nor the SDK silently changes the user's coordinates.

In 1,326 networks a tangent relation changed during projection. The
test checks whether the file retained the **chosen** embedding. It
does not count a changed relation as a tangent-preserving result or
treat the span encoding as a lossless substitute for the source file.
