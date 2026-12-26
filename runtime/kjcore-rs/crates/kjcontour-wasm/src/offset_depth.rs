//! Component-wise offsetting via erosion of either material or its complement.
//! Validated simple alternating rings may have isolated disk contacts.
use super::{
    arrangement_span::inside_with_level, PlineSource, PlineSourceMut, Polyline, MAX_OUTPUT_LOOPS,
    MAX_OUTPUT_VERTICES,
};
type Rings = Vec<(Polyline, bool, f64)>;

pub(super) fn decompose(
    input: &[Polyline],
    distance: f64,
    level: &mut u8,
    mut offset: impl FnMut(&[Polyline], f64, &mut u8) -> Result<Rings, String>,
) -> Result<Option<Rings>, String> {
    // Even a shallow nest can have several independent contracting
    // faces. In particular, triangles and inward-bowing arcs can leave
    // microscopic islands that need their own conditioning scales.
    // Keep a disk family analytic even beside unrelated polygons.
    // A generic clipping pass can turn a semicircle into a nearly
    // semicircular arc and invalidate a later exact point contact.
    let disks = input.iter().filter(|p| super::disks::is_disk(p)).count();
    let mixed = disks > 0 && disks < input.len();
    let isolate = mixed || input.iter().any(|ring| {
        (super::offset_guard::polygon_face(ring)
            || super::offset_guard::capsule_face(ring)
            // Two minor arcs often remain after a rounded disk
            // inset. Their last positive lens has its own inradius.
            || super::offset_guard::minor_lens(ring)
            // A straight back can support several outward circular
            // segments. They may become separate faces in one step.
            || (ring.iter_vertexes().any(|v| v.bulge == 0.)
                && ring.iter_vertexes().any(|v| v.bulge * distance < 0.))
            // Isolate circular chains before contracting individual holes.
            || (distance > 0. && (4..=128).contains(&ring.vertex_count())
                && ring.vertex_count() % 2 == 0
                && ring.iter_vertexes().all(|v| v.bulge < 0.))
            // A chamfer can disappear on the previous step. Its remaining
            // oblique rectangle still shrinks independently of the shell.
            || (distance > 0. && ring.iter_segments().any(|(a,b)| a.bulge == 0. && a.x != b.x && a.y != b.y))
            || ring.iter_vertexes().any(|v| v.bulge * distance > 0.))
            && (super::offset_guard::source_area(ring) > 0.) == (distance < 0.)
    });
    if input.len() < 2 || (input.len() == 2 && !isolate) {
        return Ok(None);
    }
    // Isolate contracting faces even in a shallow nest at disk contact.
    // A vertex on the opposite circle is not a containment witness.
    let mut parents = vec![Vec::new(); input.len()];
    let mut contact = false;
    for (i, a) in input.iter().enumerate() {
        let p = a.at(0);
        for (j, b) in input.iter().enumerate() {
            if i == j {
                continue;
            }
            let inside = if let Some(relation) = super::region_relation(a, b, input.len(), level) {
                contact |= matches!(relation, 2 | -5 | 5);
                matches!(relation, -4 | -5)
            } else {
                inside_with_level([p.x, p.y], b, level)?
            };
            if inside {
                parents[i].push(j);
            }
        }
    }
    if !isolate && !contact && parents.iter().all(|p| p.len() <= 1) {
        return Ok(None);
    }
    let mut children = vec![Vec::new(); input.len()];
    let mut roots = Vec::new();
    for (i, chain) in parents.iter().enumerate() {
        if (super::offset_guard::source_area(&input[i]) > 0.) != (chain.len() % 2 == 0) {
            return Err("Offset cannot preserve the input nesting hierarchy".into());
        }
        if let Some(&j) = chain.iter().max_by_key(|&&j| parents[j].len()) {
            if parents[j].len() + 1 != chain.len() || !parents[j].iter().all(|k| chain.contains(k))
            {
                return Err("Offset cannot preserve a unique containment chain".into());
            }
            children[j].push(i);
        } else {
            roots.push(input[i].clone());
        }
    }

    // Every erosion disk is connected. It lies in one connected face of
    // the source, so distinct faces can never exchange boundary pieces.
    // For dilation erode the complement, including its unbounded face.
    let complement = distance > 0.;
    let mut output = if complement {
        offset(&roots, distance, level)?
    } else {
        Vec::new()
    };
    for (i, kids) in children.iter().enumerate() {
        if (parents[i].len() % 2 == 1) != complement {
            continue;
        }
        let face: Vec<_> = std::iter::once(i)
            .chain(kids.iter().copied())
            .map(|j| {
                let mut p = input[j].clone();
                if complement {
                    p.invert_direction_mut();
                }
                p
            })
            .collect();
        let mut pieces = offset(&face, -distance.abs(), level)?;
        if complement {
            for (p, hole, _) in &mut pieces {
                p.invert_direction_mut();
                *hole = !*hole;
            }
        }
        output.extend(pieces);
        if output.len() > MAX_OUTPUT_LOOPS
            || output.iter().map(|r| r.0.vertex_count()).sum::<usize>() > MAX_OUTPUT_VERTICES
        {
            return Err("Offset result exceeds contour or vertex limits".into());
        }
    }
    Ok(Some(output))
}
// Project a candidate onto its varying coordinate. A candidate can consist
// of one long segment and multiple shorter reversals in several rings.
struct Carrier {
    vertical: bool,
    fixed: f64,
    lo: f64,
    hi: f64,
}

impl Carrier {
    fn project(&self, p: super::PlineVertex) -> (f64, f64) {
        if self.vertical {
            (p.x, p.y)
        } else {
            (p.y, p.x)
        }
    }

