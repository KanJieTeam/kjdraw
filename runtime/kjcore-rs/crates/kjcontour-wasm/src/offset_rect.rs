//! Axis-aligned rectangular faces with circular holes. Keep exact axial
//! diameters through the first contact; replacing a semicircle by a nearby
//! bulge can change the topology on the very next edit.
use super::{
    arrangement, checked_translation,
    disks::{self, Expansion},
    stable_area, PlineSource, PlineSourceMut, PlineVertex, Polyline,
};

fn exact(value: f64) -> Expansion {
    let mut n = Expansion::default();
    n.add(value);
    n
}

fn rectangle(p: &Polyline) -> Option<[[f64; 2]; 2]> {
    if p.vertex_count() != 4 {
        return None;
    }
    let horizontal = p.at(0).y == p.at(1).y;
    for (i, (a, b)) in p.iter_segments().enumerate() {
        if a.bulge != 0.
            || (a.x == b.x) == (a.y == b.y)
            || (a.y == b.y) != (horizontal == (i % 2 == 0))
        {
            return None;
        }
    }
    let (a, b) = (p.at(0), p.at(2));
    Some([[a.x.min(b.x), a.x.max(b.x)], [a.y.min(b.y), a.y.max(b.y)]])
}

// Classify all four support gaps in doubled coordinates. No square root
// or tolerance participates in contact or containment.
struct Interaction {
    kind: i8,
    cuts: usize,
    corners: [bool; 4],
}

fn inside(rect: &Polyline, disk: &Polyline) -> Option<i8> {
    interaction(rect, disk).map(|s| s.kind)
}

fn interaction(rect: &Polyline, disk: &Polyline) -> Option<Interaction> {
    let bounds = rectangle(rect)?;
    if !disks::is_disk(disk) {
        return None;
    }
    let (a, b) = (disk.at(0), disk.at(1));
    // Same exponent floor as the exact disk pair predicates.
    if !bounds
        .iter()
        .flatten()
        .copied()
        .chain([a.x, a.y, b.x, b.y])
        .all(|n| n == 0. || n.abs() >= 2.0_f64.powi(-180))
    {
        return None;
    }
    let radius2 = Expansion::norm2(&[
        exact(a.x).plus(&exact(b.x), -1.),
        exact(a.y).plus(&exact(b.y), -1.),
    ]);
    let mut contact = false;
    let mut outside = false;
    let mut side = [[false; 2]; 2];
    for (k, interval) in bounds.iter().enumerate() {
        let mut fit = true;
        for (j, &edge) in interval.iter().enumerate() {
            let mut d = exact([a.x, a.y][k]);
            d.add([b.x, b.y][k]);
            d.add(-2. * edge);
            if (j == 0 && d.value() <= 0.) || (j == 1 && d.value() >= 0.) {
                return None;
            }
            let gap = d.product(&d).plus(&radius2, -1.).value();
            side[k][j] = gap < 0.;
            fit &= gap >= 0.;
            contact |= gap == 0.;
        }
        outside |= !fit;
    }
    if !outside {
        return Some(Interaction {
            kind: if contact { 5 } else { 4 },
            cuts: 0,
            corners: [true; 4],
        });
    }
    // A support crossed by a disk has its chord midpoint strictly
    // between the endpoints of the edge (the center is inside).
    // Hence each exterior end of that edge contributes exactly one
    // transverse cut; an interior end contributes none. Use the
    // prescribed CCW inset box order, independent of source order.
    let mut corners = [false; 4];
    let mut cuts = 0;
    for (id, (i, j)) in [(0, 0), (1, 0), (1, 1), (0, 1)].into_iter().enumerate() {
        let mut dx = exact(a.x);
        dx.add(b.x);
        dx.add(-2. * bounds[0][i]);
        let mut dy = exact(a.y);
        dy.add(b.y);
        dy.add(-2. * bounds[1][j]);
        let power = Expansion::norm2(&[dx, dy]).plus(&radius2, -1.).value();
        if power == 0. {
            return None;
        }
        if power > 0. {
            corners[id] = true;
            cuts += usize::from(side[0][i]) + usize::from(side[1][j]);
        }
    }
    (cuts > 0).then_some(Interaction {
        kind: 3,
        cuts,
        corners,
    })
}

pub(super) fn relation(a: &Polyline, b: &Polyline) -> Option<i8> {
    match (a.vertex_count(), b.vertex_count()) {
        (4, 2) => inside(a, b),
        (2, 4) => inside(b, a).map(|r| if r == 3 { 3 } else { -r }),
        _ => None,
    }
}

type Rings = Vec<(Polyline, bool, f64)>;

