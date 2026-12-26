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
// expanded holes. Only take this path if every translated support has
// an exact binary64 representation in the current local frame.
pub(super) fn erode(input: &[Polyline], d: f64, level: &mut u8) -> Option<Result<Rings, String>> {
    if input.len() < 2 || d <= 0. {
        return None;
    }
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

// At an internal contact the eroding normal at either source midpoint
// immediately enters the complement through the other support. It does
// not witness an exposed edge. Test the actual midpoint with expansions.
pub(super) fn occluded(input: &[Polyline], a: PlineVertex, b: PlineVertex, distance: f64) -> bool {
    if distance >= 0. || input.len() < 2 || !(a.bulge == 0. || a.bulge == -1.) {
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
        if stable_area(p) <= 0. || (a.bulge == 0. && !owns(p)) {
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
            if q.at(0).bulge != -1. || (a.bulge != 0. && !owns(q)) || inside(p, q) != Some(5) {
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
