//! Sufficient certificate for an empty regularized intersection between a
//! disk and a line/arc ring. No tolerance-based snapping or arc flattening.
use super::{PlineSource, Polyline};
use std::ops::{Add, Mul, Sub};

// Outward rounding on every arithmetic operation. Validated coordinates
// and |bulge| <= 1 keep even the squared coefficients far below overflow.
#[derive(Clone, Copy)]
struct Range {
    lo: f64,
    hi: f64,
}

fn point(x: f64) -> Range {
    Range { lo: x, hi: x }
}

impl Add for Range {
    type Output = Self;
    fn add(self, b: Self) -> Self {
        Self {
            lo: (self.lo + b.lo).next_down(),
            hi: (self.hi + b.hi).next_up(),
        }
    }
}

impl Sub for Range {
    type Output = Self;
    fn sub(self, b: Self) -> Self {
        Self {
            lo: (self.lo - b.hi).next_down(),
            hi: (self.hi - b.lo).next_up(),
        }
    }
}

impl Mul for Range {
    type Output = Self;
    fn mul(self, b: Self) -> Self {
        let p = [
            self.lo * b.lo,
            self.lo * b.hi,
            self.hi * b.lo,
            self.hi * b.hi,
        ];
        Self {
            lo: p.into_iter().fold(f64::INFINITY, f64::min).next_down(),
            hi: p.into_iter().fold(f64::NEG_INFINITY, f64::max).next_up(),
        }
    }
}

fn disk(p: &Polyline) -> bool {
    p.vertex_count() == 2 && p.at(0).bulge == 1.0 && p.at(1).bulge == 1.0
}

pub(super) fn certified(a: &Polyline, b: &Polyline) -> bool {
    let (circle, ring) = match (disk(a), disk(b)) {
        (true, false) => (a, b),
        (false, true) => (b, a),
        _ => return false,
    };
    let (p, q) = (circle.at(0), circle.at(1));
    // Work in doubled coordinates relative to the disk centre.
    let cx = point(p.x) + point(q.x);
    let cy = point(p.y) + point(q.y);
    let dx = point(p.x) - point(q.x);
    let dy = point(p.y) - point(q.y);
    let r2 = dx * dx + dy * dy;
    let mut sides = [true; 4];
    for (a, b) in ring.iter_segments() {
        let x = point(2. * a.x) - cx;
        let y = point(2. * a.y) - cy;
        let u = point(2. * b.x) - cx;
        let v = point(2. * b.y) - cy;
        let k = point(a.bulge);
        let weight = point(1.) + k * k;
        let middle = point(1.) - k * k;
        let tx = k * (v - y);
        let ty = k * (x - u);

        // For A=(x,y), B=(u,v) and T=k*(v-y,x-u), the arc is a rational
        // quadratic. Endpoint weights are w=1+k², middle weight m=1-k²
        // and its middle homogeneous numerator is m*(A+B)/2 + T.
        // If all three numerators lie in one common open half-plane, the
        // ring cannot enclose the disk centre. Each B is the next edge's A.
        let mx = middle * (x + u) + point(2.) * tx;
        let my = middle * (y + v) + point(2.) * ty;
        sides[0] &= x.lo > 0. && mx.lo > 0.;
        sides[1] &= x.hi < 0. && mx.hi < 0.;
        sides[2] &= y.lo > 0. && my.lo > 0.;
        sides[3] &= y.hi < 0. && my.hi < 0.;
        if !sides.iter().any(|s| *s) {
            return false;
        }

        // Multiplying the power |arc(t)|²-r² by the positive rational
        // denominator leaves a quadratic in Bernstein form, also for k=0.
        // For positive endpoints, c0*(1-t)²+2*c1*t*(1-t)+c2*t² is strictly
        // positive on [0,1] if c1>=0 or c0*c2>c1². Ambiguity falls through.
        let c0 = weight * (x * x + y * y - r2);
        let c2 = weight * (u * u + v * v - r2);
        if c0.lo <= 0. || c2.lo <= 0. {
            return false;
        }
        let c1 = middle * (x * u + y * v - r2) + (x + u) * tx + (y + v) * ty;
        if c1.lo < 0. && (c0 * c2 - c1 * c1).lo <= 0. {
            return false;
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{run_geometry, Request};
    use cavalier_contours::polyline::PlineSourceMut;

    fn ring(rows: &[[f64; 3]]) -> Polyline {
        let mut p = Polyline::new_closed();
        for &[x, y, k] in rows {
            p.add(x, y, k)
        }
        p
    }

    #[test]
    fn rounded_crescent_is_strictly_outside_but_the_adjacent_overlap_is_not() {
        let h = 13.856406465172768;
        let k = 0.5773502691896257;
        let crescent = |h: f64| ring(&[[8., h, k], [-16., 0., k], [8., -h, -k]]);
        let circle = ring(&[[0., 0., 1.], [32., 0., 1.]]);
        assert!(certified(&crescent(h), &circle));
        assert!(certified(&circle, &crescent(h)));
        assert!(!certified(&crescent(8. * 3.0_f64.sqrt()), &circle));
        assert!(!certified(&crescent(h - 2.0_f64.powi(-25)), &circle));
    }

    #[test]
    fn vertices_outside_do_not_prove_boundary_or_interior_disjointness() {
        let circle = ring(&[[-1., 0., 1.], [1., 0., 1.]]);
        let rect = |x: f64| ring(&[[x, -2., 0.], [2., -2., 0.], [2., 2., 0.], [x, 2., 0.]]);
        assert!(certified(&rect(1.001), &circle));
        assert!(!certified(&rect(1.), &circle));
        assert!(!certified(&rect(0.9), &circle));
        assert!(!certified(&rect(-2.), &circle));
        // All vertices are outside, but a bowed edge reaches into the disk.
        assert!(!certified(
            &ring(&[[1.5, -2., 0.], [4., 0., 0.], [1.5, 2., 0.5]]),
            &circle
        ));
    }

    #[test]
    fn reintersect_large_coordinate_disk_after_difference() {
        let x = 99_000_000.;
        let disk = |cx: f64| vec![[cx - 16., -x, 1.], [cx + 16., -x, 1.]];
        let op = |name: &str, a, b| {
            run_geometry(Request {
                operation: name.into(),
                contours: vec![a, b],
                distance: None,
                tolerance: 1e-7,
            })
            .unwrap()
        };
        let cut = op("difference", disk(x), disk(x + 16.));
        assert_eq!(cut.contours.len(), 1);
        let b = disk(x + 16.);
        let crescent = cut.contours[0].vertices.clone();
        for (p, q) in [(crescent.clone(), b.clone()), (b, crescent)] {
            let result = op("intersection", p, q);
            assert_eq!(result.area, 0.);
            assert!(result.contours.is_empty());
            assert_eq!(result.validation.unwrap().escalation_level, 3);
        }
    }
}
