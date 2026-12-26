//! Boundary arrangement of two oriented simple rings. Input arcs are native
//! circular bulges, including sweeps beyond a half turn. No positional snapping is used.
#[path = "offset_cuts.rs"]
pub(super) mod offset_cuts;
use super::{
    arrangement_events::{contacts, events_with_level, same_support, subarc_bulge, Support},
    arrangement_span::{bulge, inside_subspan_with_level, inside_with_level, midpoint, parameter},
    stable_area, PlineSource, PlineSourceMut, PlineVertex, Polyline, MAX_OUTPUT_LOOPS,
    MAX_OUTPUT_VERTICES,
};
use std::collections::{HashMap, HashSet};

type Point = [f64; 2];
type Key = (u64, u64);
type Output = Vec<(Polyline, bool, f64)>;

fn key([x, y]: Point) -> Key {
    let bits = |v: f64| if v == 0.0 { 0 } else { v.to_bits() };
    (bits(x), bits(y))
}

struct Edge {
    a: PlineVertex,
    b: PlineVertex,
    bounds: [f64; 4],
    cuts: Vec<(f64, Point)>,
}
impl Edge {
    fn new((a, b): (PlineVertex, PlineVertex)) -> Self {
        // Minor arcs stay within the chord strip. Major arcs lie in a disk
        // about the chord midpoint with radius equal to the sagitta
        // |bulge| * chord / 2. Round outwards and use L1 for an upper bound.
        let width = ((a.x - b.x).abs().next_up() + (a.y - b.y).abs().next_up()).next_up();
        let pad = (width * (0.5 * a.bulge.abs())).next_up();
        Self {
            a,
            b,
            bounds: [
                (a.x.min(b.x) - pad).next_down(),
                (a.y.min(b.y) - pad).next_down(),
                (a.x.max(b.x) + pad).next_up(),
                (a.y.max(b.y) + pad).next_up(),
            ],
            cuts: vec![(0., [a.x, a.y]), (1., [b.x, b.y])],
        }
    }
    fn split(&mut self, p: Point) -> Result<(), String> {
        if p == [self.a.x, self.a.y] || p == [self.b.x, self.b.y] {
            return Ok(());
        }
        let t = parameter(self.a, self.b, p)?;
        if !(0. < t && t < 1.) || !p.into_iter().all(f64::is_finite) {
            return Err("Arrangement cannot preserve a split parameter".into());
        }
        self.cuts.push((t, p));
        Ok(())
    }
}

#[derive(Clone, Copy)]
struct Span {
    edge: usize,
    side: usize,
    from: Point,
    to: Point,
    lo: f64,
    hi: f64,
    k: f64,
}
impl Span {
    fn reversed(self) -> Self {
        Self {
            from: self.to,
            to: self.from,
            lo: self.hi,
            hi: self.lo,
            k: -self.k,
            ..self
        }
    }
    fn vertex(self) -> PlineVertex {
        PlineVertex::new(self.from[0], self.from[1], self.k)
    }
    fn end(self) -> PlineVertex {
        PlineVertex::new(self.to[0], self.to[1], 0.)
    }
    fn matches(self, other: Self, edges: &[Edge]) -> Result<bool, String> {
        if self.k == 0. || other.k == 0. {
            return Ok(self.k == other.k);
        }
        let same_order = self.from == other.from;
        if (self.k.is_sign_positive() == other.k.is_sign_positive()) != same_order {
            return Ok(false);
        }
        let a = &edges[self.edge];
        let b = &edges[other.edge];
        same_support(a.a, a.b, b.a, b.b)
    }
}

fn union_key(s: Span) -> (Key, Key) {
    let a = key(s.from);
    let b = key(s.to);
    (a.min(b), a.max(b))
}

// When there are no contacts, the whole connected boundary lies on
// one side. A well-separated vertex can certify even a near-coincident arc.
fn contained(a: &Polyline, b: &Polyline, level: &mut u8) -> Result<bool, String> {
    a.iter_vertexes()
        .find_map(|v| inside_with_level([v.x, v.y], b, level).ok())
        .ok_or_else(|| "Arrangement cannot certify boundary containment".into())
}

