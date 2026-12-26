# Algebraic intersection witnesses

Node.js 22. The generator and equation tests use only built-in modules. The optional measurement imports the local KJDraw SDK. Run from the repository root with a fresh report name.

```sh
node --test scripts/benchmarks/planar/algebraic-contacts.test.mjs
node scripts/benchmarks/planar/algebraic-contacts.mjs ../baseline.json
```

Optional arguments after the report path are the repository root and a WASM file. The report includes the script and asset hashes. The measurement deliberately exits 1 unless every request is certified exact with the expected ring counts. A refusal never counts as agreement. For an algebraic API import the generator directly.

```js
import {algebraicContacts} from './algebraic-contacts.mjs'
for (const {id,request,expected} of algebraicContacts()) {
  // Pass request to the API under test. Keep the witness integers as BigInt.
  console.log(id,request.operation,expected.exteriors,expected.holes,expected.witness)
}
```

## Witness format

Inputs are closed rings of [x,y,bulge] triples. Their binary64 coordinates are exactly representable dyadic rationals. Multiplication by 2^54 converts every input to an integer. All discriminants and root comparisons use BigInt. For a finite witness with positive count let D be the integer radicand. Recover the two world points from

    (base[j] ± root[j] sqrt(D)) / denominator, j = 0,1

Use the same sign on both axes. All integers are decimal strings. One zero discriminant gives one repeated contact. A negative discriminant yields no real intersection. Coincident full circles have count "coincident". Root order is irrelevant. Swapping operands can flip both radical signs. The test independently substitutes both signs into the two physical boundaries using a second dyadic grid. Diameter endpoint pairs P,Q define the circle equation (X−P)·(X−Q)=0. Segment incidence requires both collinearity and (X−P)·(X−Q)≤0.

For circle pairs, let d be the vector between centers and S=d·d. On the integer grid the discriminant is 4r²S−(S+r²−s²)². Comparing S with (r±s)² distinguishes strict containment, external gaps and exact tangencies. For circle versus a clipping strip, only its lower edge can meet the disk. The two abscissa limits are eight radii away, and the top stays above two radii. Parameterize the lower edge as p+t v. With f=p−center, the discriminant is (f·v)²−(v·v)(f·f−r²). The diamond controls have two rational segment crossings.

For collapsedPair=true each world coordinate lies strictly inside the rounding interval around the same center for both roots. The generator verifies this by squaring positive margins against the radical, without numerical square roots. The marker identifies 60 deliberately proven collisions. A false value makes no claim about other roots.

## Regularized topology

The three requests per pair are union, intersection and directional difference. Separate or externally tangent operands have two exterior walks for union, empty regularized intersection and one retained exterior for subtraction. For equal disks subtraction is empty. A contained disk gives one exterior and one hole when removed from the enclosing disk, even at a single internal tangency. The reverse difference is empty. For the two-crossing cases each operation has one exterior and no holes. Four quarter-turn variants cover both operand orders and all winding combinations.

## Baseline on WASM 2d82d4fa

The 23 synthetic geometries produce 276 correlated requests. 156 were certified exact, 108 refused and 12 had nonempty difference cells despite the expected ring counts. No emitted result had a wrong ring count. All 60 marked collapsed pairs were refused. These cases illustrate representational limits of ordinary floating-point output.

* external--1/0/intersection uses two unit disks centered at (0,O) and (2−2^−51,O) with O=805306368. Their positive lens has two distinct endpoints that round to the same point.
* sloping-cap/0/intersection clips the unit disk about (O,O) just above a line of slope 2^−26 through its north pole. The second intersection lies less than a quarter of one world ULP away.
* diagonal-1/0/union has radii 5 and displacement (6−4U,8+3U) for U=2^−23. The squared center distance is exactly 100+25U². Ordinary rounded squared distances can erase the positive gap.
* sloping-cross/0/intersection translates the sloping cut downward by U. All twelve sloping-cross variants produced cell discrepancies. They demonstrate the distinction between a matching ring count and exact boundaries.

## Degree witnesses across the binary64 range

The default offline audit requires a finite product of the angle in degrees and binary64 pi. To reproduce the full SDK conversion contract, pass `{degreeMode: 'sdk'}` to the network, displacement, tag, export, rounding, refusal, region and replay checks. The independent decoder reduces the exact integer input modulo 360 only when the product overflows. It retains the source value for the witness. A finite product keeps its original rounding order.

Run `node --test scripts/benchmarks/planar/algebraic-audit-degree-range.test.mjs` to exercise both endpoint orders, positive and negative 2^1023, the greatest finite magnitudes, mismatched radians and altered export evidence. This checks the supplied binary64 fields. It cannot recover a value rounded before import.

Run `node --test scripts/benchmarks/planar/algebraic-audit-degree-region.test.mjs` for the region and rounding paths. These tests check separate exterior rings for externally tangent disks, the projection refusal at a subnormal seam and rejection of unexpected claims inside a replayed projection. A single circular edge from 2^1023 degrees to 90 degrees exercises the SDK reduction. Its reduced starting angle is 8 degrees.

The offline manifest includes the degree conversion module. This changes the audit fingerprint. Replay historical evidence using the recorded revision and its original manifest.

The integrity test enumerates the static imports from the offline replay entry point and substitutes an incorrect local hash for each module in turn. Dynamic imports are outside this check. Run the integration comparison from this directory with Node 22 or newer.

```sh
node algebraic-audit-regression.mjs --jsonl | node algebraic-audit-replay.mjs --coverage --rounding
```

All 2,110 graphs in the eleven suites replayed. Nearest-even projection to binary64 passed 1,761 cases and refused 349. These refusals comprised 218 vertex collisions, 105 non-vertex contacts and 26 bulge underflows. The projection counts are separate from network verification and DXF exchange.
