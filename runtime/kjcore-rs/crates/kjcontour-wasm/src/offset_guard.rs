//! Independent distance guards for positive and negative native-curve offsets.
//! The distance checks below are independent of the clipping kernel's
//! intersection, point-in-region and closest-point functions.
mod arc_chain;
mod freeform;
mod throat;
use super::disks::Expansion;
use super::*;

type Rings = Vec<(Polyline, bool, f64)>;

// A long straight base can move a cluster of small arcs millions of
// units from zero. Even if input translation is exact, the new endpoints
// would be rounded on that remote grid. Compare the largest coordinate
// relative to its own chord length, so a distant ancestor with much
// larger arcs cannot hide this loss. All source translations still go
// through the exactness check.
pub(super) fn arc_origin(mut mid: [f64; 2], rings: &[Vec<[f64; 3]>], d: f64, eps: f64) -> [f64; 2] {
    let mut local = [0.0_f64; 2];
    let mut world = [0.0_f64; 2];
    let mut at_risk = [false; 2];
    for rows in rings {
        if !rows.iter().any(|v| v[2] == 0.) {
            continue;
        }
        for (a, b) in rows.iter().zip(rows.iter().cycle().skip(1)) {
            let direction = if rings.len() == 1 { d } else { a[2] * d };
            if a[2] == 0. || direction >= 0. {
                continue;
            }
            let chord = (a[0] - b[0]).hypot(a[1] - b[1]);
            for i in 0..2 {
                let shifted = (a[i] - mid[i]).abs().max((b[i] - mid[i]).abs());
                let original = a[i].abs().max(b[i].abs());
                at_risk[i] |=
                    shifted * (32. * f64::EPSILON) > eps && original * (32. * f64::EPSILON) <= eps;
                local[i] = local[i].max(shifted / chord);
                world[i] = world[i].max(original / chord);
            }
        }
    }
    for i in 0..2 {
        if at_risk[i] && world[i] < local[i] {
            mid[i] = 0.;
        }
    }
    mid
}

// A distant first vertex can round two distinct arc endpoints to the
// same translated point. Sum the unshifted products and their residuals
// separately from the circular segments. The sign then does not depend
// on which vertex of a moving source happens to be listed first.
pub(super) fn source_area(p: &Polyline) -> f64 {
    let mut twice = Expansion::default();
    for (a, b) in p.iter_segments() {
        chord_area(&mut twice, a.x, a.y, b.x, b.y);
        if a.bulge != 0. {
            twice.add(circular_segment_twice(a, b));
        }
    }
    twice.value() * 0.5
}

fn chord_area(twice: &mut Expansion, x: f64, y: f64, u: f64, v: f64) {
    for (a, b) in [(x, v), (-y, u)] {
        let product = a * b;
        twice.add(a.mul_add(b, -product));
        twice.add(product);
    }
}

// A long inclined strip has nearly equal shoelace products even after
// localization. Accumulate the product residuals of the emitted vertices,
// including any corrections made by the world writeback pass.
pub(super) fn linear_offset_area(rows: &[[f64; 3]]) -> f64 {
    let mut twice = Expansion::default();
    for (a, b) in rows.iter().zip(rows.iter().cycle().skip(1)) {
        chord_area(&mut twice, a[0], a[1], b[0], b[1]);
    }
    twice.value() * 0.5
}

fn difference(x: f64, y: f64) -> Expansion {
    let mut e = Expansion::default();
    e.add(x);
    e.add(-y);
    e
}

// A polygon contained in a closed strip no wider than twice the
// erosion distance cannot leave a positive-area region. Test the
// longest side first, then other possible supporting lines. The
// floating filter may skip a support, but only exact products can
// certify extinction, including equality on an inclined strip.
fn collapsed_strip(p: &Polyline, d: f64) -> bool {
    let supported = |x: f64| x == 0. || x.abs() >= 2.0_f64.powi(-180);
    if !supported(d)
        || !p
            .iter_vertexes()
            .all(|v| v.bulge == 0. && supported(v.x) && supported(v.y))
    {
        return false;
    }
    let width = difference(2. * d, 0.);
    let width2 = width.product(&width);
    let mut edges: Vec<_> = p
        .iter_segments()
        .filter_map(|s| Edge::new(s).ok())
        .collect();
    edges.sort_unstable_by(|a, b| b.length.total_cmp(&a.length));
    for edge in edges.iter().take(65536 / p.vertex_count()) {
        let (a, b) = (edge.start, edge.end);
        if p.iter_vertexes().any(|v| {
            let h = (v.y - a.y) * edge.ux - (v.x - a.x) * edge.uy;
            h > 2. * d + 16. * f64::EPSILON * edge.length
        }) {
            continue;
        }
        let line = [difference(b.x, a.x), difference(b.y, a.y)];
        let limit = width2.product(&Expansion::norm2(&line));
        if p.iter_vertexes().all(|v| {
            let cross = line[0]
                .product(&difference(v.y, a.y))
                .plus(&line[1].product(&difference(v.x, a.x)), -1.);
            cross.value() >= 0. && cross.product(&cross).plus(&limit, -1.).value() <= 0.
        }) {
            return true;
        }
    }
    false
}

pub(super) fn has_shallow_arc(ring: &Polyline) -> bool {
    ring.iter_vertexes()
        .any(|v| v.bulge != 0. && v.bulge.abs() < 1e-8)
}

// An earlier step may produce a pocket with native bulges below the
// clipping library's line threshold. These must bypass the clipper.
pub(super) fn shallow_pocket(rows: &[[f64; 3]], distance: f64) -> bool {
    rows.iter().any(|v| v[2] != 0. && v[2].abs() < 1e-8)
        && rows
            .iter()
            .all(|v| v[2] == 0. || (v[2] * distance > 0. && v[2].abs() < 0.5))
}

// Each minor arc stays within half the chord length times |bulge| of its
// chord. Outward rounding bounds both dimensions of the entire face.
pub(super) fn vanishing_arcs(rows: &[[f64; 3]], distance: f64) -> bool {
    if !rows.iter().any(|v| v[2] != 0.)
        || !rows
            .iter()
            .all(|v| v[2] == 0. || (v[2] * distance > 0. && v[2].abs() < 1e-8))
    {
        return false;
    }
    let span = |axis: usize| {
        let lo = rows.iter().map(|v| v[axis]).fold(f64::INFINITY, f64::min);
        let hi = rows
            .iter()
            .map(|v| v[axis])
            .fold(f64::NEG_INFINITY, f64::max);
        (hi - lo).next_up()
    };
    let (w, h) = (span(0), span(1));
    let padding = ((w + h).next_up() * 1e-8).next_up();
    (w.min(h) + padding).next_up() < 2. * distance.abs()
}

// The upstream clipping predicates include fixed thresholds on products of
// lengths. Tiny contours can consequently lose islands even when every source
// edge is many tolerances long. Normalize small features *before* clipping.
// Scale the length budget, the distance and every coordinate by the same
// exact power of two. Keep headroom for large coordinates and arc calculations.
pub(super) fn scale_for(input: &[Polyline], distance: f64, eps: f64) -> f64 {
    feature_scale(input, distance, eps, distance.abs())
}

fn feature_scale(input: &[Polyline], distance: f64, eps: f64, mut shortest: f64) -> f64 {
    let mut extent = distance.abs();
    for ring in input {
        for (a, b) in ring.iter_segments() {
            shortest = shortest.min((b.x - a.x).hypot(b.y - a.y));
            extent = extent.max(a.x.abs()).max(a.y.abs());
        }
    }
    let mut factor = 1.0;
    while shortest * factor < 1.0
        && eps * (factor * 2.0) <= 1.0e-3
        && extent * (factor * 2.0) <= MAX_COORDINATE
    {
        factor *= 2.0;
    }
    factor
}

pub(super) fn rescale(ring: &mut Polyline, factor: f64) -> Result<(), String> {
    for i in 0..ring.vertex_count() {
        let a = ring.at(i);
        let (x, y) = (a.x * factor, a.y * factor);
        if !x.is_finite() || !y.is_finite() || x / factor != a.x || y / factor != a.y {
            return Err("Local scale cannot preserve native coordinates".into());
        }
        ring.set(i, x, y, a.bulge);
    }
    Ok(())
}

// Normalize a *copy* for the upstream mixed-curve test. The same scaling
// applies to its coordinate tolerance. Invalid normalization fails closed.
pub(super) fn conditioned_intersects(ring: &Polyline, eps: f64) -> bool {
    let factor = scale_for(std::slice::from_ref(ring), 1.0, eps);
    if factor == 1.0 {
        return self_intersects(ring, eps);
    }
    let mut local = ring.clone();
    rescale(&mut local, factor).is_err() || self_intersects(&local, eps * factor)
}

// Even when moving an endpoint would require rounding, shrinking independent
// disks cannot merge or split. The old clipping path could silently erase a
// strictly positive hole. Compare each original diameter with 2*|distance|
// using an error-free subtraction, before trusting an empty returned set.
fn check_survivors(
    input: &[Polyline],
    output: &[(Polyline, bool, f64)],
    distance: f64,
) -> Result<(), String> {
    let holes = distance > 0.;
    let shells = input.iter().filter(|p| stable_area(*p) > 0.).count();
    if (input.len() == 1 && holes) || shells != if holes { 1 } else { input.len() } {
        return Ok(());
    }
    let mut expected = 0;
    for p in input {
        if holes && stable_area(p) > 0. {
            continue;
        }
        if !cardinal_disk(p) {
            return Ok(());
        }
        let (a, b) = (p.at(0), p.at(1));
        let (x, y) = if a.x == b.x { (a.y, b.y) } else { (a.x, b.x) };
        let ([width, _], [tail, _]) = checked_translation(x.max(y), 0., -x.min(y), 0.);
        let limit = 2. * distance.abs();
        if width > limit || (width == limit && tail > 0.) {
            expected += 1;
        }
    }
    if output.iter().filter(|(_, hole, _)| *hole == holes).count() != expected {
        return Err(
            "Offset result cannot preserve the count of surviving circular boundaries".into(),
        );
    }
    Ok(())
}

fn cardinal_disk(p: &Polyline) -> bool {
    p.vertex_count() == 2
        && p.at(0).bulge.abs() == 1.
        && p.at(0).bulge == p.at(1).bulge
        && (p.at(0).x == p.at(1).x || p.at(0).y == p.at(1).y)
}

// Identify independent expanding disks whose nearest world coordinates
// close a strict gap. An ordinary exact contact must stay a contact.
pub(super) fn rounded_gaps(rings: &Rings, origin: [f64; 2], distance: f64) -> u64 {
    if origin == [0.; 2]
        || rings.len() < 2
        || rings.len() > 64
        || !rings.iter().all(|(p, _, _)| cardinal_disk(p))
    {
        return 0;
    }
    let mut mask = 0u64;
    let mut translated = Vec::new();
    for (i, (p, _, _)) in rings.iter().enumerate() {
        let mut world = p.clone();
        translate(&mut world, origin[0], origin[1]);
        if p.at(0).bulge * distance > 0. {
            for (j, q) in translated.iter().enumerate() {
                if rings[j].0.at(0).bulge * distance > 0.
                    && disks::relation(&world, q) != Some(1)
                    && disks::relation(p, &rings[j].0) == Some(1)
                {
                    mask |= (1 << i) | (1 << j);
                }
            }
        }
        translated.push(world);
    }
    mask
}

// Directed rounding only on the varying coordinate of a diameter.
// Charge the final displacement, including the signed residual from
// nearest rounding before the single, oppositely directed adjustment.
// The normal contact checks still compare every pair after this change.
pub(super) fn round_inward(local: &Polyline, world: &mut Polyline, origin: [f64; 2]) -> f64 {
    let horizontal = local.at(0).y == local.at(1).y;
    let coord = |v: PlineVertex| if horizontal { v.x } else { v.y };
    let mut errors = [[0.; 2]; 2];
    for (i, residual) in errors.iter_mut().enumerate() {
        let a = local.at(i);
        let (_, err) = checked_translation(a.x, a.y, origin[0], origin[1]);
        *residual = err;
        let e = err[usize::from(!horizontal)];
        let v = world.at(i);
        let x = coord(v);
        let low = coord(a) < coord(local.at(1 - i));
        let target = if low && e > 0. {
            x.next_up()
        } else if !low && e < 0. {
            x.next_down()
        } else {
            continue;
        };
        if horizontal {
            world.set(i, target, v.y, v.bulge);
        } else {
            world.set(i, v.x, target, v.bulge);
        }
        residual[usize::from(!horizontal)] += x - target;
    }
    let rows = [0, 1].map(|i| {
        let a = local.at(i);
        [a.x, a.y, a.bulge]
    });
    translation_boundary_error(&rows, &errors)
}

// Multiple cardinal diameters have an exact construction when their shifted
// endpoints are representable. Never round a radius before deciding whether
// two fronts meet: a surviving hole can be far smaller than the stitch epsilon.
// Cover disjoint disks, or one shell with disjoint circular holes. In each set
// of siblings we accept only isolated pairwise overlaps, not triple events.
fn circular_regions(
    input: &[Polyline],
    distance: f64,
    eps: f64,
    level: &mut u8,
) -> Result<Option<Rings>, String> {
    // A single isolated root can be part of a larger decomposition.
    // Keep its exact semicircles so the next step sees the same support.
    if input.is_empty() || !input.iter().all(cardinal_disk) {
        return Ok(None);
    }
    let shells = input.iter().filter(|p| p.at(0).bulge > 0.).count();
    if shells != input.len() && shells != 1 {
        return Ok(None);
    }
    let mut exteriors = Vec::new();
    let mut holes = Vec::new();
    for p in input {
        let (a, b) = (p.at(0), p.at(1));
        let horizontal = a.y == b.y;
        let (x, u) = if horizontal { (a.x, b.x) } else { (a.y, b.y) };
        let delta = a.bulge * distance;
        let fixed = if horizontal { a.y } else { a.x };
        let (ends, error) = checked_translation(x.min(u), x.max(u), -delta, delta);
        let (horizontal, fixed, [lo, hi]) = if error == [0., 0.] {
            (horizontal, fixed, ends)
        } else {
            // Keep the existing frame and its cumulative error ledger
            // for independent islands. The alternate diameter is for a
            // bounded face with shrinking clearance at its holes.
            if shells == input.len() {
                return Ok(None);
            }
            // The common frame can put a diameter end across a power of
            // two. A perpendicular diameter represents exactly the same
            // disk if its center, shifted radius and endpoints are exact.
            let (v, w) = (x.min(u) * 0.5, x.max(u) * 0.5);
            if v * 2. != x.min(u) || w * 2. != x.max(u) {
                return Ok(None);
            }
            let ([center, radius], e) = checked_translation(w, w, v, -v);
            let ([shifted, _], f) = checked_translation(radius, 0., delta, 0.);
            let (other, g) = checked_translation(fixed, fixed, -shifted, shifted);
            if [e, f, g] != [[0.; 2]; 3] {
                return Ok(None);
            }
            (!horizontal, center, other)
        };
        if lo >= hi {
            continue; // At the inradius the regularized disk vanishes.
        }
        let mut ring = Polyline::new_closed();
        for t in [lo, hi] {
            let (x, y) = if horizontal { (t, fixed) } else { (fixed, t) };
            ring.add(x, y, 1.);
        }
        if a.bulge > 0. {
            exteriors.push(ring);
        } else {
            holes.push(ring);
        }
    }

    // Verify the assumed nesting directly before relying on it. Opposite
    // winding alone does not establish which disk contains the other.
    *level = (*level).max(3);
    for (i, a) in input.iter().enumerate() {
        for b in &input[..i] {
            // A single point contact does not change disk parentage.
            let relation = disks::relation(a, b);
            let valid = if a.at(0).bulge == b.at(0).bulge {
                matches!(relation, Some(1 | 2))
            } else if a.at(0).bulge > 0. {
                matches!(relation, Some(4 | 5))
            } else {
                matches!(relation, Some(-4 | -5))
            };
            if !valid {
                return Ok(None);
            }
        }
    }
    if exteriors.is_empty() {
        return Ok(Some(Vec::new()));
    }
    let mut output = Vec::new();
    let (siblings, hole) = if holes.is_empty() {
        (exteriors, false)
    } else {
        let shell = &exteriors[0];
        for child in &holes {
            match disks::relation(shell, child) {
                Some(4 | 5) => (),
                Some(0 | -4 | -5) => return Ok(Some(Vec::new())),
                Some(3) if holes.len() == 1 => {
                    return disks::boolean(
                        &[shell.clone(), child.clone()],
                        "difference",
                        eps,
                        level,
                    )
                }
                _ => return Ok(None),
            }
        }
        output.push((shell.clone(), false, 0.));
        (holes, true)
    };
    let mut paired = vec![false; siblings.len()];
    for (i, a) in siblings.iter().enumerate() {
        for (j, b) in siblings[..i].iter().enumerate() {
            match disks::relation(a, b) {
                Some(1 | 2) => continue,
                Some(3) if !paired[i] && !paired[j] => (),
                _ => return Ok(None),
            }
            let Some(mut union) = disks::boolean(&[a.clone(), b.clone()], "union", eps, level)?
            else {
                return Ok(None);
            };
            let (ring, _, used) = union.pop().ok_or("Empty disk union result")?;
            output.push((ring, hole, used));
            paired[i] = true;
            paired[j] = true;
        }
    }
    for (ring, merged) in siblings.into_iter().zip(paired) {
        if !merged {
            output.push((ring, hole, 0.));
        }
    }
    for (p, hole, _) in &mut output {
        if *hole {
            p.invert_direction_mut();
        }
        if stable_area(p).abs() <= eps * eps
            || p.iter_segments()
                .any(|(a, b)| (a.x - b.x).hypot(a.y - b.y) <= eps)
        {
            return Err(
                "Offset cannot preserve a surviving circular boundary at this tolerance".into(),
            );
        }
    }
    Ok(Some(output))
}