    fn certify(
        &self,
        input: &[Polyline],
        distance: f64,
        level: &mut u8,
        budget: &mut usize,
    ) -> Result<bool, String> {
        let mut strips = Vec::new();
        let mut cuts = vec![self.lo, self.hi];
        let d = distance.abs();
        let t = self.fixed;
        let mut directions = 0;
        for (a, b) in input.iter().flat_map(|p| p.iter_segments()) {
            *budget = budget
                .checked_sub(1)
                .ok_or("Offset result exceeds seam probe budget")?;
            if a.bulge != 0. {
                continue;
            }
            let ((x, u), (y, v)) = (self.project(a), self.project(b));
            let (lo, hi, mask) = if x == y {
                // Parallel boundary, exactly displaced onto this support.
                let delta = distance * (v - u).signum() * (if self.vertical { 1. } else { -1. });
                let ([q, _], [err, _]) = super::checked_translation(x, 0., delta, 0.);
                if q != t {
                    continue;
                }
                if err != 0. {
                    return Ok(false);
                }
                (u.min(v), u.max(v), if u < v { 1 } else { 2 })
            } else if u == v && x.min(y) < t && t < x.max(y) {
                // Inside this open interval every point is strictly closer
                // than d to a transverse edge, so none can be exposed.
                let ([lo, hi], err) = super::checked_translation(u, u, -d, d);
                if err != [0., 0.] {
                    continue;
                }
                (lo, hi, 4)
            } else {
                continue;
            };
            let (lo, hi) = (lo.max(self.lo), hi.min(self.hi));
            if lo >= hi {
                continue;
            }
            directions |= mask;
            strips.push((lo, hi, mask));
            cuts.extend([lo, hi]);
        }
        if directions & 3 != 3 {
            return Ok(false);
        }
        cuts.sort_unstable_by(f64::total_cmp);
        cuts.dedup();
        for pair in cuts.windows(2) {
            let (lo, hi) = (pair[0], pair[1]);
            *budget = budget
                .checked_sub(strips.len())
                .ok_or("Offset result exceeds seam probe budget")?;
            let mut mask = 0;
            for &(a, b, m) in &strips {
                if a <= lo && b >= hi {
                    mask |= m;
                }
            }
            if mask >= 3 {
                continue;
            }
            // Any remaining gap must already be wholly inside the growing
            // region or outside the eroding one. Certify no source edge
            // meets its box, then a single point establishes the entire gap.
            if mask != 0 {
                return Ok(false);
            }
            let y = lo + (hi - lo) * 0.5;
            let mut parity = false;
            for p in input {
                *budget = budget
                    .checked_sub(p.vertex_count() * 2)
                    .ok_or("Offset result exceeds seam probe budget")?;
                for (a, b) in p.iter_segments() {
                    let ((x, u), (z, v)) = (self.project(a), self.project(b));
                    let span = ((z - x).abs().next_up() + (v - u).abs().next_up()).next_up();
                    let pad = (span * (a.bulge.abs() * 0.5)).next_up();
                    if (x.min(z) - pad).next_down() <= t
                        && (x.max(z) + pad).next_up() >= t
                        && (u.min(v) - pad).next_down() <= hi
                        && (u.max(v) + pad).next_up() >= lo
                    {
                        return Ok(false);
                    }
                }
                let point = if self.vertical { [t, y] } else { [y, t] };
                parity ^= inside_with_level(point, p, level)?;
            }
            if parity != (distance > 0.) {
                return Ok(false);
            }
        }
        Ok(true)
    }
}

// Exact cancellation preserves winding. Require zero signed coverage on
// every interval of a connected carrier and an independent source witness.
pub(super) fn remove_seams(
    input: &[Polyline],
    distance: f64,
    output: &mut Rings,
    level: &mut u8,
) -> Result<(), String> {
    use super::{stable_area, PlineVertex};
    use std::collections::HashMap;
    if output.len() > MAX_OUTPUT_LOOPS
        || output.iter().map(|r| r.0.vertex_count()).sum::<usize>() > MAX_OUTPUT_VERTICES
    {
        return Err("Offset result exceeds contour or vertex limits".into());
    }
    let bits = |x: f64| if x == 0. { 0 } else { x.to_bits() };
    let key = |p: PlineVertex| (bits(p.x), bits(p.y));
    let all: Vec<_> = output
        .iter()
        .flat_map(|(p, _, _)| p.iter_segments())
        .collect();
    let mut lines = HashMap::new();
    for (i, &(a, b)) in all.iter().enumerate() {
        if a.bulge != 0. {
            continue;
        }
        let (vertical, x, u, v) = if a.x == b.x {
            (true, a.x, a.y, b.y)
        } else if a.y == b.y {
            (false, a.y, a.x, b.x)
        } else {
            continue;
        };
        if u == v {
            return Err("Degenerate offset result segment".into());
        }
        lines
            .entry((vertical, bits(x)))
            .or_insert_with(Vec::new)
            .push((u.min(v), u.max(v), i));
    }
    let mut removed = vec![false; all.len()];
    let mut any = false;
    let mut budget = 1_000_000;
    for ((vertical, fixed), mut segments) in lines {
        if segments.len() < 2 {
            continue;
        }
        segments.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
        let mut start = 0;
        while start < segments.len() {
            let mut hi = segments[start].1;
            let mut end = start + 1;
            while end < segments.len() && segments[end].0 < hi {
                hi = hi.max(segments[end].1);
                end += 1;
            }
            let span = &segments[start..end];
            start = end;
            if span.len() < 2 {
                continue;
            }
            let mut balance = HashMap::new();
            for &(_, _, i) in span {
                let (a, b) = all[i];
                *balance.entry(key(a)).or_insert(0i32) += 1;
                *balance.entry(key(b)).or_insert(0i32) -= 1;
            }
            if !balance.values().all(|&v| v == 0) {
                continue;
            }
            let carrier = Carrier {
                vertical,
                fixed: f64::from_bits(fixed),
                lo: span[0].0,
                hi,
            };
            if !carrier.certify(input, distance, level, &mut budget)? {
                continue;
            }
            for &(_, _, i) in span {
                removed[i] = true;
            }
            any = true;
        }
    }
    if !any {
        return Ok(());
    }
    let mut next = HashMap::new();
    for (i, &(a, _)) in all.iter().enumerate() {
        if !removed[i] && next.insert(key(a), i).is_some() {
            return Ok(()); // Multiple possible cycles, leave it to existing guards.
        }
    }
    let mut rebuilt = Vec::new();
    let error = output.iter().map(|r| r.2).fold(0., f64::max);
    for (i, &(a, _)) in all.iter().enumerate() {
        if removed[i] {
            continue;
        }
        let mut p = Polyline::new_closed();
        let mut j = i;
        loop {
            let (u, v) = all[j];
            if removed[j] {
                return Err("Offset result repeats a directed edge".into());
            }
            p.add(u.x, u.y, u.bulge);
            removed[j] = true;
            if key(v) == key(a) {
                break;
            }
            j = *next.get(&key(v)).ok_or("Offset result has an open seam")?;
        }
        let area = stable_area(&p);
        if !area.is_finite() || area == 0. {
            return Err("Offset result has a degenerate seam loop".into());
        }
        rebuilt.push((p, area < 0., error));
    }
    *output = rebuilt;
    Ok(())
}

