# Tangent-preserving exchange witnesses

Run `node --test scripts/benchmarks/planar/algebraic-span-tangents.test.mjs`
after building the SDK. The test regenerates seven synthetic fixtures in
both input orders. Every fixture has a refused nearest placement and a
topologically valid recovery that changes at least one incident tangent
class. The experiment asks whether another placement can preserve those
classes across KJD, ASCII DXF and WASM readback.

| Family | Networks | Maximum coordinate steps in the witness |
| --- | ---: | ---: |
| Hidden supports and inner circle gaps | 6 | 1 |
| Large supports requiring an exact reader frame | 4 | 2 |
| Subnormal contact, bulge change only | 2 | 0 |
| Crowded straight chain | 2 | 6 |

The sparse search tries one adjacent bulge or displaces at most two
vertices. It replays the topology and tangent checks before exchange.
In four large-support cases a valid first placement contains a least
subnormal coordinate. Dividing by two would lose it. The second
placement uses the adjacent even word, verifies its radius and repeats
the geometric and file checks. This supplies an upper bound.

For each crowded chain, adjacent straight half-edges must remain
collinear. Twelve distinct internal vertices share one rounded grid
point. Projection onto a nonconstant axis of a line is injective.
A radius of r floating-point steps offers at most 2r+1 values on
that axis. Therefore r must be at least six. Both orders attain six.

The 14 alternatives pass over 80 directed spans. These are additional
offline witnesses. They leave the fixed 2,110-network regression and
its original 1,326 changed tangent classifications intact. The labels
test incidence and parallel or opposite directions at the same vertex.
They do not bound absolute angular drift. Search failure would not
establish impossibility. This experiment never modifies a drawing.