pub(super) fn compute(
    input: &[Polyline],
    distance: f64,
    eps: f64,
    level: &mut u8,
    origin: [f64; 2],
) -> Result<Rings, String> {
    let in_frame = |p: &[Polyline], d, e, l: &mut u8| aligned(p, d, e, l, origin);
    if let Some(output) =
        super::offset_depth::reframe(input, distance, level, eps, origin, in_frame)
    {
        let output = output?;
        if output.iter().any(|item| item.2 > 0.) {
            verify(input, &output, distance, eps)?;
            return Ok(output);
        }
        if verify(input, &output, distance, eps).is_ok() {
            return Ok(output);
        }
    }
    aligned(input, distance, eps, level, origin)
}

fn aligned(
    input: &[Polyline],
    distance: f64,
    eps: f64,
    level: &mut u8,
    origin: [f64; 2],
) -> Result<Rings, String> {
    if let Some(output) = super::offset_depth::decompose(input, distance, level, |p, d, level| {
        simple(p, d, eps, level, origin)
    })? {
        verify(input, &output, distance, eps)?;
        return Ok(output);
    }
    simple(input, distance, eps, level, origin)
}

// Leave rectangles with the exact frame and grid constructions. Other
// straight faces can shrink to a point away from their bounding-box center.
pub(super) fn polygon_face(ring: &Polyline) -> bool {
    if !ring.iter_vertexes().all(|v| v.bulge == 0.) {
        return false;
    }
    ring.vertex_count() != 4
        || (0..4).any(|i| {
            let (a, b, c) = (ring.at(i), ring.at((i + 1) % 4), ring.at((i + 2) % 4));
            (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) != 0.
        })
}

// Intersect shifted supports directly. Intersecting the source lines
// first can put their vertex many orders of magnitude beyond the model.
// Keep the length correction and the determinant until the final division.
struct InsetLine {
    direction: [Expansion; 2],
    height: Expansion,
}

impl InsetLine {
    fn new(a: PlineVertex, b: PlineVertex, distance: &Expansion) -> Self {
        let direction = [difference(b.x, a.x), difference(b.y, a.y)];
        let squared = Expansion::norm2(&direction);
        let mut length = squared.refined_sqrt();
        // A second Newton correction preserves the low part of d*length
        // even when the two remaining supports are almost parallel.
        let residual = squared.plus(&length.product(&length), -1.);
        length.add(residual.value() / (2. * length.value()));
        let height = direction[0]
            .product(&difference(a.y, 0.))
            .plus(&direction[1].product(&difference(a.x, 0.)), -1.)
            .plus(&length.product(distance), 1.);
        Self { direction, height }
    }

    fn meet(&self, other: &Self) -> Option<[Expansion; 2]> {
        let (u, v) = (&self.direction, &other.direction);
        let det = u[0].product(&v[1]).plus(&u[1].product(&v[0]), -1.);
        if det.value() <= 0. {
            return None;
        }
        Some(std::array::from_fn(|i| {
            self.height
                .product(&v[i])
                .plus(&other.height.product(&u[i]), -1.)
                .refined_div(&det)
        }))
    }
}

fn convex_inset(p: &Polyline, d: f64, level: &mut u8) -> Option<Polyline> {
    let n = p.vertex_count();
    let mut corners = Vec::new();
    for i in 0..n {
        let (a, b, c) = (p.at((i + n - 1) % n), p.at(i), p.at((i + 1) % n));
        match turn(a, b, c, level) {
            std::cmp::Ordering::Greater => corners.push(b),
            // Input simplicity rules out a reversal on the same line.
            std::cmp::Ordering::Equal => continue,
            std::cmp::Ordering::Less => return None,
        }
    }
    let n = corners.len();
    if n < 3 {
        return None;
    }
    let mut prev: Vec<_> = (0..n).map(|i| (i + n - 1) % n).collect();
    let mut next: Vec<_> = (0..n).map(|i| (i + 1) % n).collect();
    *level = (*level).max(3);
    let distance = difference(d, 0.);
    let edges: Vec<_> = (0..n)
        .map(|i| InsetLine::new(corners[i], corners[next[i]], &distance))
        .collect();
    let mut vertices = (0..n)
        .map(|i| edges[prev[i]].meet(&edges[i]))
        .collect::<Option<Vec<_>>>()?;
    // For a reversed side the intersection of its two neighbours'
    // half-planes already satisfies this side, provided the new turn
    // is positive. Only those two neighbours need to be checked again.
    let mut pending: Vec<_> = (0..n).collect();
    let mut remaining = n;
    while let Some(i) = pending.pop() {
        if next[i] == i {
            continue;
        }
        let (a, b) = (prev[i], next[i]);
        let dir = &edges[i].direction;
        let axis = usize::from(dir[0].value().abs() < dir[1].value().abs());
        let span = vertices[b][axis]
            .clone()
            .plus(&vertices[i][axis], -1.)
            .value()
            * dir[axis].value().signum();
        if !span.is_finite() {
            return None;
        }
        if span <= 0. {
            if remaining == 3 {
                return None;
            }
            vertices[b] = edges[a].meet(&edges[b])?;
            next[i] = i;
            next[a] = b;
            prev[b] = a;
            remaining -= 1;
            pending.extend([a, b]);
        }
    }
    let mut out = Polyline::new_closed();
    for (i, v) in vertices.into_iter().enumerate() {
        if next[i] != i {
            out.add(v[0].value(), v[1].value(), 0.);
        }
    }
    (stable_area(&out) > 0.).then_some(out)
}

// A capsule is the closed r-neighborhood of a nonzero segment. Its
// inward parallels have exactly the same spine until the inradius,
// at which the regularized interior vanishes. In a band between two
// such boundaries, erosion decreases the outer radius and increases
// the inner one. This identity is independent of the nesting depth.
mod capsule {
    use super::*;

    type XY = [f64; 2];
    struct Capsule {
        spine: [XY; 2],
        normal: XY,
        radius: f64,
        hole: bool,
    }

    // Decline the shortcut unless each construction is exact on the
    // binary grid. The general clipper remains available otherwise.
    // Components above 2^-400 have no product bits below 2^-904.
    // This is only an arithmetic filter, never a geometric tolerance.
    fn safe(x: f64) -> bool {
        x == 0. || x.abs() >= 2.0_f64.powi(-400)
    }

    fn add(a: XY, b: XY) -> Option<XY> {
        let (p, e) = checked_translation(a[0], a[1], b[0], b[1]);
        (e == [0.; 2] && p.into_iter().all(safe)).then_some(p)
    }
    fn neg(a: XY) -> XY {
        [-a[0], -a[1]]
    }
    fn cross(a: XY, b: XY) -> f64 {
        difference(a[0], 0.)
            .product(&difference(b[1], 0.))
            .plus(&difference(a[1], 0.).product(&difference(b[0], 0.)), -1.)
            .value()
    }
    fn norm_is(v: XY, radius: f64) -> bool {
        let r = difference(radius, 0.);
        Expansion::norm2(&v.map(|x| difference(x, 0.)))
            .plus(&r.product(&r), -1.)
            .value()
            == 0.
    }

    fn read(p: &Polyline) -> Option<Capsule> {
        if p.vertex_count() != 4 {
            return None;
        }
        let first = usize::from(p.at(0).bulge != 0.);
        let [a, b, c, d] = [0, 1, 2, 3].map(|i| p.at((first + i) % 4));
        if a.bulge != 0. || c.bulge != 0. || b.bulge.abs() != 1. || d.bulge != b.bulge {
            return None;
        }
        let [a, b, c, d] = [a, b, c, d].map(|v| [v.x, v.y]);
        let m = add(a, d)?.map(|x| x / 2.);
        let n = add(b, c)?.map(|x| x / 2.);
        let normal = add(a, neg(m))?;
        let axis = add(n, neg(m))?;
        // Both diameters agree, and both lines are tangent to both
        // caps. The signed turn also excludes inward-facing half arcs.
        if normal != add(b, neg(n))?
            || cross(axis, [-normal[1], normal[0]]) != 0.
            || cross(normal, axis).signum() != p.at((first + 1) % 4).bulge
            || m == n
        {
            return None;
        }
        let radius = normal[0].hypot(normal[1]);
        if radius <= 0. || !norm_is(normal, radius) {
            return None;
        }
        Some(Capsule {
            spine: [m, n],
            normal,
            radius,
            hole: p.at((first + 1) % 4).bulge < 0.,
        })
    }

    impl Capsule {
        fn shifted(&self, distance: f64) -> Option<(Polyline, bool, f64)> {
            let delta = if self.hole { -distance } else { distance };
            let r = add([self.radius, 0.], [delta, 0.])?[0];
            let v = self.normal.map(|x| (x / self.radius) * r);
            if r <= 0. || !v.into_iter().all(safe) || cross(v, self.normal) != 0. || !norm_is(v, r)
            {
                return None;
            }
            let [m, n] = self.spine;
            let mut p = Polyline::new_closed();
            let k = if self.hole { -1. } else { 1. };
            for ([x, y], b) in [
                (add(m, v)?, 0.),
                (add(n, v)?, k),
                (add(n, neg(v))?, 0.),
                (add(m, neg(v))?, k),
            ] {
                p.add(x, y, b);
            }
            Some((p, self.hole, 0.))
        }
    }

    pub(super) fn matches(p: &Polyline) -> bool {
        read(p).is_some()
    }

    pub(super) fn offset(input: &[Polyline], distance: f64) -> Option<Rings> {
        match input {
            [p] => {
                let a = read(p)?;
                if a.hole {
                    return None;
                }
                if a.radius <= -distance {
                    return Some(Vec::new());
                }
                Some(vec![a.shifted(distance)?])
            }
            [p, q] if distance < 0. => {
                let (a, b) = (read(p)?, read(q)?);
                let (outer, inner) = if a.hole { (b, a) } else { (a, b) };
                if outer.hole
                    || !inner.hole
                    || outer.radius <= inner.radius
                    || (outer.spine != inner.spine
                        && outer.spine != [inner.spine[1], inner.spine[0]])
                {
                    return None;
                }
                if difference(outer.radius, inner.radius)
                    .plus(&difference(distance, -distance), 1.)
                    .value()
                    <= 0.
                {
                    return Some(Vec::new());
                }
                Some(vec![outer.shifted(distance)?, inner.shifted(distance)?])
            }
            _ => None,
        }
    }

    #[test]
    fn exact_capsules_do_not_absorb_almost_parallel_or_almost_circular_edges() {
        let shape = |x, r: f64, k| {
            let mut p = Polyline::new_closed();
            p.add(-2., -r, 0.);
            p.add(2., -r, k);
            p.add(x, r, 0.);
            p.add(-2., r, k);
            p
        };
        assert!(matches(&shape(2., 4., 1.)));
        assert!(!matches(&shape(2.0_f64.next_up(), 4., 1.)));
        assert!(!matches(&shape(2., 4., 1.0_f64.next_down())));
        assert!(!matches(&shape(2., 4., -1.)));
        let outside = shape(2., 4., 1.);
        let mut inside = shape(2., 2., 1.);
        inside.invert_direction_mut();
        let band = [outside, inside];
        assert!(offset(&band, -1.).unwrap().is_empty());
        assert_eq!(offset(&band, -1. + 2.0_f64.powi(-30)).unwrap().len(), 2);
        let mut other = Polyline::new_closed();
        other.add(-1., 2., 0.);
        other.add(1., 2., -1.);
        other.add(1., -2., 0.);
        other.add(-1., -2., -1.);
        assert!(offset(&[shape(2., 4., 1.), other], -1.).is_none());
    }
}

pub(super) fn capsule_face(p: &Polyline) -> bool {
    capsule::matches(p)
}

fn simple(
    input: &[Polyline],
    distance: f64,
    eps: f64,
    level: &mut u8,
    origin: [f64; 2],
) -> Result<Rings, String> {
    if let Some(result) = freeform::pair(input, distance, eps, origin, level) {
        return result;
    }
    if distance < 0. && input.len() >= 2 {
        if let Some(band) =
            arc_chain::junction::band(input, -distance, eps, origin, level, |level| {
                simple_other(input, distance, eps, level, origin)
            })
        {
            let rings = band?;
            verify(input, &rings, distance, eps)?;
            return Ok(rings);
        }
    }
    simple_other(input, distance, eps, level, origin)
}

fn simple_other(
    input: &[Polyline],
    distance: f64,
    eps: f64,
    level: &mut u8,
    origin: [f64; 2],
) -> Result<Rings, String> {
    if let Some(result) = freeform::priority(input, -distance, eps, origin, level) {
        return result;
    }
    let baseline = simple_raw(input, distance, eps, level, origin, false);
    // Only retry failed side contacts. Leave every successful construction
    // untouched, including its precision accounting and choice of frame.
    if baseline.is_err() && (2..=3).contains(&input.len()) {
        let mut retry_level = *level;
        if let Ok(rings) = simple_raw(input, distance, eps, &mut retry_level, origin, true) {
            *level = retry_level;
            return Ok(rings);
        }
    }
    freeform::recover(input, -distance, eps, origin, level, baseline)
}

