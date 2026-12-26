//! Check contact relationships across distinct rings on writeback.
//! All line signs use the actual binary coordinates. No grid snapping.
use super::*;
use std::cmp::Ordering;

fn position(v: PlineVertex) -> (u64, u64) {
    let bits = |x: f64| if x == 0.0 { 0 } else { x.to_bits() };
    (bits(v.x), bits(v.y))
}

#[derive(Clone, Copy)]
struct Edge {
    a: PlineVertex,
    b: PlineVertex,
    old_a: PlineVertex,
    old_b: PlineVertex,
    ring: usize,
}

fn side_changed(e: Edge, old: PlineVertex, new: PlineVertex, level: &mut u8) -> bool {
    // Ignore a sign flip on the infinite extension of a segment. Only a
    // point projecting inside the segment's dominant interval can cross.
    let inside = |a: PlineVertex, b: PlineVertex, p: PlineVertex| {
        if (a.x - b.x).abs() >= (a.y - b.y).abs() {
            a.x.min(b.x) <= p.x && p.x <= a.x.max(b.x)
        } else {
            a.y.min(b.y) <= p.y && p.y <= a.y.max(b.y)
        }
    };
    (inside(e.old_a, e.old_b, old) || inside(e.a, e.b, new))
        && turn(e.old_a, e.old_b, old, level) != turn(e.a, e.b, new, level)
}

fn invalid_contact(e: Edge, f: Edge, level: &mut u8) -> bool {
    let [a, b, c, d] = [
        turn(e.a, e.b, f.a, level),
        turn(e.a, e.b, f.b, level),
        turn(f.a, f.b, e.a, level),
        turn(f.a, f.b, e.b, level),
    ];
    if [a, b, c, d].contains(&Ordering::Equal) {
        if a == Ordering::Equal && b == Ordering::Equal {
            let (l, r, u, v) = if e.a.x != e.b.x {
                (e.a.x, e.b.x, f.a.x, f.b.x)
            } else {
                (e.a.y, e.b.y, f.a.y, f.b.y)
            };
            return l.min(r).max(u.min(v)) < l.max(r).min(u.max(v));
        }
        // A pre-existing point contact between otherwise simple rings is valid.
        return false;
    }
    a != b && c != d
}

/// A local-to-world map is single valued. Its inverse must also be single
/// valued on emitted vertices. Check all vertices, including arc endpoints.
pub(super) fn verify(
    frames: &[(Polyline, Polyline)],
    error: f64,
    level: &mut u8,
) -> Result<(), String> {
    verify_frames(frames, error, level, false)
}

fn verify_frames(
    frames: &[Frame],
    error: f64,
    level: &mut u8,
    moving_offset: bool,
) -> Result<(), String> {
    if frames.len() < 2 {
        return Ok(());
    }
    let mut prior = HashMap::new();
    let mut lines = Vec::new();
    for (i, (local, world)) in frames.iter().enumerate() {
        for ((old_a, old_b), (a, b)) in local.iter_segments().zip(world.iter_segments()) {
            if let Some(was) = prior.insert(position(a), position(old_a)) {
                if was != position(old_a) {
                    return Err("World writeback merged distinct vertices".into());
                }
            }
            if a.bulge == 0.0 {
                lines.push(Edge {
                    a,
                    b,
                    old_a,
                    old_b,
                    ring: i,
                });
            }
        }
        if world.vertex_count() == 2 {
            for (other_local, other_world) in &frames[..i] {
                if other_world.vertex_count() != 2 {
                    continue;
                }
                if disks::separated(local, other_local) && disks::separated(world, other_world) {
                    continue;
                }
                let before = disks::relation(local, other_local);
                let after = disks::relation(world, other_world);
                if before.is_some() || after.is_some() {
                    *level = (*level).max(3);
                }
                if before != after || matches!(after, Some(0 | 3)) {
                    return Err("World writeback has a changed or overlapping disk boundary".into());
                }
            }
        }
    }
    lines.sort_unstable_by(|e, f| e.a.x.min(e.b.x).total_cmp(&f.a.x.min(f.b.x)));
    let pad = 2.0 * error;
    let mut budget = 2_000_000;
    for (i, &e) in lines.iter().enumerate() {
        for &f in &lines[i + 1..] {
            if f.a.x.min(f.b.x) > e.a.x.max(e.b.x) + pad {
                break;
            }
            if budget == 0 {
                return Err("Result exceeds inter-ring contact budget".into());
            }
            budget -= 1;
            if e.ring == f.ring
                || e.a.y.max(e.b.y) + pad < f.a.y.min(f.b.y)
                || f.a.y.max(f.b.y) + pad < e.a.y.min(e.b.y)
            {
                continue;
            }
            if invalid_contact(e, f, level)
                || (error > 0.0
                    && (side_changed(e, f.old_a, f.a, level)
                        || side_changed(e, f.old_b, f.b, level)
                        || side_changed(f, e.old_a, e.a, level)
                        || side_changed(f, e.old_b, e.b, level)))
            {
                return Err("World writeback changed or crossed a boundary between rings".into());
            }
        }
    }
    mixed(frames, error, level, moving_offset)
}

