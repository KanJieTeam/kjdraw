//! Erosion of two overlapping congruent circular lobes.
//! An epsilon-based slice join can close the last open cross-section.
use super::{difference, Expansion, PlineSource, PlineSourceMut, Polyline, Rings};

/// The diagonals are twice the axes X and Y. With equal bulge b, a
/// tangent join at both outer tips requires 2 b Y = (1-b^2) rot90(X).
/// Check this on the *input* dyadics, without an angle tolerance.
fn axes(p: &Polyline) -> Option<([f64; 2], [Expansion; 2], [Expansion; 2])> {
    let b = p.at(0).bulge;
    let supported = |x: f64| x == 0. || x.abs() >= 2.0_f64.powi(-180);
    if p.vertex_count() != 4
        || !(0.4..1.).contains(&b)
        || p.iter_vertexes()
            .any(|v| v.bulge != b || !supported(v.x) || !supported(v.y))
    {
        return None;
    }
    let k = difference(2. * b, 0.);
    let m = difference(1., 0.).plus(&difference(b, 0.).product(&difference(b, 0.)), -1.);
    if k.clone().plus(&m, -1.).value() <= 0. {
        return None;
    }
    let axis = |i| {
        let (a, c) = (p.at(i), p.at(i + 2));
        (
            [
                difference(c.x * 0.5, a.x * 0.5),
                difference(c.y * 0.5, a.y * 0.5),
            ],
            [
                difference(c.x * 0.5, -a.x * 0.5),
                difference(c.y * 0.5, -a.y * 0.5),
            ],
        )
    };
    let ((x, o), (y, z)) = (axis(0), axis(1));
    if (0..2).any(|i| o[i].clone().plus(&z[i], -1.).value() != 0.) {
        return None;
    }
    let check = |x: &[Expansion; 2], y: &[Expansion; 2], s: f64| {
        x[0].product(&m).plus(&y[1].product(&k), -s).value() == 0.
            && x[1].product(&m).plus(&y[0].product(&k), s).value() == 0.
    };
    let center = [o[0].value(), o[1].value()];
    if check(&x, &y, 1.) {
        Some((center, x, y))
    } else if check(&y, &x, -1.) {
        Some((center, y, x))
    } else {
        None
    }
}

