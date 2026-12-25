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
    Ok(())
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