// (R minus holes) eroded by d = inset(R,d) minus the union of the
// expanded holes. Retain an exact native representation at contact.
pub(super) fn erode(
    input: &[Polyline],
    d: f64,
    origin: [f64; 2],
    level: &mut u8,
    single: impl FnOnce() -> Option<Result<Rings, String>>,
) -> Option<Result<Rings, String>> {
    if input.len() < 2 || d <= 0. {
        return None;
    }
    let native = exact_inset(input, d, level);
    // A single cutting disk has a dedicated corner construction
    // that also preserves the surviving back wall at the next step.
    if input.len() == 2 {
        if matches!(native, Some(Ok(_))) {
            return native;
        }
        if let Some(result) = single() {
            *level = (*level).max(3);
            return Some(result);
        }
    }
    let Some(result) = shifted::inset(input, d, origin, matches!(native, Some(Ok(_)))) else {
        return native;
    };
    *level = (*level).max(4);
    Some(result)
}

fn exact_inset(input: &[Polyline], d: f64, level: &mut u8) -> Option<Result<Rings, String>> {
    let rect = input.iter().find(|p| p.vertex_count() == 4)?;
    let [[x, u], [y, v]] = rectangle(rect)?;
    if stable_area(rect) <= 0. {
        return None;
    }
    let ([l, b], e) = checked_translation(x, y, d, d);
    let ([r, t], f) = checked_translation(u, v, -d, -d);
    if e != [0., 0.] || f != [0., 0.] || l >= r || b >= t {
        return None;
    }
    let mut inset = Polyline::new_closed();
    for (x, y) in [(l, b), (r, b), (r, t), (l, t)] {
        inset.add(x, y, 0.);
    }
    let mut holes = Vec::new();
    let mut crossing = Vec::new();
    let mut exposed = [true; 4];
    for p in input.iter().filter(|p| p.vertex_count() != 4) {
        if !matches!(inside(rect, p), Some(4 | 5)) || p.at(0).bulge != -1. {
            return None;
        }
        let (a, b) = (p.at(0), p.at(1));
        let (lo, hi) = if a.y == b.y {
            (a.x.min(b.x), a.x.max(b.x))
        } else if a.x == b.x {
            (a.y.min(b.y), a.y.max(b.y))
        } else {
            return None;
        };
        let ([lo, hi], err) = checked_translation(lo, hi, -d, d);
        if err != [0., 0.] {
            return None;
        }
        let mut disk = Polyline::new_closed();
        for k in [lo, hi] {
            let (x, y) = if a.y == b.y { (k, a.y) } else { (a.x, k) };
            disk.add(x, y, -1.);
        }
        let info = interaction(&inset, &disk)?;
        crossing.push(info.cuts);
        for (keep, outside) in exposed.iter_mut().zip(info.corners) {
            *keep &= outside;
        }
        holes.push(disk);
    }
    if holes.len() + 1 != input.len() {
        return None;
    }
    *level = (*level).max(3);
    if holes.len() > 1 && crossing.iter().any(|&n| n > 0) {
        return Some(arrangement::offset_cuts::cut(
            &inset, &holes, &crossing, exposed, level,
        ));
    }
    if crossing.iter().any(|&n| n > 0) && !exposed.iter().all(|v| *v) {
        return None;
    }
    if crossing.iter().any(|&n| n > 0) {
        let mut cut = holes.pop()?;
        cut.invert_direction_mut();
        // At least one projection still fits. Its two end caps leave
        // material at the corners. A vanished or uncut face is invalid.
        let result = arrangement::boolean(&[inset, cut], "difference", level).and_then(|rings| {
            if rings.is_empty()
                || rings.iter().any(|(p, hole, _)| {
                    *hole
                        || !p.iter_vertexes().any(|v| v.bulge == 0.)
                        || !p.iter_vertexes().any(|v| v.bulge < 0.)
                })
            {
                return Err("Offset cannot preserve the rectangular circular cut".into());
            }
            Ok(rings)
        });
        return Some(result);
    }
    for (i, a) in holes.iter().enumerate() {
        for b in &holes[..i] {
            if !matches!(disks::relation(a, b), Some(1 | 2)) {
                return Some(arrangement::offset_cuts::cut(
                    &inset, &holes, &crossing, exposed, level,
                ));
            }
        }
    }
    let mut rings = vec![(inset, false, 0.)];
    rings.extend(holes.into_iter().map(|p| (p, true, 0.)));
    Some(Ok(rings))
}

// For inexact translates, retain the dyadic supports until after all
// intersections. A box side and an expanded disk can round to contact
// even when the actual cut has two well-separated endpoints.
mod shifted {
    use super::*;
    use disks::Front;
    use std::f64::consts::{PI, TAU};

    type Point = [f64; 2];
    type Vector = [Expansion; 2];

    // Round in the required direction in both frames. For a strict
    // gap we may move a whole hole inward and a wall outward. Charge
    // the movement in the local frame; translation is charged later.
    fn directed(x: &Expansion, dir: f64, origin: f64) -> Option<(f64, f64)> {
        let next = |v: f64| if dir > 0. { v.next_up() } else { v.next_down() };
        let mut y = x.value();
        let error = |y| exact(y).plus(x, -1.).value();
        if dir * error(y) < 0. {
            y = next(y);
        }
        let shifted = x.clone().plus(&exact(origin), 1.);
        let world_error = |y| exact(y + origin).plus(&shifted, -1.).value();
        if dir * world_error(y) < 0. {
            y = next(y + origin) - origin;
            if dir * error(y) < 0. {
                y = next(y);
            }
        }
        (dir * error(y) >= 0. && dir * world_error(y) >= 0.).then_some((y, error(y).abs()))
    }

