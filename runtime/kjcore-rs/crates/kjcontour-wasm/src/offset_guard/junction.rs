//! Several necks can reach the same width on different axes.
//! Resolve each pair from its original dyadic coordinates. Do not
//! rotate the entire chain or impose one ordering on its branches.
use super::*;
use crate::{arrangement, arrangement_events::events_with_level};

fn cross(u: Point, v: Point) -> f64 {
    u[0] * v[1] - u[1] * v[0]
}
fn norm(a: Point, b: Point) -> f64 {
    (a[0] - b[0]).hypot(a[1] - b[1])
}
fn unit(v: Point) -> Point {
    let h = v[0].hypot(v[1]);
    [v[0] / h, v[1] / h]
}
fn combine(a: Point, s: f64, b: Point, t: f64) -> Point {
    [a[0].mul_add(s, b[0] * t), a[1].mul_add(s, b[1] * t)]
}

pub(super) fn erode(
    p: &Polyline,
    d: f64,
    eps: f64,
    origin: Point,
    level: &mut u8,
) -> Option<Rings> {
    let n = p.vertex_count();
    if !(6..=48).contains(&n) || p.iter_vertexes().any(|v| v.bulge <= 0. || v.bulge > 1.) {
        return None;
    }
    let supported = |q: f64| q == 0. || q.abs() >= 2f64.powi(-180);
    if !supported(d)
        || p.iter_vertexes()
            .any(|v| !supported(v.x) || !supported(v.y))
    {
        return None;
    }
    let mut arcs = Vec::with_capacity(n);
    let mut cost: f64 = 0.;
    for pair in p.iter_segments() {
        let e = Edge::new(pair).ok()?;
        let k = e.start.bulge;
        if e.length * (1. + k * k) <= 4. * k * (d + 4. * eps) {
            return None;
        }
        let u = inward(e, false);
        let v = inward(e, true);
        let a = combine(u, d, [e.start.x, e.start.y], 1.);
        let b = combine(v, d, [e.end.x, e.end.y], 1.);
        arcs.push(Parallel {
            a,
            b,
            bulge: k,
            inward_start: u,
            inward_end: v,
        });
    }
    let prev = |i: usize| (i + n - 1) % n;
    let pt = |i: usize| [p.at(i).x, p.at(i).y];
    let mut pairs = vec![None; n];
    for i in 0..n {
        for j in i + 2..n - usize::from(i == 0) {
            let (a, b) = (pt(i), pt(j));
            // This filter only selects a local construction. The
            // exact squared gap below determines the event type.
            if (norm(a, b) - 2. * d).abs() > 0.02 * d {
                continue;
            }
            let facing = |k: usize, q: Point| {
                cross(arcs[prev(k)].inward_end, q) < 0. && cross(q, arcs[k].inward_start) < 0.
            };
            let dir = [b[0] - a[0], b[1] - a[1]];
            if !facing(i, dir) || !facing(j, [-dir[0], -dir[1]]) {
                continue;
            }
            if pairs[i].is_some() || pairs[j].is_some() {
                return None;
            }
            pairs[i] = Some(j);
            pairs[j] = Some(i);
        }
    }
    if pairs.iter().flatten().count() < 4 {
        return None;
    }
    *level = (*level).max(3);
    let mut joints = vec![Vec::new(); n];
    let mut next: Vec<_> = (1..=n).map(|k| k % n).collect();
    let mut splits = 0;
    let mut contacts = Vec::new();
    let mut sweep: f64 = 0.;
    for i in 0..n {
        let k = prev(i);
        let u = arcs[k].inward_end;
        let Some(j) = pairs[i] else {
            let (a, b) = (arcs[k].b, arcs[i].a);
            let gap = norm(a, b);
            if gap <= eps {
                let mid = combine(a, 0.5, b, 0.5);
                cost = cost.max(norm(mid, a)).max(norm(mid, b));
                arcs[i].a = mid;
            } else {
                let v = arcs[i].inward_start;
                let mid = unit(combine(u, 1., v, 1.));
                joints[k].push((a, join(u, mid)?));
                joints[k].push((combine(mid, d, pt(i), 1.), join(mid, v)?));
            }
            continue;
        };
        let (a, b) = (pt(i), pt(j));
        let delta = [
            difference(b[0] * 0.5, a[0] * 0.5),
            difference(b[1] * 0.5, a[1] * 0.5),
        ];
        let h2 = Expansion::norm2(&delta);
        let h = h2.value().sqrt();
        let de = difference(d, 0.);
        let gap = h2.plus(&de.product(&de), -1.).value();
        let split = gap <= 0.;
        if split && i < j {
            splits += 1;
        }
        let z = if split { (-gap).sqrt() } else { gap / (h + d) };
        let normal = unit([b[0] - a[0], b[1] - a[1]]);
        let axis = [-normal[1], normal[0]];
        let exact_axis = [difference(a[1], b[1]), difference(b[0], a[0])];
        let dir = if split {
            axis
        } else {
            [-normal[0], -normal[1]]
        };
        let center = combine(a, 0.5, b, 0.5);
        let x = usize::from(dir[1].abs() > dir[0].abs());
        let moved = z.max(shift(center[x], origin[x], z * dir[x].abs()) / dir[x].abs());
        let tip = combine(dir, moved, center, 1.);
        cost = cost.max(moved - z);
        if gap == 0. && i < j {
            contacts.push([tip[0] + origin[0], tip[1] + origin[1]]);
        }
        if gap != 0. {
            for o in [[0., 0.], origin] {
                let diff = |k: usize| {
                    difference(tip[k] + o[k], o[k]).plus(&difference(a[k] * 0.5, -b[k] * 0.5), -1.)
                };
                if diff(x).value() * dir[x] <= 0. {
                    return None;
                }
            }
        }
        let to = if split { j } else { i };
        let (left, right) = if split {
            (
                combine(axis, z / d, normal, h / d),
                combine(axis, z / d, normal, -h / d),
            )
        } else {
            (normal, normal)
        };
        let mut guard = |m: Point, mut bulge: f64| -> Option<f64> {
            let prior = bulge;
            for o in [[0., 0.], origin] {
                bulge = bounded_axis(tip, m, o, &exact_axis, bulge)?;
            }
            sweep = sweep.max(norm(tip, m) * (bulge - prior).abs());
            Some(bulge)
        };
        let v = arcs[to].inward_start;
        let k1 = guard(arcs[k].b, join(u, left)?)?;
        let k2 = guard(arcs[to].a, join(right, v)?)?;
        joints[k].push((arcs[k].b, k1));
        joints[k].push((tip, k2));
        next[k] = to;
    }
    cost = cost * 2f64.sqrt() + sweep;
    if cost > eps {
        return None;
    }
    let mut seen = vec![false; n];
    let mut rings = Vec::new();
    for i in 0..n {
        if seen[i] {
            continue;
        }
        let mut r = Polyline::new_closed();
        let mut k = i;
        loop {
            if seen[k] {
                return None;
            }
            seen[k] = true;
            let p = arcs[k].a;
            r.add(p[0], p[1], arcs[k].bulge);
            for (v, t) in &joints[k] {
                r.add(v[0], v[1], *t);
            }
            k = next[k];
            if k == i {
                break;
            }
        }
        if crate::stable_area(&r) <= eps * eps {
            return None;
        }
        rings.push((r, false, cost));
    }
    if rings.len() != splits + 1 {
        return None;
    }
    let mut written: Vec<Polyline> = Vec::new();
    for (p, _, _) in &rings {
        let mut q = p.clone();
        crate::translate(&mut q, origin[0], origin[1]);
        if q.iter_segments()
            .any(|(a, b)| (a.x - b.x).hypot(a.y - b.y) <= eps)
            || arrangement::self_crossing(&q, level).ok()?
        {
            return None;
        }
        for other in &written {
            for (a, b) in q.iter_segments() {
                for (c, d) in other.iter_segments() {
                    for point in events_with_level(a, b, c, d, level).ok()? {
                        if !contacts.contains(&point)
                            || ![[a.x, a.y], [b.x, b.y]].contains(&point)
                            || ![[c.x, c.y], [d.x, d.y]].contains(&point)
                        {
                            return None;
                        }
                    }
                }
            }
        }
        written.push(q);
    }
    for tip in contacts {
        if written
            .iter()
            .flat_map(|r| r.iter_vertexes())
            .filter(|v| [v.x, v.y] == tip)
            .count()
            != 2
        {
            return None;
        }
    }
    Some(rings)
}
