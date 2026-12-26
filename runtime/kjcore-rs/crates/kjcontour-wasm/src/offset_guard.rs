//! Independent distance guards for positive and negative native-curve offsets.
//! The distance checks below are independent of the clipping kernel's
//! intersection, point-in-region and closest-point functions.
mod arc_chain;
mod freeform;
mod throat;
use super::disks::Expansion;
use super::*;

type Rings = Vec<(Polyline, bool, f64)>;

// A straight wall opposite a staircase of rectangular recesses. In the
// frame below the wall is on the left and the right chain runs upwards.
// Each bay can also have a concave circular outer side. Its innermost
// point must stay beyond both reflex centres after the inset. Then the
// only possible cuts are the radius-d joins against the opposite wall.
mod notches {
    use super::*;

    type Row = [f64; 3];

    // A common translation can preserve both wall coordinates but
    // change their separation after applying the offset. Prefer an
    // exact normal coordinate in that case. This includes a shrinking
    // hole whose outer circle has its diameter along the other axis.
    pub(super) fn wall_frame(
        mut origin: [f64; 2],
        rings: &[Vec<Row>],
        d: f64,
        eps: f64,
    ) -> [f64; 2] {
        let step = d.abs();
        for rows in rings {
            if rows.len() < 8 || (rows.len() % 4 != 0 && rows.len() % 6 != 4) {
                continue;
            }
            for axis in 0..2 {
                let along = 1 - axis;
                let lo = rows.iter().map(|p| p[along]).fold(f64::INFINITY, f64::min);
                let hi = rows
                    .iter()
                    .map(|p| p[along])
                    .fold(f64::NEG_INFINITY, f64::max);
                let walls = || {
                    rows.iter()
                        .zip(rows.iter().cycle().skip(1))
                        .filter(|(a, b)| a[2] == 0. && a[axis] == b[axis])
                };
                let Some((a, _)) = walls()
                    .find(|(a, b)| a[along].min(b[along]) == lo && a[along].max(b[along]) == hi)
                else {
                    continue;
                };
                let wall = a[axis];
                let exact = |x: f64, shift: f64, center: f64| {
                    let ([u, _], e) = checked_translation(x, 0., -center, 0.);
                    e[0] == 0. && checked_translation(u, 0., shift, 0.).1[0] == 0.
                };
                let Some((b, _)) = walls().find(|(b, _)| {
                    let dx = b[axis] - wall;
                    let delta = step.copysign(dx);
                    (dx.abs() - 2. * step).abs() <= eps
                        && !(exact(wall, delta, origin[axis])
                            && exact(b[axis], -delta, origin[axis]))
                }) else {
                    continue;
                };
                let delta = step.copysign(b[axis] - wall);
                // A far vertex can put zero just beyond the local scale
                // budget. Try the ends of the feasible interval too.
                // Recheck every subtraction, including rounded endpoints.
                let limit = eps / (32. * f64::EPSILON);
                let (lower, upper) = rings
                    .iter()
                    .flatten()
                    .fold((f64::NEG_INFINITY, f64::INFINITY), |(lo, hi), p| {
                        (lo.max(p[axis] - limit), hi.min(p[axis] + limit))
                    });
                if lower > upper {
                    continue;
                }
                for anchor in [0., wall, b[axis], lower, upper] {
                    if exact(wall, delta, anchor)
                        && exact(b[axis], -delta, anchor)
                        && rings.iter().flatten().all(|v| {
                            let ([x, _], err) = checked_translation(v[axis], 0., -anchor, 0.);
                            err[0] == 0. && x.abs() * (32. * f64::EPSILON) <= eps
                        })
                    {
                        origin[axis] = anchor;
                        break;
                    }
                }
            }
        }
        origin
    }

    fn turn([x, y, k]: Row, n: usize) -> Row {
        match n % 4 {
            0 => [x, y, k],
            1 => [-y, x, k],
            2 => [-x, -y, k],
            _ => [y, -x, k],
        }
    }

    pub(super) fn erode(
        p: &Polyline,
        d: f64,
        eps: f64,
        origin: [f64; 2],
    ) -> Option<Result<Rings, String>> {
        let n = p.vertex_count();
        if (5..=6).contains(&n)
            && d > eps
            && p.iter_vertexes().all(|v| (-1.0..=0.).contains(&v.bulge))
        {
            for rot in 0..4 {
                let rows: Vec<_> = p
                    .iter_vertexes()
                    .map(|v| turn([v.x, v.y, v.bulge], rot))
                    .collect();
                for start in 0..n {
                    if let Some(result) = apex(&rows, start, rot, d, eps, origin) {
                        return Some(result);
                    }
                }
            }
            return None;
        }
        if n < 8
            || (n % 4 != 0 && n % 6 != 4)
            || d <= eps
            || p.iter_vertexes().any(|v| !(-1.0..=0.).contains(&v.bulge))
        {
            return None;
        }
        let (a, b) = p.iter_segments().find(|(a, _)| a.bulge == 0.)?;
        if a.x != b.x
            && a.y != b.y
            && !p
                .iter_segments()
                .any(|(a, b)| a.bulge == 0. && (a.x == b.x || a.y == b.y))
        {
            return inclined(
                p,
                d,
                eps,
                origin,
                [difference(b.y, a.y), difference(a.x, b.x)],
            );
        }
        // A candidate spine spans the entire height. There can be at
        // most one on each side of the bounding box.
        for rot in 0..4 {
            let rows: Vec<_> = p
                .iter_vertexes()
                .map(|v| turn([v.x, v.y, v.bulge], rot))
                .collect();
            let min = rows
                .iter()
                .fold([f64::INFINITY; 2], |m, v| [m[0].min(v[0]), m[1].min(v[1])]);
            let Some(start) = rows.iter().position(|a| a[0] == min[0] && a[1] == min[1]) else {
                continue;
            };
            let [u, v, _] = turn([origin[0], origin[1], 0.], rot);
            if n == 12 {
                if let Some(result) = opposed(&rows, start, rot, d, eps, origin) {
                    return Some(result);
                }
            }
            if let Some(result) = tapered(&rows, start, rot, d, eps, [u, v]) {
                return Some(result);
            }
            if let Some(result) = build(&rows, start, rot, d, eps, [u, v], None) {
                return Some(result);
            }
        }
        None
    }

    // Pick a straight edge: a quarter-turn chord left by an earlier
    // offset is diagonal in the wall frame. Check directions before
    // normalising so projection cannot turn a sloped wall parallel.
    fn inclined(
        p: &Polyline,
        d: f64,
        eps: f64,
        origin: [f64; 2],
        mut axis: ExactVector,
    ) -> Option<Result<Rings, String>> {
        if p.iter_vertexes().any(|w| {
            [w.x, w.y]
                .into_iter()
                .any(|x| circular_cut::fraction_bits(x) > 160)
        }) {
            return None;
        }
        for (s, t) in p.iter_segments().filter(|(s, _)| s.bulge == 0.) {
            let e = vector(s, t);
            if dot(&axis, &e).value() != 0. && cross(&axis, &e).value() != 0. {
                // An earlier inset can round the remote corners of a
                // bay independently. The connector and its opposite
                // wall must still be exactly parallel.
                let n = p.vertex_count();
                let i = (0..n).find(|&j| {
                    p.at(j).bulge == 0.
                        && p.at((j + n - 1) % n).bulge < 0.
                        && p.at((j + 1) % n).bulge < 0.
                })?;
                let [x, y] = vector(p.at(i), p.at((i + 1) % n));
                let normal = [y, Expansion::default().plus(&x, -1.)];
                return projected(p, d, eps, origin, &normal);
            }
        }
        for _ in 0..4 {
            if let Some(result) = projected(p, d, eps, origin, &axis) {
                return Some(result);
            }
            let [x, y] = axis;
            axis = [Expansion::default().plus(&y, -1.), x];
        }
        None
    }

    // The closing segment runs along the back wall. All other points
    // must be strictly on its interior side, including points between
    // arc endpoints. For a rational quadratic arc the signed distance
    // numerator is A(1-t)^2 + B*t*(1-t) + C*t^2. For B < 0 check
    // 4AC > B^2. The denominator is positive for these minor arcs.
    fn clear_of_wall(ring: &Polyline, origin: [f64; 2]) -> bool {
        let last = ring.vertex_count() - 1;
        let at = |i| {
            let v = ring.at(i);
            PlineVertex::new(v.x + origin[0], v.y + origin[1], v.bulge)
        };
        // Degree eight products must stay above the underflow range.
        if (0..=last).any(|i| {
            let v = at(i);
            [v.x, v.y, v.bulge]
                .into_iter()
                .any(|x| circular_cut::fraction_bits(x) > 120)
        }) {
            return false;
        }
        let base = at(0);
        let wall = vector(base, at(last));
        let mut h = Expansion::default();
        for i in 1..=last {
            let (a, b) = (at(i - 1), at(i));
            let next = cross(&vector(base, b), &wall);
            if i < last && next.value() <= 0. {
                return false;
            }
            if a.bulge != 0. {
                let k = difference(a.bulge, 0.);
                let sq = k.product(&k);
                let one = difference(1., 0.);
                let mid = h
                    .clone()
                    .plus(&next, 1.)
                    .product(&one.clone().plus(&sq, -1.))
                    .plus(&dot(&vector(a, b), &wall).product(&k), 2.);
                if mid.value() < 0. {
                    let weight = one.plus(&sq, 1.);
                    let ac = h.product(&next).product(&weight.product(&weight));
                    if mid.product(&mid).plus(&ac, -4.).value() >= 0. {
                        return false;
                    }
                }
            }
            h = next;
        }
        true
    }

    #[test]
    fn wall_clearance_includes_the_arc_interior_and_world_rounding() {
        let profile = |x| {
            let mut p = Polyline::new_closed();
            p.add(0., 0., 0.);
            p.add(x, 1., -0.5);
            p.add(x, 3., 0.);
            p.add(0., 4., 0.);
            p
        };
        // The arc tip is half a unit left of its two endpoints.
        assert!(!clear_of_wall(&profile(0.5_f64.next_down()), [0.; 2]));
        assert!(!clear_of_wall(&profile(0.5), [0.; 2]));
        let open = profile(0.5_f64.next_up());
        assert!(clear_of_wall(&open, [0.; 2]));
        assert!(!clear_of_wall(&open, [1e8, 0.]));
    }

    struct Neck {
        gap: f64,
        radius: f64,
    }

    struct Profile {
        necks: Vec<Neck>,
        ends: [f64; 2],
        corners: [Option<bool>; 2],
    }

    // Does a closed terminal wedge survive? In projected coordinates
    // its farthest point from the reflex centre is (x/L-d, y/L-d).
    // Compare its squared distance with d^2 before rounding sqrt(L虏).
    fn corner_clear(x: Expansion, y: Expansion, length2: &Expansion, d: f64) -> bool {
        let step = difference(d, 0.);
        let scaled = step.product(&step).product(length2);
        let lhs = x.product(&x).plus(&y.product(&y), 1.).plus(&scaled, 1.);
        let sum = x.plus(&y, 1.);
        lhs.product(&lhs)
            .plus(&scaled.product(&sum.product(&sum)), -4.)
            .value()
            > 0.
    }

    fn projected(
        p: &Polyline,
        d: f64,
        eps: f64,
        origin: [f64; 2],
        axis: &ExactVector,
    ) -> Option<Result<Rings, String>> {
        let a = p.at(0);
        let square = Expansion::norm2(axis);
        let length = square.refined_sqrt();
        let key = |w| {
            let q = vector(a, w);
            [dot(axis, &q).value(), cross(axis, &q).value()]
        };
        let start = (0..p.vertex_count()).min_by(|&i, &j| {
            let [x, y] = key(p.at(i));
            let [u, v] = key(p.at(j));
            x.total_cmp(&u).then_with(|| y.total_cmp(&v))
        })?;
        let anchor = p.at(start);
        let mut rows: Vec<_> = p
            .iter_vertexes()
            .map(|w| {
                let q = vector(anchor, w);
                [
                    dot(axis, &q).refined_div(&length).value(),
                    cross(axis, &q).refined_div(&length).value(),
                    w.bulge,
                ]
            })
            .collect();
        // Decide the sign from (normal projection)^2 - (2*d*length)^2
        // in the input frame. Never subtract two rounded projections.
        let mut opening = f64::INFINITY;
        let mut open_count = 0;
        let exact_gap = |width: Expansion| {
            let twice = difference(2. * d, 0.);
            let power = width
                .product(&width)
                .plus(&square.product(&twice.product(&twice)), -1.);
            power.value() / ((width.value() + 2. * d * length.value()) * length.value())
        };
        let n = rows.len();
        let at = |i: usize| p.at((start + i) % n);
        let rounded = at(3).bulge < 0.;
        let stride = if rounded { 6 } else { 4 };
        if (n - 4) % stride != 0 || dot(axis, &vector(anchor, at(n - 1))).value() != 0. {
            return None;
        }
        let mut adjustment = 0.0_f64;
        let mut skewed = [false; 2];
        let mut necks = Vec::new();
        for i in (0..n).step_by(stride) {
            // Only the three straight sides away from the neck may
            // deviate by roundoff. Bound both endpoint displacement
            // and the change of normal before using the square corners.
            for j in 0..3 {
                let edge = vector(at(i + j), at(i + j + 1));
                let [dx, dy] = [dot(axis, &edge).value(), cross(axis, &edge).value()];
                let (along, across) = if j == 1 { (dy, dx) } else { (dx, dy) };
                if across != 0. {
                    if i == 0 || i + 4 == n {
                        skewed[usize::from(i != 0)] = true;
                    }
                    if !rounded
                        || at(i + 1).bulge != 0.
                        || across.abs() > 64. * f64::EPSILON * along.abs()
                    {
                        return None;
                    }
                    let correction = across.abs() / length.value() + d * (across / along).abs();
                    adjustment = adjustment.max(16. * correction);
                }
            }
            if adjustment > eps / 4. {
                return None;
            }
            let index = |j| (start + i + j) % n;
            rows[index(1)][1] = rows[index(0)][1];
            rows[index(2)][1] = rows[index(3)][1];
            rows[index(2)][0] = rows[index(1)][0];
            if i + 4 == n {
                break;
            }
            let j = i + 3 + usize::from(rounded);
            if dot(axis, &vector(at(j), at(j + 1))).value() != 0. {
                return None;
            }
            let radius = if rounded {
                // The two square diagonals must have the same signed
                // projections on both axes before either is rounded.
                let lower = vector(at(i + 3), at(i + 4));
                let upper = vector(at(i + 5), at(i + 6));
                let r = cross(axis, &lower);
                if r.value() <= 0.
                    || dot(axis, &lower).plus(&r, 1.).value() != 0.
                    || dot(axis, &upper).plus(&r, -1.).value() != 0.
                    || cross(axis, &upper).plus(&r, -1.).value() != 0.
                {
                    return None;
                }
                r.refined_div(&length).value()
            } else {
                0.
            };
            let g = exact_gap(dot(axis, &vector(anchor, at(j))));
            necks.push(Neck { gap: g, radius });
            if g > 0. {
                opening = opening.min(g);
                open_count += 1;
            }
        }
        let ends = [1, n - 3].map(|j| exact_gap(cross(axis, &vector(at(j), at(j + 1)))));
        if (0..2).any(|j| skewed[j] && ends[j] <= 2. * eps) {
            return None;
        }
        // The degree-eight sign test fits the normal exponent range
        // for inputs on a grid no finer than 2^-120.
        let supported = |x| circular_cut::fraction_bits(x) <= 120;
        let corners = [0, 1].map(|j| {
            if rounded
                || ends[j] > 0.
                || !supported(d)
                || p.iter_vertexes()
                    .any(|v| !supported(v.x) || !supported(v.y))
            {
                return None;
            }
            let corner = if j == 0 { at(0) } else { at(n - 1) };
            let center = if j == 0 { at(3) } else { at(n - 4) };
            let arm = vector(corner, center);
            let height = if j == 0 {
                cross(axis, &arm)
            } else {
                cross(&arm, axis)
            };
            Some(corner_clear(dot(axis, &arm), height, &square, d))
        });
        let local = build(
            &rows,
            start,
            0,
            d,
            eps,
            [0.; 2],
            Some(&Profile {
                necks,
                ends,
                corners,
            }),
        )?;
        Some(local.and_then(|mut parts| {
            let mut extent = 0.0_f64;
            let mut rounding = 0.0_f64;
            let mut connectors = Vec::new();
            let count = parts.len();
            for (piece, (ring, _, cost)) in parts.iter_mut().enumerate() {
                // Only a strictly positive gap produces an interior
                // straight connector between two reflex joins. Cuts
                // terminating a piece on its back wall are never moved.
                let mut tips = Vec::new();
                for j in 1..ring.vertex_count() - 2 {
                    let a = ring.at(j);
                    let b = ring.at(j + 1);
                    if a.bulge == 0. && a.x == b.x && ring.at(j - 1).bulge < 0. && b.bulge < 0. {
                        tips.push((j, a.x - d));
                    }
                }
                connectors.push(tips);
                let mut local_rounding = 0.0_f64;
                for j in 0..ring.vertex_count() {
                    let w = ring.at(j);
                    // At a short straight end, adding a long projected
                    // span and then rotating back can lose the remaining
                    // chord. Offset each original corner directly, with
                    // one rounding after both normal displacements.
                    let short = |end: usize, corner: usize| {
                        ends[end] > eps
                            && ends[end] <= 8. * eps
                            && !skewed[end]
                            && at(corner).bulge == 0.
                    };
                    let tail = ring.vertex_count() - 3;
                    let corner = if piece == 0 && (1..=2).contains(&j) && short(0, 1) {
                        Some((j, j == 1))
                    } else if piece + 1 == count
                        && (tail..=tail + 1).contains(&j)
                        && short(1, n - 3)
                    {
                        Some((n - 3 + (j - tail), j == tail))
                    } else {
                        None
                    };
                    let (base, u, v) = if let Some((i, lower)) = corner {
                        (at(i), -d, if lower { d } else { -d })
                    } else {
                        (anchor, w.x, w.y)
                    };
                    let q = [difference(u, 0.), difference(v, 0.)];
                    let project = |mut s: Expansion, base: f64| {
                        s = s.refined_div(&length);
                        s.add(base);
                        let x = s.value();
                        s.add(-x);
                        (x, s.value())
                    };
                    let (x, dx) = project(
                        axis[0].product(&q[0]).plus(&axis[1].product(&q[1]), -1.),
                        base.x,
                    );
                    let (y, dy) = project(
                        axis[0].product(&q[1]).plus(&axis[1].product(&q[0]), 1.),
                        base.y,
                    );
                    extent = extent.max(w.x.abs()).max(w.y.abs());
                    let (_, e) = checked_translation(x, y, origin[0], origin[1]);
                    local_rounding = local_rounding.max(dx.hypot(dy));
                    rounding = rounding.max(dx.hypot(dy) + e[0].hypot(e[1]));
                    ring.set(j, x, y, w.bulge);
                }
                *cost = 2. * local_rounding + adjustment;
            }
            // For a minor arc a perturbation of both ends by r moves
            // its full sweep by at most 2r. Keep both sides disjoint
            // even after construction and the last world translation.
            let reserve = 4. * rounding + 8. * f64::EPSILON * extent + adjustment;
            let refused = || "World writeback cannot preserve an inclined channel".to_owned();
            if reserve > eps || connectors.iter().map(Vec::len).sum::<usize>() != open_count {
                return Err(refused());
            }
            if reserve >= opening {
                let normal = [
                    axis[0].value() / length.value(),
                    axis[1].value() / length.value(),
                ];
                for ((ring, _, cost), tips) in parts.iter_mut().zip(connectors) {
                    if tips.is_empty() {
                        continue;
                    }
                    let clear = |p: &Polyline| {
                        clear_of_wall(p, [0.; 2]) && (origin == [0.; 2] || clear_of_wall(p, origin))
                    };
                    if clear(ring) {
                        continue;
                    }
                    // If nearest rounding closed a true opening, try
                    // directed rounding of just the affected connectors.
                    // Measure actual displacement from the initial inverse
                    // projection and certify both frames before accepting.
                    let before = ring.clone();
                    let mut restored = false;
                    for step in [reserve / 64., reserve / 16., reserve / 4., reserve]
                        .into_iter()
                        .map(Some)
                        .chain(std::iter::once(None))
                    {
                        // A locally representable step may disappear
                        // on translation. Also try the adjacent world
                        // coordinate on the open side of the wall.
                        let advance = |x: f64, dim: usize| {
                            if let Some(s) = step {
                                return s.mul_add(normal[dim], x);
                            }
                            let world = x + origin[dim];
                            if normal[dim] > 0. {
                                world.next_up() - origin[dim]
                            } else {
                                world.next_down() - origin[dim]
                            }
                        };
                        let mut drift = 0.0_f64;
                        for &(j, gap) in &tips {
                            if gap > reserve {
                                continue;
                            }
                            for i in [j, j + 1] {
                                let v = before.at(i);
                                let x = advance(v.x, 0);
                                let y = advance(v.y, 1);
                                drift = drift.max((x - v.x).hypot(y - v.y));
                                ring.set(i, x, y, v.bulge);
                            }
                        }
                        if reserve + 2. * drift <= eps && clear(ring) {
                            *cost += 2. * drift;
                            restored = true;
                            break;
                        }
                    }
                    if !restored {
                        return Err(refused());
                    }
                }
            }
            Ok(parts)
        }))
    }

    // A V-shaped recess can leave a single arc instead of a straight
    // connector between two joins. Compute the power of the shifted
    // base relative to that expanded circle from the actual chord and
    // bulge. Its sign survives even when the rounded radius does not.
    fn apex(
        rows: &[Row],
        start: usize,
        rot: usize,
        d: f64,
        eps: f64,
        origin: [f64; 2],
    ) -> Option<Result<Rings, String>> {
        let n = rows.len();
        let at = |i: usize| rows[(start + i) % n];
        let [a, b, c, e, f, g] = [0, 1, 2, 3, n - 2, n - 1].map(at);
        if a[1] != b[1]
            || a[0] >= b[0]
            || [a, b, c, g].iter().any(|v| v[2] != 0.)
            || (n == 5 && e[2] != 0.)
            || (n == 6 && (e[2] >= 0. || f[2] != 0.))
            || rows
                .iter()
                .flatten()
                .any(|&v| circular_cut::fraction_bits(v) > 120)
        {
            return None;
        }
        let floor = a[1] + d;
        let margin = 8. * eps;
        let (middle, gap, radius) = if n == 5 {
            (
                e[0],
                difference(e[1], a[1])
                    .plus(&difference(2. * d, 0.), -1.)
                    .value(),
                d,
            )
        } else {
            if e[0] <= f[0] {
                return None;
            }
            // Clear the denominator 4k in both the centre height H
            // and radius R. H虏-R虏 also gives the squared cut directly.
            let k = difference(-e[2], 0.);
            let k2 = k.product(&k);
            let s = difference(-4. * e[2], 0.);
            let dx = difference(e[0], f[0]);
            let dy = difference(e[1], f[1]);
            let width = dx.product(&dx).plus(&dy.product(&dy), 1.);
            let unit = difference(1., 0.);
            let t = unit.clone().plus(&k2, -1.);
            let q = unit.plus(&k2, 1.);
            let height = difference(e[1] * 0.5, -f[1] * 0.5)
                .plus(&difference(a[1], 0.), -1.)
                .plus(&difference(2. * d, 0.), -1.);
            let h = height.product(&s).plus(&dx.product(&t), 1.);
            if h.value() <= 0. {
                return None;
            }
            let r2 = width.product(&q.product(&q));
            let power = h.product(&h).plus(&r2, -1.);
            let r = r2.value().sqrt();
            let mid = difference(e[0] * 0.5, -f[0] * 0.5)
                .product(&s)
                .plus(&dy.product(&t), -1.);
            (
                mid.value() / s.value(),
                power.value() / (s.value() * (h.value() + r)),
                r / s.value() + d,
            )
        };
        if gap.abs() > margin || radius <= margin || !radius.is_finite() {
            return None;
        }
        let cut = ((-gap).max(0.) * (2. * radius + gap)).sqrt();
        let angle = cut.atan2(radius + gap);
        let side = |base: Row, outer: Row, inner: Row, sign: f64| {
            let run = (outer[0] - inner[0]) * sign;
            let rise = outer[1] - inner[1];
            if run <= margin || rise <= margin {
                return None;
            }
            let len = run.hypot(rise);
            // After world rounding the actual arc can differ slightly
            // from a fillet reconstructed from the adjacent lines.
            // Preserve its radial directions and limit the resulting
            // deviation from the parallel line by d*(1-cos(delta)).
            let flank = rise.atan2(run);
            let sweep = if n == 5 {
                flank
            } else {
                let phi = -2. * e[2].atan() + sign * (e[1] - f[1]).atan2(e[0] - f[0]);
                let delta = (phi - flank).abs();
                if !(0. ..std::f64::consts::FRAC_PI_2).contains(&phi)
                    || delta > 1e-6
                    || d * delta * delta > eps / 8.
                {
                    return None;
                }
                phi
            };
            let (sin, cos) = sweep.sin_cos();
            // In the outward-facing coordinates the side direction
            // is (dx,dy). Intersect its inward parallel with the
            // shifted base and flank. These corners need not be square.
            let dx = sign * (outer[0] - base[0]);
            let dy = outer[1] - base[1];
            let side_len = dx.hypot(dy);
            let det = dy * run - dx * rise;
            if dy <= margin || det <= 64. * f64::EPSILON * side_len * len {
                return None;
            }
            let foot = base[0] - sign * d * (side_len - dx) / dy;
            let trim = d * (side_len * len + dx * run + dy * rise) / det;
            let x = outer[0] - sign * (dy * d + dx * trim) / side_len;
            let y = outer[1] + (dx * d - dy * trim) / side_len;
            let u = inner[0] + sign * d * sin;
            let v = inner[1] - d * cos;
            if (x - u) * sign <= margin
                || (foot - middle) * sign <= cut + margin
                || (u - middle) * sign <= cut + margin
                || v - floor <= margin
                || y <= floor + margin
                || sweep <= angle
            {
                return None;
            }
            Some(([foot, floor, 0.], [x, y, 0.], [u, v, 0.], sweep))
        };
        let (right, r, mut end, alpha) = side(b, c, e, 1.)?;
        let (left, l, mut begin, beta) = side(a, g, f, -1.)?;
        let write = |part: &[Row]| {
            let mut p = Polyline::new_closed();
            for &row in part {
                let [x, y, k] = turn(row, 4 - rot);
                p.add(x, y, k);
            }
            p
        };
        let failed = || {
            Some(Err(
                "World writeback cannot preserve a channel opening".into()
            ))
        };
        if gap > 0. {
            let k = -((alpha + beta) * 0.25).tan();
            end[2] = k;
            // Lowering |bulge| moves the arc away from the base.
            // Certify the whole arc in both coordinate systems.
            for _ in 0..2 {
                let ring = write(&[right, r, end, begin, l, left]);
                if clear_of_wall(&ring, [0.; 2]) && clear_of_wall(&ring, origin) {
                    return Some(Ok(vec![(ring, false, 0.)]));
                }
                let [dx, dy, _] = turn([origin[0], origin[1], 0.], rot);
                for [x, y] in [[0.; 2], [dx, dy]] {
                    let h = (end[1] + y) - (floor + y);
                    let j = (begin[1] + y) - (floor + y);
                    let w = (end[0] + x) - (begin[0] + x);
                    if h <= 0. || j <= 0. || w <= 0. {
                        return failed();
                    }
                    let bound = (h.sqrt() + j.sqrt()).powi(2) / (w + w.hypot(h - j));
                    end[2] = end[2].max(-bound * (1. - 16. * f64::EPSILON));
                }
                if (end[2] - k).abs() * radius > eps / 8. {
                    return failed();
                }
            }
            return failed();
        }
        let mut out = Vec::new();
        let [dx, dy, _] = turn([origin[0], origin[1], 0.], rot);
        // Distinct cuts can round to the same world abscissa. Only
        // after proving strict separation may we round them outward.
        // Charge the displacement to each ring's writeback budget.
        let spread = gap < 0. && middle - cut + dx >= middle + cut + dx;
        for (sign, sweep, point) in [(1., alpha, &mut end), (-1., beta, &mut begin)] {
            let mut tip = [middle + sign * cut, floor, 0.];
            let mut cost = 0.;
            if spread {
                let world = tip[0] + dx;
                let next = if sign > 0. {
                    world.next_up()
                } else {
                    world.next_down()
                };
                let local = next - dx;
                cost = (local - tip[0]).abs();
                if cost > eps / 8. || local + dx != next || sign * (local - middle) <= 0. {
                    return failed();
                }
                tip[0] = local;
            }
            let k = -((sweep - angle) * 0.25).tan();
            let mut bounded = k;
            for shift in [[0.; 2], [dx, dy]] {
                let Some(b) = arc_chain::bounded(
                    [tip[0], floor],
                    [point[0], point[1]],
                    shift,
                    [1., 0.],
                    bounded,
                ) else {
                    return failed();
                };
                bounded = b;
            }
            if (bounded - k).abs() * radius > eps / 8. {
                return failed();
            }
            let part = if sign > 0. {
                point[2] = bounded;
                [right, r, *point, tip]
            } else {
                tip[2] = bounded;
                [tip, *point, l, left]
            };
            out.push((write(&part), false, cost));
        }
        Some(Ok(out))
    }

    // A sloping flank joins a vertical neck by a clockwise arc. Work
    // outwards from the neck, reflecting the lower flank in y. The
    // unit normal to (run,rise) is (-sin,cos). At the remote vertical
    // wall the intersection advances by d*(1-sin)/cos along y.
    struct Flank {
        outer: Row,
        tangent: Row,
        tip: Row,
        extent: f64,
    }

    fn flank(
        [x, y, _]: Row,
        [u, v, _]: Row,
        [nx, ny, _]: Row,
        k: f64,
        sign: f64,
        d: f64,
        gap: f64,
        wall: f64,
        margin: f64,
    ) -> Option<Flank> {
        let run = x - u;
        let rise = sign * (y - v);
        if run <= margin {
            return None;
        }
        let length = run.hypot(rise);
        let (sin, cos) = (rise / length, run / length);
        let sweep = run.atan2(rise);
        let old_radius = if k == 0. {
            0.
        } else {
            // Recover a previous join from its tangent at the neck.
            // Test the other endpoint and the sweep independently:
            // a general circular flank need not be a tangent join.
            let dx = u - nx;
            let dy = sign * (v - ny);
            if dx <= 0. || dy <= 0. || k >= 0. {
                return None;
            }
            let r = (dx * dx + dy * dy) / (2. * dx);
            let tol = 64. * f64::EPSILON * length.max(r).max(nx.abs()).max(ny.abs());
            if tol > margin
                || r <= margin
                || (dx - r * (1. - sin)).hypot(dy - r * cos) > tol
                || (4. * k.atan() + sweep).abs() * r > tol
            {
                return None;
            }
            // A slightly over-rotated source can already reach left
            // of its endpoint. Bound that excursion by the sag of the
            // excess angle before certifying an open neck.
            let excess = (-2. * k.atan() - dx.atan2(dy)).max(0.) + 16. * f64::EPSILON;
            if gap > 0. && gap <= r * excess * excess {
                return None;
            }
            r
        };
        let radius = old_radius + d;
        let h = (-gap).max(0.);
        if h >= radius {
            return None;
        }
        let cut = (h * (2. * radius - h)).sqrt();
        let angle = sweep - cut.atan2(radius - h);
        let outer = [x - d, y + sign * d * cos / (1. + sin), 0.];
        let tangent = [u - d * sin, v + sign * d * cos, 0.];
        let tip = [if gap > 0. { nx - d } else { wall }, ny + sign * cut, 0.];
        if angle <= 0.
            || outer[0] - tangent[0] <= margin
            || tangent[0] - tip[0] <= margin
            || run <= rise.abs() * 0.125
        {
            return None;
        }
        let mut tangent = tangent;
        tangent[2] = -(angle * 0.25).tan();
        Some(Flank {
            outer,
            tangent,
            tip,
            extent: (sign * ny + radius).max(sign * outer[1]),
        })
    }

    // Once the neck is shut, each outward-sloping terminal bay is a
    // separate graph above a disk arc followed by its tangent line.
    // Both are increasing, so only the shifted corner against the
    // back wall can witness survival. Classify it before constructing
    // (and rounding) the vertices of a possibly microscopic triangle.
    fn terminal_bays(
        rows: [Row; 8],
        rot: usize,
        d: f64,
        eps: f64,
        origin: [f64; 2],
    ) -> Option<Result<Rings, String>> {
        let [a, b, c, e, f, g, i, _] = rows;
        if rows
            .iter()
            .any(|v| v[2] != 0. || v[..2].iter().any(|&x| circular_cut::fraction_bits(x) > 160))
            || b[0] != c[0]
            || g[0] != i[0]
            || e[0] != f[0]
            || e[1] >= f[1]
            || e[0] <= a[0]
            || c[1] <= b[1]
            || g[1] >= i[1]
            || c[1] >= e[1]
            || g[1] <= f[1]
            || difference(e[0], a[0])
                .plus(&difference(2. * d, 0.), -1.)
                .value()
                > 0.
        {
            return None;
        }
        let delta = difference(d, 0.);
        let square = |v: &Expansion| v.product(v);
        let d2 = square(&delta);
        let x0 = difference(a[0], e[0]).plus(&delta, 1.);
        let wall = a[0] + d;
        let mut out = Vec::new();
        for (sign, neck, side, end) in [(-1., e, c, b), (1., f, g, i)] {
            let [nx, ny, _] = neck;
            let run = difference(side[0], nx);
            let rise = difference(sign * side[1], sign * ny);
            let limit = difference(sign * end[1], sign * ny).plus(&delta, -1.);
            let xmax = run.clone().plus(&delta, -1.);
            if xmax.value() < 0. {
                return None;
            }
            if xmax.clone().plus(&x0, -1.).value() <= 0. || limit.value() <= 0. {
                continue;
            }
            let length2 = square(&run).plus(&square(&rise), 1.);
            // xT = -d*rise/length. Left of xT the disk determines
            // clearance. To its right test the line without a sqrt.
            let arc = x0.value() < 0.
                && square(&x0)
                    .product(&length2)
                    .plus(&square(&rise).product(&d2), -1.)
                    .value()
                    > 0.;
            let room = |x: &Expansion| {
                let q = limit.product(&run).plus(&rise.product(x), -1.);
                q.value() > 0. && square(&q).plus(&d2.product(&length2), -1.).value() > 0.
            };
            if if arc {
                square(&limit).plus(&square(&x0), 1.).plus(&d2, -1.).value() <= 0.
            } else {
                !room(&x0)
            } {
                continue;
            }
            let cap = sign * end[1] - d;
            let length = length2.refined_sqrt();
            let offset = delta.product(&length);
            let line_y = |x: &Expansion| {
                offset
                    .clone()
                    .plus(&x.product(&rise), 1.)
                    .refined_div(&run)
                    .plus(&difference(sign * ny, 0.), 1.)
                    .value()
            };
            let mut part = Vec::with_capacity(5);
            let clipped = square(&limit)
                .product(&length2)
                .plus(&square(&run).product(&d2), -1.)
                .value()
                <= 0.;
            if arc {
                let root = |z: &Expansion| {
                    let v = d2.clone().plus(&square(z), -1.);
                    if v.value() > 0. {
                        v.refined_sqrt()
                    } else {
                        Expansion::default()
                    }
                };
                let y0 = root(&x0).plus(&difference(sign * ny, 0.), 1.).value();
                let (x, y) = if clipped {
                    (difference(nx, 0.).plus(&root(&limit), -1.).value(), cap)
                } else {
                    (
                        difference(nx, 0.)
                            .plus(&delta.product(&rise).refined_div(&length), -1.)
                            .value(),
                        difference(sign * ny, 0.)
                            .plus(&delta.product(&run).refined_div(&length), 1.)
                            .value(),
                    )
                };
                let half = 0.5 * (x - wall).hypot(y - y0);
                let k = -half / (d + ((d - half) * (d + half)).sqrt());
                let mut bulge = k;
                if half > eps / 2. {
                    for shift in [[0.; 2], [origin[0], sign * origin[1]]] {
                        let Some(b) =
                            arc_chain::bounded([wall, y0], [x, y], shift, [0., 1.], bulge)
                        else {
                            return Some(Err(
                                "World writeback cannot preserve a channel opening".into()
                            ));
                        };
                        bulge = b;
                    }
                    if (bulge - k).abs() * half > eps / 8. {
                        return Some(Err(
                            "World writeback cannot preserve a channel opening".into()
                        ));
                    }
                }
                part.extend([[wall, y0, bulge], [x, y, 0.]]);
            } else {
                part.push([wall, line_y(&x0), 0.]);
            }
            if !clipped {
                if room(&xmax) {
                    let x = side[0] - d;
                    part.extend([[x, line_y(&xmax), 0.], [x, cap, 0.]]);
                } else {
                    let x = limit
                        .product(&run)
                        .plus(&offset, -1.)
                        .refined_div(&rise)
                        .plus(&difference(nx, 0.), 1.)
                        .value();
                    part.push([x, cap, 0.]);
                }
            }
            part.push([wall, cap, 0.]);
            let mut ring = Polyline::new_closed();
            let n = part.len();
            for t in 0..n {
                let k = if sign > 0. { t } else { n - 1 - t };
                let [x, y, b] = part[k];
                let prev = part[(k + n - 1) % n];
                if (x - prev[0]).hypot(y - prev[1]) <= eps {
                    return Some(Err("World writeback collapsed a boundary edge".into()));
                }
                let bulge = if sign > 0. { b } else { prev[2] };
                let [u, v, q] = turn([x, sign * y, bulge], 4 - rot);
                ring.add(u, v, q);
            }
            out.push((ring, false, 0.));
        }
        Some(Ok(out))
    }

    // Opposing tapered recesses with a common interval along the
    // throat. Each end has two monotone offset profiles. Starting at
    // the centre, a profile follows a circular join, its tangent, then
    // the horizontal end. A lobe can disappear at either outside wall
    // independently, even if the other lobe is still macroscopic.
    fn opposed(
        rows: &[Row],
        start: usize,
        rot: usize,
        d: f64,
        eps: f64,
        origin: [f64; 2],
    ) -> Option<Result<Rings, String>> {
        let at = |i: usize| rows[(start + i) % 12];
        if at(2)[0] >= at(3)[0]
            || at(2)[1] >= at(9)[1]
            || rows
                .iter()
                .any(|a| a[2] != 0. || a[..2].iter().any(|&v| circular_cut::fraction_bits(v) > 120))
        {
            return None;
        }
        for i in [0, 6] {
            let [a, b, c, e, f, g] = [0, 1, 2, 3, 4, 5].map(|j| turn(at(i + j), i / 3));
            if !(a[0] < b[0] && b[0] < c[0] && e[0] < f[0] && f[0] < g[0])
                || a[1] != b[1]
                || f[1] != g[1]
                || a[1] != g[1]
                || a[1] >= c[1]
                || c[1] != e[1]
                || g[0] != turn(at(i + 6), i / 3)[0]
                || e[0] != turn(at(i + 8), i / 3)[0]
            {
                return None;
            }
        }
        let delta = difference(d, 0.);
        let height = difference(at(8)[1], at(3)[1]);
        let gap = height.clone().plus(&difference(2. * d, 0.), -1.).value();
        let depth = (-0.5 * gap).max(0.);
        let cut = (depth * (2. * d - depth)).sqrt();
        let mut out = Vec::new();
        let mut path = Polyline::new_closed();
        let margin = 8. * eps;
        for i in [0, 6] {
            let [a, b, c, _, f, g] = [3, 4, 5, 6, 7, 8].map(|j| turn(at(i + j), i / 3));
            let outer = difference(c[0], a[0]).plus(&delta, -1.);
            let extent = outer.value();
            if extent <= 0. && gap <= 0. {
                continue;
            }
            let run = [difference(b[0], a[0]), difference(f[0], g[0])];
            let rise = [difference(a[1], b[1]), difference(f[1], g[1])];
            let square = |x: &Expansion| x.product(x);
            let length =
                |j: usize| disks::bracket_radius(&square(&run[j]).plus(&square(&rise[j]), 1.));
            let [(l, le), (r, re)] = [length(0)?, length(1)?];
            let lengths = [l, r];
            let tangent = [0, 1].map(|j| d * rise[j].value() / lengths[j].value());
            let circular = cut + margin < tangent[0].min(tangent[1]);
            let mut tip = [a[0] + cut, 0.5 * a[1] + 0.5 * g[1], 0.];
            if !circular {
                // The two line graphs meet at z=N/P. Test the exact
                // sign of extent*P-N before dividing. Carry bounds on
                // both radicals for non-Pythagorean side directions.
                let p = rise[0].product(&run[1]).plus(&rise[1].product(&run[0]), 1.);
                let n = lengths[0]
                    .product(&run[1])
                    .plus(&lengths[1].product(&run[0]), 1.)
                    .product(&delta)
                    .plus(&height.product(&run[0]).product(&run[1]), -1.);
                let error = difference(le, 0.)
                    .product(&run[1])
                    .plus(&difference(re, 0.).product(&run[0]), 1.)
                    .product(&delta);
                let z = n.refined_div(&p);
                if z.value() <= tangent[0].max(tangent[1]) + margin {
                    return None; // Mixed line/circle crossing.
                }
                let room = outer.product(&p).plus(&n, -1.);
                if room.clone().plus(&error, 1.).value() <= 0. {
                    continue;
                }
                if room.plus(&error, -1.).value() <= 0. {
                    return Some(Err("Cannot resolve a corner at extinction".into()));
                }
                tip[0] = z.clone().plus(&difference(a[0], 0.), 1.).value();
                tip[1] = delta
                    .product(&lengths[0])
                    .plus(&z.product(&rise[0]), -1.)
                    .refined_div(&run[0])
                    .plus(&difference(a[1], 0.), 1.)
                    .value();
                if tip[1] <= b[1] + d + margin || tip[1] >= f[1] - d - margin {
                    return None;
                }
            } else if extent <= tangent[0].max(tangent[1]) + margin {
                return None;
            }
            let shift = turn([origin[0], origin[1], 0.], rot + i / 3);
            if gap > 0. && [0., shift[1]].iter().any(|&u| a[1] + d + u >= g[1] - d + u) {
                return Some(Err(
                    "World writeback cannot preserve a channel opening".into()
                ));
            }
            let side = |j: usize, neck: Row, shoulder: Row, sign: f64| -> Option<Vec<Row>> {
                let (x, y, len) = (run[j].value(), rise[j].value(), lengths[j].value());
                let mut points = Vec::new();
                let max_y = shoulder[1] + sign * d;
                if circular {
                    let mut start = tip;
                    if gap > 0. {
                        start[1] = neck[1] + sign * d;
                    }
                    let tx = neck[0] + tangent[j];
                    let ty = neck[1] + sign * d * x / len;
                    if sign * (ty - max_y) <= margin {
                        return None;
                    }
                    let k = -((y.atan2(x) - cut.atan2(d - depth)) * 0.25).tan();
                    let mut bulge = k;
                    for origin in [[0.; 2], [shift[0], shift[1]]] {
                        bulge = arc_chain::bounded(
                            [start[0], start[1]],
                            [tx, ty],
                            origin,
                            [1., 0.],
                            bulge,
                        )?;
                    }
                    if (bulge - k).abs() * d > eps / 8. {
                        return None;
                    }
                    points.push([start[0], start[1], bulge]);
                    points.push([tx, ty, 0.]);
                } else {
                    points.push(tip);
                }
                let x_end = x + d * y / (len + x);
                if extent > x_end {
                    points.push([neck[0] + x_end, max_y, 0.]);
                    points.push([c[0] - d, max_y, 0.]);
                } else {
                    let v = delta
                        .product(&lengths[j])
                        .plus(&outer.product(&rise[j]), -1.)
                        .refined_div(&run[j])
                        .plus(&difference(sign * neck[1], 0.), 1.);
                    points.push([c[0] - d, sign * v.value(), 0.]);
                }
                Some(points)
            };
            let mut part = side(0, a, b, 1.)?;
            let upper = side(1, g, f, -1.)?;
            for j in (usize::from(gap <= 0.)..upper.len()).rev() {
                let [x, y, _] = upper[j];
                part.push([x, y, if j > 0 { upper[j - 1][2] } else { 0. }]);
            }
            if part
                .windows(2)
                .any(|pair| (pair[0][0] - pair[1][0]).hypot(pair[0][1] - pair[1][1]) <= eps)
            {
                return Some(Err("World writeback collapsed a boundary edge".into()));
            }
            for row in part {
                let [x, y, k] = turn(row, 4 - rot + i / 3);
                path.add(x, y, k);
            }
            if gap <= 0. {
                out.push((
                    std::mem::replace(&mut path, Polyline::new_closed()),
                    false,
                    0.,
                ));
            }
        }
        if gap > 0. {
            out.push((path, false, 0.));
        }
        Some(Ok(out))
    }

    // A stack of bays with independent straight flanks. Bound each
    // expanded recess in y, so no other join can clip it. The back wall
    // is then the only possible cut, even for different flank slopes.
    fn tapered(
        rows: &[Row],
        start: usize,
        rot: usize,
        d: f64,
        eps: f64,
        origin: [f64; 2],
    ) -> Option<Result<Rings, String>> {
        let n = rows.len();
        let at = |i: usize| rows[(start + i) % n];
        let stride = if at(3)[2] == 0. { 4 } else { 6 };
        if (n - 4) % stride != 0
            || at(0)[0] != at(n - 1)[0]
            || at(0)[1] != at(1)[1]
            || at(n - 1)[1] != at(n - 2)[1]
            || [0, 1, n - 2, n - 1].iter().any(|&j| at(j)[2] != 0.)
            || !(0..n - 4)
                .step_by(stride)
                .any(|j| at(j + 2)[1] != at(j + 3)[1] || at(j + stride)[1] != at(j + stride + 1)[1])
        {
            return None;
        }
        if n == 8 {
            if let Some(result) = terminal_bays(std::array::from_fn(at), rot, d, eps, origin) {
                return Some(result);
            }
        }
        let base = at(0)[0];
        let wall = base + d;
        let margin = 8. * eps;
        let mut floor = at(0)[1] + d;
        let ceiling = at(n - 1)[1] - d;
        let mut parts = Vec::new();
        let mut path = vec![[wall, floor, 0.], [at(1)[0] - d, floor, 0.]];
        let mut safe = true;
        for i in (0..n - 4).step_by(stride) {
            let j = i + stride;
            let (a, b) = (at(i + 2), at(j + 1));
            let (e, f) = (at(i + 3), at(j));
            let (lo, hi) = if stride == 4 {
                (e, f)
            } else {
                (at(i + 4), at(i + 5))
            };
            if at(i + 1)[0] != a[0]
                || b[0] != at(j + 2)[0]
                || a[2] != 0.
                || b[2] != 0.
                || lo[2] != 0.
                || f[2] != 0.
                || (stride == 6 && (e[2] == 0. || hi[2] == 0.))
                || lo[0] != hi[0]
                || lo[0] <= base
                || hi[1] - lo[1] <= margin
            {
                return None;
            }
            let gap = difference(lo[0], base)
                .plus(&difference(2. * d, 0.), -1.)
                .value();
            let mut lower = flank(a, e, lo, e[2], -1., d, gap, wall, margin)?;
            let mut upper = flank(b, f, hi, hi[2], 1., d, gap, wall, margin)?;
            if -lower.extent <= floor + margin || upper.extent >= ceiling - margin {
                return None;
            }
            floor = upper.extent;
            for side in [&mut lower, &mut upper] {
                let [x, y, k] = side.tangent;
                let [tx, ty, _] = side.tip;
                for shift in [[0.; 2], origin] {
                    safe &= gap <= 0. || tx + shift[0] > wall + shift[0];
                    if let Some(reduced) =
                        arc_chain::bounded([tx, ty], [x, y], shift, [0., 1.], side.tangent[2])
                    {
                        safe &= (k - reduced).abs() * (x - tx).hypot(y - ty) <= eps / 8.;
                        side.tangent[2] = reduced;
                    } else {
                        safe = false;
                    }
                }
            }
            path.extend([lower.outer, lower.tangent, lower.tip]);
            if gap <= 0. {
                parts.push(std::mem::take(&mut path));
            }
            std::mem::swap(&mut upper.tip[2], &mut upper.tangent[2]);
            path.extend([upper.tip, upper.tangent, upper.outer]);
        }
        path.extend([[at(n - 2)[0] - d, ceiling, 0.], [wall, ceiling, 0.]]);
        parts.push(path);
        if !safe {
            return Some(Err(
                "World writeback cannot preserve a channel opening".into()
            ));
        }
        Some(Ok(parts
            .into_iter()
            .map(|rows| {
                let mut ring = Polyline::new_closed();
                for row in rows {
                    let [x, y, k] = turn(row, 4 - rot);
                    ring.add(x, y, k);
                }
                (ring, false, 0.)
            })
            .collect()))
    }

    // A preceding inset leaves two quarter circles and a straight
    // connector. Require an exact square at both ends: the connector
    // fixes the width, while the old radius affects only the new cut.
    fn fillets(
        e: Row,
        lower: Row,
        upper: Row,
        f: Row,
        eps: f64,
        projected: Option<&Neck>,
    ) -> Option<f64> {
        let radius = projected.map_or(e[0] - lower[0], |n| n.radius);
        let quarter = -std::f64::consts::FRAC_PI_8.tan();
        // bounded() can shorten a tangent join by eight relative ulps
        // to keep its whole sweep inside the tip. Accept that inward
        // rounding without increasing the outward overshoot budget.
        let fillet = |k: f64| {
            (quarter - f64::EPSILON..=quarter * (1. - 8. * f64::EPSILON) + f64::EPSILON)
                .contains(&k)
        };
        let exact = |a: f64, b: f64| checked_translation(a, 0., -b, 0.) == ([radius, 0.], [0.; 2]);
        if radius <= 0.
            || (projected.is_none()
                && (!exact(e[0], lower[0]) || !exact(lower[1], e[1]) || !exact(f[1], upper[1])))
            || lower[0] != upper[0]
            || lower[1] >= upper[1]
            || lower[2] != 0.
            || !fillet(e[2])
            || !fillet(upper[2])
            || 64. * f64::EPSILON * radius > eps
        {
            return None;
        }
        Some(radius)
    }

    fn build(
        rows: &[Row],
        start: usize,
        rot: usize,
        d: f64,
        eps: f64,
        origin: [f64; 2],
        projected: Option<&Profile>,
    ) -> Option<Result<Rings, String>> {
        let n = rows.len();
        let at = |j: usize| rows[(start + j) % n];
        let rounded = at(3)[2] < 0.;
        let stride = if rounded { 6 } else { 4 };
        if (n - 4) % stride != 0 {
            return None;
        }
        let wall = at(0)[0];
        let x = wall + d;
        let mut path = Vec::new();
        let mut parts = Vec::new();
        let mut safe = true;
        let mut near = false;
        // A terminal bay loses its outside edge at height 2d. Beyond
        // that point the end wall clips the adjacent radius join; a
        // wedge can survive even when the neighbouring neck is closed.
        let ends = projected.map_or_else(
            || {
                [1, n - 3].map(|j| {
                    difference(at(j + 1)[1], at(j)[1])
                        .plus(&difference(2. * d, 0.), -1.)
                        .value()
                })
            },
            |profile| profile.ends,
        );
        let mut short_end = false;
        let trimmed = ends.map(|g| g <= eps);
        for i in (0..n).step_by(stride) {
            let end = i + 4 == n;
            let [a, b, c, e] = [i, i + 1, i + 2, i + 3].map(at);
            let f = if end { at(0) } else { at(i + stride) };
            if a[2] != 0.
                || c[2] != 0.
                || ((end || !rounded) && e[2] != 0.)
                || !(-1.0..=0.).contains(&b[2])
                || a[1] != b[1]
                || b[0] != c[0]
                || c[1] != e[1]
                || e[0] != f[0]
                || (i + 4 < n && f[1] <= e[1])
            {
                return None;
            }
            let half = (c[1] - b[1]) * 0.5;
            let k = -b[2];
            let lo = b[1] + d;
            let hi = c[1] - d;
            let limit = (if i == 0 { x } else { a[0] }).max(if end { x } else { e[0] });
            let margin = eps + 16. * f64::EPSILON * b[0].abs().max(half).max(limit.abs());
            let terminal = i == 0 || end;
            let trim = terminal && trimmed[usize::from(end)];
            // A straight end has a certified full length. Applying a
            // tolerance to each half would lose valid edges in (eps,2eps].
            let straight_end = terminal && k == 0.;
            if b[0] - k * half - d <= limit + margin
                || (trim && (k != 0. || half <= 0.))
                || (!trim && !straight_end && half <= d + margin)
                || (!trim && straight_end && hi <= lo)
            {
                return None;
            }
            if straight_end {
                let g = ends[usize::from(end)];
                near |= g <= 8. * eps;
                short_end |= trim && g > 0.;
            }
            if i == 0 {
                path.push([x, lo, 0.]);
            }
            // The horizontal line meets the expanded side circle at
            // sqrt(cx虏 + 2d*(r+half)) from its centre. Rationalize the
            // retreat to avoid subtracting large radii for shallow arcs.
            let (offset, bulge) = if k == 0. {
                (d, 0.)
            } else {
                let r = half * (1. + k * k) / (2. * k);
                let cx = half * (1. - k * k) / (2. * k);
                let shift = 2. * d * (r + half);
                let run = (cx * cx + shift).sqrt();
                (shift / (run + cx), -(half - d) / (r + d + run))
            };
            if !trim {
                path.push([b[0] - offset, lo, bulge]);
                path.push([b[0] - offset, hi, 0.]);
            }
            if end {
                if !path.is_empty() {
                    path.push([x, hi, 0.]);
                    parts.push(path);
                }
                break;
            }
            let projection = projected.map(|profile| &profile.necks[i / stride]);
            let (neck, bottom, top, radius) = if rounded {
                let (lower, upper) = (at(i + 4), at(i + 5));
                let r = fillets(e, lower, upper, f, eps, projection)?;
                (lower[0], lower[1], upper[1], r + d)
            } else {
                (e[0], e[1], f[1], d)
            };
            let gap = projection.map_or_else(
                || {
                    difference(neck, wall)
                        .plus(&difference(2. * d, 0.), -1.)
                        .value()
                },
                |v| v.gap,
            );
            if gap <= -radius {
                return None;
            }
            // A rounded quarter turn can overshoot the tangent line
            // by O(radius * ulp^2). Do not certify a smaller opening.
            if rounded && gap > 0. && gap <= radius * (16. * f64::EPSILON).powi(2) {
                return Some(Err(
                    "World writeback cannot preserve a channel opening".into()
                ));
            }
            near |= gap.abs() <= 8. * eps;
            let h = (-gap).max(0.);
            let cut = (h * (2. * radius - h)).sqrt();
            let tip = if gap > 0. { neck - d } else { x };
            let join = if h == 0. {
                -std::f64::consts::FRAC_PI_8.tan().next_down()
            } else {
                -(radius - h) / (radius + cut + (radius - h).hypot(radius + cut))
            };
            let lower = [tip, bottom - cut];
            let upper = [tip, top + cut];
            // Clip from the other end of the quarter turn as well.
            // Use the product form near tangency, where the cut moves
            // by the square root of the end-wall penetration.
            let mut flank = |end: usize, outer: bool, y: f64| {
                if !outer || !trimmed[end] {
                    return Some(Some([e[0], y, join]));
                }
                let depth = (-ends[end]).max(0.);
                if depth >= radius {
                    return None;
                }
                let retreat = (depth * (2. * radius - depth)).sqrt();
                let start_x = e[0] - retreat;
                if gap <= 0. && !rounded && ends[end] <= 0. {
                    let alive = match projected {
                        Some(profile) => profile.corners[end],
                        None => Some(corner_clear(
                            difference(e[0], wall),
                            if end == 0 {
                                difference(bottom, at(0)[1])
                            } else {
                                difference(at(n - 1)[1], top)
                            },
                            &difference(1., 0.),
                            d,
                        )),
                    };
                    if alive == Some(false) {
                        return Some(None);
                    }
                }
                if start_x <= tip + margin {
                    // Do not hand a potentially positive but unwritable
                    // sliver to clipping, which can return a partial set.
                    short_end = true;
                    return Some(None);
                }
                let angle = (radius - h).atan2(cut) - retreat.atan2(radius - depth);
                let k = if depth == 0. {
                    join
                } else {
                    -(0.25 * angle).tan()
                };
                (k < 0.).then_some(Some([
                    start_x,
                    if end == 0 {
                        at(0)[1] + d
                    } else {
                        at(n - 1)[1] - d
                    },
                    k,
                ]))
            };
            let mut left = flank(0, i == 0, hi)?;
            let mut right = flank(1, i + stride + 4 == n, f[1] + d)?;
            for shift in [[0.; 2], origin] {
                safe &= (projected.is_some() || gap <= 0. || tip + shift[0] > x + shift[0])
                    && lower[1] + shift[1] < upper[1] + shift[1];
                // Keep the entire join on the interior side of its tip,
                // including after world-coordinate rounding.
                for (t, side) in [(lower, &mut left), (upper, &mut right)] {
                    let Some(side) = side else {
                        continue;
                    };
                    if let Some(k) =
                        arc_chain::bounded(t, [side[0], side[1]], shift, [0., 1.], side[2])
                    {
                        safe &= (k - side[2]).abs() * radius <= eps / 8.;
                        side[2] = k;
                    } else {
                        safe = false;
                    }
                }
            }
            if let Some(left) = left {
                path.push(left);
                path.push([tip, lower[1], 0.]);
                if gap <= 0. {
                    parts.push(std::mem::take(&mut path));
                }
            } else {
                path.clear();
            }
            if let Some(right) = right {
                path.push([tip, upper[1], right[2]]);
                path.push([right[0], right[1], 0.]);
            }
        }
        // Keep the exact straight supports on intermediate insets too.
        // General clipping can perturb one end of the long wall by an
        // ulp before any neck reaches its splitting distance.
        if !near && !(rounded && safe) {
            return None;
        }
        if short_end {
            return Some(Err("World writeback collapsed a boundary edge".into()));
        }
        if !safe {
            return Some(Err(
                "World writeback cannot preserve a channel opening".into()
            ));
        }
        Some(Ok(parts
            .into_iter()
            .map(|part| {
                let mut out = Polyline::new_closed();
                for row in part {
                    let [a, b, k] = turn(row, 4 - rot);
                    out.add(a, b, k);
                }
                (out, false, 0.)
            })
            .collect()))
    }
}

// A reflex join cuts an opposing wall at sqrt(2*d*h-h*h) from the
// tangency point. Even exact source localization is insufficient if
// applying the normal displacement loses the last bit of the gap h.
pub(super) fn rounded_wall_contact(p: &Polyline, d: f64) -> bool {
    if !p.iter_vertexes().any(|v| v.bulge < 0.) {
        return false;
    }
    let wall = |(a, b): (PlineVertex, PlineVertex)| {
        if a.bulge != 0. {
            return None;
        }
        if a.x == b.x {
            Some((true, a.x, a.y, b.y))
        } else if a.y == b.y {
            Some((false, a.y, -a.x, -b.x))
        } else {
            None
        }
    };
    for (vertical, x, a, b) in p.iter_segments().filter_map(wall) {
        let shift = d.copysign(a - b);
        if checked_translation(x, 0., shift, 0.).1[0] == 0. {
            continue;
        }
        for (axis, y, c, e) in p.iter_segments().filter_map(wall) {
            if axis != vertical
                || (a < b) == (c < e)
                || a.min(b).max(c.min(e)) >= a.max(b).min(c.max(e))
            {
                continue;
            }
            let grid = 8. * f64::EPSILON * x.abs().max(y.abs()).max(d);
            if ((y - x) - 2. * shift).abs() <= grid {
                return true;
            }
        }
    }
    false
}

// Enclose each minor arc by its chord box padded by the sagitta. The
// L1 chord length and outward rounding keep the bound conservative even
// for shallow arcs whose radius cannot be computed accurately.
#[derive(Clone, Copy)]
struct InsetBounds {
    lo: [f64; 2],
    hi: [f64; 2],
}

impl InsetBounds {
    fn empty() -> Self {
        Self {
            lo: [f64::INFINITY; 2],
            hi: [f64::NEG_INFINITY; 2],
        }
    }

    fn extend(&mut self, other: &Self) {
        for i in 0..2 {
            self.lo[i] = self.lo[i].min(other.lo[i]);
            self.hi[i] = self.hi[i].max(other.hi[i]);
        }
    }

    fn include(&mut self, rows: &[[f64; 3]], eps: f64) -> Option<()> {
        for (a, b) in rows.iter().zip(rows.iter().cycle().skip(1)) {
            if !(-1.0..=1.0).contains(&a[2]) {
                return None;
            }
            let span = |i: usize| (a[i] - b[i]).abs().next_up();
            let length = (span(0) + span(1)).next_up();
            let sag = (length * a[2].abs()).next_up() * 0.5;
            let pad = (sag.next_up() + eps).next_up();
            for i in 0..2 {
                self.lo[i] = self.lo[i].min((a[i].min(b[i]) - pad).next_down());
                self.hi[i] = self.hi[i].max((a[i].max(b[i]) + pad).next_up());
            }
        }
        Some(())
    }

    fn separate(&self, other: &Self) -> bool {
        (0..2).any(|i| self.hi[i] < other.lo[i] || other.hi[i] < self.lo[i])
    }
}

// An erosion cannot join disjoint filled regions. When a shared frame
// loses precision, try independent frames only after proving
// that no group can contain any other. Keep each original
// winding, and check separation again including the world-space results.
pub(super) fn separated_insets(
    request: &Request,
    origin: [f64; 2],
) -> Option<Result<ResultGeometry, String>> {
    let eps = request.tolerance;
    // Keep compatible rings together. Recentring every large corner
    // separately can perturb the radius of a very short seam on writeback.
    let mut sensitive = 0u64;
    for (index, rows) in request.contours.iter().enumerate() {
        // Exact integer vertices do not guarantee that the endpoints
        // of the new arcs fit the translated grid. Keep a small local
        // pocket on its finer grid when a distant tree dominates it.
        if rows.len() < 3 || !(rows.iter().all(|v| v[2] < 0.) || rows.iter().all(|v| v[2] == 0.)) {
            continue;
        }
        let limit = eps / (32. * f64::EPSILON);
        let anchor = rows[0];
        let small = rows
            .iter()
            .all(|v| (0..2).all(|i| (v[i] - anchor[i]).abs() <= limit));
        let loses_precision = rows.iter().any(|v| {
            let (local, err) = checked_translation(v[0], v[1], -origin[0], -origin[1]);
            err != [0.; 2] || (small && local[0].abs().max(local[1].abs()) > limit)
        });
        if loses_precision {
            sensitive |= 1u64 << index;
        }
    }
    if sensitive == 0 {
        return None;
    }
    // Overlap of two conservative boxes only says these rings need
    // joint validation. Merge their boxes, including any newly covered
    // neighbours, without pulling unrelated distant trees into the frame.
    let mut clusters: Vec<(u64, InsetBounds)> = Vec::new();
    for (i, rows) in request.contours.iter().enumerate() {
        let mut b = InsetBounds::empty();
        b.include(rows, eps)?;
        let mut mask = 1u64 << i;
        while let Some(j) = clusters.iter().position(|(_, other)| !b.separate(other)) {
            let (members, other) = clusters.swap_remove(j);
            b.extend(&other);
            mask |= members;
        }
        clusters.push((mask, b));
    }
    if clusters.len() < 2 {
        return None;
    }
    // Compatible regions may keep the common frame if its box still
    // excludes every local group. This preserves short arc radii when
    // opposite corners have equal scale but different local origins.
    let mut common = InsetBounds::empty();
    let mut compatible = 0;
    for (mask, b) in &clusters {
        if mask & sensitive == 0 {
            common.extend(b);
            compatible |= mask;
        }
    }
    let subset = |mask: u64| Request {
        operation: request.operation.clone(),
        distance: request.distance,
        tolerance: eps,
        contours: request
            .contours
            .iter()
            .enumerate()
            .filter(|(j, _)| mask & (1u64 << j) != 0)
            .map(|(_, c)| c.clone())
            .collect(),
    };
    if compatible != 0
        && clusters
            .iter()
            .all(|(m, b)| m & sensitive == 0 || common.separate(b))
    {
        // Removing a remote cluster can move the bounding-box centre.
        // A decimal coordinate exact in the original frame need not
        // survive the new translation. Keep the independent boxes then.
        let group = subset(compatible);
        let [x, y] = source_origin(&group, group.distance).ok()?;
        if group
            .contours
            .iter()
            .flatten()
            .all(|v| checked_translation(v[0], v[1], -x, -y).1 == [0.; 2])
        {
            clusters.retain(|(m, _)| *m & sensitive != 0);
            clusters.push((compatible, common));
        }
    }
    let mut bounds: Vec<_> = clusters.iter().map(|(_, b)| *b).collect();
    let mut contours = Vec::new();
    let mut vertices = 0;
    let mut validation = Validation {
        escalation_level: 3,
        max_translation_error: 0.,
    };
    for (i, (mask, _)) in clusters.into_iter().enumerate() {
        // A single eroding shell cannot acquire a hole. The common
        // group, however, can contain a whole validated nesting tree.
        let single = mask.count_ones() == 1;
        let part = subset(mask);
        let origin = source_origin(&part, part.distance).ok()?;
        let result = match local_geometry(part, request.distance, origin, false) {
            Ok(r) => r,
            Err(e) => return Some(Err(e)),
        };
        let proof = result.validation?;
        validation.escalation_level = validation.escalation_level.max(proof.escalation_level);
        validation.max_translation_error = validation
            .max_translation_error
            .max(proof.max_translation_error);
        for ring in result.contours {
            if single && ring.hole {
                return None;
            }
            bounds[i].include(&ring.vertices, eps)?;
            vertices += ring.vertices.len();
            contours.push(ring);
            if vertices > MAX_OUTPUT_VERTICES || contours.len() > MAX_OUTPUT_LOOPS {
                return Some(Err("Result exceeds the contour or vertex limit".into()));
            }
        }
        if !bounds[..i].iter().all(|other| bounds[i].separate(other)) {
            return None;
        }
    }
    let mut total = Expansion::default();
    for c in &contours {
        total.add(c.area);
    }
    let area = total.value();
    (area.is_finite() && area >= 0.).then_some(Ok(ResultGeometry {
        contours,
        area,
        validation: Some(validation),
    }))
}

// A long straight base can move a cluster of small arcs millions of
// units from zero. Even if input translation is exact, the new endpoints
// would be rounded on that remote grid. Compare the largest coordinate
// relative to its own chord length, so a distant ancestor with much
// larger arcs cannot hide this loss. All source translations still go
// through the exactness check.
pub(super) fn arc_origin(mut mid: [f64; 2], rings: &[Vec<[f64; 3]>], d: f64, eps: f64) -> [f64; 2] {
    let mut local = [0.0_f64; 2];
    let mut world = [0.0_f64; 2];
    let mut at_risk = [false; 2];
    for rows in rings {
        if !rows.iter().any(|v| v[2] == 0.) {
            continue;
        }
        for (a, b) in rows.iter().zip(rows.iter().cycle().skip(1)) {
            let direction = if rings.len() == 1 { d } else { a[2] * d };
            if a[2] == 0. || direction >= 0. {
                continue;
            }
            let chord = (a[0] - b[0]).hypot(a[1] - b[1]);
            for i in 0..2 {
                let shifted = (a[i] - mid[i]).abs().max((b[i] - mid[i]).abs());
                let original = a[i].abs().max(b[i].abs());
                at_risk[i] |=
                    shifted * (32. * f64::EPSILON) > eps && original * (32. * f64::EPSILON) <= eps;
                local[i] = local[i].max(shifted / chord);
                world[i] = world[i].max(original / chord);
            }
        }
    }
    for i in 0..2 {
        if at_risk[i] && world[i] < local[i] {
            mid[i] = 0.;
        }
    }
    notches::wall_frame(mid, rings, d, eps)
}

// A distant first vertex can round two distinct arc endpoints to the
// same translated point. Sum the unshifted products and their residuals
// separately from the circular segments. The sign then does not depend
// on which vertex of a moving source happens to be listed first.
pub(super) fn source_area(p: &Polyline) -> f64 {
    segment_area(p.iter_segments())
}

fn segment_area(segments: impl Iterator<Item = (PlineVertex, PlineVertex)>) -> f64 {
    let mut twice = Expansion::default();
    for (a, b) in segments {
        chord_area(&mut twice, a.x, a.y, b.x, b.y);
        if a.bulge != 0. {
            twice.add(circular_segment_twice(a, b));
        }
    }
    twice.value() * 0.5
}

fn chord_area(twice: &mut Expansion, x: f64, y: f64, u: f64, v: f64) {
    for (a, b) in [(x, v), (-y, u)] {
        let product = a * b;
        twice.add(a.mul_add(b, -product));
        twice.add(product);
    }
}

// A long inclined strip has nearly equal shoelace products even after
// localization. Accumulate the product residuals of the emitted vertices,
// including any corrections made by the world writeback pass.
pub(super) fn written_area(rows: &[[f64; 3]]) -> f64 {
    let vertices = rows.iter().map(|&[x, y, k]| PlineVertex::new(x, y, k));
    segment_area(vertices.clone().zip(vertices.cycle().skip(1)))
}

// The midpoint of a CAD arc is affine in the bulge. In particular an
// axial extremum must not drift across a wall during subdivision.
pub(super) fn major_midpoint(a: [f64; 3], b: [f64; 3]) -> [f64; 2] {
    let k = difference(a[2], 0.);
    std::array::from_fn(|i| {
        let delta = difference(b[1 - i], a[1 - i]);
        0.5 * difference(a[i], -b[i])
            .plus(&k.product(&delta), [1., -1.][i])
            .value()
    })
}

// Subdivision cannot introduce a second extremum just past the
// midpoint. Round the half-bulge toward the chord if 2s/(1-s虏)
// would exceed the input sweep.
pub(super) fn half_bulge(b: f64) -> f64 {
    let mut s = b.abs() / (1. + b.hypot(1.));
    let k = difference(b.abs(), 0.);
    loop {
        let t = difference(s, 0.);
        let residual = k
            .product(&difference(1., 0.).plus(&t.product(&t), -1.))
            .plus(&t, -2.);
        if residual.value() >= 0. {
            return s.copysign(b);
        }
        s = s.next_down();
    }
}

fn difference(x: f64, y: f64) -> Expansion {
    let mut e = Expansion::default();
    e.add(x);
    e.add(-y);
    e
}

// A polygon contained in a closed strip no wider than twice the
// erosion distance cannot leave a positive-area region. Test the
// longest side first, then other possible supporting lines. The
// floating filter may skip a support, but only exact products can
// certify extinction, including equality on an inclined strip.
fn collapsed_strip(p: &Polyline, d: f64) -> bool {
    let supported = |x: f64| x == 0. || x.abs() >= 2.0_f64.powi(-180);
    if !supported(d)
        || !p
            .iter_vertexes()
            .all(|v| v.bulge == 0. && supported(v.x) && supported(v.y))
    {
        return false;
    }
    let width = difference(2. * d, 0.);
    let width2 = width.product(&width);
    let mut edges: Vec<_> = p
        .iter_segments()
        .filter_map(|s| Edge::new(s).ok())
        .collect();
    edges.sort_unstable_by(|a, b| b.length.total_cmp(&a.length));
    for edge in edges.iter().take(65536 / p.vertex_count()) {
        let (a, b) = (edge.start, edge.end);
        if p.iter_vertexes().any(|v| {
            let h = (v.y - a.y) * edge.ux - (v.x - a.x) * edge.uy;
            h > 2. * d + 16. * f64::EPSILON * edge.length
        }) {
            continue;
        }
        let line = [difference(b.x, a.x), difference(b.y, a.y)];
        let limit = width2.product(&Expansion::norm2(&line));
        if p.iter_vertexes().all(|v| {
            let cross = line[0]
                .product(&difference(v.y, a.y))
                .plus(&line[1].product(&difference(v.x, a.x)), -1.);
            cross.value() >= 0. && cross.product(&cross).plus(&limit, -1.).value() <= 0.
        }) {
            return true;
        }
    }
    false
}

pub(super) fn has_shallow_arc(ring: &Polyline) -> bool {
    ring.iter_vertexes()
        .any(|v| v.bulge != 0. && v.bulge.abs() < 1e-8)
}

// An earlier step may produce a pocket with native bulges below the
// clipping library's line threshold. These must bypass the clipper.
pub(super) fn shallow_pocket(rows: &[[f64; 3]], distance: f64) -> bool {
    rows.iter().any(|v| v[2] != 0. && v[2].abs() < 1e-8)
        && rows
            .iter()
            .all(|v| v[2] == 0. || (v[2] * distance > 0. && v[2].abs() < 0.5))
}

// Each minor arc stays within half the chord length times |bulge| of its
// chord. Outward rounding bounds both dimensions of the entire face.
pub(super) fn vanishing_arcs(rows: &[[f64; 3]], distance: f64) -> bool {
    if !rows.iter().any(|v| v[2] != 0.)
        || !rows
            .iter()
            .all(|v| v[2] == 0. || (v[2] * distance > 0. && v[2].abs() < 1e-8))
    {
        return false;
    }
    let span = |axis: usize| {
        let lo = rows.iter().map(|v| v[axis]).fold(f64::INFINITY, f64::min);
        let hi = rows
            .iter()
            .map(|v| v[axis])
            .fold(f64::NEG_INFINITY, f64::max);
        (hi - lo).next_up()
    };
    let (w, h) = (span(0), span(1));
    let padding = ((w + h).next_up() * 1e-8).next_up();
    (w.min(h) + padding).next_up() < 2. * distance.abs()
}

// The upstream clipping predicates include fixed thresholds on products of
// lengths. Tiny contours can consequently lose islands even when every source
// edge is many tolerances long. Normalize small features *before* clipping.
// Scale the length budget, the distance and every coordinate by the same
// exact power of two. Keep headroom for large coordinates and arc calculations.
pub(super) fn scale_for(input: &[Polyline], distance: f64, eps: f64) -> f64 {
    feature_scale(input, distance, eps, distance.abs())
}

fn feature_scale(input: &[Polyline], distance: f64, eps: f64, mut shortest: f64) -> f64 {
    let mut extent = distance.abs();
    for ring in input {
        for (a, b) in ring.iter_segments() {
            shortest = shortest.min((b.x - a.x).hypot(b.y - a.y));
            extent = extent.max(a.x.abs()).max(a.y.abs());
        }
    }
    let mut factor = 1.0;
    while shortest * factor < 1.0
        && eps * (factor * 2.0) <= 1.0e-3
        && extent * (factor * 2.0) <= MAX_COORDINATE
    {
        factor *= 2.0;
    }
    factor
}

pub(super) fn rescale(ring: &mut Polyline, factor: f64) -> Result<(), String> {
    for i in 0..ring.vertex_count() {
        let a = ring.at(i);
        let (x, y) = (a.x * factor, a.y * factor);
        if !x.is_finite() || !y.is_finite() || x / factor != a.x || y / factor != a.y {
            return Err("Local scale cannot preserve native coordinates".into());
        }
        ring.set(i, x, y, a.bulge);
    }
    Ok(())
}

// Normalize a *copy* for the upstream mixed-curve test. The same scaling
// applies to its coordinate tolerance. Invalid normalization fails closed.
pub(super) fn conditioned_intersects(ring: &Polyline, eps: f64) -> bool {
    let factor = scale_for(std::slice::from_ref(ring), 1.0, eps);
    if factor == 1.0 {
        return self_intersects(ring, eps);
    }
    let mut local = ring.clone();
    rescale(&mut local, factor).is_err() || self_intersects(&local, eps * factor)
}

// Even when moving an endpoint would require rounding, shrinking independent
// disks cannot merge or split. The old clipping path could silently erase a
// strictly positive hole. Compare each original diameter with 2*|distance|
// using an error-free subtraction, before trusting an empty returned set.
fn check_survivors(
    input: &[Polyline],
    output: &[(Polyline, bool, f64)],
    distance: f64,
) -> Result<(), String> {
    let holes = distance > 0.;
    let shells = input.iter().filter(|p| stable_area(*p) > 0.).count();
    if (input.len() == 1 && holes) || shells != if holes { 1 } else { input.len() } {
        return Ok(());
    }
    let mut expected = 0;
    for p in input {
        if holes && stable_area(p) > 0. {
            continue;
        }
        if !cardinal_disk(p) {
            return Ok(());
        }
        let (a, b) = (p.at(0), p.at(1));
        let (x, y) = if a.x == b.x { (a.y, b.y) } else { (a.x, b.x) };
        let ([width, _], [tail, _]) = checked_translation(x.max(y), 0., -x.min(y), 0.);
        let limit = 2. * distance.abs();
        if width > limit || (width == limit && tail > 0.) {
            expected += 1;
        }
    }
    if output.iter().filter(|(_, hole, _)| *hole == holes).count() != expected {
        return Err(
            "Offset result cannot preserve the count of surviving circular boundaries".into(),
        );
    }
    Ok(())
}

fn cardinal_disk(p: &Polyline) -> bool {
    p.vertex_count() == 2
        && p.at(0).bulge.abs() == 1.
        && p.at(0).bulge == p.at(1).bulge
        && (p.at(0).x == p.at(1).x || p.at(0).y == p.at(1).y)
}

// Identify independent expanding disks whose nearest world coordinates
// close a strict gap. An ordinary exact contact must stay a contact.
pub(super) fn rounded_gaps(rings: &Rings, origin: [f64; 2], distance: f64) -> u64 {
    if origin == [0.; 2]
        || rings.len() < 2
        || rings.len() > 64
        || !rings.iter().all(|(p, _, _)| cardinal_disk(p))
    {
        return 0;
    }
    let mut mask = 0u64;
    let mut translated = Vec::new();
    for (i, (p, _, _)) in rings.iter().enumerate() {
        let mut world = p.clone();
        translate(&mut world, origin[0], origin[1]);
        if p.at(0).bulge * distance > 0. {
            for (j, q) in translated.iter().enumerate() {
                if rings[j].0.at(0).bulge * distance > 0.
                    && disks::relation(&world, q) != Some(1)
                    && disks::relation(p, &rings[j].0) == Some(1)
                {
                    mask |= (1 << i) | (1 << j);
                }
            }
        }
        translated.push(world);
    }
    mask
}

// Directed rounding only on the varying coordinate of a diameter.
// Charge the final displacement, including the signed residual from
// nearest rounding before the single, oppositely directed adjustment.
// The normal contact checks still compare every pair after this change.
pub(super) fn round_inward(local: &Polyline, world: &mut Polyline, origin: [f64; 2]) -> f64 {
    let horizontal = local.at(0).y == local.at(1).y;
    let coord = |v: PlineVertex| if horizontal { v.x } else { v.y };
    let mut errors = [[0.; 2]; 2];
    for (i, residual) in errors.iter_mut().enumerate() {
        let a = local.at(i);
        let (_, err) = checked_translation(a.x, a.y, origin[0], origin[1]);
        *residual = err;
        let e = err[usize::from(!horizontal)];
        let v = world.at(i);
        let x = coord(v);
        let low = coord(a) < coord(local.at(1 - i));
        let target = if low && e > 0. {
            x.next_up()
        } else if !low && e < 0. {
            x.next_down()
        } else {
            continue;
        };
        if horizontal {
            world.set(i, target, v.y, v.bulge);
        } else {
            world.set(i, v.x, target, v.bulge);
        }
        residual[usize::from(!horizontal)] += x - target;
    }
    let rows = [0, 1].map(|i| {
        let a = local.at(i);
        [a.x, a.y, a.bulge]
    });
    translation_boundary_error(&rows, &errors)
}

// Multiple cardinal diameters have an exact construction when their shifted
// endpoints are representable. Never round a radius before deciding whether
// two fronts meet: a surviving hole can be far smaller than the stitch epsilon.
// Cover disjoint disks, or one shell with disjoint circular holes. In each set
// of siblings we accept only isolated pairwise overlaps, not triple events.
fn circular_regions(
    input: &[Polyline],
    distance: f64,
    eps: f64,
    level: &mut u8,
) -> Result<Option<Rings>, String> {
    // A single isolated root can be part of a larger decomposition.
    // Keep its exact semicircles so the next step sees the same support.
    if input.is_empty() || !input.iter().all(cardinal_disk) {
        return Ok(None);
    }
    let shells = input.iter().filter(|p| p.at(0).bulge > 0.).count();
    if shells != input.len() && shells != 1 {
        return Ok(None);
    }
    let mut exteriors = Vec::new();
    let mut holes = Vec::new();
    for p in input {
        let (a, b) = (p.at(0), p.at(1));
        let horizontal = a.y == b.y;
        let (x, u) = if horizontal { (a.x, b.x) } else { (a.y, b.y) };
        let delta = a.bulge * distance;
        let fixed = if horizontal { a.y } else { a.x };
        let (ends, error) = checked_translation(x.min(u), x.max(u), -delta, delta);
        let (horizontal, fixed, [lo, hi]) = if error == [0., 0.] {
            (horizontal, fixed, ends)
        } else {
            // Keep the existing frame and its cumulative error ledger
            // for independent islands. The alternate diameter is for a
            // bounded face with shrinking clearance at its holes.
            if shells == input.len() {
                return Ok(None);
            }
            // The common frame can put a diameter end across a power of
            // two. A perpendicular diameter represents exactly the same
            // disk if its center, shifted radius and endpoints are exact.
            let (v, w) = (x.min(u) * 0.5, x.max(u) * 0.5);
            if v * 2. != x.min(u) || w * 2. != x.max(u) {
                return Ok(None);
            }
            let ([center, radius], e) = checked_translation(w, w, v, -v);
            let ([shifted, _], f) = checked_translation(radius, 0., delta, 0.);
            let (other, g) = checked_translation(fixed, fixed, -shifted, shifted);
            if [e, f, g] != [[0.; 2]; 3] {
                return Ok(None);
            }
            (!horizontal, center, other)
        };
        if lo >= hi {
            continue; // At the inradius the regularized disk vanishes.
        }
        let mut ring = Polyline::new_closed();
        for t in [lo, hi] {
            let (x, y) = if horizontal { (t, fixed) } else { (fixed, t) };
            ring.add(x, y, 1.);
        }
        if a.bulge > 0. {
            exteriors.push(ring);
        } else {
            holes.push(ring);
        }
    }

    // Verify the assumed nesting directly before relying on it. Opposite
    // winding alone does not establish which disk contains the other.
    *level = (*level).max(3);
    for (i, a) in input.iter().enumerate() {
        for b in &input[..i] {
            // A single point contact does not change disk parentage.
            let relation = disks::relation(a, b);
            let valid = if a.at(0).bulge == b.at(0).bulge {
                matches!(relation, Some(1 | 2))
            } else if a.at(0).bulge > 0. {
                matches!(relation, Some(4 | 5))
            } else {
                matches!(relation, Some(-4 | -5))
            };
            if !valid {
                return Ok(None);
            }
        }
    }
    if exteriors.is_empty() {
        return Ok(Some(Vec::new()));
    }
    let mut output = Vec::new();
    let (siblings, hole) = if holes.is_empty() {
        (exteriors, false)
    } else {
        let shell = &exteriors[0];
        for child in &holes {
            match disks::relation(shell, child) {
                Some(4 | 5) => (),
                Some(0 | -4 | -5) => return Ok(Some(Vec::new())),
                Some(3) if holes.len() == 1 => {
                    return disks::boolean(
                        &[shell.clone(), child.clone()],
                        "difference",
                        eps,
                        level,
                    )
                }
                _ => return Ok(None),
            }
        }
        output.push((shell.clone(), false, 0.));
        (holes, true)
    };
    let mut paired = vec![false; siblings.len()];
    for (i, a) in siblings.iter().enumerate() {
        for (j, b) in siblings[..i].iter().enumerate() {
            match disks::relation(a, b) {
                Some(1 | 2) => continue,
                Some(3) if !paired[i] && !paired[j] => (),
                _ => return Ok(None),
            }
            let Some(mut union) = disks::boolean(&[a.clone(), b.clone()], "union", eps, level)?
            else {
                return Ok(None);
            };
            let (ring, _, used) = union.pop().ok_or("Empty disk union result")?;
            output.push((ring, hole, used));
            paired[i] = true;
            paired[j] = true;
        }
    }
    for (ring, merged) in siblings.into_iter().zip(paired) {
        if !merged {
            output.push((ring, hole, 0.));
        }
    }
    for (p, hole, _) in &mut output {
        if *hole {
            p.invert_direction_mut();
        }
        if stable_area(p).abs() <= eps * eps
            || p.iter_segments()
                .any(|(a, b)| (a.x - b.x).hypot(a.y - b.y) <= eps)
        {
            return Err(
                "Offset cannot preserve a surviving circular boundary at this tolerance".into(),
            );
        }
    }
    Ok(Some(output))
}

pub(super) fn compute(
    input: &[Polyline],
    distance: f64,
    eps: f64,
    level: &mut u8,
    origin: [f64; 2],
) -> Result<Rings, String> {
    let in_frame = |p: &[Polyline], d, e, l: &mut u8| aligned(p, d, e, l, origin);
    if let Some(output) =
        super::offset_depth::reframe(input, distance, level, eps, origin, in_frame)
    {
        let output = output?;
        if output.iter().any(|item| item.2 > 0.) {
            verify(input, &output, distance, eps)?;
            return Ok(output);
        }
        if verify(input, &output, distance, eps).is_ok() {
            return Ok(output);
        }
    }
    aligned(input, distance, eps, level, origin)
}

fn aligned(
    input: &[Polyline],
    distance: f64,
    eps: f64,
    level: &mut u8,
    origin: [f64; 2],
) -> Result<Rings, String> {
    if let Some(output) = super::offset_depth::decompose(input, distance, level, |p, d, level| {
        simple(p, d, eps, level, origin)
    })? {
        verify(input, &output, distance, eps)?;
        return Ok(output);
    }
    simple(input, distance, eps, level, origin)
}

// Leave rectangles with the exact frame and grid constructions. Other
// straight faces can shrink to a point away from their bounding-box center.
pub(super) fn polygon_face(ring: &Polyline) -> bool {
    if !ring.iter_vertexes().all(|v| v.bulge == 0.) {
        return false;
    }
    ring.vertex_count() != 4
        || (0..4).any(|i| {
            let (a, b, c) = (ring.at(i), ring.at((i + 1) % 4), ring.at((i + 2) % 4));
            (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) != 0.
        })
}

// Intersect shifted supports directly. Intersecting the source lines
// first can put their vertex many orders of magnitude beyond the model.
// Keep the length correction and the determinant until the final division.
struct InsetLine {
    direction: [Expansion; 2],
    height: Expansion,
}

impl InsetLine {
    fn new(a: PlineVertex, b: PlineVertex, distance: &Expansion) -> Self {
        let direction = [difference(b.x, a.x), difference(b.y, a.y)];
        let squared = Expansion::norm2(&direction);
        let mut length = squared.refined_sqrt();
        // A second Newton correction preserves the low part of d*length
        // even when the two remaining supports are almost parallel.
        let residual = squared.plus(&length.product(&length), -1.);
        length.add(residual.value() / (2. * length.value()));
        let height = direction[0]
            .product(&difference(a.y, 0.))
            .plus(&direction[1].product(&difference(a.x, 0.)), -1.)
            .plus(&length.product(distance), 1.);
        Self { direction, height }
    }

    fn meet(&self, other: &Self) -> Option<[Expansion; 2]> {
        let (u, v) = (&self.direction, &other.direction);
        let det = u[0].product(&v[1]).plus(&u[1].product(&v[0]), -1.);
        if det.value() <= 0. {
            return None;
        }
        Some(std::array::from_fn(|i| {
            self.height
                .product(&v[i])
                .plus(&other.height.product(&u[i]), -1.)
                .refined_div(&det)
        }))
    }
}

fn convex_inset(p: &Polyline, d: f64, level: &mut u8) -> Option<Polyline> {
    let n = p.vertex_count();
    let mut corners = Vec::new();
    for i in 0..n {
        let (a, b, c) = (p.at((i + n - 1) % n), p.at(i), p.at((i + 1) % n));
        match turn(a, b, c, level) {
            std::cmp::Ordering::Greater => corners.push(b),
            // Input simplicity rules out a reversal on the same line.
            std::cmp::Ordering::Equal => continue,
            std::cmp::Ordering::Less => return None,
        }
    }
    let n = corners.len();
    if n < 3 {
        return None;
    }
    *level = (*level).max(3);
    let distance = difference(d, 0.);
    let edges: Vec<_> = (0..n)
        .map(|i| InsetLine::new(corners[i], corners[(i + 1) % n], &distance))
        .collect();
    let vertices = contracted_cycle(
        n,
        |i, j| edges[i].meet(&edges[j]),
        |i, a, b| {
            let dir = &edges[i].direction;
            let axis = usize::from(dir[0].value().abs() < dir[1].value().abs());
            let span = b[axis].clone().plus(&a[axis], -1.).value() * dir[axis].value().signum();
            span.is_finite().then_some(span > 0.)
        },
    )?;
    let mut out = Polyline::new_closed();
    for (_, v) in vertices {
        out.add(v[0].value(), v[1].value(), 0.);
    }
    (stable_area(&out) > 0.).then_some(out)
}

// Return each surviving support with its leading corner. For a reversed
// side the intersection of its two neighbours' half-planes already
// satisfies this side, provided the new turn is positive. Revisit only
// these neighbours. A vanished triangle leaves no positive area.
fn contracted_cycle<T>(
    n: usize,
    meet: impl Fn(usize, usize) -> Option<T>,
    advances: impl Fn(usize, &T, &T) -> Option<bool>,
) -> Option<Vec<(usize, T)>> {
    let mut prev: Vec<_> = (0..n).map(|i| (i + n - 1) % n).collect();
    let mut next: Vec<_> = (0..n).map(|i| (i + 1) % n).collect();
    let mut vertices = (0..n)
        .map(|i| meet(prev[i], i))
        .collect::<Option<Vec<_>>>()?;
    let mut pending: Vec<_> = (0..n).collect();
    let mut remaining = n;
    while let Some(i) = pending.pop() {
        if next[i] == i {
            continue;
        }
        let (a, b) = (prev[i], next[i]);
        if !advances(i, &vertices[i], &vertices[b])? {
            if remaining == 3 {
                return Some(Vec::new());
            }
            // Both neighbours made strict left turns with i. If their
            // combined turn is now >= pi, the interval they allow on
            // parallels of i can only shrink further into its half-plane.
            // Its width on i is already nonpositive. Here (unlike the
            // initial source check) a nonpositive turn proves extinction.
            let Some(corner) = meet(a, b) else {
                return Some(Vec::new());
            };
            vertices[b] = corner;
            next[i] = i;
            next[a] = b;
            prev[b] = a;
            remaining -= 1;
            pending.extend([a, b]);
        }
    }
    Some(
        vertices
            .into_iter()
            .enumerate()
            .filter(|(i, _)| next[*i] != *i)
            .collect(),
    )
}

// A capsule is the closed r-neighborhood of a nonzero segment. Its
// inward parallels have exactly the same spine until the inradius,
// at which the regularized interior vanishes. In a band between two
// such boundaries, erosion decreases the outer radius and increases
// the inner one. This identity is independent of the nesting depth.
mod capsule {
    use super::*;

    type XY = [f64; 2];
    struct Capsule {
        spine: [XY; 2],
        normal: XY,
        radius: f64,
        hole: bool,
    }

    // Decline the shortcut unless each construction is exact on the
    // binary grid. The general clipper remains available otherwise.
    // Components above 2^-400 have no product bits below 2^-904.
    // This is only an arithmetic filter, never a geometric tolerance.
    fn safe(x: f64) -> bool {
        x == 0. || x.abs() >= 2.0_f64.powi(-400)
    }

    fn add(a: XY, b: XY) -> Option<XY> {
        let (p, e) = checked_translation(a[0], a[1], b[0], b[1]);
        (e == [0.; 2] && p.into_iter().all(safe)).then_some(p)
    }
    fn neg(a: XY) -> XY {
        [-a[0], -a[1]]
    }
    fn cross(a: XY, b: XY) -> f64 {
        difference(a[0], 0.)
            .product(&difference(b[1], 0.))
            .plus(&difference(a[1], 0.).product(&difference(b[0], 0.)), -1.)
            .value()
    }
    fn norm_is(v: XY, radius: f64) -> bool {
        let r = difference(radius, 0.);
        Expansion::norm2(&v.map(|x| difference(x, 0.)))
            .plus(&r.product(&r), -1.)
            .value()
            == 0.
    }

    fn read(p: &Polyline) -> Option<Capsule> {
        if p.vertex_count() != 4 {
            return None;
        }
        let first = usize::from(p.at(0).bulge != 0.);
        let [a, b, c, d] = [0, 1, 2, 3].map(|i| p.at((first + i) % 4));
        if a.bulge != 0. || c.bulge != 0. || b.bulge.abs() != 1. || d.bulge != b.bulge {
            return None;
        }
        let [a, b, c, d] = [a, b, c, d].map(|v| [v.x, v.y]);
        let m = add(a, d)?.map(|x| x / 2.);
        let n = add(b, c)?.map(|x| x / 2.);
        let normal = add(a, neg(m))?;
        let axis = add(n, neg(m))?;
        // Both diameters agree, and both lines are tangent to both
        // caps. The signed turn also excludes inward-facing half arcs.
        if normal != add(b, neg(n))?
            || cross(axis, [-normal[1], normal[0]]) != 0.
            || cross(normal, axis).signum() != p.at((first + 1) % 4).bulge
            || m == n
        {
            return None;
        }
        let radius = normal[0].hypot(normal[1]);
        if radius <= 0. || !norm_is(normal, radius) {
            return None;
        }
        Some(Capsule {
            spine: [m, n],
            normal,
            radius,
            hole: p.at((first + 1) % 4).bulge < 0.,
        })
    }

    impl Capsule {
        fn shifted(&self, distance: f64) -> Option<(Polyline, bool, f64)> {
            let delta = if self.hole { -distance } else { distance };
            let r = add([self.radius, 0.], [delta, 0.])?[0];
            let v = self.normal.map(|x| (x / self.radius) * r);
            if r <= 0. || !v.into_iter().all(safe) || cross(v, self.normal) != 0. || !norm_is(v, r)
            {
                return None;
            }
            let [m, n] = self.spine;
            let mut p = Polyline::new_closed();
            let k = if self.hole { -1. } else { 1. };
            for ([x, y], b) in [
                (add(m, v)?, 0.),
                (add(n, v)?, k),
                (add(n, neg(v))?, 0.),
                (add(m, neg(v))?, k),
            ] {
                p.add(x, y, b);
            }
            Some((p, self.hole, 0.))
        }
    }

    pub(super) fn matches(p: &Polyline) -> bool {
        read(p).is_some()
    }

    pub(super) fn offset(input: &[Polyline], distance: f64) -> Option<Rings> {
        match input {
            [p] => {
                let a = read(p)?;
                if a.hole {
                    return None;
                }
                if a.radius <= -distance {
                    return Some(Vec::new());
                }
                Some(vec![a.shifted(distance)?])
            }
            [p, q] if distance < 0. => {
                let (a, b) = (read(p)?, read(q)?);
                let (outer, inner) = if a.hole { (b, a) } else { (a, b) };
                if outer.hole
                    || !inner.hole
                    || outer.radius <= inner.radius
                    || (outer.spine != inner.spine
                        && outer.spine != [inner.spine[1], inner.spine[0]])
                {
                    return None;
                }
                if difference(outer.radius, inner.radius)
                    .plus(&difference(distance, -distance), 1.)
                    .value()
                    <= 0.
                {
                    return Some(Vec::new());
                }
                Some(vec![outer.shifted(distance)?, inner.shifted(distance)?])
            }
            _ => None,
        }
    }

    #[test]
    fn exact_capsules_do_not_absorb_almost_parallel_or_almost_circular_edges() {
        let shape = |x, r: f64, k| {
            let mut p = Polyline::new_closed();
            p.add(-2., -r, 0.);
            p.add(2., -r, k);
            p.add(x, r, 0.);
            p.add(-2., r, k);
            p
        };
        assert!(matches(&shape(2., 4., 1.)));
        assert!(!matches(&shape(2.0_f64.next_up(), 4., 1.)));
        assert!(!matches(&shape(2., 4., 1.0_f64.next_down())));
        assert!(!matches(&shape(2., 4., -1.)));
        let outside = shape(2., 4., 1.);
        let mut inside = shape(2., 2., 1.);
        inside.invert_direction_mut();
        let band = [outside, inside];
        assert!(offset(&band, -1.).unwrap().is_empty());
        assert_eq!(offset(&band, -1. + 2.0_f64.powi(-30)).unwrap().len(), 2);
        let mut other = Polyline::new_closed();
        other.add(-1., 2., 0.);
        other.add(1., 2., -1.);
        other.add(1., -2., 0.);
        other.add(-1., -2., -1.);
        assert!(offset(&[shape(2., 4., 1.), other], -1.).is_none());
    }
}

pub(super) fn capsule_face(p: &Polyline) -> bool {
    capsule::matches(p)
}

pub(super) fn minor_lens(p: &Polyline) -> bool {
    p.vertex_count() == 2
        && p.at(0).bulge * p.at(1).bulge > 0.
        && p.iter_vertexes().all(|v| v.bulge.abs() <= 1.)
        && !cardinal_disk(p)
}

// Two minor arcs bound the intersection of their disks. With half
// chord h and bulges k, q, the inradius is h*(k+q)/2. Erosion commutes
// with intersection. Subtracting the two circle equations shifts the
// common chord by d*(k-q)/(k+q) towards the first tip. This leaves
// sagittas k*u and q*u with u=h-2d/(k+q). Rationalize u: a previous
// inset can leave either bulge one ulp short of a semicircle.
fn inset_lens(p: &Polyline, d: f64, eps: f64) -> Result<Rings, String> {
    let (a, b) = (p.at(0), p.at(1));
    let (k, q) = (a.bulge, b.bulge);
    let v = vector(a, b);
    let square = Expansion::norm2(&v);
    let scale = difference(k, -q);
    let limit = difference(4. * d, 0.);
    let power = square
        .product(&scale.product(&scale))
        .plus(&limit.product(&limit), -1.);
    if power.value() <= 0. {
        return Ok(Vec::new());
    }
    let length = square.refined_sqrt();
    let sum = scale.value();
    let u = power.value() / (2. * sum * (length.value() * sum + 4. * d));
    let half = (u * (u + 2. * d * k.mul_add(-q, 1.) / sum)).sqrt();
    if !(2. * half > eps && half.is_finite()) {
        return Err("World writeback collapsed a boundary edge".into());
    }
    let shift = difference(k, q)
        .product(&difference(d, 0.))
        .refined_div(&scale);
    let midpoint = [
        difference(a.x * 0.5, -b.x * 0.5).plus(&v[1].product(&shift).refined_div(&length), 1.),
        difference(a.y * 0.5, -b.y * 0.5).plus(&v[0].product(&shift).refined_div(&length), -1.),
    ];
    let delta = v.map(|u| u.product(&difference(half, 0.)).refined_div(&length));
    let mut out = Polyline::new_closed();
    let mut rounding = 0.0_f64;
    for (sign, bulge) in [(-1., k), (1., q)] {
        let component = |i: usize| {
            let mut coord = midpoint[i].clone().plus(&delta[i], sign);
            let x = coord.value();
            coord.add(-x);
            (x, coord.value())
        };
        let (x, dx) = component(0);
        let (y, dy) = component(1);
        rounding = rounding.max(dx.hypot(dy));
        out.add(x, y, bulge * (u / half).min(1.));
    }
    let cost = 2. * rounding + 16. * f64::EPSILON * half;
    if cost > eps || source_area(&out) <= eps * eps {
        return Err("Offset cannot preserve a surviving lens at this tolerance".into());
    }
    Ok(vec![(out, false, cost)])
}

fn simple(
    input: &[Polyline],
    distance: f64,
    eps: f64,
    level: &mut u8,
    origin: [f64; 2],
) -> Result<Rings, String> {
    if let Some(result) = freeform::pair(input, distance, eps, origin, level) {
        return result;
    }
    if distance < 0. && input.len() >= 2 {
        if let Some(band) =
            arc_chain::junction::band(input, -distance, eps, origin, level, |level| {
                simple_other(input, distance, eps, level, origin)
            })
        {
            let rings = band?;
            verify(input, &rings, distance, eps)?;
            return Ok(rings);
        }
    }
    simple_other(input, distance, eps, level, origin)
}

fn simple_other(
    input: &[Polyline],
    distance: f64,
    eps: f64,
    level: &mut u8,
    origin: [f64; 2],
) -> Result<Rings, String> {
    if let Some(result) = freeform::priority(input, -distance, eps, origin, level) {
        return result;
    }
    let baseline = simple_raw(input, distance, eps, level, origin, false);
    // Only retry failed side contacts. Leave every successful construction
    // untouched, including its precision accounting and choice of frame.
    if baseline.is_err() && (2..=3).contains(&input.len()) {
        let mut retry_level = *level;
        if let Ok(rings) = simple_raw(input, distance, eps, &mut retry_level, origin, true) {
            *level = retry_level;
            return Ok(rings);
        }
    }
    let result = freeform::recover(input, -distance, eps, origin, level, baseline);
    // A small positive gap alone says nothing about the length of a
    // surviving channel. Check for an actual closed barrier if clipping
    // fails or if the resulting loops could mask a short component.
    let short = |level: &mut u8| {
        distance < -eps
            && input.len() == 1
            && input[0]
                .iter_vertexes()
                .filter(|v| v.bulge < 0.)
                .take(3)
                .count()
                == 3
            && circular_cut::clearance(input, -distance, eps, circular_cut::Search::Short, level)
                .is_some()
    };
    let mut output = match result {
        Err(_) if short(level) => return Err("World writeback collapsed a boundary edge".into()),
        other => other?,
    };
    if distance < 0. && input.len() == 1 && output.len() > 1 {
        let mut refined = false;
        for (ring, hole, used) in &mut output {
            if !*hole {
                if let Some((p, cost)) =
                    circular_cut::refine_island(&input[0], ring, -distance, eps, level)
                {
                    *ring = p;
                    *used += cost;
                    refined = true;
                }
            }
        }
        if refined {
            verify(input, &output, distance, eps)?;
        }
    }
    if circular_cut::clearance(
        input,
        -distance,
        eps,
        circular_cut::Search::Missing(&output),
        level,
    )
    .is_some()
    {
        return Err("Offset result lost a surviving island".into());
    }
    if !output.is_empty() && short(level) {
        return Err("World writeback collapsed a boundary edge".into());
    }
    Ok(output)
}

// Two strictly convex polygons whose first contact is between vertices.
// If both ends of the equal-radius common chord are strictly supported
// by those same vertices, the entire cap on either side of the bisector
// is the corresponding vertex disk. No line or third arc can enter it.
fn vertex_fronts(
    input: &[Polyline],
    distance: f64,
    eps: f64,
    level: &mut u8,
    origin: [f64; 2],
) -> Option<Rings> {
    let d = distance.abs();
    let holes = distance < 0.;
    if d <= eps || input.len() != 2 + usize::from(holes) {
        return None;
    }
    let shell = if holes {
        Some(
            input
                .iter()
                .find(|p| cardinal_disk(p) && p.at(0).bulge > 0.)?,
        )
    } else {
        None
    };
    let mut polys = input.iter().filter(|p| !cardinal_disk(p));
    let mut pair = [polys.next()?.clone(), polys.next()?.clone()];
    for p in &mut pair {
        if !(3..=64).contains(&p.vertex_count())
            || p.iter_vertexes().any(|v| {
                v.bulge != 0.
                    || [v.x, v.y]
                        .into_iter()
                        .any(|x| circular_cut::fraction_bits(x) > 120)
            })
        {
            return None;
        }
        if holes {
            p.invert_direction_mut();
        }
        let n = p.vertex_count();
        if !(0..n)
            .all(|i| super::turn(p.at(i), p.at((i + 1) % n), p.at((i + 2) % n), level).is_gt())
        {
            return None;
        }
    }
    if let Some(p) = shell {
        let (a, b) = (p.at(0), p.at(1));
        let (x, y) = (0.5 * a.x + 0.5 * b.x, 0.5 * a.y + 0.5 * b.y);
        let r = 0.5 * (a.x - b.x).hypot(a.y - b.y);
        // The disk is convex, so testing source vertices with the
        // clearance of both moving fronts encloses the whole dilation.
        let margin = 8. * eps + 64. * f64::EPSILON * r.max(x.abs()).max(y.abs());
        if pair.iter().any(|q| {
            q.iter_vertexes()
                .any(|v| (v.x - x).hypot(v.y - y) + 2. * d + margin >= r)
        }) {
            return None;
        }
    }
    let mut best = f64::INFINITY;
    let mut tips = [0; 2];
    for (i, a) in pair[0].iter_vertexes().enumerate() {
        for (j, b) in pair[1].iter_vertexes().enumerate() {
            let dist = (a.x - b.x).hypot(a.y - b.y);
            if dist < best {
                best = dist;
                tips = [i, j];
            }
        }
    }
    if best < d || best > 2. * d + eps {
        return None;
    }
    let vertices = [0, 1].map(|i| pair[i].at(tips[i]));
    let axis = vector(vertices[0], vertices[1]);
    let power = difference(2. * d, 0.);
    let power = power.product(&power).plus(&dot(&axis, &axis), -1.).value();
    let [a, b] = vertices.map(|v| {
        (
            [difference(v.x, 0.), difference(v.y, 0.)],
            difference(d, 0.),
        )
    });
    let chord = if power > 0. {
        disks::front_chord(&a, &b)??
    } else {
        // Split the two facing arcs at their support points, even
        // when the common support is a single point. Compute the
        // small remaining half-gap by rationalization.
        let [x, y] = axis.each_ref().map(|v| v.value());
        let mid = [0, 1].map(|j| a.0[j].clone().plus(&b.0[j], 1.).value() * 0.5);
        let gap = -0.5 * power / (best + 2. * d);
        let mut support = [mid; 2];
        if power < 0. {
            let mut separate = false;
            for pad in [0., eps / 32.] {
                let h = (gap + pad) / best;
                support = [-h, h].map(|s| [mid[0] + s * x, mid[1] + s * y]);
                separate = [[0.; 2], origin].iter().all(|[u, v]| {
                    let [l, r] = support.map(|[a, b]| PlineVertex::new(a + u, b + v, 0.));
                    dot(&vector(l, r), &axis).value() > 0.
                });
                if separate {
                    break;
                }
            }
            if !separate {
                return None;
            }
        }
        support
    };
    let mut result = Vec::new();
    let mut path = Polyline::new_closed();
    for i in 0..2 {
        let p = &pair[i];
        let n = p.vertex_count();
        let at = |j: usize| p.at((tips[i] + j) % n);
        let start = chord[i];
        let end = if power > 0. { chord[1 - i] } else { start };
        let to = |[x, y]: [f64; 2]| [difference(x, at(0).x), difference(y, at(0).y)];
        for dir in [to(start), to(end)] {
            if (1..n).any(|j| dot(&dir, &vector(at(0), at(j))).value() >= 0.) {
                return None;
            }
        }
        let normal = |j: usize| {
            let (a, b) = (at(j), at(j + 1));
            let (x, y) = (b.x - a.x, b.y - a.y);
            let l = x.hypot(y);
            [y / l, -x / l]
        };
        let bulge = |[x, y]: [f64; 2], [u, v]: [f64; 2]| {
            let theta = (x * v - y * u).atan2(x * u + y * v);
            (theta > 0.).then(|| (theta * 0.25).tan())
        };
        let dir = |pt| to(pt).map(|x| x.value() / d);
        let facing = |v: [f64; 2], k: f64| {
            if power > 0. {
                return Some(k);
            }
            let axis = [-axis[1].value(), axis[0].value()];
            let adjacent = [at(0).x + d * v[0], at(0).y + d * v[1]];
            let mut q = k;
            for shift in [[0.; 2], origin] {
                q = arc_chain::bounded(start, adjacent, shift, axis, -q)?.abs();
            }
            ((q - k).abs() * d <= eps / 8.).then_some(q)
        };
        path.add(
            start[0],
            start[1],
            facing(normal(0), bulge(dir(start), normal(0))?)?,
        );
        for j in 0..n {
            let (a, b) = (at(j), at(j + 1));
            let v = normal(j);
            path.add(a.x + d * v[0], a.y + d * v[1], 0.);
            let next = if j + 1 == n { dir(end) } else { normal(j + 1) };
            let k = bulge(v, next)?;
            path.add(
                b.x + d * v[0],
                b.y + d * v[1],
                if j + 1 == n { facing(v, k)? } else { k },
            );
        }
        if power <= 0. || i == 1 {
            if holes {
                path.invert_direction_mut();
            }
            result.push((
                std::mem::replace(&mut path, Polyline::new_closed()),
                holes,
                0.,
            ));
        }
    }
    if let Some(p) = shell {
        let outer = simple(std::slice::from_ref(p), distance, eps, level, origin).ok()?;
        if outer.len() != 1 || outer[0].1 {
            return None;
        }
        result.insert(0, outer.into_iter().next()?);
    }
    Some(result)
}

// An offset clipper can return the two boundaries of overlapping holes
// in one pinched walk. Only join an already split lens with both exact
// crossings at its ends. All retained edges must keep their original
// coordinates and bulges. The full offset and writeback checks follow.
fn join_clipped_hole(p: &Polyline, level: &mut u8) -> Option<Polyline> {
    use super::arrangement_span::inside_span_with_level;
    if !(6..=128).contains(&p.vertex_count()) {
        return None;
    }
    let mut pair = super::simple_walks(p.clone()).ok()?;
    if pair.len() != 2
        || pair
            .iter()
            .any(|q| stable_area(q) >= 0. || arrangement::self_crossing(q, level).unwrap_or(true))
    {
        return None;
    }
    let xy = |v: PlineVertex| [v.x, v.y];
    let mut lens = None;
    for (a, b) in pair[0].iter_segments() {
        for (c, d) in pair[1].iter_segments() {
            if xy(a) == xy(d) && xy(b) == xy(c) && a.bulge < 0. && c.bulge < 0. {
                if lens.is_some()
                    || !inside_span_with_level(a, b, &pair[1], level).ok()?
                    || !inside_span_with_level(c, d, &pair[0], level).ok()?
                {
                    return None;
                }
                lens = Some((xy(a), xy(b)));
            }
        }
    }
    let (u, v) = lens?;
    let expected: Vec<_> = p
        .iter_segments()
        .filter(|(a, b)| !((xy(*a) == u && xy(*b) == v) || (xy(*a) == v && xy(*b) == u)))
        .collect();
    if expected.len() + 2 != p.vertex_count() {
        return None;
    }
    for q in &mut pair {
        q.invert_direction_mut();
    }
    let mut rings = arrangement::boolean(&pair, "union", level).ok()?;
    if rings.len() != 1 {
        return None;
    }
    let (mut result, hole, cost) = rings.pop()?;
    if hole || cost != 0. || stable_area(&result) <= 0. || result.vertex_count() != expected.len() {
        return None;
    }
    result.invert_direction_mut();
    if result.iter_segments().any(|(a, b)| {
        !expected
            .iter()
            .any(|(c, d)| xy(a) == xy(*c) && xy(b) == xy(*d) && a.bulge == c.bulge)
    }) {
        return None;
    }
    Some(result)
}

fn simple_raw(
    input: &[Polyline],
    distance: f64,
    eps: f64,
    level: &mut u8,
    origin: [f64; 2],
    keep_frame: bool,
) -> Result<Rings, String> {
    if distance < 0. && input.len() == 1 && minor_lens(&input[0]) && input[0].at(0).bulge > 0. {
        let output = inset_lens(&input[0], -distance, eps)?;
        *level = (*level).max(3);
        verify(input, &output, distance, eps)?;
        return Ok(output);
    }
    if let Some(rings) = vertex_fronts(input, distance, eps, level, origin) {
        verify(input, &rings, distance, eps)?;
        *level = (*level).max(4);
        return Ok(rings);
    }
    let child = |p: &[Polyline], d: f64, level: &mut u8| {
        if keep_frame && d > 0. {
            // A separately centred front could need a rounded translation
            // before union. Rebuild it directly in the checked common frame.
            // A recursive call handles strictly fewer input contours.
            simple_raw(p, d, eps, level, origin, true)
        } else {
            simple(p, d, eps, level, origin)
        }
    };
    if let Some(rings) = super::offset_side::erode(input, distance, level, keep_frame, child) {
        verify(input, &rings, distance, eps)?;
        return Ok(rings);
    }
    if let Some(result) =
        super::offset_side::expand(input, distance, eps, level, keep_frame, |p, level| {
            child(p, distance, level)
        })
    {
        let output = result?;
        verify(input, &output, distance, eps)?;
        return Ok(output);
    }
    if keep_frame && input.len() > 1 {
        return Err("No independently verified pair of expanding fronts".into());
    }
    if let Some(result) = super::offset_rect::erode(input, -distance, origin, level, || {
        pocket::frame(input, -distance)
    }) {
        let rings = result?;
        verify(input, &rings, distance, eps)?;
        return Ok(rings);
    }
    if let Some(result) = capsule::offset(input, distance) {
        verify(input, &result, distance, eps)?;
        *level = (*level).max(3);
        return Ok(result);
    }
    if distance < 0. && input.len() == 1 {
        if let Some(result) = caps::erode(&input[0], -distance) {
            let rings = result?;
            *level = (*level).max(4);
            verify(input, &rings, distance, eps)?;
            return Ok(rings);
        }
        if let Some(result) = circular_cut::terminal(&input[0], -distance, eps) {
            let rings = result?;
            *level = (*level).max(4);
            verify(input, &rings, distance, eps)?;
            return Ok(rings);
        }
        if let Some(result) = notches::erode(&input[0], -distance, eps, origin)
            .or_else(|| throat::erode(&input[0], -distance, eps, origin))
        {
            let rings = result?;
            *level = (*level).max(3);
            verify(input, &rings, distance, eps)?;
            return Ok(rings);
        }
    }
    let mut surviving_inset = false;
    if distance < 0. && input.len() == 1 {
        if let Some(rings) = arc_chain::erode(&input[0], -distance, eps, origin, level) {
            *level = (*level).max(3);
            if verify(input, &rings, distance, eps).is_ok() {
                return Ok(rings);
            }
            surviving_inset = true;
        }
    }
    if distance < 0. && input.len() == 1 && polygon_face(&input[0]) {
        if let Some(inset) = convex_inset(&input[0], -distance, level) {
            let rings = vec![(inset, false, 0.)];
            if verify(input, &rings, distance, eps).is_ok() {
                return Ok(rings);
            }
            // Never let the fallback silently erase a positive candidate
            // just because its rounded corners failed the distance checks.
            surviving_inset = true;
        }
    }
    if distance < 0. && input.len() == 1 && collapsed_strip(&input[0], -distance) {
        *level = (*level).max(3);
        return Ok(Vec::new());
    }
    if distance < 0. && input.len() == 1 && pocket::inward_ccw(&input[0]) {
        let cap = pocket::cap_survives(&input[0], -distance, eps).transpose()?;
        if cap == Some(false) || pocket::collapsed_bounds(&input[0], -distance) {
            *level = (*level).max(3);
            return Ok(Vec::new());
        }
        surviving_inset |= cap == Some(true);
    }
    // A shallow arc is never a line. Recheck extinction on the actual
    // face after decomposition, including holes of the eroded complement.
    let shallow = input.iter().any(has_shallow_arc);
    if shallow && distance < 0. && has_shallow_arc(&input[0]) && stable_area(&input[0]) > 0. {
        let rows: Vec<_> = input[0]
            .iter_vertexes()
            .map(|v| [v.x, v.y, v.bulge])
            .collect();
        if vanishing_arcs(&rows, distance) {
            *level = (*level).max(3);
            return Ok(Vec::new());
        }
    }
    if distance < 0. && input.len() == 1 {
        if let Some(cap) = pocket::parallel_sides(&input[0], -distance, origin, None) {
            let rings = cap?;
            verify(input, &rings, distance, eps)?;
            *level = (*level).max(3);
            return Ok(rings);
        }
        if let Some(cut) = circular_cut::erode(&input[0], -distance, origin, eps) {
            let rings = cut?;
            verify(input, &rings, distance, eps)?;
            *level = (*level).max(4);
            return Ok(rings);
        }
        if let Some(result) = pocket::trimmed(&input[0], -distance, eps, origin, level) {
            let rings = result?;
            verify(input, &rings, distance, eps)?;
            *level = (*level).max(4);
            return Ok(rings);
        }
        if let Some((mut inset, join_cost)) = pocket::inset(&input[0], -distance, eps) {
            if let Some(result) = pocket::seam_wall(&input[0], &inset, -distance, origin, eps) {
                let mut rings = result?;
                for (_, _, used) in &mut rings {
                    *used += join_cost;
                }
                verify(input, &rings, distance, eps)?;
                *level = (*level).max(4);
                return Ok(rings);
            }
            let cost =
                join_cost + pocket::preserve_walls(&input[0], &mut inset, -distance, origin)?;
            // The rounded candidate can look simple even after a
            // transverse cut on the original moving supports.
            if let Some(mut split) =
                pocket::split_walls(&input[0], &inset, -distance, origin, level)
            {
                for (_, _, used) in &mut split {
                    *used += cost;
                }
                verify(input, &split, distance, eps)?;
                *level = (*level).max(4);
                return Ok(split);
            }
            let rings = vec![(inset, false, cost)];
            if verify(input, &rings, distance, eps).is_ok()
                && !arrangement::self_crossing(&rings[0].0, level)?
            {
                *level = (*level).max(3);
                return Ok(rings);
            }
            surviving_inset = true;
        }
    }
    if shallow {
        return Err("Cannot resolve a shrinking shallow-arc boundary".into());
    }
    if let Some(output) = disks::continue_pairs(input, distance, eps) {
        if verify(input, &output, distance, eps).is_ok() {
            *level = (*level).max(4);
            return Ok(output);
        }
    }
    let plan = disks::offset_plan(input, distance, eps).transpose()?;
    if !plan.as_ref().is_some_and(|p| p.boundary.is_some()) {
        if let Some(output) = circular_regions(input, distance, eps, level)? {
            verify(input, &output, distance, eps)?;
            return Ok(output);
        }
    }
    let topology = plan.as_ref().map(|p| p.counts);
    // Resolve the fronts more tightly than the public writeback bound.
    // This is a construction tolerance only. Caller-level distance and
    // writeback checks remain in force, including the minimum edge length.
    let pocket = topology
        .is_some_and(|(outer, holes)| (distance < 0. && outer > 1) || (distance > 0. && holes > 0));
    // A finite-edge probe can be inconclusive within a few ulps of a
    // long source arc. Before clipping at the public tolerance, try the
    // same strict support test used to detect a missing component. Its
    // clearance sets a construction scale, never a writeback tolerance.
    let clearance = offset_witness::residual(input, distance, level).or_else(|| {
        if distance >= 0. || input.len() != 1 || !input[0].iter_vertexes().any(|v| v.bulge == 0.) {
            return None;
        }
        circular_cut::clearance(
            input,
            -distance,
            eps,
            circular_cut::Search::Resolution,
            level,
        )
        .filter(|gap| *gap > 0. && *gap < -distance)
    });
    let feature = clearance.or_else(|| pocket::frame_gap(input, distance, eps));
    let clip_eps = if pocket || feature.is_some() || narrow_strip(input, distance, eps) {
        *level = (*level).max(3);
        // Leave room for clipping close to the medial axis. A smaller
        // construction budget also lets feature_scale lift short residual
        // chords above the kernel's absolute thresholds. Never ask for
        // sub-ulp accuracy relative to the offset itself.
        let resolution = feature.map_or(eps, |gap| {
            (gap / 512.).max(64. * f64::EPSILON * distance.abs())
        });
        eps.min(1e-9).min(resolution)
    } else {
        eps
    };
    let (clip_eps, uncertain) = throat::clip(input, distance, clip_eps);
    let clip_eps = if distance < 0. && input.len() == 1 {
        circular_cut::flank_resolution(&input[0], -distance, clip_eps)
    } else {
        clip_eps
    };
    let mut factor = feature_scale(input, distance, clip_eps, feature.unwrap_or(distance.abs()));
    if let ([ring], Some(gap)) = (input, clearance) {
        // The clipper also uses an absolute 1e-5 endpoint check for
        // slices. A long face can reach the ordinary scaling limit while
        // a certified gap is still smaller than that check. Scale only
        // the private clip coordinates, keeping both roundoff and the
        // scaled tolerance below the existing 1e-3 construction limit.
        if gap * factor < 1e-4
            && ring
                .iter_vertexes()
                .filter(|v| v.bulge < 0.)
                .take(3)
                .count()
                == 3
        {
            let extent = ring
                .iter_vertexes()
                .fold(distance.abs(), |m, v| m.max(v.x.abs()).max(v.y.abs()));
            let budget = clip_eps.max(4. * f64::EPSILON * extent);
            while gap * factor < 1e-4 && budget * (2. * factor) <= 1e-3 {
                factor *= 2.;
            }
        }
    }
    let local_orientation = pocket || feature.is_some();
    let mut output = if let Some(boundary) = plan.and_then(|p| p.boundary) {
        *level = (*level).max(4);
        boundary
    } else if factor == 1.0 {
        offset_regions(
            input,
            distance,
            clip_eps,
            eps,
            local_orientation,
            keep_frame,
            level,
        )?
    } else {
        let mut normalized = input.to_vec();
        for ring in &mut normalized {
            rescale(ring, factor)?;
        }
        let mut rings = offset_regions(
            &normalized,
            distance * factor,
            clip_eps * factor,
            eps * factor,
            local_orientation,
            keep_frame,
            level,
        )?;
        for (ring, _, used) in &mut rings {
            rescale(ring, 1.0 / factor)?;
            if (*used / factor) * factor != *used {
                return Err("Offset scale cannot preserve translation budget".into());
            }
            *used /= factor;
        }
        rings
    };
    super::offset_depth::remove_seams(input, distance, &mut output, level)?;
    if distance < 0. {
        pocket::join_diameter(input, -distance, eps, &mut output);
    }
    if let Some(counts) = topology {
        *level = (*level).max(3);
        let holes = output.iter().filter(|(_, hole, _)| *hole).count();
        if (output.len() - holes, holes) != counts {
            return Err("Offset result lost a circular front or enclosed pocket".into());
        }
    }
    if distance < 0. && input.len() == 3 && output.len() == 2 {
        for (p, hole, _) in &mut output {
            if *hole {
                if let Some(joined) = join_clipped_hole(p, level) {
                    *p = joined;
                    *level = (*level).max(4);
                }
            }
        }
    }
    throat::check(&output, &uncertain, eps)?;
    check_survivors(input, &output, distance)?;
    if output.is_empty()
        && (surviving_inset
            || clearance.is_some()
            || offset_witness::probe(input, distance, eps, level).is_some())
    {
        return Err("Offset result lost a surviving island".into());
    }
    verify(input, &output, distance, eps)?;
    Ok(output)
}

// Opposing straight segments can leave a very narrow strip after a
// split. A tolerance-sized join can replace one whole side by a diagonal.
// Use the support gap only to tighten construction, never to merge edges.
fn narrow_strip(input: &[Polyline], distance: f64, eps: f64) -> bool {
    let mut supports = Vec::new();
    let anchor = input[0].at(0);
    for (a, b) in input.iter().flat_map(|p| p.iter_segments()) {
        if a.bulge != 0. {
            continue;
        }
        let (dx, dy) = (b.x - a.x, b.y - a.y);
        let length = dx.hypot(dy);
        let (nx, ny) = (dy / length, -dx / length);
        // Choose the same orientation on opposite sides. Around the
        // diagonals either axis is well conditioned, so index both.
        let h = (a.x - anchor.x) * nx + (a.y - anchor.y) * ny;
        for (axis, component) in [nx, ny].into_iter().enumerate() {
            if component.abs() >= 0.5 {
                supports.push((axis, h * component.signum()));
            }
        }
    }
    supports.sort_unstable_by(|a, b| a.0.cmp(&b.0).then(a.1.total_cmp(&b.1)));
    let mut lo = 0;
    for (hi, &(axis, h)) in supports.iter().enumerate() {
        while lo < hi
            && (axis != supports[lo].0 || h - supports[lo].1 > 2. * distance.abs() + 8. * eps)
        {
            lo += 1;
        }
        if h - supports[lo].1 > 2. * distance.abs() {
            return true;
        }
    }
    false
}

// A chain of outward circular segments over a thin polygonal strip.
// The base is straight, possibly subdivided. Other edges advance along the
// parallel arc chords and every vertex is within d of the base line.
// Thus each center of a surviving erosion disk is above a chord, in
// one cap. Its radial projection lies on that finite arc, so it must
// be in the concentric disk of radius R-d. Conversely, in chord
// coordinates the center satisfies x虏 <= (R-d)虏 - K虏 <= (h-d)虏
// (half-chord h, center depth K). Its entire d-disk stays between the
// endpoints and need clear only this arc and the base. In particular
// neighboring caps can survive or disappear independently.
mod caps {
    use super::*;

    pub(super) fn erode(p: &Polyline, d: f64) -> Option<Result<Rings, String>> {
        let bounded = |v: f64| v == 0. || v.abs() >= 2.0_f64.powi(-180);
        if !bounded(d)
            || !p.iter_vertexes().all(|v| {
                (0.0..=1.).contains(&v.bulge) && bounded(v.x) && bounded(v.y) && bounded(v.bulge)
            })
        {
            return None;
        }
        let start = p.iter_vertexes().position(|a| a.bulge > 0.)?;
        let n = p.vertex_count();
        let vertex = |i| p.at(i % n);
        let axis = vector(vertex(start), vertex(start + 1));
        // Begin on a forward edge, so even a base passing through the
        // input seam forms one consecutive run. Never bridge a bend.
        let mut back: Option<(usize, usize)> = None;
        for i in start..start + n {
            let (a, b) = (vertex(i), vertex(i + 1));
            let side = vector(a, b);
            if dot(&axis, &side).value() < 0. {
                if a.bulge != 0. {
                    return None;
                }
                let first = match back {
                    None => i,
                    Some((first, last))
                        if last == i && cross(&vector(vertex(first), a), &side).value() == 0. =>
                    {
                        first
                    }
                    _ => return None,
                };
                back = Some((first, i + 1));
            } else if a.bulge != 0. && cross(&axis, &side).value() != 0. {
                return None;
            }
        }
        let (first, last) = back?;
        let anchor = vertex(first);
        let line = vector(anchor, vertex(last));
        let length2 = Expansion::norm2(&line);
        let delta = difference(d, 0.);
        let bound = length2.product(&delta.product(&delta));
        let height = |a| cross(&line, &vector(anchor, a));
        for v in p.iter_vertexes() {
            let h = height(v);
            if h.value() < 0. || h.product(&h).plus(&bound, -1.).value() > 0. {
                return None;
            }
        }
        let (length, error) = disks::bracket_radius(&length2)?;
        let tangent = line.each_ref().map(|x| x.value() / length.value());
        let mut rings = Vec::new();
        for (a, b) in p.iter_segments().filter(|(a, _)| a.bulge != 0.) {
            let chord = vector(a, b);
            let k = difference(a.bulge, 0.);
            let k2 = k.product(&k);
            let four_k = difference(4. * a.bulge, 0.);
            let cosine = difference(1., 0.).plus(&k2, -1.);
            let tilt = cross(&line, &chord).product(&cosine);
            let along = dot(&line, &chord);
            // The base normal must meet the swept arc, not the opposite
            // side of its support circle. The complementary circular
            // segment is then no farther from the line than its endpoints.
            if tilt
                .clone()
                .plus(&along.product(&difference(2. * a.bulge, 0.)), 1.)
                .value()
                > 0.
                || tilt
                    .clone()
                    .plus(&along.product(&difference(2. * a.bulge, 0.)), -1.)
                    .value()
                    < 0.
            {
                return None;
            }
            let width2 = Expansion::norm2(&chord);
            let (width, err) = disks::bracket_radius(&width2)?;
            let sum = height(a).plus(&height(b), 1.);
            let mid = sum.product(&difference(2. * a.bulge, 0.));
            let center = mid.plus(&along.product(&cosine), 1.);
            // Scale the gap by 4k times the base length. The circle
            // center term is exact. Enclose both square roots before
            // deciding whether the shifted line cuts a positive cap.
            let radial = |step: f64| {
                let mut w = width.clone();
                w.add(step);
                w.product(&difference(1., 0.).plus(&k2, 1.))
            };
            let gap = |dir: f64| {
                let h = radial(dir * err).plus(&four_k.product(&difference(2. * d, 0.)), -1.);
                let mut l = length.clone();
                l.add(dir * h.value().signum() * error);
                center.clone().plus(&h.product(&l), 1.).value()
            };
            let divisor = 4. * a.bulge * length.value();
            let rise = if sum.value() == 0. {
                // Both endpoints lie on the base. Rationalize
                // k*|chord|/2 - 2d before comparing at extinction.
                let limit = difference(4. * d, 0.);
                let excess = k2
                    .product(&width2)
                    .plus(&limit.product(&limit), -1.)
                    .value();
                if excess <= 0. {
                    continue;
                }
                0.5 * excess / (a.bulge * width.value() + 4. * d)
            } else {
                if gap(1.) <= 0. {
                    continue;
                }
                if gap(-1.) <= 0. {
                    return Some(Err("Cannot resolve a circular cap at extinction".into()));
                }
                gap(0.) / divisor
            };
            let other = radial(0.).product(&length).plus(&center, -1.).value() / divisor;
            let half = (rise * other).sqrt();
            let bulge = (rise / other).sqrt();
            // Project from the local chord midpoint, avoiding a trip
            // through the potentially remote center of a shallow arc.
            let normal = d - sum.value() / (2. * length.value());
            let shift = -tilt.value() / divisor;
            let point = |x: f64| {
                let u = shift + x;
                // The midpoint may lie halfway between two grid points
                // even when both clipped endpoints are representable.
                let coordinate = |a, b, dx, dy| {
                    let mut q = difference(0.5 * a, -0.5 * b);
                    q.add(dx);
                    q.add(dy);
                    q.value()
                };
                [
                    coordinate(a.x, b.x, tangent[0] * u, -tangent[1] * normal),
                    coordinate(a.y, b.y, tangent[1] * u, tangent[0] * normal),
                ]
            };
            let (start, end) = (point(half), point(-half));
            if start == end || !(bulge > 0. && bulge <= 1.) {
                return Some(Err("World writeback collapsed a boundary edge".into()));
            }
            let mut ring = Polyline::new_closed();
            ring.add(start[0], start[1], bulge);
            ring.add(end[0], end[1], 0.);
            rings.push((ring, false, 0.));
        }
        Some(Ok(rings))
    }
}

// Erosion distributes over intersection. Offset the straight chain,
// then subtract the expanded disk of the concave minor arc. For a
// convex chain we intersect shifted half-planes. Reflex turns need
// individual circular joins, possibly clipped by a later wall.
// Use the actual supports after each writeback, even when a wall
// differs from the previous arc chord direction by a fraction of a ULP.
mod circular_cut {
    use super::*;
    use std::cmp::Ordering;

    // Exact dyadic center and a certified absolute error. Only the
    // square roots of the original squared lengths introduce intervals.
    #[derive(Clone)]
    struct Bound {
        mid: Expansion,
        err: Expansion,
    }

    impl Bound {
        fn length(square: &Expansion) -> Option<Self> {
            Self::length_at(square, 132)
        }

        fn length_at(square: &Expansion, bits: i32) -> Option<Self> {
            let (mut mid, error) = disks::bracket_radius(square)?;
            if error == 0. {
                return Some(Self {
                    mid,
                    err: Expansion::default(),
                });
            }
            // A second offset can move a wall by one ULP of a distance
            // many orders smaller than the chord. Refine the enclosure
            // on a bounded grid, then prove both ends by exact squaring.
            let step = (error * 2.0_f64.powi(-45)).max(2.0_f64.powi(-bits));
            let residual = square.clone().plus(&mid.product(&mid), -1.).value();
            let correction = residual / (2. * mid.value());
            let coarse = mid.clone();
            mid.add((correction / step).round() * step);
            let compare = |delta| {
                let mut q = mid.clone();
                q.add(delta);
                q.product(&q).plus(square, -1.).value()
            };
            let error = if compare(0.) == 0. {
                0.
            } else if compare(-step) < 0. && compare(step) > 0. {
                step
            } else {
                return Some(Self {
                    mid: coarse,
                    err: difference(error, 0.),
                });
            };
            Some(Self {
                mid,
                err: difference(error, 0.),
            })
        }
        fn scale(&self, x: &Expansion) -> Self {
            Self {
                mid: self.mid.product(x),
                err: abs(self.err.product(x)),
            }
        }
        fn product(&self, other: &Self) -> Self {
            Self {
                mid: self.mid.product(&other.mid),
                err: abs(self.mid.product(&other.err))
                    .plus(&abs(self.err.product(&other.mid)), 1.)
                    .plus(&self.err.product(&other.err), 1.),
            }
        }
        fn combine(self, other: &Self, sign: f64) -> Self {
            Self {
                mid: self.mid.plus(&other.mid, sign),
                err: self.err.plus(&other.err, 1.),
            }
        }
        fn square(&self) -> Self {
            let error = abs(self.mid.product(&self.err));
            Self {
                mid: self.mid.product(&self.mid),
                err: error
                    .clone()
                    .plus(&error, 1.)
                    .plus(&self.err.product(&self.err), 1.),
            }
        }
        fn sign(&self) -> Option<Ordering> {
            let value = self.mid.value();
            if self.err.value() != 0. && abs(self.mid.clone()).plus(&self.err, -1.).value() <= 0. {
                return None;
            }
            value.partial_cmp(&0.)
        }
    }

    fn abs(x: Expansion) -> Expansion {
        if x.value() < 0. {
            Expansion::default().plus(&x, -1.)
        } else {
            x
        }
    }

    // Coordinates here are T = 4k*(point - center). In this frame
    // a shifted edge is cross(v,T)=height and the disk is centered
    // at zero. Homogeneous coordinates keep division out of decisions.
    #[derive(Clone)]
    struct Side {
        start: PlineVertex,
        v: ExactVector,
        height: Bound,
    }

    struct Corner {
        num: [Bound; 2],
        den: Expansion,
    }

    impl Corner {
        fn along(&self, v: &ExactVector) -> Bound {
            self.num[0]
                .scale(&v[0])
                .combine(&self.num[1].scale(&v[1]), 1.)
        }
        fn point(&self) -> ExactVector {
            self.num.each_ref().map(|t| t.mid.refined_div(&self.den))
        }
        fn power(&self, radius: &Bound) -> Bound {
            self.num[0]
                .square()
                .combine(&self.num[1].square(), 1.)
                .combine(&radius.scale(&self.den).square(), -1.)
        }
    }

    impl Side {
        fn meet(&self, next: &Self) -> Option<Corner> {
            let den = cross(&self.v, &next.v);
            if den.value() <= 0. {
                return None;
            }
            let num: [Bound; 2] = std::array::from_fn(|i| {
                self.height
                    .scale(&next.v[i])
                    .combine(&next.height.scale(&self.v[i]), -1.)
            });
            Some(Corner { num, den })
        }

        // The two roots are ordered along the actual finite edge.
        // At a tangent the roots coincide, leaving two touching faces.
        fn intersections(
            &self,
            radius: &Bound,
        ) -> Result<Option<([ExactVector; 2], bool)>, String> {
            let n = Expansion::norm2(&self.v);
            let disc = radius
                .square()
                .scale(&n)
                .combine(&self.height.square(), -1.);
            let root = match disc.sign() {
                Some(Ordering::Less) => return Ok(None),
                Some(Ordering::Equal) => Expansion::default(),
                Some(Ordering::Greater) => disc.mid.refined_sqrt(),
                None => return Err("Cannot resolve the shifted wall and circular front".into()),
            };
            let [x, y] = &self.v;
            let points = [-1., 1.].map(|s| {
                [
                    Expansion::default()
                        .plus(&x.product(&root), s)
                        .plus(&y.product(&self.height.mid), -1.)
                        .refined_div(&n),
                    x.product(&self.height.mid)
                        .plus(&y.product(&root), s)
                        .refined_div(&n),
                ]
            });
            Ok(Some((points, root.value() > 0.)))
        }
    }

    struct Disk {
        center: ExactVector,
        scale: Expansion,
        radius: Bound,
        shift: Expansion,
    }

    struct Bend {
        index: usize,
        axis: Option<ExactVector>,
        cut_end: Option<usize>,
        ends: [ExactVector; 2],
        bulge: f64,
        cost: f64,
        miter: Option<Miter>,
        extra: Option<(usize, ExactVector)>,
    }

    // Project a minor arc onto a common axis. Both endpoint tangents
    // must advance: their numerators are (1-b虏)c +/- 2b perp(c).
    // The intervening tangents lie in the same open half-plane.
    fn forward_arc(a: PlineVertex, b: PlineVertex, axis: &ExactVector) -> bool {
        let k = difference(a.bulge, 0.);
        let c = vector(a, b);
        let along = dot(&c, axis);
        let side = cross(&c, axis).product(&k);
        let padding = abs(side);
        a.bulge > -1.
            && a.bulge < 0.
            && along
                .product(&difference(1., 0.).plus(&k.product(&k), -1.))
                .plus(&padding, -1.)
                .plus(&padding, -1.)
                .value()
                > 0.
    }

    // A neighbouring wall can consume either flank, then the whole
    // fillet. A surviving cut carries the intersection and join
    // radius in the main disk's scaled coordinate system.
    struct Trim {
        wall: usize,
        end: usize,
        radius: f64,
        tip: Option<ExactVector>,
        extra: Option<ExactVector>,
    }

    struct Miter {
        sources: [PlineVertex; 2],
        flanks: [ExactVector; 2],
        d: f64,
        limit: f64,
    }

    impl Miter {
        // A sub-threshold fillet can leave a resolvable reflex turn.
        // The closest rounded intersection may be on the wrong side
        // of its neighbours. Move only this isolated vertex, requiring
        // both shifted supports and a strict turn in both frames.
        fn place(&self, p: &mut Polyline, index: usize, origin: [f64; 2]) -> Result<f64, String> {
            let n = p.vertex_count();
            let a = p.at((index + n - 1) % n);
            let b = p.at(index);
            let c = p.at((index + 1) % n);
            let d = difference(self.d, 0.);
            let squares = self
                .flanks
                .each_ref()
                .map(|v| Expansion::norm2(v).product(&d.product(&d)));
            let valid = |x: f64, y: f64| {
                [[0.; 2], origin].into_iter().all(|[dx, dy]| {
                    let (x, y) = (x + dx, y + dy);
                    // The source directions use at most 178 bits.
                    // The squared support height must fit twice 536.
                    if [x, y, dx, dy, a.x + dx, a.y + dy, c.x + dx, c.y + dy]
                        .into_iter()
                        .any(|v| fraction_bits(v) > 358)
                    {
                        return false;
                    }
                    let u = [difference(x, a.x + dx), difference(y, a.y + dy)];
                    let v = [difference(c.x + dx, x), difference(c.y + dy, y)];
                    cross(&u, &v).value() < 0.
                        && (0..2).all(|i| {
                            let s = self.sources[i];
                            let h = cross(
                                &self.flanks[i],
                                &[
                                    difference(x, dx).plus(&difference(s.x, 0.), -1.),
                                    difference(y, dy).plus(&difference(s.y, 0.), -1.),
                                ],
                            );
                            h.value() > 0. && h.product(&h).plus(&squares[i], -1.).value() >= 0.
                        })
                })
            };
            if valid(b.x, b.y) {
                return Ok(0.);
            }
            let magnitude =
                b.x.abs()
                    .max(b.y.abs())
                    .max((b.x + origin[0]).abs())
                    .max((b.y + origin[1]).abs())
                    .max(self.d);
            let step = magnitude.next_up() - magnitude;
            let mut best = None;
            let mut bound = self.limit;
            for i in -3..=3 {
                for j in -3..=3 {
                    let x = b.x + f64::from(i) * step;
                    let y = b.y + f64::from(j) * step;
                    let cost = (x - b.x).hypot(y - b.y);
                    if cost < bound && valid(x, y) {
                        best = Some((x, y));
                        bound = cost;
                    }
                }
            }
            let (x, y) = best.ok_or("Cannot preserve a short reflex turn at writeback")?;
            p.set(index, x, y, 0.);
            Ok(bound)
        }
    }

    struct Shortening {
        removed: std::ops::Range<usize>,
        roof: Option<(Side, bool)>,
        end: usize,
    }

    // A convex chain between a reflex vertex P and a supporting wall
    // can disappear before the fillet does. In the perpendicular frame
    // of the retained flank and the wall, the retained region satisfies
    // x <= h, y >= sqrt(d虏-h虏), where h is the shifted wall abscissa.
    // For each omitted vertex Y relative to P, prove Yx >= 0, Yy < 0
    // and h |Y| < -d Yy. Thus X.Y <= 0 throughout the retained region,
    // also for points along each omitted segment by linearity. Since
    // |X| >= d, no such segment can be closer than the vertex itself.
    fn shortened_chain(sides: &[Side], index: usize, d: f64) -> Option<Shortening> {
        let p = sides[index].start;
        let depth = difference(d, 0.);
        for end in [0, 1] {
            let sign = if end == 0 { -1. } else { 1. };
            let u = &sides[index - end].v;
            let v = &sides[index + end - 1].v;
            let candidate_wall = |&j: &usize| {
                let w = &sides[j].v;
                let f = &sides[if end == 1 { j - 1 } else { j + 1 }].v;
                let projected = dot(w, u).value();
                sign * cross(u, w).value() > 0.
                    && (projected == 0.
                        || (projected > 0. && dot(w, f).value() == 0. && dot(f, u).value() > 0.))
            };
            let candidate = if end == 1 {
                (index + 2..sides.len()).find(candidate_wall)
            } else {
                (1..index - 2).rev().find(candidate_wall)
            };
            let Some(j) = candidate else { continue };
            let wall = &sides[j];
            let w = &wall.v;
            if sign * cross(v, w).value() <= 0.
                || dot(v, w).value() >= 0.
                || sides
                    .iter()
                    .any(|s| cross(w, &vector(wall.start, s.start)).value() < 0.)
            {
                continue;
            }
            let length = |v: &ExactVector| Bound::length(&Expansion::norm2(v));
            let width = cross(w, &vector(wall.start, p));
            let h = Bound {
                mid: width,
                err: Expansion::default(),
            }
            .combine(&length(w)?.scale(&depth), -1.);
            // Require a strict cut between the two tangent ends.
            if h.sign()? != Ordering::Greater {
                continue;
            }
            let skipped = if end == 1 {
                index + 1..j
            } else {
                j + 1..index - 1
            };
            // A final roof support can still intersect the round
            // join before the perpendicular wall. Test the shifted
            // corner (h,r) by its power, retaining the support when
            // h虏+r虏>d虏. Here h and r each carry their line length.
            let last = if end == 1 { j - 1 } else { j + 1 };
            let roof = &sides[last];
            let f = &roof.v;
            let mut bounds = None;
            let mut active = false;
            let mut vertices = skipped.start..=skipped.end;
            if dot(f, w).value() == 0. && dot(f, u).value() > 0. {
                let rise = cross(f, &vector(roof.start, p));
                if rise.value() <= 0.
                    || sides
                        .iter()
                        .any(|s| cross(f, &vector(roof.start, s.start)).value() < 0.)
                {
                    continue;
                }
                let mut r = length(f)?.scale(&depth);
                r.mid = r.mid.plus(&rise, -1.);
                if r.sign()? != Ordering::Greater {
                    continue;
                }
                // A tilted retained flank has a different tangent
                // foot from the roof's. Its foot must clear the roof
                // before the fillet can reach the shifted corner.
                let mut clearance = r.product(&length(u)?);
                clearance.mid = clearance.mid.plus(&dot(f, u).product(&depth), -1.);
                if clearance.sign()? != Ordering::Less {
                    continue;
                }
                let nw = Expansion::norm2(w);
                let nf = Expansion::norm2(f);
                let mut power = h.square().scale(&nf).combine(&r.square().scale(&nw), 1.);
                power.mid = power
                    .mid
                    .plus(&nw.product(&nf).product(&depth.product(&depth)), -1.);
                // The parallel edge itself is accounted for by the
                // shifted support. If the corner is covered, every
                // point on the retained arc already clears that edge.
                vertices = if end == 1 {
                    skipped.start..=last
                } else {
                    last + 1..=skipped.end
                };
                active = power.sign()? == Ordering::Greater;
                bounds = Some((h.product(&length(f)?), r.product(&length(w)?)));
            }
            let within = |y: &ExactVector| {
                let q = dot(y, w);
                if let Some((width, height)) = &bounds {
                    // Bound Y.X at (h,r) rather than on the circle.
                    let gap = width
                        .scale(&abs(cross(w, y)))
                        .combine(&height.scale(&q), sign);
                    return Some(gap.sign()? == Ordering::Less);
                }
                let mut gap = h.product(&length(y)?);
                gap.mid = gap.mid.plus(&q.product(&depth), sign);
                Some(gap.sign()? == Ordering::Less)
            };
            // The first vertex away from P on the removed flank is
            // included. On the incoming flank its vector is opposite v.
            let mut clear = true;
            for side in &sides[vertices] {
                let y = vector(p, side.start);
                if cross(w, &y).value() > 0. || !within(&y)? {
                    clear = false;
                    break;
                }
            }
            // The retained vertices lie on the inside of the flank
            // through P. The clipped arc is its only outward deviation.
            if clear
                && sides.iter().enumerate().all(|(i, s)| {
                    (skipped.start..=skipped.end).contains(&i)
                        || cross(u, &vector(p, s.start)).value() >= 0.
                })
            {
                return Some(Shortening {
                    removed: skipped,
                    roof: bounds.map(|_| (roof.clone(), active)),
                    end,
                });
            }
        }
        None
    }

    impl Disk {
        fn expanded(a: PlineVertex, b: PlineVertex, d: f64) -> Option<Self> {
            Self::expanded_at(a, b, d, 132)
        }

        fn expanded_at(a: PlineVertex, b: PlineVertex, d: f64, bits: i32) -> Option<Self> {
            let chord = vector(a, b);
            let k = difference(-a.bulge, 0.);
            let k2 = k.product(&k);
            let factor = difference(1., 0.).plus(&k2, -1.);
            let scale = difference(-4. * a.bulge, 0.);
            let shift = scale.product(&difference(d, 0.));
            let mut radius = Bound::length_at(&Expansion::norm2(&chord), bits)?
                .scale(&difference(1., 0.).plus(&k2, 1.));
            radius.mid = radius.mid.plus(&shift, 1.);
            let twice = difference(-2. * a.bulge, 0.);
            let center = [
                difference(a.x, -b.x)
                    .product(&twice)
                    .plus(&chord[1].product(&factor), 1.),
                difference(a.y, -b.y)
                    .product(&twice)
                    .plus(&chord[0].product(&factor), -1.),
            ];
            Some(Self {
                center,
                scale,
                radius,
                shift,
            })
        }

        fn shifted_height(&self, start: PlineVertex, v: &ExactVector, d: f64) -> Option<Bound> {
            let shift = self.scale.product(&difference(d, 0.));
            let mut height = Bound::length(&Expansion::norm2(v))?.scale(&shift);
            height.mid = height.mid.plus(&cross(v, &self.relative(start)), 1.);
            Some(height)
        }

        fn relative(&self, vertex: PlineVertex) -> ExactVector {
            std::array::from_fn(|i| {
                self.scale
                    .product(&difference([vertex.x, vertex.y][i], 0.))
                    .plus(&self.center[i], -1.)
            })
        }

        // At a nearly straight reflex turn, dividing two line offsets
        // by sin(theta) amplifies the uncertainty of their lengths.
        // Enclose the miter from the first normal foot instead. Its
        // tangential setback is d*tan(theta/2) < d*tan(theta), and
        // replacing |u| by its midpoint moves the scaled numerator
        // by at most 4kd times the length error in each coordinate.
        fn short_corner(
            &self,
            point: PlineVertex,
            u: &ExactVector,
            v: &ExactVector,
            d: f64,
            eps: f64,
        ) -> Option<Corner> {
            let det = cross(v, u);
            let proj = dot(u, v);
            let pad = difference(eps / 128., 0.);
            let distance = difference(d, 0.);
            if det.value() <= 0.
                || proj.value() <= 0.
                || det.value() * 2.0_f64.powi(60) >= proj.value()
                || det
                    .product(&distance)
                    .plus(&proj.product(&pad), -1.)
                    .value()
                    >= 0.
            {
                return None;
            }
            let length = Bound::length(&Expansion::norm2(u))?;
            let base = self.relative(point);
            let shift = self.scale.product(&distance);
            let den = length.mid;
            let err = shift
                .product(&length.err)
                .plus(&den.product(&self.scale).product(&pad), 1.);
            let num = std::array::from_fn(|i| Bound {
                mid: base[i]
                    .product(&den)
                    .plus(&u[1 - i].product(&shift), [-1., 1.][i]),
                err: err.clone(),
            });
            Some(Corner { num, den })
        }

        fn trim(
            &self,
            sides: &[Side],
            index: usize,
            vertices: [PlineVertex; 2],
            d: f64,
            parallel: Option<&Side>,
        ) -> Option<Result<Option<Trim>, String>> {
            let lines = [&sides[index - 1].v, &sides[index].v];
            if dot(lines[0], lines[1]).value() <= 0. {
                return None;
            }
            let [a, b] = vertices;
            let center = self.relative(a);
            let shift = self.scale.product(&difference(d, 0.));
            // A written fillet is a finite arc in its own right. Work
            // in its native disk coordinates to classify each endpoint
            // before intersecting with a shifted wall. A sharp corner
            // instead has a radius-d join centered at the source vertex.
            let round = if a.bulge < 0. {
                Some(Self::expanded(a, b, d)?)
            } else {
                None
            };
            let radius = round.as_ref().map_or_else(
                || Bound {
                    mid: shift.clone(),
                    err: Expansion::default(),
                },
                |disk| disk.radius.clone(),
            );
            let mut trim = None;
            for (end, wall) in [(0, index - 2), (1, (index + 1) % sides.len())] {
                let edge = &sides[wall];
                let w = &edge.v;
                let sign = if end == 0 { 1. } else { -1. };
                // The distance to this support is monotone over the
                // minor join if both endpoint tangents agree in sign.
                if lines.iter().any(|v| sign * cross(w, v).value() <= 0.) {
                    continue;
                }
                let local_height = |point: &ExactVector| {
                    let mut h = edge.height.clone();
                    h.mid = h.mid.plus(&cross(w, point), -1.);
                    h
                };
                let height = if let Some(disk) = &round {
                    disk.shifted_height(edge.start, w, d)?
                } else {
                    local_height(&center)
                };
                let clearance = |i: usize| {
                    let v = lines[i];
                    let length = Bound::length(&Expansion::norm2(v))?;
                    let h = if round.is_some() {
                        local_height(&self.relative(vertices[i]))
                    } else {
                        height.clone()
                    };
                    let line_end = Bound {
                        mid: dot(w, v).product(&shift),
                        err: Expansion::default(),
                    }
                    .combine(&h.product(&length), -1.)
                    .sign()?;
                    if let Some(disk) = &round {
                        let radial = disk.relative(vertices[i]);
                        // The clockwise tangent is -perp(radial).
                        if sign * dot(w, &radial).value() >= 0. {
                            return None;
                        }
                        let mut before = radius.clone();
                        before.mid = before
                            .mid
                            .plus(&disk.scale.product(&difference(d, 0.)), -1.);
                        let arc_end = radius
                            .scale(&cross(w, &radial))
                            .combine(&height.product(&before), -1.)
                            .sign()?;
                        return Some((line_end, arc_end));
                    }
                    Some((line_end, line_end))
                };
                // A non-tangent readback can leave a short join
                // straddling the wall. Returning to the approximate
                // fallback here can also close a separate channel.
                let near = clearance(end)?;
                let far = clearance(1 - end)?;
                // The previous line foot may be outside the wall while
                // the shifted radial foot is inside. The offset line
                // begins inside the enlarged fillet disk by the triangle
                // inequality. If it has left the disk at the wall, the
                // whole retained ray is exterior and no arc survives.
                let covered = || -> Option<bool> {
                    let disk = round.as_ref()?;
                    let flank = &sides[index - end];
                    let line = Side {
                        start: flank.start,
                        v: flank.v.clone(),
                        height: disk.shifted_height(flank.start, &flank.v, d)?,
                    };
                    let wall = Side {
                        start: edge.start,
                        v: w.clone(),
                        height: height.clone(),
                    };
                    let hit = if end == 1 {
                        line.meet(&wall)?
                    } else {
                        wall.meet(&line)?
                    };
                    Some(hit.power(&radius).sign()? == Ordering::Greater)
                };
                let line_wins = far.0 == Ordering::Less
                    && far.1 == Ordering::Greater
                    && near.0 == Ordering::Less
                    && covered() == Some(true);
                if near.0 != near.1 || (far.0 != far.1 && !line_wins) {
                    return Some(Err(
                        "Cannot certify the offset result at a fillet endpoint across a wall"
                            .into(),
                    ));
                }
                if near.0 == Ordering::Greater {
                    continue;
                }
                // Never trim by the extension of a non-supporting
                // edge. A later wall can be the first actual contact.
                if trim.is_some()
                    || cross(w, &vector(edge.start, a)).value() < 0.
                    || sides
                        .iter()
                        .any(|s| cross(w, &vector(edge.start, s.start)).value() < 0.)
                {
                    return None;
                }
                let mut extra = None;
                let tip = if far.0 == Ordering::Greater {
                    // The incoming wall enters the expanded disk,
                    // the outgoing wall leaves it.
                    if lines
                        .iter()
                        .any(|v| abs(cross(w, v)).plus(&abs(dot(w, v)), -1.).value() < 0.)
                    {
                        return None;
                    }
                    let local = if let Some(roof) = parallel {
                        let corner = if end == 1 {
                            roof.meet(edge)?
                        } else {
                            edge.meet(roof)?
                        };
                        extra = Some(corner.point());
                        let mut local = roof.clone();
                        local.height.mid = local.height.mid.plus(&cross(&local.v, &center), -1.);
                        local
                    } else {
                        Side {
                            start: edge.start,
                            v: w.clone(),
                            height,
                        }
                    };
                    let (points, distinct) = local.intersections(&radius).ok()??;
                    if !distinct {
                        return None;
                    }
                    // Map back to the main disk without rounding either
                    // center to a world coordinate.
                    Some(if let Some(disk) = &round {
                        std::array::from_fn(|j| {
                            points[end][j]
                                .clone()
                                .plus(&disk.center[j], 1.)
                                .product(&self.scale)
                                .refined_div(&disk.scale)
                                .plus(&self.center[j], -1.)
                        })
                    } else {
                        std::array::from_fn(|j| center[j].clone().plus(&points[end][j], 1.))
                    })
                } else {
                    None
                };
                trim = Some(Trim {
                    wall,
                    end,
                    radius: round.as_ref().map_or(shift.value(), |disk| {
                        radius
                            .mid
                            .product(&self.scale)
                            .refined_div(&disk.scale)
                            .value()
                    }),
                    tip,
                    extra,
                });
            }
            Some(Ok(trim))
        }

        // Each reflex turn on the straight chain replaces the
        // intersection of its shifted lines by a clockwise circular join.
        // Use that intersection only to walk the sides. Certify that the
        // entire correction stays clear of the disk and every other wall.
        fn bend(
            &self,
            sides: &[Side],
            run_start: &[usize],
            index: usize,
            vertices: [PlineVertex; 2],
            corner: &Corner,
            d: f64,
            eps: f64,
            trim: Option<&Trim>,
        ) -> Option<Bend> {
            let u = &sides[index - 1].v;
            let v = &sides[index].v;
            let det = cross(v, u);
            let proj = dot(u, v);
            if proj.value() <= 0. {
                return None;
            }
            // The tangent ends are d*tan(theta/2) from the intersection.
            // For an acute turn tan(theta) exceeds twice this factor.
            let slope = det.value() / proj.value();
            let mut bulge = -(0.25 * det.value().atan2(proj.value())).tan();
            let [a, b] = vertices;
            let shared =
                run_start[index] < index - 1 || run_start.get(index + 1) == Some(&run_start[index]);
            let axis = shared.then(|| sides[run_start[index]].v.clone());
            if a.bulge != 0. && axis.as_ref().is_some_and(|v| !forward_arc(a, b, v)) {
                return None;
            }
            let mut guard = (0.5 * d * slope)
                .next_up()
                .next_up()
                .next_up()
                .max(2.0_f64.powi(-72));
            let mut cost = 0.;
            if a.bulge != 0. {
                // A previous step may already have written this fillet.
                // Recover the two setbacks from the *actual* finite
                // flanks, without reconstructing a distant arc center.
                let chord = vector(a, b);
                let left = cross(v, &chord);
                let right = cross(&chord, u);
                if left.value() <= 0. || right.value() <= 0. {
                    return None;
                }
                let trim = |x: Expansion, dir: &ExactVector| {
                    x.product(&Expansion::norm2(dir).refined_sqrt())
                        .refined_div(&det)
                        .value()
                };
                let (s, t) = (trim(left, u), trim(right, v));
                let span = s.max(t);
                guard += 2. * span;
                // Compare with a tangent fillet of equal setbacks.
                // Offsetting a tangent fillet adds the same amount to
                // both setbacks. Bound both endpoint changes and the
                // bulge perturbation, before and after offsetting.
                let fit = 4. * ((s - t).abs() + span * (bulge - a.bulge).abs());
                // On very shallow turns, tangential endpoint drift can
                // dwarf the normal error. Both curves are graphs over
                // their common chord direction. Bound their distances
                // to the broken lines by flank rise plus arc sagitta.
                let rise = 4. * guard * (slope + a.bulge.abs());
                cost = if slope < 0.25 && a.bulge.abs() < 0.1 {
                    fit.min(rise)
                } else {
                    fit
                };
                if !cost.is_finite() || cost > eps * 0.5 {
                    return None;
                }
            }
            // Keep even the trial world-grid positions inside the
            // region certified free of other supports. Only replace
            // a fillet when its full chord fits the short-edge limit.
            // At a transverse cut the virtual corner formed by the
            // retained flank and the wall is within sqrt(2)*guard
            // of the miter (the crossing angle is at least pi/4).
            if let Some(t) = trim {
                let w = &sides[t.wall].v;
                let retained = if t.end == 1 { u } else { v };
                let along = abs(dot(w, retained));
                if along.value() != 0. {
                    // The extension factor is 1/sin(angle).
                    // For |cot(angle)| <= 1/4 it is less than 9/8.
                    guard *= if abs(cross(w, retained)).plus(&along, -4.).value() >= 0. {
                        1.125
                    } else {
                        2.
                    };
                }
            }
            let short = trim.is_none() && 2. * guard + cost <= eps;
            let limit = difference(if short { 2. * eps } else { guard }, 0.);
            if !guard.is_finite()
                || limit
                    .product(&proj)
                    .plus(&det.product(&difference(0.5 * d, 0.)), -1.)
                    .value()
                    <= 0.
            {
                return None;
            }
            let margin = limit.product(&self.scale);
            let mut radius = self.radius.scale(&corner.den);
            let buffer = margin.product(&corner.den);
            radius.mid = radius.mid.plus(&buffer, 1.);
            let [x, y] = &corner.num;
            let power = x
                .square()
                .combine(&y.square(), 1.)
                .combine(&radius.square(), -1.);
            if power.sign()? != Ordering::Greater {
                return None;
            }
            for (i, side) in sides.iter().enumerate() {
                // In a chain of adjacent reflex turns the infinite
                // extensions of the flanks cross one another. Their
                // finite extents are separated by projection below.
                if run_start[i] == run_start[index] || trim.is_some_and(|t| t.wall == i) {
                    continue;
                }
                let [a, b] = &side.v;
                let mut clearance = y
                    .scale(a)
                    .combine(&x.scale(b), -1.)
                    .combine(&side.height.scale(&corner.den), -1.);
                let norm = abs(a.clone()).plus(&abs(b.clone()), 1.);
                clearance.mid = clearance.mid.plus(&buffer.product(&norm), -1.);
                if clearance.sign()? != Ordering::Greater {
                    return None;
                }
            }
            let mut ends = [(u, a), (v, b)].map(|(line, vertex)| {
                let center = self.relative(vertex);
                let length = Expansion::norm2(line).refined_sqrt();
                let shift = self.scale.product(&difference(d, 0.)).refined_div(&length);
                [
                    center[0].clone().plus(&shift.product(&line[1]), -1.),
                    center[1].clone().plus(&shift.product(&line[0]), 1.),
                ]
            });
            if let Some(t) = trim {
                ends[t.end] = t.tip.clone()?;
                let chord = std::array::from_fn(|i| ends[1][i].clone().plus(&ends[0][i], -1.));
                let half = 0.5 * Expansion::norm2(&chord).value().sqrt();
                let r = t.radius;
                bulge = -half / (r + ((r - half) * (r + half)).sqrt());
                if !(bulge < 0. && bulge > -1.) {
                    return None;
                }
            }
            // The two finite flanks still meet at the same computed
            // corner if the entire join is below the edge threshold.
            // Account for that approximation in the writeback budget.
            if short {
                cost += guard;
            }
            Some(Bend {
                index: trim.filter(|t| t.end == 1).map_or(index, |t| t.wall),
                axis,
                cut_end: trim.map(|t| t.end),
                ends,
                bulge,
                cost,
                extra: trim.and_then(|t| t.extra.clone().map(|p| (t.end, p))),
                miter: short.then(|| Miter {
                    sources: vertices,
                    flanks: [u.clone(), v.clone()],
                    d,
                    limit: eps - cost,
                }),
            })
        }

        // An axis-aligned wall has an exact dyadic offset coordinate.
        // Intersections computed by different divisions may land on
        // opposite sides of a binary64 midpoint. Use the same exact
        // support for every incident endpoint before the final rounding.
        fn align(&self, side: &Side, point: &mut ExactVector) {
            for j in 0..2 {
                if side.v[j].value() == 0. {
                    let sign = [-1., 1.][j] * side.v[1 - j].value().signum();
                    point[j] = self.relative(side.start)[j].clone().plus(&self.shift, sign);
                }
            }
        }

        fn world(&self, t: &ExactVector) -> [f64; 2] {
            std::array::from_fn(|i| {
                self.center[i]
                    .clone()
                    .plus(&t[i], 1.)
                    .refined_div(&self.scale)
                    .value()
            })
        }

        // Apply corrections to the actual positions in this output
        // cycle. A split can put neighbouring input bends on different
        // faces, and a surviving fillet emits more than one vertex.
        fn finish_bends(
            p: &mut Polyline,
            origin: [f64; 2],
            joins: &[(usize, &Bend)],
        ) -> Result<f64, String> {
            let mut cost = 0.;
            for &(i, join) in joins {
                cost += join.cost;
                if let Some(miter) = &join.miter {
                    cost += miter.place(p, i, origin)?;
                }
            }
            // Placing a second short join can move a neighbour of the
            // first. Check both final frames after all moves are made.
            if !joins.is_empty() {
                let n = p.vertex_count();
                for &(i, join) in joins {
                    if join.miter.is_none() && join.axis.is_none() {
                        continue;
                    }
                    for [dx, dy] in [[0.; 2], origin] {
                        let at = |j: usize| {
                            let v = p.at(j % n);
                            PlineVertex::new(v.x + dx, v.y + dy, v.bulge)
                        };
                        if join.miter.is_some()
                            && exact_turn(at(i + n - 1), at(i), at(i + 1)) != Ordering::Less
                        {
                            return Err("World writeback reversed a short reflex turn".into());
                        }
                        if let Some(axis) = &join.axis {
                            // At a cut the incident exterior wall is
                            // outside the chain's projection interval.
                            let i = i + usize::from(matches!(join.extra, Some((0, _))));
                            let j = i + usize::from(join.miter.is_none());
                            if (join.cut_end != Some(0)
                                && dot(&vector(at(i + n - 1), at(i)), axis).value() <= 0.)
                                || (join.cut_end != Some(1)
                                    && dot(&vector(at(j), at(j + 1)), axis).value() <= 0.)
                                || (j != i && !forward_arc(at(i), at(j), axis))
                            {
                                return Err("World writeback reversed a finite reflex chain".into());
                            }
                        }
                    }
                }
            }
            Ok(cost)
        }

        // Every exterior run ends on the upper half of the circle in
        // chord coordinates. Its closing arc is clockwise and minor.
        fn close(
            &self,
            run: &[(ExactVector, f64)],
            walls: &[usize],
            origin: [f64; 2],
            touching: bool,
            joins: &[(usize, &Bend)],
        ) -> Result<(Polyline, bool, f64), String> {
            let last = run.len() - 1;
            let chord = std::array::from_fn(|i| run[0].0[i].clone().plus(&run[last].0[i], -1.));
            let sum = std::array::from_fn(|i| run[0].0[i].clone().plus(&run[last].0[i], 1.));
            let k = Expansion::norm2(&chord).value().sqrt()
                / (2. * self.radius.mid.value() + Expansion::norm2(&sum).value().sqrt());
            if !(k > 0. && k <= 1.) {
                return Err("Invalid circular cut at writeback".into());
            }
            let mut p = Polyline::new_closed();
            for (i, (t, bulge)) in run.iter().enumerate() {
                let [x, y] = self.world(t);
                p.add(x, y, if i == last { -k } else { *bulge });
            }
            // For shared contacts, construct on the world grid when it
            // embeds exactly into the local frame. Charge the displacement
            // before certifying the adjacent rays in both frames.
            let mut cost = 0.;
            if touching && origin != [0.; 2] {
                let mut aligned = p.clone();
                let displacement = translate(&mut aligned, origin[0], origin[1]);
                if displacement > 0. && translate(&mut aligned, -origin[0], -origin[1]) == 0. {
                    p = aligned;
                    cost = displacement;
                }
            }
            cost += Self::finish_bends(&mut p, origin, joins)?;
            cost += pocket::preserve_opening(&mut p, origin, walls, last)?;
            Ok((p, false, cost))
        }

        fn clip(
            &self,
            sides: &[Side],
            cycle: &[(usize, Corner)],
            origin: [f64; 2],
            bends: &[Bend],
        ) -> Result<Rings, String> {
            let n = cycle.len();
            let mut owners = vec![None; sides.len()];
            for bend in bends {
                if owners[bend.index].replace(bend).is_some() {
                    return Err("Two clipped joins occupy the same wall endpoint".into());
                }
            }
            let append = |run: &mut Vec<_>, joins: &mut Vec<_>, j: usize| {
                let (index, corner) = &cycle[j];
                let first = run.len();
                if let Some(join) = owners[*index] {
                    joins.push((run.len(), join));
                    if join.miter.is_some() {
                        run.push((corner.point(), 0.));
                    } else {
                        if let Some((0, v)) = &join.extra {
                            run.push((v.clone(), 0.));
                        }
                        run.push((join.ends[0].clone(), join.bulge));
                        run.push((join.ends[1].clone(), 0.));
                        if let Some((1, v)) = &join.extra {
                            run.push((v.clone(), 0.));
                        }
                    }
                } else {
                    run.push((corner.point(), 0.));
                }
                self.align(&sides[cycle[(j + n - 1) % n].0], &mut run[first].0);
                let last = run.len() - 1;
                self.align(&sides[*index], &mut run[last].0);
            };
            let polygon = || {
                let mut p = Polyline::new_closed();
                let mut run = Vec::with_capacity(n);
                let mut joins = Vec::new();
                for j in 0..n {
                    append(&mut run, &mut joins, j);
                }
                for (v, bulge) in run {
                    let [x, y] = self.world(&v);
                    p.add(x, y, bulge);
                }
                let cost = Self::finish_bends(&mut p, origin, &joins)?;
                Ok(vec![(p, false, cost)])
            };
            let mut outside = Vec::with_capacity(n);
            for (i, (index, a)) in cycle.iter().enumerate() {
                let sign = a
                    .power(&self.radius)
                    .sign()
                    .ok_or("Cannot resolve a corner at a circular cut")?;
                if sign == Ordering::Equal {
                    // At a supporting vertex both incident rays leave
                    // the disk. The entire convex polygon then lies in
                    // the exterior tangent half-plane, with no arc left.
                    let incoming = &sides[cycle[(i + n - 1) % n].0].v;
                    let before = a
                        .along(incoming)
                        .sign()
                        .ok_or("Unresolved incoming tangent")?;
                    let after = a
                        .along(&sides[*index].v)
                        .sign()
                        .ok_or("Unresolved outgoing tangent")?;
                    if before != Ordering::Greater && after != Ordering::Less {
                        if !bends.is_empty() {
                            return Err(
                                "Cannot certify an exterior contact on a reflex face".into()
                            );
                        }
                        return polygon();
                    }
                }
                outside.push(sign == Ordering::Greater);
            }
            let mut cuts = Vec::with_capacity(n);
            let mut protect = vec![false; n];
            let mut touching = false;
            for (i, (index, a)) in cycle.iter().enumerate() {
                let edge = &sides[*index];
                let b = &cycle[(i + 1) % n].1;
                let (from, to) = (outside[i], outside[(i + 1) % n]);
                if !from && !to {
                    cuts.push(None);
                    continue;
                }
                let cut = if from && to {
                    let before = a.along(&edge.v).sign();
                    let after = b.along(&edge.v).sign();
                    if before == Some(Ordering::Greater) || after == Some(Ordering::Less) {
                        None
                    } else {
                        let hits = edge.intersections(&self.radius)?;
                        if hits.is_some() && (before.is_none() || after.is_none()) {
                            return Err("Cannot place a cut on the finite wall".into());
                        }
                        match hits {
                            None => {
                                protect[i] = edge.height.mid.value() < 0.;
                                None
                            }
                            // An exterior tangency removes no area.
                            Some((_, false)) if edge.height.mid.value() > 0. => None,
                            Some((points, distinct)) => {
                                touching |= !distinct;
                                if distinct {
                                    let [p, q] = points.each_ref().map(|t| self.world(t));
                                    for shift in [[0.; 2], origin] {
                                        let gap = std::array::from_fn(|j| {
                                            difference(q[j] + shift[j], p[j] + shift[j])
                                        });
                                        if dot(&gap, &edge.v).value() <= 0. {
                                            return Err("World writeback closed a positive channel separation".into());
                                        }
                                    }
                                }
                                Some(points)
                            }
                        }
                    }
                } else {
                    Some(
                        edge.intersections(&self.radius)?
                            .ok_or("Missing circular cut on an offset edge")?
                            .0,
                    )
                };
                cuts.push(cut.map(|mut points| {
                    for pt in &mut points {
                        self.align(edge, pt);
                    }
                    points
                }));
            }
            // The shifted chord itself may have disappeared. The polygon
            // is strictly above the circle center, so without crossings it
            // is wholly covered or wholly exposed, never an annulus.
            let Some(first) = cuts.iter().position(Option::is_some) else {
                if cycle.is_empty() || !outside[0] {
                    return Ok(vec![]);
                }
                return polygon();
            };
            // Walk CCW from the first cut. Each run of exposed vertices
            // has a unique closing arc, even if it spans the input seam.
            let mut output = vec![];
            let mut run = vec![];
            let mut walls = vec![];
            let mut joins = Vec::new();
            for step in 0..=n {
                let i = (first + step) % n;
                let exposed = outside[(i + 1) % n];
                if let Some([enter, exit]) = &cuts[i] {
                    if !run.is_empty() {
                        run.push((enter.clone(), 0.));
                        output.push(self.close(&run, &walls, origin, touching, &joins)?);
                        joins.clear();
                        run.clear();
                        walls.clear();
                    }
                    if step == n {
                        break;
                    }
                    if exposed {
                        run.push((exit.clone(), 0.));
                    }
                } else if protect[i] {
                    walls.push(run.len() - 1);
                }
                if exposed {
                    append(&mut run, &mut joins, (i + 1) % n);
                }
            }
            Ok(output)
        }
    }

    struct Part {
        disk: Disk,
        front: disks::Front,
        edge: Edge,
        angle: f64,
        start: bool,
        end: bool,
    }

    impl Part {
        // At a written seam the two finite arcs can differ by a few
        // ulps. Bound the change of the radial distance across the
        // window from the difference of their unit normals. The extra
        // quadratic term covers the endpoint sector between normals.
        fn seam(&self, next: &Part, d: f64, window: f64, limit: f64) -> bool {
            let (a, b) = (self.edge.end, next.edge.start);
            if a.x != b.x || a.y != b.y || !self.start || !next.end {
                return false;
            }
            let (c, r) = &self.front;
            let (u, t) = &next.front;
            let radius = r.value().min(t.value()) - d;
            if radius < d {
                return false;
            }
            let [x, y] = std::array::from_fn(|i| c[i].clone().plus(&u[i], -1.).value());
            let angle = 4. * x.hypot(y) / radius + 32. * f64::EPSILON;
            angle < 1e-10 && 8. * angle * (window + angle * d) < limit
        }

        // The support circle alone does not distinguish the two
        // half-edges at a seam. Test both radial cuts of the finite arc.
        fn contains(&self, x: [f64; 2]) -> bool {
            let v = self.disk.relative(PlineVertex::new(x[0], x[1], 0.));
            cross(&self.disk.relative(self.edge.start), &v).value() < 0.
                && cross(&v, &self.disk.relative(self.edge.end)).value() < 0.
        }

        fn clear(&self, x: [f64; 2], incident: bool, limit: f64, window: f64, d: f64) -> bool {
            let disk = &self.disk;
            let rel = disk.relative(PlineVertex::new(x[0], x[1], 0.));
            let power = disk.radius.square();
            let gap = Expansion::norm2(&rel).plus(&power.mid, -1.).value();
            let margin = disk.scale.value() * disk.radius.mid.value() * limit;
            if incident {
                gap.abs() + power.err.value() < margin
            } else {
                // Nonadjacent disks must also miss the arc interior.
                // On a chord of length <= 2w the power drops by at most
                // w虏 below the smaller endpoint power. The arc deviates
                // by at most 2w虏/d. Adjacent cuts are transverse and
                // cannot cross again within this window.
                let s = disk.scale.value();
                let reserve = 4. * window * window * s * (s + disk.radius.mid.value() / d);
                gap - power.err.value() > 32. * margin + reserve
            }
        }
    }

    // A transverse cut must still be on both finite sweeps after
    // rounding. Test the two radial cuts against the exact input
    // centres, without fitting a shared radius to a written seam.
    pub(super) fn finite_cut(a: Edge, b: Edge, d: f64) -> Option<(Probe, f64, f64)> {
        let disk = |e: Edge| Disk::expanded(e.start, e.end, d);
        let (left, right) = (disk(a)?, disk(b)?);
        // Resolve the cut relative to the seam. At a distant corner
        // the last rounding to world coordinates can exceed the entire
        // clearance of the discarded arc. Test both points separately.
        let anchor = a.end;
        let front = |p: &Disk| {
            (
                p.relative(anchor)
                    .map(|x| Expansion::default().plus(&x, -1.).refined_div(&p.scale)),
                p.radius.mid.refined_div(&p.scale),
            )
        };
        let [point, _] = disks::front_chord(&front(&left), &front(&right))??;
        let (_, error) = checked_translation(anchor.x, anchor.y, point[0], point[1]);
        let rounding = error[0].hypot(error[1]);
        let mut normals = [[0.; 2]; 2];
        let mut residual = 0.;
        let mut margin = f64::INFINITY;
        let mut radius = f64::INFINITY;
        for (i, (e, disk)) in [(a, left), (b, right)].into_iter().enumerate() {
            let mut v = disk.relative(anchor);
            for (x, delta) in v.iter_mut().zip(point) {
                *x = x
                    .clone()
                    .plus(&disk.scale.product(&difference(delta, 0.)), 1.);
            }
            let squared = Expansion::norm2(&v);
            let length = squared.value().sqrt();
            let scale = disk.scale.value();
            let power = disk.radius.square();
            let error = squared.plus(&power.mid, -1.).value().abs() + power.err.value();
            residual += error / (2. * scale * length);
            normals[i] = v.each_ref().map(|x| x.value() / length);
            radius = radius.min(length / scale);
            for (p, sign) in [(e.start, -1.), (e.end, 1.)] {
                let ray = disk.relative(p);
                let dist = sign * cross(&ray, &v).value()
                    / (scale * Expansion::norm2(&ray).value().sqrt());
                margin = margin.min(dist);
            }
        }
        // At the written cut, the exact equations for a correction x
        // have unit-normal linear terms and quadratic terms |x|虏/(2R).
        // Inverting the two normals costs at most 1/sin(theta) times
        // the sum of residuals. Within 1e-5 R the quadratic correction
        // is below 0.01 of this ball, including scalar rounding.
        let [u, v] = normals;
        let sine = u[0] * v[1] - u[1] * v[0];
        let bound = 1.01 * residual / sine;
        (sine > 0.1 && bound < radius * 1e-5 && bound + rounding < margin).then_some((
            Probe {
                anchor,
                dx: point[0],
                dy: point[1],
            },
            bound,
            rounding,
        ))
    }

    // A small component of a split can lose one active arc when a
    // proximity clip combines two cuts. Use its interior only as a
    // seed. Rebuild the cycle from the *written* finite source arcs.
    // Every selected arc must reach the whole neighbourhood radially.
    // Unrelated arcs (including extensions of the same circle) stay out.
    pub(super) fn refine_island(
        p: &Polyline,
        seed: &Polyline,
        d: f64,
        eps: f64,
        level: &mut u8,
    ) -> Option<(Polyline, f64)> {
        let n = seed.vertex_count();
        if !(3..=12).contains(&n) || p.vertex_count() > 24 || fraction_bits(d) > 128 {
            return None;
        }
        // A proximity join can insert A -> B -> A at a short seam.
        // Allow this walk only to locate the neighbourhood. Do not
        // remove a loop or interpret its orientation as a face.
        let mut folded = None;
        for (i, a) in seed.iter_vertexes().enumerate() {
            if a.bulge < 0. {
                continue;
            }
            let (b, c) = (seed.at((i + 1) % n), seed.at((i + 2) % n));
            let chord = (a.x - b.x).hypot(a.y - b.y);
            if folded.is_some()
                || a.bulge != 0.
                || !(-1e-8..0.).contains(&b.bulge)
                || a.x != c.x
                || a.y != c.y
                || !(chord > 0. && chord < eps)
            {
                return None;
            }
            folded = Some((i, -0.5 * chord * b.bulge));
        }
        let mut q = [0., 0.];
        let vertices = if folded.is_some() {
            n.checked_sub(2).filter(|n| *n >= 3)?
        } else {
            n
        };
        let points = || {
            seed.iter_vertexes().enumerate().filter_map(|(i, v)| {
                (!folded.is_some_and(|(j, _)| i == j || i == (j + 1) % n)).then_some(v)
            })
        };
        for v in points() {
            q[0] += v.x / vertices as f64;
            q[1] += v.y / vertices as f64;
        }
        let reach = |x: [f64; 2]| (x[0] - q[0]).hypot(x[1] - q[1]);
        let span = points().map(|v| reach([v.x, v.y])).fold(0., f64::max);
        if !(span > 0. && span < d * 1e-5) || q.iter().any(|&x| fraction_bits(x) > 128) {
            return None;
        }
        let probe = Probe {
            anchor: PlineVertex::new(q[0], q[1], 0.),
            dx: 0.,
            dy: 0.,
        };
        let window = span * 4.;
        let limit = (span * 1e-9).min(eps * 1e-4);
        if folded.is_some_and(|(_, height)| height > limit) {
            return None;
        }
        let mut parts = Vec::new();
        for (a, b) in p.iter_segments() {
            let edge = Edge::new((a, b)).ok()?;
            let pad = 128. * f64::EPSILON * (d + edge.length + a.x.abs() + a.y.abs());
            if edge.distance(probe) > d + window + pad {
                continue;
            }
            if !(-1.0..0.).contains(&a.bulge)
                || [a.x, a.y, b.x, b.y, a.bulge]
                    .iter()
                    .any(|&x| fraction_bits(x) > 128)
            {
                return None;
            }
            let disk = Disk::expanded(a, b, d)?;
            let center = disk.center.each_ref().map(|x| x.refined_div(&disk.scale));
            let radius = disk.radius.mid.refined_div(&disk.scale);
            let radial = |v: PlineVertex| [v.x - center[0].value(), v.y - center[1].value()];
            let u = radial(probe.anchor);
            let cross = |x: [f64; 2], y: [f64; 2]| x[0] * y[1] - x[1] * y[0];
            let guard = (window + pad + 128. * f64::EPSILON * radius.value()) * radius.value();
            let start = cross(radial(a), u) < -guard;
            let end = cross(u, radial(b)) < -guard;
            if !start && !end {
                return None;
            }
            parts.push(Part {
                angle: (-u[1]).atan2(-u[0]),
                disk,
                front: (center, radius),
                start,
                end,
                edge,
            });
        }
        let mut active = Vec::new();
        for (i, a) in parts.iter().enumerate() {
            if a.start && a.end {
                active.push((a, a));
            } else if a.start {
                let b = &parts[(i + 1) % parts.len()];
                if b.start || !a.seam(b, d, window, limit) {
                    return None;
                }
                active.push((a, b));
            } else if parts[(i + parts.len() - 1) % parts.len()].end {
                return None;
            }
        }
        let count = active.len();
        if !(3..=12).contains(&count) {
            return None;
        }
        active.sort_by(|a, b| a.0.angle.total_cmp(&b.0.angle));
        // Test the constructed cuts against the original enclosures.
        // The first two supports meet transversely. Every other disk
        // must be strictly clear, including the rounding margin.
        let check = |x: [f64; 2], incident: Option<(usize, usize)>| {
            if x.iter().any(|&t| !t.is_finite() || fraction_bits(t) > 128) {
                return false;
            }
            active.iter().enumerate().all(|(k, &(a, b))| {
                let on = incident.is_some_and(|(i, j)| k == i || k == j);
                a.clear(x, on, limit, window, d)
                    && (std::ptr::eq(a, b) || b.clear(x, on, limit, window, d))
            })
        };
        if !check(q, None) || crate::arrangement_span::inside_with_level(q, p, level) != Ok(true) {
            return None;
        }
        let mut tips = Vec::with_capacity(count);
        for i in 0..count {
            let j = (i + 1) % count;
            let (a, b) = (active[i].1, active[j].0);
            // CCW ordered normals put the near cut on the left of
            // the directed line of centres. Avoid ill-conditioned pairs.
            if (b.angle - a.angle).sin() < 0.05 {
                return None;
            }
            let [x, _] = disks::front_chord(&a.front, &b.front)??;
            if reach(x) > window * 0.75
                || !check(x, Some((i, j)))
                || !a.contains(x)
                || !b.contains(x)
            {
                return None;
            }
            tips.push(x);
        }
        let mut result = Polyline::new_closed();
        for i in 0..count {
            let [x, y] = tips[(i + count - 1) % count];
            let [u, v] = tips[i];
            let chord = (u - x).hypot(v - y);
            let (c, r) = &active[i].0.front;
            if (x - q[0]) * (v - q[1]) <= (y - q[1]) * (u - q[0])
                || (x - c[0].value()) * (v - y) >= (y - c[1].value()) * (u - x)
                || chord <= 32. * limit
            {
                return None;
            }
            let s = chord / (2. * r.value());
            result.add(x, y, -s / (1. + (1. - s * s).sqrt()));
        }
        (stable_area(&result) > 0.
            && crate::arrangement_span::inside_with_level(q, &result, level) == Ok(true)
            && !arrangement::self_crossing(&result, level).ok()?)
        .then_some((result, 32. * limit))
    }

    // For an input disk, moving both diameter endpoints by at most e
    // moves its centre by at most e and changes its radius by at most e.
    // Enclose very fine coordinates on the same grid as the witness.
    // This enclosure is for clearance proofs only, never construction.
    fn enclosing_disk(p: &Polyline, d: f64) -> Option<Disk> {
        if !disks::is_disk(p) || p.at(0).bulge != -1. {
            return None;
        }
        let grid = 2_f64.powi(128);
        let round = |x: f64| (x * grid).round() / grid;
        let snap = |v: PlineVertex| PlineVertex::new(round(v.x), round(v.y), -1.);
        let (a, b) = (p.at(0), p.at(1));
        let (u, v) = (snap(a), snap(b));
        let mut disk = Disk::expanded(u, v, d)?;
        if [a.x, a.y, b.x, b.y] != [u.x, u.y, v.x, v.y] {
            // Each endpoint moves by less than one step. Radius and
            // centre in Disk::expanded are scaled by 4 for semicircles.
            disk.radius.mid.add(8. / grid);
        }
        Some(disk)
    }

    pub(super) enum Search<'a> {
        Resolution,
        Missing(&'a [(Polyline, bool, f64)]),
        Short,
    }

    // Prove isolation of a strictly feasible point. The square centred
    // on it has diagonal eps/sqrt(2). Cover the entire perimeter by
    // testing sample distances against d minus the sample spacing.
    // Distance to a finite edge is 1-Lipschitz, so even a contact
    // between samples cannot connect this component to a larger face.
    fn short_component(
        q: &ExactVector,
        d: f64,
        eps: f64,
        arcs: &[(PlineVertex, PlineVertex)],
        disks: &[Disk],
        walls: &[(PlineVertex, ExactVector, Expansion)],
    ) -> bool {
        let step = eps / 32.;
        if step <= 0. || step >= d || fraction_bits(step) > 128 {
            return false;
        }
        let reach = difference(d, step);
        let reach2 = reach.product(&reach);
        let limits: Vec<_> = arcs
            .iter()
            .zip(disks)
            .map(|(&(a, b), s)| {
                let start = s.relative(a);
                let end = s.relative(b);
                let r = Expansion::norm2(&start);
                let mut bound = s.radius.clone();
                bound.mid = bound.mid.plus(&s.scale.product(&difference(step, 0.)), -1.);
                let power = bound.square();
                (start, end, r, power.mid.plus(&power.err, -1.))
            })
            .collect();
        let covered = |p: &ExactVector| {
            let relative = |a: PlineVertex| {
                std::array::from_fn(|h| p[h].clone().plus(&difference([a.x, a.y][h], 0.), -1.))
            };
            for (a, v, _) in walls {
                let delta = relative(*a);
                let len = Expansion::norm2(v);
                let t = dot(v, &delta);
                if t.value() >= 0. && t.plus(&len, -1.).value() <= 0. {
                    let h = cross(v, &delta);
                    if h.product(&h).plus(&len.product(&reach2), -1.).value() < 0. {
                        return true;
                    }
                }
            }
            for ((&(a, b), s), (start, end, r, limit)) in arcs.iter().zip(disks).zip(&limits) {
                let v = std::array::from_fn(|h| p[h].product(&s.scale).plus(&s.center[h], -1.));
                let power = Expansion::norm2(&v);
                if power.clone().plus(limit, -1.).value() >= 0. {
                    continue;
                }
                if cross(start, &v).value() <= 0.
                    && cross(&v, end).value() <= 0.
                    && power.plus(r, -1.).value() >= 0.
                {
                    return true;
                }
                if [a, b]
                    .iter()
                    .any(|&x| Expansion::norm2(&relative(x)).plus(&reach2, -1.).value() < 0.)
                {
                    return true;
                }
            }
            false
        };
        for k in -8..8 {
            for [x, y] in [[8, k], [-8, k], [k, 8], [k, -8]] {
                let p = std::array::from_fn(|h| {
                    q[h].clone().plus(
                        &difference(step, 0.).product(&difference([x, y][h] as f64, 0.)),
                        1.,
                    )
                });
                if !covered(&p) {
                    return false;
                }
            }
        }
        true
    }

    // A nearly exhausted face can lose all its arcs at once. The
    // maximum of the minimum disk power often lies where three
    // expanded supports have equal power. Use radical centers only
    // as candidates. Certify strict clearance from every original
    // support, and membership in the original finite face, separately.
    // With no output this estimates a surviving feature size. After
    // clipping only witnesses outside all returned rings are relevant.
    pub(super) fn clearance(
        input: &[Polyline],
        d: f64,
        eps: f64,
        search: Search<'_>,
        level: &mut u8,
    ) -> Option<f64> {
        let finite = !matches!(search, Search::Resolution);
        let output = match search {
            Search::Missing(rings) => rings,
            _ => &[],
        };
        if d <= 0. || input.is_empty() || input.len() > 13 {
            return None;
        }
        let p = input.iter().find(|p| p.vertex_count() >= 3)?;
        if p.vertex_count() > 24 {
            return None;
        }
        let count = p.iter_vertexes().filter(|v| v.bulge < 0.).count() + input.len() - 1;
        if !(2..=12).contains(&count)
            || (count == 2 && (!finite || !p.iter_vertexes().any(|v| v.bulge == 0.)))
            || stable_area(p) <= 0.
            || fraction_bits(d) > 128
            || !p.iter_vertexes().all(|v| {
                (-1.0..=0.).contains(&v.bulge)
                    && [v.x, v.y, v.bulge]
                        .into_iter()
                        .all(|x| fraction_bits(x) <= 128)
            })
        {
            return None;
        }
        // The transverse opening at opposite arc endpoints scales with
        // d. Carry its smaller binary places into both the probe and
        // the radius enclosure. Only finite-edge checks use the finer
        // grid. With at most 128 input fractional bits, the scaled
        // radius uses at most 192 + 2*128 bits and its square 896.
        let extra = if finite {
            (1023 - (d.to_bits() >> 52) as i32).clamp(0, 60)
        } else {
            0
        };
        let grid = 2_f64.powi(128 + extra);
        let arcs: Vec<_> = p.iter_segments().filter(|(a, _)| a.bulge < 0.).collect();
        let disks = arcs
            .iter()
            .copied()
            .map(|(a, b)| Disk::expanded_at(a, b, d, 132 + extra))
            .chain(
                input
                    .iter()
                    .filter(|ring| !std::ptr::eq(*ring, p))
                    .map(|ring| enclosing_disk(ring, d)),
            )
            .collect::<Option<Vec<_>>>()?;
        let shift = difference(d, 0.);
        let d2 = shift.product(&shift);
        let walls: Vec<_> = p
            .iter_segments()
            .filter(|(a, _)| a.bulge == 0.)
            .map(|(a, b)| {
                let v = vector(a, b);
                let threshold = Expansion::norm2(&v).product(&d2);
                (a, v, threshold)
            })
            .collect();
        let sites: Vec<_> = disks
            .iter()
            .map(|s| {
                let c = s.center.each_ref().map(|x| x.refined_div(&s.scale));
                let r = s.radius.mid.refined_div(&s.scale);
                (c, r.product(&r))
            })
            .collect();
        let test = |point: ExactVector, level: &mut u8| {
            let q = point.each_ref().map(Expansion::value);
            if !q.iter().all(|&x| x.is_finite() && x.abs() <= 4e9) {
                return None;
            }
            // Round the candidate to a dyadic grid before the power
            // test. The support numerator has at most 384 fractional
            // bits even when the probe uses the finer grid.
            let mut candidate = [Expansion::default(), Expansion::default()];
            let mut probe_error = 0.;
            for i in 0..2 {
                let hi = (q[i] * grid).round() / grid;
                let tail = point[i].clone().plus(&difference(hi, 0.), -1.).value();
                let lo = (tail * grid).round() / grid;
                // The rounded probe used for containment lies in the
                // same open disk as the exact candidate.
                let drift = (q[i] - hi).abs() + lo.abs();
                if drift >= 0.25 * d {
                    return None;
                }
                probe_error += drift;
                candidate[i] = difference(hi, -lo);
            }
            // Distance to every supporting line is a lower bound on
            // distance to the corresponding finite straight edge.
            let mut nearest = f64::INFINITY;
            for (a, v, threshold) in &walls {
                let rel = std::array::from_fn(|i| {
                    candidate[i]
                        .clone()
                        .plus(&difference([a.x, a.y][i], 0.), -1.)
                });
                let h = cross(v, &rel);
                let gap = h.product(&h).plus(threshold, -1.).value();
                if gap <= 0. {
                    return None;
                }
                let len = Expansion::norm2(v).value().sqrt();
                nearest = nearest.min(gap / (len * (h.value().abs() + d * len)));
            }
            for (index, s) in disks.iter().enumerate() {
                let rel =
                    std::array::from_fn(|i| candidate[i].product(&s.scale).plus(&s.center[i], -1.));
                let r2 = s.radius.square();
                let z = Expansion::norm2(&rel);
                // Rationalize the radial difference. Only the sign of
                // the exact numerator certifies strict clearance.
                let gap = z.clone().plus(&r2.mid, -1.).plus(&r2.err, -1.).value();
                if gap <= 0. {
                    // A neighbouring circle can cover the probe only
                    // on an extension of the original clockwise sweep.
                    // Outside the finite sweep the nearest point is an
                    // endpoint. Extra full disks have no such exemption.
                    if !finite {
                        return None;
                    }
                    let &(a, b) = arcs.get(index)?;
                    if cross(&s.relative(a), &rel).value() <= 0.
                        && cross(&rel, &s.relative(b)).value() <= 0.
                    {
                        return None;
                    }
                    for end in [a, b] {
                        let delta = std::array::from_fn(|i| {
                            candidate[i]
                                .clone()
                                .plus(&difference([end.x, end.y][i], 0.), -1.)
                        });
                        let z = Expansion::norm2(&delta);
                        let gap = z.clone().plus(&d2, -1.).value();
                        if gap <= 0. {
                            return None;
                        }
                        nearest = nearest.min(gap / (z.value().sqrt() + d));
                    }
                    continue;
                }
                let sum = z.value().sqrt() + s.radius.mid.value() + s.radius.err.value();
                nearest = nearest.min(gap / (s.scale.value() * sum));
            }
            if matches!(search, Search::Short)
                && (nearest >= eps || !short_component(&candidate, d, eps, &arcs, &disks, &walls))
            {
                return None;
            }
            // A connected input may split into several pieces. An
            // interior witness is only evidence of loss if it is also
            // outside every returned face, away from writeback error.
            let probe = Probe {
                anchor: PlineVertex::new(q[0], q[1], 0.),
                dx: 0.,
                dy: 0.,
            };
            for (ring, _, cost) in output {
                if crate::arrangement_span::inside_with_level(q, ring, level) != Ok(false) {
                    return None;
                }
                for segment in ring.iter_segments() {
                    let edge = Edge::new(segment).ok()?;
                    let scale = q[0].abs()
                        + q[1].abs()
                        + edge.length
                        + edge.start.x.abs()
                        + edge.start.y.abs();
                    let pad = 4. * eps + cost + probe_error + 128. * f64::EPSILON * scale;
                    if !(edge.distance(probe) > pad) {
                        return None;
                    }
                }
            }
            crate::arrangement_span::inside_with_level(q, p, level)
                .ok()?
                .then_some(nearest)
        };
        if let Some(gap) = test([Expansion::default(), Expansion::default()], level) {
            return Some(gap);
        }
        // Exactly opposing subdivision points can leave a pocket
        // narrower than one coordinate ULP. Along their perpendicular
        // bisector the endpoint clearance grows only quadratically.
        // Use the first-order power constraints to place a trial point
        // across that narrow interval. Only the exact test above can
        // conclude that a component survives.
        if finite && arcs.len() >= 3 {
            let diameter = difference(2. * d, 0.);
            let diameter2 = diameter.product(&diameter);
            for (i, &(a, _)) in arcs.iter().enumerate() {
                for &(b, _) in &arcs[..i] {
                    let ab = vector(a, b);
                    if Expansion::norm2(&ab).plus(&diameter2, -1.).value() != 0. {
                        continue;
                    }
                    let base: ExactVector = [
                        difference(0.5 * a.x, -0.5 * b.x),
                        difference(0.5 * a.y, -0.5 * b.y),
                    ];
                    let e = ab.each_ref().map(|v| v.value() / (2. * d));
                    // Sample at each binary scale and its midpoint
                    // down to the resolution of the certificate grid.
                    for side in [-1., 1.] {
                        let start = side * 8. * f64::EPSILON * d;
                        let steps = std::iter::successors(Some(start), |v| Some(0.5 * v));
                        for t in steps.flat_map(|v| [v, 0.75 * v]) {
                            let span = t * t / (2. * d);
                            if span < 0.5 / grid {
                                break;
                            }
                            let mut lo = -span;
                            let mut hi = span;
                            let trial: ExactVector = std::array::from_fn(|h| {
                                base[h]
                                    .clone()
                                    .plus(&difference(t * e[1 - h], 0.), [-1., 1.][h])
                            });
                            for (&(start, end), s) in arcs.iter().zip(&disks) {
                                let v = std::array::from_fn(|h| {
                                    trial[h].product(&s.scale).plus(&s.center[h], -1.)
                                });
                                if cross(&s.relative(start), &v).value() > 0.
                                    || cross(&v, &s.relative(end)).value() > 0.
                                {
                                    continue;
                                }
                                let slope = 2.
                                    * s.scale.value()
                                    * (v[0].value() * e[0] + v[1].value() * e[1]);
                                let power = Expansion::norm2(&v)
                                    .plus(&s.radius.square().mid, -1.)
                                    .value();
                                if slope > 0. {
                                    lo = lo.max(-power / slope);
                                }
                                if slope < 0. {
                                    hi = hi.min(-power / slope);
                                }
                                if lo >= hi {
                                    break;
                                }
                            }
                            if lo < hi {
                                let q = std::array::from_fn(|h| {
                                    trial[h]
                                        .clone()
                                        .plus(&difference((lo + hi) * 0.5 * e[h], 0.), 1.)
                                });
                                if let Some(gap) = test(q, level) {
                                    return Some(gap);
                                }
                            }
                        }
                    }
                }
            }
        }
        for i in 1..sites.len() {
            let (c, r) = &sites[i];
            let bisector = |j: usize| {
                let (a, t) = &sites[j];
                let u = std::array::from_fn(|h| a[h].clone().plus(&c[h], -1.));
                let power = Expansion::norm2(&u).plus(r, 1.).plus(t, -1.);
                (u, power)
            };
            // A wall and two fronts can isolate a face without a third
            // circle. Probe the radical axis just inside the moving
            // wall. Preserve the sub-ULP inward step in an expansion.
            // All finite-edge and membership checks still apply.
            for j in 0..i {
                let (u, g) = bisector(j);
                for (a, v, _) in walls.iter().filter(|_| finite) {
                    let det = dot(&u, v);
                    if det.value() == 0. {
                        continue;
                    }
                    let length = Expansion::norm2(v).refined_sqrt();
                    let step = difference(d, -(d * 2_f64.powi(-88))).refined_div(&length);
                    let base: ExactVector = std::array::from_fn(|h| {
                        difference([a.x, a.y][h], 0.).plus(&v[1 - h].product(&step), [-1., 1.][h])
                    });
                    let delta = std::array::from_fn(|h| base[h].clone().plus(&c[h], -1.));
                    let t = g
                        .clone()
                        .plus(&dot(&delta, &u), -2.)
                        .refined_div(&det.clone().plus(&det, 1.));
                    if !(0.0..=1.0).contains(&t.value()) {
                        continue;
                    }
                    let q = std::array::from_fn(|h| base[h].clone().plus(&v[h].product(&t), 1.));
                    if let Some(gap) = test(q, level) {
                        return Some(gap);
                    }
                }
                for k in 0..j {
                    let (v, h) = bisector(k);
                    let det = cross(&u, &v);
                    if det.value() == 0. {
                        continue;
                    }
                    let den = det.clone().plus(&det, 1.);
                    let candidate = std::array::from_fn(|a| {
                        let num = g.product(&v[1 - a]).plus(&h.product(&u[1 - a]), -1.);
                        c[a].clone().plus(&num.refined_div(&den), [1., -1.][a])
                    });
                    if let Some(gap) = test(candidate, level) {
                        return Some(gap);
                    }
                }
            }
        }
        None
    }

    pub(super) fn outside_arc(edge: Edge, point: PlineVertex, radius: f64) -> bool {
        if edge.start.bulge >= 0.
            || fraction_bits(radius) > 128
            || [edge.start, edge.end, point].iter().any(|v| {
                [v.x, v.y, v.bulge]
                    .into_iter()
                    .any(|x| fraction_bits(x) > 128)
            })
        {
            return false;
        }
        let Some(disk) = Disk::expanded(edge.start, edge.end, radius) else {
            return false;
        };
        let power = disk.radius.square();
        Expansion::norm2(&disk.relative(point))
            .plus(&power.mid, -1.)
            .plus(&power.err, -1.)
            .value()
            > 0.
    }

    pub(super) fn strictly_clear(arc: Edge, wall: Edge, d: f64) -> bool {
        let Some(disk) = Disk::expanded(arc.start, arc.end, d) else {
            return false;
        };
        let v = vector(wall.start, wall.end);
        let Some(h) = disk.shifted_height(wall.start, &v, d) else {
            return false;
        };
        h.sign() == Some(Ordering::Less)
            && h.square()
                .combine(&disk.radius.square().scale(&Expansion::norm2(&v)), -1.)
                .sign()
                == Some(Ordering::Greater)
    }

    // Intersect the original moving supports, not their rounded chord
    // approximations. The first root along a directed wall enters the
    // expanded disk, the second leaves it. On the clockwise arc the same
    // two transitions have the opposite visibility.
    pub(super) fn wall_roots(arc: Edge, wall: Edge, d: f64) -> Option<Vec<([f64; 2], bool)>> {
        let disk = Disk::expanded(arc.start, arc.end, d)?;
        let v = vector(wall.start, wall.end);
        let side = Side {
            start: wall.start,
            height: disk.shifted_height(wall.start, &v, d)?,
            v,
        };
        let Some((mut roots, distinct)) = side.intersections(&disk.radius).ok()? else {
            return Some(Vec::new());
        };
        if !distinct {
            return None;
        }
        for root in &mut roots {
            disk.align(&side, root);
        }
        Some(vec![
            (disk.world(&roots[0]), false),
            (disk.world(&roots[1]), true),
        ])
    }

    // A moving disk can pass through a finite flank between two
    // returned fillets. Once a join meets that disk, the isolated
    // correction proof no longer applies. Resolve the general clip
    // more finely than the endpoint clearance, otherwise a tolerance
    // join may restore the entire already covered segment. This is
    // only a construction hint; no sign here decides topology.
    pub(super) fn flank_resolution(p: &Polyline, d: f64, eps: f64) -> f64 {
        let n = p.vertex_count();
        if n < 6 || p.iter_vertexes().any(|v| v.bulge > 0.) {
            return eps;
        }
        let Some((arc, a)) = p
            .iter_vertexes()
            .enumerate()
            .filter(|(_, v)| v.bulge < 0.)
            .min_by(|(_, a), (_, b)| a.bulge.total_cmp(&b.bulge))
        else {
            return eps;
        };
        let at = |i: usize| p.at((i + arc) % n);
        let mut result = eps;
        let mut disk = None;
        for i in 2..n - 1 {
            let (x, y) = (at(i), at(i + 1));
            if x.bulge != 0. || y.bulge >= 0. || at(i - 1).bulge >= 0. {
                continue;
            }
            if disk.is_none() {
                disk = Disk::expanded(a, at(1), d);
            }
            let Some(front) = &disk else { return eps };
            let v = vector(x, y);
            let len = Expansion::norm2(&v).refined_sqrt();
            let shift = front.shift.refined_div(&len);
            for point in [x, y] {
                let [u, w] = front.relative(point);
                let moved = [
                    u.plus(&shift.product(&v[1]), -1.),
                    w.plus(&shift.product(&v[0]), 1.),
                ];
                let r = &front.radius.mid;
                let square = Expansion::norm2(&moved);
                let sum = square.value().sqrt() + r.value();
                let gap =
                    square.plus(&r.product(r), -1.).value().abs() / (sum * front.scale.value());
                let floor = 64. * f64::EPSILON * d.max(1.);
                result = result.min((gap / 16.).max(floor));
            }
        }
        result
    }

    // Repeated erosion can leave a circular flank already cut by the
    // back wall. Its remaining sweep does not determine the old radius.
    // Work from the actual chord and bulge, with a separate finite-span
    // check for the following inclined line.
    pub(super) fn terminal(p: &Polyline, d: f64, eps: f64) -> Option<Result<Rings, String>> {
        let n = p.vertex_count();
        let arcs = p.iter_vertexes().filter(|v| v.bulge < 0.).count();
        if d <= eps
            || !matches!((arcs, n), (1, 4..=5) | (2, 8..=10))
            || fraction_bits(d) > 120
            || p.iter_vertexes().any(|v| {
                !(-1.0..=0.).contains(&v.bulge)
                    || [v.x, v.y, v.bulge]
                        .into_iter()
                        .any(|x| fraction_bits(x) > 120)
            })
        {
            return None;
        }
        let turn = |mut v: PlineVertex, rot: usize| {
            for _ in 0..rot {
                (v.x, v.y) = (-v.y, v.x);
            }
            v
        };
        for rot in 0..4 {
            let at = |i: usize| turn(p.at(i % n), rot);
            for back in 0..n {
                let (top, bottom) = (at(back), at(back + 1));
                if top.x != bottom.x || top.y <= bottom.y || top.bulge != 0. {
                    continue;
                }
                let mut sides = vec![];
                if arcs == 1 {
                    if bottom.bulge < 0. {
                        sides.push((back + 1, n, false));
                    } else if at(back + n - 1).bulge < 0. {
                        sides.push((back + n, n, true));
                    }
                } else {
                    for j in back + 4..=back + n - 4 {
                        let (a, b) = (at(j), at(j + 1));
                        if a.bulge == 0.
                            && a.x == b.x
                            && a.y < b.y
                            && a.x > top.x
                            && difference(a.x, top.x)
                                .plus(&difference(2. * d, 0.), -1.)
                                .value()
                                <= 0.
                            && at(j - 1).bulge < 0.
                            && b.bulge < 0.
                        {
                            sides.push((j, j - back, true));
                            sides.push((j + 1, back + n - j, false));
                            break;
                        }
                    }
                }
                if sides.len() != arcs {
                    continue;
                }
                let mut output = Vec::new();
                for (start, count, flip) in sides {
                    // Reflect the lower profile and reverse it to retain CCW winding.
                    let rows = (0..n)
                        .map(|i| {
                            if !flip {
                                return at(start + i);
                            }
                            let j = start + n - i;
                            let v = at(j);
                            PlineVertex::new(v.x, -v.y, at(j - 1).bulge)
                        })
                        .collect::<Vec<_>>();
                    let Some(result) = terminal_corner(&rows, count, d, eps) else {
                        break;
                    };
                    match result {
                        Err(msg) => return Some(Err(msg)),
                        Ok(None) => output.push(None),
                        Ok(Some(mut ring)) => {
                            if flip {
                                ring.invert_direction_mut();
                            }
                            for i in 0..ring.vertex_count() {
                                let mut v = ring.at(i);
                                if flip {
                                    (v.y, v.bulge) = (-v.y, -v.bulge);
                                }
                                let v = turn(v, 4 - rot);
                                ring.set(i, v.x, v.y, v.bulge);
                            }
                            output.push(Some((ring, false, 0.)));
                        }
                    }
                }
                if output.len() == arcs {
                    return Some(Ok(output.into_iter().flatten().collect()));
                }
            }
        }
        None
    }

    // In this frame the upper bay is bounded on the left and above by
    // the back wall and cap. Opposite them are one clockwise arc, one
    // increasing flank, then an optional vertical side. The arc runs up
    // the left half of its circle. Even if its initial tangent points a
    // little left, that portion is narrower than 2d. Once open, horizontal
    // sections grow monotonically up to the cap. Consequently the inset
    // survives exactly when its upper left corner clears the lower profile.
    fn terminal_corner(
        rows: &[PlineVertex],
        count: usize,
        d: f64,
        eps: f64,
    ) -> Option<Result<Option<Polyline>, String>> {
        if !(4..=5).contains(&count) {
            return None;
        }
        let (a, b, c, h, t) = (rows[0], rows[1], rows[2], rows[count - 2], rows[count - 1]);
        if !(a.bulge < 0.
            && a.x >= t.x
            && a.x < b.x
            && a.y < b.y
            && b.x < c.x
            && b.y < c.y
            && c.x == h.x
            && c.y <= h.y
            && h.y == t.y)
            || rows[1..count].iter().any(|v| v.bulge != 0.)
        {
            return None;
        }
        let disk = Disk::expanded(a, b, d)?;
        let (ra, rb) = (disk.relative(a), disk.relative(b));
        if ra[0].value() >= 0. || rb[0].value() >= 0. {
            return None;
        }
        let shift = difference(d, 0.);
        let add = |x: f64, s: f64| difference(x, 0.).plus(&shift, s);
        let (x, y) = (add(t.x, 1.), add(t.y, -1.));
        let mut q = disk.relative(t);
        q[0] = q[0].clone().plus(&disk.shift, 1.);
        q[1] = q[1].clone().plus(&disk.shift, -1.);
        let (nx, ny) = (q[0].value(), q[1].value());
        let radius = disk.radius.mid.value();
        let guard = 512.
            * f64::EPSILON
            * rows
                .iter()
                .map(|v| v.x.abs().max(v.y.abs()))
                .fold(d, f64::max);
        let near = guard.max(d * 0.001);
        if guard > eps || y.value() <= a.y + guard || x.value() >= h.x - guard {
            return None;
        }
        // Intersect only when the whole small neighbourhood is supported
        // by one finite edge. Keep the squared clearance until its sign
        // has been established. Rationalize both legs against cancellation.
        let (active, sign, dx, dy, rad) =
            if nx < 0. && ny > 0. && cross(&ra, &q).value() < 0. && cross(&q, &rb).value() < 0. {
                let square = disk.radius.square();
                let p = Bound {
                    mid: Expansion::norm2(&q),
                    err: Expansion::default(),
                }
                .combine(&square, -1.);
                let sx = square.mid.clone().plus(&q[1].product(&q[1]), -1.).value();
                let sy = square.mid.clone().plus(&q[0].product(&q[0]), -1.).value();
                if sx <= 0. || sy <= 0. {
                    return None;
                }
                let power = p.mid.value() / disk.scale.value();
                (
                    0,
                    p.sign()?,
                    power / (sx.sqrt() - nx),
                    power / (sy.sqrt() + ny),
                    radius / disk.scale.value(),
                )
            } else {
                let v = vector(b, c);
                let rel = [
                    x.clone().plus(&difference(b.x, 0.), -1.),
                    y.clone().plus(&difference(b.y, 0.), -1.),
                ];
                let height = cross(&v, &rel);
                let along = dot(&v, &rel);
                let sq = Expansion::norm2(&v);
                if height.value() <= 0. || along.value() <= 0. || along.plus(&sq, -1.).value() >= 0.
                {
                    return None;
                }
                let power = height
                    .product(&height)
                    .plus(&sq.product(&shift.product(&shift)), -1.)
                    .value();
                let clearance = power / (height.value() + d * sq.value().sqrt());
                (
                    1,
                    power.partial_cmp(&0.)?,
                    clearance / v[1].value(),
                    clearance / v[0].value(),
                    0.,
                )
            };
        let reach = dx.abs().max(dy.abs());
        if reach > near {
            return None;
        }
        // Stay inside the original finite sweep or line throughout both
        // legs. The cross product with a fixed endpoint ray varies by
        // at most its length times the displacement from the corner.
        let reserve = 2. * reach + guard;
        if active == 0 {
            if [&ra, &rb].iter().any(|ray| {
                cross(ray, &q).value().abs()
                    <= reserve * disk.scale.value() * Expansion::norm2(ray).value().sqrt()
            }) {
                return None;
            }
        } else {
            let v = vector(b, c);
            let limit = reserve * Expansion::norm2(&v).value().sqrt();
            if [b, c].iter().any(|p| {
                let w = [
                    x.clone().plus(&difference(p.x, 0.), -1.),
                    y.clone().plus(&difference(p.y, 0.), -1.),
                ];
                dot(&w, &v).value().abs() <= limit
            }) {
                return None;
            }
        }
        let probe = Probe {
            anchor: t,
            dx: d,
            dy: -d,
        };
        for (i, &v) in rows.iter().enumerate() {
            if i == active || i == count - 1 || i == count - 2 {
                continue;
            }
            let e = Edge::new((v, rows[(i + 1) % rows.len()])).ok()?;
            if e.distance(probe) <= d + reserve {
                return None;
            }
        }
        if sign != Ordering::Greater {
            return Some(Ok(None));
        }
        if dx <= 0. || dy <= 0. {
            return Some(Err("World writeback collapsed a boundary edge".into()));
        }
        let mut ring = Polyline::new_closed();
        let k = if active == 0 {
            let half = 0.5 * dx.hypot(dy);
            if half >= rad {
                return None;
            }
            -half / (rad + ((rad - half) * (rad + half)).sqrt())
        } else {
            0.
        };
        let (u, v) = (x.value(), y.value());
        let mut right = x;
        let mut lower = y;
        right.add(dx);
        lower.add(-dy);
        if right.value() - u <= eps || v - lower.value() <= eps {
            return Some(Err("World writeback collapsed a boundary edge".into()));
        }
        ring.add(u, lower.value(), k);
        ring.add(right.value(), v, 0.);
        ring.add(u, v, 0.);
        Some(Ok(Some(ring)))
    }

    // Least t with x * 2^t integral. The exponent field of a
    // subnormal uses the same scale as exponent field one.
    pub(super) fn fraction_bits(x: f64) -> i32 {
        if x == 0. {
            return 0;
        }
        let raw = x.abs().to_bits();
        let exponent = (raw >> 52) as i32;
        let mantissa = (raw & ((1 << 52) - 1)) | if exponent == 0 { 0 } else { 1 << 52 };
        (1075 - exponent.max(1) - mantissa.trailing_zeros() as i32).max(0)
    }

    pub(super) fn erode(
        p: &Polyline,
        d: f64,
        origin: [f64; 2],
        eps: f64,
    ) -> Option<Result<Rings, String>> {
        let n = p.vertex_count();
        let start = p
            .iter_vertexes()
            .enumerate()
            .filter(|(_, v)| v.bulge < 0.)
            .min_by(|(_, u), (_, v)| u.bulge.total_cmp(&v.bulge))?
            .0;
        let at = |i: usize| p.at((i + start) % n);
        let a = at(0);
        let b = at(1);
        // This construction needs a line at each end of the main
        // arc. All-arc pockets have their own finite-support solver.
        if n < 3
            || a.bulge < -1.
            || b.bulge != 0.
            || at(n - 1).bulge != 0.
            || (1..n).any(|i| at(i).bulge > 0.)
        {
            return None;
        }
        // Bound the actual product degree for this input. In a corner
        // numerator the source contributes 2k+3x fractional bits and
        // a shifted line k+d+132+x. The scaled radius times its
        // determinant needs 2k+132+2x or k+d+2x. Leave two bits above
        // underflow after squaring, including the smallest residual.
        let x = p
            .iter_vertexes()
            .map(|v| fraction_bits(v.x).max(fraction_bits(v.y)))
            .max()?;
        let k = p.iter_vertexes().map(|v| fraction_bits(v.bulge)).max()?;
        let bits = x.max(132) + x + (2 * k + x).max(k + fraction_bits(d));
        if bits > 536 {
            return Some(Err(
                "Cannot certify the precision of the circular offset supports".into(),
            ));
        }
        let disk = Disk::expanded(a, b, d)?;
        let chord = vector(a, b);
        let k = difference(-a.bulge, 0.);
        let mut sides: Vec<Side> = Vec::with_capacity(n);
        let mut reflex = Vec::new();
        let mut fillet = None;
        for i in 0..n {
            let p = at(i);
            let v = vector(p, at(i + 1));
            if i >= 2 && cross(&chord, &vector(a, p)).value() <= 0. {
                return None;
            }
            if i > 0 && p.bulge < 0. {
                if i == 1 || i + 1 == n || fillet.replace(i).is_some() {
                    return None;
                }
                continue;
            }
            if i >= 2 {
                // Subdividing a straight wall leaves its half-plane unchanged.
                let previous = &sides.last()?.v;
                let turn = cross(previous, &v).value();
                let rounded = fillet.take() == Some(i - 1);
                if rounded && turn >= 0. {
                    return None;
                }
                if turn == 0. && dot(previous, &v).value() > 0. {
                    continue;
                }
                let endpoints = [if rounded { at(i - 1) } else { p }, p];
                if turn < 0. {
                    reflex.push((sides.len(), endpoints));
                }
            }
            if i > 0 {
                // The simple source arc must be on the polygon's inside.
                let mid = [
                    difference(a.x, p.x)
                        .plus(&difference(b.x, p.x), 1.)
                        .plus(&k.product(&chord[1]), -1.),
                    difference(a.y, p.y)
                        .plus(&difference(b.y, p.y), 1.)
                        .plus(&k.product(&chord[0]), 1.),
                ];
                if cross(&v, &mid).value() <= 0. {
                    return None;
                }
            }
            let height = disk.shifted_height(p, &v, d)?;
            sides.push(Side {
                start: p,
                v,
                height,
            });
        }
        // Resolve every chain against the original supports. Removing
        // one must not consume another join's flank or supporting wall.
        if sides.len().checked_mul(reflex.len())? > 250_000 {
            return None;
        }
        let mut protected = vec![false; sides.len()];
        for &(i, _) in &reflex {
            protected[i - 1] = true;
            protected[i] = true;
        }
        let mut removed = vec![false; sides.len()];
        let mut chains = Vec::with_capacity(reflex.len());
        for &(i, vertices) in &reflex {
            let chain = if vertices[0].bulge == 0. {
                shortened_chain(&sides, i, d)
            } else {
                None
            };
            if let Some(c) = &chain {
                let wall = if c.end == 1 {
                    c.removed.end
                } else {
                    c.removed.start - 1
                };
                if removed[wall] || c.removed.clone().any(|j| protected[j] || removed[j]) {
                    return None;
                }
                protected[wall] = true;
                removed[c.removed.clone()].fill(true);
            }
            chains.push(chain);
        }
        if removed.contains(&true) {
            let mut new_index = vec![0; sides.len()];
            let mut kept = Vec::with_capacity(sides.len());
            for (i, side) in sides.into_iter().enumerate() {
                if !removed[i] {
                    new_index[i] = kept.len();
                    kept.push(side);
                }
            }
            sides = kept;
            for (index, _) in &mut reflex {
                *index = new_index[*index];
            }
        }
        let advances = |i: usize, a: &Corner, b: &Corner| {
            let v = &sides[i].v;
            let length = b
                .along(v)
                .scale(&a.den)
                .combine(&a.along(v).scale(&b.den), -1.);
            Some(length.sign()? == Ordering::Greater)
        };
        let count = sides.len();
        if reflex.is_empty() {
            let cycle = contracted_cycle(count, |a, b| sides[a].meet(&sides[b]), advances)?;
            return Some(disk.clip(&sides, &cycle, origin, &[]));
        }
        let mut run_start: Vec<usize> = (0..count).collect();
        for &(i, _) in &reflex {
            run_start[i] = run_start[i - 1];
            // On a clockwise chain with total turn below pi/2 the
            // source normals advance monotonically along this axis.
            // Offset adds the same normal at both ends of each finite
            // shared flank, preserving its length even for close joins.
            // Check the actual rounded pieces again in finish_bends.
            if dot(&sides[run_start[i]].v, &sides[i].v).value() <= 0. {
                return None;
            }
        }
        let mut lost = vec![false; count];
        let mut walls = vec![false; count];
        let mut corners: Vec<Option<Corner>> = (0..count).map(|_| None).collect();
        let mut bends: Vec<Bend> = Vec::with_capacity(reflex.len());
        for ((index, vertices), chain) in reflex.into_iter().zip(&chains) {
            let active_roof = chain
                .as_ref()
                .and_then(|s| s.roof.as_ref())
                .and_then(|(edge, active)| active.then_some(edge));
            let trim = match disk.trim(&sides, index, vertices, d, active_roof)? {
                Ok(t) => t,
                Err(reason) => return Some(Err(reason)),
            };
            if let Some(c) = chain {
                if !trim
                    .as_ref()
                    .is_some_and(|t| t.end == c.end && t.tip.is_some())
                {
                    return None;
                }
            }
            if let Some(t) = &trim {
                let i = index - 1 + t.end;
                // A wall can shorten a run from either end. Do not
                // delete a shared flank or another cut's active wall.
                if (t.end == 0 && run_start[index] != index - 1)
                    || (t.end == 1 && run_start.get(index + 1) == Some(&run_start[index]))
                    || walls[i]
                    || lost[t.wall]
                {
                    return None;
                }
                lost[i] = true;
                walls[t.wall] = true;
                if t.tip.is_none() {
                    continue;
                }
            }
            let a = &sides[index - 1];
            let b = &sides[index];
            let corner = if vertices[0].bulge == 0. && trim.is_none() {
                disk.short_corner(vertices[0], &a.v, &b.v, d, eps)
                    .or_else(|| b.meet(a))?
            } else {
                b.meet(a)?
            };
            let bend = disk.bend(
                &sides,
                &run_start,
                index,
                vertices,
                &corner,
                d,
                eps,
                trim.as_ref(),
            )?;
            bends.push(bend);
            if trim.is_none() {
                corners[index] = Some(corner);
            }
        }
        let ids: Vec<_> = (0..count).filter(|&i| !lost[i]).collect();
        if ids.len() < 3 {
            return None;
        }
        if bends.is_empty() {
            // All reflex joins are covered. Convex side deletion is
            // valid again, in the surviving supports' original order.
            let mut cycle = contracted_cycle(
                ids.len(),
                |i, j| sides[ids[i]].meet(&sides[ids[j]]),
                |i, a, b| advances(ids[i], a, b),
            )?;
            for (i, _) in &mut cycle {
                *i = ids[*i];
            }
            return Some(disk.clip(&sides, &cycle, origin, &[]));
        }
        let mut cycle = Vec::with_capacity(ids.len());
        let mut previous = *ids.last()?;
        for i in ids {
            let corner = match corners[i].take() {
                Some(c) => c,
                None => sides[previous].meet(&sides[i])?,
            };
            cycle.push((i, corner));
            previous = i;
        }
        for (i, (side, corner)) in cycle.iter().enumerate() {
            if !advances(*side, corner, &cycle[(i + 1) % cycle.len()].1)? {
                return None;
            }
            // Projection certificates for omitted chains require all
            // surviving corners to clear each corresponding roof.
            for (line, _) in chains.iter().flatten().filter_map(|c| c.roof.as_ref()) {
                let h = corner.num[1]
                    .scale(&line.v[0])
                    .combine(&corner.num[0].scale(&line.v[1]), -1.)
                    .combine(&line.height.scale(&corner.den), -1.);
                if h.sign()? == Ordering::Less {
                    return None;
                }
            }
        }
        Some(disk.clip(&sides, &cycle, origin, &bends))
    }
}

// Follow a simple contracting face with inward arcs and straight sides
// while its cyclic order of supports survives. A failed intersection,
// reversed side or lost vertex is not evidence of extinction.
mod pocket {
    use super::*;

    type Point = [f64; 2];
    fn dot(a: Point, b: Point) -> f64 {
        a[0] * b[0] + a[1] * b[1]
    }

    // A rounded shoelace sum alone cannot authorize extinction. A long
    // segment and a microscopic semicircle can even reverse its sign.
    // Certify CCW via an exact lower bound on twice the signed area.
    // Each minor arc segment fits in a chord-by-sagitta rectangle.
    pub(super) fn inward_ccw(p: &Polyline) -> bool {
        let supported = |x: f64| x == 0. || x.abs() >= 2.0_f64.powi(-180);
        if !p.iter_vertexes().any(|v| v.bulge < 0.)
            || !p.iter_vertexes().all(|v| {
                (-1.0..=0.).contains(&v.bulge)
                    && supported(v.x)
                    && supported(v.y)
                    && supported(v.bulge)
            })
        {
            return false;
        }
        let mut lower = Expansion::default();
        for (a, b) in p.iter_segments() {
            chord_area(&mut lower, a.x, a.y, b.x, b.y);
            if a.bulge < 0. {
                let chord2 = Expansion::norm2(&[difference(b.x, a.x), difference(b.y, a.y)]);
                lower = lower.plus(&chord2.product(&difference(a.bulge, 0.)), 1.);
            }
        }
        lower.value() > 0.
    }

    // An inward arc of a simple CCW face cannot support its convex
    // hull at an interior point: its outward normal faces the center
    // of curvature. Every support of the vertices thus bounds the face.
    // A disk center must belong to the inset box AND clear each support.
    // This catches a bridge room whose nearly parallel sides have a
    // sub-ulp taper. Never round its narrow end to a parallel strip.
    pub(super) fn collapsed_bounds(p: &Polyline, d: f64) -> bool {
        if d < 2.0_f64.powi(-180) {
            return false;
        }
        let mut lo = [f64::INFINITY; 2];
        let mut hi = [f64::NEG_INFINITY; 2];
        for v in p.iter_vertexes() {
            for (axis, x) in [v.x, v.y].into_iter().enumerate() {
                lo[axis] = lo[axis].min(x);
                hi[axis] = hi[axis].max(x);
            }
        }
        if (0..2).any(|i| {
            difference(hi[i], lo[i])
                .plus(&difference(2. * d, 0.), -1.)
                .value()
                <= 0.
        }) {
            return true;
        }
        let t = difference(d, 0.);
        let d2 = t.product(&t);
        for (a, b) in p.iter_segments().take(65536 / p.vertex_count()) {
            if a.x == b.x || a.y == b.y {
                continue;
            }
            let normal = [difference(a.y, b.y), difference(b.x, a.x)];
            let height = |x, y| {
                normal[0]
                    .product(&difference(x, a.x))
                    .plus(&normal[1].product(&difference(y, a.y)), 1.)
            };
            let far: [f64; 2] =
                std::array::from_fn(|i| if normal[i].value() > 0. { hi[i] } else { lo[i] });
            let mut reach = height(far[0], far[1]);
            for n in &normal {
                reach = reach.plus(&t.product(n), -n.value().signum());
            }
            if reach.value() > 0.
                && reach
                    .product(&reach)
                    .plus(&d2.product(&Expansion::norm2(&normal)), -1.)
                    .value()
                    > 0.
            {
                continue;
            }
            if p.iter_vertexes().all(|v| height(v.x, v.y).value() >= 0.) {
                return true;
            }
        }
        false
    }

    // In a triangle with one inward minor arc, take cross-sections
    // normal to its chord. The arc lies above its two half-chords.
    // On either side of the opposite vertex the thickness is convex,
    // hence maximal at that vertex's projection or at an endpoint.
    // Compare (cross + bulge * nearer_projection)/length with 2d
    // before rounding. Equality cannot leave a positive-area region.
    pub(super) fn cap_survives(p: &Polyline, d: f64, eps: f64) -> Option<Result<bool, String>> {
        let supported = |x: f64| x == 0. || x.abs() >= 2.0_f64.powi(-100);
        if p.vertex_count() != 3
            || !supported(d)
            || !p
                .iter_vertexes()
                .all(|v| supported(v.x) && supported(v.y) && supported(v.bulge))
        {
            return None;
        }
        let i = (0..3).find(|&i| p.at(i).bulge < 0.)?;
        let (a, b, c) = (p.at(i), p.at((i + 1) % 3), p.at((i + 2) % 3));
        if a.bulge < -1. || b.bulge != 0. || c.bulge != 0. {
            return None;
        }
        let ab = [difference(b.x, a.x), difference(b.y, a.y)];
        let ac = [difference(c.x, a.x), difference(c.y, a.y)];
        let norm = Expansion::norm2(&ab);
        let proj = ab[0].product(&ac[0]).plus(&ab[1].product(&ac[1]), 1.);
        let back = norm.clone().plus(&proj, -1.);
        if (a.x == b.x || a.y == b.y) && proj.clone().plus(&back, -1.).value() == 0. {
            // For a symmetric cap the two shifted sides meet above
            // the midpoint. With half-width w, height h and midpoint
            // thickness z, a disk fits with positive clearance iff
            // z > d (1 + sqrt(1 + (h/w)^2)). The oblique correction
            // can be much smaller than an ulp of the input coordinates.
            let (w, h) = if a.x == b.x {
                (
                    difference(0.5 * a.y.max(b.y), 0.5 * a.y.min(b.y)),
                    difference(c.x.max(a.x), c.x.min(a.x)),
                )
            } else {
                (
                    difference(0.5 * a.x.max(b.x), 0.5 * a.x.min(b.x)),
                    difference(c.y.max(a.y), c.y.min(a.y)),
                )
            };
            let z = h.clone().plus(&w.product(&difference(a.bulge, 0.)), 1.);
            let mut gap = z.clone();
            gap.add(-2. * d);
            let dh = h.product(&difference(d, 0.));
            if gap.value() <= 0.
                || z.product(&gap)
                    .product(&w.product(&w))
                    .plus(&dh.product(&dh), -1.)
                    .value()
                    <= 0.
            {
                return Some(Ok(false));
            }
            // A surviving disk center lies within w*gap/z of the
            // symmetry axis (by the two half-chords). Its total range
            // in height is at most h*gap/z. Reject a proved short
            // diameter before an unstable clip can inflate the face.
            let extent = w.clone().plus(&w, 1.).plus(&h, 1.);
            if extent
                .product(&gap)
                .plus(&z.product(&difference(eps, 0.)), -1.)
                .value()
                <= 0.
            {
                return Some(Err("World writeback collapsed a boundary edge".into()));
            }
            return Some(Ok(true));
        }
        let near = if proj.clone().plus(&back, -1.).value() <= 0. {
            proj
        } else {
            back
        };
        if near.value() < 0. {
            return None;
        }
        let cross = ab[0].product(&ac[1]).plus(&ab[1].product(&ac[0]), -1.);
        let upper = cross.plus(&near.product(&difference(a.bulge, 0.)), 1.);
        let diameter = difference(2. * d, 0.);
        (upper.value() >= 0.
            && upper
                .product(&upper)
                .plus(&diameter.product(&diameter).product(&norm), -1.)
                .value()
                <= 0.)
            .then_some(Ok(false))
    }

    // At a shared source vertex use the displacement q in units of d.
    // The expanding support circle is exactly
    // n.q + a (q.q - 1) = 1,  a = d/(2R).
    // This also represents a line (a=0). Never subtract a radius from
    // a distant circle center to recover a microscopic intersection.
    fn support(e: Edge, end: bool, d: f64) -> (Point, f64) {
        let b = e.start.bulge;
        let h = 1. + b * b;
        let s = if end { -2. * b } else { 2. * b } / h;
        let c = (1. - b * b) / h;
        (
            [s * e.ux - c * e.uy, s * e.uy + c * e.ux],
            -2. * b * d / (h * e.length),
        )
    }

    // Two almost opposing normals can move their common vertex by
    // orders of magnitude more than d. In the first normal's frame
    // write q = (1 - aH, t), H = |q|虏 - 1. Substitution into the
    // second circle gives the finite root below. Keeping sqrt(1+cos)
    // separate avoids division by a vanishing determinant. Accumulate
    // the displacement before rounding, also near final extinction.
    fn arc_corner(left: Edge, right: Edge, d: f64, seam: f64) -> Option<Point> {
        let one = difference(1., 0.);
        let distance = difference(d, 0.);
        let normal = |e: Edge, end: bool| {
            let v = vector(e.start, e.end);
            let k = difference(e.start.bulge, 0.);
            let square = k.product(&k);
            let along = one.clone().plus(&square, -1.);
            let twice = difference(2. * e.start.bulge, 0.);
            let sign = if end { -1. } else { 1. };
            let raw = [
                Expansion::default()
                    .plus(&twice.product(&v[0]), sign)
                    .plus(&along.product(&v[1]), -1.),
                Expansion::default()
                    .plus(&twice.product(&v[1]), sign)
                    .plus(&along.product(&v[0]), 1.),
            ];
            let scale = one
                .clone()
                .plus(&square, 1.)
                .product(&Expansion::norm2(&v).refined_sqrt());
            let curvature = Expansion::default()
                .plus(&twice.product(&distance), -1.)
                .refined_div(&scale);
            (raw, scale, curvature)
        };
        let (u, l, a) = normal(left, true);
        let (v, r, b) = normal(right, false);
        let det = super::cross(&u, &v);
        let norm = l.product(&r);
        let cos = super::dot(&u, &v).refined_div(&norm);
        // A rounded pair of unit normals can reverse the sign at a
        // subdivision. Use the same determinant for dispatch and solve.
        // Only an unresolved, same-direction seam may turn reflex.
        if det.value() <= 0.
            && (cos.value() <= 0.
                || det
                    .product(&distance)
                    .plus(&norm.product(&difference(seam, 0.)), 1.)
                    .value()
                    < 0.)
        {
            return None;
        }
        let opposed = cos.value() < 0.;
        let c = if opposed {
            det.refined_div(&norm.product(&one.clone().plus(&cos, -1.).refined_sqrt()))
        } else {
            one.clone().plus(&cos, 1.).refined_sqrt()
        };
        let h = c.product(&c);
        let sum = a.clone().plus(&b, 1.);
        let root = h
            .clone()
            .plus(&sum, 4.)
            .plus(&a.product(&b), 8.)
            .refined_sqrt();
        let den = h.plus(&sum, 2.).plus(&c.product(&root), 1.);
        let shift: [Expansion; 2] = if opposed {
            let s = one.clone().plus(&cos, -1.).refined_sqrt();
            let t = s
                .product(&c.product(&one.clone().plus(&a, 2.)).plus(&root, 1.))
                .refined_div(&den);
            let normal = one.plus(&a.product(&s.product(&s)).refined_div(&den), -2.);
            let factor = distance.refined_div(&l);
            std::array::from_fn(|i| {
                u[i].product(&normal)
                    .plus(&u[1 - i].product(&t), [-1., 1.][i])
                    .product(&factor)
            })
        } else {
            // Away from opposition, use the equivalent weighted sum of
            // the two normals. Mirrored arcs cancel exactly on their
            // symmetry axis, including a seam that is almost tangent.
            let base = one.plus(&root.refined_div(&c), 1.);
            let factor = distance.refined_div(&den);
            let left = base.clone().plus(&b, 2.).refined_div(&l);
            let right = base.plus(&a, 2.).refined_div(&r);
            std::array::from_fn(|i| {
                u[i].product(&left)
                    .plus(&v[i].product(&right), 1.)
                    .product(&factor)
            })
        };
        let p = [right.start.x, right.start.y];
        let point = std::array::from_fn(|i| difference(p[i], 0.).plus(&shift[i], 1.).value());
        point.iter().all(|v| v.is_finite()).then_some(point)
    }

    fn corner(left: Edge, right: Edge, d: f64, eps: f64) -> Option<Point> {
        let (n, a) = support(left, true, d);
        let (m, b) = support(right, false, d);
        let det = n[0] * m[1] - n[1] * m[0];
        // A reflex chord junction can be the mouth of a bridge. Its
        // opposing sides may have to cancel even when their rounded
        // endpoints leave a one-ulp gap. Only follow a reflex junction
        // across a smooth subdivision of two circular arcs. At a
        // shallow trimming arc the chord can turn right even though
        // the two actual forward tangents turn left. In that case use
        // the signed circular solve and recheck both finite spans.
        let shallow_turn = left.start.bulge < 0.
            && right.start.bulge < 0.
            && left.start.bulge.abs().min(right.start.bulge.abs()) < 1e-8
            && det > 0.
            && dot(n, m) > 0.;
        if left.ux * right.uy <= left.uy * right.ux
            && !shallow_turn
            && (left.start.bulge == 0.
                || right.start.bulge == 0.
                || det.abs() > f64::EPSILON.sqrt()
                || dot(n, m) <= 0.)
        {
            return None;
        }
        // 1 + cos(theta) loses the sign of the last surviving side of
        // a flat corner if evaluated by addition near a half turn.
        let cos = dot(n, m);
        let h = if cos < 0. {
            det * det / (1. - cos)
        } else {
            1. + cos
        };
        // A split arc can have a tiny tangent discrepancy after writeback.
        // A resolved reflex turn needs a separate join, not this corner.
        let roundoff = 32. * f64::EPSILON * (d + left.length + right.length);
        let seam = roundoff.max(eps * f64::EPSILON.sqrt()).min(eps / 64.);
        if a > 0. && b > 0. {
            return arc_corner(left, right, d, seam);
        }
        if cos < 0. && det > 0. && (a == 0. || b == 0.) {
            // On a shifted line q = normal + t*tangent. The other
            // support gives (a+b)t虏 + det*t = 1-cos. Its positive
            // root is well conditioned even for a nearly flat triangle.
            let t = 2. * (1. - cos) / (det + (det * det + 4. * (a + b) * (1. - cos)).sqrt());
            let (normal, along) = if a == 0. { (n, t) } else { (m, -t) };
            let x = d * (normal[0] - along * normal[1]);
            let y = d * (normal[1] + along * normal[0]);
            return Some([right.start.x + x, right.start.y + y]);
        }
        if h <= 1e-10 || (det < 0. && -det * d > seam) {
            return None;
        }
        // Solve both linear equations for q as a function of q.q-1.
        // Cancel det analytically before solving the quadratic. This
        // retains the finite root even at a common tangent (det == 0).
        let half_tan = det / h;
        let u = [n[0] - n[1] * half_tan, n[1] + n[0] * half_tan];
        let v = [(a * m[1] - b * n[1]) / h, (b * n[0] - a * m[0]) / h];
        let k = 1. + 2. * (a + b) / h;
        // k虏 - 4 v.v, with the common term proportional to h^-2
        // cancelled before rounding.
        let disc = 1. + 4. * (a + b + 2. * a * b) / h;
        let t = 2. * half_tan / (k + disc.sqrt());
        let q = [u[0] - t * v[0], u[1] - t * v[1]];
        for (normal, curvature) in [(n, a), (m, b)] {
            let err = dot(normal, q) - 1. + curvature * (dot(q, q) - 1.);
            if !err.is_finite() || err.abs() * d > eps / 16. {
                return None;
            }
        }
        Some([right.start.x + d * q[0], right.start.y + d * q[1]])
    }

    // Two opposing straight pieces can meet before any corner vanishes.
    // At equality, solving each tangent corner separately may leave a
    // one-ulp strip along an exactly collapsed bridge. Send this event
    // to the topology-changing offset path instead of fitting one loop.
    fn closing_bridge(edges: &[Edge], d: f64) -> bool {
        let width = difference(2. * d, 0.);
        let width2 = width.product(&width);
        let delta = |u: PlineVertex, v: PlineVertex| [difference(u.x, v.x), difference(u.y, v.y)];
        let det = |a: &[Expansion; 2], b: &[Expansion; 2]| {
            a[0].product(&b[1]).plus(&a[1].product(&b[0]), -1.)
        };
        let proj = |a: &[Expansion; 2], b: &[Expansion; 2]| {
            a[0].product(&b[0]).plus(&a[1].product(&b[1]), 1.).value()
        };
        for (i, a) in edges.iter().enumerate() {
            if a.start.bulge != 0. {
                continue;
            }
            let line = delta(a.end, a.start);
            for b in &edges[i + 1..] {
                if b.start.bulge != 0. || a.ux * b.ux + a.uy * b.uy >= 0. {
                    continue;
                }
                if det(&line, &delta(b.end, b.start)).value() != 0. {
                    continue;
                }
                let q = delta(b.start, a.start);
                let h = det(&line, &q);
                if h.value() > 0.
                    && proj(&line, &q) > 0.
                    && proj(&line, &delta(b.end, a.end)) < 0.
                    && h.product(&h)
                        .plus(&width2.product(&Expansion::norm2(&line)), -1.)
                        .value()
                        <= 0.
                {
                    return true;
                }
            }
        }
        false
    }

    pub(super) fn inset(p: &Polyline, d: f64, eps: f64) -> Option<(Polyline, f64)> {
        let n = p.vertex_count();
        if !(3..=64).contains(&n)
            || !p.iter_vertexes().any(|v| v.bulge < 0.)
            || !p.iter_vertexes().all(|v| (-1.0..=0.).contains(&v.bulge))
            || stable_area(p) <= 0.
        {
            return None;
        }
        let edges: Vec<_> = p
            .iter_segments()
            .map(Edge::new)
            .collect::<Result<_, _>>()
            .ok()?;
        if closing_bridge(&edges, d) {
            return None;
        }
        all_sides(&edges, d, eps).or_else(|| {
            if edges.iter().any(|e| e.start.bulge <= -0.5) {
                return None;
            }
            last_arc(&edges, d, eps).map(|out| (out, 0.))
        })
    }

    // A short subdivision between two long circular fronts may be
    // consumed before the next step. In the local frame of the blocking
    // arc, test its tangent half-plane with a curvature reserve. For
    // |q| <= w the parallel disk contains n.q < d - w虏/(2R).
    // The tangent projection must also point into the finite sweep.
    fn covered_by(short: Edge, neighbour: Edge, blocker: Edge, end: bool, d: f64) -> bool {
        let (n, _) = support(blocker, end, d);
        let (u, _) = support(short, end, d);
        let (v, _) = support(neighbour, !end, d);
        if dot(u, v) < 0.999 {
            return false;
        }
        let sign = if end { -1. } else { 1. };
        let tangent = [sign * n[1], -sign * n[0]];
        let w = short.length + 2. * d;
        if w > blocker.length * 1e-5 {
            return false;
        }
        // The shifted short arc lies in the chord capsule padded by
        // its sagitta. The circular join at the other end, if needed,
        // lies in the ball about that endpoint of radius |u-v|d.
        let pad = d * (u[0] - v[0]).hypot(u[1] - v[1])
            + short.start.bulge.abs() * w
            + 64. * f64::EPSILON * w;
        let origin = if end { short.start } else { short.end };
        for far in [false, true] {
            let p = if far { short.end } else { short.start };
            let (normal, _) = support(short, far, d);
            let q = [
                (p.x - origin.x) + d * normal[0],
                (p.y - origin.y) + d * normal[1],
            ];
            if dot(q, tangent) <= pad || dot(q, n) + pad + w * w / blocker.length >= d {
                return false;
            }
        }
        true
    }

    pub(super) fn trimmed(
        p: &Polyline,
        d: f64,
        eps: f64,
        origin: Point,
        level: &mut u8,
    ) -> Option<Result<Rings, String>> {
        if p.vertex_count() != 5
            || !has_shallow_arc(p)
            || p.iter_vertexes().any(|v| v.bulge <= -0.5 || v.bulge > 0.)
            || stable_area(p) <= 0.
        {
            return None;
        }
        let edges: Vec<_> = p
            .iter_segments()
            .map(Edge::new)
            .collect::<Result<_, _>>()
            .ok()?;
        let i = edges
            .iter()
            .position(|e| e.start.bulge < 0. && e.start.bulge > -1e-8)?;
        let [short, right, side, wall, left] = std::array::from_fn(|k| edges[(i + k) % 5]);
        if side.start.bulge != 0.
            || wall.start.bulge != 0.
            || left.start.bulge > -1e-8
            || right.start.bulge > -1e-8
            || d + short.length > 1e-5 * left.length.min(right.length)
        {
            return None;
        }
        let (n, _) = support(left, true, d);
        let (m, _) = support(right, false, d);
        if n[0] * m[1] - n[1] * m[0] < 0.1
            || !(covered_by(short, left, right, false, d)
                || covered_by(short, right, left, true, d))
        {
            return None;
        }
        let (cut, cut_error, rounding) = circular_cut::finite_cut(left, right, d)?;
        let p = [cut.anchor.x + cut.dx, cut.anchor.y + cut.dy];
        let probe = Probe {
            anchor: PlineVertex::new(p[0], p[1], 0.),
            dx: 0.,
            dy: 0.,
        };
        let residual = cut_error + 64. * f64::EPSILON * (d + short.length);
        let roundoff = residual + rounding;
        if roundoff > eps / 8.
            || short.distance(cut) <= d + residual
            || short.distance(probe) <= d + residual
            || short.distance(probe) > 32. * (d + short.length)
            || side.distance(probe).min(wall.distance(probe)) <= 64. * (d + short.length)
        {
            return None;
        }
        let corners = [
            p,
            corner(right, side, d, eps)?,
            corner(side, wall, d, eps)?,
            corner(wall, left, d, eps)?,
        ];
        let kept = [right, side, wall, left];
        let out = from_corners(&kept, &corners, d, eps)?;
        // A second event at a remote wall can coincide with the loss
        // of the short arc. Preserve the original four supports rather
        // than testing a circle refitted through the rounded cut.
        let mut cut = false;
        for (i, j) in [(0, 2), (3, 1)] {
            let (arc, wall) = (kept[i], kept[j]);
            let height =
                |v: PlineVertex| (v.y - wall.start.y) * wall.ux - (v.x - wall.start.x) * wall.uy;
            let extent = arc.length + wall.length + d;
            let sag = -0.5 * arc.start.bulge * arc.length;
            if height(arc.start).min(height(arc.end))
                > 2. * (d + eps) + sag + 64. * f64::EPSILON * extent
            {
                continue;
            }
            if !circular_cut::strictly_clear(arc, wall, d) {
                cut = true;
            } else if ![[0.; 2], origin]
                .into_iter()
                .all(|o| open_channel(&out, o, j, i))
            {
                return Some(Err(
                    "World writeback closed a positive channel opening".into()
                ));
            }
        }
        if cut {
            let Some(mut rings) = split_supports(&kept, &out, d, origin, level) else {
                return Some(Err(
                    "Cannot resolve a wall contact after removing a covered arc".into(),
                ));
            };
            for (_, _, used) in &mut rings {
                *used += roundoff;
            }
            return Some(Ok(rings));
        }
        if arrangement::self_crossing(&out, level).ok()? {
            return Some(Err("Offset result contains a self-intersection".into()));
        }
        Some(Ok(vec![(out, false, roundoff)]))
    }

    // Near a semicircle, deriving the half-angle cosine from 1 - sin虏
    // loses the movement of the endpoints at the next offset. Use the
    // actual radial direction at the shifted start and the new chord.
    // Both ends must still be on the finite sweep, including at a seam.
    fn wide_bulge(e: Edge, start: Point, end: Point, eps: f64) -> Option<f64> {
        let (n, curvature) = support(e, false, 1.);
        let (m, _) = support(e, true, 1.);
        let a = [start[0] - e.start.x, start[1] - e.start.y];
        let b = [end[0] - e.end.x, end[1] - e.end.y];
        if dot(a, [n[1], -n[0]]) < -eps / 16. || dot(b, [m[1], -m[0]]) > eps / 16. {
            return None;
        }
        let radial = [n[0] + 2. * curvature * a[0], n[1] + 2. * curvature * a[1]];
        let chord = [end[0] - start[0], end[1] - start[1]];
        let sine = -dot(radial, chord);
        let cosine = dot([radial[1], -radial[0]], chord);
        if sine <= 0. || cosine < 0. {
            return None;
        }
        Some(-sine / (sine.hypot(cosine) + cosine))
    }

    // A short trimmed arc can pick up a small reflex kink when a previous
    // offset writes its endpoints at world precision. The shifted ends
    // would be joined by a radius-d arc. Only cover that join by the
    // common support intersection when the entire join fits inside the
    // seam budget. Charge the displacement from both ends plus the chord
    // (which bounds the diameter of this minor join) to the output.
    fn reflex_trim(left: Edge, right: Edge, d: f64) -> bool {
        let a = -left.start.bulge;
        let b = -right.start.bulge;
        if a.min(b) <= 0. || a.min(b) >= 1e-8 || !(1e-8..0.5).contains(&a.max(b)) {
            return false;
        }
        let (n, _) = support(left, true, d);
        let (m, _) = support(right, false, d);
        n[0] * m[1] < n[1] * m[0]
    }

    fn trim_join(left: Edge, right: Edge, d: f64, eps: f64) -> Option<(Point, f64)> {
        let (n, _) = support(left, true, d);
        let (m, _) = support(right, false, d);
        if dot(n, m) < 0.999 {
            return None;
        }
        let seam = (eps / 64.).min(left.length.min(right.length) / 64.);
        let chord = d * (n[0] - m[0]).hypot(n[1] - m[1]);
        if chord > seam {
            return None;
        }
        let p = arc_corner(left, right, d, seam)?;
        let x = p[0] - right.start.x;
        let y = p[1] - right.start.y;
        let shift = |v: Point| (x - d * v[0]).hypot(y - d * v[1]);
        let error = shift(n).max(shift(m)) + chord + 32. * f64::EPSILON * d;
        (error <= 2. * seam).then_some((p, error))
    }

    fn all_sides(edges: &[Edge], d: f64, eps: f64) -> Option<(Polyline, f64)> {
        let n = edges.len();
        let mut cost = 0_f64;
        let points: Vec<_> = (0..n)
            .map(|i| {
                let left = edges[(i + n - 1) % n];
                let right = edges[i];
                if !reflex_trim(left, right, d) {
                    return corner(left, right, d, eps);
                }
                let (point, error) = trim_join(left, right, d, eps)?;
                // Neither the replacement nor the omitted join may
                // reach a different front or close an open channel.
                let probe = Probe {
                    anchor: PlineVertex::new(point[0], point[1], 0.),
                    dx: 0.,
                    dy: 0.,
                };
                for (j, edge) in edges.iter().enumerate() {
                    if i == j || (j + 1) % n == i {
                        continue;
                    }
                    let pad = 32. * f64::EPSILON * (edge.length + d);
                    // A remote end of a long arc can dominate this
                    // filter. An interval bound on the entire expanded
                    // disk can still certify clearance at the seam.
                    if edge.distance(probe) <= d + error + pad
                        && !circular_cut::outside_arc(*edge, probe.anchor, (d + error).next_up())
                    {
                        return None;
                    }
                }
                cost += error;
                Some(point)
            })
            .collect::<Option<_>>()?;
        from_corners(edges, &points, d, eps).map(|out| (out, cost))
    }

    fn from_corners(edges: &[Edge], points: &[Point], d: f64, eps: f64) -> Option<Polyline> {
        let n = edges.len();
        let mut out = Polyline::new_closed();
        for (i, &e) in edges.iter().enumerate() {
            let [x, y] = points[i];
            let [u, v] = points[(i + 1) % n];
            // The arc endpoints must project onto the finite input arc
            // in forward order. Its projected half-width grows by d/R.
            let (_, a) = support(e, false, d);
            let tangent = [e.ux, e.uy];
            let start = dot([x - e.start.x, y - e.start.y], tangent);
            let end = dot([u - e.end.x, v - e.end.y], tangent);
            let slack = a * e.length + eps / 16.;
            if start < -slack || end > slack || dot([u - x, v - y], tangent) <= 0. {
                return None;
            }
            let b = e.start.bulge;
            if b <= -0.5 {
                out.add(x, y, wide_bulge(e, [x, y], [u, v], eps)?);
                continue;
            }
            let sine = (-2. * b * (u - x).hypot(v - y)) / ((1. + b * b) * e.length - 4. * b * d);
            if !(0.0..1.0).contains(&sine) {
                return None;
            }
            let bulge = -sine / (1. + ((1. - sine) * (1. + sine)).sqrt());
            out.add(x, y, bulge);
        }
        (stable_area(&out) > 0.).then_some(out)
    }

    // At the nominal contact, the two written halves can have slightly
    // different centers. Let c be the signed distance from one center
    // to the axis towards its own flank. A positive c puts a second
    // root on the finite arc. Rationalize R-X as c虏/(R+X).
    fn seam_tip(e: Edge, axis: usize, d: f64) -> f64 {
        let delta = vector(e.start, e.end);
        let abs = |v: &Expansion| Expansion::default().plus(v, v.value().signum());
        let dx = abs(&delta[axis]);
        let dy = abs(&delta[1 - axis]);
        let k = difference(-e.start.bulge, 0.);
        let factor = difference(1., 0.).plus(&k.product(&k), -1.);
        let c = dy.product(&k).plus(&dx.product(&factor), -0.5).value() / (-2. * e.start.bulge);
        let radius = e.length * (1. + e.start.bulge * e.start.bulge) / (-4. * e.start.bulge);
        let x = (radius * radius - c * c).sqrt();
        c.max(0.) * (1. + (1. + 2. * d / (radius + x)).sqrt())
    }

    // A wall can meet a subdivision at the same time as it cuts
    // several other arcs. Resolve that pair on the original supports
    // before ordering the cuts. A chord projection can round the root
    // back to the seam when their separation is below a wall ULP.
    fn seam_crossing(
        edges: &[Edge],
        i: usize,
        j: usize,
        wall: Edge,
        d: f64,
    ) -> Option<(Point, bool)> {
        let n = edges.len();
        let axis = if wall.ux == 0. {
            0
        } else if wall.uy == 0. {
            1
        } else {
            return None;
        };
        let x = |v: PlineVertex| [v.x, v.y][axis];
        let y = |v: PlineVertex| [v.y, v.x][axis];
        let dir = [-wall.uy, wall.ux][axis];
        let side = edges[j].start;
        for end in [true, false] {
            let k = if end { (i + 1) % n } else { (i + n - 1) % n };
            if edges[i].start.bulge != edges[k].start.bulge {
                continue;
            }
            let (a, m, b) = if end {
                (edges[i].start, edges[i].end, edges[k].end)
            } else {
                (edges[i].end, edges[i].start, edges[k].start)
            };
            if x(a) != x(b)
                || (x(a) - x(m)) * dir <= 0.
                || difference(y(a), y(m))
                    .plus(&difference(y(b), y(m)), 1.)
                    .value()
                    != 0.
                || difference(x(m), x(side))
                    .plus(&difference(2. * d, 0.), -dir)
                    .value()
                    != 0.
                || support(edges[i], end, d).0[1 - axis].abs() > 16. * f64::EPSILON
            {
                continue;
            }
            let half = seam_tip(edges[i], axis, d);
            let mut p = [wall.start.x, wall.start.y];
            p[1 - axis] = y(m) + (y(a) - y(m)).signum() * half;
            if half > 0. && p[1 - axis] != y(m) {
                return Some((p, end));
            }
        }
        None
    }

    // A diametral cut of an inward arc can meet the opposite wall
    // exactly at the shared vertex. Distinguish the two adjacent binary64
    // distances before the wall and the seam round to the same coordinate.
    pub(super) fn seam_wall(
        source: &Polyline,
        shifted: &Polyline,
        d: f64,
        origin: Point,
        eps: f64,
    ) -> Option<Result<Rings, String>> {
        if source.vertex_count() != 5 || shifted.vertex_count() != 5 {
            return None;
        }
        let start =
            (0..5).find(|&i| source.at(i).bulge < 0. && source.at((i + 1) % 5).bulge < 0.)?;
        let idx = |i: usize| (i + start) % 5;
        let [a, m, b, w, z] = [0, 1, 2, 3, 4].map(|i| source.at(idx(i)));
        if a.bulge != m.bulge || b.bulge != 0. || w.bulge != 0. || z.bulge != 0. {
            return None;
        }
        let axis = usize::from(w.x != z.x);
        let x = |p: PlineVertex| [p.x, p.y][axis];
        let y = |p: PlineVertex| [p.y, p.x][axis];
        let reflected = |u, v| {
            x(u) == x(v)
                && difference(y(u), y(m))
                    .plus(&difference(y(v), y(m)), 1.)
                    .value()
                    == 0.
        };
        if !reflected(a, b) || !reflected(w, z) {
            return None;
        }
        let dir = (x(m) - x(w)).signum();
        let gap = difference(x(m), x(w))
            .plus(&difference(2. * d, 0.), -dir)
            .value()
            * dir;
        if gap < 0. || gap > eps || dir * (x(a) - x(m)) <= 0. {
            return None;
        }
        let e = Edge::new((a, m)).ok()?;
        let (normal, _) = support(e, true, d);
        if normal[axis] * dir >= 0. || normal[1 - axis].abs() > 16. * f64::EPSILON {
            return None;
        }
        let [lo, tip, hi, top, bottom] = [0, 1, 2, 3, 4].map(|i| shifted.at(idx(i)));
        if x(top) != x(bottom)
            || (y(top) - y(tip)) * (y(bottom) - y(tip)) >= 0.
            || (x(lo) - x(top)) * dir <= 0.
            || (x(hi) - x(top)) * dir <= 0.
        {
            return None;
        }
        let seam = |coord| {
            if axis == 0 {
                [coord, y(tip)]
            } else {
                [y(tip), coord]
            }
        };
        if gap == 0. {
            let half = seam_tip(e, axis, d);
            let mut axis_vector = [0.; 2];
            axis_vector[1 - axis] = 1.;
            let endpoint = |end: PlineVertex, initial: f64| {
                let mut p = seam(x(top));
                p[1 - axis] = y(m) + (y(end) - y(m)).signum() * half;
                let mut k = initial;
                for frame in [[0.; 2], origin] {
                    if half > 0. && p[1 - axis] + frame[1 - axis] == y(m) + frame[1 - axis] {
                        return Err("World writeback collapsed separated arc tips".to_owned());
                    }
                    k = arc_chain::bounded(p, [end.x, end.y], frame, axis_vector, k)
                        .ok_or("Cannot preserve a tangent arc and wall")?;
                }
                let cost = (end.x - p[0]).hypot(end.y - p[1]) * (k - initial).abs() + half;
                Ok((p, k, cost))
            };
            let (p, k, cost) = match endpoint(hi, tip.bulge) {
                Ok(v) => v,
                Err(e) => return Some(Err(e)),
            };
            let mut q = Polyline::new_closed();
            q.add(p[0], p[1], k);
            q.add(hi.x, hi.y, 0.);
            q.add(top.x, top.y, 0.);
            let (p, k, other) = match endpoint(lo, lo.bulge) {
                Ok(v) => v,
                Err(e) => return Some(Err(e)),
            };
            let mut r = Polyline::new_closed();
            r.add(p[0], p[1], 0.);
            r.add(bottom.x, bottom.y, 0.);
            r.add(lo.x, lo.y, k);
            return Some(Ok(vec![(q, false, cost), (r, false, other)]));
        }
        // A near-tangent junction after writeback can differ from the
        // exact axial extreme by O(R * angle虏). Require the open gap to
        // dominate that error and prove both emitted circles stay clear.
        let radius = e.length * (1. + a.bulge * a.bulge) / (-4. * a.bulge);
        if gap <= 1024. * f64::EPSILON.powi(2) * (radius + d) {
            return Some(Err("Cannot certify the opening at an arc seam".into()));
        }
        let mut ring = shifted.clone();
        let mut coord = x(tip);
        let grid = x(top).abs().max((x(top) + origin[axis]).abs());
        let step = grid.next_up() - grid;
        for _ in 0..5 {
            let [u, v] = seam(coord);
            ring.set(idx(1), u, v, tip.bulge);
            if [[0.; 2], origin].into_iter().all(|o| {
                [idx(0), idx(1)]
                    .into_iter()
                    .all(|arc| open_channel(&ring, o, idx(3), arc))
            }) {
                return Some(Ok(vec![(ring, false, (coord - x(tip)).abs())]));
            }
            coord += dir * step;
        }
        Some(Err(
            "World writeback closed a positive channel opening".into()
        ))
    }

    fn wall_chain(source: &Polyline, shifted: &Polyline) -> bool {
        let n = source.vertex_count();
        n == shifted.vertex_count()
            && (5..=32).contains(&n)
            && source
                .iter_segments()
                .any(|(a, b)| a.bulge < 0. && b.bulge < 0.)
            && source.iter_vertexes().filter(|v| v.bulge == 0.).count() >= 3
    }

    // When a positive gap is below a grid step, keep the supporting
    // wall outside the disk in both coordinate systems. Only move an
    // entire axial line, charge the displacement to writeback, and
    // recheck all protected pairs after the other lines have moved.
    pub(super) fn preserve_walls(
        source: &Polyline,
        shifted: &mut Polyline,
        d: f64,
        origin: Point,
    ) -> Result<f64, String> {
        if !wall_chain(source, shifted) {
            return Ok(0.);
        }
        let n = source.vertex_count();
        let edges: Vec<_> = source
            .iter_segments()
            .map(Edge::new)
            .collect::<Result<_, _>>()?;
        let clear = |q: &Polyline, i, j| {
            [[0.; 2], origin]
                .into_iter()
                .all(|o| open_channel(q, o, j, i))
        };
        let mut cost = 0.;
        let mut protected = Vec::new();
        for (j, &wall) in edges
            .iter()
            .enumerate()
            .filter(|(_, e)| e.start.bulge == 0.)
        {
            let axis = if wall.ux == 0. {
                0
            } else if wall.uy == 0. {
                1
            } else {
                continue;
            };
            let normal = [-wall.uy, wall.ux][axis];
            let end = (j + 1) % n;
            let read = |p: PlineVertex| [p.x, p.y][axis];
            let base = read(shifted.at(j));
            if base != read(shifted.at(end)) {
                continue;
            }
            let grid = base.abs().max((base + origin[axis]).abs());
            let step = grid.next_up() - grid;
            for (i, &arc) in edges.iter().enumerate().filter(|(_, e)| e.start.bulge < 0.) {
                if (i + 1) % n == j || end == i || !circular_cut::strictly_clear(arc, wall, d) {
                    continue;
                }
                protected.push((i, j));
                for _ in 0..8 {
                    if clear(shifted, i, j) {
                        break;
                    }
                    let before = read(shifted.at(j));
                    let after = before - normal * step;
                    for at in [j, end] {
                        let v = shifted.at(at);
                        let mut p = [v.x, v.y];
                        p[axis] = after;
                        shifted.set(at, p[0], p[1], v.bulge);
                    }
                    cost += (after - before).abs();
                }
            }
        }
        if protected.into_iter().any(|(i, j)| !clear(shifted, i, j)) {
            return Err("World writeback closed a positive channel opening".into());
        }
        Ok(cost)
    }

    // A chain can hit several walls in one step. Reusing a tolerance-
    // stitched loop here can close a different, still open passage.
    // Cut the existing finite parallels only at transverse wall events.
    // Require alternating visibility and exactly one successor per cut.
    pub(super) fn split_walls(
        source: &Polyline,
        shifted: &Polyline,
        d: f64,
        origin: Point,
        level: &mut u8,
    ) -> Option<Rings> {
        if !wall_chain(source, shifted) {
            return None;
        }
        let edges: Vec<_> = source
            .iter_segments()
            .map(Edge::new)
            .collect::<Result<_, _>>()
            .ok()?;
        split_supports(&edges, shifted, d, origin, level)
    }

    fn split_supports(
        edges: &[Edge],
        shifted: &Polyline,
        d: f64,
        origin: Point,
        level: &mut u8,
    ) -> Option<Rings> {
        let n = edges.len();
        let parallels: Vec<_> = shifted
            .iter_segments()
            .map(Edge::new)
            .collect::<Result<_, _>>()
            .ok()?;
        let along = |e: Edge, p: Point| (p[0] - e.start.x) * e.ux + (p[1] - e.start.y) * e.uy;
        let interior = |e: Edge, p: Point| {
            let s = along(e, p);
            s > 0.
                && s < e.length
                && (e.start.bulge == 0. || e.ux * (p[1] - e.start.y) > e.uy * (p[0] - e.start.x))
        };
        let mut cuts = vec![Vec::new(); n];
        // A single arc can reach perpendicular walls at both ends.
        let mut seams = vec![Vec::new(); n];
        // This traversal handles only wall/arc cuts. A second kind of
        // event requires a general arrangement, even if an incomplete
        // subset of the spans could be stitched into closed cycles.
        for (i, a) in parallels.iter().enumerate() {
            for (j, b) in parallels[..i].iter().enumerate() {
                if j + 1 == i || (i + 1) % n == j || (a.start.bulge == 0.) != (b.start.bulge == 0.)
                {
                    continue;
                }
                if !crate::arrangement_events::events_with_level(
                    a.start, a.end, b.start, b.end, level,
                )
                .ok()?
                .is_empty()
                {
                    return None;
                }
            }
        }
        for (i, &arc) in edges.iter().enumerate().filter(|(_, e)| e.start.bulge < 0.) {
            for (j, &wall) in edges
                .iter()
                .enumerate()
                .filter(|(_, e)| e.start.bulge == 0.)
            {
                if (i + 1) % n == j || (j + 1) % n == i {
                    continue;
                }
                if let Some((p, enter)) = seam_crossing(edges, i, j, parallels[j], d) {
                    if !interior(parallels[j], p) {
                        return None;
                    }
                    seams[i].push((p, [wall.ux, wall.uy]));
                    cuts[i].push((p, !enter));
                    cuts[j].push((p, enter));
                    continue;
                }
                for (p, enter) in circular_cut::wall_roots(arc, wall, d)? {
                    if interior(parallels[i], p) && interior(parallels[j], p) {
                        cuts[i].push((p, !enter));
                        cuts[j].push((p, enter));
                    }
                }
            }
        }
        let mut walk = Vec::new();
        let mut next = std::collections::BTreeMap::new();
        let key = |p: Point| p.map(|x| if x == 0. { 0 } else { x.to_bits() });
        for (i, mut events) in cuts.into_iter().enumerate() {
            let e = parallels[i];
            walk.push(([e.start.x, e.start.y], i, None));
            let chord = vector(e.start, e.end);
            events.sort_by(|a, b| {
                let v = [difference(a.0[0], b.0[0]), difference(a.0[1], b.0[1])];
                super::dot(&v, &chord).value().total_cmp(&0.)
            });
            for (p, enter) in events {
                if enter && next.insert(key(p), walk.len()).is_some() {
                    return None;
                }
                walk.push((p, i, Some(enter)));
            }
        }
        let mut output = Vec::new();
        while let Some((&start, _)) = next.first_key_value() {
            let mut q = Polyline::new_closed();
            let mut cost: f64 = 0.;
            let mut node = start;
            loop {
                let mut i = next.remove(&node)?;
                loop {
                    let (a, j, begin) = walk[i];
                    i = (i + 1) % walk.len();
                    let (b, _, event) = walk[i];
                    let mut k = if edges[j].start.bulge == 0. {
                        0.
                    } else if begin.is_none() && event.is_none() {
                        parallels[j].start.bulge
                    } else {
                        wide_bulge(edges[j], a, b, 0.)?
                    };
                    let initial = k;
                    for &(p, axis) in &seams[j] {
                        if p == a || p == b {
                            let end = if p == a { b } else { a };
                            for frame in [[0.; 2], origin] {
                                k = arc_chain::bounded(p, end, frame, axis, k)?;
                            }
                        }
                    }
                    cost = cost.max((k - initial).abs() * (a[0] - b[0]).hypot(a[1] - b[1]));
                    q.add(a[0], a[1], k);
                    match event {
                        None => continue,
                        Some(true) => return None,
                        Some(false) => {
                            node = key(b);
                            break;
                        }
                    }
                }
                if node == start {
                    break;
                }
            }
            if q.vertex_count() < 3
                || stable_area(&q) <= 0.
                || arrangement::self_crossing(&q, level).ok()?
                || output
                    .iter()
                    .any(|(p, _, _)| !arrangement::separated(p, &q, level))
            {
                return None;
            }
            output.push((q, false, cost));
        }
        (output.len() >= 2).then_some(output)
    }

    // A circular front may have been split at a diameter endpoint. After
    // another erosion the seam need no longer lie between the two feet.
    // Intersect each ORIGINAL finite support with both shifted sides,
    // without averaging the two radii or extending either past the seam.
    fn last_arc(edges: &[Edge], d: f64, eps: f64) -> Option<Polyline> {
        let n = edges.len();
        if n < 4 || edges.iter().filter(|e| e.start.bulge == 0.).count() != 2 {
            return None;
        }
        let i =
            (0..n).find(|&i| edges[i].start.bulge == 0. && edges[(i + 1) % n].start.bulge == 0.)?;
        let (l, r) = (edges[i], edges[(i + 1) % n]);
        let rays = [[r.ux, r.uy], [-l.ux, -l.uy]];
        let tip = corner(l, r, d, eps)?;
        // A monotone front cuts each side only once. On a minor arc
        // the normal stays in the cone of its endpoint normals.
        let arcs = || edges.iter().copied().filter(|e| e.start.bulge < 0.);
        for edge in arcs() {
            for end in [false, true] {
                let normal = support(edge, end, d).0;
                if rays.iter().any(|&ray| dot(normal, ray) >= -1e-10) {
                    return None;
                }
            }
        }
        for edge in arcs() {
            let (normal, a) = support(edge, false, 1.);
            let delta = [tip[0] - edge.start.x, tip[1] - edge.start.y];
            let power = dot(normal, delta) + a * (dot(delta, delta) - d * d) - d;
            if power <= 0. {
                continue;
            }
            let foot = |ray| {
                let g = -dot(normal, ray) - 2. * a * dot(delta, ray);
                let disc = g * g - 4. * a * power;
                if g <= 0. || disc <= 0. {
                    return None;
                }
                let t = 2. * power / (g + disc.sqrt());
                let q = [delta[0] + ray[0] * t, delta[1] + ray[1] * t];
                let along = dot(q, [edge.ux, edge.uy]);
                let extra = a * d * edge.length;
                if along < -extra || along > edge.length + extra {
                    return None;
                }
                Some([tip[0] + ray[0] * t, tip[1] + ray[1] * t])
            };
            if let (Some(p), Some(q)) = (foot(rays[0]), foot(rays[1])) {
                return corner_ring(&[tip], p, q, a / (1. + 2. * a * d));
            }
        }
        None
    }

    fn corner_ring(tips: &[Point], p: Point, q: Point, inverse_diameter: f64) -> Option<Polyline> {
        let sine = (q[0] - p[0]).hypot(q[1] - p[1]) * inverse_diameter;
        if !(0.0..1.0).contains(&sine) {
            return None;
        }
        let b = -sine / (1. + ((1. - sine) * (1. + sine)).sqrt());
        let mut out = Polyline::new_closed();
        for &[x, y] in tips {
            out.add(x, y, 0.);
        }
        out.add(p[0], p[1], b);
        out.add(q[0], q[1], 0.);
        (stable_area(&out) > 0.).then_some(out)
    }

    // The emitted coordinates come from division and translation.
    // Their grid can be finer than either input's. Check the actual
    // operands of the quadratic ray and quartic wall predicates.
    fn fits_grid(points: [PlineVertex; 4], k: f64, degree: i32) -> bool {
        let bits = circular_cut::fraction_bits;
        points
            .into_iter()
            .all(|p| degree * (bits(p.x).max(bits(p.y)) + bits(k)) <= 1072)
    }

    // Compare the distance from the supporting circle center to the
    // opposite straight line with the radius. Clear the common
    // denominator 4k*|line| before squaring.
    fn open_channel(p: &Polyline, origin: Point, wall: usize, arc: usize) -> bool {
        let [c, e, a, b] = [
            wall,
            (wall + 1) % p.vertex_count(),
            arc,
            (arc + 1) % p.vertex_count(),
        ]
        .map(|i| {
            let v = p.at(i);
            PlineVertex::new(v.x + origin[0], v.y + origin[1], v.bulge)
        });
        if !fits_grid([a, b, c, e], a.bulge, 4) {
            return false;
        }
        let line = vector(c, e);
        let chord = vector(a, b);
        let sum = super::cross(&line, &vector(c, a)).plus(&super::cross(&line, &vector(c, b)), 1.);
        let k = difference(-a.bulge, 0.);
        let k2 = k.product(&k);
        let center = sum.product(&difference(-2. * a.bulge, 0.)).plus(
            &super::dot(&line, &chord).product(&difference(1., 0.).plus(&k2, -1.)),
            -1.,
        );
        let factor = difference(1., 0.).plus(&k2, 1.);
        let radius2 = Expansion::norm2(&line)
            .product(&Expansion::norm2(&chord))
            .product(&factor.product(&factor));
        center.value() > 0. && center.product(&center).plus(&radius2, -1.).value() > 0.
    }

    // At an arc endpoint X, the second intersection along the adjacent
    // ray v has parameter 2(C-X).v/|v|虏. A rounded tangent can put that
    // second root *inside* the segment, forming a microscopic self-loop.
    // Test both rays against the emitted circle, without rounding C.
    fn exterior_rays(p: &Polyline, origin: Point, arc: usize) -> bool {
        let n = p.vertex_count();
        let at = |i| {
            let v = p.at(i % n);
            PlineVertex::new(v.x + origin[0], v.y + origin[1], v.bulge)
        };
        let a = at(arc);
        let b = at(arc + 1);
        if !fits_grid([a, b, at(arc + n - 1), at(arc + 2)], a.bulge, 2) {
            return false;
        }
        let chord = vector(a, b);
        let k = difference(-a.bulge, 0.);
        let factor = difference(1., 0.).plus(&k.product(&k), -1.);
        [(a, at(arc + n - 1), 1.), (b, at(arc + 2), -1.)]
            .into_iter()
            .all(|(x, y, sign)| {
                let v = vector(x, y);
                super::dot(&chord, &v)
                    .product(&difference(-2. * sign * a.bulge, 0.))
                    .plus(&super::cross(&chord, &v).product(&factor), -1.)
                    .value()
                    <= 0.
            })
    }

    // For a shallow arc a single coordinate ULP can correspond to many
    // bulge ULPs. Find an interior bulge and charge its displacement to
    // the same writeback budget as the final translation.
    pub(super) fn preserve_opening(
        p: &mut Polyline,
        origin: Point,
        walls: &[usize],
        arc: usize,
    ) -> Result<f64, String> {
        let clear = |q: &Polyline| {
            [[0.; 2], origin].into_iter().all(|shift| {
                exterior_rays(q, shift, arc)
                    && walls.iter().all(|&i| open_channel(q, shift, i, arc))
            })
        };
        if clear(p) {
            return Ok(0.);
        }
        let v = p.at(arc);
        let end = p.at((arc + 1) % p.vertex_count());
        let mut upper = (-v.bulge).to_bits();
        let mut lower = (-0.5 * v.bulge).to_bits();
        let mut open = |bits| {
            p.set(arc, v.x, v.y, -f64::from_bits(bits));
            clear(p)
        };
        if !open(lower) {
            return Err("World writeback closed a positive channel opening".into());
        }
        while upper - lower > 1 {
            let mid = lower + (upper - lower) / 2;
            if open(mid) {
                lower = mid;
            } else {
                upper = mid;
            }
        }
        let bulge = -f64::from_bits(lower);
        p.set(arc, v.x, v.y, bulge);
        Ok((bulge - v.bulge) * (end.x - v.x).hypot(end.y - v.y))
    }

    // Rotate about the chord midpoint. If the chord length is irrational,
    // the rotated vertices alone cannot decide whether the channel is open.
    // Classify on the original supports before rounding the construction.
    fn oblique_channel(
        vertices: [PlineVertex; 4],
        d: f64,
        origin: Point,
    ) -> Option<Result<Rings, String>> {
        let [a, b, c, e] = vertices;
        let u = vector(a, b);
        let norm2 = Expansion::norm2(&u);
        let (length, error) = disks::bracket_radius(&norm2)?;
        let height = super::cross(&u, &vector(a, c));
        let flares = [super::dot(&u, &vector(e, a)), super::dot(&u, &vector(b, c))];
        if height.value() <= 0.
            || super::cross(&u, &vector(c, e)).value() != 0.
            || flares.iter().any(|s| s.value() < 0.)
        {
            return None;
        }
        let mut rounded = error != 0.;
        let mut project = |p: Expansion| {
            let q = p.refined_div(&length).value();
            rounded |= p.plus(&length.product(&difference(q, 0.)), -1.).value() != 0.;
            q
        };
        let mut local = Polyline::new_closed();
        for v in vertices {
            let r = vector(a, v);
            let s = vector(b, v);
            let twice = std::array::from_fn(|i| r[i].clone().plus(&s[i], 1.));
            let x = 0.5 * project(super::dot(&u, &twice));
            let y = 0.5 * project(super::cross(&u, &twice));
            local.add(x, y, v.bulge);
        }
        let original_gap = if rounded {
            // A = |u|*(H - k*|u|/2). Rationalize A/|u| - 2d.
            let free = height
                .clone()
                .plus(&norm2.product(&difference(0.5 * a.bulge, 0.)), 1.);
            if free.value() <= 0. {
                return None;
            }
            let twice = difference(2. * d, 0.);
            let excess = free
                .product(&free)
                .plus(&norm2.product(&twice.product(&twice)), -1.);
            let l = length.value();
            let g = excess.value() / ((free.value() + 2. * d * l) * l);
            let h = height.value() / l;
            let cut = ((-g).max(0.) * (h - l / (2. * a.bulge))).sqrt();
            // Use rounded coordinates only away from the other events:
            // both flanks straddle the axis from z=d and their two
            // top corners lie strictly beyond any circular cut.
            let margin = 128. * f64::EPSILON * (h + l + d + cut);
            if h - 2. * d <= margin
                || flares.iter().any(|f| {
                    let slope = f.value() / height.value();
                    let x = 0.5 * l - d / (slope.hypot(1.) + slope);
                    x <= margin || x + slope * (h - 2. * d) - cut <= margin * (1. + slope)
                })
            {
                return None;
            }
            Some(g)
        } else {
            None
        };
        let mid = [
            difference(0.5 * a.x, -0.5 * b.x),
            difference(0.5 * a.y, -0.5 * b.y),
        ];
        let result = parallel_sides(&local, d, [0.; 2], original_gap)?;
        Some(result.and_then(|mut rings| {
            let separated = rings.len() == 2 && rings[0].0.at(2).x < rings[1].0.at(1).x;
            for (p, _, cost) in &mut rings {
                for i in 0..p.vertex_count() {
                    let v = p.at(i);
                    let x = difference(v.x, 0.);
                    let y = difference(v.y, 0.);
                    let dx = u[0].product(&x).plus(&u[1].product(&y), -1.);
                    let dy = u[1].product(&x).plus(&u[0].product(&y), 1.);
                    p.set(
                        i,
                        mid[0].clone().plus(&dx.refined_div(&length), 1.).value(),
                        mid[1].clone().plus(&dy.refined_div(&length), 1.).value(),
                        v.bulge,
                    );
                }
                if p.vertex_count() == 4 {
                    *cost = preserve_opening(p, origin, &[0], 2)?;
                }
            }
            if separated {
                let p = rings[0].0.at(2);
                let q = rings[1].0.at(1);
                let world = |v: PlineVertex| [v.x + origin[0], v.y + origin[1]];
                if world(p) == world(q) {
                    return Err("World writeback closed a positive channel separation".into());
                }
            }
            Ok(rings)
        }))
    }

    // A frame can leave a circular front opposite a parallel straight
    // base. Its two straight flanks may flare out independently.
    // Use its actual chord and sagitta on re-entry. The opposite side
    // and arc apex each move by d, so the sign of gap decides whether
    // the next step is still connected, tangent, or strictly separated.
    pub(super) fn parallel_sides(
        p: &Polyline,
        d: f64,
        origin: Point,
        original_gap: Option<f64>,
    ) -> Option<Result<Rings, String>> {
        if p.vertex_count() != 4 {
            return None;
        }
        let i = (0..4).find(|&i| p.at(i).bulge < 0.)?;
        let [a, b, c, e] = [0, 1, 2, 3].map(|j| p.at((i + j) % 4));
        let supported = |x: f64| x == 0. || x.abs() >= 2.0_f64.powi(-100);
        if a.bulge < -1.
            || [b, c, e].iter().any(|v| v.bulge != 0.)
            || !supported(d)
            || !supported(a.bulge)
            || !p.iter_vertexes().all(|v| supported(v.x) && supported(v.y))
        {
            return None;
        }
        let vertical = a.x == b.x;
        if !vertical && a.y != b.y {
            return oblique_channel([a, b, c, e], d, origin);
        }
        let sign = if vertical {
            (b.y - a.y).signum()
        } else {
            (b.x - a.x).signum()
        };
        let local = |v: PlineVertex| {
            if vertical {
                [sign * v.y, -sign * v.x]
            } else {
                [sign * v.x, sign * v.y]
            }
        };
        let world = |x: f64, y: f64| {
            if vertical {
                [-sign * y, sign * x]
            } else {
                [sign * x, sign * y]
            }
        };
        let [x, base] = local(a);
        let [y, by] = local(b);
        let [right, h] = local(c);
        let [left, eh] = local(e);
        if by != base || eh != h || y <= x || h <= base || right < y || left > x {
            return None;
        }
        let width = difference(0.5 * y, 0.5 * x);
        let height = difference(h, base);
        let room = height.clone().plus(&difference(2. * d, 0.), -1.);
        if room.value() <= 0. {
            return Some(Ok(Vec::new()));
        }
        let k = difference(-a.bulge, 0.);
        let gap =
            original_gap.map_or_else(|| room.plus(&width.product(&k), -1.), |v| difference(v, 0.));
        // Keep k times the new diameter to avoid dividing by a small
        // bulge before comparing the side and circle intersections.
        let diameter = width
            .product(&difference(1., 0.).plus(&k.product(&k), 1.))
            .plus(&k.product(&difference(2. * d, 0.)), 1.);
        let cut2 = gap.product(&diameter.clone().plus(&gap.product(&k), 1.));
        let radius = diameter.value() / (2. * k.value());
        let top = h - d;
        let delta = difference(d, 0.);
        let span = width.clone().plus(&delta, -1.);
        if span.value() <= 0. && (left == x || right == y) {
            return (left == x && right == y).then(|| Ok(Vec::new()));
        }
        let failed = || "World writeback collapsed a boundary edge".to_string();
        let mut sides = [left, right];
        let mut ends = [x, y];
        let mut foot = [0.; 2];
        let mut survives = [false; 2];
        for (i, flare) in [difference(x, left), difference(right, y)]
            .into_iter()
            .enumerate()
        {
            // The farthest point from the expanded disk on this half
            // of the trapezoid is the shifted top corner. Enclose its
            // abscissa, multiplied by H, before testing the disk power:
            // wH + flare*(H-d) - d*sqrt(H虏 + flare虏).
            let slope = flare.value() / height.value();
            let inset = d * slope.hypot(1.);
            let direction = if i == 0 { 1. } else { -1. };
            sides[i] += direction * (inset + slope * d);
            if flare.value() == 0. {
                let power = k.product(&span.product(&span)).plus(&cut2, 1.);
                survives[i] = power.value() > 0.;
                if !survives[i] {
                    continue;
                }
                if a.bulge > -1. {
                    let half = span.value();
                    let root = ((radius - half) * (radius + half)).sqrt();
                    foot[i] = top - power.value() / k.value() / (radius + gap.value() + root);
                    ends[i] += direction * d;
                    continue;
                }
            } else {
                let h2 = height.product(&height);
                let length2 = h2.clone().plus(&flare.product(&flare), 1.);
                let (length, error) = disks::bracket_radius(&length2)?;
                let intercept = width.product(&height).plus(&delta.product(&length), -1.);
                let uncertainty = delta.product(&difference(error, 0.));
                // Normally both flanks straddle the axis from z=d up.
                // Symmetric flanks may meet above d. After the split
                // their common vertex is inside the expanded disk, so
                // each surviving corner can still be solved from above.
                let crossed = intercept
                    .clone()
                    .plus(&delta.product(&flare), 1.)
                    .plus(&uncertainty, -1.)
                    .value()
                    <= 0.;
                let corner = intercept.plus(&flare.product(&height.clone().plus(&delta, -1.)), 1.);
                if crossed {
                    if gap.value() >= 0.
                        || difference(right, y).plus(&difference(x, left), -1.).value() != 0.
                    {
                        return None;
                    }
                    if corner.clone().plus(&uncertainty, 1.).value() <= 0. {
                        return Some(Ok(Vec::new()));
                    }
                    if corner.clone().plus(&uncertainty, -1.).value() <= 0. {
                        return Some(Err("Cannot resolve shifted flank intersection".into()));
                    }
                }
                let power = |sign| {
                    let u = corner.clone().plus(&uncertainty, sign);
                    k.product(&u.product(&u))
                        .plus(&cut2.product(&h2), 1.)
                        .value()
                };
                if power(1.) <= 0. {
                    continue;
                }
                if power(-1.) <= 0. {
                    return Some(Err("Cannot resolve a corner at extinction".into()));
                }
                survives[i] = true;
                if crossed {
                    let t = corner.value() / height.value();
                    let p = power(0.) / (k.value() * h2.value());
                    let b = slope * t + radius + gap.value();
                    let depth = p / (b + (b * b - (1. + slope * slope) * p).sqrt());
                    if !depth.is_finite() || depth <= 0. {
                        return Some(Err(failed()));
                    }
                    let mut position = difference(0.5 * x, -0.5 * y);
                    position.add(-direction * t);
                    sides[i] = position.value();
                    position.add(direction * slope * depth);
                    ends[i] = position.value();
                    foot[i] = top - depth;
                    continue;
                }
            }
            // Start the intersection at z=d, where the abscissa is
            // w-shift. Rationalize both the shift and the positive
            // root to handle steep sides and nearly exhausted corners.
            let w = width.value();
            let depth = w * (1. + a.bulge) * (1. - a.bulge) / (-2. * a.bulge);
            let shift = d / (slope.hypot(1.) + slope);
            let c = -2. * w * a.bulge * d + shift * (2. * w - shift);
            let b = depth + d + slope * (w - shift);
            let z = c / (b + (b * b + (1. + slope * slope) * c).sqrt());
            foot[i] = base + (d + z);
            ends[i] += direction * (shift - slope * z);
        }
        if !survives.iter().any(|&v| v) {
            return Some(Ok(Vec::new()));
        }
        let tips = sides.map(|v| world(v, top));
        let feet = [0, 1].map(|i| world(ends[i], foot[i]));
        if (0..2).any(|i| survives[i] && foot[i] >= top) || sides[0] >= sides[1] {
            return Some(Err(failed()));
        }
        if gap.value() > 0. {
            let Some(mut ring) = corner_ring(&[tips[1], tips[0]], feet[0], feet[1], 0.5 / radius)
            else {
                return Some(Err(failed()));
            };
            // Bound the sagitta against the free height both here and
            // after world translation. Rounding just one endpoint when
            // adding the origin can otherwise close a positive opening.
            let mut b = ring.at(2).bulge;
            let translation = local(PlineVertex::new(origin[0], origin[1], 0.));
            for [dx, dy] in [[0., 0.], translation] {
                let width = (ends[1] + dx) - (ends[0] + dx);
                let [l, r] = foot.map(|v| (top + dy) - (v + dy));
                if l <= 0. || r <= 0. || width <= 0. {
                    return Some(Err(failed()));
                }
                // At tangency |bulge| = (sqrt(l)+sqrt(r))虏/(width+chord).
                // Keep the whole arc below the top, including when the
                // two feet have different heights.
                let bound = if l == r {
                    (l.next_down() / (0.5 * width).next_up()).next_down()
                } else {
                    let root = (l.next_down().sqrt().next_down()
                        + r.next_down().sqrt().next_down())
                    .next_down();
                    let dy = ((foot[1] + dy) - (foot[0] + dy)).abs().next_up();
                    let chord = width.next_up().hypot(dy).next_up();
                    ((root * root).next_down() / (width.next_up() + chord).next_up()).next_down()
                };
                b = b.max(-bound);
            }
            if b >= 0. {
                return Some(Err(failed()));
            }
            ring.set(2, feet[0][0], feet[0][1], b);
            return Some(Ok(vec![(ring, false, 0.)]));
        }
        let cut = (-cut2.value() / k.value()).sqrt();
        let middle = 0.5 * x + 0.5 * y;
        if gap.value() < 0. && middle - cut >= middle + cut {
            return Some(Err(failed()));
        }
        let mut rings = Vec::new();
        for (i, t) in [middle - cut, middle + cut].into_iter().enumerate() {
            if !survives[i] {
                continue;
            }
            let mut arc = [feet[i], world(t, top)];
            if i == 1 {
                arc.reverse();
            }
            let Some(ring) = corner_ring(&[tips[i]], arc[0], arc[1], 0.5 / radius) else {
                return Some(Err(failed()));
            };
            rings.push((ring, false, 0.));
        }
        Some(Ok(rings))
    }

    // The diameter dividing a disk into semicircles is not a boundary
    // event. It can leave an unwritable fragment in the middle of one
    // exposed corner arc. Reconstruct that arc from its original disk
    // only when no other curved source could have contributed to it.
    pub(super) fn join_diameter(input: &[Polyline], d: f64, eps: f64, output: &mut Rings) {
        let [a, b] = input else { return };
        let (rect, disk) = if a.vertex_count() == 2 {
            (b, a)
        } else {
            (a, b)
        };
        if disk.vertex_count() != 2
            || !disk.iter_vertexes().all(|v| v.bulge == -1.)
            || rect.vertex_count() != 4
            || !rect.iter_vertexes().all(|v| v.bulge == 0.)
        {
            return;
        }
        let (a, b) = (disk.at(0), disk.at(1));
        let origin = [0.5 * (a.x + b.x), 0.5 * (a.y + b.y)];
        let arm = [0.5 * (a.x - b.x), 0.5 * (a.y - b.y)];
        let r = arm[0].hypot(arm[1]);
        let radius = r + d;
        let guard =
            (128. * f64::EPSILON * (origin[0].abs() + origin[1].abs() + radius)).min(eps / 8.);
        for (ring, hole, _) in output {
            if *hole || ring.vertex_count() != 4 {
                continue;
            }
            let Some(i) =
                (0..4).find(|&i| ring.at(i).bulge < 0. && ring.at((i + 1) % 4).bulge < 0.)
            else {
                continue;
            };
            let [p, s, q, t] = [0, 1, 2, 3].map(|j| ring.at((i + j) % 4));
            let chord = |p: PlineVertex, q: PlineVertex| (p.x - q.x).hypot(p.y - q.y);
            if q.bulge != 0.
                || t.bulge != 0.
                || chord(p, s).min(chord(s, q)) > eps
                || chord(p, q) <= eps
                || p.bulge.atan() + s.bulge.atan() <= -PI / 4.
            {
                continue;
            }
            let seam = [-1., 1.].into_iter().any(|sign| {
                let scale = sign * radius / r;
                (s.x - origin[0] - arm[0] * scale).hypot(s.y - origin[1] - arm[1] * scale) <= guard
            });
            let on_circle =
                |v: PlineVertex| ((v.x - origin[0]).hypot(v.y - origin[1]) - radius).abs() <= guard;
            if !seam || !on_circle(p) || !on_circle(q) {
                continue;
            }
            let Some(joined) = corner_ring(&[[t.x, t.y]], [p.x, p.y], [q.x, q.y], 0.5 / radius)
            else {
                continue;
            };
            let original = (p.bulge + s.bulge) / (1. - p.bulge * s.bulge);
            if (original - joined.at(1).bulge).abs() * chord(p, q) <= guard {
                *ring = joined;
            }
        }
    }

    // Near a line contact a positive gap can be smaller than the
    // writeback tolerance. Use its scale only to condition intersection
    // construction, never to decide connectivity or certify extinction.
    pub(super) fn frame_gap(input: &[Polyline], distance: f64, eps: f64) -> Option<f64> {
        let [a, b] = input else { return None };
        let (rect, disk) = if a.vertex_count() == 2 {
            (b, a)
        } else {
            (a, b)
        };
        if distance >= 0.
            || disk.vertex_count() != 2
            || disk.at(0).bulge != -1.
            || disk.at(1).bulge != -1.
            || !rect.iter_vertexes().all(|v| v.bulge == 0.)
        {
            return None;
        }
        let (a, b) = (disk.at(0), disk.at(1));
        let center = [0.5 * (a.x + b.x), 0.5 * (a.y + b.y)];
        let d = -distance;
        let radius = 0.5 * (a.x - b.x).hypot(a.y - b.y) + d;
        let mut gap = f64::INFINITY;
        for (i, s) in rect.iter_segments().enumerate() {
            let edge = Edge::new(s).ok()?;
            let delta = [center[0] - edge.start.x, center[1] - edge.start.y];
            let side = dot(delta, [-edge.uy, edge.ux]) - d;
            gap = gap.min((side - radius).abs());
            let left = Edge::new((
                rect.at((i + rect.vertex_count() - 1) % rect.vertex_count()),
                s.0,
            ))
            .ok()?;
            if let Some([x, y]) = corner(left, edge, d, eps) {
                gap = gap.min(((x - center[0]).hypot(y - center[1]) - radius).abs());
            }
        }
        (gap < 8. * eps).then_some(gap.max(64. * f64::EPSILON * radius))
    }

    // A corner survives exactly when its power against the growing disk
    // is positive. Two adjacent corners stay connected until their
    // common side reaches the disk, even across a gap smaller than eps.
    pub(super) fn frame(input: &[Polyline], d: f64) -> Option<Result<Rings, String>> {
        let [a, b] = input else { return None };
        let hole =
            |p: &Polyline| p.vertex_count() == 2 && p.at(0).bulge == -1. && p.at(1).bulge == -1.;
        let (rect, disk) = if hole(a) { (b, a) } else { (a, b) };
        if !hole(disk)
            || rect.vertex_count() != 4
            || stable_area(rect) <= 0.
            || !rect
                .iter_segments()
                .all(|(u, v)| u.bulge == 0. && (u.x == v.x || u.y == v.y))
        {
            return None;
        }
        let supported = |x: f64| x == 0. || x.abs() >= 2.0_f64.powi(-180);
        if !supported(d)
            || !input
                .iter()
                .flat_map(|p| p.iter_vertexes())
                .all(|v| supported(v.x) && supported(v.y))
        {
            return None;
        }
        let (u, v) = (disk.at(0), disk.at(1));
        // The diameter can be oblique. Compare with (r+d)^2 without
        // rounding r: if w = |x|^2 - r^2 - d^2 is positive, compare
        // w^2 with 4*d^2*r^2. Use a square root only for construction.
        let r2 = Expansion::norm2(&[
            difference(0.5 * u.x, 0.5 * v.x),
            difference(0.5 * u.y, 0.5 * v.y),
        ]);
        let delta = difference(d, 0.);
        let sum = r2.clone().plus(&delta.product(&delta), 1.);
        let diameter = difference(2. * d, 0.);
        let product = r2.product(&diameter.product(&diameter));
        let power_sign = |length2: Expansion| {
            let w = length2.plus(&sum, -1.);
            if w.value() <= 0. {
                -1.
            } else {
                w.product(&w).plus(&product, -1.).value()
            }
        };
        let mut radius = r2.refined_sqrt();
        radius.add(d);
        let squared = radius.product(&radius);
        let mut corners = [None; 4];
        for (i, item) in corners.iter_mut().enumerate() {
            let (p, q, r) = (rect.at((i + 3) % 4), rect.at(i), rect.at((i + 1) % 4));
            let ray = |v: PlineVertex| {
                [
                    if v.x == q.x { 0. } else { (v.x - q.x).signum() },
                    if v.y == q.y { 0. } else { (v.y - q.y).signum() },
                ]
            };
            let rays = [ray(r), ray(p)];
            if dot(rays[0], rays[1]) != 0. {
                return None;
            }
            let span = rays.map(|[x, y]| {
                let mut h = difference(-d, q.x * x + q.y * y);
                h.add(0.5 * (u.x * x + u.y * y));
                h.add(0.5 * (v.x * x + v.y * y));
                h
            });
            if span.iter().any(|h| h.value() <= 0.) {
                return None;
            }
            let gaps = [1, 0].map(|j| power_sign(span[j].product(&span[j])));
            if gaps.iter().all(|&g| g > 0.) {
                // Longer runs of uncut sides can require a major arc.
                return None;
            }
            if power_sign(Expansion::norm2(&span)) <= 0. {
                continue;
            }
            let tip = [
                q.x + d * (rays[0][0] + rays[1][0]),
                q.y + d * (rays[0][1] + rays[1][1]),
            ];
            let [first, second] = [0, 1].map(|j| {
                if gaps[j] > 0. {
                    return None;
                }
                let other = &span[1 - j];
                let leg2 = squared.clone().plus(&other.product(other), -1.);
                let axis = usize::from(rays[j][0] == 0.);
                let sign = rays[j][axis];
                let center = if axis == 0 {
                    difference(u.x * 0.5, -v.x * 0.5)
                } else {
                    difference(u.y * 0.5, -v.y * 0.5)
                };
                let mut point = tip;
                if gaps[j] == 0. {
                    point[axis] = center.value();
                    return Some(point);
                }
                if leg2.value() <= 0. {
                    return Some(tip);
                }
                let x = center.clone().plus(&leg2.refined_sqrt(), -sign).value();
                // Round on the material side of this growing circle. An
                // endpoint inside the disk can create a spurious sliver
                // when the returned corner is eroded again. Test the
                // rounded coordinate against the exact squared leg.
                let mut offset = center;
                offset.add(-x);
                point[axis] = if offset.product(&offset).plus(&leg2, -1.).value() < 0. {
                    if sign > 0. {
                        x.next_down()
                    } else {
                        x.next_up()
                    }
                } else {
                    x
                };
                Some(point)
            });
            let forward = [first, second]
                .into_iter()
                .zip(rays)
                .all(|(a, ray)| a.is_none_or(|a| dot([a[0] - tip[0], a[1] - tip[1]], ray) > 0.));
            if !forward {
                return Some(Err("World writeback collapsed a boundary edge".into()));
            }
            *item = Some((tip, first, second));
        }
        let mut rings = Vec::new();
        let diameter_inv = 0.5 / radius.value();
        for (i, &item) in corners.iter().enumerate() {
            let Some((tip, Some(first), second)) = item else {
                continue;
            };
            let ring = if let Some(end) = second {
                corner_ring(&[tip], first, end, diameter_inv)
            } else {
                // No cut on the preceding side. Its full segment must
                // be present, not two fragments meeting at a false node.
                let (prev, None, Some(end)) = corners[(i + 3) % 4]? else {
                    return None;
                };
                corner_ring(&[prev, tip], first, end, diameter_inv)
            };
            let Some(ring) = ring else {
                return Some(Err("World writeback collapsed a boundary edge".into()));
            };
            rings.push((ring, false, 0.));
        }
        Some(Ok(rings))
    }
}

mod offset_witness {
    //! A strictly interior disk larger than the erosion survives with positive area.
    //! Failure to find one among these few probes says nothing about extinction.
    use super::*;
    use crate::arrangement_span::inside_with_level;

    fn witness(ring: &Polyline, [x, y]: [f64; 2], limit: f64, level: &mut u8) -> Option<f64> {
        if !x.is_finite() || !y.is_finite() {
            return None;
        }
        let p = Probe {
            anchor: PlineVertex::new(x, y, 0.),
            dx: 0.,
            dy: 0.,
        };
        let mut nearest = f64::INFINITY;
        for segment in ring.iter_segments() {
            let edge = Edge::new(segment).ok()?;
            let d = edge.distance(p);
            let scale = edge.length + (x - edge.start.x).abs() + (y - edge.start.y).abs();
            if !d.is_finite() || d <= limit + 32. * f64::EPSILON * scale {
                return None;
            }
            nearest = nearest.min(d);
        }
        // A point in an exterior notch can be far from every edge as well.
        inside_with_level([x, y], ring, level)
            .ok()?
            .then_some(nearest - limit)
    }

    // Estimate a residual feature size from the CURRENT face. This can
    // be many orders of magnitude smaller than any source edge.
    pub(super) fn residual(input: &[Polyline], distance: f64, level: &mut u8) -> Option<f64> {
        let [ring] = input else { return None };
        if ring.vertex_count() != 3 && !ring.iter_vertexes().any(|v| v.bulge < 0.) {
            return None;
        }
        probe(input, distance, 0., level).filter(|gap| *gap < -distance)
    }

    pub(super) fn probe(
        input: &[Polyline],
        distance: f64,
        pad: f64,
        level: &mut u8,
    ) -> Option<f64> {
        let [ring] = input else { return None };
        if distance >= 0. || stable_area(ring) <= 0. {
            return None;
        }
        let limit = -distance + pad;
        if ring.vertex_count() == 3 && ring.iter_vertexes().all(|v| v.bulge == 0.) {
            // The incenter is the barycentric average weighted by opposite
            // side lengths. Recheck it against the actual finite segments.
            let [a, b, c] = [ring.at(0), ring.at(1), ring.at(2)];
            let length = |p: PlineVertex, q: PlineVertex| (p.x - q.x).hypot(p.y - q.y);
            let (u, v) = (length(c, a), length(a, b));
            let perimeter = length(b, c) + u + v;
            let center = [
                a.x + ((b.x - a.x) * u + (c.x - a.x) * v) / perimeter,
                a.y + ((b.y - a.y) * u + (c.y - a.y) * v) / perimeter,
            ];
            return witness(ring, center, limit, level);
        }
        let bounds = ring.extents()?;
        let center = [
            (bounds.min_x + bounds.max_x) * 0.5,
            (bounds.min_y + bounds.max_y) * 0.5,
        ];
        let mut test = |p| witness(ring, p, limit, level);
        if let Some(gap) = test(center) {
            return Some(gap);
        }

        // Try the axis of a pair of expanding supports and the radical
        // center of a triple. These are only candidate locations. Recheck
        // the actual finite arcs, all other edges and point containment.
        // Bound this to 28 pairs and 56 triples even on very long inputs.
        let mut arcs = [[0.; 3]; 8];
        let mut count = 0;
        let mut sum = [0., 0.];
        for (a, b) in ring.iter_segments() {
            sum[0] += a.x;
            sum[1] += a.y;
            if a.bulge >= 0. || count == arcs.len() {
                continue;
            }
            let (dx, dy) = (b.x - a.x, b.y - a.y);
            let k = (1. - a.bulge * a.bulge) / (4. * a.bulge);
            let x = (a.x + b.x) * 0.5 - dy * k;
            let y = (a.y + b.y) * 0.5 + dx * k;
            let r = dx.hypot(dy) * (1. + a.bulge * a.bulge) / (4. * a.bulge.abs()) + limit;
            for (i, &[u, v, s]) in arcs[..count].iter().enumerate() {
                let (ux, uy) = (u - x, v - y);
                let span = ux.hypot(uy);
                if span > r + s {
                    let t = 0.5 + 0.5 * (r - s) / span;
                    if let Some(gap) = test([x + t * ux, y + t * uy]) {
                        return Some(gap);
                    }
                }
                let h = ux * ux + uy * uy + (r - s) * (r + s);
                for &[a, b, t] in &arcs[..i] {
                    let (vx, vy) = (a - x, b - y);
                    let det = 2. * (ux * vy - uy * vx);
                    if det == 0. {
                        continue;
                    }
                    let g = vx * vx + vy * vy + (r - t) * (r + t);
                    let p = [x + (h * vy - g * uy) / det, y + (g * ux - h * vx) / det];
                    if let Some(gap) = test(p) {
                        return Some(gap);
                    }
                }
            }
            arcs[count] = [x, y, r];
            count += 1;
        }
        test(sum.map(|s| s / ring.vertex_count() as f64))
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        fn ring(rows: &[[f64; 3]]) -> Polyline {
            let mut p = Polyline::new_closed();
            for &[x, y, k] in rows {
                p.add(x, y, k);
            }
            p
        }

        #[test]
        fn four_concave_arcs_require_strict_clearance() {
            let u = 2.0_f64.powi(-12);
            let eps = u / 4096.;
            let input = [ring(&[
                [-2. * u, -2. * u, -0.25],
                [2. * u, -2. * u, -0.25],
                [2. * u, 2. * u, -0.25],
                [-2. * u, 2. * u, -0.25],
            ])];
            // Each arc bows inward by u/2 from its chord.
            let radius = 1.5 * u;
            assert!(probe(&input, -radius + 2. * eps, eps, &mut 2).is_some());
            for d in [radius - eps, radius, radius + eps] {
                assert!(probe(&input, -d, eps, &mut 2).is_none());
            }
        }

        #[test]
        fn unequal_arcs_leave_a_pocket_away_from_the_box_center() {
            let input = [ring(&[
                [-3., -2., -1. / 3.],
                [3., -2., -0.25],
                [3., 2., -1. / 6.],
                [-3., 2., -0.25],
            ])];
            // The bottom and top arcs reach y = -1 and 1.5 respectively.
            assert!(witness(&input[0], [0., 0.], 1.125, &mut 2).is_none());
            assert!(witness(&input[0], [0., 0.25], 1.125, &mut 2).is_some());
            assert!(probe(&input, -1.125, 1e-7, &mut 2).is_some());
        }

        #[test]
        fn exterior_notch_does_not_rescue_a_collapsed_c_shape() {
            let input = [ring(&[
                [0., 0., 0.],
                [10., 0., 0.],
                [10., 1., 0.],
                [1., 1., 0.],
                [1., 9., 0.],
                [10., 9., 0.],
                [10., 10., 0.],
                [0., 10., 0.],
            ])];
            // Both the box center and vertex mean lie deep in the open notch.
            assert!(probe(&input, -1., 1e-7, &mut 2).is_none());
        }

        #[test]
        fn only_single_shell_erosion_is_checked() {
            let input = [ring(&[[0., 0., 0.], [6., 0., 0.], [0., 6., 0.]])];
            assert!(probe(&input, -1., 1e-7, &mut 2).is_some());
            assert!(probe(&input, 1., 1e-7, &mut 2).is_none());
            let hole = ring(&[[1., 2., -1.], [2., 2., -1.]]);
            assert!(probe(&[input[0].clone(), hole], -1., 1e-7, &mut 2).is_none());
        }
    }
}

// Delay adding the local displacement to the origin. This keeps an interpolated
// probe accurate even on a small island far from the common coordinate origin.
#[derive(Clone, Copy)]
struct Probe {
    anchor: PlineVertex,
    dx: f64,
    dy: f64,
}

#[derive(Clone, Copy)]
struct Edge {
    start: PlineVertex,
    end: PlineVertex,
    length: f64,
    ux: f64,
    uy: f64,
}

type ExactVector = [Expansion; 2];

fn vector(a: PlineVertex, b: PlineVertex) -> ExactVector {
    [difference(b.x, a.x), difference(b.y, a.y)]
}

fn dot(a: &ExactVector, b: &ExactVector) -> Expansion {
    a[0].product(&b[0]).plus(&a[1].product(&b[1]), 1.)
}

fn cross(a: &ExactVector, b: &ExactVector) -> Expansion {
    a[0].product(&b[1]).plus(&a[1].product(&b[0]), -1.)
}

impl Edge {
    fn new((start, end): (PlineVertex, PlineVertex)) -> Result<Self, String> {
        let dx = end.x - start.x;
        let dy = end.y - start.y;
        let length = dx.hypot(dy);
        if length <= 0.0 || !length.is_finite() || !start.bulge.is_finite() {
            return Err("Invalid offset result edge".into());
        }
        Ok(Self {
            start,
            end,
            length,
            ux: dx / length,
            uy: dy / length,
        })
    }

    fn vertex(self) -> Probe {
        Probe {
            anchor: self.start,
            dx: 0.0,
            dy: 0.0,
        }
    }

    // A wall midpoint and the midpoint of the opposing arc can slide
    // past one another during writeback. Prove a crossing of the finite
    // arc by the normal segment from M to M - 2d J(u)/|u| instead.
    // Here c = 2(A-M), v = B-A and k is the signed bulge of A->B.
    fn crosses_arc(u: &ExactVector, c: &ExactVector, v: &ExactVector, k: f64, d: f64) -> bool {
        if k.abs() > 1.
            || (k * 2.0_f64.powi(110)).fract() != 0.
            || (d * 2.0_f64.powi(180)).fract() != 0.
        {
            return false;
        }
        let Some((mut length, error)) = disks::bracket_radius(&Expansion::norm2(u)) else {
            return false;
        };
        // Both tests below require a positive coefficient of |u|.
        // Use its lower bound for inclusion in the minor arc half-plane.
        let h = cross(v, c);
        let side = k.signum();
        length.add(-error);
        if side * h.value() <= 0.
            || side
                * h.product(&length)
                    .plus(&dot(v, u).product(&difference(4. * d, 0.)), 1.)
                    .value()
                <= 0.
        {
            return false;
        }
        // z = 4k(M-C). Opposite powers imply an interior crossing.
        // A point of this arc is then strictly closer than |d| to
        // the shifted midpoint, independently of the output samples.
        let k2 = difference(k, 0.).product(&difference(k, 0.));
        let factor = difference(1., 0.).plus(&k2, -1.);
        let z = std::array::from_fn(|i| {
            c[i].clone()
                .plus(&v[i], 1.)
                .product(&difference(-2. * k, 0.))
                .plus(&v[1 - i].product(&factor), [1., -1.][i])
        });
        let scale = difference(1., 0.).plus(&k2, 1.);
        let power =
            Expansion::norm2(&z).plus(&Expansion::norm2(v).product(&scale.product(&scale)), -1.);
        if power.value() <= 0. {
            return false;
        }
        let shift = difference(8. * k, 0.).product(&difference(d, 0.));
        length.add(2. * error);
        power
            .plus(&shift.product(&shift), 1.)
            .product(&length)
            .plus(&cross(u, &z).product(&shift), -2.)
            .value()
            < 0.
    }

    // A re-fed arc can have a vertex on the normal. Neither open sweep
    // then crosses it. An off-axis endpoint within d of the displaced
    // midpoint is insufficient: the farther probe can still be in a
    // surviving face. Require exact collinearity and check that probe's
    // side of the original region separately.
    fn seam_on_normal(
        self,
        edges: &[Edge],
        distance: f64,
        budget: &mut usize,
    ) -> Result<bool, String> {
        if self.start.bulge != 0. {
            return Ok(false);
        }
        let u = vector(self.start, self.end);
        let width = difference(4. * distance, 0.);
        let limit = width.product(&width);
        for other in edges {
            *budget = budget
                .checked_sub(1)
                .ok_or("Offset result exceeds distance check budget")?;
            if other.start.bulge == 0. || dot(&u, &vector(other.start, other.end)).value() >= 0. {
                continue;
            }
            for tip in [other.start, other.end] {
                let a = vector(self.start, tip);
                let b = vector(self.end, tip);
                // delta is twice the vector from the wall midpoint.
                let delta = std::array::from_fn(|i| a[i].clone().plus(&b[i], 1.));
                if dot(&u, &delta).value() == 0.
                    && cross(&u, &delta).value() * distance.signum() < 0.
                    && Expansion::norm2(&delta).plus(&limit, -1.).value() < 0.
                {
                    return Ok(true);
                }
            }
        }
        Ok(false)
    }

    // A probe can jump clear across a thin strip before reaching the
    // requested distance. An opposing boundary on the midpoint normal
    // at a distance in (0, 2d) is closer than d to the shifted midpoint.
    fn blocked(self, edges: &[Edge], distance: f64, budget: &mut usize) -> Result<bool, String> {
        let u = vector(self.start, self.end);
        let bulge = difference(self.start.bulge, 0.);
        // Twice the native midpoint is start + end - bulge * J(u).
        let sagitta = [u[1].product(&bulge), u[0].product(&bulge)];
        let from_mid = |v| {
            let a = vector(self.start, v);
            let b = vector(self.end, v);
            std::array::from_fn(|i| a[i].clone().plus(&b[i], 1.).plus(&sagitta[i], [-1., 1.][i]))
        };
        for other in edges {
            *budget = budget
                .checked_sub(1)
                .ok_or("Offset result exceeds distance check budget")?;
            let c = from_mid(other.start);
            let v = vector(other.start, other.end);
            let denominator = dot(&u, &v);
            if denominator.value() >= 0. {
                continue;
            }
            if self.start.bulge != 0. || other.start.bulge != 0. {
                // Test the actual opposing midpoint even after writeback
                // perturbs parallelism. For delta = twice the difference
                // of midpoints the squared-distance test reduces to
                // |u| |delta|虏 + 4 distance cross(u,delta) < 0.
                let b = difference(other.start.bulge, 0.);
                let delta = [
                    c[0].clone().plus(&v[0], 1.).plus(&v[1].product(&b), 1.),
                    c[1].clone().plus(&v[1], 1.).plus(&v[0].product(&b), -1.),
                ];
                let side = cross(&u, &delta);
                if side.value() * distance.signum() < 0. {
                    let limit = difference(4. * distance, 0.);
                    let squared = Expansion::norm2(&delta);
                    if cross(&u, &v).value() == 0.
                        && dot(&u, &delta).value() == 0.
                        && squared.clone().plus(&limit.product(&limit), -1.).value() <= 0.
                    {
                        return Ok(true);
                    }
                    if let Some((mut length, error)) = disks::bracket_radius(&Expansion::norm2(&u))
                    {
                        length.add(error);
                        if length
                            .product(&squared)
                            .plus(&limit.product(&side), 1.)
                            .value()
                            < 0.
                        {
                            return Ok(true);
                        }
                    }
                }
                if other.start.bulge != 0. {
                    if self.start.bulge == 0.
                        && [self.start, self.end, other.start, other.end]
                            .iter()
                            .all(|p| {
                                [p.x, p.y]
                                    .iter()
                                    .all(|x| (x * 2.0_f64.powi(124)).fract() == 0.)
                            })
                        && Self::crosses_arc(&u, &c, &v, other.start.bulge, distance)
                    {
                        return Ok(true);
                    }
                    continue;
                }
            }
            if dot(&u, &c).value() < 0. || dot(&u, &from_mid(other.end)).value() > 0. {
                continue;
            }
            // Solve m + t*J(u) = other.start + s*v with
            // c = 2*(other.start - m). Opposing directions give dot(u,v)<0.
            let numerator = cross(&v, &c);
            if numerator.value() * distance.signum() <= 0. {
                continue;
            }
            let limit = denominator.product(&difference(4. * distance, 0.));
            if numerator
                .product(&numerator)
                .product(&Expansion::norm2(&u))
                .plus(&limit.product(&limit), -1.)
                .value()
                < 0.
            {
                return Ok(true);
            }
        }
        Ok(false)
    }

    // The chord and the arc have parallel tangents at their midpoints.
    // Positive displacement points to the right of each oriented boundary,
    // including the clockwise boundaries around holes.
    fn midpoint(self, displacement: f64) -> Probe {
        let h = self.length * 0.5;
        let shift = h * self.start.bulge + displacement;
        Probe {
            anchor: self.start,
            dx: self.ux * h + self.uy * shift,
            dy: self.uy * h - self.ux * shift,
        }
    }

    fn distance(self, p: Probe) -> f64 {
        let px = (p.anchor.x - self.start.x) + p.dx;
        let py = (p.anchor.y - self.start.y) + p.dy;
        let x = px * self.ux + py * self.uy;
        let y = py * self.ux - px * self.uy;
        let b = self.start.bulge;
        if b == 0.0 && x >= 0.0 && x <= self.length {
            return y.abs();
        }
        if b != 0.0 {
            // Chord coordinates put the center at (h,k). The two cross
            // products distinguish the swept arc from the rest of its circle.
            let h = self.length * 0.5;
            let k = h * (1.0 - b * b) / (2.0 * b);
            let from_start = b.signum() * (k * x - h * y) >= 0.0;
            let to_end = b.signum() * (k * (self.length - x) - h * y) >= 0.0;
            let on_arc = if b.abs() <= 1.0 {
                from_start && to_end
            } else {
                from_start || to_end
            };
            if on_arc {
                // Rationalized radial residual stays useful on shallow arcs.
                return (x * (x - self.length) + y * (y - 2.0 * k)).abs()
                    / ((x - h).hypot(y - k) + h.hypot(k));
            }
        }
        let ex = (p.anchor.x - self.end.x) + p.dx;
        let ey = (p.anchor.y - self.end.y) + p.dy;
        px.hypot(py).min(ex.hypot(ey))
    }
}

// Median-split boxes prune distant edges. The sagitta safely pads each chord
// box even when the actual extremum is between its endpoints.
struct Index {
    min: [f64; 2],
    max: [f64; 2],
    // A lower bound on signed distances to supporting lines. Near-total
    // erosion of a convex ring puts all queries near its center, where
    // axis-aligned boxes alone can leave nearly all segments in range.
    normal_min: [f64; 2],
    normal_max: [f64; 2],
    intercept: f64,
    contents: Contents,
}

enum Contents {
    Leaf(Vec<Edge>),
    Pair(Box<Index>, Box<Index>),
}

impl Index {
    fn build(mut edges: Vec<Edge>) -> Self {
        let mut min = [f64::INFINITY; 2];
        let mut max = [f64::NEG_INFINITY; 2];
        let mut normal_min = [1.0_f64; 2];
        let mut normal_max = [-1.0_f64; 2];
        let mut intercept = f64::INFINITY;
        for edge in &edges {
            let a = edge.start;
            let b = edge.end;
            if a.bulge != 0.0 {
                intercept = f64::NEG_INFINITY;
            }
            intercept = intercept.min(a.x * edge.uy - a.y * edge.ux);
            for (i, n) in [(0, -edge.uy), (1, edge.ux)] {
                normal_min[i] = normal_min[i].min(n);
                normal_max[i] = normal_max[i].max(n);
            }
            let pad = a.bulge.abs() * edge.length * 0.5;
            for (i, x, y) in [(0, a.x, b.x), (1, a.y, b.y)] {
                min[i] = min[i].min((x.min(y) - pad).next_down());
                max[i] = max[i].max((x.max(y) + pad).next_up());
            }
        }
        let contents = if edges.len() <= 8 {
            Contents::Leaf(edges)
        } else {
            let center = |e: &Edge| {
                if max[0] - min[0] >= max[1] - min[1] {
                    e.start.x + e.end.x
                } else {
                    e.start.y + e.end.y
                }
            };
            let mid = edges.len() / 2;
            edges.select_nth_unstable_by(mid, |a, b| center(a).total_cmp(&center(b)));
            let right = edges.split_off(mid);
            Contents::Pair(Box::new(Self::build(edges)), Box::new(Self::build(right)))
        };
        Self {
            min,
            max,
            normal_min,
            normal_max,
            intercept,
            contents,
        }
    }

    fn search(&self, p: Probe, best: &mut f64, budget: &mut usize) -> Result<(), String> {
        let dx = ((p.anchor.x - self.max[0]) + p.dx)
            .max((self.min[0] - p.anchor.x) - p.dx)
            .max(0.0);
        let dy = ((p.anchor.y - self.max[1]) + p.dy)
            .max((self.min[1] - p.anchor.y) - p.dy)
            .max(0.0);
        if dx * dx + dy * dy > (*best) * (*best) {
            return Ok(());
        }
        if self.intercept.is_finite() {
            let x = p.anchor.x + p.dx;
            let y = p.anchor.y + p.dy;
            let signed = self.intercept
                + (x * self.normal_min[0]).min(x * self.normal_max[0])
                + (y * self.normal_min[1]).min(y * self.normal_max[1]);
            // Overestimate loss in the products and sums for this pruning
            // bound. Only the actual curve distance decides acceptance.
            let margin = 64.0
                * f64::EPSILON
                * (self.min[0].abs()
                    + self.max[0].abs()
                    + self.min[1].abs()
                    + self.max[1].abs()
                    + p.anchor.x.abs()
                    + p.anchor.y.abs()
                    + p.dx.abs()
                    + p.dy.abs());
            if signed > *best + margin {
                return Ok(());
            }
        }
        match &self.contents {
            Contents::Leaf(edges) => {
                *budget = budget
                    .checked_sub(edges.len())
                    .ok_or("Offset result exceeds distance check budget")?;
                for &edge in edges {
                    let d = edge.distance(p);
                    if !d.is_finite() {
                        return Err("Non-finite offset result probe".into());
                    }
                    *best = best.min(d);
                }
            }
            Contents::Pair(left, right) => {
                left.search(p, best, budget)?;
                right.search(p, best, budget)?;
            }
        }
        Ok(())
    }

    fn closest(&self, p: Probe, limit: f64, budget: &mut usize) -> Result<f64, String> {
        let mut best = limit.next_up();
        self.search(p, &mut best, budget)?;
        Ok(best)
    }
}

fn verify(
    input: &[Polyline],
    output: &[(Polyline, bool, f64)],
    distance: f64,
    eps: f64,
) -> Result<(), String> {
    if output.len() > MAX_OUTPUT_LOOPS
        || output
            .iter()
            .map(|(p, _, _)| p.vertex_count())
            .sum::<usize>()
            > MAX_OUTPUT_VERTICES
    {
        return Err("Result exceeds the contour or vertex limit".into());
    }
    let input_edges = input
        .iter()
        .flat_map(|p| p.iter_segments())
        .map(Edge::new)
        .collect::<Result<Vec<_>, _>>()?;
    let output_edges = output
        .iter()
        .flat_map(|(p, _, _)| p.iter_segments())
        .map(Edge::new)
        .collect::<Result<Vec<_>, _>>()?;
    let source = Index::build(input_edges.clone());
    let mut budget = 4_000_000;
    let d = distance.abs();
    for edge in &output_edges {
        for p in [edge.vertex(), edge.midpoint(0.0)] {
            let nearest = source.closest(p, d + eps, &mut budget)?;
            if nearest < d - eps || nearest > d + eps {
                return Err("Offset result fails nearest boundary distance check".into());
            }
        }
    }
    // A source edge is not necessarily visible after erosion, merging or
    // hole collapse. Demand a boundary only if a probe farther along its
    // normal is still clear of *every* source edge by more than d. Then
    // this short normal segment must cross the output frontier.
    let result = Index::build(output_edges);
    // A little over one tolerance catches even narrow surviving strips.
    // Test for strictly positive clearance to exempt medial-axis collapse.
    let pad = eps * 1.125;
    for &edge in &input_edges {
        let beyond = edge.midpoint(distance + distance.signum() * pad);
        if d + pad <= d + eps || source.closest(beyond, d + pad, &mut budget)? <= d + eps {
            continue;
        }
        if result.closest(edge.midpoint(distance), pad + eps, &mut budget)? > pad + eps
            && !edge.blocked(&input_edges, distance, &mut budget)?
            && !super::offset_side::occluded(input, edge.start, edge.end, distance)
            && !super::offset_rect::occluded(input, edge.start, edge.end, distance)
            && !disks::occluded_contact(
                input,
                edge.start,
                edge.end,
                [beyond.dx, beyond.dy],
                distance,
            )
        {
            if edge.seam_on_normal(&input_edges, distance, &mut budget)? {
                // source.closest already put this probe farther than
                // d + eps from every boundary. Rounding its coordinates
                // by at most eps cannot change the parity.
                let (q, error) =
                    checked_translation(beyond.anchor.x, beyond.anchor.y, beyond.dx, beyond.dy);
                if error[0].hypot(error[1]) <= eps {
                    let mut inside = false;
                    for ring in input {
                        inside ^= arrangement_span::inside_with_level(q, ring, &mut 3)?;
                    }
                    if inside == (distance > 0.) {
                        continue;
                    }
                }
            }
            return Err("Offset result lost an exposed boundary".into());
        }
    }
    Ok(())
}

// Back-to-back round joins can acquire a second crossing within
// one ulp of their shared tip. Test the actual written coordinates,
// including the closing pair. Convex fillets can cross too, e.g. two
// adjacent quadrants with tan(pi/8) rounded up. In either direction
// only accept a tiny reduction if the exact event test certifies it.
pub(super) fn protect(ring: &mut Polyline, level: &mut u8) -> Result<f64, String> {
    let n = ring.vertex_count();
    if n < 3 {
        return Ok(0.);
    }
    let mut cost = 0.;
    for i in 0..n {
        let j = (i + 1) % n;
        let a = ring.at(i);
        let b = ring.at(j);
        // A straight return can cross the preceding quadrant too.
        if (a.bulge == 0. && b.bulge == 0.)
            || (a.bulge != 0. && b.bulge != 0. && a.bulge.signum() != b.bulge.signum())
        {
            continue;
        }
        let c = ring.at((j + 1) % n);
        let clean = |a, b: PlineVertex, level: &mut u8| {
            matches!(
                crate::arrangement_events::events_with_level(a, b, b, c, level),
                Ok(roots) if roots.as_slice() == [[b.x, b.y]]
            )
        };
        if clean(a, b, level) {
            continue;
        }
        if a.bulge.abs() > 1. || b.bulge.abs() > 1. {
            return Err("World writeback produced a self-intersection".into());
        }
        let shrink = 1. - 16. * f64::EPSILON;
        let mut left = a.bulge * shrink;
        let mut right = b.bulge * shrink;
        // A distant-grid chord can rotate by more than a few ulps.
        // Bound its tangent against the straight return in world space.
        if a.bulge == 0. || b.bulge == 0. {
            let (m, line, arc) = if a.bulge == 0. {
                (c, a, &mut right)
            } else {
                (a, c, &mut left)
            };
            let dx = m.x - b.x;
            let dy = m.y - b.y;
            let u = line.x - b.x;
            let v = line.y - b.y;
            let x = (dx * u + dy * v).abs();
            let y = (dx * v - dy * u).abs();
            let bound = shrink * y / (x + x.hypot(y));
            if bound > 0. && bound < arc.abs() {
                *arc = bound.copysign(*arc);
            }
        }
        ring.set(i, a.x, a.y, left);
        ring.set(j, b.x, b.y, right);
        cost += (a.x - b.x).hypot(a.y - b.y) * (a.bulge - left).abs()
            + (b.x - c.x).hypot(b.y - c.y) * (b.bulge - right).abs();
        if !clean(ring.at(i), ring.at(j), level) {
            return Err("World writeback produced a self-intersection".into());
        }
    }
    if cost > 0. && crate::arrangement::self_crossing(ring, level)? {
        return Err("World writeback produced a self-intersection".into());
    }
    Ok(cost)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn compute(input: &[Polyline], distance: f64, eps: f64) -> Result<Rings, String> {
        super::compute(input, distance, eps, &mut 2, [0., 0.])
    }

    fn ring(rows: &[[f64; 3]]) -> Polyline {
        let mut p = Polyline::new_closed();
        for &[x, y, b] in rows {
            p.add(x, y, b);
        }
        p
    }

    #[test]
    fn repeated_tapered_insets_use_the_written_finite_flank() {
        let solve = |contours, d: f64| {
            run_geometry(Request {
                operation: "offset".into(),
                contours,
                distance: Some(-d),
                tolerance: 1e-9,
            })
        };
        for (height, critical, arcs) in [
            (3., 4. - 2. * std::f64::consts::SQRT_2, 1),
            (4., 8. / (3. + 5_f64.sqrt()), 0),
        ] {
            // The first step leaves either a connected neck or two
            // separate bays whose circular flanks are already clipped.
            for first in [0.5, 1.025] {
                let input = vec![vec![
                    [-2., -height, 0.],
                    [2., -height, 0.],
                    [2., -2., 0.],
                    [0., -1., 0.],
                    [0., 1., 0.],
                    [2., 2., 0.],
                    [2., height, 0.],
                    [-2., height, 0.],
                ]];
                let split = solve(input, first).unwrap();
                assert_eq!(split.contours.len(), if first < 1. { 1 } else { 2 });
                let rows: Vec<_> = split.contours.into_iter().map(|p| p.vertices).collect();
                let again = |gap| solve(rows.clone(), critical - gap - first);
                let gap = 2f64.powi(-30);
                let alive = again(gap).unwrap();
                assert_eq!(alive.contours.len(), 2);
                for c in alive.contours {
                    assert!(!c.hole && c.area > 1e-18);
                    assert_eq!(c.vertices.len(), 3);
                    assert_eq!(c.vertices.iter().filter(|v| v[2] < 0.).count(), arcs);
                }
                assert_eq!(
                    again(gap / 4.).unwrap_err(),
                    "World writeback collapsed a boundary edge"
                );
                assert!(again(-gap).unwrap().contours.is_empty());
            }
        }
    }

    #[test]
    fn separate_frames_keep_winding_and_exclude_ancestors() {
        let small = vec![
            [-2., -2., -0.125],
            [2., -2., -0.125],
            [2., 2., -0.125],
            [-2., 2., -0.125],
        ];
        let far = vec![
            [100., 0., 0.],
            [106., 0., 0.],
            [106., 6., 0.],
            [100., 6., 0.],
        ];
        let run = |rows| {
            separated_insets(
                &Request {
                    operation: "offset".into(),
                    distance: Some(-0.25),
                    tolerance: 1e-9,
                    contours: vec![small.clone(), rows],
                },
                [64. + 2.0_f64.powi(-46), 0.],
            )
        };
        // With this dyadic origin both rings are exact. No fallback.
        assert!(run(far.clone()).is_none());
        let mut tiny = small;
        tiny[0][0] = (-2.0_f64).next_up();
        let evaluate = |rows| {
            separated_insets(
                &Request {
                    operation: "offset".into(),
                    distance: Some(-0.25),
                    tolerance: 1e-9,
                    contours: vec![tiny.clone(), rows],
                },
                [64., 0.],
            )
        };
        assert_eq!(evaluate(far.clone()).unwrap().unwrap().contours.len(), 2);
        let mut reversed = far;
        reversed.reverse();
        assert!(evaluate(reversed).unwrap().unwrap_err().contains("CCW"));
        assert!(evaluate(vec![
            [-5., -5., 0.],
            [5., -5., 0.],
            [5., 5., 0.],
            [-5., 5., 0.]
        ])
        .is_none());
        assert!(evaluate(vec![
            [3., -4., 0.],
            [9., -4., 0.],
            [9., 4., 0.],
            [3., 4., 1.]
        ])
        .is_none());
    }

    #[test]
    fn opposed_wall_and_reflex_join_require_an_exact_displacement_at_contact() {
        let check = |center: f64| {
            rounded_wall_contact(
                &ring(&[
                    [-center, -5., 0.],
                    [8., -5., -0.125],
                    [8., -1., 0.],
                    [2. - 2.0_f64.powi(-29) - center, -1., 0.],
                    [2. - 2.0_f64.powi(-29) - center, 1., 0.],
                    [8., 1., 0.],
                    [8., 5., 0.],
                    [-center, 5., 0.],
                ]),
                1.,
            )
        };
        assert!(check(2.0_f64.powi(24) + 1.5));
        assert!(!check(2.0_f64.powi(23) + 1.5));
    }

    #[test]
    fn near_semicircles_move_their_tips_and_keep_the_reflection_axis() {
        // Main face after an unequal pair meets each other and three walls.
        // Recompute from these rounded spans, not from the original disks.
        let h = 3_f64.next_down();
        let k = -0.999999990156617;
        let b = -0.4142135504408793;
        let x = 4.0371746350005693e-17;
        let y = 4.921691559819999e-8;
        let w = -2.999999926999517;
        let face = ring(&[
            [6., -h, 0.],
            [6., h, 0.],
            [w, h, b],
            [x, y, k],
            [5., 0., k],
            [x, -y, b],
            [w, -h, 0.],
        ]);
        let step = 2_f64.powi(-31);
        let (out, _) = pocket::inset(&face, step, 1e-9).unwrap();
        assert_eq!(out.at(4).x, 5. + step);
        assert_eq!(out.at(4).y, 0.);
        assert_eq!(out.at(3).y, -out.at(5).y);
        assert!((out.at(3).y - 5.039814560642571e-5).abs() < 1e-17);
        assert!((out.at(2).x + 2.9999252474697635).abs() < 1e-14);
        // The next two walls have already cut the chain when its seam
        // reaches the right wall. The rounded halves have different
        // centers, so these last two tips are strictly separated.
        let cut = compute(&[face], -0.5, 1e-9).unwrap();
        assert_eq!(cut.len(), 4);
        let mut tips: Vec<_> = cut
            .iter()
            .flat_map(|(p, _, _)| p.iter_vertexes())
            .filter(|v| v.x == 5.5 && v.y.abs() < 1e-9)
            .map(|v| v.y)
            .collect();
        tips.sort_by(f64::total_cmp);
        assert_eq!(tips.len(), 2);
        assert!(tips[0] < 0. && tips[1] > 0.);
    }

    fn square(x: f64, width: f64) -> Polyline {
        ring(&[
            [x, 0.0, 0.0],
            [x + width, 0.0, 0.0],
            [x + width, width, 0.0],
            [x, width, 0.0],
        ])
    }

    fn disk(x: f64, r: f64, direction: f64) -> Polyline {
        ring(&[[x - r, 0.0, direction], [x + r, 0.0, direction]])
    }

    #[test]
    fn meet_shifted_supports_after_losing_two_bevels() {
        let gap = 2_f64.powi(-23);
        let input = ring(&[
            [0., 0., 0.],
            [9_500_000., 0., 0.],
            [9_875_000., 125_000., 0.],
            [10_000_000., 500_000., 0.],
            [10_000_000., 2_000_000. - 2. * gap, 0.],
            [0., 2_000_000. + 3. * gap, 0.],
        ]);
        let result = compute(&[input], -1_000_000., 1e-7).unwrap();
        assert_eq!(result.len(), 1);
        let p = &result[0].0;
        assert_eq!(p.vertex_count(), 3);
        let x = p
            .iter_vertexes()
            .map(|v| v.x)
            .fold(f64::NEG_INFINITY, f64::max);
        assert!((x - 6_000_000.).abs() < 1e-7);
        assert!((stable_area(p) - 0.74505805969238).abs() < 1e-12);
    }

    #[test]
    fn inclined_strip_vanishes_only_at_full_width() {
        let cut = ring(&[
            [0., 0., 0.],
            [49152., 65536., 0.],
            [49104., 65572., 0.],
            [49079., 65572., 0.],
            [-64., 48., 0.],
        ]);
        assert!(!collapsed_strip(&cut, 40_f64.next_down()));
        assert!(collapsed_strip(&cut, 40.));
        assert!(collapsed_strip(&cut, 40_f64.next_up()));
        assert!(compute(&[cut], -40., 1e-7).unwrap().is_empty());
    }

    #[test]
    fn reflex_trim_charges_the_join_and_cannot_bridge_a_wall() {
        let eps = 1e-9;
        let d = 2_f64.powi(-15);
        let a = 2_f64.powi(-27);
        let b = 0.125;
        let l = 2_f64.powi(-7);
        let face = |h: f64, ceiling| {
            let x = 1. - b * b - 2. * b * h;
            let y = -2. * b - (1. - b * b) * h;
            ring(&[
                [-l, -l * (2. * a + h), -a],
                [0., 0., -b],
                [x, y, 0.],
                [x, ceiling, 0.],
                [-l, ceiling, 0.],
            ])
        };
        for k in [-34, -32, -22] {
            let h = 2_f64.powi(k);
            let (out, cost) = pocket::inset(&face(h, 1.), d, eps).unwrap();
            assert_eq!(out.vertex_count(), 5);
            assert!(cost > d * h && cost <= eps / 32.);
        }
        assert!(pocket::inset(&face(2_f64.powi(-21), 1.), d, eps).is_none());
        let gap = 2_f64.powi(-61);
        assert!(pocket::inset(&face(2_f64.powi(-22), 2. * d + gap), d, eps).is_none());
    }

    #[test]
    fn isolated_shallow_island_requires_a_shrinking_offset_and_keeps_its_arcs() {
        let w = 4e-9;
        let k = -1e-13;
        let mut face = vec![[-w, 0., k], [0., -w, k], [w, 0., k], [0., w, k]];
        for reverse in [false, true] {
            if reverse {
                face.reverse();
                for row in &mut face {
                    row[2] = -k;
                }
            }
            let run = |distance| {
                run_geometry(Request {
                    operation: "offset".into(),
                    contours: vec![face.clone()],
                    distance: Some(distance),
                    tolerance: 1e-9,
                })
            };
            for distance in [0., 5e-10] {
                assert!(run(distance)
                    .unwrap_err()
                    .contains("bulges smaller than 1e-8"));
            }
            let out = run(-5e-10).unwrap();
            assert_eq!(out.contours.len(), 1);
            let c = &out.contours[0];
            assert!(!c.hole);
            assert_eq!(c.vertices.len(), 4);
            assert!(c.vertices.iter().all(|v| v[2] < 0. && v[2] > k));
            let limit = 2. * (w - 2_f64.sqrt() * 5e-10).powi(2);
            assert!((c.area / limit - 1.).abs() < 1e-11);
        }
    }

    #[test]
    fn offset_preserves_the_small_island_between_four_trimmed_circles() {
        let s = 32768.;
        let h = 10. * s;
        let mut input = vec![vec![[-h, -h, 0.], [h, -h, 0.], [h, h, 0.], [-h, h, 0.]]];
        for [x, y] in [[0., -5.], [4., 3.], [0., 5.], [-4., 3.]] {
            input.push(vec![[x * s, (y - 1.) * s, -1.], [x * s, (y + 1.) * s, -1.]]);
        }
        let erode = |contours, d: f64| {
            run_geometry(Request {
                operation: "offset".into(),
                contours,
                distance: Some(-d),
                tolerance: 1e-9,
            })
            .unwrap()
            .contours
        };
        let first = erode(input, 3.125 * s);
        let second = erode(
            first.into_iter().map(|c| c.vertices).collect(),
            0.875 * s - 72. * 2_f64.powi(-36),
        );
        assert_eq!(second.len(), 3);
        assert!(second.iter().all(|c| !c.hole && c.area > 0.));
        let center = second
            .iter()
            .find(|c| c.vertices.iter().all(|v| v[0].hypot(v[1]) < 1e-8))
            .unwrap();
        assert_eq!(center.vertices.len(), 4);
        assert!(center.vertices.iter().all(|v| v[2] < 0.));
        // Finite offset circles fitted to the actual first-step endpoints.
        assert!(
            (center.area / 5.500328687078105e-18 - 1.).abs() < 1e-8,
            "{}",
            center.area
        );
    }

    #[test]
    fn shallow_arcs_are_only_consumed_when_the_whole_face_must_vanish() {
        let w = 2.0_f64.powi(-20);
        let k = -2.0_f64.powi(-29);
        let pocket = vec![[-w, 0., k], [0., -w, k], [w, 0., k], [0., w, k]];
        let run = |contours, distance| {
            run_geometry(Request {
                operation: "offset".into(),
                contours,
                distance: Some(distance),
                tolerance: 1e-9,
            })
        };
        assert!(run(vec![pocket.clone()], -2. * w)
            .unwrap()
            .contours
            .is_empty());
        for distance in [0., -w / 4., w * 2.] {
            assert!(run(vec![pocket.clone()], distance)
                .unwrap_err()
                .contains("bulges smaller than 1e-8"));
        }
        // Proving extinction cannot exempt an invalid source from validation.
        let other = vec![
            [0., -2. * w, 0.],
            [3. * w, -2. * w, 0.],
            [3. * w, 2. * w, 0.],
            [0., 2. * w, 0.],
        ];
        assert!(run(vec![pocket, other], -2. * w)
            .unwrap_err()
            .contains("touch"));
    }

    #[test]
    fn circular_holes_collapse_only_at_their_actual_inradius() {
        let eps = 1e-7;
        let input = [disk(0., 4., 1.), disk(-1.5, 1., -1.), disk(1.5, 1., -1.)];
        let tiny = 2.0_f64.powi(-26);
        assert!(compute(&input, 1. - tiny, eps)
            .unwrap_err()
            .contains("cannot preserve"));
        // Moving the shell would round, forcing generic clipping.
        let d = 1. - 1e-8;
        assert!(compute(&input, d, eps).is_err());
        let incomplete = vec![(disk(0., 4. + d, 1.), false, 0.)];
        assert!(check_survivors(&input, &incomplete, d).is_err());
        assert!(check_survivors(&input, &incomplete, 1.).is_ok());
        for gap in [0., -tiny, 4. * tiny, 16. * tiny, 0.5] {
            let rings = compute(&input, 1. - gap, eps).unwrap();
            let holes: Vec<_> = rings.iter().filter(|(_, h, _)| *h).collect();
            assert_eq!(holes.len(), if gap > 0. { 2 } else { 0 });
            for (p, _, _) in holes {
                assert!((stable_area(p) / (PI * gap * gap) + 1.).abs() < 1e-13);
            }
        }
    }

    #[test]
    fn almost_tangent_islands_and_holes_use_the_same_lens() {
        let gap = 2.0_f64.powi(-23);
        let eps = 1e-7;
        for offset in [-gap, 0., gap] {
            let x = 2. + offset * 0.5;
            let islands = [disk(-x, 1., 1.), disk(x, 1., 1.)];
            let holes = [disk(0., 8., 1.), disk(-x, 1., -1.), disk(x, 1., -1.)];
            let mut level = 2;
            let a = super::compute(&islands, 1., eps, &mut level, [0., 0.]).unwrap();
            let b = compute(&holes, -1., eps).unwrap();
            let count = if offset < 0. { 1 } else { 2 };
            assert_eq!(a.len(), count);
            assert_eq!(b.len(), count + 1);
            assert_eq!(b.iter().filter(|(_, h, _)| *h).count(), count);
            let theta = (x.min(2.) / 2.).acos();
            let area = 8. * PI - 8. * (theta - theta.sin() * theta.cos());
            let total = |rings: &Rings| rings.iter().map(|(p, _, _)| stable_area(p)).sum::<f64>();
            assert!((total(&a) - area).abs() < 1e-13);
            assert!((total(&b) - (49. * PI - area)).abs() < 1e-13);
            if offset < 0. {
                assert_eq!(level, 4);
            }
        }
    }

    #[test]
    fn exact_annulus_erosion_and_crescent() {
        let eps = 1e-7;
        let shell = disk(0., 4., 1.);
        let hole = ring(&[[0., 1., -1.], [0., -1., -1.]]);
        assert!(compute(&[hole, shell.clone()], -1.5, eps)
            .unwrap()
            .is_empty());
        let shift = 2.0_f64.powi(-20);
        let rings = compute(&[shell, disk(shift, 1., -1.)], -1.5, eps).unwrap();
        assert_eq!(rings.len(), 1);
        assert!((stable_area(&rings[0].0) - 5. * shift).abs() < 1e-13);
    }

    #[test]
    fn tiny_expanded_islands_merge_without_retaining_a_seam() {
        let u = 2.0_f64.powi(-16);
        let distance = 0.25 * u;
        let eps = 1e-9;
        let input = [square(0.0, 2.0 * u), square(2.25 * u, 2.0 * u)];
        let output = compute(&input, distance, eps).unwrap();
        assert_eq!(output.len(), 1);
        // Two expanded squares overlap in a strip and two half lenses.
        let rounded_square = 4.0 * u * u + 8.0 * u * distance + PI * distance.powi(2);
        let overlap =
            2.0 * u * distance + distance.powi(2) * (2.0 * PI / 3.0 - 3.0_f64.sqrt() / 2.0);
        let area = stable_area(&output[0].0);
        assert!((area - (2.0 * rounded_square - overlap)).abs() < 1e-11 * u * u);
        // Each island alone has a correct offset. Their overlapping rings
        // incorrectly retain two internal walls when combined directly.
        let stale: Vec<_> = input
            .iter()
            .flat_map(|p| compute(std::slice::from_ref(p), distance, eps).unwrap())
            .collect();
        assert!(verify(&input, &stale, distance, eps)
            .unwrap_err()
            .contains("nearest"));
    }

    #[test]
    fn an_uncertifiable_grid_cannot_authorize_a_false_channel_contact() {
        for (exponent, delta) in [
            (179, 2.0_f64.powi(-179)),
            (220, 2.0_f64.powi(-220)),
            (1074, f64::from_bits(1)),
        ] {
            assert_eq!(circular_cut::fraction_bits(delta), exponent);
            let input = [ring(&[
                [-4.5, -8., 0.],
                [0., -8., -0.5],
                [0., 0., 0.],
                [-3., -delta, 0.],
                [-4.5, 0., 0.],
            ])];
            for d in [1.25_f64.next_down(), 1.25_f64.next_up()] {
                let err = compute(&input, -d, 1e-9).unwrap_err();
                assert!(
                    err.contains("precision of the circular offset supports"),
                    "{err}"
                );
            }
        }
    }

    #[test]
    fn distinct_reflex_runs_survive_a_split_and_an_independent_trim() {
        // Three consecutive upper joins share two finite flanks. The
        // lower join is clipped by the left wall. Only the main arc
        // and that wall determine the channel contact at d = 5/4.
        let input = ring(&[
            [-4.5, -4., 0.],
            [-3.21875, -3.9375, 0.],
            [0., -4., -0.5],
            [0., 4., 0.],
            [-2.75, 3.9375, 0.],
            [-2.9375, 3.9365234375, 0.],
            [-3.125, 3.9375, 0.],
            [-4.5, 4., 0.],
        ]);
        for d in [1.25_f64.next_down(), 1.25, 1.25_f64.next_up()] {
            let out = circular_cut::erode(&input, d, [0.; 2], 1e-9)
                .unwrap()
                .unwrap();
            verify(std::slice::from_ref(&input), &out, -d, 1e-9).unwrap();
            let mut arcs: Vec<_> = out
                .iter()
                .map(|(p, _, _)| p.iter_vertexes().filter(|v| v.bulge < 0.).count())
                .collect();
            arcs.sort_unstable();
            if d < 1.25 {
                assert_eq!(arcs, [5]);
            } else {
                assert_eq!(arcs, [2, 4]);
                // y虏 = (5+d)虏 - (7.5-d)虏.
                let tip = (25. * (d - 1.25)).sqrt();
                for (p, _, _) in &out {
                    assert!(p
                        .iter_vertexes()
                        .any(|v| v.x == d - 4.5 && v.y.abs() == tip));
                }
            }
        }
    }

    #[test]
    fn reread_fillets_are_cut_by_the_wall_on_their_actual_sweeps() {
        let input = ring(&[
            [-4.5, -4., 0.],
            [-3.21875, -3.9375, 0.],
            [0., -4., -0.5],
            [0., 4., 0.],
            [-3.375, 3.9375, 0.],
            [-4.5, 4., 0.],
        ]);
        let first = circular_cut::erode(&input, 0.625, [0.; 2], 1e-9)
            .unwrap()
            .unwrap();
        assert_eq!(first.len(), 1);
        let p = &first[0].0;
        assert_eq!(p.iter_vertexes().filter(|v| v.bulge < 0.).count(), 3);
        let out = circular_cut::erode(p, 0.625, [0.; 2], 1e-9)
            .unwrap()
            .unwrap();
        verify(std::slice::from_ref(p), &out, -0.625, 1e-9).unwrap();
        // The wall x=-3.25 removes the upper arc entirely. It enters
        // the lower fillet 1/32 to the left of its original center.
        let joins: Vec<_> = out
            .iter()
            .flat_map(|(p, _, _)| p.iter_vertexes())
            .filter(|v| v.bulge < 0. && v.bulge > -0.1)
            .collect();
        assert_eq!(joins.len(), 1);
        let end = joins[0];
        assert_eq!(end.x, -3.25);
        let y = -3.9375 + (1.25_f64.powi(2) - 0.03125_f64.powi(2)).sqrt();
        assert!((end.y - y).abs() < 2e-14);
    }

    #[test]
    fn a_remote_horizontal_support_can_outlive_the_intervening_chain() {
        let input = ring(&[
            [-4.5, -4., 0.],
            [0., -4., -0.5],
            [0., 4., 0.],
            [-3., 4., 0.],
            [-3.03125, 4.015625, 0.],
            [-3.0625, 4.01953125, 0.],
            [-4.5, 4.01953125, 0.],
        ]);
        // The horizontal length is 1.5 - d - sqrt(h*(2d-h)).
        // The last two samples straddle its irrational extinction depth.
        let h = 5. / 256.;
        for (d, n) in [
            (1.25, 5),
            (1.265625, 5),
            (1.2774697908620363, 5),
            (1.2774697908620365, 4),
            (1.28125, 4),
        ] {
            let rings = circular_cut::erode(&input, d, [0.; 2], 1e-9)
                .unwrap()
                .unwrap();
            assert_eq!(rings.len(), 2);
            let (p, _, _) = rings
                .iter()
                .find(|(p, _, _)| p.iter_vertexes().any(|v| v.y > 2.))
                .unwrap();
            assert_eq!(p.vertex_count(), n);
            let y = if n == 5 {
                4. + h - d
            } else {
                4. - (3. * d - 2.25).sqrt()
            };
            assert!(p
                .iter_vertexes()
                .any(|v| (v.x - (d - 4.5)).abs() < 2e-14 && (v.y - y).abs() < 2e-14));
        }
    }

    #[test]
    fn off_axis_endpoint_cannot_excuse_a_missing_face() {
        // The endpoint disk covers (0,25) but the farther probe
        // (0,25+1.125*eps) is in the surviving face. It is the only
        // clear midpoint probe in this subdivision.
        let eps = 2.0_f64.powi(-20);
        let h = 1. + eps / 32.;
        let input = [ring(&[
            [-26., 0., 0.],
            [26., 0., 0.],
            [26., 0.5, -1. / 256.],
            [7., h, 0.],
            [26., h, 0.],
            [26., 50.25, 0.],
            [0., 50.25, 0.],
            [-26., 50.25, 0.],
            [-26., 25., 0.],
        ])];
        let out = compute(&input, -25., eps).unwrap();
        assert_eq!(out.len(), 1);
        assert!((stable_area(&out[0].0) - 0.36238752025656).abs() < 1e-11);
        assert!(verify(&input, &[], -25., eps)
            .unwrap_err()
            .contains("lost an exposed boundary"));
    }

    #[test]
    fn normal_at_an_arc_seam_needs_strict_endpoint_coverage() {
        let wall =
            Edge::new((PlineVertex::new(-3., 0., 0.), PlineVertex::new(3., 0., 0.))).unwrap();
        let seam = Edge::new((
            PlineVertex::new(0., 2., -0.1),
            PlineVertex::new(-2., 3., 0.),
        ))
        .unwrap();
        for (d, expected) in [
            (1.0_f64.next_down(), false),
            (1., false),
            (1.0_f64.next_up(), true),
        ] {
            assert_eq!(wall.seam_on_normal(&[seam], -d, &mut 1).unwrap(), expected);
        }
        let off_axis = Edge::new((
            PlineVertex::new(7., 1. + 2.0_f64.powi(-25), -0.1),
            PlineVertex::new(6., 2., 0.),
        ))
        .unwrap();
        assert!(!wall.seam_on_normal(&[off_axis], -25., &mut 1).unwrap());
    }

    #[test]
    fn a_blocked_normal_must_cross_the_finite_arc_strictly_inside() {
        let u = [difference(0., 0.), difference(-2., 0.)];
        let v = [difference(0., 0.), difference(2., 0.)];
        // The left-facing arc runs from (1,-1) to (1,1), with
        // leftmost x = 1/2. A contact at 2d is insufficient.
        let c = [difference(2., 0.), difference(-2., 0.)];
        assert!(!Edge::crosses_arc(&u, &c, &v, -0.5, -0.25));
        assert!(Edge::crosses_arc(&u, &c, &v, -0.5, -0.25_f64.next_up()));
        // The other circle intersects the normal at 1/4, but its
        // right-facing finite arc lies entirely beyond x = 2.
        let c = [difference(4.5, 0.), difference(-2., 0.)];
        assert!(!Edge::crosses_arc(&u, &c, &v, 0.5, -0.25));
    }

    #[test]
    fn a_subdivided_wall_survives_the_chord_then_the_arc() {
        let mut rows = [
            [-1., 0., -0.5],
            [1., 0., 0.],
            [4., 4., 0.],
            [8.5, 10., 0.],
            [-1., 10., 0.],
        ];
        for _ in 0..rows.len() {
            let p = ring(&rows);
            let cut = |d| {
                circular_cut::erode(&p, d, [0.; 2], 1e-9)
                    .unwrap_or_else(|| panic!("cut declined at {d}"))
                    .unwrap()
            };
            let clipped = cut(1.5);
            assert_eq!(clipped.len(), 1);
            assert_eq!(clipped[0].0.vertex_count(), 4);
            assert_eq!(
                clipped[0]
                    .0
                    .iter_vertexes()
                    .filter(|v| v.bulge < 0.)
                    .count(),
                1
            );
            // Once the disk clears the tip, the remaining supports
            // form a right triangle of width 9.5 - 3d and slope 4/3.
            for d in [1.75, 3., 3.15] {
                let out = cut(d);
                assert_eq!(out.len(), 1);
                let q = &out[0].0;
                assert_eq!(q.vertex_count(), 3);
                assert!(q.iter_vertexes().all(|v| v.bulge == 0.));
                assert!((stable_area(q) - (9.5 - 3. * d).powi(2) / 1.5).abs() < 1e-13);
                verify(std::slice::from_ref(&p), &out, -d, 1e-9).unwrap();
            }
            assert!(cut(3.2).is_empty());
            rows.rotate_left(1);
        }
    }

    #[test]
    fn an_exterior_disk_touch_at_a_corner_leaves_the_whole_triangle() {
        let input = [ring(&[
            [0., -1., -1.],
            [0., 1., 0.],
            [-8., 7., 0.],
            [-12., 7., 0.],
            [-12., -10., 0.],
        ])];
        let out = compute(&input, -3.5, 1e-9).unwrap();
        assert_eq!(out.len(), 1);
        let q = &out[0].0;
        assert_eq!(q.vertex_count(), 3);
        assert!(q.iter_vertexes().all(|v| v.bulge == 0.));
        assert_eq!(stable_area(q), 12.);
    }

    #[test]
    fn a_split_base_preserves_both_caps_across_the_input_seam() {
        let u = 9. * 2.0_f64.powi(-33);
        let m = 14. * 2.0_f64.powi(20);
        let mut rows = [
            [-m, -2. * u, 0.],
            [0., -2. * u, 0.],
            [m, -2. * u, 0.],
            [20. * u, 0., 1.],
            [0., 0., 1.],
            [-20. * u, 0., 0.],
        ];
        for _ in 0..rows.len() {
            let input = [ring(&rows)];
            let mut out = compute(&input, -5. * u, 1e-9).unwrap();
            assert_eq!(out.len(), 2);
            out.sort_by(|a, b| a.0.at(0).x.total_cmp(&b.0.at(0).x));
            for ((cap, hole, _), cx) in out.into_iter().zip([-10., 10.]) {
                assert!(!hole);
                assert_eq!(cap.vertex_count(), 2);
                let a = cap.at(0);
                let b = cap.at(1);
                assert_eq!([a.x / u, a.y / u, a.bulge], [cx + 4., 3., 0.5]);
                assert_eq!([b.x / u, b.y / u, b.bulge], [cx - 4., 3., 0.]);
            }
            assert!(compute(&input, -6. * u, 1e-9).unwrap().is_empty());
            rows.rotate_left(1);
        }
        rows[1][1] -= u;
        assert!(caps::erode(&ring(&rows), 5. * u).is_none());
    }

    #[test]
    fn an_extinct_arc_can_have_a_clear_probe_beyond_the_opposite_line() {
        let d = 2.0_f64.powi(-14);
        let rows = [
            [0., 0., d],
            [2.0_f64.powi(-20), 0., 1.],
            [1. + 2.0_f64.powi(-30), 0., 0.],
            [2. - 2.0_f64.powi(-29), 2. * d, 0.],
        ];
        let result = compute(&[ring(&rows)], -d, 1e-9).unwrap();
        assert_eq!(result.len(), 1);
        assert!((stable_area(&result[0].0) - 0.39257195176561555).abs() < 1e-14);
    }

    #[test]
    fn a_normal_probe_may_cross_a_thin_cap_but_cannot_excuse_a_missing_island() {
        let input = [ring(&[[1., 0., 0.5], [-1., 0., 0.]])];
        assert!(verify(&input, &[], -0.25, 1e-7).is_ok());
        let edges: Vec<_> = input[0]
            .iter_segments()
            .map(|s| Edge::new(s).unwrap())
            .collect();
        for edge in &edges {
            assert!(edge.blocked(&edges, -0.25, &mut 10).unwrap());
            assert!(!edge
                .blocked(&edges, -0.25_f64.next_down(), &mut 10)
                .unwrap());
        }
        assert!(verify(&input, &[], -0.2, 1e-7)
            .unwrap_err()
            .contains("lost"));
    }

    #[test]
    fn rotated_strip_survives_an_erosion_almost_half_its_width() {
        let d = 2.0_f64.powi(-12);
        let gap = 2.0_f64.powi(-22);
        let length = 3.0 * d;
        let width = 2.0 * d + gap;
        let (x, y) = (length * 0.6, length * 0.8);
        let (dx, dy) = (-width * 0.8, width * 0.6);
        let input = [ring(&[
            [0.0, 0.0, 0.0],
            [x, y, 0.0],
            [x + dx, y + dy, 0.0],
            [dx, dy, 0.0],
        ])];
        let output = compute(&input, -d, 1e-7).unwrap();
        assert_eq!(output.len(), 1);
        assert!((stable_area(&output[0].0) / (d * gap) - 1.0).abs() < 1e-10);
        assert!(verify(&input, &[], -d, 1e-7).unwrap_err().contains("lost"));
    }

    #[test]
    fn missing_island_and_missing_hole_have_exposed_normal_witnesses() {
        let input = [
            disk(0.0, 4.0, 1.0),
            disk(0.0, 2.0, -1.0),
            disk(10.0, 1.0, 1.0),
        ];
        let output = compute(&input, 0.25, 1e-7).unwrap();
        assert_eq!(output.len(), 3);
        for i in 0..3 {
            let mut missing = output.clone();
            missing.remove(i);
            assert!(verify(&input, &missing, 0.25, 1e-7)
                .unwrap_err()
                .contains("lost"));
        }
        // The concentric hole legitimately disappears at its inradius.
        let filled = compute(&input[..2], 2.0, 1e-7).unwrap();
        assert_eq!(filled.len(), 1);
        // The entire annulus can disappear under erosion as well.
        assert!(compute(&input[..2], -1.5, 1e-7).unwrap().is_empty());
    }

    #[test]
    fn probes_check_curvature_between_correct_endpoints() {
        let input = [disk(0.0, 2.0, 1.0)];
        let malformed = ring(&[[-3., 0., 0.5], [3., 0., 1.]]);
        let error = verify(&input, &[(malformed, false, 0.0)], 1., 1e-7).unwrap_err();
        assert!(error.contains("nearest"));
        for b in [-1., -1e-8, 1e-8, 1.] {
            let edge =
                Edge::new((PlineVertex::new(-1., 0., b), PlineVertex::new(1., 0., 0.))).unwrap();
            assert!(edge.distance(edge.midpoint(0.0)) < 1e-15);
            assert!((edge.distance(edge.midpoint(0.125)) - 0.125).abs() < 1e-15);
        }
    }

    #[test]
    fn binary_normalization_is_lossless_and_bounded() {
        let eps = 1e-7;
        let original = square(0.125, 2.0_f64.powi(-14));
        let factor = scale_for(std::slice::from_ref(&original), 0.25, eps);
        assert!(factor > 1.0 && factor * eps <= 1e-3);
        assert_eq!((eps * factor) / factor, eps);
        let mut restored = original.clone();
        rescale(&mut restored, factor).unwrap();
        rescale(&mut restored, 1.0 / factor).unwrap();
        for (a, b) in original.iter_vertexes().zip(restored.iter_vertexes()) {
            assert_eq!((a.x, a.y, a.bulge), (b.x, b.y, b.bulge));
        }
        assert_eq!(scale_for(&[square(9e8, 1.0)], 1e-6, eps), 1.0);
    }

    #[test]
    fn support_pruning_preserves_distances_near_complete_erosion() {
        let count = 4096;
        let mut polyline = Polyline::new_closed();
        for i in 0..count {
            let a = 2.0 * PI * i as f64 / count as f64;
            polyline.add(a.cos() * 1e6, a.sin() * 1e6, 0.);
        }
        let edges = polyline
            .iter_segments()
            .map(Edge::new)
            .collect::<Result<Vec<_>, _>>()
            .unwrap();
        let index = Index::build(edges.clone());
        let mut remaining = 4_000_000usize;
        for (i, &edge) in edges.iter().enumerate() {
            let p = edge.midpoint(-999_990.);
            let distance = index.closest(p, 1e6, &mut remaining).unwrap();
            if i % 127 == 0 {
                let brute = edges
                    .iter()
                    .map(|other| other.distance(p))
                    .fold(f64::INFINITY, f64::min);
                assert_eq!(distance, brute);
            }
            assert!((distance - 999_990.).abs() <= 1e-7);
        }
    }
}