    // A diameter contained in the exact disk keeps every strict gap.
    // The fixed coordinate comes from the unshifted source diameter.
    fn whole((c, r): &Front, axis: usize, origin: Point) -> Option<(Polyline, bool, f64)> {
        let mut p = Polyline::new_closed();
        let mut cost: f64 = 0.;
        let fixed = c[1 - axis].value();
        let drift = exact(fixed + origin[1 - axis])
            .plus(&exact(origin[1 - axis]), -1.)
            .plus(&c[1 - axis], -1.)
            .value()
            .abs();
        for side in [-1., 1.] {
            let nominal = c[axis].clone().plus(r, side);
            let limit = nominal.clone().plus(&exact(drift), -side);
            let (x, e) = directed(&limit, -side, origin[axis])?;
            if side * exact(x).plus(&c[axis], -1.).value() <= 0. {
                return None;
            }
            let mut v = [fixed; 2];
            v[axis] = x;
            cost = cost.max(e + drift);
            p.add(v[0], v[1], -1.);
        }
        Some((p, true, cost))
    }

    // A disk or half-plane covers n·v >= h on the circle |v| = r.
    // Its two endpoints in the frame of the centre are
    // (h n +/- sqrt(r²|n|² - h²) perp(n)) / |n|².
    // Keep that description until angular order and equal cuts are known.
    struct Cap {
        n: Vector,
        h: Expansion,
        norm: Expansion,
        disc: Expansion,
    }

    fn dot(a: &Vector, b: &Vector) -> Expansion {
        a[0].product(&b[0]).plus(&a[1].product(&b[1]), 1.)
    }
    fn det(a: &Vector, b: &Vector) -> Expansion {
        a[0].product(&b[1]).plus(&a[1].product(&b[0]), -1.)
    }

    impl Cap {
        fn new(n: Vector, h: Expansion, r: &Expansion) -> Self {
            let norm = Expansion::norm2(&n);
            let disc = r.product(r).product(&norm).plus(&h.product(&h), -1.);
            Self { n, h, norm, disc }
        }

        fn disk((a, r): &Front, (b, s): &Front) -> Self {
            let n = std::array::from_fn(|i| b[i].clone().plus(&a[i], -1.));
            let twice = Expansion::norm2(&n)
                .plus(&r.product(r), 1.)
                .plus(&s.product(s), -1.);
            Self::new(n, Expansion::default().plus(&twice, 0.5), r)
        }

        // Sign of a + b sqrt(disc), with one squaring only when the
        // terms have opposite signs. No rounded endpoint enters a sign.
        fn sign(&self, a: Expansion, b: Expansion) -> f64 {
            let (x, y) = (a.value(), b.value());
            if y == 0. || x.signum() == y.signum() && x != 0. {
                return x;
            }
            if x == 0. {
                return y;
            }
            crate::arrangement_events::offset_cut_sign(a.terms(), b.terms(), self.disc.terms())
                as f64
        }
    }

    #[derive(Clone, Copy)]
    struct Mark {
        node: usize,
        cap: usize,
        side: f64,
        lower: bool,
    }
    impl Mark {
        fn new(node: usize, cap: usize, side: f64, c: &Cap) -> Self {
            let y = c.sign(
                c.n[1].product(&c.h),
                Expansion::default().plus(&c.n[0], side),
            );
            let lower = y < 0.
                || y == 0.
                    && c.sign(
                        c.n[0].product(&c.h),
                        Expansion::default().plus(&c.n[1], -side),
                    ) < 0.;
            Self {
                node,
                cap,
                side,
                lower,
            }
        }

        fn compare(self, q: Self, caps: &[Cap]) -> std::cmp::Ordering {
            if self.lower != q.lower {
                return self.lower.cmp(&q.lower);
            }
            // In one absolute semicircle the shorter turn determines
            // order. Relative to q's normal, compare the projections if
            // both vectors are on the same side. Otherwise compare with
            // the antipode of q, which has the opposite projection.
            let (a, b) = (&caps[self.cap], &caps[q.cap]);
            let cross = det(&b.n, &a.n);
            let along = dot(&b.n, &a.n);
            let y = a.sign(
                a.h.product(&cross),
                Expansion::default().plus(&along, self.side),
            );
            let same = if y * q.side >= 0. { -1. } else { 1. };
            let diff = a.sign(
                a.h.product(&along).plus(&b.h.product(&a.norm), same),
                Expansion::default().plus(&cross, -self.side),
            );
            if diff == 0. {
                std::cmp::Ordering::Equal
            } else if diff * q.side > 0. {
                std::cmp::Ordering::Less
            } else {
                std::cmp::Ordering::Greater
            }
        }
    }

