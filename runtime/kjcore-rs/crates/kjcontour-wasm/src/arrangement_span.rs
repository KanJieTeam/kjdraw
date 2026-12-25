//! Directed line/arc spans for a split arrangement. Bulges may span more than PI.
use super::{PlineSource, PlineVertex, Polyline};

const UNCERTAIN: &str = "Arrangement cannot preserve an unambiguous boundary classification";
const PARAMETER: &str = "Arrangement cannot preserve a distinct parameter on the source edge";

// Evaluate (a+b + k*(c-d))/2. Retain the addition residuals through
// cancellation between the chord midpoint and the signed sagitta.
fn component(a: f64, b: f64, c: f64, d: f64, k: f64) -> f64 {
    fn sum(a: f64, b: f64) -> (f64, f64) {
        let s = a + b;
        let t = s - a;
        (s, (a - (s - t)) + (b - t))
    }
    let (m, e) = sum(a, b);
    let (v, f) = sum(c, -d);
    0.5 * (k.mul_add(v, m) + k.mul_add(f, e))
}

pub(super) fn midpoint(a: PlineVertex, b: PlineVertex) -> [f64; 2] {
    [
        component(a.x, b.x, b.y, a.y, a.bulge),
        component(a.y, b.y, a.x, b.x, a.bulge),
    ]
}

pub(super) fn bulge(k: f64, t0: f64, t1: f64) -> f64 {
    let dt = t1 - t0;
    if dt.abs() == 1.0 {
        k * dt
    } else {
        (k.atan() * dt).tan()
    }
}

pub(super) fn parameter(a: PlineVertex, b: PlineVertex, p: [f64; 2]) -> Result<f64, String> {
    let (dx, dy) = (b.x - a.x, b.y - a.y);
    let length = dx.hypot(dy);
    if !length.is_finite() || length == 0. || !a.bulge.is_finite() || a.bulge.abs() > 1e6 {
        return Err(PARAMETER.into());
    }
    if p == [a.x, a.y] {
        return Ok(0.);
    }
    if p == [b.x, b.y] {
        return Ok(1.);
    }
    let u = (p[0] - a.x).hypot(p[1] - a.y);
    let v = (p[0] - b.x).hypot(p[1] - b.y);
    let k = a.bulge.abs();
    // If alpha is half the total sweep, the two chords have lengths
    // proportional to sin(t*alpha) and sin((1-t)*alpha). Solve for
    // t*alpha using atan2, without constructing a distant circle center.
    let t = if k == 0. {
        u / (u + v)
    } else if k > 1. {
        // Avoid subtracting nearly equal k²-scaled chord lengths on
        // nearly complete circles. The angle from the initial tangent
        // to the secant is half the directed sweep. Use the nearer end.
        let angle = |x: f64, y: f64, sign: f64| {
            let dot = dx.mul_add(x, dy * y);
            let cross = dx.mul_add(y, -dy * x) * sign;
            let h = 1. - k * k;
            (2. * k)
                .mul_add(dot, h * cross)
                .atan2(h.mul_add(dot, -2. * k * cross))
                / (2. * k.atan())
        };
        if u <= v {
            angle(p[0] - a.x, p[1] - a.y, a.bulge.signum())
        } else {
            1. - angle(b.x - p[0], b.y - p[1], -a.bulge.signum())
        }
    } else {
        (2. * k * u).atan2((1. + k * k) * v + (1. - k * k) * u) / (2. * k.atan())
    };
    if !(0. < t && t < 1.) {
        return Err(PARAMETER.into());
    }
    // The chord ratio alone cannot distinguish a reflected point. Check
    // reconstructed displacement at machine precision on this input scale.
    let half = 2. * a.bulge.atan();
    let reach = if half == 0. {
        t
    } else {
        (t * half).sin() * (1. + k * k) / (2. * a.bulge)
    };
    let (s, c) = ((t - 1.) * half).sin_cos();
    let ex = reach.mul_add(dx * c - dy * s, a.x - p[0]);
    let ey = reach.mul_add(dx * s + dy * c, a.y - p[1]);
    let scale = length
        .max(length * k * 0.5)
        .max(a.x.abs())
        .max(a.y.abs())
        .max(b.x.abs())
        .max(b.y.abs());
    if !ex.is_finite() || !ey.is_finite() || ex.hypot(ey) > 128. * f64::EPSILON * scale {
        return Err(PARAMETER.into());
    }
    Ok(t)
}

