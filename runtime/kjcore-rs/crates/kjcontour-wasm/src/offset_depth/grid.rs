//! Directed world lattice construction for near-critical rectangular offsets.
use super::{exact_product, exact_sum, PlineSource, PlineSourceMut, Polyline, Rings};
use crate::stable_area;
#[path = "oblique.rs"]
mod oblique;
mod slide;

// For a primitive lattice normal (a,b), all points at the smallest
// inward projection satisfy a*i + b*j = -1. A Bezout pair gives one
// solution. Adding multiples of (-b,a) moves only along the tangent.
// This avoids scanning an arbitrary square in world-coordinate ULPs.
fn lattice_pair(
    u: f64,
    v: f64,
    h: f64,
    step: f64,
    eps: f64,
    pad: f64,
) -> Option<(f64, [[f64; 3]; 2])> {
    let (mut d, mut r) = (u.abs(), v.abs());
    while r != 0. {
        (d, r) = (r, d % r);
    }
    if d == 0. || u.abs().max(v.abs()) > d * 1_048_576. {
        return None;
    }
    let (a, b) = ((u / d) as i64, (v / d) as i64);
    if exact_product(a as f64, d)? != u || exact_product(b as f64, d)? != v {
        return None;
    }
    let (mut l, mut m) = (a, b);
    let (mut p, mut q, mut s, mut t) = (1, 0, 0, 1);
    while m != 0 {
        let k = l / m;
        (l, m) = (m, l % m);
        (p, q) = (q, p - k * q);
        (s, t) = (t, s - k * t);
    }
    if l.abs() != 1 {
        return None;
    }
    let (i, j) = (-l * p, -l * s);
    let stride = (a * a + b * b) as f64;
    let unit = exact_product(d, step)?;
    let offset = (a * j - b * i) as f64;
    // A coordinate ULP can exceed the tolerance while its projection
    // on an oblique support is much smaller. Allow a longer tangential
    // search only in this case. The support and area checks below still
    // apply to the entire constructed fillet.
    let limit = if step >= eps {
        (128. * eps).min((0.1 * eps * h).sqrt())
    } else {
        12. * eps
    };
    // A projection can be too close to the pad or have no admissible
    // tangential shift on one side. Try successive parallel lattice
    // lines, checking the actual dot product after construction.
    for n in 1..=128 {
        let dot = exact_product(unit, n as f64)?;
        let normal = dot / h;
        if normal >= eps {
            break;
        }
        if normal <= pad {
            continue;
        }
        let endpoint = |dir: f64| {
            let first = ((3. * eps * h / unit - dir * offset * n as f64) / stride).ceil();
            for k in [dir * first, dir * (first + 1.)] {
                let x = exact_product(
                    step,
                    exact_sum((i * n) as f64, -exact_product(k, b as f64)?)?,
                )?;
                let y = exact_product(
                    step,
                    exact_sum((j * n) as f64, exact_product(k, a as f64)?)?,
                )?;
                if exact_sum(exact_product(u, x)?, exact_product(v, y)?)? != -dot {
                    return None;
                }
                let tangent = dir * exact_sum(exact_product(u, y)?, -exact_product(v, x)?)? / h;
                if (3. * eps..=limit).contains(&tangent) {
                    return Some([x, y, tangent]);
                }
            }
            None
        };
        if let (Some(left), Some(right)) = (endpoint(-1.), endpoint(1.)) {
            return Some((normal, [left, right]));
        }
    }
    None
}

// For endpoints (a,s) and (t,a) in the two outward normal
// coordinates, the centre must be strictly below both endpoints.
// Then the tangent turns are convex and the arc stays behind
// the two separated supports. C.n+R is the support on the arc.
// Between joins the endpoint projections are concave, hence
// their minima occur at wedge boundaries.
fn support_cost(a: f64, s: f64, t: f64, k: f64, distance: f64, pad: f64) -> Option<f64> {
    let b = (1. - k * k) / (4. * k);
    let cx = (a + t) * 0.5 - b * (a - s);
    let cy = (a + s) * 0.5 - b * (a - t);
    if !(cx > pad && cy > pad && t - cx > pad && s - cy > pad) {
        return None;
    }
    let r = (a - cx).hypot(s - cy);
    let upper = cx.hypot(cy) + r;
    let lower = a.min(cx.min(cy) + r);
    Some(((upper - distance).abs().max((lower - distance).abs()) + pad).next_up())
}

