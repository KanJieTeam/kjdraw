//! Native booleans for disks represented by two opposing semicircles.
//! Classify the input disks independently of the proximity tolerance used to
//! stitch arbitrary arc arrangements. A narrow overlap need not be empty.
use super::*;

type Point = [f64; 2];
type Rings = Vec<(Polyline, bool, f64)>;

// A short, non-overlapping expansion ordered by increasing magnitude. Grow
// with error-free TwoSum and split each product with a fused multiply-add.
// The degree-four predicate is only evaluated for bounded input coordinates
// (see the exponent guard below). Square roots are deferred to construction.
#[derive(Clone, Default)]
struct Expansion(Vec<f64>);

impl Expansion {
    fn add(&mut self, mut x: f64) {
        if x == 0.0 {
            return;
        }
        let mut n = 0;
        for i in 0..self.0.len() {
            let a = self.0[i];
            let sum = a + x;
            let b = sum - a;
            let tail = a - (sum - b) + (x - b);
            if tail != 0.0 {
                self.0[n] = tail;
                n += 1;
            }
            x = sum;
        }
        self.0.truncate(n);
        if x != 0.0 {
            self.0.push(x);
        }
    }

    fn plus(mut self, b: &Self, sign: f64) -> Self {
        for &x in &b.0 {
            self.add(sign * x);
        }
        self
    }

    fn product(&self, b: &Self) -> Self {
        let mut p = Self::default();
        for &x in &self.0 {
            for &y in &b.0 {
                let high = x * y;
                p.add(x.mul_add(y, -high));
                p.add(high);
            }
        }
        p
    }

    fn value(&self) -> f64 {
        self.0.iter().sum()
    }

    fn norm2(v: &[Self; 2]) -> Self {
        v[0].product(&v[0]).plus(&v[1].product(&v[1]), 1.0)
    }
}

struct Disk {
    center: [Expansion; 2],
    radius2: Expansion,
}

impl Disk {
    fn new(p: &Polyline) -> Self {
        let (a, b) = (p.at(0), p.at(1));
        let half = |x: f64, y: f64| {
            let mut z = Expansion::default();
            z.add(x * 0.5);
            z.add(y * 0.5);
            z
        };
        Self {
            center: [half(a.x, b.x), half(a.y, b.y)],
            radius2: Expansion::norm2(&[half(a.x, -b.x), half(a.y, -b.y)]),
        }
    }

    fn at(&self, dir: Point, distance: f64) -> Point {
        std::array::from_fn(|i| dir[i].mul_add(distance, self.center[i].value()))
    }

    // Emit outgoing bulges. A major arc is split once at its axial extremum
    // so each piece is accepted by the native backend on the next edit.
    fn arc(
        &self,
        ring: &mut Polyline,
        start: Point,
        dir: Point,
        axial: f64,
        height: f64,
        sign: f64,
    ) -> Result<(), String> {
        let radius = self.radius2.value().sqrt();
        if axial >= 0.0 {
            let q = height / (radius + axial);
            if q < 1e-8 {
                return Err("Disk arc cannot preserve the native minimum bulge".into());
            }
            ring.add(start[0], start[1], sign * q.min(1.0));
        } else {
            let v = radius - axial;
            let q = sign * v / (v.hypot(height) + height);
            ring.add(start[0], start[1], q);
            let m = self.at(dir, radius);
            ring.add(m[0], m[1], q);
        }
        Ok(())
    }
}

fn is_disk(p: &Polyline) -> bool {
    p.vertex_count() == 2 && p.at(0).bulge.abs() == 1.0 && p.at(1).bulge == p.at(0).bulge
}

fn supported(p: &Polyline) -> bool {
    // Coordinates are bounded above by 1e9. With exponent >= -180, half
    // coordinates are multiples of 2^-233, so all nonzero product residuals
    // through degree four stay normal (at least 2^-932).
    p.iter_vertexes()
        .flat_map(|v| [v.x, v.y])
        .all(|x| x == 0.0 || x.abs() >= 2.0_f64.powi(-180))
}

struct Pair {
    a: Disk,
    b: Disk,
    delta: [Expansion; 2],
    d2: Expansion,
    dr: Expansion,
    discriminant: f64,
    relation: i8,
}

