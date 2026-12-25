# KJDraw Geometry Specification v0.1

This is the acceptance contract for [Geometry Bench](../scripts/benchmarks/planar/README.md).
It also describes the target for the planar SDK. The implementation coverage
section distinguishes shipped checks from requirements for stronger claims.

## Sets and representation

Use closed planar regions, regularizing Boolean outputs by taking the closure
of the interior. A point or line contact has empty area intersection. Remove
interior seams. Difference is ordered. Positive offset grows the filled set
with a round disk, negative offset erodes it. Complete erosion is a valid
empty result. A split can create several exterior rings.

* **Semantic equivalence** requires matching filled regions and boundary
  coverage within declared length and area budgets. For exact external
  tangency, a pinched walk and two simple rings can describe the same set.
  Record the representation separately. Ring count alone cannot establish
  equivalence. A small symmetric difference alone cannot excuse a missing
  component, gap or hole. Report unavailable checks explicitly.
* **Canonical KJDraw output** uses implicitly closed simple rings without
  repeated closing vertices or pinch points. Exteriors wind CCW and holes CW.
  Separate exterior rings may meet at an isolated external tangent. This does
  not make them valid inputs to every operation. Multi-ring offset currently
  requires disjoint boundaries. Retain circular arcs as signed bulges
  (tan of one quarter the signed sweep). Splitting an arc is allowed.

## Precision and exchange

Lengths are in declared drawing units. The caller's absolute length tolerance
is a budget, never permission to silently change topology. Derive area bounds
from local lengths and the length budget. Express angular checks in radians
with a stated scale (e.g. chord displacement divided by radius in the small
angle limit). Refuse unresolved features. Do not erase small holes or edges by
a universal drawing-unit cutoff. Explicit backend limits still apply.

1. Bound floating-point uncertainty **before** using a sign or a localization.
   Escalate uncertain signs to an exact predicate or decline. An exact sign
   provides no guarantee about the constructed coordinates.
2. Record the highest level actually used. Level 1 is floating-point filtering,
   2 local frames and compensated arithmetic, 3 adaptive exact predicates,
   4 high-precision construction. A local frame may be used from the outset.
3. Treat writing to world f64, JSON and DXF as distinct operations. Account for
   cumulative rounding, recheck the emitted geometry after conversion, and
   reject collapsed edges, changed winding, new intersections and lost contacts.
   An explicit grid snap needs its own error and topology checks. Never snap
   silently. Verification does not transfer to a new representation without
   readback. Round-trip tests compare the actual decoded data.

## Evidence

* **verified_exact** is reserved for explicitly certified properties with
  exact or enclosing arithmetic through the claimed representation.
* **verified_checked** means all declared independent acceptance checks for
  that profile passed. It is a finite test, not a proof.
* **unverified** means evidence is incomplete. Do not treat as verified.
* **refused** carries invalid_input, precision_exhausted, unsupported_geometry
  or validation_failed. Harness failures are separate from kernel refusals.

List checks passed and omitted, escalation level (null if unavailable), and
measured errors with units and scope. A bound and a maximum observed sample
error are different quantities. A successful return that violates an
independent check is a silent wrong result. Record it even if other checks
are unavailable. Count each valid case once per track. Publish denominators
and separate discretization controls from native arc results.

## Implementation coverage

The SDK exchanges binary64 coordinates and native bulges. Level 3 covers
uncertain straight turns, supported two-semicircle disk predicates and exact
line/arc event and ray predicates. Compensated exclusions can finish at
level 2. Level 4 includes constructing new arrangement intersections,
exact rational span probes and sensitive two-disk corrections.
World coordinates and bulges still round to binary64. General topology-preserving
snap rounding remains outside this implementation.

For eligible disk Booleans the independent SDK checker uses BigInt on the
original endpoints for the disk relation. It checks ring roles and analytic
area. Nonempty results additionally undergo area integration, perimeter checks
and oriented boundary sampling in both directions. The maximum observed error
is a sampled distance in drawing units. A failed check rejects the operation.
Insufficient precision for certification leaves the result unverified.

Cross-ring guards cover vertex collisions, straight edge contacts and supported
disk relations as well as mixed line/arc contacts and containment.
The separate readback check compares exact directed bulge cycles
after decoding. It cannot certify the source set or unrelated DXF attributes.
The independent benchmark checks bounded synthetic families. A separate
[Boolean certificate](planar-contours.md#exact-boolean-certificates) can
report verified_exact for regularized sets of simple binary64 line and
arc rings within the documented edge and isolation budgets. This claim
concerns the supplied boundaries. A rounded construction can fail it even
when the approximation meets the requested metric tolerance.
The historical track scores remain unchanged. The offline CGAL reference is a separate process with
its own build and license requirements.

Background: [Regularized operations](https://doc.cgal.org/6.0.1/Boolean_set_operations_2/index.html),
[adaptive predicates](https://www.cs.cmu.edu/~quake/robust.html),
[CGAL licensing](https://www.cgal.org/license.html).
