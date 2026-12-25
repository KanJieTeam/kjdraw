# Optional CGAL reference for planar booleans

Build this command-line tool separately from KJDraw. The SDK and WASM builds
have no CGAL dependency. Keep downloaded headers, objects, executables and
local inputs outside the repository. The CGAL Boolean Set Operations package
used here is offered under GPL-3.0-or-later or a commercial license. Check the
license of your chosen CGAL distribution before redistributing binaries.

## Build and run

Tested on Windows x64 with MSVC 14.44, [CGAL 6.0.1](https://github.com/CGAL/cgal/releases/tag/v6.0.1)
and Boost 1.82.0. Set `CGAL_INCLUDE` and `BOOST_INCLUDE` to the directories
containing `CGAL/` and `boost/`, respectively. Copy `oracle.cpp` into a scratch
directory and run these commands there in an x64 Native Tools Command Prompt.

```bat
cl /nologo /O2 /MD /EHsc /fp:strict /bigobj /std:c++17 /utf-8 /DNDEBUG /DCGAL_DISABLE_GMP /DBOOST_ALL_NO_LIB /I"%CGAL_INCLUDE%" /I"%BOOST_INCLUDE%" oracle.cpp /Fe:oracle.exe
oracle.exe < cases.jsonl > results.jsonl
```

A suggested GCC build for the same header-only configuration follows.

```sh
c++ -std=c++17 -O2 -DNDEBUG -DCGAL_DISABLE_GMP -frounding-math -I"$CGAL_INCLUDE" -I"$BOOST_INCLUDE" oracle.cpp -o oracle
./oracle < cases.jsonl > results.jsonl
```

## Scope and interpretation

Feed the same UTF-8 JSON Lines file to each adapter. Use trusted benchmark
fixtures only. Supply two simple counterclockwise contours without a repeated
closing vertex. Each vertex is `[x,y,bulge]`. Use zero for a line, or the tangent
of one quarter of the signed sweep for an arc from the vertex to the next one.
A disk has two distinct diameter endpoints, each with bulge 1. Negative
bulges and arcs exceeding a half turn are supported. Supported operations are `union`, `intersection` and `difference`
(first minus second). The adapter assumes valid input topology.

```json
{"id":"rect-1","operation":"intersection","contours":[[[0,0,0],[6,0,0],[6,4,0],[0,4,0]],[[3,1,0],[9,1,0],[9,5,0],[3,5,0]]],"tolerance":1e-7}
```

This case should return area 9 with one exterior and zero holes. An empty
region has zero area, exteriors and holes. Keep `ok:false` rows in coverage
reports. The adapter reads each coordinate into binary64 and converts that
value to an exact rational. It ignores the tolerance field and performs no
snapping or arc tessellation.

Each successful output includes a `contours` array. Each ring is an object
with `hole` (boolean) and `vertices` (the same triples used for input).
Exterior rings run counterclockwise and holes clockwise. The last edge closes
the ring implicitly. A point shared by two lobes can appear in both rings.

- `CGAL::General_polygon_set_2` with `Gps_circle_segment_traits_2` and
  `Cartesian<Exact_rational>` computes regularized set operations. Isolated
  points and lines contribute no area. The adapter splits a boundary walk at repeated
  exact vertices before assigning `exteriors` and `holes` by ring orientation.
  The raw number of CGAL polygons with holes is `cgalComponents`. Two disks
  tangent at one point can form one CGAL component with two exterior rings.
- Circular arcs are split at vertical tangencies into x-monotone arcs of
  at most a half turn. Output coordinates and bulges are rounded to binary64.
  Recomputing area from these rounded coordinates can lose precision at
  large offsets. Include that round-trip error in independent checks.
- Straight boundaries use a rational shoelace sum per ring. Curves use a
  floating-point integral with circular segment corrections. All reported
  areas are binary64 estimates, including the sum over rings and holes.
- `micros` includes numeric conversion, constructing both regions, the
  boolean operation, boundary extraction, ring splitting and area computation. It excludes
  JSON parsing, result serialization and process startup. Use whole-process
  timings for comparisons with adapters that time different phases.