impl Pair {
    fn new(pa: &Polyline, pb: &Polyline) -> Self {
        let (a, b) = (Disk::new(pa), Disk::new(pb));
        let delta: [Expansion; 2] =
            std::array::from_fn(|i| b.center[i].clone().plus(&a.center[i], -1.0));
        let d2 = Expansion::norm2(&delta);
        let dr = a.radius2.clone().plus(&b.radius2, -1.0);
        // 4*d^2*h^2 = 4*r^2*s^2 - (d^2 - r^2 - s^2)^2. The sign distinguishes
        // two intersections from contact, containment and separation exactly.
        let q = d2.clone().plus(&a.radius2, -1.0).plus(&b.radius2, -1.0);
        let rs = a.radius2.product(&b.radius2);
        let discriminant = Expansion::default()
            .plus(&rs, 4.0)
            .plus(&q.product(&q), -1.0)
            .value();

        let relation = if discriminant > 0.0 {
            3
        } else if q.value() > 0.0 {
            if discriminant == 0.0 {
                2
            } else {
                1
            }
        } else if dr.value() == 0.0 {
            0
        } else {
            let kind = if discriminant == 0.0 { 5 } else { 4 };
            if dr.value() > 0.0 {
                kind
            } else {
                -kind
            }
        };
        Self {
            a,
            b,
            delta,
            d2,
            dr,
            discriminant,
            relation,
        }
    }
}

// If both diameters are horizontal (vertical), their endpoints already
// delimit the exact x (y) projections. Compare directly without recomputing
// centres or radii. A false result is inconclusive, including exact contact.
pub(super) fn separated(a: &Polyline, b: &Polyline) -> bool {
    if !is_disk(a) || !is_disk(b) {
        return false;
    }
    let (p, q, u, v) = (a.at(0), a.at(1), b.at(0), b.at(1));
    (p.y == q.y && u.y == v.y && (p.x.max(q.x) < u.x.min(v.x) || u.x.max(v.x) < p.x.min(q.x)))
        || (p.x == q.x
            && u.x == v.x
            && (p.y.max(q.y) < u.y.min(v.y) || u.y.max(v.y) < p.y.min(q.y)))
}

// 0 coincident, 1 disjoint, 2 externally tangent, 3 crossing,
// 4 strict containment, 5 internally tangent. Negative means B encloses A.
pub(super) fn relation(a: &Polyline, b: &Polyline) -> Option<i8> {
    if separated(a, b) {
        return Some(1);
    }
    (is_disk(a) && is_disk(b) && supported(a) && supported(b)).then(|| Pair::new(a, b).relation)
}