pub(super) fn erode(
    p: &Polyline,
    d: f64,
    eps: f64,
    origin: [f64; 2],
) -> Option<Result<Rings, String>> {
    let (center, x, y) = axes(p)?;
    let len = Expansion::norm2(&x).value().sqrt();
    let h2 = Expansion::norm2(&y);
    let h = h2.value().sqrt();
    if (h - d).abs() > 8. * eps || !(h > 0. && len > h) {
        return None;
    }
    // At x=0 the nearest boundary lies exactly h away. The opening
    // survives iff h^2-d^2 > 0. Beyond closure the two radius-d corner
    // arcs cross the horizontal axis at +/-sqrt(d^2-h^2).
    let de = difference(d, 0.);
    let gap = h2.plus(&de.product(&de), -1.).value();
    let c = (len - h) * (1. + h / len) * 0.5;
    let r = len - c;
    if r - d <= 8. * eps {
        return None;
    }
    let t = c * d / r;
    let u = h * ((r - d) / r);
    let cap = len - d;
    let b = p.at(0).bulge;
    let (ux, uy) = (x[0].value() / len, x[1].value() / len);
    let append = |ring: &mut Polyline, a: f64, b: f64, k: f64| {
        ring.add(
            ux.mul_add(a, (-uy).mul_add(b, center[0])),
            uy.mul_add(a, ux.mul_add(b, center[1])),
            k,
        );
    };
    let corner = c.atan2(h);
    let mut rings = Vec::new();
    if gap > 0. {
        let mut ring = Polyline::new_closed();
        let k = -(corner * 0.25).tan();
        let opening = gap / (h + d);
        // Two extrema can round to one world vertex. In that case reserve
        // one grid step in the dominant normal coordinate. At fixed
        // bulge each arc point is a similarity interpolation of its
        // chord, so moving just one endpoint of a minor arc by e
        // displaces its boundary by at most e. Charge this displacement
        // separately from the subsequent local-to-world translation.
        let normal = [-uy, ux];
        let projected = |s: f64, i: usize| normal[i].mul_add(s * opening, center[i]) + origin[i];
        let i = usize::from(ux.abs() > uy.abs());
        let grid = center[i].abs().max((center[i] + origin[i]).abs());
        let step = grid.next_up() - grid;
        let (opening, cost) = if (0..2).all(|j| projected(-1., j) == projected(1., j)) {
            let after = opening.max(step);
            (after, (after - opening).next_up())
        } else {
            (opening, 0.)
        };
        // Keep the extrema explicit even when subtraction in the
        // circular sagitta would round the opening to zero.
        for s in [-1., 1.] {
            append(&mut ring, s * cap, 0., b);
            append(&mut ring, s * t, s * u, k);
            append(&mut ring, 0., s * opening, k);
            append(&mut ring, -s * t, s * u, b);
        }
        if ring.at(2).x == ring.at(6).x && ring.at(2).y == ring.at(6).y {
            return Some(Err(
                "Offset cannot resolve the surviving circular neck".into()
            ));
        }
        rings.push((ring, false, cost));
    } else {
        let z = (-gap).sqrt();
        let k = -((corner - z.atan2(h)) * 0.25).tan();
        for s in [-1., 1.] {
            let mut ring = Polyline::new_closed();
            append(&mut ring, s * cap, 0., b);
            append(&mut ring, s * t, s * u, k);
            append(&mut ring, s * z, 0., k);
            append(&mut ring, s * t, -s * u, b);
            rings.push((ring, false, 0.));
        }
    }
    // Treat each original contact in its own local axes. A world-grid
    // displacement can change the tangent even at exact closure.
    for (ring, _, cost) in &mut rings {
        let mut sweep_cost: f64 = 0.;
        for i in (2..ring.vertex_count()).step_by(4) {
            let a = ring.at(i);
            let tip = [a.x, a.y];
            for j in [i - 1, i + 1] {
                let b = ring.at(j);
                let start = i.min(j);
                let old = ring.at(start);
                let mut k = old.bulge;
                for shift in [[0., 0.], origin] {
                    let Some(value) =
                        super::arc_chain::bounded(tip, [b.x, b.y], shift, [ux, uy], k)
                    else {
                        return Some(Err("Offset cannot isolate a circular neck tangent".into()));
                    };
                    k = value;
                }
                ring.set(start, old.x, old.y, k);
                sweep_cost = sweep_cost.max((b.x - a.x).hypot(b.y - a.y) * (k - old.bulge).abs());
            }
        }
        *cost += sweep_cost;
    }
    Some(Ok(rings))
}

/// While eroding a ring with inward joins, a narrow passage can remain
/// between two radius-d corner arcs. Their centers are input vertices.
/// Tighten the construction tolerance near that change of topology.
/// This is only a filter. It never classifies the output or changes the
/// caller's distance or writeback limits.
pub(super) fn clip(input: &[Polyline], distance: f64, eps: f64) -> (f64, Vec<[f64; 2]>) {
    let mut uncertain = Vec::new();
    let d = distance.abs();
    let mut result = eps;
    for p in input {
        let n = p.vertex_count();
        if !(4..=64).contains(&n) || p.iter_vertexes().any(|v| v.bulge * distance >= 0.) {
            continue;
        }
        for i in 0..n - 2 {
            let a = p.at(i);
            for j in i + 2..n - usize::from(i == 0) {
                let b = p.at(j);
                let gap = ((a.x - b.x).hypot(a.y - b.y) - 2. * d).abs();
                if gap <= 2. * eps {
                    let delta = [difference(a.x, b.x), difference(a.y, b.y)];
                    let diameter = difference(2. * d, 0.);
                    let excess = Expansion::norm2(&delta)
                        .plus(&diameter.product(&diameter), -1.)
                        .value();
                    if excess == 0. {
                        continue;
                    }
                    let gap = excess.abs() / ((a.x - b.x).hypot(a.y - b.y) + 2. * d);
                    let floor = 64. * f64::EPSILON * d.max(1.);
                    if gap <= floor * 16. {
                        uncertain.push([0.5 * (a.x + b.x), 0.5 * (a.y + b.y)]);
                    }
                    result = result.min((gap / 16.).max(floor));
                }
            }
        }
    }
    (result, uncertain)
}

