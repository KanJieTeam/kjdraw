# Staggered line and arc arrangements

Long arcs and short parallel wires can overlap in every axis-aligned
bounding box without sharing a single cross-section. A minimal ordering
counterexample uses these three lines.

- A long horizontal segment runs from (−64,0) to (64,0).
- A short horizontal separator runs from (−45,−2) to (14,−2).
- A third segment runs from (0,−50) to (64,14).

At the last start, the short segment separates the longer two. They
cross at (50,0) after it ends. Checking neighbors only at starts misses
this crossing. The [tests](algebraic-staggered.test.mjs) add a left stub
and a stack of arcs to rule out a common section and exercise the sweep.

## Safety argument

Each admitted segment or circular branch is a continuous graph in the
chosen projection. Native angular trims use their supporting semicircles.
The remaining curves stay in the box index, with both internal and
cross-group queries. Projection choice has no tolerance test.

At each event the active groups are strictly ordered by height. Within a
group no order is assumed. For two adjacent groups, test every cross-pair
on its closed common domain. With no shared root, the exact height at the
later start determines the order by continuity. Otherwise send possible
contacts to the regular event pipeline. Merge touching or interleaved
groups and check their new neighbors. Removing a member cannot invalidate
an existing strict separation. Removing the last member exposes a new
adjacency, which must be checked even after the last start.

Starts precede ends at an equal coordinate. If two curves touch, at the
contact any group strictly between them would have to lie at a height
strictly between two equal values. Thus the two curves must have entered
one group, and the merge has already considered their pair. All cuts
still come from the native events and the regular independent root check.

## Reproduction

Run with Node 22 or newer and a fresh report path.

```sh
node --test scripts/benchmarks/planar/algebraic-staggered.test.mjs
node --expose-gc scripts/benchmarks/planar/algebraic-staggered.mjs staggered.json
```

For a small comparison copy the generator to the same relative path at
`c5c6693c` and pass `--small` after the filename on both versions. This
omits the large runs. Check graph digests before comparing times. The
generator uses a pitch of four units and radius at least 524,288. Within
960 units of the crown, the vertical drop is strictly below one unit.
Each staggered short segment replaces its own arc, so no two wires meet.
The tests with contacts use two separate offline graph readers after JSON
serialization. They check source partitions, incidence and face ownership.

Local Node 22.18.0 medians in milliseconds for 1,280 synthetic wires,
using three alternating trials of the two constructors in one process
after a smaller warm-up, with the same WASM and dependencies.

| Family | Previous | Sweep |
| --- | ---: | ---: |
| Horizontal | 901 | 162 |
| Oblique | 1,995 | 153 |
| Native angle | 2,622 | 721 |

Each pair of graphs matched byte for byte. In a separate run 100,000
horizontal wires took 21.37 seconds and 16,384 angle sources took 8.84
seconds. Other tests ran on this Windows host concurrently. Timings cover
in-memory construction only and exclude checking, DXF and rendering.
The larger sizes use analytic expectations, outside the exhaustive
readers' budgets.

The sweep caps group comparisons at 16 times the input size and bounds
the number of exceptional sources per direction. Budget exhaustion
discards the proposal and tries another direction or the box index.
A dense network can still take quadratic work. The source and expanded
span limits remain in force.
