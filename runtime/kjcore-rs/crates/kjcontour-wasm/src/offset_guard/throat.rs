//! Erosion of circular lobes and channels between opposed arcs.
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

/// Two inward minor arcs on opposite sides of a rectangle. Use a quarter
/// turn, if necessary, so the straight walls are horizontal. The two
/// bulges and the placement of the rectangle are independent.
fn opposed(p: &Polyline, d: f64, origin: [f64; 2]) -> Result<Option<Rings>, String> {
    use super::circular_cut::fraction_bits;

    if p.vertex_count() != 4 {
        return Ok(None);
    }
    let Some(i) = (0..2).find(|&i| p.at(i).bulge < 0.) else {
        return Ok(None);
    };
    let turn = p.at(i).y == p.at(i + 1).y;
    let get = |j: usize| {
        let v = p.at(j % 4);
        if turn {
            [v.y, -v.x, v.bulge]
        } else {
            [v.x, v.y, v.bulge]
        }
    };
    let i = if get(i)[1] < get(i + 1)[1] { i } else { i + 2 };
    let [a, b, c, f] = [i, i + 1, i + 2, i + 3].map(get);
    if a[0] != b[0]
        || c[0] != f[0]
        || a[1] != f[1]
        || b[1] != c[1]
        || c[0] >= a[0]
        || a[1] >= b[1]
        || b[2] != 0.
        || f[2] != 0.
        || !(-1.0..0.).contains(&a[2])
        || !(-1.0..0.).contains(&c[2])
    {
        return Ok(None);
    }
    // After clearing denominators the highest degree comparison below
    // contains four lengths and at most ten bulge factors.
    let bits = [a[0], c[0], a[1], b[1], d].map(fraction_bits);
    let xy = 1 + bits.into_iter().max().unwrap();
    if 4 * xy + 10 * fraction_bits(a[2]).max(fraction_bits(c[2])) > 1072 {
        return Err("Offset cannot certify the opposed arc grid".into());
    }
    let h = difference(b[1] * 0.5, a[1] * 0.5);
    let mid = difference(b[1] * 0.5, -a[1] * 0.5);
    let de = difference(d, 0.);
    let y = h.clone().plus(&de, -1.);
    let kl = difference(-c[2], 0.);
    let kr = difference(-a[2], 0.);
    let left = difference(c[0], 0.).plus(&h.product(&kl), 1.);
    let right = difference(a[0], 0.).plus(&h.product(&kr), -1.);
    if right.clone().plus(&left, -1.).value() <= 0. {
        return Err("Offset requires disjoint opposed source arcs".into());
    }
    if y.value() <= 0. {
        return Ok(Some(Vec::new()));
    }
    // For |t| <= h-d the radial feet remain on the original arcs. Each
    // expanded circle recedes from its equator by t²/(R+sqrt(R²-t²)).
    // Thus width is strictly increasing in |t| and its minimum is the
    // exact difference of the two shifted sagittas, even for unequal R.
    let left = left.plus(&de, 1.);
    let right = right.plus(&de, -1.);
    let gap = right.clone().plus(&left, -1.);
    let open = gap.value() > 0.;
    let split = gap.value() < 0.;
    let (tip_x, z) = if split {
        // K = kl*kr, p = K(2R_right + gap), q = K(2R_left + gap).
        // Their sum is twice the centre distance times K. Compare the
        // squared half-chord z² with y² before any division or root.
        let width = difference(a[0], c[0]);
        let k = kl.product(&kr);
        let common = h.product(&difference(1., 0.).plus(&k, -1.));
        let p = kl.product(&width.product(&kr).plus(&common, 1.));
        let q = kr.product(&width.product(&kl).plus(&common, 1.));
        let sum = p.clone().plus(&q, 1.);
        let over = left.clone().plus(&right, -1.);
        let num = over
            .product(&p)
            .product(&q)
            .product(&sum.clone().plus(&over.product(&k), 1.));
        let den = k.product(&sum.product(&sum));
        if den.product(&y.product(&y)).plus(&num, -1.).value() <= 0. {
            return Ok(Some(Vec::new()));
        }
        let x = left.clone().plus(&gap.product(&p).refined_div(&sum), 1.);
        (x.value(), num.refined_div(&den).refined_sqrt())
    } else {
        (left.value(), Expansion::default())
    };
    // Scale the radius by 2k. This avoids subtracting a large centre
    // coordinate from a nearly equal root on shallow supports.
    let wall_hit = |k: &Expansion, neck: &Expansion, side: f64| {
        let u = h
            .product(&difference(1., 0.).plus(&k.product(k), 1.))
            .plus(&de.product(k), 2.);
        let v = y.product(&difference(k.value(), -k.value()));
        let root = u
            .clone()
            .plus(&v, -1.)
            .product(&u.clone().plus(&v, 1.))
            .refined_sqrt();
        let bulge = v.refined_div(&u.clone().plus(&root, 1.));
        let x = neck.clone().plus(&y.product(&bulge), side);
        (x.value(), bulge.value(), k.value() / u.value())
    };
    let (xl, bl, inv_l) = wall_hit(&kl, &left, -1.);
    let (xr, br, inv_r) = wall_hit(&kr, &right, 1.);
    let bottom = mid.clone().plus(&y, -1.).value();
    let top = mid.clone().plus(&y, 1.).value();
    let origin = if turn {
        [origin[1], -origin[0]]
    } else {
        origin
    };
    let append = |ring: &mut Polyline, x: f64, y: f64, k: f64| {
        if turn {
            ring.add(-y, x, k);
        } else {
            ring.add(x, y, k);
        }
    };
    let unresolved = "Offset cannot represent the opposed arc passage";
    if open {
        // The two *written* sagittas must still leave a positive gap.
        // Shortening either sweep can only enlarge it in both frames.
        let (mut l, mut r) = (bl, br);
        for [dx, dy] in [[0., 0.], origin] {
            let width = difference(xr + dx, xl + dx);
            let half = difference((top + dy) * 0.5, (bottom + dy) * 0.5);
            let clear = |l: f64, r: f64| {
                width
                    .clone()
                    .plus(&half.product(&difference(l, -r)), -1.)
                    .value()
                    > 0.
            };
            if width.value() <= 0. || half.value() <= 0. {
                return Err(unresolved.into());
            }
            if !clear(l, r) {
                let scale = width.value() / (half.value() * (l + r)) * (1. - 8. * f64::EPSILON);
                l *= scale;
                r *= scale;
                if !clear(l, r) || l <= 0. || r <= 0. {
                    return Err(unresolved.into());
                }
            }
        }
        let mut ring = Polyline::new_closed();
        append(&mut ring, xl, bottom, 0.);
        append(&mut ring, xr, bottom, -r);
        append(&mut ring, xr, top, 0.);
        append(&mut ring, xl, top, -l);
        let cost = (top - bottom) * (bl - l).abs().max((br - r).abs());
        return Ok(Some(vec![(ring, false, cost)]));
    }
    let lower = mid.clone().plus(&z, -1.).value();
    let upper = mid.plus(&z, 1.).value();
    for [dx, dy] in [[0., 0.], origin] {
        if !(xl + dx < tip_x + dx
            && tip_x + dx < xr + dx
            && bottom + dy < lower + dy
            && upper + dy < top + dy
            && (lower + dy < upper + dy) == split)
        {
            return Err(unresolved.into());
        }
    }
    let mut rings = Vec::new();
    for (wall, tip, upper_half) in [(bottom, lower, false), (top, upper, true)] {
        let arc = |x: f64, inv: f64| -> Result<(f64, f64), String> {
            let chord = (x - tip_x).hypot(wall - tip);
            let sine = chord * inv;
            let initial = -sine / (1. + (1. - sine * sine).sqrt());
            let mut k = initial;
            // Monotone in both coordinates: neither arc can turn back
            // across the tip or cut its opposite after rounding.
            for shift in [[0., 0.], origin] {
                for axis in [[1., 0.], [0., 1.]] {
                    k = super::arc_chain::bounded([tip_x, tip], [x, wall], shift, axis, k)
                        .ok_or(unresolved)?;
                }
            }
            Ok((k, chord * (k - initial).abs()))
        };
        let (l, lc) = arc(xl, inv_l)?;
        let (r, rc) = arc(xr, inv_r)?;
        let mut ring = Polyline::new_closed();
        if upper_half {
            append(&mut ring, xr, wall, 0.);
            append(&mut ring, xl, wall, l);
            append(&mut ring, tip_x, tip, r);
        } else {
            append(&mut ring, xl, wall, 0.);
            append(&mut ring, xr, wall, r);
            append(&mut ring, tip_x, tip, l);
        }
        rings.push((ring, false, lc.max(rc)));
    }
    Ok(Some(rings))
}