fn simple_raw(
    input: &[Polyline],
    distance: f64,
    eps: f64,
    level: &mut u8,
    origin: [f64; 2],
    keep_frame: bool,
) -> Result<Rings, String> {
    let child = |p: &[Polyline], d: f64, level: &mut u8| {
        if keep_frame && d > 0. {
            // A separately centred front could need a rounded translation
            // before union. Rebuild it directly in the checked common frame.
            // A recursive call handles strictly fewer input contours.
            simple_raw(p, d, eps, level, origin, true)
        } else {
            simple(p, d, eps, level, origin)
        }
    };
    if let Some(rings) = super::offset_side::erode(input, distance, level, keep_frame, child) {
        verify(input, &rings, distance, eps)?;
        return Ok(rings);
    }
    if let Some(result) =
        super::offset_side::expand(input, distance, eps, level, keep_frame, |p, level| {
            child(p, distance, level)
        })
    {
        let output = result?;
        verify(input, &output, distance, eps)?;
        return Ok(output);
    }
    if keep_frame && input.len() > 1 {
        return Err("No independently verified pair of expanding fronts".into());
    }
    if let Some(result) = super::offset_rect::erode(input, -distance, level) {
        let rings = result?;
        verify(input, &rings, distance, eps)?;
        return Ok(rings);
    }
    if let Some(result) = capsule::offset(input, distance) {
        verify(input, &result, distance, eps)?;
        *level = (*level).max(3);
        return Ok(result);
    }
    if distance < 0. && input.len() == 1 {
        if let Some(result) = caps::erode(&input[0], -distance) {
            let rings = result?;
            *level = (*level).max(4);
            verify(input, &rings, distance, eps)?;
            return Ok(rings);
        }
        if let Some(result) = throat::erode(&input[0], -distance, eps, origin) {
            let rings = result?;
            *level = (*level).max(3);
            verify(input, &rings, distance, eps)?;
            return Ok(rings);
        }
    }
    let mut surviving_inset = false;
    if distance < 0. && input.len() == 1 {
        if let Some(rings) = arc_chain::erode(&input[0], -distance, eps, origin, level) {
            *level = (*level).max(3);
            if verify(input, &rings, distance, eps).is_ok() {
                return Ok(rings);
            }
            surviving_inset = true;
        }
    }
    if distance < 0. && input.len() == 1 && polygon_face(&input[0]) {
        if let Some(inset) = convex_inset(&input[0], -distance, level) {
            let rings = vec![(inset, false, 0.)];
            if verify(input, &rings, distance, eps).is_ok() {
                return Ok(rings);
            }
            // Never let the fallback silently erase a positive candidate
            // just because its rounded corners failed the distance checks.
            surviving_inset = true;
        }
    }
    if distance < 0. && input.len() == 1 && collapsed_strip(&input[0], -distance) {
        *level = (*level).max(3);
        return Ok(Vec::new());
    }
    if distance < 0. && input.len() == 1 && pocket::inward_ccw(&input[0]) {
        let cap = pocket::cap_survives(&input[0], -distance, eps).transpose()?;
        if cap == Some(false) || pocket::collapsed_bounds(&input[0], -distance) {
            *level = (*level).max(3);
            return Ok(Vec::new());
        }
        surviving_inset |= cap == Some(true);
    }
    // A shallow arc is never a line. Recheck extinction on the actual
    // face after decomposition, including holes of the eroded complement.
    let shallow = input.iter().any(has_shallow_arc);
    if shallow && distance < 0. && has_shallow_arc(&input[0]) && stable_area(&input[0]) > 0. {
        let rows: Vec<_> = input[0]
            .iter_vertexes()
            .map(|v| [v.x, v.y, v.bulge])
            .collect();
        if vanishing_arcs(&rows, distance) {
            *level = (*level).max(3);
            return Ok(Vec::new());
        }
    }
    if distance < 0. && input.len() == 1 {
        if let Some(cap) = pocket::parallel_sides(&input[0], -distance, origin, None) {
            let rings = cap?;
            verify(input, &rings, distance, eps)?;
            *level = (*level).max(3);
            return Ok(rings);
        }
        if let Some(cut) = circular_cut::erode(&input[0], -distance, origin) {
            let rings = cut?;
            verify(input, &rings, distance, eps)?;
            *level = (*level).max(4);
            return Ok(rings);
        }
        if let Some(inset) = pocket::inset(&input[0], -distance, eps) {
            let rings = vec![(inset, false, 0.)];
            if verify(input, &rings, distance, eps).is_ok()
                && !arrangement::self_crossing(&rings[0].0, level)?
            {
                *level = (*level).max(3);
                return Ok(rings);
            }
            surviving_inset = true;
        }
    }
    if shallow {
        return Err("Cannot resolve a shrinking shallow-arc boundary".into());
    }
    if distance < 0. {
        if let Some(corners) = pocket::frame(input, -distance) {
            let rings = corners?;
            verify(input, &rings, distance, eps)?;
            *level = (*level).max(3);
            return Ok(rings);
        }
    }
    if let Some(output) = disks::continue_pairs(input, distance, eps) {
        if verify(input, &output, distance, eps).is_ok() {
            *level = (*level).max(4);
            return Ok(output);
        }
    }
    let plan = disks::offset_plan(input, distance, eps).transpose()?;
    if !plan.as_ref().is_some_and(|p| p.boundary.is_some()) {
        if let Some(output) = circular_regions(input, distance, eps, level)? {
            verify(input, &output, distance, eps)?;
            return Ok(output);
        }
    }
    let topology = plan.as_ref().map(|p| p.counts);
    // Resolve the fronts more tightly than the public writeback bound.
    // This is a construction tolerance only. Caller-level distance and
    // writeback checks remain in force, including the minimum edge length.
    let pocket = topology
        .is_some_and(|(outer, holes)| (distance < 0. && outer > 1) || (distance > 0. && holes > 0));
    let clearance = offset_witness::residual(input, distance, level);
    let feature = clearance.or_else(|| pocket::frame_gap(input, distance, eps));
    let clip_eps = if pocket || feature.is_some() || narrow_strip(input, distance, eps) {
        *level = (*level).max(3);
        // Leave room for clipping close to the medial axis. A smaller
        // construction budget also lets feature_scale lift short residual
        // chords above the kernel's absolute thresholds. Never ask for
        // sub-ulp accuracy relative to the offset itself.
        let resolution = feature.map_or(eps, |gap| {
            (gap / 512.).max(64. * f64::EPSILON * distance.abs())
        });
        eps.min(1e-9).min(resolution)
    } else {
        eps
    };
    let (clip_eps, uncertain) = throat::clip(input, distance, clip_eps);
    let factor = feature_scale(input, distance, clip_eps, feature.unwrap_or(distance.abs()));
    let local_orientation = pocket || feature.is_some();
    let mut output = if let Some(boundary) = plan.and_then(|p| p.boundary) {
        *level = (*level).max(4);
        boundary
    } else if factor == 1.0 {
        offset_regions(
            input,
            distance,
            clip_eps,
            local_orientation,
            keep_frame,
            level,
        )?
    } else {
        let mut normalized = input.to_vec();
        for ring in &mut normalized {
            rescale(ring, factor)?;
        }
        let mut rings = offset_regions(
            &normalized,
            distance * factor,
            clip_eps * factor,
            local_orientation,
            keep_frame,
            level,
        )?;
        for (ring, _, used) in &mut rings {
            rescale(ring, 1.0 / factor)?;
            if (*used / factor) * factor != *used {
                return Err("Offset scale cannot preserve translation budget".into());
            }
            *used /= factor;
        }
        rings
    };
    super::offset_depth::remove_seams(input, distance, &mut output, level)?;
    if distance < 0. {
        pocket::join_diameter(input, -distance, eps, &mut output);
    }
    if let Some(counts) = topology {
        *level = (*level).max(3);
        let holes = output.iter().filter(|(_, hole, _)| *hole).count();
        if (output.len() - holes, holes) != counts {
            return Err("Offset result lost a circular front or enclosed pocket".into());
        }
    }
    throat::check(&output, &uncertain, eps)?;
    check_survivors(input, &output, distance)?;
    if output.is_empty()
        && (surviving_inset
            || clearance.is_some()
            || offset_witness::probe(input, distance, eps, level).is_some())
    {
        return Err("Offset result lost a surviving island".into());
    }
    verify(input, &output, distance, eps)?;
    Ok(output)
}

// Opposing straight segments can leave a very narrow strip after a
// split. A tolerance-sized join can replace one whole side by a diagonal.
// Use the support gap only to tighten construction, never to merge edges.
fn narrow_strip(input: &[Polyline], distance: f64, eps: f64) -> bool {
    let mut supports = Vec::new();
    let anchor = input[0].at(0);
    for (a, b) in input.iter().flat_map(|p| p.iter_segments()) {
        if a.bulge != 0. {
            continue;
        }
        let (dx, dy) = (b.x - a.x, b.y - a.y);
        let length = dx.hypot(dy);
        let (nx, ny) = (dy / length, -dx / length);
        // Choose the same orientation on opposite sides. Around the
        // diagonals either axis is well conditioned, so index both.
        let h = (a.x - anchor.x) * nx + (a.y - anchor.y) * ny;
        for (axis, component) in [nx, ny].into_iter().enumerate() {
            if component.abs() >= 0.5 {
                supports.push((axis, h * component.signum()));
            }
        }
    }
    supports.sort_unstable_by(|a, b| a.0.cmp(&b.0).then(a.1.total_cmp(&b.1)));
    let mut lo = 0;
    for (hi, &(axis, h)) in supports.iter().enumerate() {
        while lo < hi
            && (axis != supports[lo].0 || h - supports[lo].1 > 2. * distance.abs() + 8. * eps)
        {
            lo += 1;
        }
        if h - supports[lo].1 > 2. * distance.abs() {
            return true;
        }
    }
    false
}

// A chain of outward circular segments over a thin polygonal strip.
// The base is straight, possibly subdivided. Other edges advance along the
// parallel arc chords and every vertex is within d of the base line.
// Thus each center of a surviving erosion disk is above a chord, in
// one cap. Its radial projection lies on that finite arc, so it must
// be in the concentric disk of radius R-d. Conversely, in chord
// coordinates the center satisfies x² <= (R-d)² - K² <= (h-d)²
// (half-chord h, center depth K). Its entire d-disk stays between the
// endpoints and need clear only this arc and the base. In particular
// neighboring caps can survive or disappear independently.
mod caps {
    use super::*;

    pub(super) fn erode(p: &Polyline, d: f64) -> Option<Result<Rings, String>> {
        let bounded = |v: f64| v == 0. || v.abs() >= 2.0_f64.powi(-180);
        if !bounded(d)
            || !p.iter_vertexes().all(|v| {
                (0.0..=1.).contains(&v.bulge) && bounded(v.x) && bounded(v.y) && bounded(v.bulge)
            })
        {
            return None;
        }
        let start = p.iter_vertexes().position(|a| a.bulge > 0.)?;
        let n = p.vertex_count();
        let vertex = |i| p.at(i % n);
        let axis = vector(vertex(start), vertex(start + 1));
        // Begin on a forward edge, so even a base passing through the
        // input seam forms one consecutive run. Never bridge a bend.
        let mut back: Option<(usize, usize)> = None;
        for i in start..start + n {
            let (a, b) = (vertex(i), vertex(i + 1));
            let side = vector(a, b);
            if dot(&axis, &side).value() < 0. {
                if a.bulge != 0. {
                    return None;
                }
                let first = match back {
                    None => i,
                    Some((first, last))
                        if last == i && cross(&vector(vertex(first), a), &side).value() == 0. =>
                    {
                        first
                    }
                    _ => return None,
                };
                back = Some((first, i + 1));
            } else if a.bulge != 0. && cross(&axis, &side).value() != 0. {
                return None;
            }
        }
        let (first, last) = back?;
        let anchor = vertex(first);
        let line = vector(anchor, vertex(last));
        let length2 = Expansion::norm2(&line);
        let delta = difference(d, 0.);
        let bound = length2.product(&delta.product(&delta));
        let height = |a| cross(&line, &vector(anchor, a));
        for v in p.iter_vertexes() {
            let h = height(v);
            if h.value() < 0. || h.product(&h).plus(&bound, -1.).value() > 0. {
                return None;
            }
        }
        let (length, error) = disks::bracket_radius(&length2)?;
        let tangent = line.each_ref().map(|x| x.value() / length.value());
        let mut rings = Vec::new();
        for (a, b) in p.iter_segments().filter(|(a, _)| a.bulge != 0.) {
            let chord = vector(a, b);
            let k = difference(a.bulge, 0.);
            let k2 = k.product(&k);
            let four_k = difference(4. * a.bulge, 0.);
            let cosine = difference(1., 0.).plus(&k2, -1.);
            let tilt = cross(&line, &chord).product(&cosine);
            let along = dot(&line, &chord);
            // The base normal must meet the swept arc, not the opposite
            // side of its support circle. The complementary circular
            // segment is then no farther from the line than its endpoints.
            if tilt
                .clone()
                .plus(&along.product(&difference(2. * a.bulge, 0.)), 1.)
                .value()
                > 0.
                || tilt
                    .clone()
                    .plus(&along.product(&difference(2. * a.bulge, 0.)), -1.)
                    .value()
                    < 0.
            {
                return None;
            }
            let width2 = Expansion::norm2(&chord);
            let (width, err) = disks::bracket_radius(&width2)?;
            let sum = height(a).plus(&height(b), 1.);
            let mid = sum.product(&difference(2. * a.bulge, 0.));
            let center = mid.plus(&along.product(&cosine), 1.);
            // Scale the gap by 4k times the base length. The circle
            // center term is exact. Enclose both square roots before
            // deciding whether the shifted line cuts a positive cap.
            let radial = |step: f64| {
                let mut w = width.clone();
                w.add(step);
                w.product(&difference(1., 0.).plus(&k2, 1.))
            };
            let gap = |dir: f64| {
                let h = radial(dir * err).plus(&four_k.product(&difference(2. * d, 0.)), -1.);
                let mut l = length.clone();
                l.add(dir * h.value().signum() * error);
                center.clone().plus(&h.product(&l), 1.).value()
            };
            let divisor = 4. * a.bulge * length.value();
            let rise = if sum.value() == 0. {
                // Both endpoints lie on the base. Rationalize
                // k*|chord|/2 - 2d before comparing at extinction.
                let limit = difference(4. * d, 0.);
                let excess = k2
                    .product(&width2)
                    .plus(&limit.product(&limit), -1.)
                    .value();
                if excess <= 0. {
                    continue;
                }
                0.5 * excess / (a.bulge * width.value() + 4. * d)
            } else {
                if gap(1.) <= 0. {
                    continue;
                }
                if gap(-1.) <= 0. {
                    return Some(Err("Cannot resolve a circular cap at extinction".into()));
                }
                gap(0.) / divisor
            };
            let other = radial(0.).product(&length).plus(&center, -1.).value() / divisor;
            let half = (rise * other).sqrt();
            let bulge = (rise / other).sqrt();
            // Project from the local chord midpoint, avoiding a trip
            // through the potentially remote center of a shallow arc.
            let normal = d - sum.value() / (2. * length.value());
            let shift = -tilt.value() / divisor;
            let point = |x: f64| {
                let u = shift + x;
                // The midpoint may lie halfway between two grid points
                // even when both clipped endpoints are representable.
                let coordinate = |a, b, dx, dy| {
                    let mut q = difference(0.5 * a, -0.5 * b);
                    q.add(dx);
                    q.add(dy);
                    q.value()
                };
                [
                    coordinate(a.x, b.x, tangent[0] * u, -tangent[1] * normal),
                    coordinate(a.y, b.y, tangent[1] * u, tangent[0] * normal),
                ]
            };
            let (start, end) = (point(half), point(-half));
            if start == end || !(bulge > 0. && bulge <= 1.) {
                return Some(Err("World writeback collapsed a boundary edge".into()));
            }
            let mut ring = Polyline::new_closed();
            ring.add(start[0], start[1], bulge);
            ring.add(end[0], end[1], 0.);
            rings.push((ring, false, 0.));
        }
        Some(Ok(rings))
    }
}

// A single concave minor arc can cut a convex polygon into several
// pieces. Erosion commutes with intersection: shift the polygon's
// half-planes inward and remove the expanded support disk. A previous
// writeback can leave a tiny angle between the arc chord and the wall,
// so use their actual supports throughout, without aligning either one.
mod circular_cut {
    use super::*;
    use std::cmp::Ordering;

    // Exact dyadic center and a certified absolute error. Only the
    // square roots of the original squared lengths introduce intervals.
    struct Bound {
        mid: Expansion,
        err: Expansion,
    }

    impl Bound {
        fn length(square: &Expansion) -> Option<Self> {
            let (mid, error) = disks::bracket_radius(square)?;
            Some(Self {
                mid,
                err: difference(error, 0.),
            })
        }
        fn scale(&self, x: &Expansion) -> Self {
            Self {
                mid: self.mid.product(x),
                err: abs(self.err.product(x)),
            }
        }
        fn combine(self, other: &Self, sign: f64) -> Self {
            Self {
                mid: self.mid.plus(&other.mid, sign),
                err: self.err.plus(&other.err, 1.),
            }
        }
        fn square(&self) -> Self {
            let error = abs(self.mid.product(&self.err));
            Self {
                mid: self.mid.product(&self.mid),
                err: error
                    .clone()
                    .plus(&error, 1.)
                    .plus(&self.err.product(&self.err), 1.),
            }
        }
        fn sign(&self) -> Option<Ordering> {
            let value = self.mid.value();
            if self.err.value() != 0. && abs(self.mid.clone()).plus(&self.err, -1.).value() <= 0. {
                return None;
            }
            value.partial_cmp(&0.)
        }
    }

    fn abs(x: Expansion) -> Expansion {
        if x.value() < 0. {
            Expansion::default().plus(&x, -1.)
        } else {
            x
        }
    }

    // Coordinates here are T = 4k*(point - center). In this frame
    // a shifted edge is cross(v,T)=height and the disk is centered
    // at zero. Homogeneous coordinates keep division out of decisions.
    struct Side {
        v: ExactVector,
        height: Bound,
    }

    struct Corner {
        num: [Bound; 2],
        den: Expansion,
        outside: bool,
    }

    impl Corner {
        fn along(&self, v: &ExactVector) -> Bound {
            self.num[0]
                .scale(&v[0])
                .combine(&self.num[1].scale(&v[1]), 1.)
        }
        fn point(&self) -> ExactVector {
            self.num.each_ref().map(|t| t.mid.refined_div(&self.den))
        }
    }

    impl Side {
        fn meet(&self, next: &Self, radius: &Bound) -> Option<Corner> {
            let den = cross(&self.v, &next.v);
            if den.value() <= 0. {
                return None;
            }
            let num: [Bound; 2] = std::array::from_fn(|i| {
                self.height
                    .scale(&next.v[i])
                    .combine(&next.height.scale(&self.v[i]), -1.)
            });
            let power = num[0]
                .square()
                .combine(&num[1].square(), 1.)
                .combine(&radius.scale(&den).square(), -1.);
            Some(Corner {
                num,
                den,
                outside: power.sign()? == Ordering::Greater,
            })
        }

        // The two roots are ordered along the actual finite edge.
        // At a tangent the roots coincide, leaving two touching faces.
        fn intersections(&self, radius: &Bound) -> Result<Option<[ExactVector; 2]>, String> {
            let n = Expansion::norm2(&self.v);
            let disc = radius
                .square()
                .scale(&n)
                .combine(&self.height.square(), -1.);
            let root = match disc.sign() {
                Some(Ordering::Less) => return Ok(None),
                Some(Ordering::Equal) => Expansion::default(),
                Some(Ordering::Greater) => disc.mid.refined_sqrt(),
                None => return Err("Cannot resolve the shifted wall and circular front".into()),
            };
            let [x, y] = &self.v;
            Ok(Some([-1., 1.].map(|s| {
                [
                    Expansion::default()
                        .plus(&x.product(&root), s)
                        .plus(&y.product(&self.height.mid), -1.)
                        .refined_div(&n),
                    x.product(&self.height.mid)
                        .plus(&y.product(&root), s)
                        .refined_div(&n),
                ]
            })))
        }
    }

    struct Disk {
        center: ExactVector,
        scale: Expansion,
        radius: Bound,
    }

    impl Disk {
        fn world(&self, t: &ExactVector) -> [f64; 2] {
            std::array::from_fn(|i| {
                self.center[i]
                    .clone()
                    .plus(&t[i], 1.)
                    .refined_div(&self.scale)
                    .value()
            })
        }

        // Every exterior run ends on the upper half of the circle in
        // chord coordinates. Its closing arc is clockwise and minor.
        fn close(
            &self,
            run: &[ExactVector],
            walls: &[usize],
            origin: [f64; 2],
        ) -> Result<(Polyline, bool, f64), String> {
            let last = run.len() - 1;
            let chord = std::array::from_fn(|i| run[0][i].clone().plus(&run[last][i], -1.));
            let sum = std::array::from_fn(|i| run[0][i].clone().plus(&run[last][i], 1.));
            let k = Expansion::norm2(&chord).value().sqrt()
                / (2. * self.radius.mid.value() + Expansion::norm2(&sum).value().sqrt());
            if !(k > 0. && k <= 1.) {
                return Err("Invalid circular cut at writeback".into());
            }
            let mut p = Polyline::new_closed();
            for (i, t) in run.iter().enumerate() {
                let [x, y] = self.world(t);
                p.add(x, y, if i == last { -k } else { 0. });
            }
            let cost = pocket::preserve_opening(&mut p, origin, walls, last)?;
            Ok((p, false, cost))
        }

