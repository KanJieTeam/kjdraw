//! Erode mixed circular parallels after an earlier offset. An exactly
//! tangent join can have two slightly different normals after writeback.
use super::{
    arrangement, stable_area, Edge, PlineSource, PlineSourceMut, PlineVertex, Polyline, Rings,
};
use crate::arrangement_events::{events_with_level, neck::clearance};
use std::collections::BTreeMap;

mod facing;
pub(super) use facing::pair;

type Point = [f64; 2];
fn length(a: Point, b: Point) -> f64 {
    (a[0] - b[0]).hypot(a[1] - b[1])
}
fn vertex(p: Point, k: f64) -> PlineVertex {
    PlineVertex::new(p[0], p[1], k)
}
fn key(p: Point) -> [u64; 2] {
    p.map(|q| if q == 0. { 0 } else { q.to_bits() })
}

#[derive(Clone, Copy)]
struct Front {
    a: Point,
    b: Point,
    k: f64,
}
impl Front {
    fn new(e: Edge, d: f64) -> Option<Self> {
        let k = e.start.bulge;
        let radius = e.length * (1. + k * k) / (4. * k);
        if radius > 0. && radius <= d {
            return None;
        }
        let shifted = |v: PlineVertex, t: f64| {
            let s = 2. * t / (1. + t * t);
            let c = (1. - t * t) / (1. + t * t);
            [
                (s * e.ux - c * e.uy).mul_add(d, v.x),
                (s * e.uy + c * e.ux).mul_add(d, v.y),
            ]
        };
        Some(Self {
            a: shifted(e.start, k),
            b: shifted(e.end, -k),
            k,
        })
    }
    fn edge(self) -> Option<Edge> {
        Edge::new((vertex(self.a, self.k), vertex(self.b, 0.))).ok()
    }
    fn split(self, a: Point, b: Point) -> Option<Self> {
        if a == self.a && b == self.b {
            return Some(self);
        }
        let t = (1. - self.k * self.k) / (4. * self.k);
        let x = self.b[0] - self.a[0];
        let y = self.b[1] - self.a[1];
        let radius = |p: Point| {
            [
                (p[0] - self.a[0]) - x * 0.5 + t * y,
                (p[1] - self.a[1]) - y * 0.5 - t * x,
            ]
        };
        let u = radius(a);
        let v = radius(b);
        let w = (u[0] * v[1] - u[1] * v[0]).atan2(u[0] * v[0] + u[1] * v[1]);
        let k = (w * 0.25).tan();
        (self.k * k > 0. && k.abs() <= 1.).then_some(Self { a, b, k })
    }
}

pub(super) fn eligible(p: &Polyline) -> bool {
    (4..=64).contains(&p.vertex_count())
        && p.iter_vertexes()
            .all(|v| (1e-8..=1.).contains(&v.bulge.abs()))
        && p.iter_vertexes().any(|v| v.bulge < 0.)
        && p.iter_vertexes().any(|v| v.bulge > 0.)
        && stable_area(p) > 0.
}

// Resolve an apparent contact only when two concave arc interiors
// both witness it and their true clearance is strictly nonzero.
fn false_contact(p: &Polyline, rings: &Rings, d: f64, eps: f64, level: &mut u8) -> bool {
    if rings.len() < 2 {
        return false;
    }
    let mut seen = std::collections::HashSet::new();
    for v in rings.iter().flat_map(|(p, _, _)| p.iter_vertexes()) {
        if seen.insert(key([v.x, v.y])) {
            continue;
        }
        let edges: Vec<_> = p
            .iter_segments()
            .filter_map(|s| Edge::new(s).ok())
            .filter(|e| {
                e.start.bulge < 0.
                    && (e.distance(super::Probe {
                        anchor: v,
                        dx: 0.,
                        dy: 0.,
                    }) - d)
                        .abs()
                        <= eps
            })
            .collect();
        for (i, a) in edges.iter().enumerate() {
            for b in &edges[..i] {
                *level = (*level).max(3);
                if matches!(clearance(a.start, a.end, b.start, b.end, d), Some(-1 | 1)) {
                    return true;
                }
            }
        }
    }
    false
}

fn collapsed(rings: &Rings, eps: f64, origin: Point) -> bool {
    rings.iter().any(|(p, _, _)| {
        // An open two-vertex fragment can become an arc followed
        // by its reverse when the hole orientation is restored.
        // Rebuild the inset: dropping the retraced seam alone
        // would leave the adjacent ring incomplete.
        (p.vertex_count() == 2 && (!p.is_closed() || p.at(0).bulge == -p.at(1).bulge))
            || p.iter_segments().any(|(a, b)| {
                let dx = (a.x + origin[0]) - (b.x + origin[0]);
                let dy = (a.y + origin[1]) - (b.y + origin[1]);
                dx.hypot(dy) <= eps
            })
    })
}