// A row of inward minor arcs facing a straight wall or its own mirror.
// Offset the wall and cut each recess against it. Intersections at the
// same station split the walk even at exact contact. There is no join
// tolerance in this decision.
type Row = [f64; 3];

fn minor_bulge(length: f64, radius: f64) -> f64 {
    let s = 0.5 * length / radius;
    -s / (1. + ((1. - s) * (1. + s)).sqrt())
}

// A flank runs from its inner endpoint to the inset roof. In roof
// coordinates its circle centre is height above that line and reach
// horizontally from the roof hit. Keep the directed source arc as well:
// the computed circle is used to propose a cut, never to certify it.
#[derive(Clone, Copy)]
struct Flank {
    source: [Row; 2],
    inner: [f64; 2],
    hit: f64,
    reach: f64,
    height: f64,
    radius: f64,
}

impl Flank {
    // The left circle rises to the right (side = +1), the right one
    // to the left. In the box around the proposed cut, require both
    // graphs to stay below the roof and above the bottom of the box.
    // At the trial depth their powers must swap signs across the box.
    fn brackets(&self, top: f64, d: f64, x: f64, depth: f64, pad: f64, side: f64) -> bool {
        use super::{circular_cut::fraction_bits, cross, ExactVector};
        let [[ax, ay, b], [bx, by, _]] = self.source;
        // The squared power comparison has four length factors and
        // at most eight bulge factors. Keep every product on-grid.
        if fraction_bits(b) > 72
            || [ax, ay, bx, by, top, d, x, depth, pad]
                .into_iter()
                .any(|v| !v.is_finite() || fraction_bits(v) > 120)
        {
            return false;
        }
        let k = difference(-b, 0.);
        let f = difference(1., 0.).plus(&k.product(&k), -1.);
        let scale = difference(-4. * b, 0.);
        let chord = [difference(bx, ax), difference(by, ay)];
        // Homogeneous coordinates 4|b| (point - centre).
        let start: ExactVector = std::array::from_fn(|i| {
            chord[i]
                .product(&difference(2. * b, 0.))
                .plus(&chord[1 - i].product(&f), [-1., 1.][i])
        });
        let end: ExactVector =
            std::array::from_fn(|i| start[i].clone().plus(&scale.product(&chord[i]), 1.));
        let r2 = Expansion::norm2(&start);
        let shift = scale.product(&difference(d, 0.));
        let shift2 = shift.product(&shift);
        let limit = r2.product(&shift2).product(&difference(4., 0.));
        let high = difference(top, ay).plus(&difference(d, 0.), -1.);
        let above = (depth - 4. * pad).max(0.);
        let below = depth + 4. * pad;
        if !(above < depth && depth < below) {
            return false;
        }
        for dir in [-1., 1.] {
            let dx = difference(x, ax).plus(&difference(pad, 0.), dir);
            for (h, expected) in [(above, -1.), (depth, dir * side), (below, 1.)] {
                let dy = high.clone().plus(&difference(h, 0.), -1.);
                let v = [
                    start[0].clone().plus(&scale.product(&dx), 1.),
                    start[1].clone().plus(&scale.product(&dy), 1.),
                ];
                // All four corners are on the correct lower branch and
                // strictly in the finite minor sweep. These are linear
                // half-plane tests, hence they hold throughout the box.
                if side * v[0].value() <= 0.
                    || v[1].value() >= 0.
                    || cross(&start, &v).value() >= 0.
                    || cross(&v, &end).value() >= 0.
                {
                    return false;
                }
                let z = Expansion::norm2(&v).plus(&r2, -1.).plus(&shift2, -1.);
                let power = if z.value() <= 0. {
                    -1.
                } else {
                    z.product(&z).plus(&limit, -1.).value()
                };
                if !(power * expected > 0.) {
                    return false;
                }
            }
        }
        true
    }