        fn clip(
            &self,
            sides: &[Side],
            corners: &[Corner],
            origin: [f64; 2],
        ) -> Result<Rings, String> {
            let mut output = vec![];
            let mut run = vec![];
            let mut walls = vec![];
            // Both ends of the shifted chord are in the disk. Start
            // immediately beyond that edge so a run never wraps.
            for i in 1..sides.len() {
                let edge = &sides[i];
                let a = &corners[i];
                let b = &corners[(i + 1) % sides.len()];
                if !a.outside && !b.outside {
                    continue;
                }
                let cuts = if a.outside && b.outside {
                    let before = a.along(&edge.v).sign();
                    let after = b.along(&edge.v).sign();
                    if before == Some(Ordering::Greater) || after == Some(Ordering::Less) {
                        None
                    } else {
                        let hits = edge.intersections(&self.radius)?;
                        if hits.is_some() && (before.is_none() || after.is_none()) {
                            return Err("Cannot place a cut on the finite wall".into());
                        }
                        if hits.is_none() && edge.height.mid.value() < 0. {
                            walls.push(run.len() - 1);
                        }
                        hits
                    }
                } else {
                    Some(
                        edge.intersections(&self.radius)?
                            .ok_or("Missing circular cut on an offset edge")?,
                    )
                };
                if let Some([enter, exit]) = cuts {
                    if a.outside {
                        run.push(enter);
                        output.push(self.close(&run, &walls, origin)?);
                        run.clear();
                        walls.clear();
                    }
                    if b.outside {
                        run.push(exit);
                    }
                }
                if b.outside {
                    run.push(b.point());
                }
            }
            Ok(output)
        }
    }

    pub(super) fn erode(p: &Polyline, d: f64, origin: [f64; 2]) -> Option<Result<Rings, String>> {
        let n = p.vertex_count();
        let start = p.iter_vertexes().position(|v| v.bulge < 0.)?;
        let at = |i: usize| p.at((i + start) % n);
        let a = at(0);
        let b = at(1);
        // Limit the product grid. The squared homogeneous coordinates
        // then fit in binary64's exponent range, including residuals.
        let supported = |v: f64| (v * 2.0_f64.powi(100)).fract() == 0.;
        if n < 3
            || a.bulge < -1.
            || !supported(d)
            || !supported(a.bulge)
            || (1..n).any(|i| at(i).bulge != 0.)
            || !p.iter_vertexes().all(|v| supported(v.x) && supported(v.y))
        {
            return None;
        }
        let chord = vector(a, b);
        let k = difference(-a.bulge, 0.);
        let k2 = k.product(&k);
        let factor = difference(1., 0.).plus(&k2, -1.);
        let scale = difference(-4. * a.bulge, 0.);
        let shift = scale.product(&difference(d, 0.));
        let mut radius =
            Bound::length(&Expansion::norm2(&chord))?.scale(&difference(1., 0.).plus(&k2, 1.));
        radius.mid = radius.mid.plus(&shift, 1.);
        let twice = difference(-2. * a.bulge, 0.);
        let center = [
            difference(a.x, -b.x)
                .product(&twice)
                .plus(&chord[1].product(&factor), 1.),
            difference(a.y, -b.y)
                .product(&twice)
                .plus(&chord[0].product(&factor), -1.),
        ];
        let disk = Disk {
            center,
            scale,
            radius,
        };
        let mut sides = Vec::with_capacity(n);
        for i in 0..n {
            let p = at(i);
            let v = vector(p, at(i + 1));
            let l = Bound::length(&Expansion::norm2(&v))?;
            if i >= 2 && cross(&chord, &vector(a, p)).value() <= 0. {
                return None;
            }
            if i > 0 {
                // The simple source arc must be on the polygon's inside.
                let mid = [
                    difference(a.x, p.x)
                        .plus(&difference(b.x, p.x), 1.)
                        .plus(&k.product(&chord[1]), -1.),
                    difference(a.y, p.y)
                        .plus(&difference(b.y, p.y), 1.)
                        .plus(&k.product(&chord[0]), 1.),
                ];
                if cross(&v, &mid).value() <= 0. {
                    return None;
                }
            }
            let base = [p.x, p.y].map(|x| disk.scale.product(&difference(x, 0.)));
            let mut height = l.scale(&shift);
            height.mid = height
                .mid
                .plus(&cross(&v, &base), 1.)
                .plus(&cross(&v, &disk.center), -1.);
            sides.push(Side { v, height });
        }
        let corners = (0..n)
            .map(|i| sides[(i + n - 1) % n].meet(&sides[i], &disk.radius))
            .collect::<Option<Vec<_>>>()?;
        if corners[0].outside || corners[1].outside {
            return None;
        }
        // Positive projected length on every support proves the shifted
        // polygon is still convex in the source's cyclic order.
        for (i, edge) in sides.iter().enumerate() {
            let a = &corners[i];
            let b = &corners[(i + 1) % n];
            let length = b
                .along(&edge.v)
                .scale(&a.den)
                .combine(&a.along(&edge.v).scale(&b.den), -1.);
            if length.sign()? != Ordering::Greater {
                return None;
            }
        }
        Some(disk.clip(&sides, &corners, origin))
    }
}

// Follow a simple contracting face with inward arcs and straight sides
// while its cyclic order of supports survives. A failed intersection,
// reversed side or lost vertex is not evidence of extinction.
mod pocket {
    use super::*;

    type Point = [f64; 2];
    fn dot(a: Point, b: Point) -> f64 {
        a[0] * b[0] + a[1] * b[1]
    }

    // A rounded shoelace sum alone cannot authorize extinction. A long
    // segment and a microscopic semicircle can even reverse its sign.
    // Certify CCW via an exact lower bound on twice the signed area.
    // Each minor arc segment fits in a chord-by-sagitta rectangle.
    pub(super) fn inward_ccw(p: &Polyline) -> bool {
        let supported = |x: f64| x == 0. || x.abs() >= 2.0_f64.powi(-180);
        if !p.iter_vertexes().any(|v| v.bulge < 0.)
            || !p.iter_vertexes().all(|v| {
                (-1.0..=0.).contains(&v.bulge)
                    && supported(v.x)
                    && supported(v.y)
                    && supported(v.bulge)
            })
        {
            return false;
        }
        let mut lower = Expansion::default();
        for (a, b) in p.iter_segments() {
            chord_area(&mut lower, a.x, a.y, b.x, b.y);
            if a.bulge < 0. {
                let chord2 = Expansion::norm2(&[difference(b.x, a.x), difference(b.y, a.y)]);
                lower = lower.plus(&chord2.product(&difference(a.bulge, 0.)), 1.);
            }
        }
        lower.value() > 0.
    }

    // An inward arc of a simple CCW face cannot support its convex
    // hull at an interior point: its outward normal faces the center
    // of curvature. Every support of the vertices thus bounds the face.
    // A disk center must belong to the inset box AND clear each support.
    // This catches a bridge room whose nearly parallel sides have a
    // sub-ulp taper. Never round its narrow end to a parallel strip.
    pub(super) fn collapsed_bounds(p: &Polyline, d: f64) -> bool {
        if d < 2.0_f64.powi(-180) {
            return false;
        }
        let mut lo = [f64::INFINITY; 2];
        let mut hi = [f64::NEG_INFINITY; 2];
        for v in p.iter_vertexes() {
            for (axis, x) in [v.x, v.y].into_iter().enumerate() {
                lo[axis] = lo[axis].min(x);
                hi[axis] = hi[axis].max(x);
            }
        }
        if (0..2).any(|i| {
            difference(hi[i], lo[i])
                .plus(&difference(2. * d, 0.), -1.)
                .value()
                <= 0.
        }) {
            return true;
        }
        let t = difference(d, 0.);
        let d2 = t.product(&t);
        for (a, b) in p.iter_segments().take(65536 / p.vertex_count()) {
            if a.x == b.x || a.y == b.y {
                continue;
            }
            let normal = [difference(a.y, b.y), difference(b.x, a.x)];
            let height = |x, y| {
                normal[0]
                    .product(&difference(x, a.x))
                    .plus(&normal[1].product(&difference(y, a.y)), 1.)
            };
            let far: [f64; 2] =
                std::array::from_fn(|i| if normal[i].value() > 0. { hi[i] } else { lo[i] });
            let mut reach = height(far[0], far[1]);
            for n in &normal {
                reach = reach.plus(&t.product(n), -n.value().signum());
            }
            if reach.value() > 0.
                && reach
                    .product(&reach)
                    .plus(&d2.product(&Expansion::norm2(&normal)), -1.)
                    .value()
                    > 0.
            {
                continue;
            }
            if p.iter_vertexes().all(|v| height(v.x, v.y).value() >= 0.) {
                return true;
            }
        }
        false
    }

    // In a triangle with one inward minor arc, take cross-sections
    // normal to its chord. The arc lies above its two half-chords.
    // On either side of the opposite vertex the thickness is convex,
    // hence maximal at that vertex's projection or at an endpoint.
    // Compare (cross + bulge * nearer_projection)/length with 2d
    // before rounding. Equality cannot leave a positive-area region.
    pub(super) fn cap_survives(p: &Polyline, d: f64, eps: f64) -> Option<Result<bool, String>> {
        let supported = |x: f64| x == 0. || x.abs() >= 2.0_f64.powi(-100);
        if p.vertex_count() != 3
            || !supported(d)
            || !p
                .iter_vertexes()
                .all(|v| supported(v.x) && supported(v.y) && supported(v.bulge))
        {
            return None;
        }
        let i = (0..3).find(|&i| p.at(i).bulge < 0.)?;
        let (a, b, c) = (p.at(i), p.at((i + 1) % 3), p.at((i + 2) % 3));
        if a.bulge < -1. || b.bulge != 0. || c.bulge != 0. {
            return None;
        }
        let ab = [difference(b.x, a.x), difference(b.y, a.y)];
        let ac = [difference(c.x, a.x), difference(c.y, a.y)];
        let norm = Expansion::norm2(&ab);
        let proj = ab[0].product(&ac[0]).plus(&ab[1].product(&ac[1]), 1.);
        let back = norm.clone().plus(&proj, -1.);
        if (a.x == b.x || a.y == b.y) && proj.clone().plus(&back, -1.).value() == 0. {
            // For a symmetric cap the two shifted sides meet above
            // the midpoint. With half-width w, height h and midpoint
            // thickness z, a disk fits with positive clearance iff
            // z > d (1 + sqrt(1 + (h/w)^2)). The oblique correction
            // can be much smaller than an ulp of the input coordinates.
            let (w, h) = if a.x == b.x {
                (
                    difference(0.5 * a.y.max(b.y), 0.5 * a.y.min(b.y)),
                    difference(c.x.max(a.x), c.x.min(a.x)),
                )
            } else {
                (
                    difference(0.5 * a.x.max(b.x), 0.5 * a.x.min(b.x)),
                    difference(c.y.max(a.y), c.y.min(a.y)),
                )
            };
            let z = h.clone().plus(&w.product(&difference(a.bulge, 0.)), 1.);
            let mut gap = z.clone();
            gap.add(-2. * d);
            let dh = h.product(&difference(d, 0.));
            if gap.value() <= 0.
                || z.product(&gap)
                    .product(&w.product(&w))
                    .plus(&dh.product(&dh), -1.)
                    .value()
                    <= 0.
            {
                return Some(Ok(false));
            }
            // A surviving disk center lies within w*gap/z of the
            // symmetry axis (by the two half-chords). Its total range
            // in height is at most h*gap/z. Reject a proved short
            // diameter before an unstable clip can inflate the face.
            let extent = w.clone().plus(&w, 1.).plus(&h, 1.);
            if extent
                .product(&gap)
                .plus(&z.product(&difference(eps, 0.)), -1.)
                .value()
                <= 0.
            {
                return Some(Err("World writeback collapsed a boundary edge".into()));
            }
            return Some(Ok(true));
        }
        let near = if proj.clone().plus(&back, -1.).value() <= 0. {
            proj
        } else {
            back
        };
        if near.value() < 0. {
            return None;
        }
        let cross = ab[0].product(&ac[1]).plus(&ab[1].product(&ac[0]), -1.);
        let upper = cross.plus(&near.product(&difference(a.bulge, 0.)), 1.);
        let diameter = difference(2. * d, 0.);
        (upper.value() >= 0.
            && upper
                .product(&upper)
                .plus(&diameter.product(&diameter).product(&norm), -1.)
                .value()
                <= 0.)
            .then_some(Ok(false))
    }

    // At a shared source vertex use the displacement q in units of d.
    // The expanding support circle is exactly
    // n.q + a (q.q - 1) = 1,  a = d/(2R).
    // This also represents a line (a=0). Never subtract a radius from
    // a distant circle center to recover a microscopic intersection.
    fn support(e: Edge, end: bool, d: f64) -> (Point, f64) {
        let b = e.start.bulge;
        let h = 1. + b * b;
        let s = if end { -2. * b } else { 2. * b } / h;
        let c = (1. - b * b) / h;
        (
            [s * e.ux - c * e.uy, s * e.uy + c * e.ux],
            -2. * b * d / (h * e.length),
        )
    }

    fn corner(left: Edge, right: Edge, d: f64, eps: f64) -> Option<Point> {
        let (n, a) = support(left, true, d);
        let (m, b) = support(right, false, d);
        let det = n[0] * m[1] - n[1] * m[0];
        // A reflex chord junction can be the mouth of a bridge. Its
        // opposing sides may have to cancel even when their rounded
        // endpoints leave a one-ulp gap. Only follow a reflex junction
        // across a smooth subdivision of two circular arcs.
        if left.ux * right.uy <= left.uy * right.ux
            && (left.start.bulge == 0.
                || right.start.bulge == 0.
                || det.abs() > f64::EPSILON.sqrt()
                || dot(n, m) <= 0.)
        {
            return None;
        }
        // 1 + cos(theta) loses the sign of the last surviving side of
        // a flat corner if evaluated by addition near a half turn.
        let cos = dot(n, m);
        let h = if cos < 0. {
            det * det / (1. - cos)
        } else {
            1. + cos
        };
        // A split arc can have a tiny tangent discrepancy after writeback.
        // A resolved reflex turn needs a separate join, not this corner.
        let roundoff = 32. * f64::EPSILON * (d + left.length + right.length);
        let seam = roundoff.max(eps * f64::EPSILON.sqrt()).min(eps / 64.);
        if cos < 0. && det > 0. && (a == 0. || b == 0.) {
            // On a shifted line q = normal + t*tangent. The other
            // support gives (a+b)t² + det*t = 1-cos. Its positive
            // root is well conditioned even for a nearly flat triangle.
            let t = 2. * (1. - cos) / (det + (det * det + 4. * (a + b) * (1. - cos)).sqrt());
            let (normal, along) = if a == 0. { (n, t) } else { (m, -t) };
            let x = d * (normal[0] - along * normal[1]);
            let y = d * (normal[1] + along * normal[0]);
            return Some([right.start.x + x, right.start.y + y]);
        }
        if h <= 1e-10 || (det < 0. && -det * d > seam) {
            return None;
        }
        // Solve both linear equations for q as a function of q.q-1.
        // Cancel det analytically before solving the quadratic. This
        // retains the finite root even at a common tangent (det == 0).
        let half_tan = det / h;
        let u = [n[0] - n[1] * half_tan, n[1] + n[0] * half_tan];
        let v = [(a * m[1] - b * n[1]) / h, (b * n[0] - a * m[0]) / h];
        let k = 1. + 2. * (a + b) / h;
        // k² - 4 v.v, with the common term proportional to h^-2
        // cancelled before rounding.
        let disc = 1. + 4. * (a + b + 2. * a * b) / h;
        let t = 2. * half_tan / (k + disc.sqrt());
        let q = [u[0] - t * v[0], u[1] - t * v[1]];
        for (normal, curvature) in [(n, a), (m, b)] {
            let err = dot(normal, q) - 1. + curvature * (dot(q, q) - 1.);
            if !err.is_finite() || err.abs() * d > eps / 16. {
                return None;
            }
        }
        Some([right.start.x + d * q[0], right.start.y + d * q[1]])
    }

    // Two opposing straight pieces can meet before any corner vanishes.
    // At equality, solving each tangent corner separately may leave a
    // one-ulp strip along an exactly collapsed bridge. Send this event
    // to the topology-changing offset path instead of fitting one loop.
    fn closing_bridge(edges: &[Edge], d: f64) -> bool {
        let width = difference(2. * d, 0.);
        let width2 = width.product(&width);
        let delta = |u: PlineVertex, v: PlineVertex| [difference(u.x, v.x), difference(u.y, v.y)];
        let det = |a: &[Expansion; 2], b: &[Expansion; 2]| {
            a[0].product(&b[1]).plus(&a[1].product(&b[0]), -1.)
        };
        let proj = |a: &[Expansion; 2], b: &[Expansion; 2]| {
            a[0].product(&b[0]).plus(&a[1].product(&b[1]), 1.).value()
        };
        for (i, a) in edges.iter().enumerate() {
            if a.start.bulge != 0. {
                continue;
            }
            let line = delta(a.end, a.start);
            for b in &edges[i + 1..] {
                if b.start.bulge != 0. || a.ux * b.ux + a.uy * b.uy >= 0. {
                    continue;
                }
                if det(&line, &delta(b.end, b.start)).value() != 0. {
                    continue;
                }
                let q = delta(b.start, a.start);
                let h = det(&line, &q);
                if h.value() > 0.
                    && proj(&line, &q) > 0.
                    && proj(&line, &delta(b.end, a.end)) < 0.
                    && h.product(&h)
                        .plus(&width2.product(&Expansion::norm2(&line)), -1.)
                        .value()
                        <= 0.
                {
                    return true;
                }
            }
        }
        false
    }

