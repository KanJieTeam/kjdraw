//! Exact predicates on the binary64 inputs and independently rounded
//! Cartesian constructions. No decision depends on a rounded parameter.
use super::dyadic::{ratio, round, sign_of, D};
use super::filters;
use super::{
    validate_points, GeometryError, Intersection2, IntersectionKind, LineDomain, Orientation,
    Point2, Tolerance,
};

struct Vector {
    x: D,
    y: D,
}

impl Vector {
    fn between(a: Point2, b: Point2) -> Self {
        Self {
            x: D::of(b.x).sub(&D::of(a.x)),
            y: D::of(b.y).sub(&D::of(a.y)),
        }
    }

    fn dot(&self, v: &Self) -> D {
        self.x.mul(&v.x).add(&self.y.mul(&v.y))
    }
    fn cross(&self, v: &Self) -> D {
        self.x.mul(&v.y).sub(&self.y.mul(&v.x))
    }
    fn length2(&self) -> D {
        self.dot(self)
    }

    fn project(&self, origin: Point2, n: &D, d: &D) -> Self {
        Self {
            x: D::of(origin.x).mul(d).add(&self.x.mul(n)),
            y: D::of(origin.y).mul(d).add(&self.y.mul(n)),
        }
    }

    fn point(&self, d: &D) -> Point2 {
        Point2::new(ratio(&self.x, d), ratio(&self.y, d))
    }
}

fn margin(t: Tolerance) -> D {
    D::of(t.absolute.max(t.relative))
}

// Squared threshold avoids approximating lengths, even at overflow scales.
fn epsilon2(t: Tolerance, scale2: D) -> D {
    margin(t).sq().max(D::of(t.relative).sq().mul(&scale2))
}

fn orientation(
    a: Point2,
    b: Point2,
    c: Point2,
    tolerance: Option<Tolerance>,
) -> Result<Orientation, GeometryError> {
    validate_points(&[a, b, c])?;
    // Filter well-separated signs. Restrict the filter to normal products
    // with ample exponent headroom. The determinant error is bounded by
    // (3+16u)u times the absolute product sum, u=2^-53. The factor of two
    // on the tolerance also covers rounding in both lengths and their product.
    let x = b.x - a.x;
    let y = b.y - a.y;
    let u = c.x - a.x;
    let v = c.y - a.y;
    if [x, y, u, v].into_iter().all(filters::in_range) {
        let left = x * v;
        let right = y * u;
        let det = left - right;
        let bound = 8.0 * f64::EPSILON * (left.abs() + right.abs());
        let threshold = tolerance.map_or(0.0, |t| {
            t.distance_for(&[((x * x + y * y) * (u * u + v * v)).sqrt()])
        });
        if det.abs() > 2.0 * bound.max(threshold) {
            return Ok(if det > 0.0 {
                Orientation::CounterClockwise
            } else {
                Orientation::Clockwise
            });
        }
    }
    // Lift *before* subtraction to retain tails lost by translated differences.
    let ab = Vector::between(a, b);
    let ac = Vector::between(a, c);
    let det = ab.cross(&ac);
    if let Some(t) = tolerance {
        if det.sq() <= epsilon2(t, ab.length2().mul(&ac.length2())) {
            return Ok(Orientation::Collinear);
        }
    }
    Ok(match det.sign() {
        -1 => Orientation::Clockwise,
        1 => Orientation::CounterClockwise,
        _ => Orientation::Collinear,
    })
}

/// Exact sign without snapping. Kept for callers of the original kernel ABI.
pub fn orient2d(a: Point2, b: Point2, c: Point2) -> Result<Orientation, GeometryError> {
    orientation(a, b, c, None)
}

/// SDK orientation, including its absolute and relative area tolerances.
pub fn orient2d_with_tolerance(
    a: Point2,
    b: Point2,
    c: Point2,
    t: Tolerance,
) -> Result<Orientation, GeometryError> {
    t.validate()?;
    orientation(a, b, c, Some(t))
}

// Test t=(a+b sqrt(disc))/d against distance_for(t) before rounding.
// For rel < 1 the segment's upper limit is max(1+abs,1/(1-rel)).
fn in_domain(a: &D, b: &D, disc: &D, d: &D, domain: LineDomain, t: Tolerance) -> bool {
    if domain == LineDomain::Line || t.relative >= 1.0 {
        return true;
    }
    let m = margin(t).mul(d);
    if sign_of(&a.add(&m), b, disc) < 0 {
        return false;
    }
    if domain == LineDomain::Ray || sign_of(&a.sub(d).sub(&m), b, disc) <= 0 {
        return true;
    }
    let factor = D::of(1.0).sub(&D::of(t.relative));
    sign_of(&a.mul(&factor).sub(d), &b.mul(&factor), disc) <= 0
}