    // The two arcs share one vertex. Check both monotonicities after
    // reflection and translation, before committing either shortened arc.
    fn trimmed(
        self,
        peak: [f64; 2],
        mirror: Option<f64>,
        offset: [f64; 2],
        eps: f64,
    ) -> Option<f64> {
        let [x, y] = self.inner;
        let length = (peak[0] - x).hypot(peak[1] - y);
        let initial = minor_bulge(length, self.radius);
        let mut k = initial;
        for axis_y in std::iter::once(None).chain(mirror.map(Some)) {
            let reflect = |v| axis_y.map_or(v, |m| m - (v - m));
            let a = [x, reflect(y)];
            let b = [peak[0], reflect(peak[1])];
            for shift in [[0.; 2], offset] {
                let dx = (b[0] + shift[0]) - (a[0] + shift[0]);
                let dy = (b[1] + shift[1]) - (a[1] + shift[1]);
                if !(dx.abs() > eps
                    && dx.signum() == (peak[0] - x).signum()
                    && dy * (if axis_y.is_some() { -1. } else { 1. }) > 0.)
                {
                    return None;
                }
                for axis in [[1., 0.], [0., 1.]] {
                    k = super::arc_chain::bounded(a, b, shift, axis, k)?;
                }
            }
        }
        (k < 0. && length * (k - initial).abs() <= eps / 16.).then_some(k)
    }
}