// Emit a bound in each coordinate using the signed chord normal. All
// supported arcs project between their endpoints and deviate at most the
// sagitta along that normal. Include binary64 rounding in each direction.
#[derive(Clone, Copy)]
struct Envelope([f64; 4]);
impl Envelope {
    fn edge(a: PlineVertex, b: PlineVertex) -> Self {
        fn range(x: f64, y: f64, u: f64, v: f64, k: f64) -> [f64; 2] {
            if k.abs() > 1. {
                let width = ((x - y).abs().next_up() + (u - v).abs().next_up()).next_up();
                let pad = (width * (0.5 * k.abs())).next_up();
                return [(x.min(y) - pad).next_down(), (x.max(y) + pad).next_up()];
            }
            let width = ((u - v).abs().next_up() * k.abs().next_up() * 0.5).next_up();
            let sign = (u > v) == (k > 0.);
            let lo = if sign { 0. } else { width };
            let hi = if sign { width } else { 0. };
            [(x.min(y) - lo).next_down(), (x.max(y) + hi).next_up()]
        }
        let [l, r] = range(a.x, b.x, b.y, a.y, a.bulge);
        let [d, u] = range(a.y, b.y, a.x, b.x, a.bulge);
        Self([l, d, r, u])
    }
    fn overlaps(self, o: Self) -> bool {
        let [x, y, u, v] = self.0;
        let [l, d, r, t] = o.0;
        x <= r && y <= t && l <= u && d <= v
    }
    fn union(self, o: Self) -> Self {
        let [x, y, u, v] = self.0;
        let [l, d, r, t] = o.0;
        Self([x.min(l), y.min(d), u.max(r), v.max(t)])
    }
}

#[derive(Clone, Copy)]
struct Segment(PlineVertex, PlineVertex, Envelope);
fn segments(ring: &Polyline) -> Vec<Segment> {
    ring.iter_segments()
        .map(|(a, b)| Segment(a, b, Envelope::edge(a, b)))
        .collect()
}
fn bounds(edges: &[Segment]) -> Envelope {
    edges.iter().map(|e| e.2).reduce(Envelope::union).unwrap()
}

const DRIFT: &str = "World writeback changed a line/arc contact between rings";
const OVERLAP: &str = "World writeback produced an overlapping or crossing line/arc boundary";
const SIDE: &str = "World writeback cannot preserve line/arc containment between rings";
const LIMIT: &str = "Result exceeds the mixed ring verification budget";

