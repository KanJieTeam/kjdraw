//! Compare the open gap between two facing concave arc interiors
//! against twice the erosion. The endpoints and bulges are binary64
//! values and the sign never depends on a rounded circle center.
use super::{cross, d, dot, minus, scale, xy, Edge, Pair, PlineVertex, D};

fn facing(e: &Edge, b: PlineVertex, dir: &Pair) -> bool {
    let w = &d(2.) * &e.k;
    let u = minus(&scale(&e.start, &w), &scale(&e.l, &d(-1.)));
    let v = minus(&scale(&xy(b).map(d), &w), &scale(&e.l, &d(-1.)));
    cross(&u, dir).sign < 0 && cross(dir, &v).sign < 0
}

pub(crate) fn clearance(
    a: PlineVertex,
    b: PlineVertex,
    c: PlineVertex,
    f: PlineVertex,
    erosion: f64,
) -> Option<i8> {
    if a.bulge >= 0. || c.bulge >= 0. || erosion < 0. {
        return None;
    }
    let p = Edge::new(a, b).ok()?;
    let q = Edge::new(c, f).ok()?;
    // Homogeneous center -l/(2k). Put both radii and the distance
    // between centers over the same positive denominator.
    let w = &(&d(2.) * &p.k) * &q.k;
    let x = scale(&p.l, &q.k);
    let y = scale(&q.l, &p.k);
    let dir = minus(&x, &y);
    if !facing(&p, b, &dir) || !facing(&q, f, &minus(&y, &x)) {
        return None;
    }
    let radius = |v: &Pair, e: &Edge| -> D {
        let r = minus(&scale(&e.start, &w), &scale(v, &d(-1.)));
        dot(&r, &r)
    };
    let aa = radius(&x, &p);
    let bb = radius(&y, &q);
    let cc = dot(&dir, &dir);
    let kk = (&w * &d(2. * erosion)).sq();
    // sqrt(C) - K > sqrt(A) + sqrt(B). Check each side before
    // squaring. With T=C+K^2-A-B, the remaining inequality is
    // T > 2 sqrt(K^2 C) + 2 sqrt(AB).
    if (&cc - &kk).sign <= 0 {
        return Some(-1);
    }
    let t = &(&(&cc + &kk) - &aa) - &bb;
    if t.sign <= 0 {
        return Some(-1);
    }
    let u = &kk * &cc;
    let v = &aa * &bb;
    let z = &t.sq() - &(&d(4.) * &(&u + &v));
    if z.sign < 0 {
        return Some(-1);
    }
    Some((&z.sq() - &(&d(64.) * &(&u * &v))).sign)
}

fn normal(x: PlineVertex, y: PlineVertex, k: f64) -> Pair {
    let chord = minus(&xy(y).map(d), &xy(x).map(d));
    let sine = d(2. * k);
    let cosine = &d(1.) - &d(k).sq();
    let longitudinal = scale(&chord, &sine);
    let transverse = scale(&super::perp(&chord), &cosine);
    [
        &longitudinal[0] + &transverse[0],
        &longitudinal[1] + &transverse[1],
    ]
}

pub(crate) fn clockwise(a: PlineVertex, p: PlineVertex, b: PlineVertex) -> bool {
    cross(&normal(a, p, -a.bulge), &normal(p, b, p.bulge)).sign < 0
}

// At a join of opposite curvatures, the distance between the two
// normal offsets can exceed floating-point noise while the sagitta
// of the joining arc stays below the error budget. These short spans can
// pass the upstream slice constructor but fail its separate debug
// validator. Use the exact squared sine for dispatch only. For a turn
// below pi/2, d * |u-v|^2 <= 2d sin^2(theta) on the unit normals.
pub(crate) fn sensitive(
    a: PlineVertex,
    p: PlineVertex,
    b: PlineVertex,
    erosion: f64,
    eps: f64,
) -> bool {
    if a.bulge.signum() == p.bulge.signum() {
        return false;
    }
    let u = normal(a, p, -a.bulge);
    let v = normal(p, b, p.bulge);
    if dot(&u, &v).sign <= 0 {
        return false;
    }
    let s = cross(&u, &v).sq();
    let m = &dot(&u, &u) * &dot(&v, &v);
    let noise = d(512. * f64::EPSILON).sq();
    (&s - &(&noise * &m)).sign > 0 && (&(&s * &d(16. * erosion)) - &(&m * &d(eps))).sign <= 0
}
// Both adjacent convex parallels have vanished. A re-entrant
// vertex p would still offer a radius-d join between the inward
// normals. Prove that one source vertex blocks that entire join.
// For w = witness - p and unit normal n, the blocking condition
// is 2 d (w . n) > |w|^2. If it holds at both ends it holds for
// every normalized convex combination on their shorter arc.
pub(crate) fn blocked_join(
    a: PlineVertex,
    p: PlineVertex,
    b: PlineVertex,
    witness: PlineVertex,
    erosion: f64,
) -> bool {
    let u = normal(a, p, -a.bulge);
    let v = normal(p, b, p.bulge);
    if cross(&u, &v).sign >= 0 {
        return false;
    }
    let w = minus(&xy(witness).map(d), &xy(p).map(d));
    let norm = dot(&w, &w).sq();
    let blocks = |n: &Pair| {
        let t = &d(2. * erosion) * &dot(&w, n);
        t.sign > 0 && (&t.sq() - &(&norm * &dot(n, n))).sign > 0
    };
    blocks(&u) && blocks(&v)
}