pub(super) fn priority(
    input: &[Polyline],
    d: f64,
    eps: f64,
    origin: Point,
    level: &mut u8,
) -> Option<Result<Rings, String>> {
    if d <= 0. || input.len() != 1 || !eligible(&input[0]) {
        return None;
    }
    let p = &input[0];
    let n = p.vertex_count();
    if !(0..n).any(|i| {
        crate::arrangement_events::neck::sensitive(
            p.at(i),
            p.at((i + 1) % n),
            p.at((i + 2) % n),
            d,
            eps,
        )
    }) {
        return None;
    }
    *level = (*level).max(3);
    if let Some(rings) = erode(p, d, eps, level) {
        if !collapsed(&rings, eps, origin)
            && super::verify(input, &rings, -d, eps).is_ok()
            && separated(&rings, origin, level)
        {
            return Some(Ok(rings));
        }
    }
    Some(Err(
        "Cannot resolve a short connector between circular offsets".into(),
    ))
}

pub(super) fn recover(
    input: &[Polyline],
    d: f64,
    eps: f64,
    origin: Point,
    level: &mut u8,
    baseline: Result<Rings, String>,
) -> Result<Rings, String> {
    if d <= 0. || input.len() != 1 || !eligible(&input[0]) {
        return baseline;
    }
    let shared = baseline
        .as_ref()
        .is_ok_and(|r| false_contact(&input[0], r, d, eps, level));
    let retry = match &baseline {
        Ok(r) => shared || collapsed(r, eps, origin),
        Err(message) => message.starts_with("Offset result lost"),
    };
    if retry {
        if let Some(rings) = erode(&input[0], d, eps, level) {
            if !collapsed(&rings, eps, origin)
                && super::verify(input, &rings, -d, eps).is_ok()
                && separated(&rings, origin, level)
            {
                return Ok(rings);
            }
        }
        if shared {
            return Err("Cannot resolve a contact between concave offset arcs".into());
        }
    }
    baseline
}

fn separated(rings: &Rings, origin: Point, level: &mut u8) -> bool {
    let mut checked = Vec::new();
    for (p, _, _) in rings {
        let mut q = p.clone();
        crate::translate(&mut q, origin[0], origin[1]);
        if arrangement::self_crossing(&q, level).unwrap_or(true)
            || checked
                .iter()
                .any(|other| !arrangement::separated(&q, other, level))
        {
            return false;
        }
        checked.push(q);
    }
    true
}