// A proper rotation about a source vertex. This is a change of coordinates
// only. We must represent every operation on input and output coordinates
// exactly, or retain the ordinary offset path. Distances and bulges are
// invariant, so this step consumes zero of the translation budget.
struct Frame {
    anchor: [f64; 2],
    u: f64,
    v: f64,
    length: f64,
}

fn exact_sum(a: f64, b: f64) -> Option<f64> {
    let ([s, _], [err, _]) = super::checked_translation(a, 0., b, 0.);
    (s.is_finite() && err == 0.).then_some(s)
}

fn exact_product(a: f64, b: f64) -> Option<f64> {
    // With nonzero operands between 2^-100 and 2^100, every exact
    // product bit is between 2^-304 and 2^200. The fused residual
    // cannot round to zero unless the multiplication was exact.
    let bounded = |x: f64| x == 0. || (2_f64.powi(-100)..=2_f64.powi(100)).contains(&x.abs());
    if !bounded(a) || !bounded(b) {
        return None;
    }
    let p = a * b;
    (a.mul_add(b, -p) == 0.).then_some(p)
}

impl Frame {
    fn new(p: &Polyline) -> Option<Self> {
        let (a, b) = (p.at(0), p.at(1));
        let u = exact_sum(b.x, -a.x)?;
        let v = exact_sum(b.y, -a.y)?;
        let length = u.hypot(v);
        let square = exact_sum(exact_product(u, u)?, exact_product(v, v)?)?;
        if length <= 0. || exact_product(length, length)? != square {
            return None;
        }
        Some(Self {
            anchor: [a.x, a.y],
            u,
            v,
            length,
        })
    }
    fn rotate(&self, x: f64, y: f64, v: f64) -> Option<[f64; 2]> {
        let component = |a, b| {
            let n = exact_sum(exact_product(a, self.u)?, exact_product(b, v)?)?;
            let q = n / self.length;
            (exact_product(q, self.length)? == n).then_some(q)
        };
        Some([component(x, y)?, component(y, -x)?])
    }
    fn convert(&self, ring: &mut Polyline, inverse: bool) -> Option<()> {
        let [ox, oy] = self.anchor;
        for i in 0..ring.vertex_count() {
            let a = ring.at(i);
            let [x, y] = if inverse {
                let [x, y] = self.rotate(a.x, a.y, -self.v)?;
                [exact_sum(x, ox)?, exact_sum(y, oy)?]
            } else {
                self.rotate(exact_sum(a.x, -ox)?, exact_sum(a.y, -oy)?, self.v)?
            };
            ring.set(i, x, y, a.bulge);
        }
        Some(())
    }
}

mod grid;