pub(super) fn separated(a: &Polyline, b: &Polyline, level: &mut u8) -> bool {
    a.iter_segments().all(|(u, v)| {
        b.iter_segments()
            .all(|(s, t)| matches!(events_with_level(u,v,s,t,level), Ok(ps) if ps.is_empty()))
    }) && matches!(contained(a, b, level), Ok(false))
        && matches!(contained(b, a, level), Ok(false))
}

// Each source is CCW. Mark the inside bits on both sides of every atom,
// evaluate the Boolean on both faces and keep only transitions. Using a
// common edge once also removes internal seams in a union.
fn boundary(
    edges: &[Edge],
    atoms: &[Span],
    rings: &[Polyline],
    op: &str,
    isolated: Option<[bool; 2]>,
    level: &mut u8,
) -> Result<(Vec<Span>, [bool; 2]), String> {
    let filled = |a: bool, b: bool| match op {
        "union" => a || b,
        "intersection" => a && b,
        "difference" => a && !b,
        _ => unreachable!(),
    };
    let mut index = HashMap::<(Key, Key), Vec<usize>>::new();
    for (i, &s) in atoms.iter().enumerate().filter(|(_, s)| s.side == 1) {
        index.entry(union_key(s)).or_default().push(i);
    }
    // Each source is initially a candidate for the complete answer.
    // Eliminate it on any omitted/reversed member or any extra span.
    // Coincident spans belong to both sources, possibly in opposite order.
    let mut intact = [true; 2];
    let mut marked = vec![false; atoms.len()];
    let mut result = Vec::new();
    let mut budget = 32_000_000usize;
    for (i, &s) in atoms.iter().enumerate() {
        if marked[i] {
            continue;
        }
        let mut shared = None;
        if s.side == 0 {
            if let Some(candidates) = index.get(&union_key(s)) {
                for &j in candidates {
                    let other = atoms[j];
                    if s.k != 0. && other.k != 0. {
                        *level = (*level).max(3);
                    }
                    if s.matches(other, edges)? {
                        if shared.is_some() || marked[j] {
                            return Err("Ambiguous coincident arrangement result".into());
                        }
                        shared = Some(other.from == s.from);
                        marked[j] = true;
                    }
                }
            }
        }
        let (left, right) = if let Some(same) = shared {
            (filled(true, same), filled(false, !same))
        } else {
            let other = &rings[1 - s.side];
            let covered = if let Some(states) = isolated {
                states[s.side]
            } else {
                budget = budget
                    .checked_sub(other.vertex_count())
                    .ok_or("Result exceeds arrangement classification budget")?;
                let src = &edges[s.edge];
                inside_subspan_with_level(
                    s.vertex(),
                    s.end(),
                    src.a,
                    src.b,
                    [s.lo, s.hi],
                    other,
                    level,
                )?
            };
            if s.side == 0 {
                (filled(true, covered), filled(false, covered))
            } else {
                (filled(covered, true), filled(covered, false))
            }
        };
        let forward = left && !right;
        intact[s.side] &= forward;
        intact[1 - s.side] &= match shared {
            Some(true) => forward,
            Some(false) => right && !left,
            None => left == right,
        };
        if left != right {
            result.push(if left { s } else { s.reversed() });
        }
    }
    Ok((result, intact))
}