// Sign of (m+n sqrt(A)) + (u+v sqrt(A)) sqrt(B). Only square
// when the terms have opposite signs, keeping both equality cases.
fn two_roots([m, n, u, v]: &[D; 4], a: &D, b: &D) -> i8 {
    let p = super::sign(m, n, a);
    let q = super::sign(u, v, a);
    if p == 0 {
        return q;
    }
    if q == 0 || p == q {
        return p;
    }
    let base = &(&m.sq() + &(&n.sq() * a)) - &(&(&u.sq() + &(&v.sq() * a)) * b);
    let slope = &d(2.) * &(&(m * n) - &(&(u * v) * b));
    p * super::sign(&base, &slope, a)
}

// Compare the coordinate to dyadic candidates. The final midpoint test
// handles ties to even, including a possible zero or subnormal result.
fn cut_coordinate(compare: impl Fn(&D) -> i8) -> Option<f64> {
    let direction = compare(&D::default());
    if direction == 0 {
        return Some(0.);
    }
    let value = |bits| f64::from_bits(bits) * direction as f64;
    let (mut lo, mut hi) = (0u64, f64::MAX.to_bits());
    while hi - lo > 1 {
        let mid = lo + (hi - lo) / 2;
        match direction * compare(&d(value(mid))) {
            0 => return Some(value(mid)),
            1 => lo = mid,
            _ => hi = mid,
        }
    }
    if hi == f64::MAX.to_bits() && direction * compare(&d(value(hi))) > 0 {
        return None;
    }
    let midpoint = &(&d(value(lo)) + &d(value(hi))) * &d(0.5);
    let side = direction * compare(&midpoint);
    Some(value(if side > 0 || (side == 0 && lo & 1 == 1) {
        hi
    } else {
        lo
    }))
}

