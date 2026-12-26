# Native planar contour operations

KJDraw 1.2.0 exposes the contour APIs through `@kanjieteam/kjdraw/planar-contours`.
The npm package includes the WebAssembly kernel. It supports offsets of closed
line and arc contours, plus union, intersection and difference of two regions.
See [Issue #8](https://github.com/KanJieTeam/kjdraw/issues/8) for the original request.

The kernel uses pinned Cavalier Contours Rust types and offset routines.
Circular segments remain native DXF bulges. Boolean results may now
retain arcs larger than a semicircle. For two-edge rings on a shared
chord the kernel orders their signed bulges directly. A disk may move
its seam to that chord when the resulting arcs reproduce its circle
exactly. Other cases include strict containment by a convex polygon
and a disk clipped by a single active side (up to 62 polygon edges).
This construction requires lossless world writeback. The SDK separately
checks set equality for every result containing a major arc. Other
paths still subdivide large arcs and can introduce rounding. Offset corners use round joins. Input
and output use binary64 coordinates and an absolute length tolerance.

## Precision diagnostics in this checkout

See [Geometry Specification v0.1](geometry-specification.md) for the acceptance
contract. For a single offset the kernel can preserve a local axis in place
when centering would lose source bits. Multi-ring and Boolean operations still
require exact source localization. Repeated contact vertices split into
simple loops only when their winding is consistent. After conversion to
world coordinates the kernel checks edge lengths, straight turns, winding
and intersections within each ring. Straight rings use filtered determinants
and exact binary64 sign fallback. Mixed rings use the native intersection
routine. The straight-ring sweep refuses after two million candidate pairs.

New backends expose optional `receipt.validation` via a separate diagnostic
entry point. The default status is `unverified`. The independent checker can
award `verified_checked` to a Boolean operation on two disks, each represented
by two equal signed semicircle bulges. Inspect `checksPassed` and `omitted`.
The optional `maxObservedError` is the largest observed boundary distance in
drawing units (zero for an empty result), not a bound between probes.
A failed independent check raises `validation_failed`. `maxTranslationError` covers the output frame changes in drawing
units. This counter includes explicit directed rounding and, for the
specialized crescent clip, the construction allowance. It excludes source
conversion and is not a bound on total geometric error. The old ABI
still returns its original JSON. A native refusal can include a category in
`KJValidationError.details.code`. Preflight SDK errors retain their existing
details. See the [independent geometry benchmark](../scripts/benchmarks/planar/README.md).

## Mixed line and arc Booleans

After the specialized disk and orthogonal cases, the kernel intersects two
simple closed boundaries. It splits at isolated intersections and the ends
of overlaps, compares oriented occupancy on both sides of each shared span,
then traces the surviving directed edges into loops. Isolated point contacts
have empty regularized intersection. An actual gap is never a snapping rule.
For example, the top of a radius-four upper semicircle is disjoint from
a rectangle whose lower edge starts at y = 4 + 2⁻²⁵, even at tolerance 10⁻⁷.

The event solver filters pairs using bounded two-component arithmetic.
Ambiguous events use dyadic coefficients and quadratic roots. Classification
uses interval tests with exact rational probes on the parent curve.
When both cut endpoints lie exactly on that circle, the final minor arc
bulge is rounded directly from its quadratic root. A nonrepresentable
endpoint can fall off the support after rounding. Such fragments still
use angular parameters. Areas and output coordinates can also round. Degeneracies can be refused, including indistinguishable
roots, ambiguous spans and positive regions with unresolved short edges.
A complete circular span can retain its original bulge across multiple
contacts with other cycles. A return to a junction on the same walk
remains explicit so it can be split into simple cycles. Separate simple
rings can meet at multiple isolated points. A contact can lie inside
an unsplit arc. Vertex lists alone do not enumerate every contact.

A positive straight Boolean output edge at or below tolerance may survive
when both endpoints are anchored to original vertices or exact transverse
line intersections on a source segment and the ring translates without
loss. The additional scan is bounded at 250,000 source segments across
the result. The ordinary winding, area, contact and crossing checks still
apply. A zero-length edge never qualifies. The input minimum length stays
in effect. For reuse as a new operand, select a supported tolerance smaller
than its shortest edge. Very small outputs may be outside that domain.
The fallback permits 250,000 candidate pairs and 65,536 incidences. These
limits apply to two simple operands. It does not polygonize arbitrary
self-crossing input. See the [adversarial cases](../scripts/benchmarks/planar/arrangement.md)
and [regression record](geometry-progress.md).

## Exact frames and orthogonal regions

For two straight Boolean operands or a nonzero multi-ring linear offset,
the kernel first tries the bounding-box midpoint. If an axis loses bits it
can instead use zero or a shared binary power on that axis. Both translations
must be exact and the alternative frame must meet the scale budget. Zero
offset probes retain their original behavior.

For complex axis-aligned inputs or nearly coincident rectangle edges the
kernel can form a grid from the input coordinates. It classifies open cells
by parity and traces exposed edges, preserving tiny gaps without sampling
midpoints. The limit is 262,144 grid nodes. A positive intersection whose
edges cannot survive writeback must be refused. An exact touch still has
empty regularized intersection.

## Small features and near contact

For two disks represented by two semicircles each, a filtered separation
check and a binary expansion of the discriminant classify contact before
constructing native arcs. The disk predicate has a bounded exponent domain.
Sensitive two-disk intersections use residual corrections at level 4.
Bulge conversion and area measurements use floating point.
The circle conversion restrictions below still apply.

When intersecting a disk and a line/arc ring with absolute bulges at most
one, a conservative interval test can establish an empty result. It bounds
the distance along every segment and requires a common open half-plane
excluding the disk center. Ambiguous cases fall through to ordinary clipping.

For a three-edge disk difference, directed rounding can keep the emitted
boundary outside the removed disk. The alternate rounding must preserve
the displacement budget and pass interval separation or event exclusion with containment checks.
Intersecting a three-edge crescent with a disk has a dedicated path for a
nearly coincident concave notch and two crossing shoulders. It can explicitly
refuse a positive overlap with unwritable short arcs.

Arbitrarily nested alternating rings within the 64-ring input budget can
be decomposed into material faces for erosion and complement faces for
dilation. Boundaries must be disjoint. Exact retracing on an axis-aligned
line can cancel when signed coverage vanishes and source supports witness
the collapse. Ambiguous joins and sub-tolerance survivors can be refused.
See [nested offset checks](../scripts/benchmarks/planar/offset-depth.md).

One binary64 step before a rectangular band closes, rounding to world
coordinates can erase the gap. In a lossless orthogonal frame the kernel
can search for representable inward shifts of the straight supports and
move the fillet endpoints along those supports. Axis-aligned boxes may
use three circular pieces per corner. When the innermost free side
cannot absorb the area residual, the solver can trim the sharp corners
of paired boxes along two short straight segments. This can change
individual ring areas and give a sharp box 12 vertices. It is limited
to nested frames with enough room on both adjoining sides.
The optimization targets filled
area subject to the original absolute boundary budget. A tangentially
moved vertex may move farther than that budget. The reported contribution
is for the boundary as a set. A new vertex count or a small tangent
discontinuity is possible. This path requires strictly separated boxes,
sufficient corner room and representable support shifts. The lattice
solver tries up to 128 parallel supports using the primitive integer
normal. It declines a primitive component greater than 2²⁰. Even if the
world-coordinate spacing exceeds the tolerance, the displacement along
an oblique normal can be smaller. With integral oblique
normals, the solver can use short transition arcs and target the net
area of the stack. In a restricted family of concentric 3:4 frames it
can also tilt the straight sides or add a convex intermediate vertex.
These fits require exact translation and bounded support displacement.
The single-fillet fallback checks numerical area agreement per
rounded ring when the spacing reaches the tolerance. On long
sides, preserving the gap can preclude exact area matching. For a
strictly nested stack, the kernel can move both endpoints of a fillet
together along a grid direction and trim sharp corners subject to
the remaining clearance. This targets the total filled area. Individual
ring areas may change by more than the total residual. The kernel
limits the fillet by support distance and checks the resulting area
against a perimeter-scaled allowance. Absolute distance and area have
different units. See the
[clearance and distance checks](../scripts/benchmarks/planar/offset-clearance.md).

For circular regions with horizontal or vertical diameters, exact endpoint
shifts support disjoint disks or a circular shell with disjoint holes.
The specialized construction permits at most one overlapping sibling per
front. A surviving tiny hole cannot be treated as fully eroded solely on
the basis of the positional tolerance. General configurations still use the
ordinary offset path.

Small offsets may use a common power-of-two scale,
including the tolerance and distance. The scale must round-trip exactly.
An independent spatial index checks nearest distances at each offset edge's
start and midpoint and tests exposed source normals back against the result.
The distance evaluation budget is four million. These probes can detect
dropped islands and surviving holes but cannot prove continuous equivalence.

Final multi-ring checks compare vertex identities, straight contacts,
disk relations and mixed line/arc incidence, contact order and containment.
Independent pairs of offset islands can each use an exact one-step translation of
one entire ring within the remaining error budget. Every candidate is
rechecked before use. Unresolved changes can be refused. See the
[stress suite](../scripts/benchmarks/planar/stress.md) for test definitions.

## Compute without changing a drawing

```js
import { computePlanarContours } from '@kanjieteam/kjdraw/planar-contours'

const circle = {
  closed: true,
  vertices: [
    { point: [-5, 0, 0], bulge: 1 },
    { point: [5, 0, 0], bulge: 1 },
  ],
}
const result = await computePlanarContours({
  operation: 'offset', contours: [circle], distance: 2, tolerance: 1e-7,
})
// result.area ~= PI * 7 * 7; result.contours contains native circular arcs.
```

Positive distance expands a filled region; negative distance erodes it. A result
can contain several exterior rings and holes, or be empty after erosion. Output
exteriors are counterclockwise with positive signed area; holes are clockwise
with negative signed area. `area` is their signed sum. A single input ring may
have either winding. Multi-ring offset input uses counterclockwise exteriors
and clockwise holes, whose boundaries must not touch or intersect. Boolean
operations accept exactly two simple closed contours, with either winding;
`difference` means the first region minus the second.

## Preview, apply, undo and reopen

```js
import { previewPlanarContourEdit, applyPlanarContourEdit } from '@kanjieteam/kjdraw/planar-contours'

const request = {
  operation: 'offset', ids: [sourceEntityId], distance: 2,
  units: document.toJSON().header.units, expectedRevision: document.revision,
}
const preview = await previewPlanarContourEdit(document, request)
// Display preview.contours and preview.area for the user to review.
const applied = await applyPlanarContourEdit(document, {
  ...request, expectedGeometryDigest: preview.receipt.geometryDigest,
})
await document.undo()
await document.redo()
```

Preview changes neither drawing contents nor history. Apply preserves every
source object and creates result LWPOLYLINEs in one transaction. `sourceIds` and
`resultIds` identify that relationship; each result also records its source IDs,
operation and geometry digest. An empty result creates no entities, revision or
undo entry. A changed revision, source or reviewed geometry refuses the commit.

`CONTOUROFFSET` and `CONTOURBOOLEAN` expose the same operation through
`sdk.executeCommand`. Pass `expectedRevision` both in command arguments and the
execution context, as well as explicit drawing units. The existing `OFFSET`
command retains its single-result behavior.

KJD saves the native geometry and source metadata. DXF exports each ring as a
closed bulged LWPOLYLINE and preserves winding; DXF does not encode the KJDraw
receipt or source-ID relationship. Reopened geometry can be selected and used
for another operation.

## Supported input and limits

The document API accepts live XY `CIRCLE` and explicitly closed `LWPOLYLINE`
entities with zero widths and thickness, zero elevation and normal `[0, 0, 1]`.
Sources must have the same owner and drawing style and a visible, thawed,
unlocked layer. Non-XY geometry, open contours, self intersections, fitted
polylines and degenerate segments are refused before a commit.

The rounded contour API bounds requests to 64 rings and 4096 total vertices, and results
to 256 rings and 32768 total vertices,
coordinates and distances to absolute value `1e9`, and bulges to `1e6`.
Nonzero bulges with absolute value below `1e-8` are refused because the pinned
upstream kernel classifies them as lines regardless of the requested tolerance.
Tolerance defaults to `1e-7` drawing units and must be between `1e-9` and `1e-2`.
Choose a tolerance appropriate to the coordinate scale and drawing units.
Inputs and outputs are also checked for numerically resolvable derived arc
radii. A radius whose floating point error bound exceeds the requested
absolute tolerance is refused, even when its vertices fit the coordinate
budget. This prevents an unresolved shallow arc from being reported as a
successful empty result.
The JSON boundary preserves the input floating point values. Input coordinate
localization must be exact; output coordinate changes share one accumulated
native boundary error budget. Returned areas use the actual final vertices.
For document operations, the caller's tolerance covers both CIRCLE endpoint
conversion and the backend operation. Receipts expose `sourceBoundaryError`
and the remaining `backendTolerance`; compute-only receipts have zero source
conversion error. A remaining budget below the minimum tolerance is refused.
Inexact CIRCLE conversion is supported only for a single-circle offset.
Boolean operations and multi-source offsets refuse inexact CIRCLE conversion,
because a small source change can amplify near a tangency. A single-circle
erosion also refuses an ambiguous disappearance within the source error bound.
Geometry whose accumulated boundary rounding exceeds the budget is refused.
Unsupported or over-budget results fail explicitly; no polygon approximation
is substituted.

The default WASM asset is resolved relative to the SDK module in Node and in
direct browser ESM. Bundler integrations should supply `wasmUrl` for a copied
asset or `wasmBytes` from their own asset pipeline. The import itself does not
fetch or instantiate the kernel. Neither the SDK nor this module requires a
remote geometry service.

Script bundles such as IIFE can mount the editor without loading WASM. When a
contour operation is requested, pass `wasmBytes` or a `wasmUrl` for the asset
copied by your build. Relative URLs in a script bundle resolve against the
page's base URL; direct ESM continues to use its module URL. Missing bundle
configuration refuses the contour request before changing the drawing.

For registered commands, configure the asset on the **host SDK**, then pass that
SDK to the editor or workbench. `CONTOUROFFSET`, `CONTOURBOOLEAN` and
`CONTOURBOUNDARIES` use this same configuration through SDK calls, UI command
envelopes and host-confirmed AI envelopes:

```js
import { createKJDrawSDK, createKJDrawEditor, previewPlanarContourEdit } from '@kanjieteam/kjdraw'

const sdk = createKJDrawSDK({
  contourBackend: { wasmUrl: '/assets/kjcontour.wasm' },
  // Alternatively: contourBackend: { wasmBytes: localUint8ArrayOrArrayBuffer }
})
const editor = createKJDrawEditor('#drawing', { sdk, document: 'blank' })
await editor.ready

const drawing = editor.document
const request = {
  operation: 'offset', ids: [sourceEntityId], distance: 2,
  units: drawing.toJSON().header.units, expectedRevision: drawing.revision,
}
const preview = await previewPlanarContourEdit(drawing, request, sdk.contourBackend)
// Present the preview before executing the command.
await editor.execute('CONTOUROFFSET', {
  ...request, expectedGeometryDigest: preview.receipt.geometryDigest,
})
```

`contourBackend` is selected once at SDK construction and accepts either local
bytes or a URL. The SDK copies supplied bytes and URL objects; its read-only
getter returns a detached copy for preview calls. The host must supply the
configuration again when creating a new SDK after reopening a saved drawing.
WASM assets and URLs are not stored in KJD, DXF, command arguments or AI plans.
Existing command revision, preview digest and AI approval checks still apply.
AI integrations can use the command envelope protocol; this does not add new
tools to the agent tool catalog.

For a standalone workbench, use `new KJDrawWorkbench(host, { sdk })` from
`@kanjieteam/kjdraw/workbench`. Direct compute/apply functions still accept their
own backend options. An SDK without `contourBackend` uses the existing default
asset in Node and direct browser ESM; an IIFE command without an asset refuses
atomically. Explicit assets retain the loader's existing instantiation behavior;
this option does not change kernel caching or geometry calculations.

## Sequences and readback in this checkout

Use `computePlanarContourSequence` to calculate up to 128 steps without
mutating a drawing. The SDK snapshots the operands before starting and
returns each step's receipt. Offsets consume every resulting ring. A Boolean
step requires one filled exterior and one operand. A hole, multiple islands
or a previously empty result cannot be silently discarded. Failures report
the zero-based `details.stepIndex`. The optional `translationBudget` caps the
sum of reported frame errors only. It excludes construction error and its
amplification by later operations.

```js
import {
  computePlanarContourSequence, comparePlanarContourReadback,
} from '@kanjieteam/kjdraw/planar-contours'

const disk = r => ({
  closed: true,
  vertices: [-r, r].map(x => ({ point: [x, 0, 0], bulge: 1 })),
})
const { geometry, steps } = await computePlanarContourSequence({
  initial: [disk(10)], tolerance: 1e-7,
  steps: [
    { operation: 'difference', operand: disk(3) },
    { operation: 'offset', distance: 1 },
  ],
})
const reopened = JSON.parse(JSON.stringify(geometry.contours))
console.log(steps[0].validation, comparePlanarContourReadback(geometry.contours, reopened))
```

For KJD or DXF, supply the decoded closed LWPOLYLINE payloads for the
result rings only. The comparison allows a different ring order or starting
vertex and preserves multiplicity. It requires exact XY, direction and bulges.
A mismatch reports `missingExpected` and `unmatchedReadback` indices. The check
excludes widths, units, styles and validity of the original geometry.

## Build and verification

With Rust 1.88+ and its `wasm32-unknown-unknown` target installed:

```sh
node scripts/build-contour-wasm.mjs
node --no-warnings scripts/build-typescript.mjs
node scripts/build-declarations.mjs
node --test tests/planar-contours.spec.mjs
npx playwright test tests/browser/planar-contours.spec.mjs
node examples/planar-contours.mjs work/planar-contours-example
```

The committed Rust lock file pins the kernel dependencies. The SDK asset
directory includes third-party notices and build provenance. Verification uses
analytic geometry, native arc checks, transaction history and fresh-instance
KJD/DXF reopening. Local drawing corpus results are separate compatibility
evidence; a successful offset does not imply that every entity in an imported
drawing can be edited or exported without loss.

The example creates an annular region from two circles, then expands it by
5 mm: the exterior radius changes from 50 to 55 mm and the hole from 20 to
15 mm. It saves editable KJD, native DXF and the operation receipts. All source
circles and intermediate rings are retained so their IDs can be inspected.

## Export a checked contour drawing

`exportCheckedPlanarContours(request, 'DXF', 'millimeter')` computes a
standalone drawing, writes it and reopens the exact returned text. Use
`'KJD'` for canonical JSON. Use canonical units such as `'meter'`.
The returned `data` is available only after matching units and all oriented
XY/bulge cycles. Inspect `readback` and `geometry.receipt.validation`
separately. An exact file round trip cannot establish that the source
operation was geometrically correct. This helper creates no objects in
the active document.

## Preserve intersections before rounding

The research checkout exposes `computeAlgebraicBoolean` for two simple
closed XY rings. It returns the directed boundary of the regularized
union, intersection or difference. A point contact alone has empty
intersection. Either input winding is accepted.

```ts
import { computeAlgebraicBoolean } from '@kanjieteam/kjdraw'

const x = 99_000_000
const y = 0.125 - 2 ** -56
const ring = (points: number[][]) => ({
  closed: true as const,
  vertices: points.map(([a, b, bulge = 0]) => ({
    point: [a, b, 0] as [number, number, number], bulge,
  })),
})
const result = await computeAlgebraicBoolean({
  operation: 'intersection',
  contours: [
    ring([[x - 0.125, 0, -1], [x + 0.125, 0]]),
    ring([[x - 1, y], [x + 1, y], [x + 1, 0.25], [x - 1, 0.25]]),
  ],
})
console.log(result.loops.length, result.points.length) // 1 2
```

The two endpoints of this cap round to the same binary64 point.
Keep the entire JSON graph, including its original `sources`.
Each point stores six decimal integer strings. Multiply both coordinates
`(x + u √r) / w` and `(y + v √r) / w` by `2 ** result.exponent`.
Use integer or algebraic arithmetic when comparing these expressions.
Different expressions can encode the same number.

A loop lists indices into `edges`. Each edge goes from point `from` to
point `to` on the outgoing line or arc at
`sources[ring].vertices[index]`. Traverse that interval backwards when
`reverse` is true. Material lies to the left. A true value in `holes`
marks a clockwise walk. Counting such walks can miss a void bounded
jointly by touching exterior loops.

The solver uses the exact supplied binary64 values. The usual request
validation still applies, including the tolerance range, but tolerance
never merges distinct vertices. The algebraic limits are 131,072 input
edges and 131,072 spans after splitting, including repeated uses.
The pair filter and [cut scheduling](#scheduling-repeated-contacts)
apply to both networks and closed arrangements. At each
connected component the solver measures the winding of the original
operands, then propagates it across incident intervals. Only the
current vertex needs its angular ordering in memory.
Self-intersection, overlapping edges within one ring, an
unsupported backend or an exhausted work budget can cause rejection.
Use the matching WASM asset. This graph has no document, DXF or
offset conversion contract. The offline checks and reproduction
commands are in [the algebraic boundary benchmark](../scripts/benchmarks/planar/algebraic-boundary.md).

### Self-intersections, holes and chained operations

Use `computeAlgebraicRegion` when an operand contains several closed
walks or a walk can cross or retrace itself. Each operand declares
one fill rule for all its contours. `evenodd` fills cells with an odd
winding number. `nonzero` fills any cell with nonzero winding.
For example, a circle traced twice in the same direction is empty
under the first rule and filled under the second. An empty contour
list denotes the empty set. A zero-length straight edge has no
winding and is skipped without renumbering later source edges.
Coincident endpoints with nonzero bulge are ambiguous and rejected.
The two-simple-ring API retains its stricter input validation.

```ts
import {
  computeAlgebraicRegion, computeAlgebraicSequence, type KJRegionOperand,
} from '@kanjieteam/kjdraw'

function disk(radius: number) {
  return {
    closed: true as const,
    vertices: [-radius, radius].map(x => ({
      point: [x, 0, 0] as const, bulge: 1,
    })),
  }
}
const plate: KJRegionOperand = {
  fillRule: 'evenodd', contours: [disk(20), disk(12)],
}
const boss: KJRegionOperand = {
  fillRule: 'nonzero', contours: [disk(8)],
}
const bore: KJRegionOperand = {
  fillRule: 'nonzero', contours: [disk(3)],
}
const first = await computeAlgebraicRegion({
  operation: 'union', operands: [plate, boss],
})
const result = await computeAlgebraicSequence({
  operands: [plate, boss, bore],
  steps: [
    { operation: 'union', left: 0, right: 1 },
    { operation: 'difference', left: 3, right: 2 },
  ],
})
console.log(first.loops.length, result.loops.length) // 3 4
```

Both functions accept `union`, `intersection`, `difference` and `xor`.
A sequence holds 1 to 256 operands and 1 to 1,024 instructions.
Indices start at zero. Each instruction appends its result to the
value table and can read any earlier entry. The final instruction
determines the boundary. Save the request as JSON to replay or extend
the program without passing any rounded output geometry back in.

The kernel partitions the original curves once. It evaluates every
instruction on each side of an open span, keeping the span only when
its final incident cells disagree. Shared spans appear once. At a
junction, tangent direction and signed curvature order the outgoing
branches. Contact points may be shared by distinct simple loops.
All source intersections may subdivide a surviving edge, even when
a later operation removes one of its incident curves.

The region and sequence schemas are `kjdraw.algebraic-region.v1`
and `kjdraw.algebraic-sequence.v1`. They share the point, edge and
loop encoding above. Each operand's `count` selects the next group
of rings in `sources`. The same combined edge, pair and subdivision
budgets apply to the entire request. Identical directed or reversed
source intervals can share an intersection computation. Every use
contributes independently to its operand before the fill rule is
applied, even if opposite uses cancel. Intermediate Boolean values are
internal to the program. The API returns the final graph only.

### Open line and arc networks

Use `computeAlgebraicNetwork` for loose segments with no assumed
closure or filling convention. In this example a line crosses a
circle. The two tails belong to the unbounded face.

```ts
import { computeAlgebraicNetwork } from '@kanjieteam/kjdraw'

const network = await computeAlgebraicNetwork([
  { start: [-5, 0, 0], end: [5, 0, 0], bulge: 1 },
  { start: [5, 0, 0], end: [-5, 0, 0], bulge: 1 },
  { start: [0, -8, 0], end: [0, 8, 0], bulge: 0 },
])
console.log(network.faces.length - 1) // 2 bounded faces
```

A single span has two distinct XY endpoints and a signed bulge.
Use zero for a line. Every intersection and source endpoint is a
vertex. A coincident interval has one geometric edge with a list
of uses. Each use records the source index and whether the source
direction opposes the edge.

In `kjdraw.algebraic-network.v1`, walk entry `2*i` follows edge
`i` and `2*i + 1` goes backwards. Every directed half-edge occurs
once, with its face on the left. The unbounded face has index zero
and a null shell. Other shells and all entries in `holes` are
indices into `walks`. A hole entry represents an inner boundary
component. A detached tree also has such a walk and removes no area.
Bridges can appear twice in one walk and a contact vertex can recur.
These walks describe face incidence. Use the closed-walk Boolean
interfaces for filled, simple output rings.

A network accepts 131,072 input spans and
131,072 spans after splitting. A connected component projects to an
interval. Face assignment starts with direct sections.
The solver takes the earliest right endpoint among unseen components
and cuts through the open slab immediately on its left. Every component
crossing that slab contributes its walks in the same pass. One visit
slices a source once and may yield multiple contacts.
A binary search in exact parameter order locates each
hit in its retained interval. Gaps can occur where another source
owns a coincident interval. A rotated scan covers vertical components.
The face walks retain both directions of every bridge. Holes are
listed in ascending walk order.

If direct sections would exceed 4,096 visits plus three per geometric
edge, the remaining components use an interval index. Each takes its
first open slab from the left. Queries with the same left endpoint
use the same exact rational section. The lowest crossing of a component
has its exterior walk immediately below. The nearest lower crossing
of any component gives the walk bounding that same gap from below.
With no lower crossing the gap belongs to the unbounded face.

An exterior-to-exterior link goes to a component that began earlier
or crosses lower in the same first slab. This strict order excludes
cycles. A vertical wire cannot enclose a face. A second scan rotates
the axes to attach these wires, including already classified components
in the search.

The index splits each source projection at retained endpoints and
support extrema. Inside each open interval the active branches are
fixed and their vertical order cannot change without an intersection.
A circular source can have two branches in one slab. Each branch
keeps its own crossing direction. The solver sorts at a representative
section and recomputes heights at the query section for binary search.
This replaces the former 16 million visit refusal.

The open network interface rejects
isolated points and zero-length curves.

### Scheduling repeated contacts

The pair filter uses integer comparisons. Lines on one strict side
of a support line cannot intersect. Two non-collinear segments
sharing an endpoint need no additional cut. Disjoint support circles
and strictly nested circles can be removed from the event queue.
For a subtree of center-based circles and arcs, a box bounds the
centers, and an interval bounds the radii. A query circle cannot
touch any of these supports if the largest possible center distance
is strictly smaller than the smallest possible radius difference.
Equality still goes through the contact tests. This filter never
removes curves from face or winding queries.

For distinct complete circles tangent away from the diameter, the
contact direction from each center is the center difference divided
by a signed sum or difference of radii. Each half remembers one
scheduled direction. A later pair can be skipped only if both
halves already have that contact scheduled. The cache is local
to the partition. Angle trims still use full angular comparisons.
For lines, exact segment parameters exclude roots outside either
segment. A repeated interior crossing needs no new event only when
both parameters have already been scheduled on the respective
segments. Endpoint contacts, overlaps and self-intersections within
a simple ring still go through the ordinary checks. The box search
itself can still visit quadratically many pairs.

For a segment and arc, the signed power of each endpoint and the
minimum of the quadratic along the segment can exclude contact.
An endpoint on the arc does not rule out a second root. Two different
circles through the same chord endpoints have no further intersections.
When a vertex pair admits multiple arcs, a reduced rational center and
the traversal direction relative to that chord distinguish the spans.

For large sets of concurrent lines, a deterministic sample proposes a
junction. An exact support and segment test admits at most one line
per unoriented direction. Every pair in that set has the same unique
intersection. Interior segments are paired for native construction,
with a distinct witness for an odd final segment. Shared endpoints
need no new vertex. The ordinary search still covers every pair
involving a nonmember, including collinear copies. This optimization
is disabled for simple-ring validation. Missing a junction in the
sample can increase work but cannot suppress contacts. General
overlapping boxes can still require quadratic work.

For a family of circles sharing a radical axis, divide the implicit
equations by their positive leading coefficients. Each differs from
an anchor by a multiple of the same linear equation. Every distinct
pair therefore has the same zero, one or two possible contacts.
The solver checks proportionality with integer products. At each
root the actual chord and angle ranges decide which arcs can meet.
Every required interior cut has a witness on a different support.
Equal supports still undergo ordinary overlap checks. At most eight
spans on each support join the shortcut. Further copies and outliers
stay in the full search. This may change the numerator or radical
encoding of a point while preserving its exact coordinates.

The old 250,000 candidate-pair limit has been removed for these
algebraic interfaces. The solver starts with ordinary WASM batches.
If processed pairs outnumber subdivisions by at least 4,096 at a
batch boundary, the solver switches to reserving distinct cuts in
source order by exact coordinate comparison. A pair must then add a
new cut to enter the native queue. The native results must reproduce
the reservations before any faces can be returned. Self-intersections
of simple rings and overlaps are still checked before deduplication.

For a fixed support circle, its intersection with a second circle
lies on their radical axis. A repeated axis can skip a pair only
after all applicable roots have been accounted for on **both**
sources. Each trimmed interval has its own record. A different
half of the same circle does not inherit that record.

### Center and angle ARC networks

A center-based ARC can meet a line exactly at a seam. This right
semicircle and the horizontal axis meet only at (5, 0).

```ts
import {
  computeAlgebraicNetwork, createKJDrawSDK, previewAlgebraicNetwork,
  type KJNetworkArc, type KJNetworkCurve,
} from '@kanjieteam/kjdraw'

const arc: KJNetworkArc = {
  center: [0, 0, 0], radius: 5, clockwise: false,
  startAngle: -Math.PI / 2, endAngle: Math.PI / 2,
}
const line: KJNetworkCurve = { start: [-6, 0, 0], end: [6, 0, 0], bulge: 0 }
const graph = await computeAlgebraicNetwork([arc, line])
console.log(graph.points.length, graph.edges.length) // 5 4

const doc = createKJDrawSDK().createDocument({ units: 'millimeter' })
await doc.transact('Add an arc and axis', tx => {
  tx.createEntity('ARC', { ...arc, center: [...arc.center] }, { id: 'right' })
  tx.createEntity('LINE', { start: [...line.start], end: [...line.end] }, { id: 'axis' })
})
const result = await previewAlgebraicNetwork(doc, {
  expectedRevision: doc.revision, ids: ['right', 'axis'],
})
console.log(result.sourceIds, result.graph.angleBounds?.[0].startExact) // ['right', 'axis'] true
```

`previewAlgebraicNetwork` reads live XY LINE, ARC, CIRCLE and
zero-width LWPOLYLINE or ordinary 2D POLYLINE entities with a common
owner. The legacy form covers DXF R12 output. Widths, fitted or 3D
vertex flags and non-XY geometry are rejected. Each edge use
refers to a graph source. Look up that index in `sourceIds` and
`segmentIndices` to recover the drawing ID and outgoing polyline
vertex. Standalone entities use segment zero. The preview checks
the revision before and after construction. It never writes curves.

The angular convention matters near contact. In SDK radians one turn is exactly
the binary64 value `2 * Math.PI`. The angle-to-turn ratio is taken
before reduction modulo one. A clockwise arc follows decreasing
angles. The SDK input requires an explicit direction. A drawing ARC
without a direction flag follows the DXF counterclockwise convention.
Equal phases are invalid. Supply a circle for a whole turn.
Under the radian convention, an endpoint can lie on a distinct
supporting line or circle only at a multiple of one eighth of a turn.

An imported DXF ARC also records the binary64 degrees in source
metadata. Preview and export reuse each original angle while its
conversion still equals the current radian value. Editing one endpoint
leaves the other intact. Ordinary octants in the first positive or
negative turn need no extra fields in the graph.

For an edited endpoint without a matching source angle, DXF export
first checks whether its turn fraction has a binary64 degree value.
For example, `9 * Math.PI / 8` maps to 202.5° exactly. Multiplying by
180 before division can emit 202.49999999999997° and disconnect
two arcs. The exact conversion also handles subnormals and reduces
the angle by whole turns if the degree result would overflow.

A network ARC can supply `startAngleDegrees` or `endAngleDegrees`
alongside the required SDK radians. Each degree value must convert to
the supplied radian value using `degrees * Math.PI / 180` (reduce the
degree value modulo 360 first if the multiplication would overflow).
The solver uses the exact degree fraction of 360 for that endpoint.
A 30° endpoint of a radius-two circle at the origin is then exactly
(√3, 1). A segment at y = 1 can meet it without a gap or a short
extra edge. A bare `Math.PI / 6` is a different turn fraction. The
solver never infers an intended degree value from nearby radians.

Pass the imported ARC entity to `entityLength2(entity)` to preserve its
DXF degree tags. Measuring its bare payload loses the source record.
On a radius-two arc from 11° to 10.999999999999998°, both tags decode
to the same binary64 radians. The counterclockwise length still rounds
to 12.566370614359172. An edited endpoint uses its current radians
when the original tag no longer matches. The untouched endpoint keeps
its degree fraction. For a programmatic arc, `arcSweep` and
`entityLength2` also accept the two optional degree fields above.
An explicit full circle is measured separately.


These guarantees concern imported binary64 inputs. Arbitrary decimal
text can already have lost precision during conversion to binary64.
For other radian endpoints the [DXF writer](#native-arc-angle-writeback)
preserves circular order against supported geometry. Exact coordinate
equality is not guaranteed. Recheck the topology after external editing.
See the [proof and its assumptions](../scripts/benchmarks/planar/phase-contact.md).
This does not bound the distance to a nearby contact.

Each ARC occupies one to three directed intervals split only at the
horizontal diameter before processing contacts. The `half` field
uses the circle numbering below. Opposite or repeated spans can share
a geometric edge. All input uses and directions survive coalescing.
Both 131,072-span limits include copies. Signed winding counts use
32-bit integers. The absolute count cannot exceed the number of uses.
Arcs on one supporting circle share a table of exact angular phases.
On each semicircle, the solver orders the distinct tips and checks
that consecutive coordinate enclosures are disjoint. It inserts only
the cuts between the two endpoints of each interval. Those arcs need
no further pairwise tests against each other. Contacts with other
supports and coincident point/bulge spans are still tested.

For every occupied ARC semicircle, a preliminary search checks the
ordering of its approximate tips against other supporting circles.
An intersection can still require refinement even when the second
arc ends before the contact. The search is directional. A semicircle
with only exact tips remains a candidate for other tips. A detected
coaxial family shares this check at its common roots.

Let B contain all the proxy enclosures for one half, C contain the
centers in a candidate subtree and [s,l] contain their radii. Compute
an interval for each component of C − B. The sum of the minimum
squares of these intervals bounds squared distance from below, and
the sum of the maximum squares bounds it from above. Discard the
subtree only if the lower bound exceeds l² or the upper bound is
below s². All bounds use integers on the same grid. At a surviving
leaf, intersect the two full supporting circles and compare contacts
on both occupied halves against the sorted tip enclosures by binary
search. Equal bounds remain candidates.

The candidate tree then uses boxes for the individual trims. Both
ends are rounded outward on an integer grid with 64 extra fractional
bits. Each approximate endpoint contributes its own certified
displacement bound. A tip near a quadrant boundary can have higher
precision than the rest of its support. Each horizontal
semicircle is monotone in x. The only possible interior y extremum
lies on the vertical diameter, so a box spanning the center abscissa
also includes that extremum. Boxes can exclude pairs only when
strictly disjoint. The refinement of this grid is a search optimization
and has no effect on the representation of the returned points.

Read `angleBounds` alongside `points`. There is one entry per angular
source, with vertex indices `start` and `end` in source traversal order.
Multiples of 45° or 30° have exact vertices under the degree convention.
Radian inputs retain exact eighth turns. For other angles,
the graph stores a rational point on the original support circle.
Its displacement from the angular endpoint is bounded by
`radius * 2^(3 - bits)` in drawing units. Keep this as a power of two
when the bound would underflow in binary64. When both endpoints are approximate
and require different precisions, the optional `startBits` and
`endBits` fields give their individual bounds under the same formula.
In that case `bits` is the smaller value, safe for either endpoint.
The two exactness flags refer to angular endpoints only. Intersections of distinct supports
still use unrounded algebraic coordinates.

Isolation starts at 96 bits and doubles up to 6,144 bits. A tip
near a quadrant boundary can refine independently. If an external
contact is ambiguous, the solver requests more precision for the
affected phase on its supporting circle. Forward and reversed uses
of that endpoint share the same rational witness. Other phases on
the circle can retain their original precision. The optional endpoint
fields distinguish a refined start from an unchanged end, and vice versa.

On a retry a separate search collects other ambiguous comparisons
against ARC supports, line segments, disks and bulge arcs. Coincident
supports contribute their endpoints. These queries schedule refinements
only. The next pass repeats every order check. Each precision request
can double at most six times. A trim is accepted only when its order
relative to nearby events is resolved.
An inconclusive order raises `precision_exhausted`. This contract
applies to both network APIs. The original region API accepts
closed point/bulge walks and complete circles. Exporting an angular
witness as a rounded vertex requires separate validation.

### Boolean regions from closed curve networks

Use `computeAlgebraicNetworkRegion` to combine LINE, bulge, CIRCLE
and center-based ARC sources without first rounding ARC endpoints
to polyline vertices. The following two arcs and one line enclose
the upper half of a disk. A circular cutout is tangent to its diameter.

```ts
import { computeAlgebraicNetworkRegion } from '@kanjieteam/kjdraw'

const disk = { center: [0, 0, 0], radius: 4, clockwise: false } as const
const result = await computeAlgebraicNetworkRegion({
  operation: 'difference',
  operands: [
    { fillRule: 'nonzero', curves: [
      { ...disk, startAngle: 0, endAngle: 0.7 },
      { start: [-4, 0, 0], end: [4, 0, 0], bulge: 0 },
      { ...disk, startAngle: 0.7, endAngle: Math.PI },
    ] },
    { fillRule: 'evenodd', curves: [
      { center: [0, 1, 0], radius: 1, clockwise: false },
    ] },
  ],
})
console.log(result.filledFaces.length, result.loops.length) // 1 2
```

Each operand may be empty or contain several unordered directed
cycles. At every vertex, incoming and outgoing counts must balance
**for each operand**, even with the even-odd rule. A gap of one
representable angle is enough to break closure. No snapping is implied.
As in a closed polyline, an exactly zero-length straight segment
keeps its source index but adds no vertex or edge. A zero-length
circular chord remains invalid. The loose network API rejects both.
Opposite uses cancel. Traversing a ring twice fills it under nonzero
winding and leaves it empty under even-odd parity.

The network retains both operands in input order. The sorted
`filledFaces` list selects cells of `result.network.faces` for union,
intersection, difference or xor. Loops reference directed network
edges with the selected area on their left. For a code `d`, look up
`network.edges[d >> 1]` and reverse it if `d & 1` is set. Interior
seams disappear from the boundary. A repeated vertex splits the
walk into simple loops, including at tangencies. The same angle
bounds and resource limits apply as for an open network. Rounded
DXF output requires independent validation.

### Exact circles and drawing previews

For a small circle far from the origin, adding the radius to the center
can lose the entire feature. Pass the original center, positive radius
and an explicit direction to the region, sequence or network API.
In this example both horizontal endpoints of the outer circle would
round to the corresponding endpoints of the inner circle.

```ts
import {
  computeAlgebraicNetwork, computeAlgebraicRegion, createKJDrawSDK,
  previewAlgebraicRegion, type KJAlgebraicCircle,
} from '@kanjieteam/kjdraw'

const outer: KJAlgebraicCircle = {
  center: [99_000_000, 99_000_000, 0], radius: 1 + 2 ** -28, clockwise: false,
}
const inner = { ...outer, radius: 1 }
const region = await computeAlgebraicRegion({
  operation: 'difference',
  operands: [
    { fillRule: 'nonzero', contours: [outer] },
    { fillRule: 'evenodd', contours: [inner] },
  ],
})
const network = await computeAlgebraicNetwork([outer, inner])
console.log(region.loops.length, network.faces.length) // 2 3

const sdk = createKJDrawSDK()
const doc = sdk.createDocument({ units: 'millimeter' })
await doc.transact('Add concentric circles', tx => {
  for (const [id, { center, radius }] of [['a', outer], ['b', inner]] as const) {
    tx.createEntity('CIRCLE', { center: [...center], radius }, { id })
  }
})
const preview = await previewAlgebraicRegion(doc, {
  expectedRevision: doc.revision,
  operation: 'difference',
  operands: [
    { fillRule: 'nonzero', ids: ['a'] },
    { fillRule: 'evenodd', ids: ['b'] },
  ],
})
console.log(preview.sourceIds, preview.graph.loops.length) // ['a', 'b'] 2
```

The XY center and radius use the supplied binary64 values, each
bounded in magnitude by 1e9. The kernel forms both seams on the
integer grid. Each circle counts as two spans. In a region edge,
`index` 0 runs from the left seam to the right and 1 returns to the
left. Each half has bulge −1 for clockwise and +1 otherwise. Apply
`reverse` afterwards. Network uses identify a circle by `source` and
the same half by `half`. A line or bulge arc has no `half` field.

The preview reads live XY circles and closed zero-width lightweight
polylines from one owner. Drawing circles are counterclockwise. IDs
must be distinct inside each selection. The same ID may occur in
both operands. The preview checks the drawing revision twice and
returns the source IDs in operand order. A graph is read-only.
The ordinary edit API still rejects Boolean writes that require
rounding a circle's endpoints. This example establishes no DXF
round-trip guarantee.

## Exact Boolean certificates

```ts
import { computePlanarContours, certifyPlanarBoolean } from '@kanjieteam/kjdraw'

const geometry = await computePlanarContours(request)
const proof = certifyPlanarBoolean(request, geometry.contours)
if (proof.status === 'verified_exact') console.log(proof.symmetricDifferenceAreaBound)
```

The separate checker compares regularized sets of the supplied binary64
boundaries. No positional tolerance is applied. For straight edges it
accepts two simple input polygons and an oriented result with at most
128 edges total across inputs and output. Coordinates lift to a common
integer grid without loss. All vertex and segment intersection abscissas
partition the plane into vertical slabs. Edge order is fixed inside each
slab. Sweeping an exact rational cross section between successive critical
values visits every open cell. Input parity gives the intended Boolean
occupancy. The oriented output winding must equal that occupancy everywhere.
Closed regularized regions are determined by their interiors, including
when adjacent regions share isolated contact points.

Two full disks represented by pairs of signed semicircles have a separate
test. Squared integer distances and radii distinguish disjoint, tangent,
nested and coincident disks. For these cases the entire resulting boundary
is a multiset of oriented circles or empty.

The general checker also handles transverse lenses, mixed line and arc
rings and major arcs under the same 128-edge limit. It derives rational
circle coefficients from each signed bulge. Circle extrema and actual
intersections add quadratic algebraic slab endpoints. The chord side
distinguishes major and minor spans. Sign comparisons isolate a radical
before squaring, and integer square-root bounds isolate a rational probe
inside each slab. When the first filters overlap, the solver
derives a sufficient precision from the coefficients of the two
quadratic endpoints. It rejects self-intersections and coincident
output seams. It does not require identical splits at isolated contacts.
For example, intersecting the radius-five disk centered at the origin with
a box spanning x = ±6 and y = 3 to 6 gives a cap from (−4,3) to (4,3)
with return bulge 1/2. Changing that bulge by one ULP fails the proof.

A positive certificate bounds symmetric difference area by zero. The
general curved path omits symbolic area. Where present, exact area equals the integer string `coefficient` times two raised to `exponent`,
with an extra factor of π when `multiplier` is `'pi'`. Reported floating
area, pre-conversion geometry and file fidelity remain separate. Unsupported
or mismatched results return `unverified` with a reason. The default
computation receipt is unchanged.

### Measuring a disagreement

When a comparison finds different open cells, inspect `proof.differenceArea`
if present. The symmetric difference lies between `lowerCoefficient` and
`upperCoefficient` multiplied by 2 raised to `exponent`, in squared drawing
units. Read the decimal strings as integers. A conversion through Number
can underflow or overflow even for finite input coordinates.

The checker splits each cell at possible extrema of the vertical gap.
For circular branches these occur at equal signed horizontal offsets
normalized by radius. Endpoint ordinates use outward integer bounds
with 192 additional fractional bits on the lifted grid. Lower and upper
rectangles then bound the integral, with at most 48 refinements per
cell. The lower bound can be zero. Invalid winding, inconclusive ordering
or more than 4,096 differing cells can leave the interval unavailable.
Even a tiny interval leaves the result `unverified`. A small area alone
does not establish topology or boundary distance.

Where available, `proof.differenceBand` gives two upper bounds for
**every point of the differing cells**. Multiply `sourceCoefficient`
or `outputCoefficient` by 2 raised to the band's own `exponent` to get
the distance bound in drawing units. The first target is the union of
the two input boundaries, including unexposed edges. The second target
is the emitted boundary.

Witnesses use the maximum vertical separation of graph branches, or a
bounding rectangle contained in a segment capsule or an endpoint disk.
A cell charges its edge and crossing counts against a budget of 131,072.
Missing witnesses, an empty result or exhausting the budget omit the
entire band. Area bounds remain available independently. These bounds
do not give a Hausdorff distance or rule out missing holes.

## Native ARC angle writeback

The ASCII DXF writer keeps unchanged degree fields and exactly convertible
radian fields fixed. It plans the other angles per owner and supporting
circle before emitting group codes 50 and 51. Clockwise arcs exchange
the two fields. No private data or extra DXF extension is needed to
recover the chosen angular order.

Two adjacent degrees such as 13 and 13.000000000000002 can decode
to the same SDK radian. An ARC can supply `startAngleDegrees` and
`endAngleDegrees` alongside its radians. Each explicit value must be
finite and decode to its current radian. It overrides only its own DXF
source field. Editing a radian retires a matching inherited degree for
that endpoint. The [round-trip tests](../tests/precision-arc-companions.spec.mjs)
check the degree fields of 572 arcs in both R12 and 2018 files.

[Copy and undo](../tests/precision-arc-copy.spec.mjs) retain the
effective degrees independently of the original DXF handle. Translation,
positive uniform scale and reflection across a horizontal line preserve
these hints up to sign. Other transforms compute new angles. If the
transformed sweep collapses or splits coincident tips, or changes by
more than half a turn, the [transaction fails](../tests/precision-arc-transform.spec.mjs).
This guards a single arc. It does not prove that a general transform
preserves contacts between different curves.

The planner works on the signed half-turn interval to get the finest
available binary64 spacing. Equal input phases share a value. Distinct
phases must stay strictly ordered relative to each other, fixed endpoints
and the horizontal diameter. It first reserves the other eighth and
twelfth turns too. An unoccupied direction is available on a second pass
if required. Open intervals that contain too few degree values fail with
`precision_exhausted`. Through the SDK adapter wrapper this diagnostic
is available on the underlying error.

For native planar lines, circles, ARC and straight or bulged segments
of ordinary 2D polylines, the planner also checks the actual support
contacts in the same owner space. A spatial index with outward bounds
keeps possible neighbors. Exact line or circle intersections split the
unit semicircle into open intervals. Their algebraic x coordinates
give a monotone order on each half. A radian tip without a dyadic degree
image cannot be exactly on a different support under the
[phase assumptions](../scripts/benchmarks/planar/phase-contact.md).
The exported endpoint must stay in the same open interval. An
ambiguous comparison gets more precision, up to 6,144 bits.

If assuming an entire neighboring circle prevents export, a retry
checks its trimmed arcs. It uses the final angles of previously
planned circles and the input angles of later circles. This prevents
two independently moving ends from both crossing an inactive root.
If a trim-aware choice blocks another circle, the planner discards
the tentative choices and prioritizes blocked circles on the next
pass. Each circle gets promoted at most once. This bounded search
does not exhaust all joint assignments.
A dense group may first test an enclosure of the provisional endpoint
motion. Any possible hit sends the whole group through exact contact
checks. The projection and refusal cases have
[executable examples](../tests/planar-arc-writeback.spec.mjs).

This check applies to native model geometry written as individual
entities. It does not resolve transformed INSERT contents, splines,
ellipse arcs, spatial extrusion, widths, unrelated owners, or external
software rewriting the emitted numbers. A refusal concerns this fixed
support and endpoint policy. It does not prove that an alternative
drawing representation is impossible. Densely intersecting support
families can still require quadratic work.

### Selected objects in a transform

A quarter turn expressed as an exact SDK quadrant maps the axes to axes.
Nearby angles are not snapped. For transforms of a selection, KJDraw
checks contact changes among supported positive-Z arcs and circles and
coplanar lines within the same owner. A radius-one circle tangent to a
line can lose the contact when both are rotated and rounded to binary64.
The command refuses a detected change before committing the selection.
This does not test contact with objects outside the selection, arbitrary
3D entities or every polyline segment. See the [transform regression
cases](../tests/precision-arc-contact-transform.spec.mjs).

### Comparing arcs during drawing review

DXF ARC records run counterclockwise. The drawing audit and in-memory
DXF check compare oriented endpoints in this convention. Distinct source
degree tips can project to the same radian value, so the review retains
the degree provenance when present. A full turn that reopens as a partial
arc is a discrepancy. These checks diagnose that loss without automatically
repairing or deleting the original. See the [ARC review cases](../tests/drawing-review-arc.spec.mjs).