// Nearest rounding can put a second root immediately beside a tangent
// join. An adjacent float toward the chord keeps both endpoints fixed.
// Require an exact tangent on the parent and just the prescribed root on
// the emitted span. A general intersection cannot be repaired this way.
fn tangent_join(mut arc: Span, line: Span, join: Point, src: &Edge) -> Result<Span, String> {
    // In a two-edge cap both endpoints belong to the chord by design.
    if line.k != 0. || (line.from == arc.to && line.to == arc.from) {
        return Ok(arc);
    }
    let one = |s: Span| matches!(contacts(s.vertex(), s.end(), line.vertex(), line.end()), Ok((ps, _)) if ps == [join]);
    if one(arc) {
        return Ok(arc);
    }
    let (points, kind) = contacts(src.a, src.b, line.vertex(), line.end())?;
    if kind == Support::Tangent && points == [join] {
        arc.k = arc.k.abs().next_down().copysign(arc.k);
        if arc.k.abs() >= 1e-8 && one(arc) {
            return Ok(arc);
        }
    }
    Err("Arrangement cannot preserve a boundary join".into())
}

fn stitch(
    spans: &[Span],
    edges: &[Edge],
    level: &mut u8,
    nested_difference: bool,
) -> Result<Output, String> {
    let mut outgoing = HashMap::<Key, Vec<usize>>::new();
    for (i, s) in spans.iter().enumerate() {
        outgoing.entry(key(s.from)).or_default().push(i);
    }
    // If both entire input boundaries survive a difference, the second
    // is contained in the first. With two or more point contacts the
    // open interior separates into faces. Switch operands at every such
    // contact only if no new approximate circular cut is necessary.
    let junctions = outgoing.values().filter(|ids| ids.len() == 2);
    let split_faces = nested_difference
        && (2..=MAX_OUTPUT_LOOPS).contains(&junctions.clone().count())
        && junctions.flatten().all(|&id| {
            let s = spans[id];
            let src = &edges[s.edge];
            s.lo == 0.
                || s.lo == 1.
                || (src.a.bulge == 0. && super::turn(src.a, src.b, s.vertex(), level).is_eq())
        });
    let mut predecessor = vec![false; spans.len()];
    let mut next = Vec::with_capacity(spans.len());
    for s in spans {
        let list = outgoing.get(&key(s.to)).ok_or("Open arrangement result")?;
        let id = match list.as_slice() {
            [only] => *only,
            // Two simple input rings can both continue only at a point
            // contact. Keep separate touching exteriors on their own walks.
            [a, b] if spans[*a].side != spans[*b].side => {
                if (spans[*a].side == s.side) != split_faces {
                    *a
                } else {
                    *b
                }
            }
            _ => return Err("Ambiguous arrangement result junction".into()),
        };
        if std::mem::replace(&mut predecessor[id], true) {
            return Err("Unbalanced arrangement result junction".into());
        }
        next.push(id);
    }
    let mut seen = vec![false; spans.len()];
    let mut walks = Vec::new();
    let has_major = edges.iter().any(|e| e.a.bulge.abs() > 1.);
    let mut rounded = false;
    for start in 0..spans.len() {
        if seen[start] {
            continue;
        }
        let mut path = Vec::new();
        let mut i = start;
        while !seen[i] {
            seen[i] = true;
            path.push(spans[i]);
            i = next[i];
        }
        if i != start {
            return Err("Noncyclic arrangement result".into());
        }
        // Tangencies along an unswitched edge do not need to introduce a
        // tiny sub-arc. Restore that source interval, including across index 0.
        // Even at a multi-way contact the directed walk already chose its
        // successor. An extra vertex would round an exact parent semicircle
        // into two different circles at a tangent, creating a gap or lens.
        let pivot = (0..path.len())
            .find(|&j| path[j].edge != path[(j + path.len() - 1) % path.len()].edge)
            .ok_or("Degenerate arrangement result cycle")?;
        path.rotate_left(pivot);
        // Distinguish a return to a node on this walk from a contact with
        // a different walk. Only the former forces simple_walks to split.
        // Keep every return node explicit, even when the parent is intact.
        let mut visited = HashSet::new();
        let mut repeated = HashSet::new();
        for s in &path {
            let node = key(s.to);
            if outgoing[&node].len() > 1 && !visited.insert(node) {
                repeated.insert(node);
            }
        }
        let multiple = visited.len() > 1 || !repeated.is_empty();
        let mut walk = Vec::new();
        let mut j = 0;
        while j < path.len() {
            let first = path[j];
            let mut end = j;
            let mut contact = None;
            while end + 1 < path.len()
                && path[end + 1].edge == first.edge
                && path[end].hi == path[end + 1].lo
            {
                let node = key(path[end].to);
                if multiple && outgoing[&node].len() > 1 {
                    if repeated.contains(&node)
                        || first.k == 0.
                        || (first.lo != 0. && first.lo != 1.)
                    {
                        break;
                    }
                    contact.get_or_insert(end);
                }
                end += 1;
            }
            // Restoring the exact original arc keeps all its implicit
            // tangencies. A partial arc can round onto another support.
            // In that case retain the original explicit contacts.
            if let Some(stop) = contact {
                if path[end].hi != 1. - first.lo {
                    end = stop;
                }
            }
            let last = path[end];
            let mut k = if end == j {
                first.k
            } else {
                let k = edges[first.edge].a.bulge;
                if last.hi > first.lo {
                    bulge(k, first.lo, last.hi)
                } else {
                    -bulge(k, last.hi, first.lo)
                }
            };
            // The angular parameter serves classification. Reconstruct
            // surviving circular fragments directly on their parent
            // support when both cut points are exactly representable.
            if k != 0. && (first.lo.min(last.hi) > 0. || first.lo.max(last.hi) < 1.) {
                let src = &edges[first.edge];
                let reverse = last.hi < first.lo;
                let (from, to) = if reverse {
                    (last.to, first.from)
                } else {
                    (first.from, last.to)
                };
                if let Some(value) = subarc_bulge(src.a, src.b, from, to, level)? {
                    k = if reverse { -value } else { value };
                }
            }
            if k != 0. && k.abs() < 1e-8 {
                return Err("Arrangement cannot preserve a short arc".into());
            }
            let s = Span {
                k,
                hi: last.hi,
                to: last.to,
                ..first
            };
            if has_major && !rounded && (s.lo.min(s.hi) > 0. || s.lo.max(s.hi) < 1.) {
                let src = &edges[s.edge];
                rounded = !same_support(src.a, src.b, s.vertex(), s.end())?;
            }
            walk.push(s);
            j = end + 1;
        }
        walks.push(walk);
    }
    // The SDK requires an exact set certificate for an unsplit major
    // anywhere in the result. If a cut changed a support, emit minor
    // spans only after choosing every face and tracing every walk.
    let mut output = Vec::new();
    let mut vertices = 0;
    for walk in walks {
        let mut p = Polyline::new_closed();
        for (i, mut s) in walk.iter().copied().enumerate() {
            if rounded
                && s.k != 0.
                && s.k.abs() <= 1.
                && (s.lo.min(s.hi) > 0. || s.lo.max(s.hi) < 1.)
            {
                let n = walk.len();
                let src = &edges[s.edge];
                s = tangent_join(s, walk[(i + n - 1) % n], s.from, src)?;
                s = tangent_join(s, walk[(i + 1) % n], s.to, src)?;
            }
            if rounded && s.k.abs() > 1. {
                let src = &edges[s.edge];
                // A span wider than PI necessarily contains the parent
                // midpoint and either side is shorter than a half turn.
                if !(s.lo.min(s.hi) < 0.5 && s.lo.max(s.hi) > 0.5) {
                    return Err("Inconsistent major arc interval".into());
                }
                let [x, y] = midpoint(src.a, src.b);
                let u = bulge(src.a.bulge, s.lo, 0.5);
                let v = bulge(src.a.bulge, 0.5, s.hi);
                if ![u, v].iter().all(|q| (1e-8..=1.).contains(&q.abs())) {
                    return Err("Arrangement cannot represent major arc fragments".into());
                }
                p.add(s.from[0], s.from[1], u);
                p.add(x, y, v);
            } else {
                p.add(s.from[0], s.from[1], s.k);
            }
        }
        vertices += p.vertex_count();
        if vertices > MAX_OUTPUT_VERTICES || output.len() >= MAX_OUTPUT_LOOPS {
            return Err("Result exceeds arrangement output budget".into());
        }
        let area = stable_area(&p);
        if area == 0. || !area.is_finite() {
            return Err("Arrangement cannot preserve filled area".into());
        }
        output.push((p, area < 0., 0.));
    }
    Ok(output)
}