// A transverse interior-interior crossing or a common interval is never
// valid between result rings. At a point contact retain endpoint incidence
// on each edge and the type of the two supports.
fn node(
    Segment(a, b, ea): Segment,
    Segment(c, d, eb): Segment,
) -> Result<Option<(u8, arrangement_events::Support, [f64; 2])>, String> {
    use arrangement_events::Support;
    if !ea.overlaps(eb) {
        return Ok(None);
    }
    let (points, kind) = arrangement_events::contacts(a, b, c, d)?;
    if points.is_empty() {
        return Ok(None);
    }
    if points.len() > 1 {
        // Two complementary arcs can share just the chord
        // endpoints on the same supporting circle.
        let same = position(a) == position(c) && position(b) == position(d);
        let reverse = position(a) == position(d) && position(b) == position(c);
        if ((same || reverse) && kind != Support::Coincident)
            || (kind == Support::Coincident
                && a.bulge != 0.
                && c.bulge != 0.
                && ((same && a.bulge.signum() != c.bulge.signum())
                    || (reverse && a.bulge.signum() == c.bulge.signum())))
        {
            // Both incidences are already prescribed by the vertex map.
            return Ok(Some((15, kind, points[0])));
        }
        return Err(OVERLAP.into());
    }
    let mut mask = 0;
    for (idx, v) in [a, b, c, d].into_iter().enumerate() {
        if [v.x, v.y] == points[0] {
            mask |= 1 << idx;
        }
    }
    if mask == 0 && kind == Support::Transverse {
        return Err(OVERLAP.into());
    }
    Ok(Some((mask, kind, points[0])))
}

// Track the correspondence of nodes independently of pair iteration order.
// An edge can touch several other rings. Keeping just its event count loses
// changes of incidence, e.g. two contacts merging or swapping along the arc.
#[derive(Default)]
struct Contacts {
    forward: HashMap<(u64, u64), (u64, u64)>,
    inverse: HashMap<(u64, u64), (u64, u64)>,
    order: HashMap<(usize, usize), Vec<(f64, f64)>>,
}
impl Contacts {
    fn record(
        &mut self,
        ring: usize,
        index: usize,
        before: Segment,
        after: Segment,
        p: [f64; 2],
        q: [f64; 2],
    ) -> Result<(), String> {
        use arrangement_span::parameter;
        let key = |[x, y]: [f64; 2]| position(PlineVertex::new(x, y, 0.));
        let (from, to) = (key(p), key(q));
        if self.forward.insert(from, to).is_some_and(|v| v != to)
            || self.inverse.insert(to, from).is_some_and(|v| v != from)
        {
            return Err(DRIFT.into());
        }
        let (a, b) = (before.0, before.1);
        if from != position(a) && from != position(b) {
            let pair = (parameter(a, b, p)?, parameter(after.0, after.1, q)?);
            self.order.entry((ring, index)).or_default().push(pair);
        }
        Ok(())
    }
    fn verify(mut self) -> Result<(), String> {
        for events in self.order.values_mut() {
            events.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
            events.dedup();
            if events
                .windows(2)
                .any(|w| w[0].0 >= w[1].0 || w[0].1 >= w[1].1)
            {
                return Err(DRIFT.into());
            }
        }
        Ok(())
    }
}

type Frame = (Polyline, Polyline);

fn check_side(
    a: &Frame,
    b: &Frame,
    touch: bool,
    moving_offset: bool,
    budget: &mut usize,
    level: &mut u8,
) -> Result<(), String> {
    use arrangement_span::{inside_span_with_level, inside_with_level};
    let mut side = None;
    for ((p, q), (r, s)) in a.0.iter_segments().zip(a.1.iter_segments()) {
        for vertex in [true, false] {
            *budget = budget.checked_sub(b.0.vertex_count()).ok_or(LIMIT)?;
            if let (Ok(local), Ok(world)) = if vertex {
                (
                    inside_with_level([p.x, p.y], &b.0, level),
                    inside_with_level([r.x, r.y], &b.1, level),
                )
            } else {
                (
                    inside_span_with_level(p, q, &b.0, level),
                    inside_span_with_level(r, s, &b.1, level),
                )
            } {
                if local != world || side.is_some_and(|previous| previous != world) {
                    return Err(SIDE.into());
                }
                if !touch {
                    return Ok(());
                }
                side = Some(world)
            }
        }
    }
    if side.is_some() {
        return Ok(());
    }
    // For a disk inscribed in a square all four ordinary probes
    // (diameter ends and arc midpoints) can be on the boundary.
    // The contact masks above must already agree. In a moving offset
    // certify containment with all four exact wall distances as well.
    if moving_offset
        && touch
        && offset_rect::relation(&a.0, &b.0) == Some(-5)
        && offset_rect::relation(&a.1, &b.1) == Some(-5)
    {
        return Ok(());
    }
    Err(SIDE.into())
}

