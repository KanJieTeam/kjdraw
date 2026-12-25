//! Exact two-node arrangements. For an oriented chord P -> Q the circular
//! arcs through P and Q form an ordered family indexed by signed bulge.
//! Distinct members meet only at P and Q. Their order on the perpendicular
//! bisector is their order everywhere, including spans over a half turn.
//! A two-edge region is therefore an interval, even for a concave crescent.
use super::*;
use crate::{PlineSource, PlineSourceMut, Polyline, Request};

type Range = (f64, f64);
type Output = Vec<(Polyline, bool, f64)>;

fn vertex(p: XY, k: f64) -> PlineVertex {
    PlineVertex::new(p[0], p[1], k)
}
fn endpoints(p: &[[f64; 3]]) -> [XY; 2] {
    [[p[0][0], p[0][1]], [p[1][0], p[1][1]]]
}
fn pair(p: &[[f64; 3]]) -> [PlineVertex; 2] {
    let [a, b] = endpoints(p);
    [vertex(a, p[0][2]), vertex(b, p[1][2])]
}

fn support(p: &[[f64; 3]]) -> Option<Edge> {
    let [a, b] = pair(p);
    if a.bulge == 0. || a.bulge.signum() != b.bulge.signum() {
        return None;
    }
    let circle = Edge::support(a, b).ok()?;
    circle.same(&Edge::support(b, a).ok()?).then_some(circle)
}

// Re-express a disk on a new chord only when *both* arcs give exactly
// the original circle. Testing by exact substitution is essential since
// the rounded product of two binary64 bulges can be one by accident.
fn disk_range(c: &Edge, line: [XY; 2]) -> Option<Range> {
    Some((disk_sweep(c, line, -1.)?, disk_sweep(c, line, 1.)?))
}
fn disk_sweep(c: &Edge, [a, b]: [XY; 2], sign: f64) -> Option<f64> {
    let twice = &c.k + &c.k;
    let radius = |p: XY| {
        let t = scale(&p.map(d), &twice);
        [&t[0] + &c.l[0], &t[1] + &c.l[1]]
    };
    let (u, v) = (radius(a), radius(b));
    let chord = minus(&v, &u);
    let len = dot(&chord, &chord);
    if len.sign == 0 {
        return None;
    }
    let s = &cross(&u, &v) * &d(-2.);
    let delta = &s.sq() + &len.sq();

    let k = rounded(&s, &d(sign), &delta, &len).ok()?;
    if !(1e-8..=1e6).contains(&k.abs()) || k.signum() != sign {
        return None;
    }
    c.same(&Edge::support(vertex(a, k), vertex(b, 0.)).ok()?)
        .then_some(k)
}

// A disk with an arbitrary seam minus a segment of the same disk.
// The simple CCW inputs must trace the same support everywhere except
// for one chord. The remaining arc goes from chord start to chord end.
// Every candidate is substituted back into the exact circle equation.
pub(crate) fn complement(p: &[Polyline], level: &mut u8) -> Option<Polyline> {
    let first = p[0].at(0);
    if first.bulge <= 0. || !p[1].iter_vertexes().any(|v| v.bulge == 0.) {
        return None;
    }
    let circle = Edge::support(first, p[0].at(1)).ok()?;
    let on_circle = |a: PlineVertex, b: PlineVertex| {
        a.bulge > 0. && Edge::support(a, b).is_ok_and(|e| circle.same(&e))
    };
    if !p[0].iter_segments().all(|(a, b)| on_circle(a, b)) {
        return None;
    }
    let mut chord = None;
    for (a, b) in p[1].iter_segments() {
        if a.bulge == 0. && chord.is_none() {
            chord = Some([xy(a), xy(b)]);
        } else if !on_circle(a, b) {
            return None;
        }
    }
    *level = 4;
    let result = cap(&circle, chord?)?;
    if p[0].vertex_count() + p[1].vertex_count() > 120
        && result.iter_vertexes().any(|v| v.bulge.abs() > 1.)
    {
        return None;
    }
    Some(result)
}