// The footprint overlap must be confined to the two outer flanks.
// With s measured from the right circle's left roof hit and h down
// from the inset roof, its equation is s(2R-s) = h(2H+h), where R
// is the horizontal reach. Subtraction gives s = a + b*h. Take the
// positive root without subtracting two nearly equal large radii.
fn crossing(
    left: Flank,
    right: Flank,
    top: f64,
    d: f64,
    eps: f64,
    mirror_base: Option<f64>,
    offset: [f64; 2],
) -> Option<[f64; 2]> {
    let (l, r) = (left.hit, right.hit);
    let w = l - r;
    if !(w > 0. && r > left.inner[0] + eps && l < right.inner[0] - eps) {
        return None;
    }
    let span = left.reach + right.reach - w;
    let a = w * (left.reach - 0.5 * w) / span;
    let b = (right.height - left.height) / span;
    let c = a * (2. * right.reach - a);
    let u = right.reach - a;
    let v = left.reach - w + a;
    let m = (left.height * u + right.height * v) / span;
    let depth = c / (m + (m * m + (1. + b * b) * c).sqrt());
    // Recover the displacement at the steeper side by division.
    // Its linear expression can lose all precision near a roof hit.
    let x = if b < 0. {
        r + depth * (2. * right.height + depth) / (right.reach + u - b * depth)
    } else if b > 0. {
        l - depth * (2. * left.height + depth) / (left.reach + v + b * depth)
    } else {
        r + a
    };
    // A steep flank can meet a shallow one much closer to the roof
    // hit than eps. Keep the probes strictly inside both footprints.
    let pad = (eps / 64.).min(0.5 * (x - r)).min(0.5 * (l - x));
    let y = difference(top, d).plus(&difference(depth, 0.), -1.).value();
    if !(depth > 0.
        && pad > 0.
        && y > left.inner[1].max(right.inner[1]) + eps
        && y < top - d
        && x > left.inner[0] + eps
        && x < right.inner[0] - eps)
        || !left.brackets(top, d, x, depth, pad, 1.)
        || !right.brackets(top, d, x, depth, pad, -1.)
    {
        return None;
    }
    // The emitted vertex must still be inside the certified box. Measure
    // depth from the actual source wall, including reflection roundoff.
    let reflected = mirror_base.map(|base| {
        let axis = 0.5 * (top + base);
        (base, axis - (y - axis), -1.)
    });
    for (wall, v, sign) in std::iter::once((top, y, 1.)).chain(reflected) {
        for [dx, dy] in [[0.; 2], offset] {
            let ([wx, wy], [err_x, _]) = crate::checked_translation(x, v, dx, dy);
            let actual = difference(wall, wy)
                .plus(&difference(dy, 0.), 1.)
                .plus(&difference(sign * d, 0.), -1.);
            if !(wx > r + dx && wx < l + dx && err_x.abs() < pad && sign * actual.value() > 0.) {
                return None;
            }
            let err_y = actual.plus(&difference(sign * depth, 0.), -1.);
            if err_y.value().abs() >= pad {
                return None;
            }
        }
    }
    Some([x, y])
}

