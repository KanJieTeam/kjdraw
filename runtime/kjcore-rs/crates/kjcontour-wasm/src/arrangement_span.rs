//! Directed line/arc spans for a split arrangement. All sweeps are at most PI.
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
    if !length.is_finite() || length == 0. || !a.bulge.is_finite() || a.bulge.abs() > 1. {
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
        (t * half).sin() / half.sin()
    };
    let (s, c) = ((t - 1.) * half).sin_cos();
    let ex = reach.mul_add(dx * c - dy * s, a.x - p[0]);
    let ey = reach.mul_add(dx * s + dy * c, a.y - p[1]);
    let scale = length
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

fn crossing([x, y]: [f64; 2], a: PlineVertex, b: PlineVertex) -> Result<bool, String> {
    if [x, y] == [a.x, a.y] {
        return Err(UNCERTAIN.into());
    }
    // A half-open ray to +X counts every vertex consistently. The chord
    // contributes exactly when it straddles the ray and passes to its right.
    let straddles = (a.y > y) != (b.y > y);
    let up = b.y > a.y;
    let k = a.bulge;
    if k == 0. {
        if a.y == b.y && y == a.y && x >= a.x.min(b.x) && x <= a.x.max(b.x) {
            return Err(UNCERTAIN.into());
        }
        if !straddles || x > a.x.max(b.x) {
            return Ok(false);
        }
        if x < a.x.min(b.x) {
            return Ok(true);
        }
    } else {
        // For a minor arc the projection on the chord stays between its
        // endpoints. Pad the chord box by an outward bound on sagitta.
        // If the entire arc is right of the ray origin, only the endpoint
        // heights matter for parity, even if the ray hits the arc twice.
        let width = ((b.x - a.x).abs().next_up() + (b.y - a.y).abs().next_up()).next_up();
        let pad = (width * (k.abs() * 0.5)).next_up();
        if y < (a.y.min(b.y) - pad).next_down()
            || y > (a.y.max(b.y) + pad).next_up()
            || x > (a.x.max(b.x) + pad).next_up()
        {
            return Ok(false);
        }
        if x < (a.x.min(b.x) - pad).next_down() {
            return Ok(straddles);
        }
    }
    let dx = exact(b.x) - exact(a.x);
    let dy = exact(b.y) - exact(a.y);
    let px = exact(x) - exact(a.x);
    let py = exact(y) - exact(a.y);
    let cross = dx * py - dy * px;
    let left = if cross.0 > 0. {
        Some(true)
    } else if cross.1 < 0. {
        Some(false)
    } else if a.y == b.y && a.y == y {
        // On a horizontal chord use the same symbolic upward perturbation
        // as the strict y comparison. Straight boundaries already refused.
        Some(b.x > a.x)
    } else {
        None
    };
    if k == 0. {
        return left.map(|l| l == up).ok_or_else(|| UNCERTAIN.into());
    }

    // XOR the chord polygon with each arc's circular cap. A positive bulge
    // puts that cap to the right. On the opposite side even an exact point
    // on the complementary arc is harmless. No ray/circle roots are needed.
    let cap_left = k < 0.;
    if left == Some(!cap_left) {
        return Ok(straddles && up != cap_left);
    }
    // 2|k| times circle power = 2|k|(P-A).(P-B) - sign(k)(1-k²)cross.
    let dot = px * (exact(x) - exact(b.x)) - py * (exact(b.y) - exact(y));
    let power =
        exact(2. * k.abs()) * dot - exact(k.signum()) * (exact(1.) - exact(k) * exact(k)) * cross;
    if power.1 < 0. {
        // On an interior chord, its parity and the cap parity flip
        // together. When the ray straddles it, the two signs cancel.
        if straddles {
            return Ok(up != cap_left);
        }
        return left.map(|l| l == cap_left).ok_or_else(|| UNCERTAIN.into());
    }
    if power.0 > 0. {
        if !straddles {
            return Ok(false);
        }
        return left.map(|l| l == up).ok_or_else(|| UNCERTAIN.into());
    }
    Err(UNCERTAIN.into())
}

pub(super) fn inside(mid: [f64; 2], ring: &Polyline) -> Result<bool, String> {
    if !ring.is_closed() || ring.vertex_count() < 2 || !mid.iter().all(|v| v.is_finite()) {
        return Err(UNCERTAIN.into());
    }
    let mut parity = false;
    for (a, b) in ring.iter_segments() {
        parity ^= crossing(mid, a, b)?;
    }
    Ok(parity)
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
        assert!(inside([0., 1.0_f64.next_up()], &disk).is_err());
    }
}
