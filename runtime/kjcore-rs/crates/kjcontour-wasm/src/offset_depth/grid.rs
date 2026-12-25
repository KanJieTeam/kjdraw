//! Directed world lattice construction for near-critical rectangular offsets.
use super::{exact_product, exact_sum, PlineSource, PlineSourceMut, Polyline, Rings};
use crate::stable_area;

// When an exact local rectangle strip vanishes on the world-coordinate
// lattice, keep the sharp box at the limiting grid points. Move every
// straight side of each rounded box strictly inside its limiting support.
// Fillet endpoints may slide tangentially, while the common bulge preserves
// ring area. The complete boundary displacement is bounded by support values.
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
    if !(step > pad && step < eps && eps <= h * 1e-5) {
        return None;
    }
    if (u == 0. || v == 0.) && h > eps {
        if let Some(grid) = grid_transitions(input, &rings, origin, distance, eps, step) {
            return Some(grid);
        }
    }
    // An integer step tangent to U=(u,v) rotates to one tangent to
    // V=(-v,u). Choose the same strictly negative normal displacement on
    // both sides of each arc. All grid dot products are exact here.
    let mut options: std::collections::BTreeMap<u64, [Option<[f64; 3]>; 2]> =
        std::collections::BTreeMap::new();
    let radius = ((10. * eps / step).ceil() as i32).min(80);
    for i in -radius..=radius {
        for j in -radius..=radius {
            let (x, y) = (step * i as f64, step * j as f64);
            let dot = exact_sum(exact_product(u, x)?, exact_product(v, y)?)?;
            let normal = -dot / h;
            if !(normal > pad && normal < eps) {
                continue;
            }
            let t = exact_sum(exact_product(u, y)?, -exact_product(v, x)?)? / h;
            if t.abs() < 3. * eps || t.abs() > 12. * eps {
                continue;
            }
            let pair = options.entry((-dot).to_bits()).or_default();
            let best = &mut pair[usize::from(t > 0.)];
            if best.is_none_or(|b| t.abs() < b[2]) {
                *best = Some([x, y, t.abs()]);
            }
        }
    }
    let (m, [left, right]) = options
        .into_iter()
        .find_map(|(dot, [a, b])| Some((f64::from_bits(dot) / h, [a?, b?])))?;
    let a = h - m;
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
            if err > 64. * f64::EPSILON * target || chosen == 0. {
                return None;
            }
            for i in (0..8).step_by(2) {
                let p = ring.at(i);
                ring.set(i, p.x, p.y, if *hole { -chosen } else { chosen });
            }
            // In the two outward normal coordinates the new arc endpoints
            // are (a,s) and (t,a). Their centre must be strictly below both
            // endpoints. This keeps the tangent turns convex and the entire
            // arc inside the two separated support lines.
            let b = (1. - chosen * chosen) / (4. * chosen);
            let cx = (a + t[2]) * 0.5 - b * (a - s[2]);
            let cy = (a + s[2]) * 0.5 - b * (a - t[2]);
            if cx <= pad || cy <= pad || t[2] - cx <= pad || s[2] - cy <= pad {
                return None;
            }
            let r = (a - cx).hypot(s[2] - cy);
            // On an arc, the support is C.n+R. In the two intervening
            // normal wedges the endpoint projections are concave so their
            // minima occur on the wedge edges. The full circle supplies
            // an upper bound for the entire normal quadrant.
            let upper = cx.hypot(cy) + r;
            let lower = a.min(cx.min(cy) + r);
            *cost = ((upper - distance.abs())
                .abs()
                .max((lower - distance.abs()).abs())
                + pad)
                .next_up();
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
        }
    }
    if count == 0. || lost == 0. {
        return None;
    }
    // Search only supplies a seed. Check the integrated area and all
    // normal-direction bounds on the constructed geometry afterwards.
    let psi = 1. / 16.;
    let mut shrink = 0.;
    let uplift = loop {
        let correction = free.map_or(0., |i| {
            base[i].0.path_length() * shrink - 4. * shrink * shrink
        });
        let estimate = ((lost - correction) / h + (8. / 3.) * psi * mass)
            / (count * (2. * std::f64::consts::PI - (8. / 3.) * psi));
        if estimate < eps * 0.90 {
            break estimate;
        }
        if free.is_none() || shrink >= 4. * step {
            return None;
        }
        shrink += step;
        if shrink * 1.415 > eps {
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
        let (l, r) = boxes[i];
        if p.vertex_count() == 4 {
            let e = if free == Some(i) { shrink } else { 0. };
            let (lo, hi) = bounds(p);
            for j in 0..2 {
                if exact_sum(hi[j], -lo[j])? <= (2. * e + eps).next_up() {
                    return None;
                }
            }
            for a in p.iter_vertexes() {
                q.add(
                    exact_sum(a.x, if a.x < 0.5 * (l[0] + r[0]) { e } else { -e })?,
                    exact_sum(a.y, if a.y < 0.5 * (l[1] + r[1]) { e } else { -e })?,
                    0.,
                );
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
    if err > 128. * f64::EPSILON * base.iter().map(|r| stable_area(&r.0).abs()).sum::<f64>() {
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