// When an exact local rectangle strip vanishes on the world-coordinate
// lattice, keep the sharp box at the limiting grid points. Move every
// straight side of each rounded box strictly inside its limiting support.
// Fillet endpoints may slide tangentially, while the common bulge targets
// ring area subject to the boundary displacement budget. The complete boundary displacement is bounded by support values.
pub(super) fn grid_fillets(
    input: &[Polyline],
    mut rings: Rings,
    origin: [f64; 2],
    distance: f64,
    eps: f64,
    u: f64,
    v: f64,
) -> Option<Rings> {
    let h = distance.abs().next_up();
    let mut step = 0_f64;
    for (p, _, _) in &rings {
        for a in p.iter_vertexes() {
            for x in [exact_sum(a.x, origin[0])?, exact_sum(a.y, origin[1])?] {
                step = step.max(x.abs().next_up() - x.abs());
            }
        }
    }
    let pad = 4096. * f64::EPSILON * h;
    if !(step > pad && eps <= h * 1e-5) {
        return None;
    }
    if step < eps && (u == 0. || v == 0.) && h > eps {
        if let Some(grid) = grid_transitions(input, &rings, origin, distance, eps, step) {
            return Some(grid);
        }
    }
    if let Some(out) = oblique::fit(input, &rings, origin, distance, eps, step) {
        return Some(out);
    }
    let (m, [left, right]) = lattice_pair(u, v, h, step, eps, pad)?;
    let a = h - m;
    let base = rings.clone();
    for (src, (ring, hole, cost)) in input.iter().zip(&mut rings) {
        if ring.vertex_count() == 4 {
            *cost = 2. * (h - distance.abs());
        } else {
            let target = stable_area(ring).abs();
            let [s, t] = if *hole { [left, right] } else { [right, left] };
            for i in 0..8 {
                let p = ring.at(i);
                let c = src.at(i / 2);
                let n = (exact_sum(p.x, -c.x)?, exact_sum(p.y, -c.y)?);
                let [x, y, _] = if i % 2 == 0 { s } else { t };
                let (dx, dy) = if n == (u, v) {
                    (x, y)
                } else if n == (-u, -v) {
                    (-x, -y)
                } else if n == (-v, u) {
                    (-y, x)
                } else if n == (v, -u) {
                    (y, -x)
                } else {
                    return None;
                };
                ring.set(i, exact_sum(p.x, dx)?, exact_sum(p.y, dy)?, p.bulge);
            }
            let mut lo = 0.4;
            let mut hi = 0.41421356237309503;
            let mut chosen = 0.;
            let mut err = f64::INFINITY;
            for _ in 0..52 {
                let k = (lo + hi) * 0.5;
                if k == lo || k == hi {
                    break;
                }
                for i in (0..8).step_by(2) {
                    let p = ring.at(i);
                    ring.set(i, p.x, p.y, if *hole { -k } else { k });
                }
                let diff = stable_area(ring).abs() - target;
                if diff.abs() < err {
                    chosen = k;
                    err = diff.abs();
                }
                if diff < 0. {
                    lo = k;
                } else {
                    hi = k;
                }
            }
            // The ideal area target can lie beyond a quarter
            // turn. In that case use the upper limit as the starting
            // point for the constrained fit. Never emit an unchecked arc.
            if !err.is_finite() || chosen == 0. {
                return None;
            }
            let cost_at = |k| support_cost(a, s[2], t[2], k, distance.abs(), pad);
            // A long side may lose more area than a single circular
            // corner can restore within the distance budget. Constrain
            // the fit by the geometric budget before emitting any arc.
            if cost_at(chosen).is_none_or(|e| e > eps) {
                let center = 0.25 * eps;
                let b = ((a + t[2]) * 0.5 - center) / (a - s[2]);
                let mut low = 1. / ((4. * b * b + 1.).sqrt() + 2. * b);
                if low >= chosen || cost_at(low)? > eps {
                    return None;
                }
                let mut high = chosen;
                for _ in 0..48 {
                    let mid = (low + high) * 0.5;
                    if cost_at(mid).is_some_and(|e| e <= eps) {
                        low = mid;
                    } else {
                        high = mid;
                    }
                }
                chosen = low;
            }
            *cost = cost_at(chosen)?;
            for i in (0..8).step_by(2) {
                let p = ring.at(i);
                ring.set(i, p.x, p.y, if *hole { -chosen } else { chosen });
            }
            // For convex sets within Hausdorff distance e the area
            // difference is at most P*e + pi*e² (parallel body formula).
            // Compare to the limiting box rounded at h, allowing for the
            // one-step change in radius and numerical area evaluation.
            let e = *cost + (h - distance.abs());
            let bound = (src.path_length() + 2. * std::f64::consts::PI * h) * e
                + std::f64::consts::PI * e * e
                + 64. * f64::EPSILON * target;
            // If the world lattice is coarser than the budget, require
            // area agreement within numerical integration error as well.
            let residual = (stable_area(ring).abs() - target).abs();
            if residual > bound || (step >= eps && residual > 64. * f64::EPSILON * target) {
                return None;
            }
        }
        if *cost > eps {
            return None;
        }
        for p in ring.iter_vertexes() {
            exact_sum(p.x, origin[0])?;
            exact_sum(p.y, origin[1])?;
        }
    }
    if !straight_runs(input, &rings, eps) {
        return None;
    }
    let area = |rows: &Rings| rows.iter().map(|r| stable_area(&r.0)).sum::<f64>();
    let target = area(&base);
    let diff = (area(&rings) - target).abs();
    if diff.is_finite() && diff > eps * h / 32. && step < eps {
        let mut adjusted = rings.clone();
        if slide::improve(&base, &mut adjusted, origin, [h, u, v], step, eps, pad).is_some() {
            let rate = input.iter().map(|p| p.path_length() + 8. * h).sum::<f64>();
            let residual = (area(&adjusted) - target).abs();
            if residual < diff && residual + rate * (h - distance.abs()) <= eps * h / 16. {
                return Some(adjusted);
            }
        }
    }
    Some(rings)
}