    // Different pairs may meet at a single point. Register one node
    // for the whole incidence, including a cut on a wall. Equal cuts
    // contribute their combined coverage change, never a zero-length arc.
    struct Nodes(Vec<usize>);
    impl Nodes {
        fn root(&self, mut i: usize) -> usize {
            while self.0[i] != i {
                i = self.0[i];
            }
            i
        }
        fn join(&mut self, i: usize, j: usize) {
            let (i, j) = (self.root(i), self.root(j));
            self.0[i.max(j)] = i.min(j);
        }
    }

    // One interval per obscuring support, CCW on a circle and in
    // boundary order on a wall. A visible interval on a circle is
    // traversed clockwise, keeping material on its left.
    #[derive(Default)]
    struct Sweep {
        events: Vec<(f64, usize, i32)>,
        initial: i32,
        caps: Vec<Cap>,
        ordered: bool,
    }
    impl Sweep {
        fn cover(&mut self, c: &Vector, nodes: &[Point], from: usize, to: usize, cap: Cap) {
            self.caps.push(cap);
            let angle = |i: usize| {
                let v: [f64; 2] =
                    std::array::from_fn(|j| exact(nodes[i][j]).plus(&c[j], -1.).value());
                v[1].atan2(v[0])
            };
            let (a, b) = (angle(from), angle(to));
            self.events.push((a, from, 1));
            self.events.push((b, to, -1));
            self.initial += i32::from(a > b);
        }
        fn prepare(&mut self, front: &Front, nodes: &[Point], ids: &mut Nodes) {
            let (c, r) = front;
            let [x, y] = c.each_ref().map(Expansion::value);
            let guard = 64. * f64::EPSILON * (1. + (x.abs() + y.abs()) / r.value());
            let mut ordered = self.events.clone();
            ordered.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
            let n = ordered.len();
            if n == 0
                || (0..n).all(|i| {
                    let span = if i + 1 == n {
                        ordered[0].0 + TAU - ordered[i].0
                    } else {
                        ordered[i + 1].0 - ordered[i].0
                    };
                    span > guard
                })
            {
                self.events = ordered;
                return;
            }
            let mut marks = Vec::with_capacity(n);
            self.initial = 0;
            for (i, pair) in self.events.chunks_exact(2).enumerate() {
                let a = Mark::new(pair[0].1, i, -1., &self.caps[i]);
                let b = Mark::new(pair[1].1, i, 1., &self.caps[i]);
                self.initial += i32::from(a.compare(b, &self.caps).is_gt());
                marks.extend([a, b]);
            }
            marks.sort_unstable_by(|a, b| a.compare(*b, &self.caps));
            self.events.clear();
            let mut i = 0;
            while i < n {
                let a = marks[i];
                let mut delta = -(a.side as i32);
                i += 1;
                while i < n && a.compare(marks[i], &self.caps).is_eq() {
                    ids.join(a.node, marks[i].node);
                    delta -= marks[i].side as i32;
                    i += 1;
                }
                let v: Point =
                    std::array::from_fn(|j| exact(nodes[a.node][j]).plus(&c[j], -1.).value());
                let angle = v[1].abs().atan2(v[0]);
                self.events
                    .push((if a.lower { TAU - angle } else { angle }, a.node, delta));
            }
            self.ordered = true;
        }
    }

    struct Edge {
        to: usize,
        bulge: f64,
        mid: Option<Point>,
    }
    struct Graph {
        nodes: Vec<Point>,
        next: Vec<Option<Edge>>,
    }
    impl Graph {
        fn link(&mut self, from: usize, to: usize, bulge: f64, mid: Option<Point>) -> Option<()> {
            if self.nodes[from] == self.nodes[to] || self.next[from].is_some() {
                return None;
            }
            self.next[from] = Some(Edge { to, bulge, mid });
            Some(())
        }
        fn wall(&mut self, side: usize, sweep: &mut Sweep) -> Option<()> {
            sweep.events.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
            // Incident circles sharing a cut on this wall already
            // proved equality on their angular sweeps. Apply both
            // changes at once, even when a third disk covers the cut.
            sweep.events.dedup_by(|a, b| {
                if a.1 != b.1 {
                    return false;
                }
                b.2 += a.2;
                true
            });
            let mut depth = sweep.initial;
            let mut from = side;
            let mut last = f64::NEG_INFINITY;
            for &(s, to, delta) in &sweep.events {
                if s <= last {
                    return None;
                }
                if depth == 0 {
                    self.link(from, to, 0., None)?;
                }
                depth += delta;
                if depth < 0 {
                    return None;
                }
                from = to;
                last = s;
            }
            if depth == 0 {
                self.link(from, (side + 1) % 4, 0., None)?;
            }
            Some(())
        }
        fn circle(&mut self, (c, r): &Front, sweep: &mut Sweep) -> Option<()> {
            let mut depth = sweep.initial;
            let [x, y] = c.each_ref().map(Expansion::value);
            let r = r.value();
            let guard = 64. * f64::EPSILON * (1. + (x.abs() + y.abs()) / r);
            let n = sweep.events.len();
            for (j, &(a, to, delta)) in sweep.events.iter().enumerate() {
                let (b, from, _) = sweep.events[(j + 1) % n];
                let span = if j + 1 == n { b - a + TAU } else { b - a };
                if span <= guard && !sweep.ordered {
                    return None;
                }
                depth += delta;
                if depth == 0 {
                    if span < 1e-5 {
                        // A short arc may subtend less than an angle ULP.
                        // Its length is still present in the actual chord.
                        let [u, v] = self.nodes[from];
                        let [w, z] = self.nodes[to];
                        let s = (u - w).hypot(v - z) / (2. * r);
                        if !(s > 0. && s < 1.) {
                            return None;
                        }
                        self.link(from, to, -s / (1. + (1. - s * s).sqrt()), None)?;
                        continue;
                    }
                    let mid = (span > PI).then(|| {
                        let t = a + span * 0.5;
                        [r.mul_add(t.cos(), x), r.mul_add(t.sin(), y)]
                    });
                    let k = -(span / if mid.is_some() { 8. } else { 4. }).tan();
                    self.link(from, to, k, mid)?;
                }
            }
            (depth == sweep.initial).then_some(())
        }