fn checked(mut result: Intersection2) -> Result<Intersection2, GeometryError> {
    if result.points.iter().any(|p| !p.is_finite())
        || result
            .parameters_a
            .iter()
            .chain(&result.parameters_b)
            .any(|x| !x.is_finite())
        || (result.points.len() == 2 && result.points[0] == result.points[1])
    {
        return Err(GeometryError::UnrepresentableIntersection);
    }
    if !result.points.is_empty() && result.kind == IntersectionKind::None {
        result.kind = IntersectionKind::Point;
    }
    Ok(result)
}

fn overlap() -> Intersection2 {
    Intersection2 {
        kind: IntersectionKind::Overlap,
        infinite: true,
        ..Intersection2::none()
    }
}

// A copied endpoint is an exact dyadic, so its zero is canonical just as
// in round(). Do not apply this to computed coordinates: negative values
// below half a subnormal must still round to -0.
fn endpoint(p: Point2) -> Point2 {
    Point2::new(p.x + 0.0, p.y + 0.0)
}

enum Clip {
    Miss,
    Infinite,
    Finite {
        d: D,
        start: D,
        end: D,
        collapse: bool,
    },
}

fn clip(
    axis: &D,
    other_axis: &D,
    mut lower: D,
    mut upper: D,
    domain_a: LineDomain,
    domain_b: LineDomain,
    t: Tolerance,
) -> Clip {
    let rays = domain_a == LineDomain::Ray && domain_b == LineDomain::Ray;
    if axis.sign() < 0 {
        lower = lower.neg();
        upper = upper.neg();
    }
    let reversed = lower > upper;
    if reversed {
        std::mem::swap(&mut lower, &mut upper);
    }
    let origin_b = if reversed { &upper } else { &lower };
    let zero = D::default();
    let d = axis.abs();
    // None denotes an unbounded side. A ray with reversed projection
    // extends toward negative parameters on A.
    let extends = lower != upper && domain_b != LineDomain::Segment;
    let mut start = (!extends || (domain_b == LineDomain::Ray && !reversed)).then_some(&lower);
    let mut end = (!extends || (domain_b == LineDomain::Ray && reversed)).then_some(&upper);
    if domain_a != LineDomain::Line {
        start = Some(start.unwrap_or(&zero).max(&zero));
    }
    if domain_a == LineDomain::Segment {
        end = Some(end.unwrap_or(&d).min(&d));
    }
    let (Some(start), Some(end)) = (start, end) else {
        return Clip::Infinite;
    };
    // For a gap both parameter domains must accept the contact. Compare in
    // projected units without dividing, using each operand's own origin.
    let mut tol = margin(t).mul(&d);
    if start > end {
        let relative = D::of(t.relative);
        tol = tol.max(relative.mul(&start.abs().max(end.abs())));
        if other_axis.sign() != 0 {
            let scale_b = start.sub(origin_b).abs().max(end.sub(origin_b).abs());
            let limit_b = margin(t).mul(&other_axis.abs()).max(relative.mul(&scale_b));
            tol = tol.min(limit_b);
        }
    } else if rays && other_axis.sign() != 0 {
        // A positive span is local. Opposing rays require both parameters
        // to allow merging their origins.
        tol = tol.min(margin(t).mul(&other_axis.abs()));
    }
    let gap = start.sub(end);
    if gap > tol {
        return Clip::Miss;
    }
    Clip::Finite {
        d: d.clone(),
        start: start.clone(),
        end: end.clone(),
        collapse: gap.abs() <= tol,
    }
}