fn erode(p: &Polyline, d: f64, eps: f64, level: &mut u8) -> Option<Rings> {
    let n = p.vertex_count();
    let edges: Vec<_> = p
        .iter_segments()
        .map(Edge::new)
        .collect::<Result<_, _>>()
        .ok()?;
    // Corners turning into the face are trimmed by intersections.
    // An exposed re-entrant corner would need its own radius-d join.
    let tangent = |e: Edge, k: f64| {
        let s = 2. * k / (1. + k * k);
        let c = (1. - k * k) / (1. + k * k);
        [e.ux * c - e.uy * s, e.uy * c + e.ux * s]
    };
    for i in 0..n {
        let (a, b) = (edges[i], edges[(i + 1) % n]);
        let u = tangent(a, a.start.bulge);
        let v = tangent(b, -b.start.bulge);
        if u[0] * v[1] < u[1] * v[0] && d * length(u, v).powi(2) > eps * 0.125 {
            // When both incident parallels have disappeared, their
            // corner may be hidden by the opposite side of a neck.
            *level = (*level).max(3);
            if Front::new(a, d).is_some()
                || Front::new(b, d).is_some()
                || !edges.iter().any(|edge| {
                    crate::arrangement_events::neck::blocked_join(
                        a.start, b.start, b.end, edge.start, d,
                    )
                })
            {
                return None;
            }
        }
        let k = a.start.bulge;
        let radius = a.length * (1. + k * k) / (4. * k);
        if (radius - d).abs() <= eps {
            return None;
        }
    }
    let mut fronts: Vec<_> = edges.iter().map(|e| Front::new(*e, d)).collect();
    let mut cost: f64 = 0.;
    let original = fronts.clone();
    for i in 0..n {
        let j = (i + 1) % n;
        let (Some(a), Some(b)) = (fronts[i], fronts[j]) else {
            continue;
        };
        let gap = length(a.b, b.a);
        // The mismatch of the two endpoints is along their common
        // tangent to first order. At the common chord midpoint the
        // normal deviation from the radius-d corner is quadratic.
        let reach = |f: Front| length(f.a, f.b) * (1. + f.k * f.k) / (4. * f.k.abs());
        let r = d.min(reach(a)).min(reach(b));
        let error = gap * gap / r;
        if gap > 0.005 * length(a.a, a.b).min(length(b.a, b.b)) || error > eps * 0.125 {
            continue;
        }
        let mid = [a.b[0] * 0.5 + b.a[0] * 0.5, a.b[1] * 0.5 + b.a[1] * 0.5];
        cost = cost.max(error);
        fronts[i].as_mut()?.b = mid;
        fronts[j].as_mut()?.a = mid;
    }
    // A very short, almost straight convex bridge can disappear
    // between two longer, still regular convex parallels.
    for i in 0..n {
        let edge = edges[i];
        if fronts[i].is_some()
            || edge.length > 16. * eps
            || edge.length * edge.start.bulge > eps * 0.02
        {
            continue;
        }
        let j = (i + n - 1) % n;
        let k = (i + 1) % n;
        let (Some(a), Some(b)) = (fronts[j], fronts[k]) else {
            continue;
        };
        let gap = length(a.b, b.a);
        if a.k <= 0.
            || b.k <= 0.
            || gap > eps
            || gap > 0.005 * length(a.a, a.b).min(length(b.a, b.b))
        {
            continue;
        }
        let mid = [a.b[0] * 0.5 + b.a[0] * 0.5, a.b[1] * 0.5 + b.a[1] * 0.5];
        cost = cost.max(gap + edge.length * edge.start.bulge);
        fronts[j].as_mut()?.b = mid;
        fronts[k].as_mut()?.a = mid;
    }
    // Recompute the sweep on the old supporting circle after moving
    // either endpoint. Keeping the bulge would displace the center.
    let mut arcs = Vec::new();
    let mut parents = Vec::new();
    for (idx, (q, p)) in fronts.into_iter().zip(original).enumerate() {
        if let (Some(f), Some(orig)) = (q, p) {
            // A moved endpoint can turn a semicircle into a major arc.
            // Keep the original arc midpoint to preserve the direction.
            if f.k.abs() > 0.95 && (f.a != orig.a || f.b != orig.b) {
                let s = orig.edge()?.midpoint(0.);
                let mid = [s.anchor.x + s.dx, s.anchor.y + s.dy];
                parents.push(idx);
                arcs.push(orig.split(f.a, mid)?);
                parents.push(idx);
                arcs.push(orig.split(mid, f.b)?);
            } else {
                parents.push(idx);
                arcs.push(orig.split(f.a, f.b)?);
            }
        }
    }
    cost *= 2f64.sqrt();
    if cost > eps {
        return None;
    }

    let mut points: Vec<_> = arcs.iter().map(|a| vec![a.a, a.b]).collect();
    for (i, a) in arcs.iter().enumerate() {
        for (j, b) in arcs[..i].iter().enumerate() {
            if a.a == b.b || a.b == b.a {
                continue;
            }
            if a.k < 0. && b.k < 0. && parents[i] != parents[j] {
                let (raw, other) = (edges[parents[i]], edges[parents[j]]);
                if let Some(gap) = clearance(raw.start, raw.end, other.start, other.end, d) {
                    *level = (*level).max(3);
                    if let Some(written) = clearance(
                        vertex(a.a, a.k),
                        vertex(a.b, 0.),
                        vertex(b.a, b.k),
                        vertex(b.b, 0.),
                        0.,
                    ) {
                        if gap != written {
                            return None;
                        }
                    }
                }
            }
            let crossings = events_with_level(
                vertex(a.a, a.k),
                vertex(a.b, 0.),
                vertex(b.a, b.k),
                vertex(b.b, 0.),
                level,
            )
            .ok()?;
            for q in crossings {
                points[i].push(q);
                points[j].push(q);
            }
        }
    }
    let scale = edges.iter().map(|e| e.length).fold(d, f64::max);
    let margin = cost + scale * 256. * f64::EPSILON;
    let mut visible = BTreeMap::new();
    for (arc, mut pts) in arcs.into_iter().zip(points) {
        let sort = |q: Point| {
            (q[0] - arc.a[0]) * (arc.b[0] - arc.a[0]) + (q[1] - arc.a[1]) * (arc.b[1] - arc.a[1])
        };
        pts.sort_by(|a, b| sort(*a).total_cmp(&sort(*b)));
        pts.dedup();
        for pair in pts.windows(2) {
            let f = arc.split(pair[0], pair[1])?;
            let mid = f.edge()?.midpoint(0.);
            if edges.iter().any(|s| s.distance(mid) < d - margin) {
                continue;
            }
            if length(f.a, f.b) <= eps || visible.insert(key(f.a), f).is_some() {
                return None;
            }
        }
    }
    let mut rings = Vec::new();
    while let Some((start, _)) = visible.first_key_value() {
        let start = *start;
        let mut ring = Polyline::new_closed();
        let mut k = start;
        loop {
            let f = visible.remove(&k)?;
            ring.add(f.a[0], f.a[1], f.k);
            k = key(f.b);
            if k == start {
                break;
            }
        }
        if stable_area(&ring) <= eps * eps || arrangement::self_crossing(&ring, level).ok()? {
            return None;
        }
        rings.push((ring, false, cost));
    }
    (!rings.is_empty()).then_some(rings)
}

