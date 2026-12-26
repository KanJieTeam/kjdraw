//! Erode a monotone chain of circular lobes. The two walls need not
//! use the same bulges. Opposing tips lie on normals to the chain axis.
//! Between tips, the signed inward parallels preserve the original sweep.
use super::{difference, Edge, Expansion, PlineSource, PlineSourceMut, Polyline, Rings};

#[path = "junction.rs"]
pub(super) mod junction;

type Point = [f64; 2];

struct Parallel {
    a: Point,
    b: Point,
    inward_start: Point,
    inward_end: Point,
    bulge: f64,
}

fn inward(e: Edge, end: bool) -> Point {
    let b = e.start.bulge;
    let sin = if end { -2. * b } else { 2. * b };
    let cos = 1. - b * b;
    [
        (sin * e.ux - cos * e.uy) / (1. + b * b),
        (sin * e.uy + cos * e.ux) / (1. + b * b),
    ]
}

// Angle between two inward normals, traversed clockwise.
fn join(u: Point, v: Point) -> Option<f64> {
    let dot = u[0] * v[0] + u[1] * v[1];
    let cross = u[0] * v[1] - u[1] * v[0];
    (dot >= 0. && cross < 0.).then(|| cross / (1. + dot + (1. + dot).hypot(cross)))
}

fn shift(center: f64, origin: f64, value: f64) -> f64 {
    if value == 0. || ((center + value) + origin) != ((center - value) + origin) {
        return value;
    }
    let grid = center.abs().max((center + origin).abs());
    value.max(grid.next_up() - grid)
}

// A fillet which turns beyond a horizontal tangent at a neck can
// cross its opposite a second time. For a chord with longitudinal
// and transverse projections dx and dy, require
//     |dy| (1-b^2) > 2 |dx| |b|.
// Enforce this in the coordinates that will actually be written.
// 'axis' need not be normalized: the same factor multiplies both sides.
pub(super) fn bounded(tip: Point, m: Point, origin: Point, axis: Point, k: f64) -> Option<f64> {
    bounded_axis(tip, m, origin, &axis.map(|x| difference(x, 0.)), k)
}

fn bounded_axis(tip: Point, m: Point, origin: Point, axis: &[Expansion; 2], k: f64) -> Option<f64> {
    let x = difference(m[0] + origin[0], tip[0] + origin[0]);
    let y = difference(m[1] + origin[1], tip[1] + origin[1]);
    let abs = |t: Expansion| {
        if t.value() < 0. {
            difference(0., 0.).plus(&t, -1.)
        } else {
            t
        }
    };
    let dx = abs(x.product(&axis[0]).plus(&y.product(&axis[1]), 1.));
    let dy = abs(y.product(&axis[0]).plus(&x.product(&axis[1]), -1.));
    let safe = |b: f64| {
        let a = difference(b, 0.);
        let cos = difference(1., 0.).plus(&a.product(&a), -1.);
        dy.product(&cos)
            .plus(&dx.product(&difference(2. * b, 0.)), -1.)
            .value()
            > 0.
    };
    if safe(k.abs()) {
        return Some(k);
    }
    let t = dy.value() / (dx.value() + dx.value().hypot(dy.value()));
    let reduced = t * (1. - 8. * f64::EPSILON);
    (reduced > 0. && reduced <= k.abs() && safe(reduced)).then_some(-reduced)
}

pub(super) fn erode(
    p: &Polyline,
    d: f64,
    eps: f64,
    origin: Point,
    level: &mut u8,
) -> Option<Rings> {
    chain(p, d, eps, origin).or_else(|| junction::erode(p, d, eps, origin, level))
}

fn chain(p: &Polyline, d: f64, eps: f64, origin: Point) -> Option<Rings> {
    let count = p.vertex_count();
    if !(4..=128).contains(&count)
        || count % 2 != 0
        || p.iter_vertexes().any(|v| v.bulge <= 0. || v.bulge > 1.)
    {
        return None;
    }
    if let Some(rings) = horizontal(p, d, eps, origin) {
        return Some(rings);
    }
    // Quarter turns preserve the dyadic tests without new rounding.
    let mut q = Polyline::new_closed();
    for v in p.iter_vertexes() {
        q.add(v.y, -v.x, v.bulge);
    }
    let Some(mut rings) = horizontal(&q, d, eps, [origin[1], -origin[0]]) else {
        return oblique(p, d, eps, origin);
    };
    for (r, _, _) in &mut rings {
        for i in 0..r.vertex_count() {
            let a = r.at(i);
            r.set(i, -a.y, a.x, a.bulge);
        }
    }
    Some(rings)
}

