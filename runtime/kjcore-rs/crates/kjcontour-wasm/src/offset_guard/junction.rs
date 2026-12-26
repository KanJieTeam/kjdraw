//! Several necks can reach the same width on different axes.
//! Resolve each pair from its original dyadic coordinates. Do not
//! rotate the entire chain or impose one ordering on its branches.
use super::*;
use crate::{arrangement, arrangement_events::events_with_level};

const CROSS_RING_PAIRS: usize = 250_000;
const CANDIDATE_PAIRS: usize = 4_000_000;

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
        let delta = [mid[0] - end[0], mid[1] - end[1]];
        let radial = delta[0] * normal[0] + delta[1] * normal[1];
        // A line has no angular correction. Its distance to the original
        // supporting line is affine along the adjusted segment. A bound
        // on the normal displacement at both ends also bounds the interior.
        if b == 0. {
            if gap > 1e-5 * e.length {
                return None;
            }
            cost += radial.abs() + 16. * f64::EPSILON * e.length;
            return Some(0.);
        }
        let radius = e.length * (1. + b * b) / (4. * b) - d;
        if gap > 1e-5 * radius || gap > 1e-5 * norm(arcs[index].a, arcs[index].b) {
            return None;
        }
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
    build(p, &[], d, eps, origin, level, &mut Band::Absent)
}

enum Band {
    Absent,
    Matched,
    Check(Topology),
}

pub(in crate::offset_guard) fn band(
    input: &[Polyline],
    d: f64,
    eps: f64,
    origin: Point,
    level: &mut u8,
    fallback: impl FnOnce(&mut u8) -> Result<Rings, String>,
) -> Option<Result<Rings, String>> {
    let mut outer = None;
    let mut holes = Vec::new();
    for ring in input {
        if crate::stable_area(ring) > 0. {
            if outer.replace(ring).is_some() {
                return None;
            }
        } else {
            if ring.vertex_count() < 3 {
                return None;
            }
            holes.push(ring);
        }
    }
    let mut matched = Band::Absent;
    let output = build(outer?, &holes, d, eps, origin, level, &mut matched);
    // Once the complete ring of opposed tips is known, an unchecked
    // fallback could turn a positive gap into a contact.
    let candidate = match matched {
        Band::Absent => return None,
        Band::Matched => output,
        Band::Check(topology) => output.or_else(|| {
            fallback(level)
                .ok()
                .and_then(|rings| certify(rings, topology, origin, eps, level))
        }),
    };
    Some(candidate.ok_or_else(|| "Cannot preserve the offset contacts of a closed band".into()))
}

#[derive(Clone)]
struct Topology {
    parts: usize,
    holes: usize,
    contacts: Vec<Point>,
    keep: Vec<bool>,
}

// Boundary cycles form the dual graph. Removing a neck joins two
// complementary regions or, if they are connected already, splits
// material. A point contact on a bridge does not open a passage:
// leave its two cycles separate to avoid a self-touching walk.
fn topology(
    pairs: &[Option<usize>],
    face: &[usize],
    count: usize,
    pt: impl Fn(usize) -> Point,
    d: f64,
    origin: Point,
) -> Topology {
    let mut graph = vec![Vec::new(); count];
    let mut cuts = 0;
    let mut exact = vec![false; pairs.len()];
    let mut contacts = Vec::new();
    let de = difference(d, 0.);
    let d2 = de.product(&de);
    for (i, partner) in pairs.iter().enumerate() {
        let Some(j) = *partner else {
            continue;
        };
        if i >= j {
            continue;
        }
        let (a, b) = (pt(i), pt(j));
        let delta = [
            difference(b[0] * 0.5, a[0] * 0.5),
            difference(b[1] * 0.5, a[1] * 0.5),
        ];
        let gap = Expansion::norm2(&delta).plus(&d2, -1.).value();
        if gap > 0. {
            continue;
        }
        cuts += 1;
        if gap == 0. {
            exact[i] = true;
            let q = combine(a, 0.5, b, 0.5);
            contacts.push([q[0] + origin[0], q[1] + origin[1]]);
        }
        let (a, b) = (face[i], face[j]);
        graph[a].push((b, i));
        graph[b].push((a, i));
    }
    // Depth is bounded by the input ring count. Use the edge ID for
    // the parent test: parallel cuts between the same faces are common.
    fn dfs(
        root: usize,
        parent: usize,
        graph: &[Vec<(usize, usize)>],
        seen: &mut [usize],
        depth: usize,
        bridges: &mut Vec<usize>,
    ) -> usize {
        seen[root] = depth;
        let mut low = depth;
        for &(other, id) in &graph[root] {
            if id == parent {
                continue;
            }
            if seen[other] != 0 {
                low = low.min(seen[other]);
            } else {
                let child = dfs(other, id, graph, seen, depth + 1, bridges);
                if child > depth {
                    bridges.push(id);
                }
                low = low.min(child);
            }
        }
        low
    }
    let mut seen = vec![0; count];
    let mut bridges = Vec::new();
    let mut regions = 0;
    for id in 0..count {
        if seen[id] == 0 {
            regions += 1;
            dfs(id, usize::MAX, &graph, &mut seen, 1, &mut bridges);
        }
    }
    let mut keep = vec![false; pairs.len()];
    let mut holes = regions - 1;
    for id in bridges {
        if exact[id] {
            keep[id] = true;
            keep[pairs[id].unwrap()] = true;
            holes += 1;
        }
    }
    Topology {
        parts: 1 + cuts + regions - count,
        holes,
        contacts,
        keep,
    }
}