// Conservative construction strictly before contact. For separated
// rectangles, offsets act independently up to the first support collision.
fn before_contact(
    input: &[Polyline],
    origin: [f64; 2],
    local: &[Polyline],
    distance: f64,
    eps: f64,
    f: &Frame,
) -> Option<Rings> {
    let h = distance.abs().next_up();
    let mut boxes = Vec::new();
    for p in local {
        if p.vertex_count() != 4 {
            return None;
        }
        let bounds = |vertical: bool| {
            let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
            for a in p.iter_vertexes() {
                let x = if vertical { a.x } else { a.y };
                lo = lo.min(x);
                hi = hi.max(x);
            }
            (lo, hi)
        };
        let (x, y) = (bounds(true), bounds(false));
        for xx in [x.0, x.1] {
            for yy in [y.0, y.1] {
                if !p.iter_vertexes().any(|a| a.x == xx && a.y == yy) {
                    return None;
                }
            }
        }
        // Four axis-aligned sides of an already simple ring form a box.
        // Exclude the separate event of a ring itself vanishing.
        if exact_sum(x.1, -x.0)? <= 2. * h || exact_sum(y.1, -y.0)? <= 2. * h {
            return None;
        }
        boxes.push([x, y]);
    }
    let clear = |a: f64, b: f64| exact_sum(a, -b).is_some_and(|d| d >= 2. * h);
    for (i, a) in boxes.iter().enumerate() {
        for b in &boxes[..i] {
            let apart = |j: usize| clear(a[j].0, b[j].1) || clear(b[j].0, a[j].1);
            let nested = |s: &[(f64, f64); 2], t: &[(f64, f64); 2]| {
                (0..2).all(|j| clear(s[j].0, t[j].0) && clear(t[j].1, s[j].1))
            };
            if !apart(0) && !apart(1) && !nested(a, b) && !nested(b, a) {
                return None;
            }
        }
    }
    // Rotate an unrounded displacement just once. Each candidate below is
    // an exact common multiple of both axes. No per-vertex snapping.
    let [u, v] = f.rotate(h, 0., -f.v)?;
    let build = |scale: f64, charge: f64| -> Option<Rings> {
        let ux = exact_product(u, scale)?;
        let uy = exact_product(v, scale)?;
        let mut output = Vec::with_capacity(input.len());
        for (src, p) in input.iter().zip(local) {
            let hole = super::stable_area(p) < 0.;
            let grows = hole == (distance < 0.);
            let normal = |i: usize| {
                let a = p.at(i % 4);
                let b = p.at((i + 1) % 4);
                let sign = |x: f64| {
                    if x == 0. {
                        0.
                    } else {
                        x.signum() * distance.signum()
                    }
                };
                (sign(b.y - a.y), sign(a.x - b.x))
            };
            let mut q = Polyline::new_closed();
            for i in 0..4 {
                let a = src.at(i);
                let mut push = |x: f64, y: f64, k: f64| -> Option<()> {
                    let dx = exact_sum(ux * x, -uy * y)?;
                    let dy = exact_sum(uy * x, ux * y)?;
                    q.add(exact_sum(a.x, dx)?, exact_sum(a.y, dy)?, k);
                    Some(())
                };
                let (x, y) = normal(i + 3);
                let (r, s) = normal(i);
                if grows {
                    push(
                        x,
                        y,
                        if hole {
                            -0.41421356237309503
                        } else {
                            0.41421356237309503
                        },
                    )?;
                    push(r, s, 0.)?;
                } else {
                    push(x + r, y + s, 0.)?;
                }
            }
            output.push((q, hole, charge));
        }
        Some(output)
    };
    // A sharp corner moves at most sqrt(2) times the radial displacement.
    // A quarter arc's sagitta is chord * bulge / 2. Reserve an additional
    // 8 epsilon times h for binary64 tan(pi/8). The directed gap exceeds
    // this even at our smallest contraction (16 epsilon times h per side).
    for k in (24..=48).rev() {
        let drop = h * 2_f64.powi(-k);
        let charge = (2. * drop + 8. * f64::EPSILON * h).next_up();
        if charge > eps {
            break;
        }
        if let Some(result) = build(1. - 2_f64.powi(-k), charge) {
            if result.iter().any(|(p, _, _)| {
                p.iter_vertexes().any(|a| {
                    exact_sum(a.x, origin[0]).is_none() || exact_sum(a.y, origin[1]).is_none()
                })
            }) {
                if let Some(grid) = build(1., 0.)
                    .and_then(|base| grid::grid_fillets(input, base, origin, distance, eps, u, v))
                {
                    return Some(grid);
                }
            }
            return Some(result);
        }
    }
    None
}