fn horizontal(p: &Polyline, d: f64, eps: f64, origin: Point) -> Option<Rings> {
    let count = p.vertex_count();
    let first = (0..count).min_by(|&i, &j| p.at(i).x.total_cmp(&p.at(j).x))?;
    build(p, d, eps, origin, first, [1., 0.])
}

fn oblique(p: &Polyline, d: f64, eps: f64, origin: Point) -> Option<Rings> {
    let count = p.vertex_count();
    let supported = |x: f64| x == 0. || x.abs() >= 2f64.powi(-180);
    if !supported(d)
        || p.iter_vertexes()
            .any(|v| !supported(v.x) || !supported(v.y))
    {
        return None;
    }
    // Each possible pair of opposing caps determines the axis.
    // No angle tolerance or rounded rotation selects a neck.
    for i in 0..count / 2 {
        let a = p.at(i);
        let b = p.at(i + count / 2);
        let axis = [b.x - a.x, b.y - a.y];
        if axis.contains(&0.) {
            continue;
        }
        let exact = |a, b, c| difference(b, a).plus(&difference(c, 0.), -1.).value() == 0.;
        if !exact(a.x, b.x, axis[0]) || !exact(a.y, b.y, axis[1]) {
            continue;
        }
        let c = p.at((i + 1) % count);
        let f = p.at((i + count - 1) % count);
        if difference(f.x, c.x)
            .product(&difference(axis[0], 0.))
            .plus(&difference(f.y, c.y).product(&difference(axis[1], 0.)), 1.)
            .value()
            != 0.
        {
            continue;
        }
        if let Some(rings) = build(p, d, eps, origin, i, axis) {
            return Some(rings);
        }
    }
    None
}