        fn trace(mut self, cost: f64, output: &mut Rings) -> Option<()> {
            for start in 0..self.next.len() {
                if self.next[start].is_none() {
                    continue;
                }
                let mut ring = Polyline::new_closed();
                let mut j = start;
                loop {
                    let edge = self.next[j].take()?;
                    let [x, y] = self.nodes[j];
                    ring.add(x, y, edge.bulge);
                    if let Some([x, y]) = edge.mid {
                        ring.add(x, y, edge.bulge);
                    }
                    j = edge.to;
                    if j == start {
                        break;
                    }
                }
                let area = stable_area(&ring);
                if !area.is_finite() || area == 0. {
                    return None;
                }
                output.push((ring, area < 0., cost));
            }
            Some(())
        }
    }

    // Equal-radius holes on a Cartesian product of centre coordinates
    // admit a stronger certificate, including simultaneous triple cuts.
    // The nearest centre is found independently on each axis. Once
    // every wall gap and half-spacing is below the radius, the lines of
    // centres are fully covered. The maximum clearance in each remaining
    // cell occurs at a wall or bisector on each axis. No spacing needs
    // to be uniform, and a zero maximum leaves no area.
    struct Site {
        at: Expansion,
        reach: Expansion,
        low: bool,
        high: bool,
    }

    fn sites(mut centers: Vec<Expansion>, walls: &Vector, r: &Expansion) -> Option<Vec<Site>> {
        let delta = |a: &Expansion, b: &Expansion| a.clone().plus(b, -1.);
        centers.sort_by(|a, b| delta(a, b).value().total_cmp(&0.));
        centers.dedup_by(|a, b| delta(a, b).value() == 0.);
        let mut out = Vec::with_capacity(centers.len() + 1);
        for j in 0..=centers.len() {
            let low = j == 0;
            let high = j == centers.len();
            let (at, reach) = if low {
                (walls[0].clone(), delta(&centers[0], &walls[0]))
            } else if high {
                (walls[1].clone(), delta(&walls[1], &centers[j - 1]))
            } else {
                let h = delta(&centers[j], &centers[j - 1]).product(&exact(0.5));
                (centers[j - 1].clone().plus(&h, 1.), h)
            };
            if reach.value() <= 0. || delta(r, &reach).value() <= 0. {
                return None;
            }
            out.push(Site {
                at,
                reach,
                low,
                high,
            });
        }
        Some(out)
    }