pub fn intersect_line_line(
    a0: Point2,
    a1: Point2,
    b0: Point2,
    b1: Point2,
    domain_a: LineDomain,
    domain_b: LineDomain,
    t: Tolerance,
) -> Result<Intersection2, GeometryError> {
    validate_points(&[a0, a1, b0, b1])?;
    t.validate()?;
    if filters::line_line_miss(a0, a1, b0, b1, domain_a, domain_b, t) {
        return Ok(Intersection2::none());
    }
    let r = Vector::between(a0, a1);
    let s = Vector::between(b0, b1);
    let aa = r.length2();
    let bb = s.length2();
    if aa <= margin(t) || bb <= margin(t) {
        return Err(GeometryError::DegenerateDirection);
    }
    let offset = Vector::between(a0, b0);
    let mut d = r.cross(&s);
    let mut na = offset.cross(&s);
    let mut nb = offset.cross(&r);
    if d.sign() < 0 {
        d = d.neg();
        na = na.neg();
        nb = nb.neg();
    }
    let mut project = d.sq() <= epsilon2(t, aa.mul(&bb));
    if project && (d.sign() != 0 || nb.sign() != 0) {
        // A defining span must straddle the other support. A line or ray
        // may intersect it beyond the direction point. Clip a ray below.
        let in_a = na.sign() >= 0 && na <= d;
        let in_b = nb.sign() >= 0 && nb <= d;
        let crossing = d.sign() != 0
            && (in_a || in_b)
            && (in_a || domain_a != LineDomain::Segment)
            && (in_b || domain_b != LineDomain::Segment);
        let near = |cross: &D, length2: &D, distance2: &D| {
            cross.sq() <= epsilon2(t, length2.mul(distance2.max(&D::of(1.0))))
        };
        // Even for lines and rays, both directions must agree on alignment.
        // The nearest endpoint makes the relative scale invariant on reversal.
        let p = offset.length2();
        let q = Vector::between(a0, b1).length2();
        let u = Vector::between(a1, b0).length2();
        let v = Vector::between(a1, b1).length2();
        project = near(&nb, &aa, (&p).min(&u))
            && near(&nb.sub(&d), &aa, (&q).min(&v))
            && near(&na, &bb, (&p).min(&q))
            && near(&na.sub(&d), &bb, (&u).min(&v));
        if !project && !crossing {
            return Ok(Intersection2::none());
        }
    }
    if project {
        let end = Vector::between(a0, b1);
        // Opposite rays bound a finite interval by their two origins. Pick
        // the same axis even when the directions straddle 45 degrees.
        let rays = domain_a == LineDomain::Ray && domain_b == LineDomain::Ray;
        let use_x = if rays {
            r.x.sign() != 0 && r.x.mul(&s.x).abs() >= r.y.mul(&s.y).abs()
        } else {
            r.x.abs() >= r.y.abs()
        };
        let primary = if use_x {
            clip(&r.x, &s.x, offset.x, end.x, domain_a, domain_b, t)
        } else {
            clip(&r.y, &s.y, offset.y, end.y, domain_a, domain_b, t)
        };
        if matches!(primary, Clip::Miss) {
            return Ok(Intersection2::none());
        }
        // Near 45 degrees B's dominant axis may see a gap even if A's
        // projection overlaps. Keep A's representation if both pass.
        let other_x = s.x.abs() >= s.y.abs();
        if (domain_a == LineDomain::Segment || domain_b == LineDomain::Segment) && use_x != other_x
        {
            let (axis, other, p, q, origin) = if other_x {
                (&s.x, &r.x, a0.x, a1.x, b0.x)
            } else {
                (&s.y, &r.y, a0.y, a1.y, b0.y)
            };
            let from = D::of(p).sub(&D::of(origin));
            let to = D::of(q).sub(&D::of(origin));
            if matches!(
                clip(axis, other, from, to, domain_b, domain_a, t),
                Clip::Miss
            ) {
                return Ok(Intersection2::none());
            }
        }
        let Clip::Finite {
            d,
            start,
            end,
            collapse,
        } = primary
        else {
            return Ok(overlap());
        };
        let mut out = Intersection2::none();
        out.points.push(r.project(a0, &start, &d).point(&d));
        out.parameters_a.push(ratio(&start, &d));
        if !collapse {
            out.kind = IntersectionKind::Overlap;
            out.points.push(r.project(a0, &end, &d).point(&d));
            out.parameters_a.push(ratio(&end, &d));
        }
        return checked(out);
    }
    let zero = D::default();
    if !in_domain(&na, &zero, &zero, &d, domain_a, t)
        || !in_domain(&nb, &zero, &zero, &d, domain_b, t)
    {
        return Ok(Intersection2::none());
    }
    checked(Intersection2 {
        points: vec![r.project(a0, &na, &d).point(&d)],
        parameters_a: vec![ratio(&na, &d)],
        parameters_b: vec![ratio(&nb, &d)],
        ..Intersection2::none()
    })
}