// Outward intervals for chord orientation and the implicit circle power.
// A sign is used only if its whole enclosure is strictly on one side.
#[derive(Clone, Copy)]
struct Bound(f64, f64);

fn exact(x: f64) -> Bound {
    Bound(x, x)
}

impl std::ops::Sub for Bound {
    type Output = Self;
    fn sub(self, b: Self) -> Self {
        Self((self.0 - b.1).next_down(), (self.1 - b.0).next_up())
    }
}

impl std::ops::Mul for Bound {
    type Output = Self;
    fn mul(self, b: Self) -> Self {
        let p = [self.0 * b.0, self.0 * b.1, self.1 * b.0, self.1 * b.1];
        Self(
            p.into_iter().fold(f64::INFINITY, f64::min).next_down(),
            p.into_iter().fold(f64::NEG_INFINITY, f64::max).next_up(),
        )
    }
}

impl std::ops::Add for Bound {
    type Output = Self;
    fn add(self, b: Self) -> Self {
        Self((self.0 + b.0).next_down(), (self.1 + b.1).next_up())
    }
}

fn crossing([x, y]: [Bound; 2], a: PlineVertex, b: PlineVertex) -> Option<bool> {
    let k = a.bulge;
    let width = ((b.x - a.x).abs().next_up() + (b.y - a.y).abs().next_up()).next_up();
    let pad = (width * (k.abs() * 0.5)).next_up();
    if y.1 < (a.y.min(b.y) - pad).next_down()
        || y.0 > (a.y.max(b.y) + pad).next_up()
        || x.0 > (a.x.max(b.x) + pad).next_up()
    {
        return Some(false);
    }
    // Equality at a vertex needs a half-open ray evaluated on the actual
    // probe, not on the rounded midpoint. Defer it to the dyadic path.
    let above = |h| {
        if h > y.1 {
            Some(true)
        } else if h < y.0 {
            Some(false)
        } else {
            None
        }
    };
    let straddles = above(a.y)? != above(b.y)?;
    if x.1 < (a.x.min(b.x) - pad).next_down() {
        return Some(straddles);
    }
    if k == 0. && !straddles {
        return Some(false);
    }
    let up = b.y > a.y;
    let dx = exact(b.x) - exact(a.x);
    let dy = exact(b.y) - exact(a.y);
    let px = x - exact(a.x);
    let py = y - exact(a.y);
    let cross = dx * py - dy * px;
    let left = if cross.0 > 0. {
        Some(true)
    } else if cross.1 < 0. {
        Some(false)
    } else {
        None
    };
    if k == 0. {
        return left.map(|l| l == up);
    }
    // XOR the chord ray with the cap on the side selected by the bulge.
    let cap_left = k < 0.;
    if left == Some(!cap_left) {
        return Some(straddles && up != cap_left);
    }
    let dot = px * (x - exact(b.x)) + py * (y - exact(b.y));
    let power =
        exact(2. * k.abs()) * dot - exact(k.signum()) * (exact(1.) - exact(k) * exact(k)) * cross;
    if power.1 < 0. {
        if straddles {
            return Some(up != cap_left);
        }
        return left.map(|l| l == cap_left);
    }
    if power.0 > 0. {
        if !straddles {
            return Some(false);
        }
        return left.map(|l| l == up);
    }
    None
}

use super::arrangement_events::Probe;

fn classify(
    point: [Bound; 2],
    ring: &Polyline,
    level: &mut u8,
    escalation: u8,
    build: impl Fn() -> Probe,
) -> Result<bool, String> {
    if !ring.is_closed()
        || ring.vertex_count() < 2
        || !point
            .iter()
            .all(|p| p.0.is_finite() && p.1.is_finite() && p.0 <= p.1)
    {
        return Err(UNCERTAIN.into());
    }
    let mut exact_probe: Option<Probe> = None;
    let mut parity = false;
    for (a, b) in ring.iter_segments() {
        parity ^= if let Some(hit) = crossing(point, a, b) {
            hit
        } else {
            *level = (*level).max(escalation);
            exact_probe
                .get_or_insert_with(&build)
                .crossing(a, b)
                .ok_or(UNCERTAIN)?
        };
    }
    Ok(parity)
}