// Replace one endpoint of a positive minor arc while preserving its
// radius. Account for the displacement of the entire supporting circle,
// including roundoff in the two center calculations.
fn refit_minor(
    old: [Point; 2],
    new: [Point; 2],
    bulge: f64,
    extension: f64,
    eps: f64,
) -> Option<(f64, f64)> {
    let circle = |[a, b]: [Point; 2], k: f64| {
        let chord_normal = [a[1] - b[1], b[0] - a[0]];
        let mid = combine(a, 0.5, b, 0.5);
        let center = combine(mid, 1., chord_normal, (1. - k * k) / (4. * k));
        (center, norm(a, b) * (1. + k * k) / (4. * k))
    };
    let (center, radius) = circle(old, bulge);
    let half = 0.5 * norm(new[0], new[1]);
    if half <= eps || half >= radius || radius <= 4. * eps {
        return None;
    }
    let k = half / (radius + ((radius - half) * (radius + half)).sqrt());
    if !(k > 0. && k < 1.) {
        return None;
    }
    let (other, r) = circle(new, k);
    let scale = radius + center[0].abs() + center[1].abs();
    let roundoff = 128. * f64::EPSILON * scale / k.min(bulge);
    // A short tangent extension also replaces the segment between the
    // two joins. Its sagitta is bounded by the squared chord over radius.
    let charge =
        4. * (norm(center, other) + (radius - r).abs()) + extension * extension / radius + roundoff;
    (charge.is_finite() && charge <= eps).then_some((k, charge))
}

// p -> a and b -> q flank the vanishing straight side a -> b.
// Exactly one neighbor is a circular arc. A reversed side requires
// a unique intersection on the two finite neighbors. Near coincidence,
// keep the miter and charge the short tangent span to the arc instead.
fn clip_side(
    [p, a, b, q]: [Point; 4],
    [left, right]: [f64; 2],
    reversed: bool,
    eps: f64,
    level: &mut u8,
) -> Option<(Point, f64, f64)> {
    let span = norm(a, b);
    let (touch, extension) = if span <= 2. * eps {
        (if left > 0. { b } else { a }, span)
    } else {
        if !reversed {
            return None;
        }
        let vertex = |p: Point, b: f64| crate::PlineVertex::new(p[0], p[1], b);
        let hits = events_with_level(
            vertex(p, left),
            vertex(a, 0.),
            vertex(b, right),
            vertex(q, 0.),
            level,
        )
        .ok()?;
        let &[point] = hits.as_slice() else {
            return None;
        };
        (point, 0.)
    };
    let (bulge, charge) = if left > 0. {
        refit_minor([p, a], [p, touch], left, extension, eps)?
    } else {
        refit_minor([b, q], [touch, q], right, extension, eps)?
    };
    Some((touch, bulge, charge))
}

