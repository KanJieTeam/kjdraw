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

// A nearly smooth join can open a short gap (or overlap) in its
// inward parallels. Transport each tangent to the common midpoint.
// Sweeps follow the actual parallel circles rather than reusing the
// original bulges after moving the endpoints.
fn blend(
    p: &[(crate::PlineVertex, crate::PlineVertex)],
    arcs: &mut [Parallel],
    k: usize,
    i: usize,
    d: f64,
    eps: f64,
) -> Option<f64> {
    let a = arcs[k].b;
    let b = arcs[i].a;
    let gap = norm(a, b);
    if gap > d * 1e-5 {
        return None;
    }
    let mid = combine(a, 0.5, b, 0.5);
    let mut cost = gap * gap / d;
    let mut adjust = |index: usize, end: Point, normal: Point, sign: f64| {
        let e = Edge::new(p[index]).ok()?;
        let b = e.start.bulge;
        let radius = e.length * (1. + b * b) / (4. * b) - d;
        if gap > 1e-5 * radius || gap > 1e-5 * norm(arcs[index].a, arcs[index].b) {
            return None;
        }
        let delta = [mid[0] - end[0], mid[1] - end[1]];
        let radial = delta[0] * normal[0] + delta[1] * normal[1];
        // Apply the polar angle correction directly in quarter-angle
        // tangent coordinates. Its sign reverses at an arc start.
        let x = radius - radial;
        let y = cross(delta, normal);
        let half = y / (x + x.hypot(y));
        let t = sign * half / (1. + half.hypot(1.));
        let old = arcs[index].bulge;
        let k = (old + t) / (1. - old * t);
        if !(k > 0. && k <= 1.) {
            return None;
        }
        cost += radial.abs() + gap * gap / radius + 16. * f64::EPSILON * e.length;
        Some(k)
    };
    let start = adjust(k, a, arcs[k].inward_end, 1.)?;
    let end = adjust(i, b, arcs[i].inward_start, -1.)?;
    cost *= 4.;
    if !cost.is_finite() || cost > eps * 0.1 {
        return None;
    }
    arcs[k].bulge = start;
    arcs[i].bulge = end;
    arcs[i].a = mid;
    Some(cost)
}

pub(super) fn erode(
    p: &Polyline,
    d: f64,
    eps: f64,
    origin: Point,
    level: &mut u8,
) -> Option<Rings> {
    build(p, None, d, eps, origin, level, &mut Band::Absent)
}

enum Band {
    Absent,
    Matched,
    Check(usize, Vec<Point>),
}

pub(in crate::offset_guard) fn band(
    input: &[Polyline],
    d: f64,
    eps: f64,
    origin: Point,
    level: &mut u8,
    fallback: impl FnOnce(&mut u8) -> Result<Rings, String>,
) -> Option<Result<Rings, String>> {
    let (outer, hole) = if crate::stable_area(&input[0]) > 0. {
        (&input[0], &input[1])
    } else {
        (&input[1], &input[0])
    };
    if crate::stable_area(outer) <= 0. || crate::stable_area(hole) >= 0. || hole.vertex_count() < 3
    {
        return None;
    }
    let mut matched = Band::Absent;
    let output = build(outer, Some(hole), d, eps, origin, level, &mut matched);
    // Once the complete ring of opposed tips is known, an unchecked
    // fallback could turn a positive gap into a contact.
    let candidate = match matched {
        Band::Absent => return None,
        Band::Matched => output,
        Band::Check(cuts, tips) => fallback(level)
            .ok()
            .and_then(|rings| certify(rings, true, cuts, tips, origin, eps, level)),
    };
    Some(candidate.ok_or_else(|| "Cannot preserve the offset contacts of a closed band".into()))
}