#[cfg(test)]
pub(super) fn inside(mid: [f64; 2], ring: &Polyline) -> Result<bool, String> {
    inside_with_level(mid, ring, &mut 1)
}

pub(super) fn inside_with_level(
    mid: [f64; 2],
    ring: &Polyline,
    level: &mut u8,
) -> Result<bool, String> {
    classify(mid.map(exact), ring, level, 3, || Probe::at(mid))
}

pub(super) fn inside_span_with_level(
    a: PlineVertex,
    b: PlineVertex,
    ring: &Polyline,
    level: &mut u8,
) -> Result<bool, String> {
    inside_subspan_with_level(a, b, a, b, [0., 1.], ring, level)
}

// Parameter selection is heuristic only. The chord projection of a minor
// arc is strictly monotone. Require the projected probe to lie strictly
// between conservative rounding cells for both cut points. This proves
// membership on the original edge without assuming the rounded subarc
// still lies exactly on its parent circle.
pub(super) fn inside_subspan_with_level(
    a: PlineVertex,
    b: PlineVertex,
    source: PlineVertex,
    end: PlineVertex,
    [lo, hi]: [f64; 2],
    ring: &Polyline,
    level: &mut u8,
) -> Result<bool, String> {
    let k = source.bulge;
    if !(lo >= 0. && lo < hi && hi <= 1. && k.abs() <= 1e6)
        || ![a.x, a.y, b.x, b.y, source.x, source.y, end.x, end.y]
            .iter()
            .all(|x| x.is_finite())
    {
        return Err(UNCERTAIN.into());
    }
    let f = (lo + hi) * 0.5;
    let t = if k == 0. || f == 0.5 {
        f
    } else {
        let alpha = 2. * k.abs().atan();
        let u = (f * alpha).sin();
        u / (u + ((1. - f) * alpha).sin())
    };
    if !(t > 0. && t < 1.) {
        return Err(UNCERTAIN.into());
    }
    let x = exact(source.x);
    let y = exact(source.y);
    let dx = exact(end.x) - x;
    let dy = exact(end.y) - y;
    let q = exact(k);
    let point = if t == 0.5 {
        [
            exact(0.5) * (x + exact(end.x) + q * dy),
            exact(0.5) * (y + exact(end.y) - q * dx),
        ]
    } else {
        let u = exact(t);
        let s = exact(1.) - u;
        let den = exact(1.) + q * q * (s - u) * (s - u);
        if !(den.0 > 0. && den.1.is_finite()) {
            return Err(UNCERTAIN.into());
        }
        let inv = Bound((1. / den.1).next_down(), (1. / den.0).next_up());
        let along = u * (exact(1.) + q * q * (u - s)) * inv;
        let normal = exact(2.) * q * u * s * inv;
        [x + along * dx + normal * dy, y + along * dy - normal * dx]
    };
    let cell = |v: f64| Bound(v.next_down(), v.next_up());
    if k.abs() > 1. {
        // On the directed circular arc the chord distance ratio is
        // sin(f*alpha)/sin((1-f)*alpha), strictly increasing for
        // 0 < alpha < PI. The rational probe has ratio t/(1-t).
        // Bound both cut cells before accepting its ordering.
        let u = exact(t);
        let s = exact(1.) - u;
        let compare = |v: PlineVertex| {
            let distance2 = |p: PlineVertex| {
                let dx = cell(v.x) - exact(p.x);
                let dy = cell(v.y) - exact(p.y);
                dx * dx + dy * dy
            };
            s * s * distance2(source) - u * u * distance2(end)
        };
        if !(compare(a).1 < 0. && compare(b).0 > 0.) {
            return Err("Arrangement cannot certify interior probe on source edge".into());
        }
    } else {
        let from = (point[0] - cell(a.x)) * dx + (point[1] - cell(a.y)) * dy;
        let to = (cell(b.x) - point[0]) * dx + (cell(b.y) - point[1]) * dy;
        if !(from.0 > 0. && to.0 > 0. && from.1.is_finite() && to.1.is_finite()) {
            return Err("Arrangement cannot certify interior probe on source edge".into());
        }
    }
    classify(point, ring, level, 4, || Probe::on_arc(source, end, t))
}