    fn cartesian(holes: &[(Front, usize)], bounds: &[Vector; 2]) -> Option<Result<Rings, String>> {
        let ((_, r), _) = holes.first()?;
        if holes
            .iter()
            .any(|((_, s), _)| s.clone().plus(r, -1.).value() != 0.)
        {
            return None;
        }
        let axis = |j: usize| {
            sites(
                holes.iter().map(|((c, _), _)| c[j].clone()).collect(),
                &bounds[j],
                r,
            )
        };
        let (xs, ys) = (axis(0)?, axis(1)?);
        // Input validation excludes coincident disks. Together with
        // this cardinality, that proves every pair of coordinates occurs.
        if (xs.len() - 1) * (ys.len() - 1) != holes.len() {
            return None;
        }
        let rr = r.product(r);
        let mut rings = Vec::new();
        for x in &xs {
            for y in &ys {
                let (u, v) = (&x.reach, &y.reach);
                let (xx, yy) = (u.product(u), v.product(v));
                let power = xx.clone().plus(&yy, 1.).plus(&rr, -1.);
                if power.value() <= 0. {
                    continue;
                }
                // Rationalize u-sqrt(r²-v²) and its vertical counterpart
                // so a tiny positive cap cannot round to an empty one.
                let span = |a: &Expansion, b2: &Expansion| {
                    let t = rr.clone().plus(b2, -1.).refined_sqrt();
                    power.refined_div(&a.clone().plus(&t, 1.))
                };
                let (dx, dy) = (span(u, &yy), span(v, &xx));
                let half = 0.5 * dx.value().hypot(dy.value());
                let radius = r.value();
                let bulge = -half / (radius + ((radius - half) * (radius + half)).sqrt());
                let center = [x.at.value(), y.at.value()];
                let missing = [x.low, y.low, x.high, y.high];
                let mut p = Polyline::new_closed();
                for j in 0..4 {
                    // West, south, east, north. Replace a missing tip
                    // by its wall, two consecutive ones by their corner.
                    let next = missing[(j + 1) % 4];
                    if missing[j] {
                        if next {
                            p.add(center[0], center[1], 0.);
                        }
                        continue;
                    }
                    let (at, offset) = if j % 2 == 0 {
                        (&x.at, &dx)
                    } else {
                        (&y.at, &dy)
                    };
                    let mut point = center;
                    point[j % 2] = at
                        .clone()
                        .plus(offset, if j < 2 { -1. } else { 1. })
                        .value();
                    p.add(point[0], point[1], if next { 0. } else { bulge });
                }
                if p.iter_segments().any(|(a, b)| a.x == b.x && a.y == b.y)
                    || !(stable_area(&p) > 0.)
                {
                    return Some(Err(
                        "World writeback collapsed a positive rectangular pocket".into(),
                    ));
                }
                rings.push((p, false, 0.));
            }
        }
        Some(Ok(rings))
    }

    // External contact contributes no open interval to either angular
    // sweep. Omit it only if the contact has a covered neighbourhood.
    // At a tangent, two opposite normals already cover the axial
    // directions. On each side of that axis a further incident disk
    // makes the cover strict in every direction.
    fn hidden_contact(holes: &[(Front, usize)], i: usize, j: usize) -> bool {
        let ((a, r), _) = &holes[i];
        let ((b, s), _) = &holes[j];
        let v: Vector = std::array::from_fn(|k| b[k].clone().plus(&a[k], -1.));
        let sum = r.clone().plus(s, 1.);
        if Expansion::norm2(&v).plus(&sum.product(&sum), -1.).value() != 0. {
            return false;
        }
        let mut sides = [false; 2];
        for (k, ((c, t), _)) in holes.iter().enumerate() {
            if k == i || k == j {
                continue;
            }
            let w: Vector = std::array::from_fn(|h| {
                c[h].clone()
                    .plus(&a[h], -1.)
                    .product(&sum)
                    .plus(&r.product(&v[h]), -1.)
            });
            let reach = t.product(&sum);
            let power = Expansion::norm2(&w)
                .plus(&reach.product(&reach), -1.)
                .value();
            if power < 0. {
                return true;
            }
            if power == 0. {
                let side = det(&v, &w).value();
                if side != 0. {
                    sides[usize::from(side > 0.)] = true;
                }
            }
        }
        sides == [true, true]
    }