fn mixed(frames: &[Frame], error: f64, level: &mut u8, moving_offset: bool) -> Result<(), String> {
    if !frames
        .iter()
        .any(|(_, q)| q.iter_vertexes().any(|p| p.bulge != 0.))
    {
        return Ok(());
    }
    let mut budget = 2_000_000usize;
    let mut events = 100_000usize;
    let mut cache = Vec::new();
    let mut contacts = Contacts::default();
    for (p, q) in frames {
        if p.vertex_count() != q.vertex_count() || p.vertex_count() < 2 {
            return Err(DRIFT.into());
        }
        let before = segments(p);
        let after = segments(q);
        let curved = after.iter().any(|e| e.0.bulge != 0.);
        let extents = (bounds(&before), bounds(&after));
        cache.push((before, after, curved, extents));
    }
    for (i, (a, aw, arc_a, ab)) in cache.iter().enumerate() {
        for (j, (b, bw, arc_b, bb)) in cache[..i].iter().enumerate() {
            if !arc_a && !arc_b || (!ab.0.overlaps(bb.0) && !ab.1.overlaps(bb.1)) {
                continue;
            }
            if a.len() == 2 && b.len() == 2 && disks::relation(&frames[i].1, &frames[j].1).is_some()
            {
                continue;
            }
            budget = budget.checked_sub(a.len() * b.len()).ok_or(LIMIT)?;
            let mut touch = false;
            for (left, (u, v)) in a.iter().zip(aw).enumerate() {
                for (right, (r, s)) in b.iter().zip(bw).enumerate() {
                    if !u.2.overlaps(r.2) && !v.2.overlaps(s.2) {
                        continue;
                    }
                    events = events.checked_sub(1).ok_or(LIMIT)?;
                    *level = (*level).max(3);
                    let old = node(*u, *r)?;
                    let new = if error == 0. { old } else { node(*v, *s)? };
                    match (old, new) {
                        (None, None) => {}
                        (Some((mask, kind, p)), Some((m, k, q))) if mask == m && kind == k => {
                            touch = true;
                            if error > 0. && mask != 15 {
                                contacts.record(i, left, *u, *v, p, q)?;
                                contacts.record(j, right, *r, *s, p, q)?;
                            }
                        }
                        _ => return Err(DRIFT.into()),
                    }
                }
            }
            if touch || error > 0. {
                check_side(
                    &frames[i],
                    &frames[j],
                    touch,
                    moving_offset,
                    &mut budget,
                    level,
                )?;
                check_side(
                    &frames[j],
                    &frames[i],
                    touch,
                    moving_offset,
                    &mut budget,
                    level,
                )?;
            }
        }
    }
    contacts.verify()
}