fn recesses(p: &Polyline, d: f64, eps: f64, origin: [f64; 2]) -> Option<Result<Rings, String>> {
    let n = p.vertex_count();
    if !(6..=128).contains(&n) || d <= eps || !p.iter_vertexes().any(|v| v.bulge < 0.) {
        return None;
    }
    // Start after the right side, using only signed coordinate swaps.
    for i in 0..n {
        let (a, b) = (p.at(i), p.at((i + 1) % n));
        if a.bulge != 0. || b.bulge != 0. || (a.x != b.x && a.y != b.y) {
            continue;
        }
        let (u, v) = if a.x == b.x {
            ((b.y - a.y).signum(), 0.)
        } else {
            (0., (a.x - b.x).signum())
        };
        let rotate = |x, y| [u * x + v * y, u * y - v * x];
        let rows: Vec<_> = (0..n)
            .map(|j| {
                let z = p.at((i + 1 + j) % n);
                let [x, y] = rotate(z.x, z.y);
                [x, y, z.bulge]
            })
            .collect();
        let top = rows[0][1];
        let base = rows[n - 1][1];
        let Some(left) = (3..n - 2).find(|&j| {
            rows[j][1] == top
                && rows[j][2] == 0.
                && rows[j + 1][0] == rows[j][0]
                && rows[j + 1][1] == base
        }) else {
            continue;
        };
        let (roof, floor) = rows.split_at(left + 1);
        let mirror = floor.len() != 2;
        if floor[0][2] != 0.
            || !roof.windows(2).all(|ab| ab[0][0] > ab[1][0])
            || (mirror
                && (floor.len() != roof.len()
                    || roof
                        .iter()
                        .zip(floor.iter().rev())
                        .enumerate()
                        .any(|(j, (a, b))| {
                            a[0] != b[0]
                                || difference(top, a[1])
                                    .plus(&difference(b[1], base), -1.)
                                    .value()
                                    != 0.
                                || (j > 0 && roof[j - 1][2] != b[2])
                        })))
        {
            continue;
        }
        let offset = rotate(origin[0], origin[1]);
        let Some((parts, preserved, cost)) = profile(roof, base, d, eps, mirror, offset) else {
            continue;
        };
        if !preserved {
            return Some(Err(
                "Offset result cannot preserve separate channel supports".into(),
            ));
        }
        return Some(
            parts
                .into_iter()
                .map(|part| {
                    let mut ring = Polyline::new_closed();
                    for (j, &[x, y, mut k]) in part.iter().enumerate() {
                        let [a, b, _] = part[(j + 1) % part.len()];
                        if k != 0. {
                            // Both halves must rise away from their lowest endpoint
                            // after the final world-coordinate rounding, too.
                            for shift in [[0., 0.], offset] {
                                if (x + shift[0]) == (a + shift[0])
                                    || (y + shift[1]) == (b + shift[1])
                                {
                                    return Err("World writeback collapsed a channel arc".into());
                                }
                                k = super::arc_chain::bounded([x, y], [a, b], shift, [1., 0.], k)
                                    .ok_or("World writeback closed a channel opening")?;
                            }
                        }
                        ring.add(u * x - v * y, u * y + v * x, k);
                    }
                    Ok((ring, false, cost))
                })
                .collect(),
        );
    }
    None
}