#[cfg(test)]
mod tests {
    use super::*;
    use cavalier_contours::polyline::PlineSourceMut;

    fn ring(inputs: &[[f64; 3]]) -> Polyline {
        let mut r = Polyline::new_closed();
        for &[x, y, k] in inputs {
            r.add(x, y, k);
        }
        r
    }

    #[test]
    fn disks_match_integer_oracle_even_on_the_diameter_and_tangent_rays() {
        let o = 99_000_000.;
        for (dx, dy) in [(5., 0.), (0., 5.), (3., 4.)] {
            for k in [-1., 1.] {
                let r = ring(&[[o - dx, dy - o, k], [o + dx, -o - dy, k]]);
                for x in -7..=7 {
                    for y in -7..=7 {
                        let q = x * x + y * y;
                        let verdict = inside([o + x as f64, y as f64 - o], &r);
                        if q == 25 {
                            assert!(verdict.is_err());
                        } else {
                            assert_eq!(verdict.unwrap(), q < 25);
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn concave_cutout_and_shared_chord_do_not_duplicate_vertex_crossings() {
        let mut r = ring(&[
            [-4., -3., 0.],
            [4., -3., 0.],
            [4., 3., 0.],
            [2., 3., -1.],
            [-2., 3., 0.],
            [-4., 3., 0.],
        ]);
        for _ in 0..2 {
            for (p, answer) in [
                ([0., 0.], true),
                ([0., 2.], false),
                ([0., 3.], false),
                ([3., 2.], true),
                ([-5., 1.], false),
                ([-5., 3.], false),
                ([0., 5.], false),
            ] {
                assert_eq!(inside(p, &r).unwrap(), answer);
            }
            for p in [[-4., 1.], [0., 1.], [4., 3.], [2., 3.], [0., -3.]] {
                assert!(inside(p, &r).is_err());
            }
            r.invert_direction_mut();
        }
    }

    #[test]
    fn subarcs_keep_orientation_and_native_endpoint_bulges() {
        for k in [-1., -0.375, -1e-8, 0., 1e-8, 0.375, 1.] {
            let a = PlineVertex::new(-2., 0., k);
            let b = PlineVertex::new(2., 0., 0.);
            let p = midpoint(a, b);
            assert_eq!(p, [0., -2. * k]);
            assert_eq!(parameter(a, b, [-2., 0.]).unwrap(), 0.);
            assert_eq!(parameter(a, b, [2., 0.]).unwrap(), 1.);
            assert!((parameter(a, b, p).unwrap() - 0.5).abs() < 2e-15);
            let half = bulge(k, 0., 0.5);
            let q = midpoint(
                PlineVertex::new(-2., 0., half),
                PlineVertex::new(p[0], p[1], 0.),
            );
            assert!((parameter(a, b, q).unwrap() - 0.25).abs() < 2e-15);
            assert_eq!(bulge(k, 0., 1.), k);
            assert_eq!(bulge(k, 0.75, 0.25), -half);
            if k != 0. {
                assert!(parameter(a, b, [p[0], -p[1]]).is_err());
            }
        }
    }

    #[test]
    fn circular_segment_matches_disk_cut_by_a_half_plane() {
        for sign in [-1., 1.] {
            let r = ring(&[[-4., 0., 0.5 * sign], [4., 0., 0.]]);
            for x in -10..=10 {
                for y in -10..=10 {
                    let q = x * x + (y - 3) * (y - 3);
                    let v = inside([x as f64, sign * y as f64], &r);
                    if (q == 25 && y <= 0) || (y == 0 && x * x <= 16) {
                        assert!(v.is_err());
                    } else {
                        assert_eq!(v.unwrap(), q < 25 && y < 0);
                    }
                }
            }
        }
    }

    #[test]
    fn shallow_cap_and_near_boundary_uncertainty() {
        let r = ring(&[[-1., 0., 1e-8], [1., 0., 0.], [1., 1., 0.], [-1., 1., 0.]]);
        assert!(inside([0., 0.], &r).unwrap());
        assert!(inside([0., -0.9e-8], &r).unwrap());
        assert!(!inside([0., -1.1e-8], &r).unwrap());
        assert!(inside([0., -1e-8], &r).is_err());
        let disk = ring(&[[-1., 0., 1.], [1., 0., 1.]]);
        assert!(!inside([0., 1.0_f64.next_up()], &disk).unwrap());
    }

    #[test]
    fn exact_caps_resolve_equal_rounded_midpoints_on_distinct_supports() {
        let o = 99_000_000.;
        let x = o - 4.;
        let y = o + 4.;
        let a = PlineVertex::new(x, o, 0.5);
        let b = PlineVertex::new(y, o, 0.);
        for k in [0.5_f64.next_down(), 0.5_f64.next_up(), 0.5] {
            let region = ring(&[[x, o, k], [y, o, 0.]]);
            let mut level = 2;
            let verdict = inside_span_with_level(a, b, &region, &mut level);
            if k == 0.5 {
                assert!(verdict.is_err());
            } else {
                assert_eq!(verdict.unwrap(), k > 0.5);
            }
            assert_eq!(level, 4);
        }
    }

    #[test]
    fn near_full_circle_retains_both_horizontal_extrema() {
        let k = 65536.;
        let a = PlineVertex::new(-1., 0., k);
        let b = PlineVertex::new(1., 0., 0.);
        let r = (k + 1. / k) / 2.;
        let y = (1. / k - k) / 2.;
        let t = parameter(a, b, [-r, y]).unwrap();
        let u = parameter(a, b, [r, y]).unwrap();
        assert!(t > 0. && t < 0.5 && u > 0.5 && u < 1.);
        assert!((t + u - 1.).abs() <= f64::EPSILON);
    }
    #[test]
    fn major_probe_follows_distance_ratio_beyond_the_chord_ends() {
        let a = PlineVertex::new(-100., 75., 2.);
        let b = PlineVertex::new(100., 75., 0.);
        let q = PlineVertex::new(44., -117., 0.);
        let p = PlineVertex::new(-125., 0., 0.);
        let region = ring(&[[-126., 0., 1.], [126., 0., 1.]]);
        let lo = parameter(a, b, [-125., 0.]).unwrap();
        let hi = parameter(a, b, [44., -117.]).unwrap();
        assert!(inside_subspan_with_level(p, q, a, b, [lo, hi], &region, &mut 2).unwrap());
        assert!(inside_subspan_with_level(q, p, a, b, [lo, hi], &region, &mut 2).is_err());
    }
    #[test]
    fn subspan_uses_parent_circle_and_refuses_a_misplaced_probe() {
        let a = PlineVertex::new(-5., 0., 1.);
        let b = PlineVertex::new(5., 0., 0.);
        let p = PlineVertex::new(-3., -4., 1. / 3.);
        let q = PlineVertex::new(3., -4., 0.);
        let inside = ring(&[[-5., 0., 1_f64.next_down()], [5., 0., 0.]]);
        let lo = parameter(a, b, [-3., -4.]).unwrap();
        let hi = parameter(a, b, [3., -4.]).unwrap();
        let mut level = 2;
        assert!(!inside_subspan_with_level(p, q, a, b, [lo, hi], &inside, &mut level).unwrap());
        assert_eq!(level, 4);
        assert!(inside_subspan_with_level(p, q, a, b, [0., 0.1], &inside, &mut level).is_err());
        assert!(
            inside_subspan_with_level(p, q, a, b, [lo, f64::NAN], &inside, &mut level).is_err()
        );
    }

    #[test]
    fn dyadic_boundary_is_still_ambiguous_but_one_ulp_either_side_is_not() {
        let disk = ring(&[[-1., 0., 1.], [1., 0., 1.]]);
        for y in [1_f64.next_up(), 1_f64.next_down(), 1.] {
            let mut level = 2;
            let verdict = inside_with_level([0., y], &disk, &mut level);
            if y == 1. {
                assert!(verdict.is_err());
            } else {
                assert_eq!(verdict.unwrap(), y < 1.);
            }
            assert_eq!(level, 3);
        }
        let triangle = ring(&[[0., 0., 0.], [1., 1., 0.], [0., 1., 0.]]);
        assert!(inside([0.5, 0.5], &triangle).is_err());
        assert!(inside([0.5, 0.5_f64.next_up()], &triangle).unwrap());
        assert!(!inside([0.5, 0.5_f64.next_down()], &triangle).unwrap());
    }
}