fn build(
    outer: &Polyline,
    inner: &[&Polyline],
    d: f64,
    eps: f64,
    origin: Point,
    level: &mut u8,
    matched: &mut Band,
) -> Option<Rings> {
    let band = !inner.is_empty();
    let mid = outer.vertex_count();
    let n = mid + inner.iter().map(|q| q.vertex_count()).sum::<usize>();
    if n < 6 || (!band && n > 48) {
        return None;
    }
    let mut edges: Vec<_> = outer.iter_segments().collect();
    let mut face = vec![0; mid];
    let mut previous: Vec<_> = (0..n).map(|i| i.saturating_sub(1)).collect();
    previous[0] = mid - 1;
    for (index, q) in inner.iter().enumerate() {
        previous[edges.len()] = edges.len() + q.vertex_count() - 1;
        edges.extend(q.iter_segments());
        face.resize(edges.len(), index + 1);
    }
    if edges
        .iter()
        .any(|(v, _)| v.bulge < 0. || v.bulge > 1. || (!band && v.bulge == 0.))
    {
        return None;
    }
    // Pure line work keeps its existing offset path.
    if edges.iter().all(|(v, _)| v.bulge == 0.) {
        return None;
    }
    let mixed = edges.iter().any(|(v, _)| v.bulge == 0.);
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
    // Keep the independent cycles until a cut exchanges successors.
    let prev = |i: usize| previous[i];
    let pt = |i: usize| [edges[i].0.x, edges[i].0.y];
    let mut pairs = vec![None; n];
    // Complete a partially matched band without disturbing its near-critical pairs.
    // The second pass only considers unpaired tips in the local neighborhood.
    // As in the first pass, both tips must face each other and the matching
    // must be unique. The parallel fillets below also have to fit both normal cones.
    for wide in [false, true] {
        if wide
            && (!band
                || pairs.iter().all(Option::is_none)
                || pairs[mid..].iter().all(Option::is_some))
        {
            break;
        }
        let fixed: Vec<_> = pairs.iter().map(Option::is_some).collect();
        for i in 0..n {
            for j in i + 1..n {
                if prev(j) == i || prev(i) == j || fixed[i] || fixed[j] {
                    continue;
                }
                let (a, b) = (pt(i), pt(j));
                if (a[0] - b[0]).abs() > 3. * d || (a[1] - b[1]).abs() > 3. * d {
                    continue;
                }
                // This filter only selects a local construction. The
                // exact squared gap below determines the event type.
                let width = norm(a, b);
                if width > 3. * d || (!wide && (width - 2. * d).abs() > 0.02 * d) {
                    continue;
                }
                // A convex corner also passes both half-plane tests in
                // the cone opposite its inward normals. Only a reflex
                // line corner can contribute an inward joining fillet.
                let mut facing = |k: usize, q: Point| {
                    let (a, b) = edges[prev(k)];
                    cross(arcs[prev(k)].inward_end, q) < 0.
                        && cross(q, arcs[k].inward_start) < 0.
                        && (a.bulge != 0.
                            || b.bulge != 0.
                            || crate::turn(a, b, edges[k].1, level).is_lt())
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
    }
    if pairs.iter().flatten().count() < 4 {
        return None;
    }
    // A CAD export can split a smooth arc across several vertices.
    // Require every unmatched hole join to fit the same local smooth
    // construction as an outer join. Check the full cost below.
    if band {
        let mut opposed = vec![0; inner.len() + 1];
        for i in mid..n {
            if pairs[i].is_some() {
                opposed[face[i]] += 1;
            } else if norm(arcs[prev(i)].b, arcs[i].a) > 1e-5 * d {
                return None;
            }
        }
        if opposed[1..].iter().any(|&n| n < 3) {
            return None;
        }
    }
    *level = (*level).max(3);
    if band {
        *matched = Band::Matched;
    }
    let topology = topology(&pairs, &face, inner.len() + 1, pt, d, origin);
    // One parallel and at most two fillets per input arc. Bound
    // all candidate pairs before the quadratic output checks. Only
    // potentially overlapping boxes spend the separate event budget.
    let max_edges = 3 * n;
    if max_edges * (max_edges - 1) / 2 > CANDIDATE_PAIRS {
        *matched = Band::Check(topology);
        return None;
    }
    // An unsupported turn may still have a valid general solution.
    // Check that result against the same neck graph before returning it.
    if mixed {
        *matched = Band::Check(topology.clone());
    }
    let mut joints = vec![Vec::new(); n];
    let mut next = vec![0; n];
    for j in 0..n {
        next[prev(j)] = j;
    }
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
            } else if arcs[k].bulge == 0.
                && arcs[i].bulge == 0.
                && cross(u, arcs[i].inward_start) > 0.
            {
                // Convex line corner. The intersection of the two inward
                // parallels is on the bisector of their unit normals.
                let v = arcs[i].inward_start;
                let den = 1. + u[0] * v[0] + u[1] * v[1];
                // Bound the miter displacement by sqrt(5) times the offset.
                if den < 0.4 {
                    return None;
                }
                let p = pt(i);
                let m = combine([u[0] + v[0], u[1] + v[1]], d / den, p, 1.);
                cost = cost.max(64. * f64::EPSILON * (p[0].abs() + p[1].abs() + d));
                arcs[i].a = m;
            } else if i >= mid {
                return None;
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
        let split = gap <= 0. && !topology.keep[i];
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
    let mut seen = vec![false; n];
    if mixed {
        let world = |p: Point| [p[0] + origin[0], p[1] + origin[1]];
        // A convex miter can pass the smooth join at the other end of
        // a short side. Clip its neighboring arc and line to each other
        // before tracing the cycles. Never bypass a fillet or a neck.
        for (i, &pair) in edges.iter().enumerate() {
            if pair.0.bulge != 0. || !joints[i].is_empty() {
                continue;
            }
            let k = prev(i);
            let j = next[i];
            let a = arcs[i].a;
            let b = arcs[j].a;
            let e = Edge::new(pair).ok()?;
            let length = (b[0] - a[0]) * e.ux + (b[1] - a[1]) * e.uy;
            if length > eps && norm(world(a), world(b)) > eps {
                continue;
            }
            if next[k] != i
                || !joints[k].is_empty()
                || seen[k]
                || seen[j]
                || pairs[i].is_some()
                || pairs[j].is_some()
            {
                return None;
            }
            let left = arcs[k].bulge;
            let right = arcs[j].bulge;
            if (left == 0.) == (right == 0.) {
                return None;
            }
            let (smooth, corner) = if left > 0. { (i, j) } else { (j, i) };
            if norm(arcs[prev(smooth)].inward_end, arcs[smooth].inward_start) > 1e-5
                || cross(arcs[prev(corner)].inward_end, arcs[corner].inward_start) <= 0.
            {
                return None;
            }
            let p = arcs[k].a;
            let q = joints[j].first().map_or(arcs[next[j]].a, |v| v.0);
            let (touch, bulge, charge) =
                clip_side([p, a, b, q], [left, right], length < 0., eps, level)?;
            arcs[if left > 0. { k } else { j }].bulge = bulge;
            cost += charge;
            arcs[j].a = touch;
            next[k] = j;
            seen[i] = true;
        }
        // Both ends of the same flat cap may have moved during clipping.
        for (i, &pair) in edges.iter().enumerate() {
            if pair.0.bulge != 0. || seen[i] {
                continue;
            }
            let e = Edge::new(pair).ok()?;
            let a = arcs[i].a;
            let b = joints[i].first().map_or(arcs[next[i]].a, |j| j.0);
            if (b[0] - a[0]) * e.ux + (b[1] - a[1]) * e.uy <= eps {
                return None;
            }
        }
    }
    cost = (cost + anchor) * 2f64.sqrt() + sweep;
    if cost > eps {
        return None;
    }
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
    certify(rings, topology, origin, eps, level)
}

// A minor circular arc projects onto its chord segment. Its maximum
// displacement normal to the chord is |bulge| times the half-chord,
// so the coordinate radii use the opposite chord components. Expand
// every rounded operation outwards, even for subnormal intermediates.
// Failure to bound either axis must take the full event path.
fn arc_bounds(a: crate::PlineVertex, b: crate::PlineVertex) -> Option<[f64; 4]> {
    let k = a.bulge.abs();
    if k > 1. || ![a.x, a.y, b.x, b.y, k].iter().all(|v| v.is_finite()) {
        return None;
    }
    let radius = |u: f64, v: f64| {
        let length = (u - v).abs().next_up();
        let scaled = (length * k).next_up();
        (scaled * 0.5).next_up()
    };
    let dx = radius(a.y, b.y);
    let dy = radius(a.x, b.x);
    let bounds = [
        (a.x.min(b.x) - dx).next_down(),
        (a.y.min(b.y) - dy).next_down(),
        (a.x.max(b.x) + dx).next_up(),
        (a.y.max(b.y) + dy).next_up(),
    ];
    bounds.iter().all(|v| v.is_finite()).then_some(bounds)
}

fn separated(a: Option<[f64; 4]>, b: Option<[f64; 4]>) -> bool {
    match (a, b) {
        (Some(a), Some(b)) => a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1],
        _ => false,
    }
}

fn certify(
    rings: Rings,
    topology: Topology,
    origin: Point,
    eps: f64,
    level: &mut u8,
) -> Option<Rings> {
    let Topology {
        parts,
        holes,
        contacts,
        ..
    } = topology;
    if rings.len() != parts + holes || rings.iter().filter(|r| r.1).count() != holes {
        return None;
    }
    let mut written: Vec<(Polyline, Vec<Option<[f64; 4]>>)> = Vec::new();
    let mut candidates = CANDIDATE_PAIRS;
    let mut budget = CROSS_RING_PAIRS;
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
        let boxes: Vec<_> = q.iter_segments().map(|(a, b)| arc_bounds(a, b)).collect();
        for (other, other_boxes) in &written {
            candidates = candidates.checked_sub(q.vertex_count() * other.vertex_count())?;
            for ((a, b), &ab) in q.iter_segments().zip(&boxes) {
                for ((c, d), &cd) in other.iter_segments().zip(other_boxes) {
                    if separated(ab, cd) {
                        continue;
                    }
                    budget = budget.checked_sub(1)?;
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
        written.push((q, boxes));
    }
    for tip in contacts {
        if written
            .iter()
            .flat_map(|(r, _)| r.iter_vertexes())
            .filter(|v| [v.x, v.y] == tip)
            .count()
            != 2
        {
            return None;
        }
    }
    Some(rings)
}

#[cfg(test)]
mod tests {
    use super::{arc_bounds, clip_side, norm, separated};
    use crate::PlineVertex;

    #[test]
    fn disappearing_side_needs_a_unique_finite_hit_and_a_bounded_refit() {
        let k = 2.0_f64.sqrt() - 1.;
        let eps = 1e-7;
        let clip = |b, q| clip_side([[1., 0.], [0., 1.], b, q], [k, 0.], true, eps, &mut 0);
        let (hit, bulge, charge) = clip([0.6, 1.], [0.6, 0.]).unwrap();
        assert!(norm(hit, [0.6, 0.8]) < 1e-14);
        assert!((bulge - (0.8_f64.atan2(0.6) / 4.).tan()).abs() < 1e-14);
        assert!(charge > 0. && charge < eps);
        // The supporting line reaches the arc beyond its finite segment.
        assert!(clip([0.6, 1.], [0.6, 0.9]).is_none());
        // Two distinct crossings cannot determine the surviving join.
        assert!(clip([0., 1.2], [1.2, 0.]).is_none());
        // A nearby miter off the tangent would change the support too much.
        assert!(clip([0., 1. + eps], [0., 0.]).is_none());
    }

    #[test]
    fn chord_boxes_keep_tangencies_and_ignore_only_strictly_separate_arcs() {
        let v = PlineVertex::new;
        let upper = arc_bounds(v(-1., 0., -1.), v(1., 0., 0.));
        let lower = |y| arc_bounds(v(-1., y, 1.), v(1., y, 0.));
        // Chord intervals do not intersect. The two semicircles touch at (0,1).
        assert!(!separated(upper, lower(2.)));
        assert!(!separated(upper, lower(2f64.next_down())));
        assert!(separated(upper, lower(2.00001)));
        let axis = arc_bounds(v(0., -1., 1.), v(0., 1., 0.)).unwrap();
        assert!(axis[0] <= -1. && axis[2] >= 1.);
        let slanted = arc_bounds(v(0., 0., 0.5), v(4., -2., 0.)).unwrap();
        assert!(slanted[0] <= -0.5 && slanted[1] <= -3. && slanted[2] >= 4.5 && slanted[3] >= 1.);
    }

    #[test]
    fn boxes_round_outwards_or_fall_back() {
        let v = PlineVertex::new;
        let end = v(0., 0., 0.);
        let tiny = f64::from_bits(1);
        let bounds = arc_bounds(v(tiny, 0., tiny), end).unwrap();
        assert!(bounds[1] < 0. && bounds[3] > 0.);
        let large = arc_bounds(v(1e9, 2., 0.25), v(1e9, 2f64.next_up(), 0.)).unwrap();
        assert!(large[0] < 1e9 && large[2] > 1e9);
        for invalid in [
            arc_bounds(v(1., 2., 1f64.next_up()), end),
            arc_bounds(v(f64::MAX, 0., 1.), v(-f64::MAX, 0., 0.)),
            arc_bounds(v(f64::NAN, 1., 0.), end),
            arc_bounds(v(1., 0., f64::INFINITY), end),
        ] {
            assert!(invalid.is_none());
            assert!(!separated(invalid, Some(large)));
        }
    }
}
