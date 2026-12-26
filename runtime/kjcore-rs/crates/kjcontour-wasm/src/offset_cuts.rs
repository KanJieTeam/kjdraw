//! Simultaneously clip an inset box by expanding circular holes. All
//! contacts and subspan probes use the original fronts, never a rounded
//! survivor of a previous pairwise Boolean.
use super::*;

use super::super::{arrangement_events::Probe, disks, offset_rect, writeback};

const DRIFT: &str = "Offset cannot preserve a rectangular front contact";
type Witnesses = HashMap<Key, (usize, usize)>;

// Rounded point equality alone is insufficient. Each contact must be
// an exact point of all four arcs/lines, or the same tangent supports
// must still intersect on the emitted pieces. Reject unexpected contacts.
fn check(
    output: &Output,
    expected: &Witnesses,
    edges: &[Edge],
    level: &mut u8,
) -> Result<(), String> {
    let mut seen = HashSet::new();
    let mut budget = 250_000usize;
    for (i, (ring, _, _)) in output.iter().enumerate() {
        for (other, _, _) in &output[..i] {
            for (a, b) in ring.iter_segments() {
                for (c, d) in other.iter_segments() {
                    budget = budget
                        .checked_sub(1)
                        .ok_or("Offset exceeds rectangular contact budget")?;
                    for p in events_with_level(a, b, c, d, level)? {
                        let &(u, v) = expected.get(&key(p)).ok_or(DRIFT)?;
                        let (x, y) = (&edges[u], &edges[v]);
                        let probe = Probe::at(p);
                        let exact = probe.crossing(a, b).is_none()
                            && probe.crossing(c, d).is_none()
                            && probe.crossing(x.a, x.b).is_none()
                            && probe.crossing(y.a, y.b).is_none();
                        if !exact
                            && !(same_support(a, b, x.a, x.b)? && same_support(c, d, y.a, y.b)?
                                || same_support(a, b, y.a, y.b)? && same_support(c, d, x.a, x.b)?)
                        {
                            return Err(DRIFT.into());
                        }
                        seen.insert(key(p));
                    }
                }
            }
        }
    }
    if seen.len() != expected.len() {
        return Err(DRIFT.into());
    }
    if !seen.is_empty() {
        // Reject a second crossing next to a preserved point before
        // deciding whether to try a different diameter.
        let frames: Vec<_> = output
            .iter()
            .map(|(p, _, _)| (p.clone(), p.clone()))
            .collect();
        writeback::verify(&frames, 0., level).map_err(|_| DRIFT.to_owned())?;
    }
    Ok(())
}

pub(crate) fn cut(
    inset: &Polyline,
    holes: &[Polyline],
    crossing: &[usize],
    exposed: [bool; 4],
    level: &mut u8,
) -> Result<Output, String> {
    let mut changed = 0u64;
    let first = attempt(inset, holes, crossing, exposed, level, &mut changed);
    if changed == 0 || !matches!(&first,Err(s) if s==DRIFT) {
        return first;
    }
    // A clipped semicircle can move off its parent by less than one
    // ulp. Turning the diameter can keep that contact on an intact
    // semicircle or a shared endpoint. The disk itself must be identical.
    let mut alternate = holes.to_vec();
    let mut any = false;
    for (i, p) in alternate.iter_mut().enumerate() {
        if changed & (1u64 << (i + 1)) == 0 {
            continue;
        }
        let mut rotated = Polyline::new_closed();
        for (a, b) in p.iter_segments() {
            let [x, y] = midpoint(a, b);
            rotated.add(x, y, -1.);
        }
        if disks::relation(&rotated, p) == Some(0) {
            *p = rotated;
            any = true;
        }
    }
    if !any {
        return first;
    }
    attempt(inset, &alternate, crossing, exposed, level, &mut 0)
}