// Limit the alternate frame to orthogonal line work with exactly shared
// offset supports. A near miss cannot qualify through coordinate rounding.
pub(super) fn reframe(
    input: &[Polyline],
    distance: f64,
    level: &mut u8,
    eps: f64,
    origin: [f64; 2],
    compute: impl FnOnce(&[Polyline], f64, f64, &mut u8) -> Result<Rings, String>,
) -> Option<Result<Rings, String>> {
    let f = Frame::new(input.first()?)?;
    let mut local = input.to_vec();
    let mut supports = Vec::new();
    for (id, p) in local.iter_mut().enumerate() {
        f.convert(p, false)?;
        for (a, b) in p.iter_segments() {
            let vertical = a.x == b.x;
            if a.bulge != 0. || (!vertical && a.y != b.y) {
                return None;
            }
            let (fixed, s, t) = if vertical {
                (a.x, a.y, b.y)
            } else {
                (a.y, -a.x, -b.x)
            };
            let sign = (t - s).signum();
            supports.push((vertical, fixed, sign, s.min(t), s.max(t), id));
        }
    }
    // Opposite parallel edges meet at half their exact separation.
    // A change of one representable distance near that threshold can
    // invalidate the upstream slice endpoint, even in debug builds.
    // Refuse only a certified neighbouring distance with overlapping
    // projections on different boundaries, never snap to the join.
    supports.sort_unstable_by(|a, b| a.0.cmp(&b.0).then(a.1.total_cmp(&b.1)));
    let mut common = false;
    let mut budget = 1_000_000usize;
    for (i, &(v, x, sign, a, b, id)) in supports.iter().enumerate() {
        if sign * distance <= 0. {
            continue;
        }
        for &(w, y, next, c, d, other) in &supports[i + 1..] {
            if w != v || y - x > 2. * distance.abs().next_up() {
                break;
            }
            budget = budget.checked_sub(1)?;
            if sign == next || a.max(c) >= b.min(d) {
                continue;
            }
            let Some(gap) = exact_sum(y, -x) else {
                continue;
            };
            let half = gap * 0.5;
            if half == distance.abs() {
                common = true;
            } else if id != other
                && (half == distance.abs().next_up() || half == distance.abs().next_down())
            {
                if half < distance.abs() {
                    if let Some(out) = after_contact(&local, distance, eps, &f, origin) {
                        *level = 4;
                        return Some(Ok(out));
                    }
                } else if let Some(out) = before_contact(input, origin, &local, distance, eps, &f) {
                    *level = 4;
                    return Some(Ok(out));
                }
                return Some(Err(
                    "Offset cannot preserve distinct parallel supports at critical distance".into(),
                ));
            }
        }
    }
    if !common {
        return None;
    }
    *level = (*level).max(3);
    // A common exact unit also avoids normalization error on straight
    // offsets. Every division must be reversible by an exact product.
    // Never widen the original tolerance when changing units.
    let step = distance.abs();
    let can_scale = step > 1.
        && local.iter().all(|r| {
            r.iter_vertexes().all(|v| {
                [v.x, v.y]
                    .into_iter()
                    .all(|x| exact_product(x / step, step) == Some(x))
            })
        });
    if !can_scale && (f.u == 0. || f.v == 0.) {
        return None;
    }
    let unit = if can_scale { step } else { 1. };
    if can_scale {
        for p in &mut local {
            for i in 0..p.vertex_count() {
                let a = p.at(i);
                p.set(i, a.x / unit, a.y / unit, 0.);
            }
        }
    }
    let tolerance = if can_scale {
        (eps / unit).next_down()
    } else {
        eps
    };
    let mut out = compute(&local, distance / unit, tolerance, level).ok()?;
    for (p, _, cost) in &mut out {
        // A quarter-turn joining orthogonal offset lines has two equal
        // chord components of exactly one offset radius. The binary64
        // just above tan(pi/8) can cross a returning line near the tip.
        // Choose the inward rounding before the exact rigid transform,
        // as in before_contact. Leave every non-quadrant arc alone.
        let radius = (distance / unit).abs();
        for i in 0..p.vertex_count() {
            let a = p.at(i);
            let b = p.at((i + 1) % p.vertex_count());
            if a.bulge.abs() == 0.4142135623730951
                && exact_sum(a.x, -b.x).map(f64::abs) == Some(radius)
                && exact_sum(a.y, -b.y).map(f64::abs) == Some(radius)
            {
                p.set(i, a.x, a.y, 0.41421356237309503_f64.copysign(a.bulge));
            }
        }
        if can_scale {
            for i in 0..p.vertex_count() {
                let a = p.at(i);
                p.set(
                    i,
                    exact_product(a.x, unit)?,
                    exact_product(a.y, unit)?,
                    a.bulge,
                );
            }
            *cost = exact_product(*cost, unit)?;
        }
        f.convert(p, true)?;
    }
    Some(Ok(out))
}
// Once a rectangular band splits, recover the remaining corners by
// intersecting each inset side with the round offset of the inner box.
// Compute the transverse displacement from w*(2r-w), avoiding subtraction
// of two squared lengths near tangency. No change to the requested distance.
fn after_contact(
    local: &[Polyline],
    distance: f64,
    eps: f64,
    f: &Frame,
    origin: [f64; 2],
) -> Option<Rings> {
    type Pt = [f64; 2];
    const NORMAL: [Pt; 4] = [[0., -1.], [1., 0.], [0., 1.], [-1., 0.]];
    let r = distance.abs();
    let mut boxes = Vec::new();
    let mut scale = r;
    for p in local {
        if p.vertex_count() != 4 {
            return None;
        }
        let mut lo = [f64::INFINITY; 2];
        let mut hi = [f64::NEG_INFINITY; 2];
        for a in p.iter_vertexes() {
            lo = [lo[0].min(a.x), lo[1].min(a.y)];
            hi = [hi[0].max(a.x), hi[1].max(a.y)];
            scale = scale.max(a.x.abs()).max(a.y.abs());
        }
        let corners = [lo, [hi[0], lo[1]], hi, [lo[0], hi[1]]];
        if corners
            .iter()
            .any(|&c| !p.iter_vertexes().any(|a| [a.x, a.y] == c))
        {
            return None;
        }
        boxes.push((corners, super::stable_area(p) < 0.));
    }
    boxes.sort_by(|a, b| a.0[0][0].total_cmp(&b.0[0][0]));
    for (i, (c, hole)) in boxes.iter().enumerate() {
        if *hole != (i % 2 == 1) {
            return None;
        }
        for axis in 0..2 {
            if c[2][axis] - c[0][axis] <= 2.5 * r {
                return None;
            }
            if i > 0 {
                let prev = &boxes[i - 1].0;
                if !(prev[0][axis] < c[0][axis] && c[2][axis] < prev[2][axis]) {
                    return None;
                }
            }
        }
    }
    let cost =
        (512. * f64::EPSILON * scale.max(f.anchor[0].abs()).max(f.anchor[1].abs())).next_up();
    if cost > eps / 4. || cost > r * 1e-8 {
        return None;
    }
    let mut out = Vec::new();
    let mut emit = |verts: Vec<(Pt, f64)>, hole: bool| {
        let mut p = Polyline::new_closed();
        for ([x, y], k) in verts {
            let a = (x * f.u - y * f.v) / f.length + f.anchor[0];
            let b = (y * f.u + x * f.v) / f.length + f.anchor[1];
            p.add(a, b, k);
        }
        if hole {
            p.invert_direction_mut();
        }
        out.push((p, hole, cost));
    };
    let shift = |p: Pt, i: usize, d: f64| [p[0] + NORMAL[i][0] * d, p[1] + NORMAL[i][1] * d];
    let inset = |c: [Pt; 4]| {
        std::array::from_fn::<Pt, 4, _>(|i| shift(shift(c[i], (i + 3) % 4, -r), i, -r))
    };
    let growth = distance > 0.;
    if growth {
        let mut shell = Vec::new();
        for (i, p) in boxes[0].0.into_iter().enumerate() {
            shell.push((shift(p, (i + 3) % 4, r), std::f64::consts::SQRT_2 - 1.));
            shell.push((shift(p, i, r), 0.));
        }
        emit(shell, false);
    }
    let mut index = usize::from(growth);
    let mut changed = false;
    while index < boxes.len() {
        let outer = boxes[index].0;
        let sharp = inset(outer);
        index += 1;
        if index == boxes.len() {
            emit(sharp.into_iter().map(|p| (p, 0.)).collect(), growth);
            break;
        }
        let inner = boxes[index].0;
        index += 1;
        let mut widths = [0.; 4];
        let mut closed = [false; 4];
        for i in 0..4 {
            let axis = (i + 1) % 2;
            let w = exact_sum(outer[i][axis], -inner[i][axis])?.abs();
            // Keep both limiting angles well conditioned. The inset corner
            // lies strictly outside the cutter even when both strips close.
            if w < 1.9 * r {
                return None;
            }
            widths[i] = w;
            closed[i] = w <= 2. * r;
            changed |= w < 2. * r;
        }
        if !closed.iter().any(|v| *v) {
            return None;
        }
        let contact = |i: usize, side: usize, other: usize| {
            let w = widths[side];
            let transverse = (w * (2. * r - w).max(0.)).sqrt();
            let along = (w - r).min(r);
            shift(shift(inner[i], side, along), other, transverse)
        };
        for start in 0..4 {
            if !closed[(start + 3) % 4] {
                continue;
            }
            let mut path = Vec::new();
            let mut end = start;
            loop {
                path.push((sharp[end % 4], 0.));
                if closed[end % 4] {
                    break;
                }
                end += 1;
            }
            for k in (start..=end).rev() {
                let i = k % 4;
                let prev = (i + 3) % 4;
                let a = contact(i, i, prev);
                let b = contact(i, prev, i);
                let [x, y] = [a[0] - inner[i][0], a[1] - inner[i][1]];
                let [u, v] = [b[0] - inner[i][0], b[1] - inner[i][1]];
                let angle = (x * v - y * u).atan2(x * u + y * v);
                if !(angle < 0. && angle > -2.) {
                    return None;
                }
                path.push((a, (angle * 0.25).tan()));
                path.push((b, 0.));
            }
            emit(path, growth);
        }
    }
    for (p, _, used) in &mut out {
        *used = (*used + compensate_projection(p, origin, eps - *used)?).next_up();
    }
    changed.then_some(out)
}