fn build(
    p: &Polyline,
    d: f64,
    eps: f64,
    origin: Point,
    first: usize,
    axis: Point,
) -> Option<Rings> {
    let count = p.vertex_count();
    let n = count / 2;
    let tilted = axis[1] != 0.;
    let length = axis[0].hypot(axis[1]);
    let unit = [axis[0] / length, axis[1] / length];
    let normal = [-unit[1], unit[0]];
    let project = |q: Point| {
        [
            q[0] * unit[0] + q[1] * unit[1],
            q[0] * normal[0] + q[1] * normal[1],
        ]
    };
    let point = |i: usize| p.at((first + i) % count);
    let mut arcs = Vec::with_capacity(count);
    let mut cost: f64 = 0.;
    for i in 0..count {
        let (x, y) = (point(i), point(i + 1));
        if project([y.x - x.x, y.y - x.y])[0] * (if i < n { 1. } else { -1. }) <= 0. {
            return None;
        }
        let e = Edge::new((x, y)).ok()?;
        let b = x.bulge;
        let radius = e.length * (1. + b * b) / (4. * b);
        if radius <= d + 4. * eps {
            return None;
        }
        let u = inward(e, false);
        let v = inward(e, true);
        let a = [u[0].mul_add(d, x.x), u[1].mul_add(d, x.y)];
        let b = [v[0].mul_add(d, y.x), v[1].mul_add(d, y.y)];
        arcs.push(Parallel {
            a,
            b,
            bulge: x.bulge,
            inward_start: project(u),
            inward_end: project(v),
        });
    }
    // Both end caps are represented by two arcs. They must already
    // be tangent to the precision of their input representation.
    let centerline = difference(point(count - 1).y * 0.5, -point(1).y * 0.5);
    let mid = centerline.value();
    for i in [0, n] {
        let v = point(i);
        let sign = if i == 0 { 1. } else { -1. };
        let cap = if tilted {
            [
                unit[0].mul_add(sign * d, v.x),
                unit[1].mul_add(sign * d, v.y),
            ]
        } else {
            [v.x + sign * d, mid]
        };
        let u = &arcs[i];
        let w = &arcs[(i + count - 1) % count];
        if (!tilted && (v.y - mid).abs() > eps / 16.)
            || u.inward_start[0] * sign < 0.99
            || w.inward_end[0] * sign < 0.99
        {
            return None;
        }
        let displacement = |a: Point| (a[0] - cap[0]).hypot(a[1] - cap[1]);
        cost = cost.max(displacement(u.a)).max(displacement(w.b));
        arcs[i].a = cap;
    }
    let grid = |p: Point| {
        [
            (p[0] + origin[0]) - origin[0],
            (p[1] + origin[1]) - origin[1],
        ]
    };
    let mut next = (1..=count).map(|i| i % count).collect::<Vec<_>>();
    let mut joints = vec![None; count];
    for i in 1..n {
        let j = count - i;
        let (a, b) = (point(i), point(j));
        let de = difference(d, 0.);
        let (center, h, room, z) = if tilted {
            let x = difference(axis[0], 0.);
            let y = difference(axis[1], 0.);
            let offset = [
                difference(a.x * 0.5, -b.x * 0.5),
                difference(a.y * 0.5, -b.y * 0.5),
            ];
            let delta = [
                difference(b.x * 0.5, a.x * 0.5),
                difference(b.y * 0.5, a.y * 0.5),
            ];
            let head = point(0);
            let qx = offset[0].clone().plus(&difference(head.x, 0.), -1.);
            let qy = offset[1].clone().plus(&difference(head.y, 0.), -1.);
            // The midpoint must be on the axis and the segment exactly normal to it.
            if x.product(&qy).plus(&y.product(&qx), -1.).value() != 0.
                || x.product(&delta[0]).plus(&y.product(&delta[1]), 1.).value() != 0.
                || x.product(&delta[1])
                    .plus(&y.product(&delta[0]), -1.)
                    .value()
                    <= 0.
            {
                return None;
            }
            let center = [offset[0].value(), offset[1].value()];
            let h2 = Expansion::norm2(&delta);
            let h = h2.value().sqrt();
            // Classify before taking any roots. A near-contact must
            // not become a tangency through rotation or cancellation.
            let gap = h2.plus(&de.product(&de), -1.).value();
            let z = if gap <= 0. {
                (-gap).sqrt()
            } else {
                gap / (h + d)
            };
            (center, h, gap, z)
        } else {
            if a.x != b.x
                || a.y >= b.y
                || centerline
                    .clone()
                    .plus(&difference(b.y * 0.5, -a.y * 0.5), -1.)
                    .value()
                    != 0.
            {
                return None;
            }
            let h = difference(b.y * 0.5, a.y * 0.5);
            let room = h.clone().plus(&de, -1.).value();
            let z = if room <= 0. {
                ((-room) * (h.value() + d)).sqrt()
            } else {
                room
            };
            ([a.x, mid], h.value(), room, z)
        };
        let separated = room <= 0.;
        let dir = if separated { unit } else { normal };
        let moved = if tilted {
            // Reserve a grid step only on the better-resolved component.
            // The projected component on the other axis may underflow to zero.
            let j = usize::from(dir[1].abs() > dir[0].abs());
            z.max(shift(center[j], origin[j], z * dir[j].abs()) / dir[j].abs())
        } else if separated {
            shift(a.x, origin[0], z)
        } else {
            shift(mid, origin[1], z)
        };
        cost = cost.max(moved - z);
        for (k, side) in [(i, -1.), (j, 1.)] {
            let dest = if separated { count - k } else { k };
            let from = &arcs[k - 1];
            let to = &arcs[dest];
            let tip = [
                dir[0].mul_add(side * moved, center[0]),
                dir[1].mul_add(side * moved, center[1]),
            ];
            if tilted && room != 0. {
                // Rounding either nonzero half-gap into a shared point
                // would silently change the topology. Check the side of
                // the original midpoint before and after world writeback.
                let t = grid(tip);
                let w = if separated { axis } else { [-axis[1], axis[0]] };
                for delta in [[0., 0.], origin] {
                    let x = difference(t[0] + delta[0], delta[0])
                        .plus(&difference(a.x * 0.5, -b.x * 0.5), -1.);
                    let y = difference(t[1] + delta[1], delta[1])
                        .plus(&difference(a.y * 0.5, -b.y * 0.5), -1.);
                    if x.product(&difference(w[0], 0.))
                        .plus(&y.product(&difference(w[1], 0.)), 1.)
                        .value()
                        * side
                        <= 0.
                    {
                        return None;
                    }
                }
            }
            let u = from.inward_end;
            let v = to.inward_start;
            let (left, right) = if separated {
                (
                    [side * (z / d), -side * (h / d)],
                    [side * (z / d), side * (h / d)],
                )
            } else {
                ([0., -side], [0., -side])
            };
            if u[0] * side <= 0.
                || u[1] * side >= 0.
                || v[0] * (if separated { side } else { -side }) <= 0.
                || v[1] * (if separated { -side } else { side }) >= 0.
            {
                return None;
            }
            let k1 = join(u, left)?;
            let k2 = join(right, v)?;
            next[k - 1] = dest;
            joints[k - 1] = Some((from.b, k1, tip, k2));
        }
    }
    // Choose writeable endpoints on the final lattice. A coincident
    // contact must have one representation for every incident piece.
    let norm = |a: Point, b: Point| (a[0] - b[0]).hypot(a[1] - b[1]);
    let mut shift_cost: f64 = 0.;
    let mut sweep_cost: f64 = 0.;
    for k in 0..count {
        let Some((a, mut u, b, mut v)) = joints[k] else {
            continue;
        };
        let dest = next[k];
        let tip = grid(b);
        let mut tangent = |q: Point, k: &mut f64| -> Option<Point> {
            let prior = *k;
            let mut m = grid(q);
            // A tiny residual fillet can round below the writable
            // chord length. Try the nearest admissible transverse
            // coordinate and recompute its radius-d sweep. Charge
            // both changes or fall back if they exceed the budget.
            if norm(m, tip) <= eps {
                if tilted {
                    return None;
                }
                let side = (q[1] - mid).signum();
                let y = mid + origin[1];
                let mut end = y + side * eps;
                if (end - y).abs() <= eps {
                    end = if side > 0. {
                        end.next_up()
                    } else {
                        end.next_down()
                    };
                }
                m[1] = end - origin[1];
                let chord = norm(m, tip);
                if chord >= d || chord <= eps {
                    return None;
                }
                let bulge = -chord / (2. * d + (4. * d * d - chord * chord).sqrt());
                *k = bulge;
            }
            for shift in [[0., 0.], origin] {
                *k = bounded(tip, m, shift, axis, *k)?;
            }
            sweep_cost = sweep_cost.max(norm(m, tip) * (*k - prior).abs());
            shift_cost = shift_cost.max(norm(m, q));
            Some(m)
        };
        let aa = tangent(a, &mut u)?;
        let cc = tangent(arcs[dest].a, &mut v)?;
        shift_cost = shift_cost.max(norm(tip, b));
        arcs[dest].a = cc;
        joints[k] = Some((aa, u, tip, v));
    }
    // On arcs up to a semicircle, transporting a fixed bulge
    // between moved endpoints amplifies their error by at most
    // sqrt(2). Charge sweep changes separately on the new chord.
    cost = (cost + shift_cost) * 2f64.sqrt() + sweep_cost;
    if cost > eps {
        return None;
    }
    let mut seen = vec![false; count];
    let mut rings = Vec::new();
    for i in 0..count {
        if seen[i] {
            continue;
        }
        let mut k = i;
        let mut ring = Polyline::new_closed();
        loop {
            if seen[k] {
                return None;
            }
            seen[k] = true;
            let arc = &arcs[k];
            if project([arc.b[0] - arc.a[0], arc.b[1] - arc.a[1]])[0]
                * (if k < n { 1. } else { -1. })
                <= 0.
            {
                return None;
            }
            ring.add(arc.a[0], arc.a[1], arc.bulge);
            if let Some((a, u, b, v)) = joints[k] {
                ring.add(a[0], a[1], u);
                ring.add(b[0], b[1], v);
            }
            k = next[k];
            if k == i {
                break;
            }
        }
        if ring
            .iter_segments()
            .any(|(a, b)| (a.x - b.x).hypot(a.y - b.y) <= eps)
        {
            return None;
        }
        rings.push((ring, false, cost));
    }
    Some(rings)
}
