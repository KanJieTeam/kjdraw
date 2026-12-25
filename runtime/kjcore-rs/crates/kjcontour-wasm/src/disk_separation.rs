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

#[path = "disk_clip.rs"]
mod clip;

pub(super) fn intersection(
    plines: &[Polyline],
    request: &super::Request,
    origin: [f64; 2],
    level: &mut u8,
) -> Result<Option<Vec<(Polyline, bool, f64)>>, String> {
    if request.operation != "intersection"
        || request.contours.iter().flatten().any(|v| v[2].abs() > 1.)
    {
        return Ok(None);
    }
    let [a, b] = plines else { return Ok(None) };
    let (circle, ring) = match (disk(a), disk(b)) {
        (true, false) => (a, b),
        (false, true) => (b, a),
        _ => return Ok(None),
    };
    if certified(circle, ring) {
        *level = (*level).max(3);
        return Ok(Some(Vec::new()));
    }
    if let Some(answer) = clip::crescent(circle, ring, origin, request.tolerance) {
        *level = (*level).max(3);
        let (boundary, error) = answer?;
        return Ok(Some(vec![(boundary, false, error)]));
    }
    Ok(None)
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
    // A candidate normal can be rounded arbitrarily: only outward-rounded
    // projections decide whether it works. The farthest vertex normal catches
    // rotated crescents for which none of the four axis tests succeeds.
    let (nx, ny) = ring
        .iter_vertexes()
        .map(|v| (2. * v.x - p.x - q.x, 2. * v.y - p.y - q.y))
        .max_by(|(x, y), (u, v)| (x * x + y * y).total_cmp(&(u * u + v * v)))
        .unwrap();
    let mut oblique = true;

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
        if oblique {
            let (nx, ny) = (point(nx), point(ny));
            let d0 = weight * (nx * x + ny * y);
            let d1 = point(0.5) * (nx * mx + ny * my);
            let d2 = weight * (nx * u + ny * v);
            oblique = d0.lo > 0. && d2.lo > 0. && (d1.lo >= 0. || (d0 * d2 - d1 * d1).lo > 0.);
        }
        if !oblique && !sides.iter().any(|s| *s) {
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

    fn shoulder_case(n: i32, straight: bool, dx: f64, dy: f64, o: f64) -> Request {
        let h = 13.856406465172768 - f64::from(n) * 2.0_f64.powi(-26);
        let k = 0.5773502691896257;
        let s = if straight { 0. } else { k };
        let z = if straight { -32. } else { -16. };
        let vertex = |x: f64, y: f64, k: f64| [o + dx * x - dy * y, dy * x + dx * y - o, k];
        Request {
            operation: "intersection".into(),
            contours: vec![
                vec![vertex(8., h, s), vertex(z, 0., s), vertex(8., -h, -k)],
                vec![vertex(0., 0., 1.), vertex(32., 0., 1.)],
            ],
            tolerance: 1e-7,
            distance: None,
        }
    }

    #[test]
    fn oblique_separation_does_not_mask_a_sub_tolerance_overlap() {
        for (x, y) in [(1., 0.), (1., 1.), (-5., 6.), (3., 4.)] {
            for o in [0., 99_000_000.] {
                let separated = run_geometry(shoulder_case(0, false, x, y, o)).unwrap();
                assert!(separated.contours.is_empty());
                assert_eq!(separated.validation.unwrap().escalation_level, 3);
                // CGAL area for (1,0) is 5.714576616e-7. The tiny shoulder
                // bulges cannot round-trip through the current input contract.
                let mut overlap = shoulder_case(2, false, x, y, o);
                overlap.contours.reverse();
                let error = run_geometry(overlap).unwrap_err();
                assert!(error.contains("Nonempty disk intersection"), "{error}");
            }
        }
    }

    #[test]
    fn resolved_shoulders_retain_native_curves_in_both_frames() {
        for straight in [false, true] {
            for (x, y) in [(1., 0.), (1., 1.), (3., 4.), (-5., 6.)] {
                for o in [0., 99_000_000.] {
                    let mut request = shoulder_case(64, straight, x, y, o);
                    request.contours[0].rotate_left(1);
                    if x < 0. {
                        request.contours.reverse();
                    }
                    let result = run_geometry(request).unwrap();
                    assert_eq!(result.contours.len(), 1);
                    let contour = &result.contours[0];
                    assert!(!contour.hole && contour.area > 0.);
                    assert_eq!(contour.vertices.len(), 4);
                    assert_eq!(
                        contour.vertices.iter().filter(|v| v[2] != 0.).count(),
                        if straight { 2 } else { 4 }
                    );
                    let mut level = 2;
                    crate::read_contour(&contour.vertices, 1e-7, &mut level, true).unwrap();
                    if !straight && x == 1. && y == 0. && o == 0. {
                        assert!((contour.area - 2.15381643e-5).abs() < 1e-11);
                    }
                }
            }
        }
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

    #[test]
    fn directed_writeback_preserves_a_disk_cut_when_nearest_rounding_overlaps() {
        let x = 99_000_000.;
        let disk = |cx: f64| vec![[cx - 2., -x, 1.], [cx + 2., -x, 1.]];
        let run = |op: &str, a| {
            run_geometry(Request {
                operation: op.into(),
                contours: vec![a, disk(x + 2.)],
                distance: None,
                tolerance: 1e-7,
            })
            .unwrap()
        };
        let cut = run("difference", disk(x));
        assert!(cut.validation.unwrap().max_translation_error <= 1e-7);
        assert!(run("intersection", cut.contours[0].vertices.clone())
            .contours
            .is_empty());
    }
}