// Keep the independently integrated local ring area when projecting a
// separated corner into a distant frame. For a fixed chord the signed
// circular segment area increases strictly with its bulge. Bound the
// displacement for every arc parameter, then re-run all distance guards.
// In the rational parameterization the derivative norm w.r.t. bulge k is
// |chord| 2t(1-t)/(1+k²(2t-1)²), at most half the chord length.
fn compensate_projection(p: &mut Polyline, origin: [f64; 2], eps: f64) -> Option<f64> {
    let target = super::stable_area(p);
    let mut world = p.clone();
    let error = super::translate(&mut world, origin[0], origin[1]);
    if error == 0. || super::stable_area(&world) == target {
        return Some(0.);
    }
    let mut best = None;
    for (i, (a, b)) in world.iter_segments().enumerate() {
        if !(0.2..0.6).contains(&a.bulge.abs()) {
            continue;
        }
        let chord = ((a.x - b.x).abs().next_up() + (a.y - b.y).abs().next_up()).next_up();
        if best.is_none_or(|(_, len)| chord > len) {
            best = Some((i, chord));
        }
    }
    let Some((i, chord)) = best else {
        return Some(0.);
    };
    let a = world.at(i);
    let radius = (eps / chord).min(0.01);
    let (mut lo, mut hi) = (a.bulge - radius, a.bulge + radius);
    let mut k = a.bulge;
    let mut residual = (super::stable_area(&world) - target).abs();
    for _ in 0..48 {
        let m = (lo + hi) * 0.5;
        if m == lo || m == hi {
            break;
        }
        world.set(i, a.x, a.y, m);
        let delta = super::stable_area(&world) - target;
        if delta.abs() < residual {
            residual = delta.abs();
            k = m;
        }
        if delta < 0. {
            lo = m;
        } else {
            hi = m;
        }
    }
    let charge = (0.5 * chord * (k - a.bulge).abs()).next_up();
    if (charge + error).next_up() > eps {
        return None;
    }
    let v = p.at(i);
    p.set(i, v.x, v.y, k);
    Some(charge)
}

#[cfg(test)]
mod tests {
    use crate::{run_geometry, Request, ResultGeometry};

    type Ring = Vec<[f64; 3]>;
    fn offset(contours: Vec<Ring>, d: f64) -> Result<ResultGeometry, String> {
        run_geometry(Request {
            operation: "offset".into(),
            distance: Some(d),
            tolerance: 1e-7,
            contours,
        })
    }
    fn circle(r: f64, sign: f64) -> Ring {
        vec![[-r, 0., sign], [r, 0., sign]]
    }
    fn square(r: f64, hole: bool) -> Ring {
        let mut p = vec![[-r, -r, 0.], [r, -r, 0.], [r, r, 0.], [-r, r, 0.]];
        if hole {
            p.reverse();
        }
        p
    }

    fn angled(rects: &[[f64; 4]], u: f64, v: f64, o: f64) -> Vec<Ring> {
        rects
            .iter()
            .enumerate()
            .map(|(i, &[x, y, a, b])| {
                let mut row = vec![[x, y], [a, y], [a, b], [x, b]];
                if i % 2 == 1 {
                    row.reverse();
                }
                row.into_iter()
                    .map(|[r, s]| [o + u * r - v * s, -o + v * r + u * s, 0.])
                    .collect()
            })
            .collect()
    }

