//! Clip convex parallel curves at an isolated, near-external contact.
//! The source predicate decides topology before either front is rounded.
use super::{
    arrangement, length, stable_area, Edge, Front, PlineSource, PlineSourceMut, Point, Polyline,
    Rings,
};
use crate::arrangement_events::{events_with_level, neck};
use crate::offset_guard::{protect, simple, verify};

fn fronts(p: &Polyline, d: f64, start: usize) -> Option<Vec<Front>> {
    let mut edges = p
        .iter_segments()
        .map(|s| Edge::new(s).ok())
        .collect::<Option<Vec<_>>>()?;
    edges.rotate_left(start);
    let mut out = Vec::new();
    for (a, b) in edges.iter().zip(edges.iter().cycle().skip(1)) {
        let f = Front::new(*a, d)?;
        let g = Front::new(*b, d)?;
        // Signed turn between unit outward normals at the source vertex.
        // Collinear, reflex or uncertain joins stay with the general solver.
        let normal = |e: &Edge, k: f64| {
            let s = 2. * k / (1. + k * k);
            let c = (1. - k * k) / (1. + k * k);
            [s * e.ux - c * e.uy, s * e.uy + c * e.ux]
        };
        let [x, y] = normal(a, -f.k);
        let [u, v] = normal(b, g.k);
        let cross = x * v - y * u;
        if cross >= -64. * f64::EPSILON || !neck::clockwise(a.start, b.start, b.end) {
            return None;
        }
        let k = (cross.atan2(x * u + y * v) * 0.25).tan();
        out.push(f);
        out.push(Front { a: f.b, b: g.a, k });
    }
    Some(out)
}

// Keep the front from its second cut round the back to its first.
// A minor circular sweep is ordered by its chord projection.
fn trim(f: &[Front], cuts: [Point; 2], inset: f64) -> Option<Vec<Front>> {
    let arc = f[0];
    let t = |p: Point| {
        (p[0] - arc.a[0]) * (arc.b[0] - arc.a[0]) + (p[1] - arc.a[1]) * (arc.b[1] - arc.a[1])
    };
    let [first, last] = cuts;
    if !(0. < t(first) && t(first) <= t(last) && t(last) < t(arc.b)) {
        return None;
    }
    let mut rest = vec![shrink(arc.split(last, arc.b)?, inset)?];
    rest.extend_from_slice(&f[1..]);
    rest.push(shrink(arc.split(arc.a, first)?, inset)?);
    Some(rest)
}

fn shrink(mut f: Front, amount: f64) -> Option<Front> {
    f.k += amount / length(f.a, f.b);
    (f.k < 0.).then_some(f)
}

fn ring(f: &[Front]) -> Polyline {
    let mut p = Polyline::new_closed();
    for e in f {
        p.add(e.a[0], e.a[1], e.k);
    }
    p
}

fn contacts(a: &Polyline, b: &Polyline, expected: Option<Point>, level: &mut u8) -> bool {
    let mut seen = false;
    for (p, q) in a.iter_segments() {
        for (s, t) in b.iter_segments() {
            let Ok(events) = events_with_level(p, q, s, t, level) else {
                return false;
            };
            for pt in events {
                if Some(pt) != expected {
                    return false;
                }
                seen = true;
            }
        }
    }
    seen == expected.is_some()
}

fn assemble(
    mut a: Vec<Front>,
    mut b: Vec<Front>,
    cuts: Option<[Point; 2]>,
    inset: f64,
) -> Option<Vec<Polyline>> {
    if let Some([u, v]) = cuts {
        a = trim(&a, [u, v], inset)?;
        b = trim(&b, [v, u], inset)?;
        if u != v {
            a.extend(b);
            return Some(vec![ring(&a)]);
        }
    } else {
        a[0] = shrink(a[0], inset)?;
        b[0] = shrink(b[0], inset)?;
    }
    Some(vec![ring(&a), ring(&b)])
}

fn checked(
    rings: &[Polyline],
    shell: Option<&Polyline>,
    touch: Option<Point>,
    origin: Point,
    level: &mut u8,
) -> bool {
    for shift in [[0., 0.], origin] {
        let mut out = rings.to_vec();
        let mut frame = shell.cloned();
        if let Some(p) = frame.as_mut() {
            crate::translate(p, shift[0], shift[1]);
        }
        for p in &mut out {
            crate::translate(p, shift[0], shift[1]);
            if protect(p, level).is_err()
                || arrangement::self_crossing(p, level).unwrap_or(true)
                || stable_area(p) >= 0.
            {
                return false;
            }
            if let Some(q) = &frame {
                let a = p.at(0);
                if !contacts(p, q, None, level)
                    || !crate::arrangement_span::inside_with_level([a.x, a.y], q, level)
                        .unwrap_or(false)
                {
                    return false;
                }
            }
        }
        let point = touch.map(|[x, y]| [x + shift[0], y + shift[1]]);
        if out.len() == 2 && !contacts(&out[0], &out[1], point, level) {
            return false;
        }
        if origin == [0., 0.] {
            break;
        }
    }
    true
}