pub(super) fn boolean(
    plines: &[Polyline],
    operation: &str,
    eps: f64,
    level: &mut u8,
) -> Result<Option<Rings>, String> {
    let [pa, pb] = plines else { return Ok(None) };
    if !is_disk(pa) || !is_disk(pb) {
        return Ok(None);
    }
    if !supported(pa) || !supported(pb) {
        return Err("Disk predicate cannot preserve the input exponent range".into());
    }
    *level = (*level).max(3);
    let Pair {
        a,
        b,
        delta,
        d2,
        dr,
        discriminant,
        relation,
    } = Pair::new(pa, pb);
    let outer = |p: &Polyline| (p.clone(), false, 0.0);
    if relation != 3 {
        if matches!(relation, 1 | 2) {
            return Ok(Some(match operation {
                "union" => vec![outer(pa), outer(pb)],
                "intersection" => vec![],
                "difference" => vec![outer(pa)],
                _ => return Ok(None),
            }));
        }
        let (large, small) = if dr.value() >= 0.0 {
            (pa, pb)
        } else {
            (pb, pa)
        };
        return Ok(Some(match operation {
            "union" => vec![outer(large)],
            "intersection" => vec![outer(small)],
            "difference" if dr.value() > 0.0 => {
                if stable_area(pa) - stable_area(pb) <= eps * eps {
                    return Err("Disk difference cannot preserve positive annular area".into());
                }
                let mut hole = pb.clone();
                hole.invert_direction_mut();
                vec![outer(pa), (hole, true, 0.0)]
            }
            "difference" => vec![],
            _ => return Ok(None),
        }));
    }
    let d = d2.value().sqrt();
    let h = discriminant.sqrt() / (2.0 * d);
    let u = [delta[0].value() / d, delta[1].value() / d];
    let back = [-u[0], -u[1]];
    let ea = d2.clone().plus(&dr, 1.0).value() / (2.0 * d);
    let eb = d2.plus(&dr, -1.0).value() / (2.0 * d);
    let foot = if dr.value() == 0.0 {
        // Equal radii make the exact mid-point independent of operand order.
        std::array::from_fn(|i| a.center[i].clone().plus(&b.center[i], 1.0).value() * 0.5)
    } else if ea.abs() <= eb.abs() {
        a.at(u, ea)
    } else {
        b.at(back, eb)
    };
    let chord = |v: f64| [(-u[1]).mul_add(v, foot[0]), u[0].mul_add(v, foot[1])];
    let (p, m) = (chord(h), chord(-h));
    if (p[0] - m[0]).hypot(p[1] - m[1]) <= eps {
        return Err(
            "Disk intersection cannot preserve two distinct endpoints at this tolerance".into(),
        );
    }
    let mut ring = Polyline::new_closed();
    match operation {
        "intersection" => {
            a.arc(&mut ring, m, u, ea, h, 1.0)?;
            b.arc(&mut ring, p, back, eb, h, 1.0)?;
        }
        "union" => {
            a.arc(&mut ring, p, back, -ea, h, 1.0)?;
            b.arc(&mut ring, m, u, -eb, h, 1.0)?;
        }
        "difference" => {
            a.arc(&mut ring, p, back, -ea, h, 1.0)?;
            b.arc(&mut ring, m, back, eb, h, -1.0)?;
        }
        _ => return Ok(None),
    }
    if stable_area(&ring) <= eps * eps {
        return Err("Disk result cannot preserve positive overlap area at this tolerance".into());
    }
    Ok(Some(vec![(ring, false, 0.0)]))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn disk(x: f64, y: f64, r: f64) -> Polyline {
        let mut ring = Polyline::new_closed();
        ring.add(x - r, y, 1.0);
        ring.add(x + r, y, 1.0);
        ring
    }

    fn compute(pa: &Polyline, pb: &Polyline, operation: &str) -> Result<ResultGeometry, String> {
        run_geometry(Request {
            operation: operation.into(),
            tolerance: 1e-7,
            distance: None,
            contours: [pa, pb]
                .iter()
                .map(|p| p.iter_vertexes().map(|v| [v.x, v.y, v.bulge]).collect())
                .collect(),
        })
    }

    #[test]
    fn narrow_overlap_is_not_an_empty_intersection() {
        let gap = 2.0_f64.powi(-26);
        let a = disk(0., 0., 1.);
        let b = disk(2. - gap, 0., 1.);
        let lens = compute(&a, &b, "intersection").unwrap();
        assert_eq!(lens.validation.unwrap().escalation_level, 3);
        assert_eq!(lens.contours.len(), 1);
        // Equal radii, unit scale. The leading small-overlap term has
        // relative error O(gap). Also check the actual chord height.
        let leading = 4. / 3. * gap * gap.sqrt();
        assert!((lens.area - leading).abs() < leading * gap);
        let h = (gap * (1. - gap * 0.25)).sqrt();
        for [x, y, k] in &lens.contours[0].vertices {
            assert_eq!(*x, 1. - gap / 2.);
            assert!((y.abs() - h).abs() < 1e-15);
            assert!(*k > 0. && *k < 1.);
        }
        let separated = disk(2. + gap, 0., 1.);
        assert!(compute(&a, &separated, "intersection")
            .unwrap()
            .contours
            .is_empty());
        assert_eq!(compute(&a, &separated, "union").unwrap().contours.len(), 2);
        assert_eq!(compute(&a, &b, "union").unwrap().contours.len(), 1);
    }

    #[test]
    fn near_concentric_disks_keep_the_lens_and_both_crescents() {
        let shift = 2.0_f64.powi(-14);
        let a = disk(0., 0., 5.);
        let mut b = disk(0., shift, 5.);
        b.invert_direction_mut();
        let half = shift / 2.;
        let true_area = 50. * (half / 5.).acos() - shift * (25. - half * half).sqrt();
        let common = compute(&a, &b, "intersection").unwrap().area;
        assert!((common - true_area).abs() < 1e-12);
        for (left, right) in [(&a, &b), (&b, &a)] {
            let crescent = compute(left, right, "difference").unwrap();
            assert_eq!(crescent.contours.len(), 1);
            assert!((crescent.area + common - 25. * PI).abs() < 1e-12);
            assert!(crescent.contours[0].vertices.iter().any(|v| v[2] < 0.));
        }
    }

    #[test]
    fn touching_hole_and_open_cut_have_different_boundary_counts() {
        let a = disk(0., 0., 4.);
        let gap = 2.0_f64.powi(-26);
        for (x, code) in [(3. - gap, 4), (3., 5), (3. + gap, 3)] {
            let b = disk(x, 0., 1.);
            assert_eq!(relation(&a, &b), Some(code));
            let diff = compute(&a, &b, "difference").unwrap();
            assert_eq!(diff.contours.len(), if code == 3 { 1 } else { 2 });
            assert!((diff.area - 15. * PI).abs() < 1e-10);
            if code != 3 {
                assert!(diff.contours[1].hole);
                assert!(compute(&b, &a, "difference").unwrap().contours.is_empty());
            }
        }
    }

    #[test]
    fn oblique_diameters_and_exact_integer_boundary_relations() {
        let mut a = Polyline::new_closed();
        a.add(-3., -4., 1.);
        a.add(3., 4., 1.);
        let mut b = disk(0., 0., 5.);
        b.invert_direction_mut();
        assert_eq!(relation(&a, &b), Some(0));
        assert!(compute(&a, &b, "difference").unwrap().contours.is_empty());
        assert_eq!(relation(&a, &disk(3., 4., 10.)), Some(-5));
        assert_eq!(relation(&a, &disk(6., 8., 5.)), Some(2));
        // A displacement too small for a rounded squared distance to see
        // still changes exact contact into separation.
        assert_eq!(relation(&a, &disk(10., 2.0_f64.powi(-120), 5.)), Some(1));
        let mut ordinary = a.clone();
        ordinary.set(0, -3., -4., 0.25);
        assert_eq!(relation(&a, &ordinary), None);
        let unsupported = disk(10., 2.0_f64.powi(-200), 5.);
        assert!(boolean(&[a, unsupported], "intersection", 1e-7, &mut 2).is_err());
    }

    #[test]
    fn integer_distance_oracle_in_both_operand_orders() {
        for (r, s) in [(1i64, 1i64), (7, 3), (19, 23)] {
            for dx in 0..=43 {
                for dy in [0, 3, 5, 7] {
                    let t = dx * dx + dy * dy;
                    let near = (r - s) * (r - s);
                    let far = (r + s) * (r + s);
                    let expected = if t == 0 && r == s {
                        0
                    } else if t > far {
                        1
                    } else if t == far {
                        2
                    } else if t > near {
                        3
                    } else if t == near {
                        5 * (r - s).signum()
                    } else {
                        4 * (r - s).signum()
                    };
                    let a = disk(1e8, -1e8, r as f64);
                    let b = disk(1e8 + dx as f64, -1e8 + dy as f64, s as f64);
                    assert_eq!(relation(&a, &b), Some(expected as i8));
                    let reverse = if expected.abs() >= 4 {
                        -expected
                    } else {
                        expected
                    };
                    assert_eq!(relation(&b, &a), Some(reverse as i8));
                }
            }
        }
    }

    #[test]
    fn projection_filter_skips_only_definitely_separated_disks() {
        let x = 99_000_000.0;
        let ulp = 2.0_f64.powi(-26);
        let a = disk(x, 0., 7.);
        for (gap, expected) in [(ulp, true), (0.0, false), (-ulp, false)] {
            let mut b = disk(x + 14. + gap, 0., 7.);
            b.invert_direction_mut();
            assert_eq!(separated(&a, &b), expected);
            assert_eq!(separated(&b, &a), expected);
            assert_eq!(relation(&a, &b), Some(Pair::new(&a, &b).relation));
        }
        let vertical = |y: f64| {
            let mut p = Polyline::new_closed();
            p.add(x, y + 7., 1.);
            p.add(x, y - 7., 1.);
            p
        };
        assert!(separated(&vertical(x), &vertical(x + 14. + ulp)));
        assert!(!separated(&vertical(x), &vertical(x + 14.)));
        assert!(!separated(&a, &vertical(0.)));
        let mut oblique = Polyline::new_closed();
        oblique.add(x + 8., -4., 1.);
        oblique.add(x + 10., 4., 1.);
        assert!(!separated(&a, &oblique));
        assert_eq!(relation(&a, &oblique), Some(3));
        let mut other = disk(x + 20., 0., 7.);
        other.set(0, x + 13., 0., 0.5);
        assert!(!separated(&a, &other));
        assert_eq!(relation(&a, &other), None);
    }

    #[test]
    fn unresolved_nonempty_lens_is_refused() {
        let b = disk(2. - 2.0_f64.powi(-36), 0., 1.);
        let err = compute(&disk(0., 0., 1.), &b, "intersection").unwrap_err();
        assert!(err.contains("cannot preserve"));
    }
}