    #[test]
    fn exact_non_axial_contacts_and_off_center_frames() {
        let concentric = [[-6., -6., 6., 6.], [-4., -4., 4., 4.], [-2., -2., 2., 2.]];
        let eccentric = [[-8., -6., 8., 6.], [-6., -4., 5., 4.], [-2., -2., 1., 1.]];
        for (u, v, d) in [
            (3., 4., 5.),
            (-4., 3., 5.),
            (5., -12., 13.),
            (-8., -15., 17.),
            (20., 21., 29.),
            (7., 24., 25.),
        ] {
            for origin in [0., 99_000_000.] {
                for (shape, n, a) in [(&concentric, 5, 8.), (&eccentric, 4, 15.)] {
                    let result = offset(angled(shape, u, v, origin), -d).unwrap();
                    assert_eq!(result.contours.len(), n);
                    assert!(result.contours.iter().all(|p| !p.hole));
                    assert!((result.area - (a - std::f64::consts::PI) * d * d).abs() < 1e-9);
                    assert_eq!(result.validation.unwrap().max_translation_error, 0.);
                }
            }
        }
    }

    #[test]
    fn deep_grid_contacts_keep_filled_area_and_sharp_corner_turns() {
        for origin in [77_000_000., 99_000_000.] {
            for (n, sign, extra) in [
                (6, -1., 0.),
                (6, -1., 1.),
                (7, -1., 0.),
                (7, -1., 1.),
                (7, 1., 1.),
            ] {
                let d = sign * 5_f64.next_down();
                let mut target = 0.;
                let rects: Vec<_> = (0..n)
                    .map(|i| {
                        let r = 2. * (n - i) as f64;
                        let (w, h) = (5. * (2. * r + extra), 10. * r);
                        let winding = if i % 2 == 0 { 1. } else { -1. };
                        let s = winding * d;
                        let c = if s > 0. { std::f64::consts::PI } else { 4. };
                        target += winding * (w * h + 2. * s * (w + h) + c * s * s);
                        [-r, -r, r + extra, r]
                    })
                    .collect();
                let mut input = angled(&rects, 5., 0., origin);
                for (j, p) in input.iter_mut().enumerate() {
                    p.rotate_left(j % 4);
                }
                input.rotate_left(2);
                let result = offset(input, d).unwrap();
                assert_eq!(result.contours.len(), n);
                assert_eq!(result.contours.iter().filter(|c| c.hole).count(), n / 2);
                assert!((result.area - target).abs() < 1e-7);
                assert!(result.validation.unwrap().max_translation_error < 1e-7);
                for p in result.contours.iter().filter(|p| p.vertices.len() == 12) {
                    let v = &p.vertices;
                    for j in 0..12 {
                        let (a, b, c) = (v[j], v[(j + 1) % 12], v[(j + 2) % 12]);
                        let turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
                        assert!(if p.hole { turn < 0. } else { turn > 0. });
                    }
                }
            }
        }
    }

    #[test]
    fn asymmetric_contacts_keep_the_parallel_body_area() {
        for (u, v, d, boxes) in [
            (
                4.,
                -3.,
                -5_f64.next_down(),
                vec![
                    [-6., -9., 15., 30.],
                    [-4., -7., 11., 28.],
                    [-2., -3., 8., 22.],
                    [0., 0., 6., 17.],
                ],
            ),
            (
                5.,
                0.,
                5_f64.next_down(),
                vec![
                    [-8., -12., 18., 37.],
                    [-6., -9., 15., 34.],
                    [-4., -7., 13., 32.],
                    [-2., -3., 8., 26.],
                    [0., 0., 4., 21.],
                ],
            ),
        ] {
            let mut target = 0.;
            for (i, &[x, y, a, b]) in boxes.iter().enumerate() {
                let s = if i % 2 == 0 { 1. } else { -1. };
                let (w, h, r) = ((a - x) * 5., (b - y) * 5., s * d);
                let c = if r > 0. { std::f64::consts::PI } else { 4. };
                target += s * (w * h + 2. * r * (w + h) + c * r * r);
            }
            let mut input = angled(&boxes, u, v, 181_000_000.);
            for (i, r) in input.iter_mut().enumerate() {
                r.rotate_left((i + 1) % 4);
            }
            input.reverse();
            let out = offset(input, d).unwrap();
            assert_eq!(out.contours.len(), boxes.len());
            assert_eq!(
                out.contours.iter().filter(|r| r.hole).count(),
                boxes.len() / 2
            );
            assert!((out.area - target).abs() < 1e-7);
            assert!(out.validation.unwrap().max_translation_error <= 1e-7);
        }
    }

    #[test]
    fn near_contact_is_not_an_exact_carrier() {
        let rects = [[-6., -6., 6., 6.], [-4., -4., 4., 4.], [-2., -2., 2., 2.]];
        for (u, v, d) in [(3., 4., 5_f64), (-4., 3., 5.), (7., 24., 25.)] {
            let input = angled(&rects, u, v, 0.);
            for change in [d.next_down(), d.next_up()] {
                if let Ok(result) = offset(input.clone(), -change) {
                    let holes = result.contours.iter().filter(|r| r.hole).count();
                    let expected = if change < d { (3, 1) } else { (5, 0) };
                    assert_eq!((result.contours.len(), holes), expected);
                }
            }
        }
    }