fn build(
    outer: &Polyline,
    inner: Option<&Polyline>,
    d: f64,
    eps: f64,
    origin: Point,
    level: &mut u8,
    matched: &mut Band,
) -> Option<Rings> {
    let band = inner.is_some();
    let mid = outer.vertex_count();
    let n = mid + inner.map_or(0, |q| q.vertex_count());
    if n < 6 || (!band && n > 48) {
        return None;
    }
    let mut edges: Vec<_> = outer.iter_segments().collect();
    if let Some(q) = inner {
        edges.extend(q.iter_segments());
    }
    if edges.iter().any(|(v, _)| v.bulge <= 0. || v.bulge > 1.) {
        return None;
    }
    let supported = |q: f64| q == 0. || q.abs() >= 2f64.powi(-180);
    if !supported(d)
        || edges
            .iter()
            .any(|(v, _)| !supported(v.x) || !supported(v.y))
    {
        return None;
    }
    let mut arcs = Vec::with_capacity(n);
    let mut cost: f64 = 0.;
    for &pair in &edges {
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
    // Flatten the two edge lists without joining their cycles.
    // Branch closures will swap successors only at matched tips.
    let prev = |i: usize| {
        if i == 0 {
            mid - 1
        } else if i == mid {
            n - 1
        } else {
            i - 1
        }
    };
    let pt = |i: usize| [edges[i].0.x, edges[i].0.y];
    let mut pairs = vec![None; n];
    for i in 0..n {
        for j in i + 1..n {
            if prev(j) == i || prev(i) == j {
                continue;
            }
            let (a, b) = (pt(i), pt(j));
            if (a[0] - b[0]).abs() > 3. * d || (a[1] - b[1]).abs() > 3. * d {
                continue;
            }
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
            if pairs[i].is_some() || pairs[j].is_some() || (band && (i < mid) == (j < mid)) {
                return None;
            }
            pairs[i] = Some(j);
            pairs[j] = Some(i);
        }
    }
    if pairs.iter().flatten().count() < 4 || (band && pairs[mid..].iter().any(Option::is_none)) {
        return None;
    }
    *level = (*level).max(3);
    if band {
        *matched = Band::Matched;
        // Above the direct construction limit, keep the ordinary
        // offset only if it preserves the independently predicted cuts.
        if n > 128 {
            let mut cuts = 0;
            let mut tips = Vec::new();
            for (i, j) in pairs.iter().enumerate().skip(mid) {
                let (a, b) = (pt(i), pt((*j)?));
                let delta = [
                    difference(b[0] * 0.5, a[0] * 0.5),
                    difference(b[1] * 0.5, a[1] * 0.5),
                ];
                let de = difference(d, 0.);
                let gap = Expansion::norm2(&delta).plus(&de.product(&de), -1.).value();
                cuts += usize::from(gap <= 0.);
                if gap == 0. {
                    let center = combine(a, 0.5, b, 0.5);
                    tips.push([center[0] + origin[0], center[1] + origin[1]]);
                }
            }
            *matched = Band::Check(cuts, tips);
            return None;
        }
    }
    let mut joints = vec![Vec::new(); n];
    let mut next = vec![0; n];
    for j in 0..n {
        next[prev(j)] = j;
    }
    let mut splits = 0;
    let mut contacts = Vec::new();
    let mut sweep: f64 = 0.;
    let mut anchor: f64 = 0.;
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
            } else if let Some(charge) = blend(&edges, &mut arcs, k, i, d, eps) {
                cost = cost.max(charge);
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
        // At exact contact, fit the two fillets through the endpoints
        // that will actually be emitted. Accept a world endpoint only
        // if it has an exact local preimage. Other joins stay untouched.
        if gap == 0. {
            let mut emitted = |m: Point| {
                let (w, err) = crate::checked_translation(m[0], m[1], origin[0], origin[1]);
                let (q, back) = crate::checked_translation(w[0], w[1], -origin[0], -origin[1]);
                if back == [0., 0.] {
                    anchor = anchor.max(err[0].hypot(err[1]));
                    q
                } else {
                    m
                }
            };
            arcs[k].b = emitted(arcs[k].b);
            arcs[to].a = emitted(arcs[to].a);
        }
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
    cost = (cost + anchor) * 2f64.sqrt() + sweep;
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
        let area = crate::stable_area(&r);
        if area.abs() <= eps * eps {
            return None;
        }
        rings.push((r, area < 0., cost));
    }
    certify(rings, band, splits, contacts, origin, eps, level)
}

fn certify(
    rings: Rings,
    band: bool,
    splits: usize,
    contacts: Vec<Point>,
    origin: Point,
    eps: f64,
    level: &mut u8,
) -> Option<Rings> {
    // The first cut opens a band. Each further cut adds a component.
    // Before any cut the original hole must remain.
    let expected = if !band {
        splits + 1
    } else if splits == 0 {
        2
    } else {
        splits
    };
    if rings.len() != expected
        || rings.iter().filter(|r| r.1).count() != usize::from(band && splits == 0)
    {
        return None;
    }
    let mut written: Vec<Polyline> = Vec::new();
    let mut budget = 250_000usize;
    for (p, _, cost) in &rings {
        let mut q = p.clone();
        let translation = crate::translate(&mut q, origin[0], origin[1]);
        // A new near-smooth construction can fit locally but exhaust
        // the combined budget in a remote frame. Retain the normal
        // offset path if the candidate cannot be written.
        crate::add_translation_error(*cost, translation, eps).ok()?;
        if q.iter_segments()
            .any(|(a, b)| (a.x - b.x).hypot(a.y - b.y) <= eps)
            || arrangement::self_crossing(&q, level).ok()?
        {
            return None;
        }
        for other in &written {
            budget = budget.checked_sub(q.vertex_count() * other.vertex_count())?;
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
