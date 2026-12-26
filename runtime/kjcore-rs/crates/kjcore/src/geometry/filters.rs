//! One-sided binary64 filters. A false result always requests exact arithmetic.
//! Only call after validating the input points, radii and tolerance.
use super::{LineDomain, Point2, Tolerance};

// Within this range the nonzero coordinate differences and their pairwise
// products are normal. A very small tolerance times a determinant can
// underflow, but the nonzero geometric guard alone is >= GUARD * 1e-140.
// A rounded determinant differs from the
// exact one by < 4 EPSILON times the product of the two L1 norms, including
// both rounded differences, the products and the final subtraction. Allow
// for two determinants, rounding the bounds, and the domain comparison.
const GUARD: f64 = 64.0 * f64::EPSILON;

pub(super) fn in_range(x: f64) -> bool {
    x == 0.0 || (1e-70..=1e70).contains(&x.abs())
}

pub(super) fn line_line_miss(
    a: Point2,
    b: Point2,
    c: Point2,
    d: Point2,
    mode_a: LineDomain,
    mode_b: LineDomain,
    t: Tolerance,
) -> bool {
    if (mode_a == LineDomain::Line && mode_b == LineDomain::Line) || t.relative > 0.5 {
        return false;
    }
    let (rx, ry) = (b.x - a.x, b.y - a.y);
    let (sx, sy) = (d.x - c.x, d.y - c.y);
    let (ox, oy) = (c.x - a.x, c.y - a.y);
    let det = rx * sy - ry * sx;
    let den = det.abs();
    let sign = if det < 0.0 { -1.0 } else { 1.0 };
    let na = sign * (ox * sy - oy * sx);
    let nb = sign * (ox * ry - oy * rx);
    // A possible hit goes straight to exact arithmetic. Even an overflow
    // here cannot certify a miss without the range and error checks below.
    let candidate = |n: f64, mode| {
        mode != LineDomain::Line && (n < 0.0 || (mode == LineDomain::Segment && n > den))
    };
    let check_a = candidate(na, mode_a);
    let check_b = candidate(nb, mode_b);
    if !check_a && !check_b {
        return false;
    }
    let margin = t.absolute.max(t.relative);
    if ![rx, ry, sx, sy, ox, oy].into_iter().all(in_range)
        || rx * rx + ry * ry <= 2.0 * margin
        || sx * sx + sy * sy <= 2.0 * margin
    {
        return false;
    }
    let r = rx.abs() + ry.abs();
    let s = sx.abs() + sy.abs();
    let offset = ox.abs() + oy.abs();
    let scale = r * s;
    // A near-parallel pair can use the projection convention. Never
    // discard it on the basis of the rational intersection parameters.
    if den <= 2.0 * margin.max(t.relative.max(GUARD) * scale) {
        return false;
    }
    // For relative <= 1/2 the permitted parameter interval lies inside
    // [-margin, 1 + 2*margin] (omit the upper endpoint for a ray).
    // The denominator test gives |exact det| < 2*den.
    let outside = |n: f64, length: f64| {
        let pad = GUARD * (scale + offset * length) + 4.0 * margin * den;
        n < -pad || n > den + pad
    };
    (check_a && outside(na, s)) || (check_b && outside(nb, r))
}

pub(super) fn line_circle_miss(a: Point2, b: Point2, c: Point2, radius: f64, t: Tolerance) -> bool {
    let (x, y) = (b.x - a.x, b.y - a.y);
    let (u, v) = (c.x - a.x, c.y - a.y);
    let length2 = x * x + y * y;
    let area = (x * v - y * u).abs();
    let reach = radius * length2.sqrt();
    if area <= reach
        || length2 <= 2.0 * t.absolute.max(t.relative)
        || ![x, y, u, v, radius].into_iter().all(in_range)
    {
        return false;
    }
    // A strict miss of the entire support also excludes every subdomain.
    let scale = (x.abs() + y.abs()) * (u.abs() + v.abs());
    area > reach + GUARD * (scale + reach)
}

pub(super) fn circle_circle_miss(a: Point2, ra: f64, b: Point2, rb: f64, t: Tolerance) -> bool {
    let (x, y) = (b.x - a.x, b.y - a.y);
    let distance = (x * x + y * y).sqrt();
    let (small, large) = (ra.min(rb), ra.max(rb));
    if distance <= ra + rb && large <= small + distance {
        return false;
    }
    if ![x, y, ra, rb].into_iter().all(in_range) {
        return false;
    }
    let scale = distance.max(large);
    // A disjoint pair may still touch under the gap and half-chord tests.
    // Exclude only gaps strictly larger than the distance tolerance.
    let pad = GUARD * scale + 2.0 * t.absolute.max(t.relative * scale.max(1.0));
    distance > (ra + rb) + pad || large > (small + distance) + pad
}

#[cfg(test)]
mod tests {
    use super::*;
    use LineDomain::{Line, Ray, Segment};
    use Point2 as P;

    #[test]
    fn separated_supports_take_the_filter() {
        let t = Tolerance::default();
        let a = P::new(0.0, 0.0);
        let b = P::new(1.0, 0.0);
        let c = P::new(2.0, -1.0);
        let d = P::new(2.0, 1.0);
        assert!(line_line_miss(a, b, c, d, Segment, Line, t));
        assert!(line_line_miss(d, c, b, a, Line, Ray, t));
        assert!(line_circle_miss(a, b, c, 0.5, t));
        assert!(circle_circle_miss(a, 1.0, c, 1.0, t));
        assert!(circle_circle_miss(a, 1.0, c, 4.0, t));
    }

    #[test]
    fn underflow_of_the_parameter_margin_leaves_the_roundoff_guard() {
        let h = 2.0_f64.powi(-200);
        let tiny = f64::from_bits(1);
        let t = Tolerance {
            absolute: tiny,
            relative: tiny,
            ..Tolerance::default()
        };
        let a = P::new(0.0, 0.0);
        let b = P::new(h, 0.0);
        let miss = |x| line_line_miss(a, b, P::new(x, 0.0), P::new(x, h), Segment, Segment, t);
        assert_eq!(4.0 * tiny * (h * h), 0.0);
        assert!(!miss(h.next_up()));
        assert!(miss(2.0 * h));
    }

    #[test]
    fn degenerate_extreme_and_close_calls_use_exact_arithmetic() {
        let t = Tolerance::default();
        let a = P::new(0.0, 0.0);
        let b = P::new(1.0, 0.0);
        let c = P::new(1.0 + 1e-10, -1.0);
        let d = P::new(c.x, 1.0);
        assert!(!line_line_miss(a, b, c, d, Segment, Segment, t));
        assert!(!line_line_miss(a, a, c, d, Segment, Segment, t));
        assert!(!line_line_miss(
            a,
            b,
            c,
            P::new(4.0, c.y),
            Segment,
            Segment,
            t
        ));
        assert!(!line_circle_miss(a, b, c, 1.0, t));
        assert!(!line_circle_miss(a, b, c, 1.0_f64.next_down(), t));
        assert!(!line_circle_miss(a, a, c, 0.0, t));
        assert!(!line_circle_miss(a, b, P::new(0.0, f64::MAX), 1.0, t));
        assert!(!circle_circle_miss(
            a,
            1.0,
            P::new(2.0_f64.next_up(), 0.0),
            1.0,
            t
        ));
        assert!(!circle_circle_miss(a, 1.0, P::new(f64::MAX, 0.0), 1.0, t));
    }
}