    pub(super) fn inset(
        input: &[Polyline],
        d: f64,
        origin: Point,
        native: bool,
    ) -> Option<Result<Rings, String>> {
        // Count actual fractional bits. A tiny power of two need not
        // exhaust the 233-bit budget for half-coordinate centres.
        let safe = |x: f64| (x * 2.0_f64.powi(232)).fract() == 0.;
        if !safe(d) || input.len() > 64 {
            return None;
        }
        let rect = input.iter().find(|p| p.vertex_count() == 4)?;
        let bounds = rectangle(rect)?;
        if stable_area(rect) <= 0. || !bounds.iter().flatten().copied().all(safe) {
            return None;
        }
        let source = bounds;
        let bounds = source.map(|[lo, hi]| {
            [
                exact(lo).plus(&exact(d), 1.),
                exact(hi).plus(&exact(d), -1.),
            ]
        });
        let mut corners = [[0.; 2]; 4];
        let mut error = [0_f64; 2];
        for (i, (a, b)) in [(0, 0), (1, 0), (1, 1), (0, 1)].into_iter().enumerate() {
            for (axis, end) in [a, b].into_iter().enumerate() {
                let (x, cost) = directed(&bounds[axis][end], [-1., 1.][end], origin[axis])?;
                corners[i][axis] = x;
                error[axis] = error[axis].max(cost);
            }
        }

        let mut holes = Vec::new();
        for p in input {
            if std::ptr::eq(p, rect) {
                continue;
            }
            if !disks::is_disk(p) || p.at(0).bulge != -1. {
                return None;
            }
            let (a, b) = (p.at(0), p.at(1));
            let (a, b) = ([a.x, a.y], [b.x, b.y]);
            if !a.into_iter().chain(b).all(safe) {
                return None;
            }
            let axis = if a[1] == b[1] {
                0
            } else if a[0] == b[0] {
                1
            } else {
                return None;
            };
            let center: Vector =
                std::array::from_fn(|j| exact(0.5 * a[j]).plus(&exact(0.5 * b[j]), 1.));
            let radius =
                exact(0.5 * a[axis].max(b[axis])).plus(&exact(0.5 * a[axis].min(b[axis])), -1.);
            // Check the unshifted axial disk directly. Keep the shared
            // source relation and its exponent guard unchanged.
            if (0..2).any(|j| {
                center[j]
                    .clone()
                    .plus(&radius, -1.)
                    .plus(&exact(source[j][0]), -1.)
                    .value()
                    < 0.
                    || center[j]
                        .clone()
                        .plus(&radius, 1.)
                        .plus(&exact(source[j][1]), -1.)
                        .value()
                        > 0.
                    || center[j].clone().plus(&bounds[j][0], -1.).value() <= 0.
                    || center[j].clone().plus(&bounds[j][1], -1.).value() >= 0.
            }) {
                return None;
            }
            holes.push(((center, radius.plus(&exact(d), 1.)), axis));
        }

        if let Some(result) = cartesian(&holes, &bounds) {
            return Some(result);
        }
        if native {
            return None;
        }
        let mut nodes = corners.to_vec();
        let mut walls: [Sweep; 4] = std::array::from_fn(|_| Sweep::default());
        let mut circles: Vec<_> = holes.iter().map(|_| Sweep::default()).collect();
        for (i, (front, _)) in holes.iter().enumerate() {
            let (c, r) = front;
            for (j, wall) in walls.iter_mut().enumerate() {
                let axis = j % 2;
                let normal = 1 - axis;
                let dir = if j < 2 { 1. } else { -1. };
                let bound = &bounds[normal][usize::from(j == 1 || j == 2)];
                let h = c[normal].clone().plus(bound, -1.);
                let disc = r.product(r).plus(&h.product(&h), -1.);
                if disc.value() < 0. {
                    continue;
                }
                // Leave actual tangencies to the native contact path.
                if disc.value() == 0. {
                    return None;
                }
                let half = disc.refined_sqrt();
                let first = nodes.len();
                for (k, sign) in [-1., 1.].into_iter().enumerate() {
                    let side = dir * sign;
                    let mut point = corners[j];
                    point[axis] = c[axis].clone().plus(&half, side).value();
                    nodes.push(point);
                    // Centre projection is strictly within the wall.
                    // Compare the half-chord with the distance to the
                    // relevant corner before rounding either root.
                    let leg = c[axis]
                        .clone()
                        .plus(&bounds[axis][usize::from(side > 0.)], -1.);
                    let power = leg.product(&leg).plus(&disc, -1.).value();
                    if power == 0. {
                        return None;
                    }
                    if power > 0. {
                        wall.events.push((
                            dir * point[axis],
                            first + k,
                            if k == 0 { 1 } else { -1 },
                        ));
                    } else if k == 0 {
                        wall.initial += 1;
                    }
                }
                let mut outward = [Expansion::default(), Expansion::default()];
                outward[normal] = exact(if axis == 0 { -dir } else { dir });
                let height = Expansion::default().plus(&h, -outward[normal].value());
                circles[i].cover(c, &nodes, first, first + 1, Cap::new(outward, height, r));
            }
            for (j, (other, _)) in holes[..i].iter().enumerate() {
                let pair = match disks::front_chord(front, other) {
                    Some(Some(pair)) => pair,
                    Some(None) => continue,
                    None if hidden_contact(&holes, i, j) => continue,
                    None => return None,
                };
                let left = nodes.len();
                nodes.extend(pair);
                circles[i].cover(c, &nodes, left + 1, left, Cap::disk(front, other));
                circles[j].cover(&other.0, &nodes, left, left + 1, Cap::disk(other, front));
            }
        }
        let mut ids = Nodes((0..nodes.len()).collect());
        for ((front, _), sweep) in holes.iter().zip(&mut circles) {
            sweep.prepare(front, &nodes, &mut ids);
        }
        let resolved = circles.iter().any(|s| s.ordered);
        if resolved {
            for sweep in circles.iter_mut().chain(&mut walls) {
                for (_, id, _) in &mut sweep.events {
                    *id = ids.root(*id);
                }
            }
        }
        let mut graph = Graph {
            next: (0..nodes.len()).map(|_| None).collect(),
            nodes,
        };
        for (side, wall) in walls.iter_mut().enumerate() {
            if graph.wall(side, wall).is_none() {
                return resolved
                    .then(|| Err("World writeback collapsed a rectangular boundary edge".into()));
            }
        }
        let mut output = Vec::new();
        for ((front, axis), sweep) in holes.iter().zip(&mut circles) {
            if sweep.events.is_empty() {
                output.push(whole(front, *axis, origin)?);
            } else if graph.circle(front, sweep).is_none() {
                return resolved
                    .then(|| Err("World writeback collapsed a circular boundary edge".into()));
            }
        }
        if graph.trace(error[0] + error[1], &mut output).is_none() {
            return resolved
                .then(|| Err("Cannot preserve a circular offset face at writeback".into()));
        }
        Some(Ok(output))
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn order_is_independent_of_the_other_endpoint_of_a_chord() {
            // All oriented chords through these twelve integer points on
            // the circle have exact roots. Include negative heights and
            // diameters, and compare every cut with all reference marks.
            let points = [
                [5., 0.],
                [4., 3.],
                [3., 4.],
                [0., 5.],
                [-3., 4.],
                [-4., 3.],
                [-5., 0.],
                [-4., -3.],
                [-3., -4.],
                [0., -5.],
                [3., -4.],
                [4., -3.],
            ];
            let mut caps = Vec::new();
            let mut marks = Vec::new();
            for (i, p) in points.iter().enumerate() {
                for (j, q) in points.iter().enumerate() {
                    if i == j {
                        continue;
                    }
                    let n = [exact(q[1] - p[1]), exact(p[0] - q[0])];
                    let h = dot(&n, &p.map(exact));
                    let cap = Cap::new(n, h, &exact(5.));
                    marks.push(Mark::new(i, caps.len(), -1., &cap));
                    marks.push(Mark::new(j, caps.len(), 1., &cap));
                    caps.push(cap);
                }
            }
            marks.sort_by(|a, b| a.compare(*b, &caps));
            for (i, m) in marks.iter().enumerate() {
                assert_eq!(m.node, i / 22);
                for q in marks.iter().step_by(22) {
                    assert_eq!(m.compare(*q, &caps), m.node.cmp(&q.node));
                }
            }
        }

        #[test]
        fn squared_cut_difference_can_be_smaller_than_a_subnormal() {
            // (1 - t)^2 - (1 - 2t) = t^2, lost by binary64 multiplication.
            let cap = Cap::new([exact(1.), exact(0.)], exact(2_f64.powi(-300)), &exact(1.));
            let t = exact(2_f64.powi(-601));
            let a = exact(1.).plus(&t, -1.);
            assert!(cap.sign(a.clone(), exact(-1.)) > 0.);
            assert!(cap.sign(Expansion::default().plus(&a, -1.), exact(1.)) < 0.);
        }

        #[test]
        fn angular_order_resolves_identically_rounded_projections() {
            let tiny = exact(2_f64.powi(-100));
            let caps = [-1., 0., 1.]
                .map(|s| Cap::new([exact(1.), exact(0.)], exact(3.).plus(&tiny, s), &exact(5.)));
            for side in [-1., 1.] {
                let mut marks = [0, 1, 2].map(|i| Mark::new(i, i, side, &caps[i]));
                marks.sort_by(|a, b| a.compare(*b, &caps));
                let expected = if side < 0. { [0, 1, 2] } else { [2, 1, 0] };
                assert_eq!(marks.map(|m| m.node), expected);
            }
        }
    }
}