fn attempt(
    inset: &Polyline,
    holes: &[Polyline],
    crossing: &[usize],
    exposed: [bool; 4],
    level: &mut u8,
    changed: &mut u64,
) -> Result<Output, String> {
    let rings: Vec<_> = std::iter::once(inset).chain(holes).collect();
    let mut edges = Vec::new();
    let mut owner = Vec::new();
    let mut ranges = Vec::new();
    for (i, p) in rings.iter().enumerate() {
        let start = edges.len();
        for e in p.iter_segments() {
            edges.push(Edge::new(e));
            owner.push(i);
        }
        ranges.push(start..edges.len());
    }

    // The caller has already proved either containment, or a crossing
    // with known corner powers. Tangencies change no open
    // subspan classification. All disk pairs start disjoint and grow
    // by the same distance, so neither can contain the other.
    let mut other = vec![Vec::new(); rings.len()];
    let mut nodes = HashSet::new();
    let mut tangents = Witnesses::new();
    for j in 1..rings.len() {
        for i in 0..j {
            let expected = if i == 0 {
                if crossing[j - 1] == 0 && offset_rect::relation(rings[i], rings[j]) == Some(4) {
                    continue;
                }
                crossing[j - 1]
            } else {
                match disks::relation(rings[i], rings[j]) {
                    Some(1) => continue,
                    Some(2) => 0,
                    Some(3) => 2,
                    _ => return Err("Offset cannot classify the expanding holes".into()),
                }
            };
            if expected != 0 {
                other[i].push(j);
                other[j].push(i);
            }
            let mut points = HashSet::new();
            let mut touched = false;
            for left in ranges[i].clone() {
                for right in ranges[j].clone() {
                    let (a, b) = (edges[left].a, edges[left].b);
                    let (c, d) = (edges[right].a, edges[right].b);
                    let (hits, kind) = contacts(a, b, c, d)?;
                    if kind == Support::Tangent {
                        for p in hits {
                            if let Some((u, v)) = tangents.insert(key(p), (left, right)) {
                                if owner[u] != i || owner[v] != j {
                                    return Err("Offset has ambiguous simultaneous contacts".into());
                                }
                            }
                            touched = true;
                        }
                        continue;
                    }
                    if kind == Support::Coincident {
                        return Err("Offset has ambiguous circular fronts".into());
                    }
                    for p in hits {
                        edges[left].split(p)?;
                        edges[right].split(p)?;
                        points.insert(key(p));
                    }
                }
            }
            if expected == 0 && !touched {
                return Err(DRIFT.into());
            }
            if points.len() != expected || points.into_iter().any(|k| !nodes.insert(k)) {
                return Err("Offset cannot preserve distinct rectangular and circular cuts".into());
            }
        }
    }
    *level = (*level).max(4);
    // The input box is CCW and the disks CW. Every kept span already
    // has material on its left. A span must lie inside the box and
    // outside every other disk. Non-crossing pairs are known a priori.
    let mut selected = Vec::new();
    let mut budget = 32_000_000usize;
    for (edge, src) in edges.iter_mut().enumerate() {
        let side = owner[edge];
        src.cuts.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
        src.cuts.dedup_by(|a, b| a.1 == b.1);
        'pieces: for window in src.cuts.windows(2) {
            let [(lo, from), (hi, to)] = [window[0], window[1]];
            if lo >= hi || from == to {
                return Err("Offset cannot order simultaneous cuts".into());
            }
            let s = Span {
                edge,
                side,
                from,
                to,
                lo,
                hi,
                k: bulge(src.a.bulge, lo, hi),
            };
            for &j in &other[side] {
                budget = budget
                    .checked_sub(rings[j].vertex_count())
                    .ok_or("Offset exceeds rectangular classification budget")?;
                if inside_subspan_with_level(
                    s.vertex(),
                    s.end(),
                    src.a,
                    src.b,
                    [lo, hi],
                    rings[j],
                    level,
                )? != (j == 0)
                {
                    continue 'pieces;
                }
            }
            selected.push(s);
        }
    }
    // Preserve exactly the corners outside the entire union. A
    // pocket can disappear at one corner while surviving at another.
    if !selected.iter().any(|s| s.k < 0.)
        || !inset
            .iter_vertexes()
            .zip(exposed)
            .all(|(p, keep)| selected.iter().any(|s| s.from == [p.x, p.y]) == keep)
    {
        return Err("Offset cannot preserve the rectangular material boundary".into());
    }
    for &(u, v) in tangents.values() {
        for i in [owner[u], owner[v]] {
            if i > 0 && !other[i].is_empty() {
                *changed |= 1u64 << i;
            }
        }
    }
    let output = stitch(&selected, &edges, level, false)?;
    check(&output, &tangents, &edges, level)?;
    Ok(output)
}
