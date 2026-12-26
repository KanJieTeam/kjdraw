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

#[cfg(test)]
mod tests {
    use super::*;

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