pub(super) fn boolean(rings: &[Polyline], op: &str, level: &mut u8) -> Result<Output, String> {
    if op == "difference" {
        if let Some(p) = super::arrangement_events::chord::complement(rings, level) {
            return Ok(vec![(p, false, 0.)]);
        }
    }
    if let Some(p) = super::arrangement_events::chord::clip_disk(rings, op, level) {
        return Ok(vec![(p, false, 0.)]);
    }
    let n = rings[0].vertex_count();
    let mut edges: Vec<_> = rings
        .iter()
        .flat_map(|r| r.iter_segments().map(Edge::new))
        .collect();
    let (a, b) = edges.split_at_mut(n);
    let mut pairs = 0;
    let mut points = 0;
    for left in a {
        let [x, y, u, v] = left.bounds;
        for right in b.iter_mut() {
            let [i, j, k, l] = right.bounds;
            if x > k || i > u || y > l || j > v {
                continue;
            }
            pairs += 1;
            if pairs > 250_000 {
                return Err("Result exceeds arrangement event budget".into());
            }
            for p in events_with_level(left.a, left.b, right.a, right.b, level)? {
                points += 1;
                if points > 65_536 {
                    return Err("Result exceeds arrangement split budget".into());
                }
                left.split(p)?;
                right.split(p)?;
            }
        }
    }
    let mut atoms = Vec::new();
    for (edge, e) in edges.iter_mut().enumerate() {
        e.cuts.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
        e.cuts.dedup_by(|a, b| a.1 == b.1);
        for w in e.cuts.windows(2) {
            let [(lo, from), (hi, to)] = [w[0], w[1]];
            if lo >= hi || from == to {
                return Err("Arrangement cannot preserve distinct cuts".into());
            }
            let k = if lo == 0. && hi == 1. {
                e.a.bulge
            } else {
                bulge(e.a.bulge, lo, hi)
            };
            if !k.is_finite() || (k == 0. && e.a.bulge != 0.) {
                return Err("Arrangement cannot preserve an arc".into());
            }
            atoms.push(Span {
                edge,
                side: usize::from(edge >= n),
                from,
                to,
                lo,
                hi,
                k,
            });
        }
    }
    let isolated = if points == 0 {
        Some([
            contained(&rings[0], &rings[1], level)?,
            contained(&rings[1], &rings[0], level)?,
        ])
    } else {
        None
    };
    let (selected, intact) = boundary(&edges, &atoms, rings, op, isolated, level)?;
    // Copy a whole surviving source instead of introducing a seam whose
    // subarc bulge may not be representable in binary64.
    if let Some(i) = (0..2)
        .filter(|&i| intact[i])
        .min_by_key(|&i| rings[i].vertex_count())
    {
        return Ok(vec![(rings[i].clone(), false, 0.)]);
    }
    stitch(
        &selected,
        &edges,
        level,
        op == "difference" && selected.len() == atoms.len(),
    )
}
// Resolve a positive approximate intersection test against the actual
// serialized vertices. Adjacent edges may share their prescribed endpoints.
pub(super) fn self_crossing(ring: &Polyline, level: &mut u8) -> Result<bool, String> {
    let edges: Vec<_> = ring.iter_segments().map(Edge::new).collect();
    let mut budget = 250_000usize;
    for (i, a) in edges.iter().enumerate() {
        let [x, y, u, v] = a.bounds;
        for (j, b) in edges[..i].iter().enumerate() {
            let [l, t, r, d] = b.bounds;
            if r < x || l > u || d < y || t > v {
                continue;
            }
            budget = budget
                .checked_sub(1)
                .ok_or("Result exceeds arrangement verification budget")?;
            for p in events_with_level(a.a, a.b, b.a, b.b, level)? {
                if (j + 1 == i && p == [a.a.x, a.a.y])
                    || (j == 0 && i + 1 == edges.len() && p == [a.b.x, a.b.y])
                {
                    continue;
                }
                return Ok(true);
            }
        }
    }
    Ok(false)
}