    pub(super) fn inset(p: &Polyline, d: f64, eps: f64) -> Option<Polyline> {
        let n = p.vertex_count();
        if !(3..=64).contains(&n)
            || !p.iter_vertexes().any(|v| v.bulge < 0.)
            || !p.iter_vertexes().all(|v| v.bulge > -0.5 && v.bulge <= 0.)
            || stable_area(p) <= 0.
        {
            return None;
        }
        let edges: Vec<_> = p
            .iter_segments()
            .map(Edge::new)
            .collect::<Result<_, _>>()
            .ok()?;
        if closing_bridge(&edges, d) {
            return None;
        }
        all_sides(&edges, d, eps).or_else(|| last_arc(&edges, d, eps))
    }

    fn all_sides(edges: &[Edge], d: f64, eps: f64) -> Option<Polyline> {
        let n = edges.len();
        let points: Vec<_> = (0..n)
            .map(|i| corner(edges[(i + n - 1) % n], edges[i], d, eps))
            .collect::<Option<_>>()?;
        let mut out = Polyline::new_closed();
        for (i, &e) in edges.iter().enumerate() {
            let [x, y] = points[i];
            let [u, v] = points[(i + 1) % n];
            // The arc endpoints must project onto the finite input arc
            // in forward order. Its projected half-width grows by d/R.
            let (_, a) = support(e, false, d);
            let tangent = [e.ux, e.uy];
            let start = dot([x - e.start.x, y - e.start.y], tangent);
            let end = dot([u - e.end.x, v - e.end.y], tangent);
            let slack = a * e.length + eps / 16.;
            if start < -slack || end > slack || dot([u - x, v - y], tangent) <= 0. {
                return None;
            }
            let b = e.start.bulge;
            let sine = (-2. * b * (u - x).hypot(v - y)) / ((1. + b * b) * e.length - 4. * b * d);
            if !(0.0..1.0).contains(&sine) {
                return None;
            }
            let bulge = -sine / (1. + ((1. - sine) * (1. + sine)).sqrt());
            out.add(x, y, bulge);
        }
        (stable_area(&out) > 0.).then_some(out)
    }

    // A circular front may have been split at a diameter endpoint. After
    // another erosion the seam need no longer lie between the two feet.
    // Intersect each ORIGINAL finite support with both shifted sides,
    // without averaging the two radii or extending either past the seam.
    fn last_arc(edges: &[Edge], d: f64, eps: f64) -> Option<Polyline> {
        let n = edges.len();
        if n < 4 || edges.iter().filter(|e| e.start.bulge == 0.).count() != 2 {
            return None;
        }
        let i =
            (0..n).find(|&i| edges[i].start.bulge == 0. && edges[(i + 1) % n].start.bulge == 0.)?;
        let (l, r) = (edges[i], edges[(i + 1) % n]);
        let rays = [[r.ux, r.uy], [-l.ux, -l.uy]];
        let tip = corner(l, r, d, eps)?;
        // A monotone front cuts each side only once. On a minor arc
        // the normal stays in the cone of its endpoint normals.
        let arcs = || edges.iter().copied().filter(|e| e.start.bulge < 0.);
        for edge in arcs() {
            for end in [false, true] {
                let normal = support(edge, end, d).0;
                if rays.iter().any(|&ray| dot(normal, ray) >= -1e-10) {
                    return None;
                }
            }
        }
        for edge in arcs() {
            let (normal, a) = support(edge, false, 1.);
            let delta = [tip[0] - edge.start.x, tip[1] - edge.start.y];
            let power = dot(normal, delta) + a * (dot(delta, delta) - d * d) - d;
            if power <= 0. {
                continue;
            }
            let foot = |ray| {
                let g = -dot(normal, ray) - 2. * a * dot(delta, ray);
                let disc = g * g - 4. * a * power;
                if g <= 0. || disc <= 0. {
                    return None;
                }
                let t = 2. * power / (g + disc.sqrt());
                let q = [delta[0] + ray[0] * t, delta[1] + ray[1] * t];
                let along = dot(q, [edge.ux, edge.uy]);
                let extra = a * d * edge.length;
                if along < -extra || along > edge.length + extra {
                    return None;
                }
                Some([tip[0] + ray[0] * t, tip[1] + ray[1] * t])
            };
            if let (Some(p), Some(q)) = (foot(rays[0]), foot(rays[1])) {
                return corner_ring(&[tip], p, q, a / (1. + 2. * a * d));
            }
        }
        None
    }

    fn corner_ring(tips: &[Point], p: Point, q: Point, inverse_diameter: f64) -> Option<Polyline> {
        let sine = (q[0] - p[0]).hypot(q[1] - p[1]) * inverse_diameter;
        if !(0.0..1.0).contains(&sine) {
            return None;
        }
        let b = -sine / (1. + ((1. - sine) * (1. + sine)).sqrt());
        let mut out = Polyline::new_closed();
        for &[x, y] in tips {
            out.add(x, y, 0.);
        }
        out.add(p[0], p[1], b);
        out.add(q[0], q[1], 0.);
        (stable_area(&out) > 0.).then_some(out)
    }

    // Compare the distance from the supporting circle center to the
    // opposite straight line with the radius. Clear the common
    // denominator 4k*|line| before squaring.
    fn open_channel(p: &Polyline, origin: Point, wall: usize, arc: usize) -> bool {
        let [c, e, a, b] = [wall, wall + 1, arc, (arc + 1) % p.vertex_count()].map(|i| {
            let v = p.at(i);
            PlineVertex::new(v.x + origin[0], v.y + origin[1], v.bulge)
        });
        let line = vector(c, e);
        let chord = vector(a, b);
        let sum = super::cross(&line, &vector(c, a)).plus(&super::cross(&line, &vector(c, b)), 1.);
        let k = difference(-a.bulge, 0.);
        let k2 = k.product(&k);
        let center = sum.product(&difference(-2. * a.bulge, 0.)).plus(
            &super::dot(&line, &chord).product(&difference(1., 0.).plus(&k2, -1.)),
            -1.,
        );
        let factor = difference(1., 0.).plus(&k2, 1.);
        let radius2 = Expansion::norm2(&line)
            .product(&Expansion::norm2(&chord))
            .product(&factor.product(&factor));
        center.value() > 0. && center.product(&center).plus(&radius2, -1.).value() > 0.
    }

    // For a shallow arc a single coordinate ULP can correspond to many
    // bulge ULPs. Find an interior bulge and charge its displacement to
    // the same writeback budget as the final translation.
    pub(super) fn preserve_opening(
        p: &mut Polyline,
        origin: Point,
        walls: &[usize],
        arc: usize,
    ) -> Result<f64, String> {
        let clear = |q: &Polyline| {
            walls
                .iter()
                .all(|&i| open_channel(q, [0.; 2], i, arc) && open_channel(q, origin, i, arc))
        };
        if clear(p) {
            return Ok(0.);
        }
        let v = p.at(arc);
        let end = p.at((arc + 1) % p.vertex_count());
        let mut upper = (-v.bulge).to_bits();
        let mut lower = (-0.5 * v.bulge).to_bits();
        let mut open = |bits| {
            p.set(arc, v.x, v.y, -f64::from_bits(bits));
            clear(p)
        };
        if !open(lower) {
            return Err("World writeback closed a positive channel opening".into());
        }
        while upper - lower > 1 {
            let mid = lower + (upper - lower) / 2;
            if open(mid) {
                lower = mid;
            } else {
                upper = mid;
            }
        }
        let bulge = -f64::from_bits(lower);
        p.set(arc, v.x, v.y, bulge);
        Ok((bulge - v.bulge) * (end.x - v.x).hypot(end.y - v.y))
    }

    // Rotate about the chord midpoint. If the chord length is irrational,
    // the rotated vertices alone cannot decide whether the channel is open.
    // Classify on the original supports before rounding the construction.
    fn oblique_channel(
        vertices: [PlineVertex; 4],
        d: f64,
        origin: Point,
    ) -> Option<Result<Rings, String>> {
        let [a, b, c, e] = vertices;
        let u = vector(a, b);
        let norm2 = Expansion::norm2(&u);
        let (length, error) = disks::bracket_radius(&norm2)?;
        let height = super::cross(&u, &vector(a, c));
        let flares = [super::dot(&u, &vector(e, a)), super::dot(&u, &vector(b, c))];
        if height.value() <= 0.
            || super::cross(&u, &vector(c, e)).value() != 0.
            || flares.iter().any(|s| s.value() < 0.)
        {
            return None;
        }
        let mut rounded = error != 0.;
        let mut project = |p: Expansion| {
            let q = p.refined_div(&length).value();
            rounded |= p.plus(&length.product(&difference(q, 0.)), -1.).value() != 0.;
            q
        };
        let mut local = Polyline::new_closed();
        for v in vertices {
            let r = vector(a, v);
            let s = vector(b, v);
            let twice = std::array::from_fn(|i| r[i].clone().plus(&s[i], 1.));
            let x = 0.5 * project(super::dot(&u, &twice));
            let y = 0.5 * project(super::cross(&u, &twice));
            local.add(x, y, v.bulge);
        }
        let original_gap = if rounded {
            // A = |u|*(H - k*|u|/2). Rationalize A/|u| - 2d.
            let free = height
                .clone()
                .plus(&norm2.product(&difference(0.5 * a.bulge, 0.)), 1.);
            if free.value() <= 0. {
                return None;
            }
            let twice = difference(2. * d, 0.);
            let excess = free
                .product(&free)
                .plus(&norm2.product(&twice.product(&twice)), -1.);
            let l = length.value();
            let g = excess.value() / ((free.value() + 2. * d * l) * l);
            let h = height.value() / l;
            let cut = ((-g).max(0.) * (h - l / (2. * a.bulge))).sqrt();
            // Use rounded coordinates only away from the other events:
            // both flanks straddle the axis from z=d and their two
            // top corners lie strictly beyond any circular cut.
            let margin = 128. * f64::EPSILON * (h + l + d + cut);
            if h - 2. * d <= margin
                || flares.iter().any(|f| {
                    let slope = f.value() / height.value();
                    let x = 0.5 * l - d / (slope.hypot(1.) + slope);
                    x <= margin || x + slope * (h - 2. * d) - cut <= margin * (1. + slope)
                })
            {
                return None;
            }
            Some(g)
        } else {
            None
        };
        let mid = [
            difference(0.5 * a.x, -0.5 * b.x),
            difference(0.5 * a.y, -0.5 * b.y),
        ];
        let result = parallel_sides(&local, d, [0.; 2], original_gap)?;
        Some(result.and_then(|mut rings| {
            let separated = rings.len() == 2 && rings[0].0.at(2).x < rings[1].0.at(1).x;
            for (p, _, cost) in &mut rings {
                for i in 0..p.vertex_count() {
                    let v = p.at(i);
                    let x = difference(v.x, 0.);
                    let y = difference(v.y, 0.);
                    let dx = u[0].product(&x).plus(&u[1].product(&y), -1.);
                    let dy = u[1].product(&x).plus(&u[0].product(&y), 1.);
                    p.set(
                        i,
                        mid[0].clone().plus(&dx.refined_div(&length), 1.).value(),
                        mid[1].clone().plus(&dy.refined_div(&length), 1.).value(),
                        v.bulge,
                    );
                }
                if p.vertex_count() == 4 {
                    *cost = preserve_opening(p, origin, &[0], 2)?;
                }
            }
            if separated {
                let p = rings[0].0.at(2);
                let q = rings[1].0.at(1);
                let world = |v: PlineVertex| [v.x + origin[0], v.y + origin[1]];
                if world(p) == world(q) {
                    return Err("World writeback closed a positive channel separation".into());
                }
            }
            Ok(rings)
        }))
    }

    // A frame can leave a circular front opposite a parallel straight
    // base. Its two straight flanks may flare out independently.
    // Use its actual chord and sagitta on re-entry. The opposite side
    // and arc apex each move by d, so the sign of gap decides whether
    // the next step is still connected, tangent, or strictly separated.
    pub(super) fn parallel_sides(
        p: &Polyline,
        d: f64,
        origin: Point,
        original_gap: Option<f64>,
    ) -> Option<Result<Rings, String>> {
        if p.vertex_count() != 4 {
            return None;
        }
        let i = (0..4).find(|&i| p.at(i).bulge < 0.)?;
        let [a, b, c, e] = [0, 1, 2, 3].map(|j| p.at((i + j) % 4));
        let supported = |x: f64| x == 0. || x.abs() >= 2.0_f64.powi(-100);
        if a.bulge < -1.
            || [b, c, e].iter().any(|v| v.bulge != 0.)
            || !supported(d)
            || !supported(a.bulge)
            || !p.iter_vertexes().all(|v| supported(v.x) && supported(v.y))
        {
            return None;
        }
        let vertical = a.x == b.x;
        if !vertical && a.y != b.y {
            return oblique_channel([a, b, c, e], d, origin);
        }
        let sign = if vertical {
            (b.y - a.y).signum()
        } else {
            (b.x - a.x).signum()
        };
        let local = |v: PlineVertex| {
            if vertical {
                [sign * v.y, -sign * v.x]
            } else {
                [sign * v.x, sign * v.y]
            }
        };
        let world = |x: f64, y: f64| {
            if vertical {
                [-sign * y, sign * x]
            } else {
                [sign * x, sign * y]
            }
        };
        let [x, base] = local(a);
        let [y, by] = local(b);
        let [right, h] = local(c);
        let [left, eh] = local(e);
        if by != base || eh != h || y <= x || h <= base || right < y || left > x {
            return None;
        }
        let width = difference(0.5 * y, 0.5 * x);
        let height = difference(h, base);
        let room = height.clone().plus(&difference(2. * d, 0.), -1.);
        if room.value() <= 0. {
            return Some(Ok(Vec::new()));
        }
        let k = difference(-a.bulge, 0.);
        let gap =
            original_gap.map_or_else(|| room.plus(&width.product(&k), -1.), |v| difference(v, 0.));
        // Keep k times the new diameter to avoid dividing by a small
        // bulge before comparing the side and circle intersections.
        let diameter = width
            .product(&difference(1., 0.).plus(&k.product(&k), 1.))
            .plus(&k.product(&difference(2. * d, 0.)), 1.);
        let cut2 = gap.product(&diameter.clone().plus(&gap.product(&k), 1.));
        let radius = diameter.value() / (2. * k.value());
        let top = h - d;
        let delta = difference(d, 0.);
        let span = width.clone().plus(&delta, -1.);
        if span.value() <= 0. && (left == x || right == y) {
            return (left == x && right == y).then(|| Ok(Vec::new()));
        }
        let failed = || "World writeback collapsed a boundary edge".to_string();
        let mut sides = [left, right];
        let mut ends = [x, y];
        let mut foot = [0.; 2];
        let mut survives = [false; 2];
        for (i, flare) in [difference(x, left), difference(right, y)]
            .into_iter()
            .enumerate()
        {
            // The farthest point from the expanded disk on this half
            // of the trapezoid is the shifted top corner. Enclose its
            // abscissa, multiplied by H, before testing the disk power:
            // wH + flare*(H-d) - d*sqrt(H² + flare²).
            let slope = flare.value() / height.value();
            let inset = d * slope.hypot(1.);
            let direction = if i == 0 { 1. } else { -1. };
            sides[i] += direction * (inset + slope * d);
            if flare.value() == 0. {
                let power = k.product(&span.product(&span)).plus(&cut2, 1.);
                survives[i] = power.value() > 0.;
                if !survives[i] {
                    continue;
                }
                if a.bulge > -1. {
                    let half = span.value();
                    let root = ((radius - half) * (radius + half)).sqrt();
                    foot[i] = top - power.value() / k.value() / (radius + gap.value() + root);
                    ends[i] += direction * d;
                    continue;
                }
            } else {
                let h2 = height.product(&height);
                let length2 = h2.clone().plus(&flare.product(&flare), 1.);
                let (length, error) = disks::bracket_radius(&length2)?;
                let intercept = width.product(&height).plus(&delta.product(&length), -1.);
                let uncertainty = delta.product(&difference(error, 0.));
                // Normally both flanks straddle the axis from z=d up.
                // Symmetric flanks may meet above d. After the split
                // their common vertex is inside the expanded disk, so
                // each surviving corner can still be solved from above.
                let crossed = intercept
                    .clone()
                    .plus(&delta.product(&flare), 1.)
                    .plus(&uncertainty, -1.)
                    .value()
                    <= 0.;
                let corner = intercept.plus(&flare.product(&height.clone().plus(&delta, -1.)), 1.);
                if crossed {
                    if gap.value() >= 0.
                        || difference(right, y).plus(&difference(x, left), -1.).value() != 0.
                    {
                        return None;
                    }
                    if corner.clone().plus(&uncertainty, 1.).value() <= 0. {
                        return Some(Ok(Vec::new()));
                    }
                    if corner.clone().plus(&uncertainty, -1.).value() <= 0. {
                        return Some(Err("Cannot resolve shifted flank intersection".into()));
                    }
                }
                let power = |sign| {
                    let u = corner.clone().plus(&uncertainty, sign);
                    k.product(&u.product(&u))
                        .plus(&cut2.product(&h2), 1.)
                        .value()
                };
                if power(1.) <= 0. {
                    continue;
                }
                if power(-1.) <= 0. {
                    return Some(Err("Cannot resolve a corner at extinction".into()));
                }
                survives[i] = true;
                if crossed {
                    let t = corner.value() / height.value();
                    let p = power(0.) / (k.value() * h2.value());
                    let b = slope * t + radius + gap.value();
                    let depth = p / (b + (b * b - (1. + slope * slope) * p).sqrt());
                    if !depth.is_finite() || depth <= 0. {
                        return Some(Err(failed()));
                    }
                    let mut position = difference(0.5 * x, -0.5 * y);
                    position.add(-direction * t);
                    sides[i] = position.value();
                    position.add(direction * slope * depth);
                    ends[i] = position.value();
                    foot[i] = top - depth;
                    continue;
                }
            }
            // Start the intersection at z=d, where the abscissa is
            // w-shift. Rationalize both the shift and the positive
            // root to handle steep sides and nearly exhausted corners.
            let w = width.value();
            let depth = w * (1. + a.bulge) * (1. - a.bulge) / (-2. * a.bulge);
            let shift = d / (slope.hypot(1.) + slope);
            let c = -2. * w * a.bulge * d + shift * (2. * w - shift);
            let b = depth + d + slope * (w - shift);
            let z = c / (b + (b * b + (1. + slope * slope) * c).sqrt());
            foot[i] = base + (d + z);
            ends[i] += direction * (shift - slope * z);
        }
        if !survives.iter().any(|&v| v) {
            return Some(Ok(Vec::new()));
        }
        let tips = sides.map(|v| world(v, top));
        let feet = [0, 1].map(|i| world(ends[i], foot[i]));
        if (0..2).any(|i| survives[i] && foot[i] >= top) || sides[0] >= sides[1] {
            return Some(Err(failed()));
        }
        if gap.value() > 0. {
            let Some(mut ring) = corner_ring(&[tips[1], tips[0]], feet[0], feet[1], 0.5 / radius)
            else {
                return Some(Err(failed()));
            };
            // Bound the sagitta against the free height both here and
            // after world translation. Rounding just one endpoint when
            // adding the origin can otherwise close a positive opening.
            let mut b = ring.at(2).bulge;
            let translation = local(PlineVertex::new(origin[0], origin[1], 0.));
            for [dx, dy] in [[0., 0.], translation] {
                let width = (ends[1] + dx) - (ends[0] + dx);
                let [l, r] = foot.map(|v| (top + dy) - (v + dy));
                if l <= 0. || r <= 0. || width <= 0. {
                    return Some(Err(failed()));
                }
                // At tangency |bulge| = (sqrt(l)+sqrt(r))²/(width+chord).
                // Keep the whole arc below the top, including when the
                // two feet have different heights.
                let bound = if l == r {
                    (l.next_down() / (0.5 * width).next_up()).next_down()
                } else {
                    let root = (l.next_down().sqrt().next_down()
                        + r.next_down().sqrt().next_down())
                    .next_down();
                    let dy = ((foot[1] + dy) - (foot[0] + dy)).abs().next_up();
                    let chord = width.next_up().hypot(dy).next_up();
                    ((root * root).next_down() / (width.next_up() + chord).next_up()).next_down()
                };
                b = b.max(-bound);
            }
            if b >= 0. {
                return Some(Err(failed()));
            }
            ring.set(2, feet[0][0], feet[0][1], b);
            return Some(Ok(vec![(ring, false, 0.)]));
        }
        let cut = (-cut2.value() / k.value()).sqrt();
        let middle = 0.5 * x + 0.5 * y;
        if gap.value() < 0. && middle - cut >= middle + cut {
            return Some(Err(failed()));
        }
        let mut rings = Vec::new();
        for (i, t) in [middle - cut, middle + cut].into_iter().enumerate() {
            if !survives[i] {
                continue;
            }
            let mut arc = [feet[i], world(t, top)];
            if i == 1 {
                arc.reverse();
            }
            let Some(ring) = corner_ring(&[tips[i]], arc[0], arc[1], 0.5 / radius) else {
                return Some(Err(failed()));
            };
            rings.push((ring, false, 0.));
        }
        Some(Ok(rings))
    }