// Each of the examples below is a boundary written by a prior offset.
// Reconstructing the preceding steps can change their last bits. Reuse
// the actual dyadics to exercise native debug builds as well as WASM.
#[cfg(test)]
mod tests {
    use crate::{run_geometry, Request};
    fn check(contours: Vec<Vec<[f64; 3]>>, distance: f64, count: usize, area: f64) {
        let output = run_geometry(Request {
            operation: "offset".into(),
            contours,
            distance: Some(distance),
            tolerance: 1e-7,
        })
        .unwrap();
        let parts: Vec<_> = output
            .contours
            .iter()
            .filter(|ring| ring.hole == (distance > 0.))
            .collect();
        assert_eq!(parts.len(), count);
        assert_eq!(output.contours.len(), count + usize::from(distance > 0.));
        let sum: f64 = parts.iter().map(|ring| ring.area.abs()).sum();
        assert!((sum - area).abs() < 1e-6);
    }
    #[test]
    fn erode_blocked_joins() {
        check(
            vec![vec![
                [98999988.0355745, -98999999.21222892, 0.18278084515051757],
                [98999988.20770589, -98999999.25290331, -0.1898214166963389],
                [98999990.16261736, -98999999.7430277, 0.34059374055460245],
                [98999992.10169524, -98999999.67375147, -0.14163545901893634],
                [98999993.50194019, -98999999.06374033, 0.7516079848458653],
                [98999993.57479756, -98999998.58901164, -0.1416354591441217],
                [98999992.4219263, -98999997.58716966, 0.5444247369868516],
                [98999989.75199096, -98999997.58793354, -0.18982141609136355],
                [98999988.11428222, -98999998.76258704, 0.1827808245978868],
                [98999987.96916829, -98999998.86370857, 0.1827808449287008],
                [98999987.7970369, -98999998.82303418, -0.18551981782668497],
                [98999985.87952313, -98999998.35918824, 0.6045404108961638],
                [98999983.50277126, -98999999.606518, 0.7412719502755284],
                [98999986.27786599, -99000000.44981465, -0.18551981716420693],
                [98999987.89046057, -98999999.31335045, 0.18278082409704893],
            ]],
            -0.75,
            2,
            4.583454623,
        );
    }
    #[test]
    fn erode_blocked_hole_joins() {
        check(
            vec![
                vec![
                    [98999935.25, -99000000.0, 0.9999999999999999],
                    [99000064.75, -99000000.0, 0.9999999999999999],
                ],
                vec![
                    [98999987.96916829, -98999998.86370857, -0.18278082459788678],
                    [98999988.11428222, -98999998.76258704, 0.1898214160913635],
                    [98999989.75199096, -98999997.58793354, -0.5444247369868517],
                    [98999992.4219263, -98999997.58716966, 0.14163545914412173],
                    [98999993.57479756, -98999998.58901164, -0.7516079848458653],
                    [98999993.50194019, -98999999.06374033, 0.14163545901893623],
                    [98999992.10169524, -98999999.67375146, -0.3405937405546024],
                    [98999990.16261736, -98999999.7430277, 0.18982141669633892],
                    [98999988.20770589, -98999999.25290331, -0.18278084515051787],
                    [98999988.0355745, -98999999.21222892, -0.18278082409704902],
                    [98999987.89046057, -98999999.31335045, 0.18551981716420696],
                    [98999986.277866, -99000000.44981465, -0.7412719502755284],
                    [98999983.50277126, -98999999.606518, -0.6045404108961638],
                    [98999985.87952313, -98999998.35918824, 0.18551981782668497],
                    [98999987.7970369, -98999998.82303418, -0.18278084492870017],
                ],
            ],
            0.75,
            2,
            4.583454623,
        );
    }
    #[test]
    fn avoid_retraced_offset_seam() {
        check(
            vec![
                vec![
                    [98999935.25, -99000000.0, 0.9999999999999999],
                    [99000064.75, -99000000.0, 0.9999999999999999],
                ],
                vec![
                    [99000002.10980594, -98999998.06293543, -0.6469363789338988],
                    [99000004.67482781, -98999999.21566994, -0.7484558717403558],
                    [99000001.83676186, -99000000.0495338, 0.12246781881890391],
                    [99000000.87065344, -98999999.13947918, -0.6808939193868214],
                    [99000000.93399824, -98999998.67859864, 0.1224678197562612],
                ],
            ],
            0.75,
            1,
            2.095487186,
        );
    }
}