// At an internal contact the eroding normal at either source midpoint
// immediately enters the complement through the other support. It does
// not witness an exposed edge. Test the actual midpoint with expansions.
pub(super) fn occluded(input: &[Polyline], a: PlineVertex, b: PlineVertex, distance: f64) -> bool {
    // The same contact occurs on the eroded complement when a
    // clockwise rectangular hole contracts around expanding islands.
    if distance == 0. || input.len() < 2 || !(a.bulge == 0. || a.bulge == distance.signum()) {
        return false;
    }
    let owns = |p: &Polyline| p.iter_segments().any(|(u, v)| u == a && v == b);
    let mut mx = exact(a.x);
    mx.add(b.x);
    mx.add(a.bulge * b.y);
    mx.add(-a.bulge * a.y);
    let mut my = exact(a.y);
    my.add(b.y);
    my.add(a.bulge * a.x);
    my.add(-a.bulge * b.x);
    input.iter().any(|p| {
        let Some(bounds) = rectangle(p) else {
            return false;
        };
        if stable_area(p) * distance.signum() >= 0. || (a.bulge == 0. && !owns(p)) {
            return false;
        }
        if ![&mx, &my].iter().zip(bounds).any(|(m, edges)| {
            edges
                .iter()
                .any(|e| (*m).clone().plus(&exact(2. * e), -1.).value() == 0.)
        }) {
            return false;
        }
        input.iter().any(|q| {
            if q.at(0).bulge != distance.signum()
                || (a.bulge != 0. && !owns(q))
                || inside(p, q) != Some(5)
            {
                return false;
            }
            let (u, v) = (q.at(0), q.at(1));
            let dx = mx.clone().plus(&exact(u.x), -1.).plus(&exact(v.x), -1.);
            let dy = my.clone().plus(&exact(u.y), -1.).plus(&exact(v.y), -1.);
            let diameter2 = Expansion::norm2(&[
                exact(u.x).plus(&exact(v.x), -1.),
                exact(u.y).plus(&exact(v.y), -1.),
            ]);
            Expansion::norm2(&[dx, dy]).plus(&diameter2, -1.).value() == 0.
        })
    })
}