// Intersect the two growing supports in the same homogeneous frame as
// clearance. The caller checks facing, then clips to both directed sweeps.
// The first point is left of the line from the first center to the second.
// A tangent returns the same point twice. Never collapse two distinct cuts.
pub(crate) fn cuts(
    a: PlineVertex,
    b: PlineVertex,
    c: PlineVertex,
    f: PlineVertex,
    erosion: f64,
) -> Option<[[f64; 2]; 2]> {
    let p = Edge::new(a, b).ok()?;
    let q = Edge::new(c, f).ok()?;
    let w = &(&d(2.) * &p.k) * &q.k;
    let x = scale(&p.l, &q.k);
    let y = scale(&q.l, &p.k);
    let dir = minus(&x, &y);
    let cc = dot(&dir, &dir);
    if w.sign == 0 || cc.sign == 0 {
        return None;
    }
    let radius = |v: &Pair, e: &Edge| -> D {
        let r = minus(&scale(&e.start, &w), &scale(v, &d(-1.)));
        dot(&r, &r)
    };
    let aa = radius(&x, &p);
    let bb = radius(&y, &q);
    let k = &w * &d(erosion);
    let h = &d(2.) * &k;
    // R = sqrt(A) + K, S = sqrt(B) + K. In the basis
    // [1, sqrt(A), sqrt(B), sqrt(AB)], T = C + R^2 - S^2
    // has coefficients [t, h, -h, 0]. Form delta = 4 C R^2 - T^2.
    let t = &(&cc + &aa) - &bb;
    let twice = &d(2.) * &cc;
    let four = &d(4.) * &cc;
    let sum = &aa + &bb;
    let linear = &(&d(2.) * &t) * &h;
    let delta = [
        &(&four * &(&aa + &k.sq())) - &(&t.sq() + &(&h.sq() * &sum)),
        &(&four * &h) - &linear,
        linear,
        &d(2.) * &h.sq(),
    ];
    let sign = |z: &[D; 4]| two_roots(z, &aa, &bb);
    let kind = sign(&delta);
    if kind < 0 {
        return None;
    }
    let denominator = &twice * &w;
    let normal = super::perp(&dir);
    let mut points = [[0.; 2]; 2];
    for i in 0..2 {
        // X = (-2 C x + T dir +/- sqrt(delta) perp(dir)) / (2 C w).
        let constant = &(&t * &dir[i]) - &(&twice * &x[i]);
        let slope = &h * &dir[i];
        let opposite = slope.clone().neg();
        let scaled = delta.each_ref().map(|z| z * &normal[i].sq());
        let fixed = &(&slope.sq() * &sum) - &scaled[0];
        let mixed = &(&d(-2.) * &slope.sq()) - &scaled[3];
        for side in 0..2 {
            let orientation = if side == 0 {
                normal[i].sign
            } else {
                -normal[i].sign
            };
            if side == 1 && (kind == 0 || orientation == 0) {
                points[side][i] = points[0][i];
                continue;
            }
            points[side][i] = cut_coordinate(|candidate| {
                let m = &constant - &(candidate * &denominator);
                let s = sign(&[m.clone(), slope.clone(), opposite.clone(), D::default()]);
                if kind == 0 || orientation == 0 || s == orientation {
                    return s;
                }
                if s == 0 {
                    return orientation;
                }
                // Opposite signs. Compare (m+slope*(sqrt(A)-sqrt(B)))^2
                // to normal[i]^2 * delta without rounding either term.
                let u = &(&d(2.) * &m) * &slope;
                s * sign(&[
                    &m.sq() + &fixed,
                    &u - &scaled[1],
                    &u.neg() - &scaled[2],
                    mixed.clone(),
                ])
            })?;
        }
    }
    (kind == 0 || points[0] != points[1]).then_some(points)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn facing_cuts_round_after_resolving_the_discriminant() {
        let a = PlineVertex::new(7., -10., -0.5);
        let b = PlineVertex::new(7., 10., 0.);
        let c = PlineVertex::new(-7., 10., -0.5);
        let f = PlineVertex::new(-7., -10., 0.);
        let solve = |d| cuts(a, b, c, f, d);
        assert!(solve(2f64.next_down()).is_none());
        assert_eq!(solve(2.), Some([[0., 0.]; 2]));
        let d = 2f64.next_up();
        assert_eq!(12.5 + d, 14.5);
        // The true squared height is (d-2)(d+27). The endpoints below
        // were rounded separately from an independent decimal reference.
        let h = 1.1348386266624791e-7;
        assert_eq!(solve(d), Some([[0., -h], [0., h]]));
        assert_eq!(cuts(c, f, a, b, d), Some([[0., h], [0., -h]]));
    }

    #[test]
    fn cut_rounding_uses_both_neighbours_at_the_subnormal_boundary() {
        let least = f64::from_bits(1);
        for sign in [-1., 1.] {
            for (ticks, even) in [(1., 0.), (3., 2.), (5., 2.), (7., 4.)] {
                let value = &d(least * sign * ticks) * &d(0.5);
                assert_eq!(
                    cut_coordinate(|x| (&value - x).sign),
                    Some(even * least * sign)
                );
            }
        }
    }

    #[test]
    fn a_corner_join_requires_one_strict_witness_for_both_ends() {
        let a = PlineVertex::new(0., 2., 1.);
        let p = PlineVertex::new(0., 0., 1.);
        let b = PlineVertex::new(2., 0., 1.);
        let test = |x, y| blocked_join(a, p, b, PlineVertex::new(x, y, 0.), 1.);
        assert!(test(0.5, 0.5));
        assert!(!test(1., 1.));
        assert!(!test(0.5, -0.5));
        assert!(!test(0., 0.));
    }

    #[test]
    fn the_written_gap_keeps_its_sign_at_adjacent_distances() {
        let a = PlineVertex::new(-2., 1., -1.);
        let b = PlineVertex::new(-2., -1., 0.);
        let c = PlineVertex::new(2., -1., -1.);
        let f = PlineVertex::new(2., 1., 0.);
        let sign = |d| clearance(a, b, c, f, d);
        assert_eq!(sign(1f64.next_down()), Some(1));
        assert_eq!(sign(1.), Some(0));
        assert_eq!(sign(1f64.next_up()), Some(-1));
    }
}