    #[test]
    fn directed_world_fillets_preserve_open_bands_and_turns() {
        let rects = [[-6., -6., 6., 6.], [-4., -4., 4., 4.], [-2., -2., 2., 2.]];
        for (u, v, h) in [
            (3., 4., 5_f64),
            (-4., 3., 5.),
            (5., -12., 13.),
            (-8., -15., 17.),
            (7., 24., 25.),
            (20., 21., 29.),
            (0., 5., 5.),
            (5., 0., 5.),
        ] {
            for dir in [-1., 1.] {
                let g = offset(angled(&rects, u, v, 99_000_000.), dir * h.next_down()).unwrap();
                assert_eq!(g.contours.len(), 3);
                assert_eq!(g.contours.iter().filter(|p| p.hole).count(), 1);
                let expected = if dir < 0. {
                    8. - std::f64::consts::PI
                } else {
                    188. + 2. * std::f64::consts::PI
                };
                assert!((g.area - expected * h * h).abs() < 1e-7);
                let validation = g.validation.unwrap();
                assert!(
                    validation.max_translation_error > 0.
                        && validation.max_translation_error <= 1e-7
                );
                for p in g.contours {
                    for [_, _, k] in p.vertices {
                        if k != 0. {
                            assert_eq!(k < 0., p.hole);
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn positive_precontact_bands_must_remain_open() {
        let shapes = [
            [[-6., -6., 6., 6.], [-4., -4., 4., 4.], [-2., -2., 2., 2.]],
            [[-8., -6., 8., 6.], [-6., -4., 5., 4.], [-2., -2., 1., 1.]],
        ];
        for (u, v, h) in [
            (3., 4., 5_f64),
            (-4., 3., 5.),
            (5., -12., 13.),
            (-8., -15., 17.),
            (7., 24., 25.),
            (20., 21., 29.),
        ] {
            for (shape, expected) in shapes.iter().zip([8., 15.]) {
                let result = offset(angled(shape, u, v, 0.), -h.next_down()).unwrap();
                assert_eq!(result.contours.len(), 3);
                assert_eq!(result.contours.iter().filter(|r| r.hole).count(), 1);
                assert!((result.area - (expected - std::f64::consts::PI) * h * h).abs() < 1e-7);
                let report = result.validation.unwrap();
                assert_eq!(report.escalation_level, 4);
                assert!(report.max_translation_error > 0. && report.max_translation_error <= 1e-7);
            }
        }
    }

    #[test]
    fn after_contact_preserves_four_corners_and_a_separate_island() {
        let boxes = [[-6., -6., 6., 6.], [-4., -4., 4., 4.], [-2., -2., 2., 2.]];
        for origin in [0., 99_000_000.] {
            for (u, v, h) in [(3., 4., 5_f64), (5., -12., 13.), (20., 21., 29.)] {
                let result = offset(angled(&boxes, u, v, origin), -h.next_up()).unwrap();
                assert_eq!(result.contours.len(), 5);
                assert!(result.contours.iter().all(|p| !p.hole));
                assert_eq!(
                    result
                        .contours
                        .iter()
                        .filter(|c| c.vertices.len() == 3)
                        .count(),
                    4
                );
                assert!((result.area - (8. - std::f64::consts::PI) * h * h).abs() < 1e-7);
                let report = result.validation.unwrap();
                assert_eq!(report.escalation_level, 4);
                assert!(report.max_translation_error > 0. && report.max_translation_error <= 1e-7);
            }
        }
    }
    #[test]
    fn no_angle_snapping_or_inexact_inverse() {
        use super::*;
        let mut p = Polyline::new_closed();
        for [x, y] in [[0., 0.], [3., 4.], [-1., 7.], [-4., 3.]] {
            p.add(x, y, 0.);
        }
        let frame = Frame::new(&p).unwrap();
        // (1,0) maps to (3/5,4/5), neither component is dyadic.
        assert!(frame.rotate(1., 0., -frame.v).is_none());
        p.set(1, 3., 4_f64.next_up(), 0.);
        assert!(Frame::new(&p).is_none());
        assert!(exact_product(f64::MIN_POSITIVE, f64::MIN_POSITIVE).is_none());
    }

    #[test]
    fn deep_stack_merges_or_disappears_independently_of_input_order() {
        let mut rs: Vec<_> = (0..64)
            .map(|i| circle((64 - i) as f64 * 2., if i % 2 == 0 { 1. } else { -1. }))
            .collect();
        rs.rotate_left(17);
        assert!(offset(rs.clone(), -1.).unwrap().contours.is_empty());
        let expanded = offset(rs, 1.).unwrap();
        assert_eq!(expanded.contours.len(), 2);
        assert_eq!(expanded.contours.iter().filter(|c| c.hole).count(), 1);
        assert!((expanded.area - std::f64::consts::PI * (129. * 129. - 1.)).abs() < 1e-9);
    }

    #[test]
    fn exact_frame_splits_into_four_corner_islands_and_keeps_the_center() {
        let rings = vec![square(4., true), square(2., false), square(6., false)];
        let r = offset(rings, -1.).unwrap();
        assert_eq!(r.contours.len(), 5);
        assert!(r.contours.iter().all(|p| !p.hole));
        assert!((r.area - (8. - std::f64::consts::PI)).abs() < 1e-12);
        assert_eq!(
            r.contours.iter().filter(|p| p.vertices.len() == 3).count(),
            4
        );
    }

    #[test]
    fn a_surviving_sub_tolerance_leaf_is_not_a_valid_empty_region() {
        for n in [3, 4, 5] {
            let mut stack: Vec<_> = (1..n)
                .map(|i| circle(8. * (n - i) as f64, if i % 2 == 1 { 1. } else { -1. }))
                .collect();
            let direction = if n % 2 == 0 { 1. } else { -1. };
            stack.push(circle(1., -direction));
            let d = 1. - 2.0_f64.powi(-26);
            assert!(offset(stack.clone(), direction * d)
                .unwrap_err()
                .contains("cannot preserve"));
            assert_eq!(offset(stack, direction).unwrap().contours.len(), n - 1);
        }
    }

    #[test]
    fn two_nearby_but_distinct_supports_are_not_cancelled() {
        use super::*;
        let make = |x, reverse| {
            let mut p = Polyline::new_closed();
            p.add(x, 0., 0.);
            p.add(x, 1., 0.);
            if reverse {
                p.invert_direction_mut();
            }
            p
        };
        // Both output directions are present but only the first source
        // carrier lands exactly on x=1 after a +1 offset.
        let source = [make(0., false), make(2.0_f64.next_up(), true)];
        let mut bogus = vec![(make(1., false), false, 0.)];
        remove_seams(&source, 1., &mut bogus, &mut 2).unwrap();
        assert_eq!(bogus.len(), 1);
    }
}