fn profile(
    roof: &[Row],
    base: f64,
    d: f64,
    eps: f64,
    mirror: bool,
    offset: [f64; 2],
) -> Option<(Vec<Vec<Row>>, bool, f64)> {
    let top = roof[0][1];
    let high = top - d;
    let low = if mirror { 0.5 * (top + base) } else { base + d };
    let left = roof.last()?[0] + d;
    let right = roof[0][0] - d;
    if high - low <= eps || right - left <= eps || roof[roof.len() - 2][2] != 0. {
        return None;
    }
    let mut run = vec![[right, high, 0.]];
    let mut pieces = Vec::new();
    let mut near = false;
    let mut preserved = true;
    let mut cost = 0.;
    let mut previous: Option<Flank> = None;
    let mut i = 1;
    while i + 1 < roof.len() {
        let first = i;
        let [x, y, k] = roof[i];
        let [z, t, _] = roof[i + 1];
        if y != top || k > 0. || t > top {
            return None;
        }
        i += 1;
        if k == 0. {
            if t != top {
                return None;
            }
            continue;
        }
        if !(-1.0..=-1e-6).contains(&k) {
            return None;
        }
        // A single arc, or two equal arcs with a common low endpoint.
        // In the latter case the endpoint contributes a radius-d arc
        // when the two normals differ. A tangent seam contributes none.
        let (mid, width, sag, cx, cy, r) = if t == top {
            let w = 0.5 * (x - z);
            let sag = difference(x, z).product(&difference(-0.5 * k, 0.));
            let r = w * (1. + k * k) / (-2. * k);
            (0.5 * (x + z), w, sag, 0., r + w * k, r)
        } else {
            let &[end, h, _] = roof.get(i + 1)?;
            if h != top
                || roof[i][2] != k
                || difference(x, z).plus(&difference(z, end), -1.).value() != 0.
            {
                return None;
            }
            i += 1;
            let width = difference(x, z);
            let depth = difference(top, t);
            let m = difference(1., 0.).plus(&difference(k, 0.).product(&difference(k, 0.)), -1.);
            let cx = width
                .product(&difference(-2. * k, 0.))
                .plus(&depth.product(&m), -1.)
                .value()
                / (-4. * k);
            let cy = width
                .product(&m)
                .plus(&depth.product(&difference(-2. * k, 0.)), -1.)
                .value()
                / (-4. * k);
            if cx > 0. || cy < 0. {
                return None;
            }
            (z, width.value(), depth, cx, cy, cx.hypot(cy + (top - t)))
        };
        if roof[i][2] != 0. {
            return None;
        }
        let gap = if mirror {
            difference(top * 0.5, base * 0.5)
                .plus(&sag, -1.)
                .plus(&difference(d, 0.), -1.)
        } else {
            difference(top, base)
                .plus(&sag, -1.)
                .plus(&difference(2. * d, 0.), -1.)
        }
        .value();
        near |= gap.abs() <= 128. * eps;
        let radius = r + d;
        let join = -cx * d / r;
        // Solve (x-cx)^2 = (width-cx)^2 + 2*d*(r-cy).
        // Rationalize both subtractions for shallow and steep flanks.
        let rise = (width - cx).powi(2) / (r + cy);
        let span = width * (width - 2. * cx) + 2. * d * rise;
        let half = span / ((cx * cx + span).sqrt() - cx);
        let rise_at_join = join * join / (d * (1. + (cy + sag.value()) / r));
        // Once the cut passes the tangent point it lies on the expanded
        // side circle. r - (cy+sag) can be far below an ULP of r.
        let endpoint = cx != 0. && gap > -rise_at_join;
        let cut = if gap >= 0. {
            0.
        } else if endpoint {
            (-gap * (2. * d + gap)).sqrt()
        } else {
            let depth = cx * cx / (r + cy + sag.value()) - gap;
            cx + (depth * (2. * radius - depth)).sqrt()
        };
        if !(half > join + eps && half > cut + eps) {
            return None;
        }
        preserved &= mid - half > left + eps;
        let lip = if gap > 0. { low + gap } else { low };
        let joint = low + gap + rise_at_join;
        for [dx, dy] in [[0.; 2], offset] {
            if gap > 0. {
                let bottom = if mirror { low - (lip - low) } else { low };
                preserved &= lip + dy > bottom + dy;
            } else if gap < 0. {
                preserved &= (mid - cut) + dx < (mid + cut) + dx;
            }
        }
        let flank = minor_bulge((half - join).hypot(high - joint), radius);
        let tip = if endpoint {
            minor_bulge((join - cut).hypot(joint - lip), d)
        } else {
            minor_bulge((half - cut).hypot(high - lip), radius)
        };
        let outer = |index: usize, side: f64| Flank {
            source: [roof[index], roof[index + 1]],
            inner: [
                mid + side * (if endpoint { join } else { cut }),
                if endpoint { joint } else { lip },
            ],
            hit: mid + side * half,
            reach: half - cx,
            height: cy + d,
            radius,
        };
        let current = outer(first, 1.);
        if current.hit < run.last()?[0] - eps {
            run.push([current.hit, high, if endpoint { flank } else { tip }]);
        } else {
            // Replace the previous roof hit and its outgoing line in
            // one step. Never discard an unresolved positive interval.
            let splice = previous.and_then(|prev| {
                let peak = crossing(current, prev, top, d, eps, mirror.then_some(base), offset)?;
                let axis = mirror.then_some(low);
                let incoming = prev.trimmed(peak, axis, offset, eps)?;
                let outgoing = current.trimmed(peak, axis, offset, eps)?;
                Some((incoming, [peak[0], peak[1], outgoing]))
            });
            if let Some((incoming, vertex)) = splice {
                let n = run.len();
                run[n - 2][2] = incoming;
                run[n - 1] = vertex;
                // Reserve the intersection box and both rounding adjustments.
                cost = eps / 4.;
            } else {
                preserved = false;
            }
        }
        previous = Some(outer(i - 1, -1.));
        if endpoint {
            run.push([mid + join, joint, tip]);
        }
        if gap <= 0. {
            run.push([mid + cut, low, 0.]);
            pieces.push(std::mem::take(&mut run));
        }
        run.push([mid - cut, lip, tip]);
        if endpoint {
            run.push([mid - join, joint, flank]);
        }
        run.push([mid - half, high, 0.]);
    }
    if !near {
        return None;
    }
    run.push([left, high, 0.]);
    pieces.push(run);
    for part in &mut pieces {
        let count = part.len();
        let end = part[count - 1];
        if mirror {
            for j in (0..count).rev() {
                let [x, y, _] = part[j];
                let k = if j > 0 { part[j - 1][2] } else { 0. };
                if y == low && j == count - 1 {
                    part[j][2] = k;
                } else if y != low {
                    part.push([x, low - (y - low), k]);
                }
            }
        } else {
            if end[1] != low {
                part.push([end[0], low, 0.]);
            }
            if part[0][1] != low {
                part.push([part[0][0], low, 0.]);
            }
        }
    }
    Some((pieces, preserved, cost))
}

pub(super) fn erode(
    p: &Polyline,
    d: f64,
    eps: f64,
    origin: [f64; 2],
) -> Option<Result<Rings, String>> {
    if let Some(result) = recesses(p, d, eps, origin) {
        return Some(result);
    }
    if let Some(result) = opposed(p, d, origin).transpose() {
        return Some(result);
    }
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
