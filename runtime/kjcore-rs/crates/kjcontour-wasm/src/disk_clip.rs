//! A simple CCW three-edge crescent cut by a disk. The notch runs
//! strictly inside the disk, each shoulder crosses exactly once. The
//! retained chain and a counterclockwise disk arc close a single face.
use super::{point, PlineSource, Polyline, Range};
use crate::{stable_area, PlineSourceMut, PlineVertex};

impl Range {
    fn root(self) -> Option<Self> {
        (self.lo > 0. && self.hi.is_finite()).then(|| Self {
            lo: self.lo.sqrt().next_down(),
            hi: self.hi.sqrt().next_up(),
        })
    }
    fn inv(self) -> Option<Self> {
        (self.lo > 0. && self.hi.is_finite()).then(|| Self {
            lo: (1. / self.hi).next_down(),
            hi: (1. / self.lo).next_up(),
        })
    }
    fn mid(self) -> f64 {
        (self.lo + self.hi) * 0.5
    }
    fn err(self) -> f64 {
        (self.hi - self.lo).next_up()
    }
}

type XY = (Range, Range);
fn sub((x, y): XY, (u, v): XY) -> XY {
    (x - u, y - v)
}
fn dot((x, y): XY, (u, v): XY) -> Range {
    x * u + y * v
}
fn cross((x, y): XY, (u, v): XY) -> Range {
    x * v - y * u
}
fn xy(v: PlineVertex) -> XY {
    (point(v.x), point(v.y))
}

// Bernstein coefficients of disk power times the positive denominator
// of the rational circular interpolant. Coordinates are relative to centre.
fn power(a: XY, b: XY, k: Range, r2: Range) -> [Range; 3] {
    let w = point(1.) + k * k;
    [
        w * (dot(a, a) - r2),
        (point(1.) - k * k) * (dot(a, b) - r2) + point(2.) * k * cross(a, b),
        w * (dot(b, b) - r2),
    ]
}

struct Cut {
    pos: XY,
    bulge: Range,
}

// A is inside, B outside. In odds r=t/(1-t) the power polynomial is
// c0 + 2*c1*r + c2*r², with exactly one positive root. Avoid cancellation
// and retain interval enclosures through the rational point and partial arc.
fn cut(a: XY, b: XY, k: Range, c: XY, r2: Range) -> Option<Cut> {
    let [c0, c1, c2] = power(sub(a, c), sub(b, c), k, r2);
    if c0.hi >= 0. || c2.lo <= 0. {
        return None;
    }
    let d = (c1 * c1 - c0 * c2).root()?;
    let r = if c1.lo >= 0. {
        (point(0.) - c0) * (d + c1).inv()?
    } else {
        (d - c1) * c2.inv()?
    };
    let w = point(1.) + k * k;
    let m = point(1.) - k * k;
    let den = (w * (point(1.) + r * r) + point(2.) * r * m).inv()?;
    let along = r * (r * w + m) * den;
    let normal = point(2.) * k * r * den;
    let (dx, dy) = sub(b, a);
    let x = a.0 + along * dx + normal * dy;
    let y = a.1 + along * dy - normal * dx;
    // tan(sweep/4) from the half-angle vector (w+m*r,2*k*r).
    let u = w + m * r;
    let v = point(2.) * k * r;
    let bulge = if k.lo == 0. && k.hi == 0. {
        point(0.)
    } else {
        v * (u + (u * u + v * v).root()?).inv()?
    };
    Some(Cut { pos: (x, y), bulge })
}

// For |k| <= 1 each shoulder lies in the closed disk with the shoulder
// chord as diameter. Bounding the two lengths therefore separates them.
// Separately require strict separation from the supporting circles of
// both the notch and closing arc, except for the shared endpoints. Check
// the original construction and the coordinates that will be written.
fn separated(ring: &Polyline) -> bool {
    let [q, a, b, p] = [0, 1, 2, 3].map(|i| xy(ring.at(i)));
    let (qa, bp, ab) = (sub(q, a), sub(b, p), sub(a, b));
    let reach = point(2.) * (dot(qa, qa) + dot(bp, bp));
    if reach.hi >= dot(ab, ab).lo {
        return false;
    }
    // Reverse the clockwise notch so each supporting arc is CCW.
    for (notch, start, end, k) in [
        (false, p, q, ring.at(3).bulge),
        (true, b, a, -ring.at(1).bulge),
    ] {
        let (dx, dy) = sub(end, start);
        let k = point(k);
        let m = point(1.) - k * k;
        let scale = point(4.) * k;
        // Origin at the arc start, all distances scaled by 4k.
        let center = (point(2.) * k * dx - m * dy, point(2.) * k * dy + m * dx);
        let relative = |v| {
            let (x, y) = sub(xy(v), start);
            sub((scale * x, scale * y), center)
        };
        for i in 0..3 {
            if notch && i == 1 {
                continue;
            }
            let (u, v) = (ring.at(i), ring.at(i + 1));
            let [c0, c1, c2] = power(
                relative(u),
                relative(v),
                point(u.bulge),
                dot(center, center),
            );
            // Shared endpoints have exactly zero power by construction.
            if notch {
                if c1.lo <= 0. || (if i == 0 { c0 } else { c2 }).lo <= 0. {
                    return false;
                }
            } else if (i != 0 && c0.hi >= 0.)
                || (i != 2 && c2.hi >= 0.)
                || (c1.hi >= 0. && (i != 1 || (c0 * c2 - c1 * c1).lo <= 0.))
            {
                return false;
            }
        }
    }
    true
}

