//! Recover filled area after directed rounding for a strict stack of boxes.
//! All projections are multiplied by h. Preserve this scale in clearance
//! comparisons so no division can merge two neighboring support lines.
use super::{exact_product, exact_sum, stable_area, PlineSource, PlineSourceMut, Polyline, Rings};

pub(super) fn improve(
    base: &Rings,
    adjusted: &mut Rings,
    origin: [f64; 2],
    [h, u, v]: [f64; 3],
    step: f64,
    eps: f64,
    pad: f64,
) -> Option<()> {
    if step >= eps || base.len() < 2 {
        return None;
    }
    // The limiting rounded box has a cardinal endpoint on each
    // supporting line. Its four bulges sweep at most a quarter turn.
    let project = |x: f64, y: f64| -> Option<[f64; 2]> {
        Some([
            exact_sum(exact_product(x, u)?, exact_product(y, v)?)?,
            exact_sum(exact_product(-x, v)?, exact_product(y, u)?)?,
        ])
    };
    let bbox = |p: &Polyline| -> Option<[[f64; 2]; 2]> {
        let mut a = [f64::INFINITY; 2];
        let mut b = [f64::NEG_INFINITY; 2];
        for z in p.iter_vertexes() {
            let r = project(z.x, z.y)?;
            for j in 0..2 {
                a[j] = a[j].min(r[j]);
                b[j] = b[j].max(r[j]);
            }
        }
        Some([a, b])
    };
    let limits = base
        .iter()
        .map(|s| bbox(&s.0))
        .collect::<Option<Vec<_>>>()?;
    let mut order: Vec<_> = (0..base.len()).collect();
    order.sort_by(|&i, &j| {
        limits[i][0][0]
            .total_cmp(&limits[j][0][0])
            .then(limits[j][1][0].total_cmp(&limits[i][1][0]))
            .then(limits[i][0][1].total_cmp(&limits[j][0][1]))
            .then(limits[j][1][1].total_cmp(&limits[i][1][1]))
            .then(base[i].0.vertex_count().cmp(&base[j].0.vertex_count()))
    });
    for pair in order.windows(2) {
        let (i, j) = (pair[0], pair[1]);
        if base[i].1 == base[j].1
            || !(0..2)
                .all(|k| limits[i][0][k] <= limits[j][0][k] && limits[i][1][k] >= limits[j][1][k])
        {
            return None;
        }
    }
    let area = |rows: &Rings| rows.iter().map(|r| stable_area(&r.0)).sum::<f64>();
    let target = area(base);
    let mut residual = area(adjusted) - target;
    if (u == 0. || v == 0.) && u.abs().max(v.abs()) == h {
        // Keep each circular fillet rigid; translate both endpoints by
        // the same exact lattice vector. Approach faces must retreat one
        // cell. Leave the other faces at their ideal limiting positions.
        for (idx, &i) in order.iter().enumerate() {
            let p = &base[i].0;
            let orient = stable_area(p).signum();
            if p.vertex_count() != 8 || -orient * residual < (eps * h / 128.) {
                continue;
            }
            let mut shift = [[0.; 2]; 2];
            if idx > 0 {
                let upper = limits[order[idx - 1]];
                for side in 0..2 {
                    for k in 0..2 {
                        if exact_sum(limits[i][side][k], -upper[side][k])?.abs() <= 4. * eps * h {
                            shift[side][k] = if side == 0 { step } else { -step };
                        }
                    }
                }
            }
            let mut q = Polyline::new_closed();
            let mut cost = 0_f64;
            for j in 0..4 {
                let a = p.at(2 * j);
                let b = p.at(2 * j + 1);
                let c = project(a.x, a.y)?;
                let d = project(b.x, b.y)?;
                let mut delta = [0.; 2];
                for k in 0..2 {
                    let side =
                        (0..2).find(|&s| c[k] == limits[i][s][k] || d[k] == limits[i][s][k])?;
                    delta[k] = shift[side][k];
                }
                let [sx, sy] = delta;
                let (dx, dy) = (sx * (u / h) - sy * (v / h), sy * (u / h) + sx * (v / h));
                cost = cost.max((dx.hypot(dy) + pad).next_up());
                if cost > eps {
                    return None;
                }
                for z in [a, b] {
                    let x = exact_sum(z.x, dx)?;
                    let y = exact_sum(z.y, dy)?;
                    exact_sum(x, origin[0])?;
                    exact_sum(y, origin[1])?;
                    q.add(x, y, z.bulge);
                }
            }
            let old_area = stable_area(&adjusted[i].0);
            let next = residual + (stable_area(&q) - old_area);
            if next.abs() < residual.abs()
                && (next.signum() == residual.signum() || next.abs() < (eps * h / 128.))
            {
                residual = next;
                adjusted[i] = (q, base[i].1, cost);
            }
        }
    }
    let (mut g, mut d) = (u.abs(), v.abs());
    while d != 0. {
        (g, d) = (d, g % d);
    }
    let stride = step * h / g;
    // Trim sharp corners within both remaining clearances. Along a cut
    // the displacement is linear from zero to the corner displacement.
    // Equality with an inner support can occur only at the shifted tip:
    // an adjacent side with a positive shift always retains its anchor.
    // The tip itself is outside the rounded corner, since its distance
    // from the corresponding inner source corner is >= sqrt(2)*(h-eps)
    // whereas the inner radius including displacement is <= h+eps.
    for (index, &i) in order.iter().enumerate() {
        if residual.abs() <= (eps * h / 128.) {
            break;
        }
        let (p, hole, _) = &base[i];
        if p.vertex_count() != 4 || residual.signum() != stable_area(p).signum() {
            continue;
        }
        let [lo, hi] = limits[i];
        let widths = [exact_sum(hi[0], -lo[0])? / h, exact_sum(hi[1], -lo[1])? / h];
        if widths.iter().any(|&w| w <= 8. * eps) {
            return None;
        }
        let inner = if let Some(&j) = order.get(index + 1) {
            Some(bbox(&adjusted[j].0)?)
        } else {
            None
        };
        let mut q = Polyline::new_closed();
        let mut charge = 0_f64;
        let mut remaining = residual.abs();
        for j in 0..4 {
            let a = p.at(j);
            let pos = project(a.x, a.y)?;
            let mut signs = [0.; 2];
            let mut clear = [f64::INFINITY; 2];
            for k in 0..2 {
                let side = usize::from(pos[k] == hi[k]);
                if limits[i][side][k] != pos[k] {
                    return None;
                }
                signs[k] = if side == 0 { 1. } else { -1. };
                if let Some(inner) = inner {
                    clear[k] = exact_sum(inner[side][k], -pos[k])? * signs[k];
                    if clear[k] <= 0. {
                        return None;
                    }
                }
            }
            let mut best = 0.;
            let mut choice = None;
            if remaining > (eps * h / 128.) {
                for dx in -6..=6 {
                    for dy in -6..=6 {
                        let x = step * dx as f64;
                        let y = step * dy as f64;
                        let cost = (x.hypot(y) + pad).next_up();
                        if cost > eps {
                            continue;
                        }
                        let mut z = project(x, y)?;
                        for (a, b) in z.iter_mut().zip(signs) {
                            *a *= b;
                        }
                        if !(0..2).all(|k| z[k] >= 0. && z[k] <= clear[k]) {
                            continue;
                        }
                        // A corner removes two triangles. Stop each arm at
                        // 49% of its edge so adjacent cuts never overlap.
                        let max_loss = 0.245 * (z[0] * widths[1] + z[1] * widths[0]) / h;
                        if max_loss > best {
                            best = max_loss;
                            choice = Some((x, y, cost, z));
                        }
                    }
                }
            }
            if let Some((x, y, cost, z)) = choice {
                let alpha = 0.49 * (remaining / best).min(1.);
                // Each nonzero arm is longer than four times the tip
                // displacement, keeping every turn strictly convex. The
                // tip moves by at most cost, so convexification preserves
                // the same bound for the entire support function.
                let arm = |k: usize| -> Option<Option<[f64; 2]>> {
                    let b = p.at(k % 4);
                    let projected = project(b.x, b.y)?;
                    let axis = usize::from(pos[0] == projected[0]);
                    if z[1 - axis] == 0. {
                        return Some(None);
                    }
                    let n = (alpha * widths[axis] / stride).floor();
                    if n * stride <= 4. * eps {
                        return None;
                    }
                    let t = signs[axis] * n * step;
                    let (r, s) = if axis == 0 { (u, v) } else { (-v, u) };
                    let x = exact_sum(a.x, exact_product(t, r / g)?)?;
                    let y = exact_sum(a.y, exact_product(t, s / g)?)?;
                    let end = project(x, y)?;
                    if end[1 - axis] != pos[1 - axis] {
                        return None;
                    }
                    let length = exact_sum(end[axis], -pos[axis])? * signs[axis] / h;
                    if !(length > 4. * eps && length < 0.5 * widths[axis] - eps) {
                        return None;
                    }
                    Some(Some([x, y]))
                };
                if let Some([x, y]) = arm(j + 3)? {
                    q.add(x, y, 0.);
                }
                q.add(exact_sum(a.x, x)?, exact_sum(a.y, y)?, 0.);
                if let Some([x, y]) = arm(j + 1)? {
                    q.add(x, y, 0.);
                }
                remaining = (remaining - best).max(0.);
                charge = charge.max(cost);
            } else {
                q.add(a.x, a.y, 0.);
            }
        }
        if charge > 0. {
            for a in q.iter_vertexes() {
                exact_sum(a.x, origin[0])?;
                exact_sum(a.y, origin[1])?;
            }
            let diff = stable_area(&q) - stable_area(p);
            if (residual + diff).abs() < residual.abs() {
                adjusted[i] = (q, *hole, charge);
                residual += diff;
            }
        }
    }
    Some(())
}