/// If a corner-arc intersection is indistinguishable from tangency
/// at working precision, a repeated midpoint is not evidence of closure.
pub(super) fn check(rings: &Rings, uncertain: &[[f64; 2]], eps: f64) -> Result<(), String> {
    if uncertain.is_empty() {
        return Ok(());
    }
    let mut seen = std::collections::HashSet::new();
    let mut budget = 250_000usize;
    for v in rings.iter().flat_map(|(p, _, _)| p.iter_vertexes()) {
        let bits = |x: f64| if x == 0. { 0 } else { x.to_bits() };
        if !seen.insert((bits(v.x), bits(v.y))) {
            budget = budget
                .checked_sub(uncertain.len())
                .ok_or("Offset contact verification budget")?;
            if uncertain
                .iter()
                .any(|c| (v.x - c[0]).hypot(v.y - c[1]) <= eps)
            {
                return Err("Offset cannot distinguish separate corner arcs from a contact".into());
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{run_geometry, Request};

    #[test]
    fn throat_keeps_open_closed_and_separated_states() {
        // Four bulge-1/2 arcs describe the union of radius 25/8
        // disks at (+/-7/8,0). The nearest boundary to (0,0) is
        // at the tips (0,+/-3), hence a strict 3-unit threshold.
        for o in [0., 99_000_000.] {
            for holes in [false, true] {
                for d in [
                    3. - 2f64.powi(-25),
                    3f64.next_down(),
                    3.,
                    3f64.next_up(),
                    3. + 2f64.powi(-25),
                ] {
                    let s = if holes { -1. } else { 1. };
                    let mut contours = vec![vec![
                        [o - 4., -o, s * 0.5],
                        [o, -o - s * 3., s * 0.5],
                        [o + 4., -o, s * 0.5],
                        [o, -o + s * 3., s * 0.5],
                    ]];
                    if holes {
                        contours.insert(0, vec![[o - 10., -o, 1.], [o + 10., -o, 1.]]);
                    }
                    let result = run_geometry(Request {
                        operation: "offset".into(),
                        contours,
                        distance: Some(-s * d),
                        tolerance: 1e-7,
                    })
                    .unwrap();
                    let lobes: Vec<_> =
                        result.contours.iter().filter(|p| p.hole == holes).collect();
                    assert_eq!(lobes.len(), if d < 3. { 1 } else { 2 });
                    let mut seen = std::collections::HashSet::new();
                    let mut repeated = 0;
                    for &[x, y, b] in lobes.iter().flat_map(|p| &p.vertices) {
                        assert_ne!(b, 0.);
                        if !seen.insert(((x - o + 0.).to_bits(), (y + o).to_bits())) {
                            repeated += 1;
                            assert_eq!((x, y), (o, -o));
                        }
                    }
                    assert_eq!(repeated, usize::from(d == 3.));
                }
            }
        }
    }

    #[test]
    fn throat_requires_an_exact_support_identity() {
        let mut p = Polyline::new_closed();
        for [x, y] in [[-4., 0.], [0., -3.], [4., 0.], [0., 3.]] {
            p.add(x, y, 0.5);
        }
        assert!(axes(&p).is_some());
        p.set(0, -4., 0., 0.5f64.next_up());
        assert!(axes(&p).is_none());
        p.set(0, -4f64.next_up(), 0., 0.5);
        assert!(axes(&p).is_none());
    }
}
