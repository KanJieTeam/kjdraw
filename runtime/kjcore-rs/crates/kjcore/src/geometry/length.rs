//! Accumulate straight chords before the single final rounding.
use super::{dyadic, GeometryError, Point2, D};

#[inline]
fn sum_error(a: f64, b: f64, sum: f64) -> f64 {
    let v = sum - a;
    (a - (sum - v)) + (b - v)
}

#[inline]
fn product_error(a: f64, b: f64, product: f64) -> f64 {
    let x = 134217729.0 * a;
    let y = 134217729.0 * b;
    let ah = x - (x - a);
    let bh = y - (y - b);
    let al = a - ah;
    let bl = b - bh;
    ((ah * bh - product) + ah * bl + al * bh) + al * bl
}

fn edges(points: &[Point2], closed: bool) -> impl Iterator<Item = (Point2, Point2)> + '_ {
    let last = closed.then(|| (points[points.len() - 1], points[0]));
    points.windows(2).map(|p| (p[0], p[1])).chain(last)
}

// Pure axis-aligned chains require no square root. The first lost bit
// in a difference or partial sum sends the entire path to the filter.
fn exact_axes(points: &[Point2], closed: bool) -> Option<f64> {
    let mut sum = 0.0;
    for (a, b) in edges(points, closed) {
        let (u, v) = if a.y == b.y {
            (a.x, b.x)
        } else if a.x == b.x {
            (a.y, b.y)
        } else {
            return None;
        };
        let diff = u - v;
        let next = sum + diff.abs();
        if !next.is_finite()
            || sum_error(u, -v, diff) != 0.0
            || sum_error(sum, diff.abs(), next) != 0.0
        {
            return None;
        }
        sum = next;
    }
    Some(sum)
}

// Same envelope as the SDK's compensated length filter. With u=2^-53,
// recovering the rounded differences and products leaves <128 u² times
// the squared chord. The residual guard makes one Newton correction
// sufficient to bound the chord error by 2^-86 relative. Renormalized
// addition costs <2^10 u² per edge. Reserve 2^-65 for the whole sum.
fn filtered(points: &[Point2], closed: bool) -> Option<f64> {
    if points.len() > 1 << 20 {
        return None;
    }
    let (mut total, mut error) = (0.0, 0.0);
    let limit = 2f64.powi(90);
    for (a, b) in edges(points, closed) {
        if a.x.abs() > limit || a.y.abs() > limit || b.x.abs() > limit || b.y.abs() > limit {
            return None;
        }
        let (x, y) = (a.x - b.x, a.y - b.y);
        let ex = sum_error(a.x, -b.x, x);
        let ey = sum_error(a.y, -b.y, y);
        let (value, tail) = if x == 0.0 {
            (y.abs(), if y < 0.0 { -ey } else { ey })
        } else if y == 0.0 {
            (x.abs(), if x < 0.0 { -ex } else { ex })
        } else {
            let (xx, yy) = (x * x, y * y);
            let s = xx + yy;
            if s < 2f64.powi(-180) {
                return None;
            }
            let se = sum_error(xx, yy, s)
                + product_error(x, x, xx)
                + product_error(y, y, yy)
                + 2.0 * (x * ex + y * ey);
            let root = s.sqrt();
            let square = root * root;
            if (s - square).abs() > 2f64.powi(-48) * s {
                return None;
            }
            (
                root,
                ((s - square) + (se - product_error(root, root, square))) / (2.0 * root),
            )
        };
        if value != 0.0 && value < 2f64.powi(-90) {
            return None;
        }
        let next = total + value;
        let residual = sum_error(total, value, next) + tail + error;
        total = next + residual;
        error = residual - (total - next);
    }
    let margin = total * 2f64.powi(-65);
    let lo = total + (error - margin);
    let hi = total + (error + margin);
    (lo == hi).then_some(lo)
}

pub(super) fn length(points: &[Point2], closed: bool) -> Result<f64, GeometryError> {
    if let Some(result) = exact_axes(points, closed).or_else(|| filtered(points, closed)) {
        return Ok(result);
    }
    let one = D::of(1.0);
    for bits in [0, 32, 96, 224, 480, 992, 2016, 4064, 6144] {
        let (mut lower, mut width) = (D::default(), D::default());
        let mut last: Option<(D, D, D)> = None;
        for (a, b) in edges(points, closed) {
            if a == b {
                continue;
            }
            let x = D::of(a.x).sub(&D::of(b.x));
            let y = D::of(a.y).sub(&D::of(b.y));
            if x.sign() == 0 || y.sign() == 0 {
                lower = lower.add(&x.abs()).add(&y.abs());
                continue;
            }
            let square = x.sq().add(&y.sq());
            if let Some((prev, lo, span)) = &last {
                if *prev == square {
                    lower = lower.add(lo);
                    width = width.add(span);
                    continue;
                }
            }
            let (lo, span) = square.length_root(bits);
            lower = lower.add(&lo);
            width = width.add(&span);
            last = Some((square, lo, span));
        }
        let result = dyadic::ratio(&lower, &one);
        if width.sign() == 0 || result == dyadic::ratio(&lower.add(&width), &one) {
            return Ok(result);
        }
    }
    Err(GeometryError::InvalidCurveDefinition)
}