pub(in crate::offset_guard) fn pair(
    input: &[Polyline],
    distance: f64,
    eps: f64,
    origin: Point,
    level: &mut u8,
) -> Option<Result<Rings, String>> {
    if let Some(result) = continued(input, distance, eps, origin, level) {
        return Some(result);
    }
    let holes = distance < 0.;
    if input.len() != 2 + usize::from(holes)
        || input
            .iter()
            .filter(|p| p.iter_vertexes().any(|v| v.bulge != 0.))
            .count()
            < 2
    {
        return None;
    }
    let d = distance.abs();
    let mut sources = input.to_vec();
    let outer = if holes {
        let i = sources.iter().position(|p| stable_area(p) > 0.)?;
        Some(sources.remove(i))
    } else {
        for p in &mut sources {
            p.invert_direction_mut();
        }
        None
    };
    if sources.iter().any(|p| {
        p.vertex_count() > 32
            || stable_area(p) >= 0.
            || !p.iter_vertexes().all(|v| (-1. ..=0.).contains(&v.bulge))
            || !p.iter_vertexes().any(|v| v.bulge < 0.)
    }) {
        return None;
    }
    let mut candidate = None;
    for (i, (a, b)) in sources[0]
        .iter_segments()
        .enumerate()
        .filter(|(_, s)| s.0.bulge < 0.)
    {
        for (j, (c, f)) in sources[1]
            .iter_segments()
            .enumerate()
            .filter(|(_, s)| s.0.bulge < 0.)
        {
            // Tolerance gates the expensive path only. The decision below
            // always uses the original input distance, including equality.
            if neck::clearance(a, b, c, f, (d + eps).max(d.next_up())) != Some(-1)
                || neck::clearance(a, b, c, f, (d - eps).min(d.next_down()).max(0.)) != Some(1)
            {
                continue;
            }
            if candidate.is_some() {
                return None;
            }
            candidate = Some((i, j, a, b, c, f));
        }
    }
    let (i, j, a, b, c, f) = candidate?;
    let first = fronts(&sources[0], d, i)?;
    let second = fronts(&sources[1], d, j)?;
    let class = neck::clearance(a, b, c, f, d)?;
    let mut output = if let Some(p) = outer {
        let out = simple(&[p], distance, eps, level, origin).ok()?;
        if out.len() != 1 || out[0].1 || out[0].0.vertex_count() > 64 {
            return None;
        }
        out
    } else {
        Vec::new()
    };
    *level = 4;
    let cuts = if class > 0 {
        None
    } else {
        let Some(points) = neck::cuts(a, b, c, f, d) else {
            return Some(Err("Cannot separate facing arc offset events".into()));
        };
        Some(points)
    };
    let touch = cuts.filter(|p| p[0] == p[1]).map(|p| p[0]);
    // Try unmodified arcs first. At a contact or a gap, a chord's
    // rounding can move a support across its neighbour. Reduce sagitta
    // within the same displacement budget, rechecking both frames.
    for inset in [
        0.,
        eps / 16777216.,
        eps / 65536.,
        eps / 1024.,
        eps / 16.,
        eps / 2.,
    ] {
        if class < 0 && inset > 0. {
            break;
        }
        let mut rings = assemble(first.clone(), second.clone(), cuts, inset)?;
        // A point contact on the world grid must keep the same pair of
        // support types on both sides of the exchange. Quantize once and
        // undo the translation only when the inverse is exact. Charge
        // this displacement before testing the actual written arcs.
        let mut cost = inset;
        if touch.is_some() && origin != [0., 0.] {
            let mut fitted = rings.clone();
            let mut error = 0f64;
            if fitted.iter_mut().all(|p| {
                error = error.max(crate::translate(p, origin[0], origin[1]));
                crate::translate(p, -origin[0], -origin[1]) == 0.
            }) {
                cost += error;
                rings = fitted;
            }
        }
        if cost > eps
            || !checked(
                &rings,
                output.first().map(|item| &item.0),
                touch,
                origin,
                level,
            )
        {
            continue;
        }
        for mut p in rings {
            if !holes {
                p.invert_direction_mut();
            }
            output.push((p, holes, cost));
        }
        return Some(verify(input, &output, distance, eps).map(|_| output));
    }
    Some(Err(
        "Cannot preserve facing arc offset topology on writeback".into(),
    ))
}