// A drawing may have many noninteracting islands. Identify failing
// pairs first, then repair a matching only. The complete drawing must
// still pass verification, including relations to every untouched ring.
fn independent_pairs(
    frames: &mut [Frame],
    contours: &mut [Contour],
    costs: &[f64],
    error: &mut f64,
    level: &mut u8,
    eps: f64,
    reason: String,
) -> Result<(), String> {
    let extents: Vec<_> = frames
        .iter()
        .map(|(a, b)| (bounds(&segments(a)), bounds(&segments(b))))
        .collect();
    let mut affected = vec![false; frames.len()];
    let mut pairs = Vec::new();
    let mut budget = 250_000usize;
    for (i, (p, q)) in extents.iter().enumerate() {
        for (j, (s, t)) in extents[..i].iter().enumerate() {
            if !p.overlaps(*s) && !q.overlaps(*t) {
                continue;
            }
            budget = budget
                .checked_sub(frames[i].0.vertex_count() * frames[j].0.vertex_count())
                .ok_or(LIMIT)?;
            let pair = [frames[j].clone(), frames[i].clone()];
            if let Err(e) = verify(&pair, *error, level) {
                if !matches!(e.as_str(), DRIFT | OVERLAP)
                    || affected[i]
                    || affected[j]
                    || contours[i].hole
                    || contours[j].hole
                {
                    return Err(reason);
                }
                affected[i] = true;
                affected[j] = true;
                pairs.push((j, i));
            }
        }
    }
    if pairs.is_empty() {
        return Err(reason);
    }
    for (i, j) in pairs {
        let mut pair = [frames[i].clone(), frames[j].clone()];
        let mut result = [
            output_contour(pair[0].1.clone(), false, eps)?,
            output_contour(pair[1].1.clone(), false, eps)?,
        ];
        let mut pair_cost = costs[i].max(costs[j]);
        finish(
            &mut pair,
            &mut result,
            &[costs[i], costs[j]],
            &mut pair_cost,
            level,
            eps,
            true,
        )?;
        *error = error.max(pair_cost);
        let [a, b] = pair;
        frames[i] = a;
        frames[j] = b;
        let [a, b] = result;
        contours[i] = a;
        contours[j] = b;
    }
    verify(frames, *error, level)
}