type Output = Result<(Polyline, f64), String>;
pub(super) fn crescent(
    circle: &Polyline,
    ring: &Polyline,
    origin: [f64; 2],
    eps: f64,
) -> Option<Output> {
    if ring.vertex_count() != 3 {
        return None;
    }
    let (p, q) = (xy(circle.at(0)), xy(circle.at(1)));
    let c = (point(0.5) * (p.0 + q.0), point(0.5) * (p.1 + q.1));
    let r2 = point(0.25) * dot(sub(p, q), sub(p, q));
    for i in 0..3 {
        let (a, b, z) = (ring.at(i), ring.at((i + 1) % 3), ring.at((i + 2) % 3));
        if a.bulge >= 0. || z.bulge < 0. || b.bulge < 0. {
            continue;
        }
        let [s, t, u] = power(sub(xy(a), c), sub(xy(b), c), point(a.bulge), r2);
        if s.hi >= 0. || u.hi >= 0. || (t.hi >= 0. && (s * u - t * t).lo <= 0.) {
            continue;
        }
        // Restrict this path to nearly coincident notches. The ratio only
        // selects the algorithm, it never decides the sign of a predicate.
        let band = r2.lo / 64.;
        if [s, t, u].iter().any(|v| v.lo < -band || v.hi > band) {
            return None;
        }
        let left = cut(xy(a), xy(z), point(-z.bulge), c, r2)?;
        let right = cut(xy(b), xy(z), point(b.bulge), c, r2)?;
        // The CCW arc from the exit back to the entry must be minor.
        if cross(sub(right.pos, c), sub(left.pos, c)).lo <= 0. {
            return None;
        }
        let chord = sub(left.pos, right.pos);
        let l2 = dot(chord, chord);
        let diameter2 = point(4.) * r2;
        let back = l2.root()? * (diameter2.root()? + (diameter2 - l2).root()?).inv()?;
        if back.hi > 1. {
            return None;
        }
        let mut out = Polyline::new_closed();
        out.add(left.pos.0.mid(), left.pos.1.mid(), -left.bulge.mid());
        out.add(a.x, a.y, a.bulge);
        out.add(b.x, b.y, right.bulge.mid());
        out.add(right.pos.0.mid(), right.pos.1.mid(), back.mid());
        let invalid = || {
            Err(
                "Nonempty disk intersection cannot preserve its short arcs at this tolerance"
                    .to_string(),
            )
        };
        let mut longest = 0_f64;
        for (a, b) in out.iter_segments() {
            let length = (b.x - a.x).abs() + (b.y - a.y).abs();
            longest = longest.max(length);
            if (b.x - a.x).hypot(b.y - a.y) <= eps || (a.bulge != 0. && a.bulge.abs() < 1e-8) {
                return Some(invalid());
            }
        }
        // For |k|<=1, the normalized rational interpolant has denominator
        // 1+k²(1-2t)² >= 1. Both chord coefficients have derivatives
        // bounded by 4 in k and endpoint perturbation gain <= 2.
        let drift = left.pos.0.err() + left.pos.1.err() + right.pos.0.err() + right.pos.1.err();
        let uncertainty = left.bulge.err() + right.bulge.err() + back.err();
        let error = 16. * (drift + longest * uncertainty);
        let mut world = out.clone();
        crate::translate(&mut world, origin[0], origin[1]);
        if !error.is_finite()
            || error > eps
            || !separated(&out)
            || !separated(&world)
            || stable_area(&out) <= eps * eps
            || stable_area(&world) <= eps * eps
        {
            return Some(invalid());
        }
        return Some(Ok((out, error)));
    }
    None
}