// For a strictly convex linear cutter, all but one of its half-planes
// must strictly contain the disk. The remaining finite side must contain
// both crossings exactly. This also handles a difference in disk-first order.
pub(crate) fn clip_disk(p: &[Polyline], op: &str, level: &mut u8) -> Option<Polyline> {
    if op != "intersection" && op != "difference" {
        return None;
    }
    let i = usize::from(op == "intersection" && p[0].at(0).bulge == 0.);
    let (disk, poly) = (&p[i], &p[1 - i]);
    if disk.at(0).bulge <= 0.
        || poly.vertex_count() < 3
        || disk.vertex_count() + poly.vertex_count() > 120
        || poly.iter_vertexes().any(|v| v.bulge != 0.)
    {
        return None;
    }
    let circle = Edge::support(disk.at(0), disk.at(1)).ok()?;
    for (a, b) in disk.iter_segments() {
        if a.bulge <= 0. || !circle.same(&Edge::support(a, b).ok()?) {
            return None;
        }
    }
    let mut side = None;
    for (j, (s, t)) in poly.iter_segments().enumerate() {
        if crate::turn(s, t, poly.at((j + 2) % poly.vertex_count()), level) != Ordering::Greater {
            return None;
        }
        if !contains(s, t, &circle) && side.replace((s, t)).is_some() {
            return None;
        }
    }
    let (s, t) = side?;
    let line = Edge::new(s, t).ok()?;
    let mut chord = intersections(disk, poly)?;
    for q in chord {
        if cross(&line.dir, &minus(&q.map(d), &line.start)).sign != 0 {
            return None;
        }
    }
    let orientation = dot(&line.dir, &minus(&chord[1].map(d), &chord[0].map(d))).sign;
    // Intersection keeps the left cap. Its closing chord follows the
    // cutter. Difference reverses the closing chord.
    if (orientation > 0) == (op == "intersection") {
        chord.swap(0, 1);
    }
    *level = 4;
    cap(&circle, chord)
}

fn cap(circle: &Edge, [a, b]: [XY; 2]) -> Option<Polyline> {
    if let Some(k) = disk_sweep(circle, [a, b], 1.) {
        return Some(ring([a, b], (0., k)));
    }
    let c = -disk_sweep(circle, [a, b], -1.)?;
    // For equal halves u, the opposite bulge is (1-u²)/(2u).
    // Test the stable positive root first. Otherwise try asymmetric
    // seams with u+v=1, uv=1-c. These are candidates only.
    let half = 1. / (1f64.hypot(c) + c);
    let mut pairs = vec![(half, half)];
    if (0.75..1.).contains(&c) {
        let root = (4. * c - 3.).sqrt();
        for t in [root, -root] {
            let u = 0.5 * (1. + t);
            pairs.push((u, 1. - u));
        }
    }
    for (u, v) in pairs {
        if u.min(v) < 1e-8 {
            continue;
        }
        let Some(m) = seam(a, b, u, v) else {
            continue;
        };
        let same = |s, t| Edge::support(s, t).is_ok_and(|e| circle.same(&e));
        if same(vertex(a, u), vertex(m, v)) && same(vertex(m, v), vertex(b, 0.)) {
            let mut out = Polyline::new_closed();
            out.add(a[0], a[1], u);
            out.add(m[0], m[1], v);
            out.add(b[0], b[1], 0.);
            return Some(out);
        }
    }
    None
}

// Express the join in the basis (B-A, perp(B-A)). Form the rational
// numerator first to avoid cancellation at a translated origin.
fn seam(a: XY, b: XY, u: f64, v: f64) -> Option<XY> {
    let (u, v) = (d(u), d(v));
    let uv = &u * &v;
    let den = &(&u + &v) * &(&d(1.) - &uv);
    let along = &u * &(&d(1.) - &v.sq());
    let normal = &d(-2.) * &uv;
    let base = a.map(d);
    let dir = minus(&b.map(d), &base);
    let rot = perp(&dir);
    let coord = |i: usize| {
        let n = &(&(&base[i] * &den) + &(&along * &dir[i])) + &(&normal * &rot[i]);
        rounded(&n, &d(0.), &d(0.), &den).ok()
    };
    Some([coord(0)?, coord(1)?])
}

fn range(p: &[[f64; 3]], chord: [XY; 2]) -> Option<Range> {
    let [a, b] = endpoints(p);
    let (x, y) = if chord == [a, b] {
        (p[0][2], -p[1][2])
    } else if chord == [b, a] {
        (p[1][2], -p[0][2])
    } else {
        return disk_range(&support(p)?, chord);
    };
    (x != y).then_some((x.min(y), x.max(y)))
}

fn ring([a, b]: [XY; 2], (l, h): Range) -> Polyline {
    let mut p = Polyline::new_closed();
    p.add(a[0], a[1], h);
    p.add(b[0], b[1], -l);
    p
}