// A nonzero offset can produce two disjoint islands closer than one ULP
// in their destination frame. Consider only exact rigid translations of
// one entire island, never a per-vertex snap or a change of bulge.
pub(super) fn finish(
    frames: &mut [Frame],
    contours: &mut [Contour],
    costs: &[f64],
    error: &mut f64,
    level: &mut u8,
    eps: f64,
    offset: bool,
) -> Result<(), String> {
    let reason = match verify_frames(frames, *error, level, offset) {
        Ok(()) => return Ok(()),
        Err(e) => e,
    };
    if offset
        && frames.len() > 2
        && frames.len() == contours.len()
        && frames.len() == costs.len()
        && *error > 0.
        && matches!(reason.as_str(), DRIFT | OVERLAP)
    {
        return independent_pairs(frames, contours, costs, error, level, eps, reason);
    }
    if !offset
        || frames.len() != 2
        || contours.len() != 2
        || costs.len() != 2
        || *error == 0.
        || !matches!(reason.as_str(), DRIFT | OVERLAP)
        || contours.iter().any(|c| c.hole)
        || frames.iter().any(|(p, _)| p.vertex_count() > 128)
        || !arrangement::separated(&frames[0].0, &frames[1].0, level)
    {
        return Err(reason);
    }
    let mut options = Vec::new();
    for (i, (_, p)) in frames.iter().enumerate() {
        for axis in 0..2 {
            // Use the coarsest ULP on the ring, then verify every sum.
            let magnitude = p
                .iter_vertexes()
                .map(|v| [v.x.abs(), v.y.abs()][axis])
                .fold(0., f64::max);
            let step = magnitude.next_up() - magnitude;
            if !step.is_finite() || step <= 0. {
                continue;
            }
            for direction in [-1., 1.] {
                let mut delta = [0., 0.];
                delta[axis] = step * direction;
                options.push((step, i, delta));
            }
        }
    }
    options.sort_by(|x, y| x.0.total_cmp(&y.0));
    for (step, i, [dx, dy]) in options {
        // Translation costs belong to distinct rings. The candidate consumes
        // only its own remaining allowance. Round the addition outwards.
        let total = error.max((costs[i] + step).next_up());
        if total > eps {
            continue;
        }
        let mut moved = frames[i].1.clone();
        if translate(&mut moved, dx, dy) != 0.
            || moved
                .iter_vertexes()
                .any(|p| !p.x.is_finite() || !p.y.is_finite() || p.x.abs() > 4e9 || p.y.abs() > 4e9)
        {
            continue;
        }
        let mut attempt = (*level).max(3);
        if check_world_ring(&moved, &frames[i].0, &mut attempt, eps, None).is_err()
            || stable_area(&moved) <= eps * eps
            || stable_area(&moved) != stable_area(&frames[i].1)
            || offset_guard::conditioned_intersects(&moved, eps)
            || !matches!(arrangement::self_crossing(&moved, &mut attempt), Ok(false))
            || !arrangement::separated(&moved, &frames[1 - i].1, &mut attempt)
        {
            continue;
        }
        let Ok(updated) = output_contour(moved.clone(), false, eps) else {
            continue;
        };
        if updated.area != contours[i].area {
            continue;
        }
        let original = std::mem::replace(&mut frames[i].1, moved);
        if verify(frames, total, &mut attempt).is_ok() {
            contours[i] = updated;
            *error = total;
            *level = attempt;
            return Ok(());
        }
        frames[i].1 = original;
    }
    Err(reason)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn rect(x: f64, y: f64, w: f64, h: f64) -> Polyline {
        let mut p = Polyline::new_closed();
        for (a, b) in [(x, y), (x + w, y), (x + w, y + h), (x, y + h)] {
            p.add(a, b, 0.0);
        }
        p
    }
    fn frame(p: Polyline, s: f64) -> (Polyline, Polyline) {
        let mut q = p.clone();
        translate(&mut q, s, s);
        (p, q)
    }
    #[test]
    fn a_sub_ulp_gap_must_never_become_a_seam() {
        let x = 99000000.0;
        let gap = 2.0_f64.powi(-29);
        let a = rect(0., 0., 1., 2.);
        for y in [0., 0.25] {
            let b = rect(1. + gap, y, 1., 1.);
            assert!(verify(&[frame(a.clone(), 0.), frame(b.clone(), 0.)], 0., &mut 2).is_ok());
            assert!(verify(&[frame(a.clone(), x), frame(b, x)], gap, &mut 2).is_err());
        }
    }
    #[test]
    fn separate_or_point_touching_parts_are_valid_but_crossings_are_not() {
        let a = frame(rect(0., 0., 2., 2.), 1e7);
        for (x, y, ok) in [
            (2., 2., true),
            (2., 1., false),
            (1., 1., false),
            (3., 0., true),
            (0.25, 0.25, true),
        ] {
            assert_eq!(
                verify(&[a.clone(), frame(rect(x, y, 1., 1.), 1e7)], 0., &mut 2).is_ok(),
                ok
            );
        }
    }
}

#[cfg(test)]
mod mixed_tests {
    use super::*;

    fn ring(v: &[[f64; 3]]) -> Polyline {
        let mut p = Polyline::new_closed();
        for &[x, y, k] in v {
            p.add(x, y, k);
        }
        p
    }
    fn cap() -> Polyline {
        ring(&[[-4., 0., 0.], [4., 0., 1.]])
    }
    fn upper_box(y: f64) -> Polyline {
        ring(&[
            [-1., y, 0.],
            [1., y, 0.],
            [1., y + 1., 0.],
            [-1., y + 1., 0.],
        ])
    }
    fn lower_cap(y: f64) -> Polyline {
        ring(&[[-4., y, 1.], [4., y, 0.]])
    }
    fn frame(original: Polyline) -> Frame {
        let mut p = original.clone();
        translate(&mut p, 99_000_000., 99_000_000.);
        (original, p)
    }
    #[test]
    fn mixed_contacts_distinguish_actual_tangencies_and_sub_ulp_gaps() {
        let tiny = 2f64.powi(-29);
        for ring in [
            upper_box(4.),
            lower_cap(8.),
            ring(&[[-1., 5., 0.], [0., 4., 0.], [1., 5., 0.]]),
        ] {
            assert!(verify(&[frame(cap()), frame(ring)], tiny, &mut 2).is_ok());
        }
        for ring in [
            upper_box(4. + tiny),
            lower_cap(8. + tiny),
            ring(&[[-1., 5., 0.], [0., 4. + tiny, 0.], [1., 5., 0.]]),
        ] {
            assert_eq!(
                verify(&[frame(cap()), frame(ring)], tiny, &mut 2).unwrap_err(),
                DRIFT
            );
        }
    }

