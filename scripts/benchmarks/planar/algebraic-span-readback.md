# Reopening the edges of a projected arrangement

Run these tests from the repository root with Node 22 or later and the
packaged contour WASM.

```sh
node --test scripts/benchmarks/planar/algebraic-span-*.test.mjs
```

[checkSpanExchange](algebraic-span-readback.mjs) accepts the original
network and a proposed embedding with one binary64 XY pair per vertex
and a signed bulge per edge. Callers must separately certify the
original network, coordinate changes and drift. The exchange check
verifies the embedding against the original rotations and face ownership.
It saves each directed edge as one open two-vertex LWPOLYLINE, even for
a straight edge. Repeated source uses share a single edge.

1. Create a millimetre document. Serialize it to KJD and read it back.
2. Write the reopened project to DXF 2018. Check the raw groups with
   an [independent reader](algebraic-span-tags.mjs) before using the SDK
   decoder. The reader accepts the default layer, model space and exact
   numeric syntax emitted by this writer. It rejects changed direction,
   extra widths or thickness, hidden vertices and altered bulges.
3. Decode the DXF and check both endpoints and both bulges of every
   entity. Keep the world coordinates in both files.
4. Rebuild the arrangement through the SDK and WASM. Check each
   reconstructed algebraic point against the binary64 input using exact
   arithmetic. Match directed edges bijectively by owner, rotate each
   half-edge walk to a common start and compare every face and its holes.
   A reversed walk, a split vertex or a moved hole fails the check even
   when all counts match.

## Local frames and subnormals

The SDK accepts centers and radii up to one billion in magnitude, so a
diameter endpoint can exceed the input limit for a segment. For example,
the center (−10⁹,10⁹) and radius 10⁹ give an endpoint at x = −2×10⁹.
Moving every point towards the origin by scaling the drawing by one
half can map −2⁻¹⁰⁷⁴ to zero.

[exactFrame](algebraic-span-frame.mjs) tries the original coordinates,
then translation, then a uniform divisor of two. It checks every proposed
coordinate as an integer multiple of 2⁻¹⁰⁷⁴. It also checks the binary64
inverse. Already bounded axes keep their origin. Failure means the
search found no usable frame under these choices.

Some point sets require a different projection. For the pair
−2×10⁹ and −2⁻¹⁰⁷⁴, the separation is an odd number of minimum ticks.
Halving cannot be exact. Translation alone would put the two values
near opposite limits, where their spacing cannot represent that
difference. For a one-step placement the caller may try
`reframeRecovery`. It changes odd subnormal ticks and repeats the
assignment, embedding, tangent and drift checks on a new certificate.
The original refusal and the old placement remain separate evidence.
There is no automatic replacement of coordinates in user drawings.

The experiment covers the subdivision and its topology. Reconstructing
this geometry does not establish that an original ARC remains on its
original support or that tangency survives projection. Annotations,
source multiplicities, custom layers, third-party readers and complete
production drawings are outside the exchange format tested here.