fn combine(op: &str, (a, b): Range, (c, e): Range) -> Vec<Range> {
    match op {
        "intersection" => vec![(a.max(c), b.min(e))],
        "union" if b < c || e < a => vec![(a, b), (c, e)],
        "union" => vec![(a.min(c), b.max(e))],
        _ => vec![(a, b.min(c)), (a.max(e), b)],
    }
}

// The only new vertices accepted here are exact points on both supports.
// Collinear clipping edges are checked separately with exact incidence.
fn intersections(one: &Polyline, two: &Polyline) -> Option<[XY; 2]> {
    let mut points = Vec::new();
    for (a, b) in one.iter_segments() {
        for (c, e) in two.iter_segments() {
            for p in exact_events(a, b, c, e).ok()? {
                if !points.contains(&p) {
                    points.push(p)
                }
            }
        }
    }
    points.try_into().ok()
}

fn two(req: &Request, p: &[Polyline]) -> Option<Output> {
    let (a, b) = (&req.contours[0], &req.contours[1]);
    let mut chord = endpoints(a);
    let mut ranges = range(a, chord).zip(range(b, chord));
    if ranges.is_none() {
        chord = endpoints(b);
        ranges = range(a, chord).zip(range(b, chord));
    }
    if ranges.is_none() {
        // Intersect the original semicircles, never approximate split arcs.
        if !a.iter().chain(b).all(|r| r[2].abs() == 1.) || support(a)?.same(&support(b)?) {
            return None;
        }
        chord = intersections(&p[0], &p[1])?;
        ranges = range(a, chord).zip(range(b, chord));
    }
    let (x, y) = ranges?;
    let mut result = Vec::new();
    for (l, h) in combine(&req.operation, x, y) {
        if l < h {
            result.push((ring(chord, (l, h)), false, 0.));
        }
    }
    Some(result)
}

// Strict containment of a circle by the left half-plane of an edge.
// The centre is -l/(2k), with squared radius (l·l-4km)/(2k)^2.
fn contains(a: PlineVertex, b: PlineVertex, c: &Edge) -> bool {
    let start = xy(a).map(d);
    let dir = minus(&xy(b).map(d), &start);
    let t = scale(&start, &(&c.k + &c.k));
    let q = [(&c.l[0] + &t[0]).neg(), (&c.l[1] + &t[1]).neg()];
    let side = cross(&dir, &q);
    let rr = &dot(&c.l, &c.l) - &(&d(4.) * &(&c.k * &c.m));
    side.sign > 0 && (&side.sq() - &(&rr * &dot(&dir, &dir))).sign > 0
}

fn convex(req: &Request, p: &[Polyline], i: usize, level: &mut u8) -> Option<Output> {
    let raw = &req.contours[i];
    let poly = &p[1 - i];
    if poly.vertex_count() > 62 || poly.iter_vertexes().any(|v| v.bulge != 0.) {
        return None;
    }
    let [a, b] = pair(raw);
    let mut circles = Vec::new();
    for (s, t) in [(a, b), (b, a)] {
        if s.bulge != 0. {
            circles.push(Edge::support(s, t).ok()?)
        }
    }
    if circles.is_empty() {
        return None;
    }
    let mut cut = None;
    for (j, (s, t)) in poly.iter_segments().enumerate() {
        if crate::turn(s, t, poly.at((j + 2) % poly.vertex_count()), level) != Ordering::Greater {
            return None;
        }
        if !circles.iter().all(|c| contains(s, t, c)) {
            if cut.is_some() {
                return None;
            }
            cut = Some((s, t));
        }
    }
    if let Some((s, t)) = cut {
        // A single active half-plane cuts a disk. The line must actually
        // contain both exact intersections and every other side is inactive.
        if req.operation != "intersection" || !raw.iter().all(|v| v[2].abs() == 1.) {
            return None;
        }
        let mut chord = intersections(&p[i], poly)?;
        let line = Edge::new(s, t).ok()?;
        for point in chord {
            if cross(&line.dir, &minus(&point.map(d), &line.start)).sign != 0 {
                return None;
            }
        }
        if dot(&line.dir, &minus(&chord[1].map(d), &chord[0].map(d))).sign < 0 {
            chord.swap(0, 1)
        }
        let (k, _) = disk_range(&support(raw)?, chord)?;
        return Some(vec![(ring(chord, (k, 0.)), false, 0.)]);
    }
    let chord = endpoints(raw);
    let inside = ring(chord, range(raw, chord)?);
    let outside = (poly.clone(), false, 0.);
    Some(match req.operation.as_str() {
        "intersection" => vec![(inside, false, 0.)],
        "union" => vec![outside],
        _ if i == 0 => vec![],
        _ => vec![outside, (inside, true, 0.)],
    })
}