    // The diameter dividing a disk into semicircles is not a boundary
    // event. It can leave an unwritable fragment in the middle of one
    // exposed corner arc. Reconstruct that arc from its original disk
    // only when no other curved source could have contributed to it.
    pub(super) fn join_diameter(input: &[Polyline], d: f64, eps: f64, output: &mut Rings) {
        let [a, b] = input else { return };
        let (rect, disk) = if a.vertex_count() == 2 {
            (b, a)
        } else {
            (a, b)
        };
        if disk.vertex_count() != 2
            || !disk.iter_vertexes().all(|v| v.bulge == -1.)
            || rect.vertex_count() != 4
            || !rect.iter_vertexes().all(|v| v.bulge == 0.)
        {
            return;
        }
        let (a, b) = (disk.at(0), disk.at(1));
        let origin = [0.5 * (a.x + b.x), 0.5 * (a.y + b.y)];
        let arm = [0.5 * (a.x - b.x), 0.5 * (a.y - b.y)];
        let r = arm[0].hypot(arm[1]);
        let radius = r + d;
        let guard =
            (128. * f64::EPSILON * (origin[0].abs() + origin[1].abs() + radius)).min(eps / 8.);
        for (ring, hole, _) in output {
            if *hole || ring.vertex_count() != 4 {
                continue;
            }
            let Some(i) =
                (0..4).find(|&i| ring.at(i).bulge < 0. && ring.at((i + 1) % 4).bulge < 0.)
            else {
                continue;
            };
            let [p, s, q, t] = [0, 1, 2, 3].map(|j| ring.at((i + j) % 4));
            let chord = |p: PlineVertex, q: PlineVertex| (p.x - q.x).hypot(p.y - q.y);
            if q.bulge != 0.
                || t.bulge != 0.
                || chord(p, s).min(chord(s, q)) > eps
                || chord(p, q) <= eps
                || p.bulge.atan() + s.bulge.atan() <= -PI / 4.
            {
                continue;
            }
            let seam = [-1., 1.].into_iter().any(|sign| {
                let scale = sign * radius / r;
                (s.x - origin[0] - arm[0] * scale).hypot(s.y - origin[1] - arm[1] * scale) <= guard
            });
            let on_circle =
                |v: PlineVertex| ((v.x - origin[0]).hypot(v.y - origin[1]) - radius).abs() <= guard;
            if !seam || !on_circle(p) || !on_circle(q) {
                continue;
            }
            let Some(joined) = corner_ring(&[[t.x, t.y]], [p.x, p.y], [q.x, q.y], 0.5 / radius)
            else {
                continue;
            };
            let original = (p.bulge + s.bulge) / (1. - p.bulge * s.bulge);
            if (original - joined.at(1).bulge).abs() * chord(p, q) <= guard {
                *ring = joined;
            }
        }
    }

    // Near a line contact a positive gap can be smaller than the
    // writeback tolerance. Use its scale only to condition intersection
    // construction, never to decide connectivity or certify extinction.
    pub(super) fn frame_gap(input: &[Polyline], distance: f64, eps: f64) -> Option<f64> {
        let [a, b] = input else { return None };
        let (rect, disk) = if a.vertex_count() == 2 {
            (b, a)
        } else {
            (a, b)
        };
        if distance >= 0.
            || disk.vertex_count() != 2
            || disk.at(0).bulge != -1.
            || disk.at(1).bulge != -1.
            || !rect.iter_vertexes().all(|v| v.bulge == 0.)
        {
            return None;
        }
        let (a, b) = (disk.at(0), disk.at(1));
        let center = [0.5 * (a.x + b.x), 0.5 * (a.y + b.y)];
        let d = -distance;
        let radius = 0.5 * (a.x - b.x).hypot(a.y - b.y) + d;
        let mut gap = f64::INFINITY;
        for (i, s) in rect.iter_segments().enumerate() {
            let edge = Edge::new(s).ok()?;
            let delta = [center[0] - edge.start.x, center[1] - edge.start.y];
            let side = dot(delta, [-edge.uy, edge.ux]) - d;
            gap = gap.min((side - radius).abs());
            let left = Edge::new((
                rect.at((i + rect.vertex_count() - 1) % rect.vertex_count()),
                s.0,
            ))
            .ok()?;
            if let Some([x, y]) = corner(left, edge, d, eps) {
                gap = gap.min(((x - center[0]).hypot(y - center[1]) - radius).abs());
            }
        }
        (gap < 8. * eps).then_some(gap.max(64. * f64::EPSILON * radius))
    }

    // A corner survives exactly when its power against the growing disk
    // is positive. Two adjacent corners stay connected until their
    // common side reaches the disk, even across a gap smaller than eps.
    pub(super) fn frame(input: &[Polyline], d: f64) -> Option<Result<Rings, String>> {
        let [a, b] = input else { return None };
        let hole =
            |p: &Polyline| p.vertex_count() == 2 && p.at(0).bulge == -1. && p.at(1).bulge == -1.;
        let (rect, disk) = if hole(a) { (b, a) } else { (a, b) };
        if !hole(disk)
            || rect.vertex_count() != 4
            || stable_area(rect) <= 0.
            || !rect
                .iter_segments()
                .all(|(u, v)| u.bulge == 0. && (u.x == v.x || u.y == v.y))
        {
            return None;
        }
        let supported = |x: f64| x == 0. || x.abs() >= 2.0_f64.powi(-180);
        if !supported(d)
            || !input
                .iter()
                .flat_map(|p| p.iter_vertexes())
                .all(|v| supported(v.x) && supported(v.y))
        {
            return None;
        }
        let (u, v) = (disk.at(0), disk.at(1));
        // The diameter can be oblique. Compare with (r+d)^2 without
        // rounding r: if w = |x|^2 - r^2 - d^2 is positive, compare
        // w^2 with 4*d^2*r^2. Use a square root only for construction.
        let r2 = Expansion::norm2(&[
            difference(0.5 * u.x, 0.5 * v.x),
            difference(0.5 * u.y, 0.5 * v.y),
        ]);
        let delta = difference(d, 0.);
        let sum = r2.clone().plus(&delta.product(&delta), 1.);
        let diameter = difference(2. * d, 0.);
        let product = r2.product(&diameter.product(&diameter));
        let power_sign = |length2: Expansion| {
            let w = length2.plus(&sum, -1.);
            if w.value() <= 0. {
                -1.
            } else {
                w.product(&w).plus(&product, -1.).value()
            }
        };
        let mut radius = r2.refined_sqrt();
        radius.add(d);
        let squared = radius.product(&radius);
        let mut corners = [None; 4];
        for (i, item) in corners.iter_mut().enumerate() {
            let (p, q, r) = (rect.at((i + 3) % 4), rect.at(i), rect.at((i + 1) % 4));
            let ray = |v: PlineVertex| {
                [
                    if v.x == q.x { 0. } else { (v.x - q.x).signum() },
                    if v.y == q.y { 0. } else { (v.y - q.y).signum() },
                ]
            };
            let rays = [ray(r), ray(p)];
            if dot(rays[0], rays[1]) != 0. {
                return None;
            }
            let span = rays.map(|[x, y]| {
                let mut h = difference(-d, q.x * x + q.y * y);
                h.add(0.5 * (u.x * x + u.y * y));
                h.add(0.5 * (v.x * x + v.y * y));
                h
            });
            if span.iter().any(|h| h.value() <= 0.) {
                return None;
            }
            let gaps = [1, 0].map(|j| power_sign(span[j].product(&span[j])));
            if gaps.iter().all(|&g| g > 0.) {
                // Longer runs of uncut sides can require a major arc.
                return None;
            }
            if power_sign(Expansion::norm2(&span)) <= 0. {
                continue;
            }
            let tip = [
                q.x + d * (rays[0][0] + rays[1][0]),
                q.y + d * (rays[0][1] + rays[1][1]),
            ];
            let [first, second] = [0, 1].map(|j| {
                if gaps[j] > 0. {
                    return None;
                }
                let other = &span[1 - j];
                let leg2 = squared.clone().plus(&other.product(other), -1.);
                let axis = usize::from(rays[j][0] == 0.);
                let sign = rays[j][axis];
                let center = if axis == 0 {
                    difference(u.x * 0.5, -v.x * 0.5)
                } else {
                    difference(u.y * 0.5, -v.y * 0.5)
                };
                let mut point = tip;
                if gaps[j] == 0. {
                    point[axis] = center.value();
                    return Some(point);
                }
                if leg2.value() <= 0. {
                    return Some(tip);
                }
                let x = center.clone().plus(&leg2.refined_sqrt(), -sign).value();
                // Round on the material side of this growing circle. An
                // endpoint inside the disk can create a spurious sliver
                // when the returned corner is eroded again. Test the
                // rounded coordinate against the exact squared leg.
                let mut offset = center;
                offset.add(-x);
                point[axis] = if offset.product(&offset).plus(&leg2, -1.).value() < 0. {
                    if sign > 0. {
                        x.next_down()
                    } else {
                        x.next_up()
                    }
                } else {
                    x
                };
                Some(point)
            });
            let forward = [first, second]
                .into_iter()
                .zip(rays)
                .all(|(a, ray)| a.is_none_or(|a| dot([a[0] - tip[0], a[1] - tip[1]], ray) > 0.));
            if !forward {
                return Some(Err("World writeback collapsed a boundary edge".into()));
            }
            *item = Some((tip, first, second));
        }
        let mut rings = Vec::new();
        let diameter_inv = 0.5 / radius.value();
        for (i, &item) in corners.iter().enumerate() {
            let Some((tip, Some(first), second)) = item else {
                continue;
            };
            let ring = if let Some(end) = second {
                corner_ring(&[tip], first, end, diameter_inv)
            } else {
                // No cut on the preceding side. Its full segment must
                // be present, not two fragments meeting at a false node.
                let (prev, None, Some(end)) = corners[(i + 3) % 4]? else {
                    return None;
                };
                corner_ring(&[prev, tip], first, end, diameter_inv)
            };
            let Some(ring) = ring else {
                return Some(Err("World writeback collapsed a boundary edge".into()));
            };
            rings.push((ring, false, 0.));
        }
        Some(Ok(rings))
    }
}

mod offset_witness {
    //! A strictly interior disk larger than the erosion survives with positive area.
    //! Failure to find one among these few probes says nothing about extinction.
    use super::*;
    use crate::arrangement_span::inside_with_level;

    fn witness(ring: &Polyline, [x, y]: [f64; 2], limit: f64, level: &mut u8) -> Option<f64> {
        if !x.is_finite() || !y.is_finite() {
            return None;
        }
        let p = Probe {
            anchor: PlineVertex::new(x, y, 0.),
            dx: 0.,
            dy: 0.,
        };
        let mut nearest = f64::INFINITY;
        for segment in ring.iter_segments() {
            let edge = Edge::new(segment).ok()?;
            let d = edge.distance(p);
            let scale = edge.length + (x - edge.start.x).abs() + (y - edge.start.y).abs();
            if !d.is_finite() || d <= limit + 32. * f64::EPSILON * scale {
                return None;
            }
            nearest = nearest.min(d);
        }
        // A point in an exterior notch can be far from every edge as well.
        inside_with_level([x, y], ring, level)
            .ok()?
            .then_some(nearest - limit)
    }

    // Estimate a residual feature size from the CURRENT face. This can
    // be many orders of magnitude smaller than any source edge.
    pub(super) fn residual(input: &[Polyline], distance: f64, level: &mut u8) -> Option<f64> {
        let [ring] = input else { return None };
        if ring.vertex_count() != 3 && !ring.iter_vertexes().any(|v| v.bulge < 0.) {
            return None;
        }
        probe(input, distance, 0., level).filter(|gap| *gap < -distance)
    }