pub fn intersect_line_circle(
    start: Point2,
    end: Point2,
    center: Point2,
    radius: f64,
    domain: LineDomain,
    t: Tolerance,
) -> Result<Intersection2, GeometryError> {
    validate_points(&[start, end, center])?;
    t.validate()?;
    if !radius.is_finite() || radius < 0.0 {
        return Err(GeometryError::InvalidRadius);
    }
    if filters::line_circle_miss(start, end, center, radius, t) {
        return Ok(Intersection2::none());
    }
    let v = Vector::between(start, end);
    let d = v.length2();
    if d <= margin(t) {
        return Err(GeometryError::DegenerateDirection);
    }
    let offset = Vector::between(start, center);
    let n = v.dot(&offset);
    let disc = D::of(radius).sq().mul(&d).sub(&v.cross(&offset).sq());
    if disc.sign() < 0 {
        return Ok(Intersection2::none());
    }
    let base = v.project(start, &n, &d);
    let mut out = Intersection2::none();
    for &sign in if disc.sign() == 0 {
        &[0.0][..]
    } else {
        &[-1.0, 1.0][..]
    } {
        let b = D::of(sign);
        if !in_domain(&n, &b, &disc, &d, domain, t) {
            continue;
        }
        out.parameters_a.push(round(&n, &b, &disc, &d));
        out.points.push(Point2::new(
            round(&base.x, &v.x.mul(&b), &disc, &d),
            round(&base.y, &v.y.mul(&b), &disc, &d),
        ));
    }
    checked(out)
}

pub fn intersect_circle_circle(
    center_a: Point2,
    radius_a: f64,
    center_b: Point2,
    radius_b: f64,
    t: Tolerance,
) -> Result<Intersection2, GeometryError> {
    validate_points(&[center_a, center_b])?;
    t.validate()?;
    if !radius_a.is_finite() || radius_a < 0.0 || !radius_b.is_finite() || radius_b < 0.0 {
        return Err(GeometryError::InvalidRadius);
    }
    if filters::circle_circle_miss(center_a, radius_a, center_b, radius_b, t) {
        return Ok(Intersection2::none());
    }
    let v = Vector::between(center_a, center_b);
    let d2 = v.length2();
    let ra = D::of(radius_a);
    let rb = D::of(radius_b);
    let sum = ra.add(&rb);
    let diff = ra.sub(&rb).abs();
    let eps2 = epsilon2(t, d2.clone().max(ra.sq()).max(rb.sq()));
    let point_contact = || {
        let point = match (radius_a == 0.0, radius_b == 0.0) {
            (false, false) => return Ok(overlap()),
            (true, true) => v
                .project(center_a, &D::of(1.0), &D::of(2.0))
                .point(&D::of(2.0)),
            (true, false) => endpoint(center_a),
            (false, true) => endpoint(center_b),
        };
        checked(Intersection2 {
            points: vec![point],
            ..Intersection2::none()
        })
    };
    if d2 <= eps2 {
        if diff.sq() > eps2 {
            return Ok(Intersection2::none());
        }
        return point_contact();
    }
    // Product of the two squared-distance gaps equals 4 d² h².
    let outer = sum.sq().sub(&d2);
    let inner = d2.sub(&diff.sq());
    let mut disc = outer.mul(&inner);
    let d = d2.add(&d2);
    if disc.sign() < 0 {
        // Preserve both legacy gates for an almost-disjoint pair: the
        // distance gap AND imaginary chord half-height must fit epsilon.
        let boundary = if outer.sign() < 0 { sum } else { diff };
        let gap2 = d2.add(&boundary.sq()).sub(&eps2);
        if sign_of(&gap2, &boundary.add(&boundary).neg(), &d2) > 0
            || disc.neg() > d.add(&d).mul(&eps2)
        {
            return Ok(Intersection2::none());
        }
        disc = D::default();
    }
    // The radical axis foot can overflow even when the accepted point
    // circle has a finite center. Preserve both tolerance checks above.
    if radius_a == 0.0 || radius_b == 0.0 {
        return point_contact();
    }
    let n = d2.add(&ra.sq()).sub(&rb.sq());
    let base = v.project(center_a, &n, &d);
    let mut out = Intersection2::none();
    if disc.sign() == 0 {
        out.points.push(base.point(&d));
    } else {
        out.points.push(Point2::new(
            round(&base.x, &v.y.neg(), &disc, &d),
            round(&base.y, &v.x, &disc, &d),
        ));
        out.points.push(Point2::new(
            round(&base.x, &v.y, &disc, &d),
            round(&base.y, &v.x.neg(), &disc, &d),
        ));
    }
    checked(out)
}