pub(crate) fn boolean(req: &Request, p: &[Polyline], level: &mut u8) -> Option<Output> {
    let result = match (req.contours[0].len(), req.contours[1].len()) {
        (2, 2) => two(req, p)?,
        (2, _) => convex(req, p, 0, level)?,
        (_, 2) => convex(req, p, 1, level)?,
        _ => return None,
    };
    if !req.contours.iter().flatten().any(|v| v[2].abs() > 1.)
        && !result
            .iter()
            .any(|(p, _, _)| p.iter_vertexes().any(|v| v.bulge.abs() > 1.))
    {
        return None;
    }
    *level = 4;
    Some(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_active_half_plane_has_two_exact_complements() {
        let disk = ring([[-0.78125, -0.78125], [0.78125, -0.78125]], (-1., 1.));
        let clip = |x| {
            let mut p = Polyline::new_closed();
            for [a, b] in [[-2., -1.], [x, -1.], [x, 1.], [-2., 1.]] {
                p.add(a, b, 0.);
            }
            p
        };
        let upper = clip_disk(&[clip(2.), disk.clone()], "intersection", &mut 2).unwrap();
        assert_eq!(upper.vertex_count(), 3);
        assert_eq!(xy(upper.at(1)), [0., 0.]);
        assert_eq!(upper.at(0).bulge, 0.5);
        let lower = clip_disk(&[disk.clone(), clip(2.)], "difference", &mut 2).unwrap();
        assert_eq!(lower.at(0).bulge, 0.75);
        assert!(clip_disk(&[clip(2.), disk.clone()], "difference", &mut 2).is_none());
        assert!(clip_disk(&[disk.clone(), clip(0.5)], "intersection", &mut 2).is_none());
        assert!(clip_disk(&[disk, clip(2.)], "union", &mut 2).is_none());
    }
    #[test]
    fn exact_complements_ignore_diameter_seams_and_decline_nearby_circles() {
        let disk = ring(
            [[-2.44140625, -2.44140625], [2.44140625, -2.44140625]],
            (-1., 1.),
        );
        let line = [[-2.34375, -3.125], [2.34375, -3.125]];
        let segment = |k| ring(line, (0., k));
        let cap = complement(&[disk.clone(), segment(0.75)], &mut 2).unwrap();
        assert_eq!(cap.vertex_count(), 3);
        assert_eq!(xy(cap.at(1)), [0., 0.]);
        assert_eq!(cap.at(0).bulge, 0.5);
        assert_eq!(cap.at(1).bulge, 0.5);
        let low = complement(&[disk.clone(), cap], &mut 2).unwrap();
        assert_eq!(low.vertex_count(), 2);
        assert_eq!(low.at(0).bulge, 0.75);
        for k in [0.75_f64.next_down(), 0.75_f64.next_up()] {
            assert!(complement(&[disk.clone(), segment(k)], &mut 2).is_none());
        }
    }
    #[test]
    fn complementary_bulges_must_share_an_exact_circle() {
        let mut arc = [[-1., 0., 3.], [1., 0., 1. / 3.]];
        assert_eq!(arc[0][2] * arc[1][2], 1.);
        assert!(support(&arc).is_none());
        arc[0][2] = 128.;
        arc[1][2] = 1. / 128.;
        let circle = support(&arc).unwrap();
        assert_eq!(
            disk_range(&circle, endpoints(&arc)),
            Some((-1. / 128., 128.))
        );
    }

    #[test]
    fn a_shared_major_span_leaves_one_crescent_without_a_hole() {
        let result = crate::run_geometry(Request {
            operation: "difference".into(),
            distance: None,
            tolerance: 1e-7,
            contours: vec![
                vec![[-256., 0., 128.], [256., 0., 128.]],
                vec![[-16385., -16383., 1.], [16385., -16383., 1.]],
            ],
        })
        .unwrap();
        assert_eq!(result.contours.len(), 1);
        let r = &result.contours[0];
        assert!(!r.hole);
        assert_eq!(r.vertices, vec![[-256., 0., -1. / 128.], [256., 0., 128.]]);
    }
}