    pub(super) fn probe(
        input: &[Polyline],
        distance: f64,
        pad: f64,
        level: &mut u8,
    ) -> Option<f64> {
        let [ring] = input else { return None };
        if distance >= 0. || stable_area(ring) <= 0. {
            return None;
        }
        let limit = -distance + pad;
        if ring.vertex_count() == 3 && ring.iter_vertexes().all(|v| v.bulge == 0.) {
            // The incenter is the barycentric average weighted by opposite
            // side lengths. Recheck it against the actual finite segments.
            let [a, b, c] = [ring.at(0), ring.at(1), ring.at(2)];
            let length = |p: PlineVertex, q: PlineVertex| (p.x - q.x).hypot(p.y - q.y);
            let (u, v) = (length(c, a), length(a, b));
            let perimeter = length(b, c) + u + v;
            let center = [
                a.x + ((b.x - a.x) * u + (c.x - a.x) * v) / perimeter,
                a.y + ((b.y - a.y) * u + (c.y - a.y) * v) / perimeter,
            ];
            return witness(ring, center, limit, level);
        }
        let bounds = ring.extents()?;
        let center = [
            (bounds.min_x + bounds.max_x) * 0.5,
            (bounds.min_y + bounds.max_y) * 0.5,
        ];
        let mut test = |p| witness(ring, p, limit, level);
        if let Some(gap) = test(center) {
            return Some(gap);
        }

        // Try the axis of a pair of expanding supports and the radical
        // center of a triple. These are only candidate locations. Recheck
        // the actual finite arcs, all other edges and point containment.
        // Bound this to 28 pairs and 56 triples even on very long inputs.
        let mut arcs = [[0.; 3]; 8];
        let mut count = 0;
        let mut sum = [0., 0.];
        for (a, b) in ring.iter_segments() {
            sum[0] += a.x;
            sum[1] += a.y;
            if a.bulge >= 0. || count == arcs.len() {
                continue;
            }
            let (dx, dy) = (b.x - a.x, b.y - a.y);
            let k = (1. - a.bulge * a.bulge) / (4. * a.bulge);
            let x = (a.x + b.x) * 0.5 - dy * k;
            let y = (a.y + b.y) * 0.5 + dx * k;
            let r = dx.hypot(dy) * (1. + a.bulge * a.bulge) / (4. * a.bulge.abs()) + limit;
            for (i, &[u, v, s]) in arcs[..count].iter().enumerate() {
                let (ux, uy) = (u - x, v - y);
                let span = ux.hypot(uy);
                if span > r + s {
                    let t = 0.5 + 0.5 * (r - s) / span;
                    if let Some(gap) = test([x + t * ux, y + t * uy]) {
                        return Some(gap);
                    }
                }
                let h = ux * ux + uy * uy + (r - s) * (r + s);
                for &[a, b, t] in &arcs[..i] {
                    let (vx, vy) = (a - x, b - y);
                    let det = 2. * (ux * vy - uy * vx);
                    if det == 0. {
                        continue;
                    }
                    let g = vx * vx + vy * vy + (r - t) * (r + t);
                    let p = [x + (h * vy - g * uy) / det, y + (g * ux - h * vx) / det];
                    if let Some(gap) = test(p) {
                        return Some(gap);
                    }
                }
            }
            arcs[count] = [x, y, r];
            count += 1;
        }
        test(sum.map(|s| s / ring.vertex_count() as f64))
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        fn ring(rows: &[[f64; 3]]) -> Polyline {
            let mut p = Polyline::new_closed();
            for &[x, y, k] in rows {
                p.add(x, y, k);
            }
            p
        }

        #[test]
        fn four_concave_arcs_require_strict_clearance() {
            let u = 2.0_f64.powi(-12);
            let eps = u / 4096.;
            let input = [ring(&[
                [-2. * u, -2. * u, -0.25],
                [2. * u, -2. * u, -0.25],
                [2. * u, 2. * u, -0.25],
                [-2. * u, 2. * u, -0.25],
            ])];
            // Each arc bows inward by u/2 from its chord.
            let radius = 1.5 * u;
            assert!(probe(&input, -radius + 2. * eps, eps, &mut 2).is_some());
            for d in [radius - eps, radius, radius + eps] {
                assert!(probe(&input, -d, eps, &mut 2).is_none());
            }
        }

        #[test]
        fn unequal_arcs_leave_a_pocket_away_from_the_box_center() {
            let input = [ring(&[
                [-3., -2., -1. / 3.],
                [3., -2., -0.25],
                [3., 2., -1. / 6.],
                [-3., 2., -0.25],
            ])];
            // The bottom and top arcs reach y = -1 and 1.5 respectively.
            assert!(witness(&input[0], [0., 0.], 1.125, &mut 2).is_none());
            assert!(witness(&input[0], [0., 0.25], 1.125, &mut 2).is_some());
            assert!(probe(&input, -1.125, 1e-7, &mut 2).is_some());
        }

        #[test]
        fn exterior_notch_does_not_rescue_a_collapsed_c_shape() {
            let input = [ring(&[
                [0., 0., 0.],
                [10., 0., 0.],
                [10., 1., 0.],
                [1., 1., 0.],
                [1., 9., 0.],
                [10., 9., 0.],
                [10., 10., 0.],
                [0., 10., 0.],
            ])];
            // Both the box center and vertex mean lie deep in the open notch.
            assert!(probe(&input, -1., 1e-7, &mut 2).is_none());
        }

        #[test]
        fn only_single_shell_erosion_is_checked() {
            let input = [ring(&[[0., 0., 0.], [6., 0., 0.], [0., 6., 0.]])];
            assert!(probe(&input, -1., 1e-7, &mut 2).is_some());
            assert!(probe(&input, 1., 1e-7, &mut 2).is_none());
            let hole = ring(&[[1., 2., -1.], [2., 2., -1.]]);
            assert!(probe(&[input[0].clone(), hole], -1., 1e-7, &mut 2).is_none());
        }
    }
}

// Delay adding the local displacement to the origin. This keeps an interpolated
// probe accurate even on a small island far from the common coordinate origin.
#[derive(Clone, Copy)]
struct Probe {
    anchor: PlineVertex,
    dx: f64,
    dy: f64,
}

#[derive(Clone, Copy)]
struct Edge {
    start: PlineVertex,
    end: PlineVertex,
    length: f64,
    ux: f64,
    uy: f64,
}

type ExactVector = [Expansion; 2];

fn vector(a: PlineVertex, b: PlineVertex) -> ExactVector {
    [difference(b.x, a.x), difference(b.y, a.y)]
}

fn dot(a: &ExactVector, b: &ExactVector) -> Expansion {
    a[0].product(&b[0]).plus(&a[1].product(&b[1]), 1.)
}

fn cross(a: &ExactVector, b: &ExactVector) -> Expansion {
    a[0].product(&b[1]).plus(&a[1].product(&b[0]), -1.)
}

impl Edge {
    fn new((start, end): (PlineVertex, PlineVertex)) -> Result<Self, String> {
        let dx = end.x - start.x;
        let dy = end.y - start.y;
        let length = dx.hypot(dy);
        if length <= 0.0 || !length.is_finite() || !start.bulge.is_finite() {
            return Err("Invalid offset result edge".into());
        }
        Ok(Self {
            start,
            end,
            length,
            ux: dx / length,
            uy: dy / length,
        })
    }

    fn vertex(self) -> Probe {
        Probe {
            anchor: self.start,
            dx: 0.0,
            dy: 0.0,
        }
    }

    // A probe can jump clear across a thin strip before reaching the
    // requested distance. An opposing boundary on the midpoint normal
    // at a distance in (0, 2d) is closer than d to the shifted midpoint.
    fn blocked(self, edges: &[Edge], distance: f64, budget: &mut usize) -> Result<bool, String> {
        let u = vector(self.start, self.end);
        let bulge = difference(self.start.bulge, 0.);
        // Twice the native midpoint is start + end - bulge * J(u).
        let sagitta = [u[1].product(&bulge), u[0].product(&bulge)];
        let from_mid = |v| {
            let a = vector(self.start, v);
            let b = vector(self.end, v);
            std::array::from_fn(|i| a[i].clone().plus(&b[i], 1.).plus(&sagitta[i], [-1., 1.][i]))
        };
        for other in edges {
            *budget = budget
                .checked_sub(1)
                .ok_or("Offset result exceeds distance check budget")?;
            let c = from_mid(other.start);
            let v = vector(other.start, other.end);
            let denominator = dot(&u, &v);
            if denominator.value() >= 0. {
                continue;
            }
            if self.start.bulge != 0. || other.start.bulge != 0. {
                // Test the actual opposing midpoint even after writeback
                // perturbs parallelism. For delta = twice the difference
                // of midpoints the squared-distance test reduces to
                // |u| |delta|² + 4 distance cross(u,delta) < 0.
                let b = difference(other.start.bulge, 0.);
                let delta = [
                    c[0].clone().plus(&v[0], 1.).plus(&v[1].product(&b), 1.),
                    c[1].clone().plus(&v[1], 1.).plus(&v[0].product(&b), -1.),
                ];
                let side = cross(&u, &delta);
                if side.value() * distance.signum() < 0. {
                    let limit = difference(4. * distance, 0.);
                    let squared = Expansion::norm2(&delta);
                    if cross(&u, &v).value() == 0.
                        && dot(&u, &delta).value() == 0.
                        && squared.clone().plus(&limit.product(&limit), -1.).value() <= 0.
                    {
                        return Ok(true);
                    }
                    if let Some((mut length, error)) = disks::bracket_radius(&Expansion::norm2(&u))
                    {
                        length.add(error);
                        if length
                            .product(&squared)
                            .plus(&limit.product(&side), 1.)
                            .value()
                            < 0.
                        {
                            return Ok(true);
                        }
                    }
                }
                if other.start.bulge != 0. {
                    continue;
                }
            }
            if dot(&u, &c).value() < 0. || dot(&u, &from_mid(other.end)).value() > 0. {
                continue;
            }
            // Solve m + t*J(u) = other.start + s*v with
            // c = 2*(other.start - m). Opposing directions give dot(u,v)<0.
            let numerator = cross(&v, &c);
            if numerator.value() * distance.signum() <= 0. {
                continue;
            }
            let limit = denominator.product(&difference(4. * distance, 0.));
            if numerator
                .product(&numerator)
                .product(&Expansion::norm2(&u))
                .plus(&limit.product(&limit), -1.)
                .value()
                < 0.
            {
                return Ok(true);
            }
        }
        Ok(false)
    }

    // The chord and the arc have parallel tangents at their midpoints.
    // Positive displacement points to the right of each oriented boundary,
    // including the clockwise boundaries around holes.
    fn midpoint(self, displacement: f64) -> Probe {
        let h = self.length * 0.5;
        let shift = h * self.start.bulge + displacement;
        Probe {
            anchor: self.start,
            dx: self.ux * h + self.uy * shift,
            dy: self.uy * h - self.ux * shift,
        }
    }

    fn distance(self, p: Probe) -> f64 {
        let px = (p.anchor.x - self.start.x) + p.dx;
        let py = (p.anchor.y - self.start.y) + p.dy;
        let x = px * self.ux + py * self.uy;
        let y = py * self.ux - px * self.uy;
        let b = self.start.bulge;
        if b == 0.0 && x >= 0.0 && x <= self.length {
            return y.abs();
        }
        if b != 0.0 {
            // Chord coordinates put the center at (h,k). The two cross
            // products distinguish the swept arc from the rest of its circle.
            let h = self.length * 0.5;
            let k = h * (1.0 - b * b) / (2.0 * b);
            let from_start = b.signum() * (k * x - h * y) >= 0.0;
            let to_end = b.signum() * (k * (self.length - x) - h * y) >= 0.0;
            let on_arc = if b.abs() <= 1.0 {
                from_start && to_end
            } else {
                from_start || to_end
            };
            if on_arc {
                // Rationalized radial residual stays useful on shallow arcs.
                return (x * (x - self.length) + y * (y - 2.0 * k)).abs()
                    / ((x - h).hypot(y - k) + h.hypot(k));
            }
        }
        let ex = (p.anchor.x - self.end.x) + p.dx;
        let ey = (p.anchor.y - self.end.y) + p.dy;
        px.hypot(py).min(ex.hypot(ey))
    }
}

// Median-split boxes prune distant edges. The sagitta safely pads each chord
// box even when the actual extremum is between its endpoints.
struct Index {
    min: [f64; 2],
    max: [f64; 2],
    // A lower bound on signed distances to supporting lines. Near-total
    // erosion of a convex ring puts all queries near its center, where
    // axis-aligned boxes alone can leave nearly all segments in range.
    normal_min: [f64; 2],
    normal_max: [f64; 2],
    intercept: f64,
    contents: Contents,
}

enum Contents {
    Leaf(Vec<Edge>),
    Pair(Box<Index>, Box<Index>),
}

impl Index {
    fn build(mut edges: Vec<Edge>) -> Self {
        let mut min = [f64::INFINITY; 2];
        let mut max = [f64::NEG_INFINITY; 2];
        let mut normal_min = [1.0_f64; 2];
        let mut normal_max = [-1.0_f64; 2];
        let mut intercept = f64::INFINITY;
        for edge in &edges {
            let a = edge.start;
            let b = edge.end;
            if a.bulge != 0.0 {
                intercept = f64::NEG_INFINITY;
            }
            intercept = intercept.min(a.x * edge.uy - a.y * edge.ux);
            for (i, n) in [(0, -edge.uy), (1, edge.ux)] {
                normal_min[i] = normal_min[i].min(n);
                normal_max[i] = normal_max[i].max(n);
            }
            let pad = a.bulge.abs() * edge.length * 0.5;
            for (i, x, y) in [(0, a.x, b.x), (1, a.y, b.y)] {
                min[i] = min[i].min((x.min(y) - pad).next_down());
                max[i] = max[i].max((x.max(y) + pad).next_up());
            }
        }
        let contents = if edges.len() <= 8 {
            Contents::Leaf(edges)
        } else {
            let center = |e: &Edge| {
                if max[0] - min[0] >= max[1] - min[1] {
                    e.start.x + e.end.x
                } else {
                    e.start.y + e.end.y
                }
            };
            let mid = edges.len() / 2;
            edges.select_nth_unstable_by(mid, |a, b| center(a).total_cmp(&center(b)));
            let right = edges.split_off(mid);
            Contents::Pair(Box::new(Self::build(edges)), Box::new(Self::build(right)))
        };
        Self {
            min,
            max,
            normal_min,
            normal_max,
            intercept,
            contents,
        }
    }

    fn search(&self, p: Probe, best: &mut f64, budget: &mut usize) -> Result<(), String> {
        let dx = ((p.anchor.x - self.max[0]) + p.dx)
            .max((self.min[0] - p.anchor.x) - p.dx)
            .max(0.0);
        let dy = ((p.anchor.y - self.max[1]) + p.dy)
            .max((self.min[1] - p.anchor.y) - p.dy)
            .max(0.0);
        if dx * dx + dy * dy > (*best) * (*best) {
            return Ok(());
        }
        if self.intercept.is_finite() {
            let x = p.anchor.x + p.dx;
            let y = p.anchor.y + p.dy;
            let signed = self.intercept
                + (x * self.normal_min[0]).min(x * self.normal_max[0])
                + (y * self.normal_min[1]).min(y * self.normal_max[1]);
            // Overestimate loss in the products and sums for this pruning
            // bound. Only the actual curve distance decides acceptance.
            let margin = 64.0
                * f64::EPSILON
                * (self.min[0].abs()
                    + self.max[0].abs()
                    + self.min[1].abs()
                    + self.max[1].abs()
                    + p.anchor.x.abs()
                    + p.anchor.y.abs()
                    + p.dx.abs()
                    + p.dy.abs());
            if signed > *best + margin {
                return Ok(());
            }
        }
        match &self.contents {
            Contents::Leaf(edges) => {
                *budget = budget
                    .checked_sub(edges.len())
                    .ok_or("Offset result exceeds distance check budget")?;
                for &edge in edges {
                    let d = edge.distance(p);
                    if !d.is_finite() {
                        return Err("Non-finite offset result probe".into());
                    }
                    *best = best.min(d);
                }
            }
            Contents::Pair(left, right) => {
                left.search(p, best, budget)?;
                right.search(p, best, budget)?;
            }
        }
        Ok(())
    }

    fn closest(&self, p: Probe, limit: f64, budget: &mut usize) -> Result<f64, String> {
        let mut best = limit.next_up();
        self.search(p, &mut best, budget)?;
        Ok(best)
    }
}

fn verify(
    input: &[Polyline],
    output: &[(Polyline, bool, f64)],
    distance: f64,
    eps: f64,
) -> Result<(), String> {
    if output.len() > MAX_OUTPUT_LOOPS
        || output
            .iter()
            .map(|(p, _, _)| p.vertex_count())
            .sum::<usize>()
            > MAX_OUTPUT_VERTICES
    {
        return Err("Result exceeds the contour or vertex limit".into());
    }
    let input_edges = input
        .iter()
        .flat_map(|p| p.iter_segments())
        .map(Edge::new)
        .collect::<Result<Vec<_>, _>>()?;
    let output_edges = output
        .iter()
        .flat_map(|(p, _, _)| p.iter_segments())
        .map(Edge::new)
        .collect::<Result<Vec<_>, _>>()?;
    let source = Index::build(input_edges.clone());
    let mut budget = 4_000_000;
    let d = distance.abs();
    for edge in &output_edges {
        for p in [edge.vertex(), edge.midpoint(0.0)] {
            let nearest = source.closest(p, d + eps, &mut budget)?;
            if nearest < d - eps || nearest > d + eps {
                return Err("Offset result fails nearest boundary distance check".into());
            }
        }
    }
    // A source edge is not necessarily visible after erosion, merging or
    // hole collapse. Demand a boundary only if a probe farther along its
    // normal is still clear of *every* source edge by more than d. Then
    // this short normal segment must cross the output frontier.
    let result = Index::build(output_edges);
    // A little over one tolerance catches even narrow surviving strips.
    // Test for strictly positive clearance to exempt medial-axis collapse.
    let pad = eps * 1.125;
    for &edge in &input_edges {
        let beyond = edge.midpoint(distance + distance.signum() * pad);
        if d + pad <= d + eps || source.closest(beyond, d + pad, &mut budget)? <= d + eps {
            continue;
        }
        if result.closest(edge.midpoint(distance), pad + eps, &mut budget)? > pad + eps
            && !edge.blocked(&input_edges, distance, &mut budget)?
            && !super::offset_side::occluded(input, edge.start, edge.end, distance)
            && !super::offset_rect::occluded(input, edge.start, edge.end, distance)
            && !disks::occluded_contact(
                input,
                edge.start,
                edge.end,
                [beyond.dx, beyond.dy],
                distance,
            )
        {
            return Err("Offset result lost an exposed boundary".into());
        }
    }
    Ok(())
}

