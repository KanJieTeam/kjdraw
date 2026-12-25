# Native planar contour operations

This source feature adds closed line/arc contour offsets and two-region union,
intersection and difference. It is tracked in [Issue #8](https://github.com/KanJieTeam/kjdraw/issues/8).
It requires the contour WASM asset included with this source build; an older npm
release does not include these APIs.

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

The public API bounds requests to 64 rings and 4096 total vertices, and results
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
inside each slab. The checker declines if 16,384 fractional bits do not
separate the endpoints. It rejects self-intersections and coincident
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