    #[test]
    fn mixed_crossings_and_partial_arc_coincidence_fail() {
        for ring in [upper_box(3.99), lower_cap(7.99)] {
            assert!(verify(&[frame(cap()), frame(ring)], 0., &mut 2).is_err());
        }
        let a = ring(&[[-5., 0., 0.], [5., 0., 1.]]);
        let b = ring(&[[-4., 3., 0.], [4., 3., 0.5]]);
        assert_eq!(
            verify(&[frame(a), frame(b)], 0., &mut 2).unwrap_err(),
            OVERLAP
        );
    }

    #[test]
    fn inscribed_disk_requires_an_offset_and_unchanged_contact_on_every_wall() {
        let square = ring(&[[-3., -3., 0.], [3., -3., 0.], [3., 3., 0.], [-3., 3., 0.]]);
        let disk = ring(&[[-3., 0., -1.], [3., 0., -1.]]);
        let mut frames = [frame(square), frame(disk)];
        assert_eq!(verify(&frames, 0., &mut 2).unwrap_err(), SIDE);
        verify_frames(&frames, 0., &mut 2, true).unwrap();
        // Move the right side out by one unit, leaving the other
        // three contacts intact. Containment alone is insufficient.
        for i in [1, 2] {
            let v = frames[0].1.at(i);
            frames[0].1.set(i, v.x + 1., v.y, 0.);
        }
        assert!(verify_frames(&frames, 1., &mut 2, true).is_err());
    }

    #[test]
    fn containment_changes_cannot_hide_behind_an_empty_event_set() {
        let a = cap();
        let inside = upper_box(1.);
        assert!(verify(&[frame(a.clone()), frame(inside.clone())], 1e-8, &mut 2).is_ok());
        let after = upper_box(6.);
        assert_eq!(
            verify(&[(a.clone(), a), (inside, after)], 5., &mut 2).unwrap_err(),
            SIDE
        );
    }

    #[test]
    fn exact_contacts_cannot_merge_split_or_swap_order_along_an_edge() {
        let line = segments(&upper_box(4.))[0];
        for (p, q) in [
            ([0., 4.], [0.5, 4.]),
            ([0.5, 4.], [0., 4.]),
            ([0.5, 4.], [-0.5, 4.]),
        ] {
            let mut map = Contacts::default();
            map.record(0, 0, line, line, [0., 4.], [0., 4.]).unwrap();
            assert!(map
                .record(0, 0, line, line, p, q)
                .and_then(|_| map.verify())
                .is_err());
        }
    }

    #[test]
    fn diagonal_clearance_preserved_or_refused_within_the_declared_budget() {
        // The line 3x+4y=27.5 lies 0.5 outside the upper radius-five disk.
        // After offsetting by 0.25 - 2^-30 there must still be a positive gap.
        let request = |eps| Request {
            operation: "offset".into(),
            distance: Some(0.25 - 2f64.powi(-30)),
            tolerance: eps,
            contours: vec![
                vec![[98999995., 99000000., 0.], [99000005., 99000000., 1.]],
                vec![
                    [99000000.5, 99000006.5, 0.],
                    [99000008.5, 99000000.5, 0.],
                    [99000011.5, 99000004.5, 0.],
                    [99000003.5, 99000010.5, 0.],
                ],
            ],
        };
        let result = run_geometry(request(2e-7)).unwrap();
        assert_eq!(result.contours.len(), 2);
        let err = result.validation.unwrap().max_translation_error;
        assert!(err > 0. && err <= 2e-7);
        assert!(arrangement::separated(
            &ring(&result.contours[0].vertices),
            &ring(&result.contours[1].vertices),
            &mut 2
        ));
        assert!(run_geometry(request(1e-8)).is_err());
    }
}