#[cfg(test)]
mod tests {
    use crate::{run_geometry, Request};
    type Ring = Vec<[f64; 3]>;
    fn op(a: Ring, b: Ring, name: &str) -> crate::ResultGeometry {
        run_geometry(Request {
            operation: name.into(),
            contours: vec![a, b],
            tolerance: 1e-7,
            distance: None,
        })
        .unwrap()
    }
    fn arch() -> Ring {
        vec![[-4., 0., 0.], [4., 0., 1.]]
    }
    fn upper(y: f64) -> Ring {
        vec![
            [-1., y, 0.],
            [1., y, 0.],
            [1., y + 2., 0.],
            [-1., y + 2., 0.],
        ]
    }
    #[test]
    fn two_explicit_contacts_partition_a_nested_difference() {
        let outer = vec![[-3., -2., 0.], [3., -2., 0.], [3., 2., 0.], [-3., 2., 0.]];
        let hole = vec![[0., -2., 1.], [0., 2., 1.]];
        let r = op(outer.clone(), hole, "difference");
        assert_eq!(r.contours.len(), 2);
        assert!(r.contours.iter().all(|c| !c.hole));
        let single = vec![[0., -2., 1.], [0., 0., 1.]];
        let r = op(outer, single, "difference");
        assert_eq!(r.contours.len(), 2);
        assert_eq!(r.contours.iter().filter(|c| c.hole).count(), 1);
    }
    #[test]
    fn a_cap_has_two_prescribed_contacts_with_its_chord() {
        let a = vec![[-6., 8., 3.], [6., 8., 0.]];
        let b = vec![[-4., 13., 2.], [4., 13., 0.]];
        let result = op(a, b, "intersection");
        assert_eq!(result.contours.len(), 1);
        assert_eq!(result.contours[0].vertices.len(), 2);
    }
    #[test]
    fn rounded_tangent_join_does_not_create_a_second_root() {
        let a = vec![[-4., 3., 2.], [4., 3., 0.]];
        let b = vec![[8., -5., 2.], [0., -5., 0.]];
        let result = op(a, b, "difference");
        assert_eq!(result.contours.len(), 1);
        let mut p = crate::Polyline::new_closed();
        use crate::PlineSourceMut;
        for &[x, y, k] in &result.contours[0].vertices {
            p.add(x, y, k);
        }
        assert!(!super::self_crossing(&p, &mut 2).unwrap());
        assert!((result.area - 32.).abs() < 1e-12);
    }
    #[test]
    fn irrational_cut_uses_two_minor_spans_after_classification() {
        let a = vec![[-4., 3., 2.], [4., 3., 0.]];
        let b = vec![[-2., -4., 2.], [-2., 4., 0.]];
        let result = op(a, b, "union");
        assert_eq!(result.contours.len(), 1);
        assert!(result.contours[0].vertices.iter().all(|p| p[2].abs() <= 1.));
        assert!(result.contours[0]
            .vertices
            .iter()
            .any(|p| p[0] == 0.5 && (p[1] + 99f64.sqrt() / 2.).abs() < 1e-14));
    }
    #[test]
    fn coincident_major_arcs_cancel_without_a_trigonometric_seam() {
        let a = vec![[-8000., 127875., 32.], [8000., 127875., 0.]];
        let b = vec![
            [-8000., 127875., 1.25],
            [62000., -112125., 0.75],
            [8000., 127875., 0.],
        ];
        for (p, q) in [(a.clone(), b.clone()), (b, a)] {
            assert!(op(p.clone(), q.clone(), "difference").contours.is_empty());
            assert_eq!(op(p, q, "intersection").contours.len(), 1);
        }
    }
    #[test]
    fn exact_positive_sub_tolerance_intersection_is_retained() {
        use crate::{arrangement_events::exact_linear_area, PlineSourceMut, Polyline};
        let d = 2f64.powi(-32);
        let a = vec![
            [-4., 3., 2.],
            [4., 3., 0.],
            [1., 3., 0.],
            [1., 6., 0.],
            [-1., 6., 0.],
            [-1., 3., 0.],
        ];
        let b = a
            .iter()
            .map(|&[x, y, k]| [2. - d - x, 12. - d - y, k])
            .collect();
        let result = op(a, b, "intersection");
        assert_eq!(result.area, d * d);
        let mut p = Polyline::new_closed();
        for &[x, y, k] in &result.contours[0].vertices {
            p.add(x, y, k);
        }
        assert!(exact_linear_area(&p, d * d));
        assert!(!exact_linear_area(&p, (d * d).next_up()));
        assert!(!exact_linear_area(&p, 0.));
    }
    #[test]
    fn short_boolean_segments_need_exact_endpoints() {
        let gap = 2.0_f64.powi(-25);
        let cutter = vec![[-2., -3., 0.], [2., -3., 0.], [2., gap, 0.], [-2., gap, 0.]];
        let strip = op(arch(), cutter.clone(), "intersection");
        assert_eq!(strip.area, 4. * gap);
        let req = Request {
            operation: "intersection".into(),
            contours: vec![arch(), cutter],
            tolerance: 1e-7,
            distance: None,
        };
        let test = |x, y, k| {
            let a = super::PlineVertex::new(2., gap, k);
            let b = super::PlineVertex::new(x, y, 0.);
            crate::anchored_span(a, b, &req, &mut 2, &mut 100)
        };
        assert!(test(2., 0., 0.));
        assert!(!test(2., gap, 0.));
        assert!(!test(2., gap * 0.5, 0.));
        assert!(!test(2_f64.next_up(), 0., 0.));
        assert!(!test(2., 0., 1.));
    }
    #[test]
    fn a_gap_never_creates_a_tangent_vertex() {
        let gap = 2.0_f64.powi(-25);
        let r = op(arch(), upper(4. + gap), "union");
        assert_eq!(r.contours.len(), 2);
        assert_eq!(
            r.contours.iter().map(|r| r.vertices.len()).sum::<usize>(),
            6
        );
        assert!(op(arch(), upper(4. + gap), "intersection")
            .contours
            .is_empty());
        let tangent = op(arch(), upper(4.), "union");
        assert_eq!(tangent.contours.len(), 2);
        assert!(tangent.contours.iter().any(|r| r.vertices == arch()));
        let lens = op(arch(), upper(4. - gap), "intersection");
        assert_eq!(lens.contours.len(), 1);
        assert!(lens.area > 0. && lens.area < 1e-9);
    }
    #[test]
    fn shared_diameter_is_removed_and_the_two_arcs_survive() {
        let lower = vec![[4., 0., 0.], [-4., 0., 1.]];
        let union = op(arch(), lower.clone(), "union");
        assert_eq!(union.contours.len(), 1);
        assert_eq!(union.contours[0].vertices.len(), 2);
        assert!(union.contours[0].vertices.iter().all(|v| v[2] == 1.));
        assert!(op(arch(), lower, "intersection").contours.is_empty());
    }
    #[test]
    fn equal_arch_cancels_even_with_an_extra_collinear_vertex() {
        let other = vec![[4., 0., -0.], [0., 0., 0.], [-4., 0., -1.]];
        for operation in ["intersection", "union"] {
            let answer = op(arch(), other.clone(), operation);
            assert_eq!(answer.contours.len(), 1);
            assert!((answer.area - 8. * std::f64::consts::PI).abs() < 1e-12);
        }
        assert!(op(arch(), other, "difference").contours.is_empty());
    }
}