// Each original side maps to the last segment of a corner block.
// A tangential displacement must never collapse or reverse that segment.
fn straight_runs(input: &[Polyline], rings: &Rings, eps: f64) -> bool {
    input.iter().zip(rings).all(|(p, (r, _, _))| {
        let n = r.vertex_count() / 4;
        (0..4).all(|i| {
            let a = p.at(i);
            let b = p.at((i + 1) % 4);
            let c = r.at((i + 1) * n - 1);
            let d = r.at(((i + 1) % 4) * n);
            let axis = if (b.x - a.x).abs() > (b.y - a.y).abs() {
                (b.x - a.x, d.x - c.x)
            } else {
                (b.y - a.y, d.y - c.y)
            };
            c.bulge == 0. && axis.0.signum() * axis.1 > eps.next_up()
        })
    })
}
// Multi-arc endpoint transitions for nested axis-aligned boxes. Share
// area residuals between boundaries while retaining a full grid interval
// of separation on each approaching side.
fn grid_transitions(
    input: &[Polyline],
    base: &Rings,
    origin: [f64; 2],
    distance: f64,
    eps: f64,
    step: f64,
) -> Option<Rings> {
    let h = distance.abs().next_up();
    let pad = 4096. * f64::EPSILON * h;
    if step < pad * 4. || eps > 1e-6 * h {
        return None;
    }
    let mut order: Vec<_> = (0..input.len()).collect();
    let bounds = |p: &Polyline| {
        let mut lo = [f64::INFINITY; 2];
        let mut hi = [f64::NEG_INFINITY; 2];
        for a in p.iter_vertexes() {
            lo = [lo[0].min(a.x), lo[1].min(a.y)];
            hi = [hi[0].max(a.x), hi[1].max(a.y)];
        }
        (lo, hi)
    };
    let boxes: Vec<_> = input.iter().map(bounds).collect();
    order.sort_by(|&i, &j| boxes[i].0[0].total_cmp(&boxes[j].0[0]));
    for pair in order.windows(2) {
        let (x, y) = (boxes[pair[0]], boxes[pair[1]]);
        if !(0..2).all(|k| x.0[k] < y.0[k] && x.1[k] > y.1[k]) {
            return None;
        }
    }
    // Only unpaired surfaces can move further inward. Do not approach
    // a second collapse while compensating the total filled area.
    if boxes
        .iter()
        .any(|(lo, hi)| (0..2).any(|i| hi[i] - lo[i] <= 2. * h + 4. * eps))
    {
        return None;
    }
    let mut lost = 0.;
    let mut count = 0.;
    let mut free = None;
    let mut paired = 0.;
    let mut mass = 0.;
    let target: f64 = base.iter().map(|r| stable_area(&r.0)).sum();
    let mut shift = vec![0.; input.len()];
    for &i in &order {
        if base[i].0.vertex_count() == 8 {
            if i != order[0] {
                lost += step * input[i].path_length();
                shift[i] = step;
                mass += step;
            }
            count += 1.;
        } else if Some(&i) == order.last() {
            free = Some(i);
        } else {
            paired += 1.;
        }
    }
    if count == 0. || lost == 0. {
        return None;
    }
    // Search only supplies a seed. Check the integrated area and all
    // normal-direction bounds on the constructed geometry afterwards.
    let psi = 1. / 16.;
    let mut shrink = 0.;
    let mut taper = 0.;
    let arm = h - 8. * step;

    let uplift = loop {
        let correction = free.map_or(0., |i| {
            base[i].0.path_length() * shrink - 4. * shrink * shrink
        });
        let estimate = ((lost - correction - 4. * paired * arm * taper) / h
            + (8. / 3.) * psi * mass)
            / (count * (2. * std::f64::consts::PI - (8. / 3.) * psi));
        // Preserve the original fit when it works. After the free surface
        // reaches its limit we can trim paired corners. The last seed is
        // only a proposal; the final support test still uses eps.
        if estimate < eps * 0.90 || (taper == 4. * step && estimate < eps) {
            break estimate;
        }
        if free.is_some() && shrink < 4. * step && (shrink + step) * 1.415 + pad <= eps {
            shrink += step;
        } else if paired > 0. && taper < 4. * step {
            taper += step;
        } else {
            return None;
        }
        if taper * 1.415 + pad > eps {
            return None;
        }
    };
    if uplift < step {
        return None;
    }
    // A lattice point near the intended radial displacement supplies
    // each end of the central arc. The two short outer arcs are mirrors.
    let mut best = f64::INFINITY;
    let (mut x, mut y) = (0., 0.);
    for j in -128..=128 {
        let v = (((h + uplift) * psi.sin() / step).round() + j as f64) * step;
        let u = ((((h + uplift).powi(2) - v * v).sqrt() / step).round()) * step;
        let e = (u.hypot(v) - h - uplift).abs();
        if e < best {
            best = e;
            x = u;
            y = v;
        }
    }
    if !(x > y && y > 0.05 * h && y < 0.08 * h && best < 0.1 * step) {
        return None;
    }
    let mut rings = Vec::new();
    let mut sides = Vec::new();
    for (i, (p, hole, _)) in base.iter().enumerate() {
        let mut q = Polyline::new_closed();
        let (l, _) = boxes[i];
        if p.vertex_count() == 4 {
            let paired_ring = free != Some(i) && taper > 0.;
            let e = if free == Some(i) { shrink } else { taper };
            let (lo, hi) = bounds(p);
            for j in 0..2 {
                let reach = if paired_ring { arm } else { e };
                if exact_sum(hi[j], -lo[j])? <= (2. * reach + eps).next_up() {
                    return None;
                }
            }
            // The two arm endpoints stay on the original rectangle. Move the
            // corner inward along both axes. For arm > 2*e the turns are
            // convex and the removed area at each corner equals arm*e.
            // All old vertices move by at most sqrt(2)*e. Taking convex
            // hulls cannot increase the maximum support displacement.
            // For an approaching inner fillet, its source corner is at
            // least h inside both limiting sides. Within h/8 of tangency
            // the taper cuts less than step (e <= 4*step, arm ~ h).
            // Farther into the corner, radius <= h+eps leaves over
            // 0.007*h of clearance. The straight sides stay untrimmed.
            for j in 0..4 {
                let a = p.at(j);
                let trim = |k: usize| -> Option<(f64, f64)> {
                    let b = p.at(k % 4);
                    let forward = |x: f64, y: f64| {
                        if x == y {
                            Some(x)
                        } else {
                            exact_sum(x, arm.copysign(y - x))
                        }
                    };
                    Some((forward(a.x, b.x)?, forward(a.y, b.y)?))
                };
                if paired_ring {
                    if arm <= (2. * e + eps).next_up() {
                        return None;
                    }
                    let (x, y) = trim(j + 3)?;
                    q.add(x, y, 0.);
                }
                q.add(
                    exact_sum(a.x, if a.x == lo[0] { e } else { -e })?,
                    exact_sum(a.y, if a.y == lo[1] { e } else { -e })?,
                    0.,
                );
                if paired_ring {
                    let (x, y) = trim(j + 1)?;
                    q.add(x, y, 0.);
                }
            }
            if stable_area(&q).abs() >= stable_area(p).abs() && e > 0. {
                return None;
            }
            rings.push((q, *hole, 1.415 * e + pad));
            continue;
        }
        let a = exact_sum(h, -shift[i])?;
        let t = ((2. * (uplift + shift[i]) / psi + 12. * step) / step).ceil() * step;
        if t >= y * 0.05 {
            return None;
        }
        let (nx, ny) = (x + 4. * step * y / h, y - 4. * step * x / h);
        let (dx, dy) = (x - a, y - t);
        let length = dx.hypot(dy);
        let sine = (nx * dx + ny * dy) / (nx.hypot(ny) * length);
        let k = sine / (1. + (1. - sine * sine).sqrt());
        if !(k > 0.01 && k < 0.03) {
            return None;
        }
        sides.push((a, t, k));
        let sign = if *hole { -1. } else { 1. };
        for j in 0..4 {
            let c = input[i].at(j);
            let ex = if c.x == l[0] { -1. } else { 1. };
            let ey = if c.y == l[1] { -1. } else { 1. };
            for (mut u, mut v, b) in [(a, t, k), (x, y, 0.38), (y, x, k), (t, a, 0.)] {
                if ex * ey != sign {
                    std::mem::swap(&mut u, &mut v);
                }
                q.add(exact_sum(c.x, u * ex)?, exact_sum(c.y, v * ey)?, b * sign);
            }
        }
        rings.push((q, *hole, 0.));
    }
    let set = |rows: &mut Rings, k: f64| {
        for (p, hole, _) in rows {
            if p.vertex_count() == 16 {
                for i in (1..16).step_by(4) {
                    let a = p.at(i);
                    p.set(i, a.x, a.y, if *hole { -k } else { k });
                }
            }
        }
    };
    let mut lo = 0.3;
    let mut hi = 0.41;
    let mut err = f64::INFINITY;
    let mut b = 0.;
    for _ in 0..50 {
        let k = (lo + hi) * 0.5;
        set(&mut rings, k);
        let diff = rings.iter().map(|r| stable_area(&r.0)).sum::<f64>() - target;
        if diff.abs() < err {
            err = diff.abs();
            b = k;
        }
        if diff * distance.signum() < 0. {
            lo = k;
        } else {
            hi = k;
        }
    }
    let numerical = 128. * f64::EPSILON * base.iter().map(|r| stable_area(&r.0).abs()).sum::<f64>();
    if taper > 0. {
        // The target uses the limiting distance h, one ULP above the
        // request. Account for this difference in every parallel body.
        let rate = input.iter().map(|p| p.path_length() + 8. * h).sum::<f64>();
        let residual = err + numerical + rate * (h - distance.abs());
        if !residual.is_finite() || residual > eps * h / 8. {
            return None;
        }
    }
    if err > numerical {
        return None;
    }
    set(&mut rings, b);
    let center = (x + y) * 0.5 - (x - y) * (1. - b * b) / (4. * b);
    // On the central arc the support is R + center*(cos theta + sin theta).
    // Its normal must stay strictly inside the positive quadrant.
    if !(x - center > pad && y - center > pad) {
        return None;
    }
    let radius = (x - center).hypot(y - center);
    let mut cost = (center + radius - distance.abs())
        .abs()
        .max((center * std::f64::consts::SQRT_2 + radius - distance.abs()).abs())
        .max((x.hypot(y) - distance.abs()).abs());
    // The short arc from (a,t) to (x,y) has centre (cx,cy). Require
    // increasing normal angle across both joins. Its support C.n+R
    // is increasing because C lies beyond the terminal normal. Between
    // joins a fixed endpoint supplies the support. Its maximum is bounded
    // by the endpoint norm and its minimum occurs at a wedge boundary.
    for (a, t, k) in sides {
        let ratio = (1. - k * k) / (4. * k);
        let cx = (a + x) * 0.5 - ratio * (y - t);
        let cy = (t + y) * 0.5 + ratio * (x - a);
        if !(cx > pad
            && cy > pad
            && t - cy > pad
            && a - cx > pad
            && x - cx > pad
            && y - cy > pad
            && cy * x - cx * y > pad * h
            && (x - cx) * (y - center) - (y - cy) * (x - center) > pad * h)
        {
            return None;
        }
        cost = cost
            .max((a - distance.abs()).abs())
            .max((a.hypot(t) - distance.abs()).abs());
    }
    for (p, _, used) in &mut rings {
        if p.vertex_count() == 16 {
            *used = (cost + pad).next_up();
        }
        if *used > eps {
            return None;
        }
        for a in p.iter_vertexes() {
            exact_sum(a.x, origin[0])?;
            exact_sum(a.y, origin[1])?;
        }
    }
    if !straight_runs(input, &rings, eps) {
        return None;
    }
    Some(rings)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn coarse_lattice_needs_an_oblique_projection() {
        let step = 2_f64.powi(-23);
        let eps = 1e-7;
        assert!(step > eps);
        assert!(lattice_pair(5., 0., 5., step, eps, 1e-10).is_none());
        for (u, v, h) in [(33., 56., 65.), (16., 63., 65.), (8., -15., 17.)] {
            let (m, pair) = lattice_pair(u, v, h, step, eps, 1e-10).unwrap();
            assert!(0. < m && m < eps);
            for [x, y, _] in pair {
                assert_eq!(-(u * x + v * y) / h, m);
                assert_eq!(x % step, 0.);
                assert_eq!(y % step, 0.);
            }
        }
    }

    #[test]
    fn lattice_witnesses_are_exact_on_both_sides() {
        let step = 2_f64.powi(-28);
        for (u, v) in [(7., 24.), (-24., 7.), (-7., -24.), (24., -7.)] {
            let (m, pair) = lattice_pair(u, v, 25., step, 1e-7, 1e-10).unwrap();
            assert_eq!(m, step / 25.);
            for (i, [x, y, t]) in pair.into_iter().enumerate() {
                assert_eq!(u * x + v * y, -step);
                assert_eq!((u * y - v * x) / 25., if i == 0 { -t } else { t });
                assert!((3e-7..=1.2e-6).contains(&t));
            }
        }
        let (m, _) = lattice_pair(7., 24., 25., step, 1e-7, 1e-9).unwrap();
        assert!(m > 1e-9);
        assert!(lattice_pair(7., 24., 25., step, 1e-7, 1e-7).is_none());
        let (m, _) = lattice_pair(33., 56., 65., 2_f64.powi(-26), 1e-7, 6e-11).unwrap();
        assert!(m > 2_f64.powi(-26) / 65.);
    }
}
