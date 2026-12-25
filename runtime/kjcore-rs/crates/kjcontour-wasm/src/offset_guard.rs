//! Independent distance guards for positive and negative native-curve offsets.
//! The distance checks below are independent of the clipping kernel's
//! intersection, point-in-region and closest-point functions.
use super::*;

type Rings = Vec<(Polyline, bool, f64)>;

// The upstream clipping predicates include fixed thresholds on products of
// lengths. Tiny contours can consequently lose islands even when every source
// edge is many tolerances long. Normalize small features *before* clipping.
// Scale the length budget, the distance and every coordinate by the same
// exact power of two. Keep headroom for large coordinates and arc calculations.
pub(super) fn scale_for(input: &[Polyline], distance: f64, eps: f64) -> f64 {
    let mut shortest = distance.abs();
    let mut extent = shortest;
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
    if input.len() < 2 || !input.iter().all(cardinal_disk) {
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
        let ([lo, hi], error) = checked_translation(x.min(u), x.max(u), -delta, delta);
        if error != [0., 0.] {
            return Ok(None);
        }
        if lo >= hi {
            continue; // At the inradius the regularized disk vanishes.
        }
        let mut ring = Polyline::new_closed();
        for t in [lo, hi] {
            let (x, y) = if horizontal { (t, a.y) } else { (a.x, t) };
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
            let expected = if a.at(0).bulge == b.at(0).bulge {
                1
            } else if a.at(0).bulge > 0. {
                4
            } else {
                -4
            };
            if disks::relation(a, b) != Some(expected) {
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
    if let Some(output) = super::offset_depth::reframe(input, distance, level, eps, origin, aligned)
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
    aligned(input, distance, eps, level)
}

fn aligned(input: &[Polyline], distance: f64, eps: f64, level: &mut u8) -> Result<Rings, String> {
    if let Some(output) = super::offset_depth::decompose(input, distance, level, |p, d, level| {
        simple(p, d, eps, level)
    })? {
        verify(input, &output, distance, eps)?;
        return Ok(output);
    }
    simple(input, distance, eps, level)
}

fn simple(input: &[Polyline], distance: f64, eps: f64, level: &mut u8) -> Result<Rings, String> {
    if let Some(output) = circular_regions(input, distance, eps, level)? {
        verify(input, &output, distance, eps)?;
        return Ok(output);
    }
    let factor = scale_for(input, distance, eps);
    let mut output = if factor == 1.0 {
        offset_regions(input, distance, eps)?
    } else {
        let mut normalized = input.to_vec();
        for ring in &mut normalized {
            rescale(ring, factor)?;
        }
        let mut rings = offset_regions(&normalized, distance * factor, eps * factor)?;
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
    check_survivors(input, &output, distance)?;
    verify(input, &output, distance, eps)?;
    Ok(output)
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
    for edge in input_edges {
        let beyond = edge.midpoint(distance + distance.signum() * pad);
        if d + pad <= d + eps || source.closest(beyond, d + pad, &mut budget)? <= d + eps {
            continue;
        }
        if result.closest(edge.midpoint(distance), pad + eps, &mut budget)? > pad + eps {
            return Err("Offset result lost an exposed boundary".into());
        }
    }
    Ok(())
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