// After an overlap the two nearby reflex vertices are not consecutive
// vertices of the ring. Offsetting a near reversal can generate a pair
// of almost coincident slices at each tip. Intersect the finite moving
// arcs directly, leaving every other span intact.
fn continued(
    input: &[Polyline],
    distance: f64,
    eps: f64,
    origin: Point,
    level: &mut u8,
) -> Option<Result<Rings, String>> {
    use crate::offset_guard::circular_cut::{finite_cut, fraction_bits};
    let holes = distance < 0.;
    if input.len() != 1 + usize::from(holes) {
        return None;
    }
    let mut p = input
        .iter()
        .find(|p| stable_area(*p) * distance > 0.)?
        .clone();
    if !holes {
        p.invert_direction_mut();
    }
    let n = p.vertex_count();
    let d = distance.abs();
    if !(6..=64).contains(&n)
        || d <= eps
        || fraction_bits(d) > 120
        || p.iter_vertexes().any(|v| {
            !(-1. ..=0.).contains(&v.bulge)
                || [v.x, v.y, v.bulge]
                    .into_iter()
                    .any(|x| fraction_bits(x) > 120)
        })
    {
        return None;
    }
    let edges = p
        .iter_segments()
        .map(|v| Edge::new(v).ok())
        .collect::<Option<Vec<_>>>()?;
    let mut fronts = edges
        .iter()
        .map(|&e| Front::new(e, d))
        .collect::<Option<Vec<_>>>()?;
    let mut tips = Vec::new();
    let mut cost = 0f64;
    for j in 0..n {
        let i = (j + n - 1) % n;
        let (a, b) = (fronts[i].b, fronts[j].a);
        let gap = length(a, b);
        if gap <= eps / 8. {
            // A nominally smooth join can pick up a small kink on
            // writeback. Bound the adjustment on both incident spans.
            cost = cost.max(2. * gap);
            let mid = [0.5 * (a[0] + b[0]), 0.5 * (a[1] + b[1])];
            fronts[i].b = mid;
            fronts[j].a = mid;
        } else if gap > 1.99 * d && edges[i].start.bulge < 0. && edges[j].start.bulge < 0. {
            tips.push(j);
        } else {
            return None;
        }
    }
    let &[u, v] = tips.as_slice() else {
        return None;
    };
    if v - u < 3 || n - v + u < 3 {
        return None;
    }
    let (a, b) = (p.at(u), p.at(v));
    if (a.x - b.x).hypot(a.y - b.y) > (d / 8.).min(16. * eps) {
        return None;
    }
    for j in tips {
        let i = (j + n - 1) % n;
        let (cut, error, rounding) = finite_cut(edges[i], edges[j], d)?;
        let point = [cut.anchor.x + cut.dx, cut.anchor.y + cut.dy];
        cost += 2. * (error + rounding);
        fronts[i] = fronts[i].split(fronts[i].a, point)?;
        fronts[j] = fronts[j].split(point, fronts[j].b)?;
    }
    if cost > eps / 2. {
        return None;
    }
    let mut output = if holes {
        let shell = input.iter().find(|p| stable_area(*p) > 0.)?;
        let out = simple(std::slice::from_ref(shell), distance, eps, level, origin).ok()?;
        if out.len() != 1 || out[0].1 || out[0].0.vertex_count() > 64 {
            return None;
        }
        out
    } else {
        Vec::new()
    };
    let mut result = ring(&fronts);
    if !checked(
        std::slice::from_ref(&result),
        output.first().map(|p| &p.0),
        None,
        origin,
        level,
    ) {
        return None;
    }
    if !holes {
        result.invert_direction_mut();
    }
    output.push((result, holes, cost));
    verify(input, &output, distance, eps).ok()?;
    *level = (*level).max(4);
    Some(Ok(output))
}

#[cfg(test)]
mod continuation_tests {
    use crate::{run_geometry, Request};

    #[test]
    fn a_second_offset_moves_both_near_reversals_to_the_finite_cuts() {
        let solve = |contours, distance| {
            run_geometry(Request {
                operation: "offset".into(),
                distance: Some(distance),
                tolerance: 1e-7,
                contours,
            })
            .unwrap()
        };
        let first = 0.5f64.next_up();
        for origin in [0., 99_000_000.] {
            let v = |x: f64, y: f64, k| [origin + x, y - origin, k];
            let source = vec![
                vec![v(-128., 0., 1.), v(128., 0., 1.)],
                vec![v(5.5, -10., -0.5), v(5.5, 10., 0.)],
                vec![v(-5.5, 10., -0.5), v(-5.5, -10., 0.)],
            ];
            let initial = solve(source, -first);
            assert_eq!(initial.contours.len(), 2);
            let previous: Vec<_> = initial.contours.into_iter().map(|p| p.vertices).collect();
            for step in [0.125, 0.5] {
                let result = solve(previous.clone(), -step);
                assert_eq!(result.contours.len(), 2);
                let hole = result.contours.iter().find(|p| p.hole).unwrap();
                assert!(hole.area < 0.);
                assert_eq!(hole.vertices.len(), 10);
                // The initially clipped arcs lie on radius 12.5 circles
                // at (+/-13,0). Compare the analytic cumulative offset
                // with the result after the intermediate world rounding.
                let extra = (first - 0.5) + step;
                let height = (extra * (26. + extra)).sqrt();
                for y in [-height, height] {
                    assert!(hole
                        .vertices
                        .iter()
                        .any(|&[x, w, k]| { k < 0. && (x - origin).hypot(w + origin - y) < 1e-7 }));
                }
            }
        }
    }
}