// Back-to-back round joins can acquire a second crossing within
// one ulp of their shared tip. Test the actual written coordinates,
// including the closing pair. Convex fillets can cross too, e.g. two
// adjacent quadrants with tan(pi/8) rounded up. In either direction
// only accept a tiny reduction if the exact event test certifies it.
pub(super) fn protect(ring: &mut Polyline, level: &mut u8) -> Result<f64, String> {
    let n = ring.vertex_count();
    if n < 3 {
        return Ok(0.);
    }
    let mut cost = 0.;
    for i in 0..n {
        let j = (i + 1) % n;
        let a = ring.at(i);
        let b = ring.at(j);
        // A straight return can cross the preceding quadrant too.
        if (a.bulge == 0. && b.bulge == 0.)
            || (a.bulge != 0. && b.bulge != 0. && a.bulge.signum() != b.bulge.signum())
        {
            continue;
        }
        let c = ring.at((j + 1) % n);
        let clean = |a, b: PlineVertex, level: &mut u8| {
            matches!(
                crate::arrangement_events::events_with_level(a, b, b, c, level),
                Ok(roots) if roots.as_slice() == [[b.x, b.y]]
            )
        };
        if clean(a, b, level) {
            continue;
        }
        if a.bulge.abs() > 1. || b.bulge.abs() > 1. {
            return Err("World writeback produced a self-intersection".into());
        }
        let shrink = 1. - 16. * f64::EPSILON;
        let mut left = a.bulge * shrink;
        let mut right = b.bulge * shrink;
        // A distant-grid chord can rotate by more than a few ulps.
        // Bound its tangent against the straight return in world space.
        if a.bulge == 0. || b.bulge == 0. {
            let (m, line, arc) = if a.bulge == 0. {
                (c, a, &mut right)
            } else {
                (a, c, &mut left)
            };
            let dx = m.x - b.x;
            let dy = m.y - b.y;
            let u = line.x - b.x;
            let v = line.y - b.y;
            let x = (dx * u + dy * v).abs();
            let y = (dx * v - dy * u).abs();
            let bound = shrink * y / (x + x.hypot(y));
            if bound > 0. && bound < arc.abs() {
                *arc = bound.copysign(*arc);
            }
        }
        ring.set(i, a.x, a.y, left);
        ring.set(j, b.x, b.y, right);
        cost += (a.x - b.x).hypot(a.y - b.y) * (a.bulge - left).abs()
            + (b.x - c.x).hypot(b.y - c.y) * (b.bulge - right).abs();
        if !clean(ring.at(i), ring.at(j), level) {
            return Err("World writeback produced a self-intersection".into());
        }
    }
    if cost > 0. && crate::arrangement::self_crossing(ring, level)? {
        return Err("World writeback produced a self-intersection".into());
    }
    Ok(cost)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn compute(input: &[Polyline], distance: f64, eps: f64) -> Result<Rings, String> {
        super::compute(input, distance, eps, &mut 2, [0., 0.])
    }

    fn ring(rows: &[[f64; 3]]) -> Polyline {
        let mut p = Polyline::new_closed();
        for &[x, y, b] in rows {
            p.add(x, y, b);
        }
        p
    }

    fn square(x: f64, width: f64) -> Polyline {
        ring(&[
            [x, 0.0, 0.0],
            [x + width, 0.0, 0.0],
            [x + width, width, 0.0],
            [x, width, 0.0],
        ])
    }

    fn disk(x: f64, r: f64, direction: f64) -> Polyline {
        ring(&[[x - r, 0.0, direction], [x + r, 0.0, direction]])
    }

    #[test]
    fn meet_shifted_supports_after_losing_two_bevels() {
        let gap = 2_f64.powi(-23);
        let input = ring(&[
            [0., 0., 0.],
            [9_500_000., 0., 0.],
            [9_875_000., 125_000., 0.],
            [10_000_000., 500_000., 0.],
            [10_000_000., 2_000_000. - 2. * gap, 0.],
            [0., 2_000_000. + 3. * gap, 0.],
        ]);
        let result = compute(&[input], -1_000_000., 1e-7).unwrap();
        assert_eq!(result.len(), 1);
        let p = &result[0].0;
        assert_eq!(p.vertex_count(), 3);
        let x = p
            .iter_vertexes()
            .map(|v| v.x)
            .fold(f64::NEG_INFINITY, f64::max);
        assert!((x - 6_000_000.).abs() < 1e-7);
        assert!((stable_area(p) - 0.74505805969238).abs() < 1e-12);
    }

    #[test]
    fn inclined_strip_vanishes_only_at_full_width() {
        let cut = ring(&[
            [0., 0., 0.],
            [49152., 65536., 0.],
            [49104., 65572., 0.],
            [49079., 65572., 0.],
            [-64., 48., 0.],
        ]);
        assert!(!collapsed_strip(&cut, 40_f64.next_down()));
        assert!(collapsed_strip(&cut, 40.));
        assert!(collapsed_strip(&cut, 40_f64.next_up()));
        assert!(compute(&[cut], -40., 1e-7).unwrap().is_empty());
    }

    #[test]
    fn shallow_arcs_are_only_consumed_when_the_whole_face_must_vanish() {
        let w = 2.0_f64.powi(-20);
        let k = -2.0_f64.powi(-29);
        let pocket = vec![[-w, 0., k], [0., -w, k], [w, 0., k], [0., w, k]];
        let run = |contours, distance| {
            run_geometry(Request {
                operation: "offset".into(),
                contours,
                distance: Some(distance),
                tolerance: 1e-9,
            })
        };
        assert!(run(vec![pocket.clone()], -2. * w)
            .unwrap()
            .contours
            .is_empty());
        for distance in [0., -w / 4., w * 2.] {
            assert!(run(vec![pocket.clone()], distance)
                .unwrap_err()
                .contains("bulges smaller than 1e-8"));
        }
        // Proving extinction cannot exempt an invalid source from validation.
        let other = vec![
            [0., -2. * w, 0.],
            [3. * w, -2. * w, 0.],
            [3. * w, 2. * w, 0.],
            [0., 2. * w, 0.],
        ];
        assert!(run(vec![pocket, other], -2. * w)
            .unwrap_err()
            .contains("touch"));
    }

    #[test]
    fn circular_holes_collapse_only_at_their_actual_inradius() {
        let eps = 1e-7;
        let input = [disk(0., 4., 1.), disk(-1.5, 1., -1.), disk(1.5, 1., -1.)];
        let tiny = 2.0_f64.powi(-26);
        assert!(compute(&input, 1. - tiny, eps)
            .unwrap_err()
            .contains("cannot preserve"));
        // Moving the shell would round, forcing generic clipping.
        let d = 1. - 1e-8;
        assert!(compute(&input, d, eps).is_err());
        let incomplete = vec![(disk(0., 4. + d, 1.), false, 0.)];
        assert!(check_survivors(&input, &incomplete, d).is_err());
        assert!(check_survivors(&input, &incomplete, 1.).is_ok());
        for gap in [0., -tiny, 4. * tiny, 16. * tiny, 0.5] {
            let rings = compute(&input, 1. - gap, eps).unwrap();
            let holes: Vec<_> = rings.iter().filter(|(_, h, _)| *h).collect();
            assert_eq!(holes.len(), if gap > 0. { 2 } else { 0 });
            for (p, _, _) in holes {
                assert!((stable_area(p) / (PI * gap * gap) + 1.).abs() < 1e-13);
            }
        }
    }

    #[test]
    fn almost_tangent_islands_and_holes_use_the_same_lens() {
        let gap = 2.0_f64.powi(-23);
        let eps = 1e-7;
        for offset in [-gap, 0., gap] {
            let x = 2. + offset * 0.5;
            let islands = [disk(-x, 1., 1.), disk(x, 1., 1.)];
            let holes = [disk(0., 8., 1.), disk(-x, 1., -1.), disk(x, 1., -1.)];
            let mut level = 2;
            let a = super::compute(&islands, 1., eps, &mut level, [0., 0.]).unwrap();
            let b = compute(&holes, -1., eps).unwrap();
            let count = if offset < 0. { 1 } else { 2 };
            assert_eq!(a.len(), count);
            assert_eq!(b.len(), count + 1);
            assert_eq!(b.iter().filter(|(_, h, _)| *h).count(), count);
            let theta = (x.min(2.) / 2.).acos();
            let area = 8. * PI - 8. * (theta - theta.sin() * theta.cos());
            let total = |rings: &Rings| rings.iter().map(|(p, _, _)| stable_area(p)).sum::<f64>();
            assert!((total(&a) - area).abs() < 1e-13);
            assert!((total(&b) - (49. * PI - area)).abs() < 1e-13);
            if offset < 0. {
                assert_eq!(level, 4);
            }
        }
    }

    #[test]
    fn exact_annulus_erosion_and_crescent() {
        let eps = 1e-7;
        let shell = disk(0., 4., 1.);
        let hole = ring(&[[0., 1., -1.], [0., -1., -1.]]);
        assert!(compute(&[hole, shell.clone()], -1.5, eps)
            .unwrap()
            .is_empty());
        let shift = 2.0_f64.powi(-20);
        let rings = compute(&[shell, disk(shift, 1., -1.)], -1.5, eps).unwrap();
        assert_eq!(rings.len(), 1);
        assert!((stable_area(&rings[0].0) - 5. * shift).abs() < 1e-13);
    }

    #[test]
    fn tiny_expanded_islands_merge_without_retaining_a_seam() {
        let u = 2.0_f64.powi(-16);
        let distance = 0.25 * u;
        let eps = 1e-9;
        let input = [square(0.0, 2.0 * u), square(2.25 * u, 2.0 * u)];
        let output = compute(&input, distance, eps).unwrap();
        assert_eq!(output.len(), 1);
        // Two expanded squares overlap in a strip and two half lenses.
        let rounded_square = 4.0 * u * u + 8.0 * u * distance + PI * distance.powi(2);
        let overlap =
            2.0 * u * distance + distance.powi(2) * (2.0 * PI / 3.0 - 3.0_f64.sqrt() / 2.0);
        let area = stable_area(&output[0].0);
        assert!((area - (2.0 * rounded_square - overlap)).abs() < 1e-11 * u * u);
        // Each island alone has a correct offset. Their overlapping rings
        // incorrectly retain two internal walls when combined directly.
        let stale: Vec<_> = input
            .iter()
            .flat_map(|p| compute(std::slice::from_ref(p), distance, eps).unwrap())
            .collect();
        assert!(verify(&input, &stale, distance, eps)
            .unwrap_err()
            .contains("nearest"));
    }

    #[test]
    fn a_split_base_preserves_both_caps_across_the_input_seam() {
        let u = 9. * 2.0_f64.powi(-33);
        let m = 14. * 2.0_f64.powi(20);
        let mut rows = [
            [-m, -2. * u, 0.],
            [0., -2. * u, 0.],
            [m, -2. * u, 0.],
            [20. * u, 0., 1.],
            [0., 0., 1.],
            [-20. * u, 0., 0.],
        ];
        for _ in 0..rows.len() {
            let input = [ring(&rows)];
            let mut out = compute(&input, -5. * u, 1e-9).unwrap();
            assert_eq!(out.len(), 2);
            out.sort_by(|a, b| a.0.at(0).x.total_cmp(&b.0.at(0).x));
            for ((cap, hole, _), cx) in out.into_iter().zip([-10., 10.]) {
                assert!(!hole);
                assert_eq!(cap.vertex_count(), 2);
                let a = cap.at(0);
                let b = cap.at(1);
                assert_eq!([a.x / u, a.y / u, a.bulge], [cx + 4., 3., 0.5]);
                assert_eq!([b.x / u, b.y / u, b.bulge], [cx - 4., 3., 0.]);
            }
            assert!(compute(&input, -6. * u, 1e-9).unwrap().is_empty());
            rows.rotate_left(1);
        }
        rows[1][1] -= u;
        assert!(caps::erode(&ring(&rows), 5. * u).is_none());
    }

    #[test]
    fn an_extinct_arc_can_have_a_clear_probe_beyond_the_opposite_line() {
        let d = 2.0_f64.powi(-14);
        let rows = [
            [0., 0., d],
            [2.0_f64.powi(-20), 0., 1.],
            [1. + 2.0_f64.powi(-30), 0., 0.],
            [2. - 2.0_f64.powi(-29), 2. * d, 0.],
        ];
        let result = compute(&[ring(&rows)], -d, 1e-9).unwrap();
        assert_eq!(result.len(), 1);
        assert!((stable_area(&result[0].0) - 0.39257195176561555).abs() < 1e-14);
    }

    #[test]
    fn a_normal_probe_may_cross_a_thin_cap_but_cannot_excuse_a_missing_island() {
        let input = [ring(&[[1., 0., 0.5], [-1., 0., 0.]])];
        assert!(verify(&input, &[], -0.25, 1e-7).is_ok());
        let edges: Vec<_> = input[0]
            .iter_segments()
            .map(|s| Edge::new(s).unwrap())
            .collect();
        for edge in &edges {
            assert!(edge.blocked(&edges, -0.25, &mut 10).unwrap());
            assert!(!edge
                .blocked(&edges, -0.25_f64.next_down(), &mut 10)
                .unwrap());
        }
        assert!(verify(&input, &[], -0.2, 1e-7)
            .unwrap_err()
            .contains("lost"));
    }

    #[test]
    fn rotated_strip_survives_an_erosion_almost_half_its_width() {
        let d = 2.0_f64.powi(-12);
        let gap = 2.0_f64.powi(-22);
        let length = 3.0 * d;
        let width = 2.0 * d + gap;
        let (x, y) = (length * 0.6, length * 0.8);
        let (dx, dy) = (-width * 0.8, width * 0.6);
        let input = [ring(&[
            [0.0, 0.0, 0.0],
            [x, y, 0.0],
            [x + dx, y + dy, 0.0],
            [dx, dy, 0.0],
        ])];
        let output = compute(&input, -d, 1e-7).unwrap();
        assert_eq!(output.len(), 1);
        assert!((stable_area(&output[0].0) / (d * gap) - 1.0).abs() < 1e-10);
        assert!(verify(&input, &[], -d, 1e-7).unwrap_err().contains("lost"));
    }

    #[test]
    fn missing_island_and_missing_hole_have_exposed_normal_witnesses() {
        let input = [
            disk(0.0, 4.0, 1.0),
            disk(0.0, 2.0, -1.0),
            disk(10.0, 1.0, 1.0),
        ];
        let output = compute(&input, 0.25, 1e-7).unwrap();
        assert_eq!(output.len(), 3);
        for i in 0..3 {
            let mut missing = output.clone();
            missing.remove(i);
            assert!(verify(&input, &missing, 0.25, 1e-7)
                .unwrap_err()
                .contains("lost"));
        }
        // The concentric hole legitimately disappears at its inradius.
        let filled = compute(&input[..2], 2.0, 1e-7).unwrap();
        assert_eq!(filled.len(), 1);
        // The entire annulus can disappear under erosion as well.
        assert!(compute(&input[..2], -1.5, 1e-7).unwrap().is_empty());
    }

    #[test]
    fn probes_check_curvature_between_correct_endpoints() {
        let input = [disk(0.0, 2.0, 1.0)];
        let malformed = ring(&[[-3., 0., 0.5], [3., 0., 1.]]);
        let error = verify(&input, &[(malformed, false, 0.0)], 1., 1e-7).unwrap_err();
        assert!(error.contains("nearest"));
        for b in [-1., -1e-8, 1e-8, 1.] {
            let edge =
                Edge::new((PlineVertex::new(-1., 0., b), PlineVertex::new(1., 0., 0.))).unwrap();
            assert!(edge.distance(edge.midpoint(0.0)) < 1e-15);
            assert!((edge.distance(edge.midpoint(0.125)) - 0.125).abs() < 1e-15);
        }
    }

    #[test]
    fn binary_normalization_is_lossless_and_bounded() {
        let eps = 1e-7;
        let original = square(0.125, 2.0_f64.powi(-14));
        let factor = scale_for(std::slice::from_ref(&original), 0.25, eps);
        assert!(factor > 1.0 && factor * eps <= 1e-3);
        assert_eq!((eps * factor) / factor, eps);
        let mut restored = original.clone();
        rescale(&mut restored, factor).unwrap();
        rescale(&mut restored, 1.0 / factor).unwrap();
        for (a, b) in original.iter_vertexes().zip(restored.iter_vertexes()) {
            assert_eq!((a.x, a.y, a.bulge), (b.x, b.y, b.bulge));
        }
        assert_eq!(scale_for(&[square(9e8, 1.0)], 1e-6, eps), 1.0);
    }

    #[test]
    fn support_pruning_preserves_distances_near_complete_erosion() {
        let count = 4096;
        let mut polyline = Polyline::new_closed();
        for i in 0..count {
            let a = 2.0 * PI * i as f64 / count as f64;
            polyline.add(a.cos() * 1e6, a.sin() * 1e6, 0.);
        }
        let edges = polyline
            .iter_segments()
            .map(Edge::new)
            .collect::<Result<Vec<_>, _>>()
            .unwrap();
        let index = Index::build(edges.clone());
        let mut remaining = 4_000_000usize;
        for (i, &edge) in edges.iter().enumerate() {
            let p = edge.midpoint(-999_990.);
            let distance = index.closest(p, 1e6, &mut remaining).unwrap();
            if i % 127 == 0 {
                let brute = edges
                    .iter()
                    .map(|other| other.distance(p))
                    .fold(f64::INFINITY, f64::min);
                assert_eq!(distance, brute);
            }
            assert!((distance - 999_990.).abs() <= 1e-7);
        }
    }
}
