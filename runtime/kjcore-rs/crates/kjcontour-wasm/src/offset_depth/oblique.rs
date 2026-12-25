//! Coarse-grid fillets for nearly touching oblique rectangles.
//! Fit extra transition arcs around every rounded corner. Prefer parallel
//! sides. For a narrow family of 3:4 frames we can also tilt the sides.
//! Both paths must satisfy support and area budgets and exact translation.
use super::super::Frame;
use super::{
    exact_product, exact_sum, stable_area, straight_runs, PlineSource, PlineSourceMut, Polyline,
    Rings,
};

struct Grid<'a> {
    input: &'a [Polyline],
    base: &'a Rings,
    origin: [f64; 2],
    distance: f64,
    eps: f64,
    step: f64,
    h: f64,
}

pub(super) fn fit(
    input: &[Polyline],
    base: &Rings,
    origin: [f64; 2],
    distance: f64,
    eps: f64,
    step: f64,
) -> Option<Rings> {
    if step < eps {
        return None;
    }
    let grid = Grid {
        input,
        base,
        origin,
        distance,
        eps,
        step,
        h: distance.abs().next_up(),
    };
    grid.parallel().or_else(|| grid.tilt())
}

const PSI: f64 = 0.05;
fn radial_lift(count: f64, loss: f64, h: f64, mass: f64) -> f64 {
    (loss / h + (8. / 3.) * PSI * mass) / (count * (std::f64::consts::TAU - (8. / 3.) * PSI))
}

impl Grid<'_> {
    fn parallel(&self) -> Option<Rings> {
        let Self {
            input,
            base,
            distance,
            eps,
            step,
            h,
            ..
        } = *self;
        let pad = 4096. * f64::EPSILON * h;
        if h.fract() != 0. || h > 128. || step > 4. * eps || eps > h * 1e-6 {
            return None;
        }
        let unit = step / h;
        if unit <= 4. * pad || unit >= eps {
            return None;
        }
        // Source rectangles cannot intersect. Only move an outermost rounded
        // shell outwards if it contains every other source boundary.
        let top = (0..input.len()).max_by(|&i, &j| {
            stable_area(&input[i])
                .abs()
                .total_cmp(&stable_area(&input[j]).abs())
        })?;
        if base[top].1 {
            return None;
        }
        let count = base.iter().filter(|r| r.0.vertex_count() == 8).count();
        if count == 0 {
            return None;
        }
        let mut loss = 0.;
        for (i, (r, _, _)) in base.iter().enumerate() {
            if i != top && r.vertex_count() == 8 {
                loss += unit * input[i].path_length();
            }
        }
        let mut mass = unit * count as f64;
        let mut flare = 0;
        if base[top].0.vertex_count() == 8 {
            for (i, p) in input.iter().enumerate() {
                let a = p.at(0);
                if i != top
                    && !crate::arrangement_span::inside_with_level([a.x, a.y], &input[top], &mut 4)
                        .ok()?
                {
                    return None;
                }
            }
            let total = std::f64::consts::TAU * h * count as f64;
            let per = unit * input[top].path_length();
            let n = (((loss - 0.1 * eps * total) / per)
                .floor()
                .min((0.82 * eps / unit).floor()) as i32)
                .max(0);
            flare = if loss <= 0.90 * eps * total {
                0
            } else if n == 0 {
                1
            } else {
                2 * n
            };
            loss -= 0.5 * flare as f64 * per;
            mass -= unit * (1. + 0.5 * flare as f64);
        }

        let lift = radial_lift(count as f64, loss, h, mass);
        if !(lift > pad && lift < eps) {
            return None;
        }
        let mut arc = Bridge::new(h, step, h, lift, None)?;
        let mut rings = Vec::new();
        for (i, (p, hole, _)) in base.iter().enumerate() {
            if p.vertex_count() == 4 {
                rings.push((p.clone(), *hole, 2. * (h - distance.abs())));
                continue;
            }
            let mut q = Polyline::new_closed();
            let sign = if *hole { -1. } else { 1. };
            for j in 0..4 {
                let c = input[i].at(j);
                for d in [0, 1] {
                    let a = exact_sum(p.at(2 * j + d).x, -c.x)?;
                    let b = exact_sum(p.at(2 * j + d).y, -c.y)?;
                    if a.fract() != 0.
                        || b.fract() != 0.
                        || a.abs().max(b.abs()) >= h
                        || a * a + b * b != h * h
                    {
                        return None;
                    }
                    let m = if i != top {
                        1
                    } else if flare == 1 {
                        if a.abs() > b.abs() {
                            -1
                        } else {
                            0
                        }
                    } else {
                        -flare / 2
                    };

                    arc.append(&mut q, [c.x, c.y], [a, b], d, sign, -m as f64)?;
                }
            }
            rings.push((q, *hole, 0.));
        }
        if !straight_runs(input, &rings, eps) {
            return None;
        }
        self.finish(arc, rings, pad)
    }

    fn tilt(&self) -> Option<Rings> {
        let Self {
            input,
            base,
            distance,
            eps,
            step,
            h,
            ..
        } = *self;
        let m = step / 5.;
        if distance >= 0. || 4.1 * m >= eps || eps > 1e-6 * h || 8192. * f64::EPSILON * h > 0.01 * m
        {
            return None;
        }
        let f = Frame::new(&input[0])?;
        let mut order: Vec<_> = (0..input.len()).collect();
        order.sort_by(|&a, &b| {
            stable_area(&input[b])
                .abs()
                .total_cmp(&stable_area(&input[a]).abs())
        });
        // Check the stack hypothesis and exact width of all approaching bands.
        let mut last: Option<[f64; 4]> = None;
        let mut loss = 0.;
        let mut gain = 0.;
        let mut can_split = true;
        let mut count = 0.;
        for (depth, &i) in order.iter().enumerate() {
            let mut p = input[i].clone();
            f.convert(&mut p, false)?;
            let mut s = [f64::NEG_INFINITY; 4];
            for a in p.iter_vertexes() {
                for (l, v) in s.iter_mut().zip([a.x, -a.x, a.y, -a.y]) {
                    *l = l.max(v);
                }
            }
            if let Some(prev) = last {
                for (v, w) in prev.into_iter().zip(s) {
                    if exact_sum(v, -w)? != 2. * h {
                        return None;
                    }
                }
            }
            last = Some(s);
            if base[i].1 != (depth % 2 == 1) {
                return None;
            }
            for l in [exact_sum(s[0], s[1])?, exact_sum(s[2], s[3])?] {
                if l < 4. * h || l > 40. * h {
                    return None;
                }
                if base[i].1 {
                    // A near-end grid level would be ambiguous at integer ratios.
                    // Avoid that range in this bounded construction.
                    if l != 4. * h && l != 5. * h && l < 8. * h {
                        return None;
                    }
                    loss += l * m;
                    if l < 8. * h {
                        can_split = false
                    }
                    let t = (2.75 / 7.) * (l + 2. * h) - h;
                    gain += m * (6. * t - 2. * l);
                }
            }
            if base[i].1 {
                count += 1.;
            }
        }
        if count == 0. {
            return None;
        }

        for (mode, split) in [(1., false), (-1., false), (-1., true)] {
            if split && !can_split {
                continue;
            }
            let total = loss + count * 4. * h * m * mode - if split { gain } else { 0. };
            let mass = count * m * (1. - mode) * 0.5;

            let lift = radial_lift(count, total, h, mass);
            if lift <= 0. || lift >= eps {
                continue;
            }
            if let Some(rings) = self.tilted_stack(m, mode, split, lift) {
                return Some(rings);
            }
        }
        None
    }

    fn tilted_stack(&self, m: f64, mode: f64, split: bool, lift: f64) -> Option<Rings> {
        let Self { input, base, h, .. } = *self;
        let step = 5. * m;
        let pad = 8192. * h * f64::EPSILON;
        let lattice = 5. * step;
        let mut arc = Bridge::new(h, step, 5., lift, Some((m, split)))?;
        let mut rings = Vec::new();
        for (idx, (p, hole, _)) in base.iter().enumerate() {
            let mut q = Polyline::new_closed();
            let mut src = input[idx].clone();
            if *hole {
                src.invert_direction_mut();
            }
            // A moved sharp vertex has components 4m and -3m or the
            // opposites. Projecting to the ideal rectangle costs at most 4m.
            // In reverse, interpolate from that vertex along the edge removing
            // the inward component. Edge length >=2h limits the extra error to
            // 8m*4m/(2h), within the 0.1m reserve (step < 1.23 eps).
            let free = !*hole
                && input
                    .iter()
                    .all(|s| stable_area(s).abs() >= stable_area(&src).abs());
            for j in 0..4 {
                let c = src.at(j);
                let prev = src.at((j + 3) % 4);
                let next = src.at((j + 1) % 4);
                let dx = exact_sum(c.x, -prev.x)?;
                let dy = exact_sum(c.y, -prev.y)?;
                let len = dx.hypot(dy);
                let a = (dy * 5. / len).round();
                let b = (-dx * 5. / len).round();
                if a * a + b * b != 25.
                    || (4. * a + 3. * b).abs() % 25. != 0.
                    || exact_product(len, a)? != exact_product(5., dy)?
                    || exact_product(len, -b)? != exact_product(5., dx)?
                {
                    return None;
                }
                if !*hole {
                    let scale = if free { 0. } else { mode * step / 25. };
                    let sx = scale * (4. * a + 3. * b);
                    let sy = scale * (4. * b - 3. * a);
                    if !free && sx.abs() + sy.abs() != step {
                        return None;
                    }
                    let t = p.at(j);
                    q.add(exact_sum(t.x, sx)?, exact_sum(t.y, sy)?, 0.);
                    continue;
                }
                let following = (next.x - c.x).hypot(next.y - c.y);
                for d in [0, 1] {
                    let (ax, ay, l, shift) = if d == 0 {
                        (a, b, len, 4. * mode)
                    } else {
                        (-b, a, following, -3. * mode)
                    };
                    let level = if shift > 0. {
                        shift - (7. * h / (l + 2. * h)).floor() - 1.
                    } else {
                        shift + (7. * h / (l + 2. * h)).ceil() - 1.
                    };

                    arc.append(&mut q, [c.x, c.y], [ax, ay], d, 1., level)?;
                }
                if split {
                    let t = (((2.75 / 7.) * (following + 2. * h) - h) / lattice).round() * step;
                    let u = exact_sum(-exact_product(b, h / 5.)?, -exact_product(a, t)?)?;
                    let v = exact_sum(exact_product(a, h / 5.)?, -exact_product(b, t)?)?;
                    q.add(exact_sum(c.x, u)?, exact_sum(c.y, v)?, 0.);
                }
            }
            rings.push((q, *hole, 0.));
        }

        self.finish(arc, rings, pad)
    }

    fn finish(&self, arc: Bridge, mut rings: Rings, pad: f64) -> Option<Rings> {
        let Self {
            origin,
            eps,
            distance,
            h,
            ..
        } = *self;
        let split = matches!(arc.tilt, Some((_, true)));
        let block = if split { 5 } else { 4 };
        let b = fit_area(self.base, &mut rings, distance, block, arc.tilt.is_some())?;
        let cost = arc.support(distance, pad, b)?;
        for (p, hole, used) in &mut rings {
            if arc.tilt.is_some() && *hole {
                // Each joining straight chord goes forward, with at most 8m
                // normal drift over a run longer than h. Check the optional knot.
                for j in 0..4 {
                    let a = p.at(block * j + 3);
                    let c = p.at(block * ((j + 1) % 4));
                    let b = if split { p.at(block * j + 4) } else { c };
                    let u = b.x - a.x;
                    let v = b.y - a.y;
                    if u.hypot(v) < h {
                        return None;
                    }
                    if split {
                        let x = c.x - b.x;
                        let y = c.y - b.y;
                        if x.hypot(y) < h || u * y - v * x <= pad * h {
                            return None;
                        }
                    }
                }
                p.invert_direction_mut();
            }
            if arc.tilt.is_some() || p.vertex_count() == 16 {
                *used = (cost + pad).next_up();
            }
            if !used.is_finite() || *used > eps {
                return None;
            }
            for a in p.iter_vertexes() {
                exact_sum(a.x, origin[0])?;
                exact_sum(a.y, origin[1])?;
            }
        }
        Some(rings)
    }
}

struct Bridge {
    h: f64,
    step: f64,
    normal_length: f64,
    lift: f64,
    tilt: Option<(f64, bool)>,
    x: f64,
    y: f64,
    alpha: f64,
    sides: Vec<(f64, f64, f64)>,
}

impl Bridge {
    fn new(
        h: f64,
        step: f64,
        normal_length: f64,
        lift: f64,
        tilt: Option<(f64, bool)>,
    ) -> Option<Self> {
        let lattice = normal_length * step;
        // A sublattice of step normal_length*ULP is exactly representable after any of
        // the four source rotations. Choose a point close to the desired radius.
        let r = h + lift;
        let mut best = f64::INFINITY;
        let mut point = None;
        for j in -640..=640 {
            let y = ((r * PSI.sin() / lattice).round() + j as f64) * lattice;
            let x = (((r * r - y * y).sqrt() / lattice).round()) * lattice;
            let err = (x.hypot(y) - r).abs();
            if err < best {
                best = err;
                point = Some((x, y))
            }
        }
        let (x, y) = point?;
        if !(x > y && y > 0.04 * h && y < 0.06 * h) {
            return None;
        }
        let alpha = y.atan2(x);

        Some(Self {
            h,
            step,
            normal_length,
            lift,
            tilt,
            x,
            y,
            alpha,
            sides: Vec::new(),
        })
    }

    // Each half corner has one short transition and one endpoint of
    // the central arc. The same lattice equations handle either orientation.
    fn append(
        &mut self,
        q: &mut Polyline,
        c: [f64; 2],
        normal: [f64; 2],
        d: usize,
        sign: f64,
        level: f64,
    ) -> Option<()> {
        let Self {
            h,
            step,
            normal_length: n,
            lift,
            x,
            y,
            alpha,
            ..
        } = *self;
        let [a, b] = normal;
        let unit = self.tilt.map_or(step / n, |s| s.0);
        let dir = if d == 0 { sign } else { -sign };
        // Find the first tangential slide giving the requested projection.
        let den = (n * n) as i64;
        let trial = (3e-5 * h / unit).round() as i64;
        let (a0, b0, l) = (a as i64, b as i64, level as i64);
        let (dx, dy, t) = (trial..trial + den).find_map(|n| {
            let s = n * dir as i64;
            let u = a0 * l - b0 * s;
            let v = b0 * l + a0 * s;
            (u % den == 0 && v % den == 0).then_some((
                (u / den) as f64 * step,
                (v / den) as f64 * step,
                n as f64 * unit,
            ))
        })?;

        if exact_product(h / n, n)? != h {
            return None;
        }
        let dx = exact_sum(exact_product(a, h / n)?, dx)?;
        let dy = exact_sum(exact_product(b, h / n)?, dy)?;
        let z = h + level * unit;
        let limit = if self.tilt.is_some() { 0.001 } else { 0.02 };
        let mid = (z - x).atan2(y - t);
        let k = ((alpha - 0.3 * (lift - level * unit) / h / alpha - mid) * 0.5).tan();
        if !(k > 0.005 && k < 0.03 && t > 0. && t < limit * h) {
            return None;
        }
        self.sides.push((z, t, k));
        let (sx, sy) = (x / n, y / n);
        if exact_product(sx, n)? != x || exact_product(sy, n)? != y {
            return None;
        }
        let wx = exact_sum(exact_product(a, sx)?, -exact_product(dir * b, sy)?)?;
        let wy = exact_sum(exact_product(b, sx)?, exact_product(dir * a, sy)?)?;
        let mut add = |u, v, k| {
            q.add(exact_sum(c[0], u)?, exact_sum(c[1], v)?, sign * k);
            Some(())
        };
        if d == 0 {
            add(dx, dy, k)?;
            add(wx, wy, 0.38)?
        } else {
            add(wx, wy, k)?;
            add(dx, dy, 0.)?
        }

        Some(())
    }
    fn support(&self, distance: f64, pad: f64, b: f64) -> Option<f64> {
        let Self { x, y, h, .. } = *self;
        let m = self.tilt.map_or(0., |s| s.0);
        let mut cost = 4.1 * m;
        let center = (x + y) * 0.5 - (x - y) * (1. - b * b) / (4. * b);
        if !(x - center > pad && y - center > pad) {
            return None;
        }
        let radius = (x - center).hypot(y - center);
        cost = cost
            .max((center + radius - distance.abs()).abs())
            .max((center * std::f64::consts::SQRT_2 + radius - distance.abs()).abs())
            .max((x.hypot(y) - distance.abs()).abs());
        for &(a, t, k) in &self.sides {
            let ratio = (1. - k * k) / (4. * k);
            let cx = (a + x) * 0.5 - ratio * (y - t);
            let cy = (t + y) * 0.5 + ratio * (x - a);
            // The tilted straight support has normal slope at most 8m/h.
            // Require the adjacent tangent to turn strictly beyond it. The
            // support on the straight-to-arc wedge is an endpoint projection.
            // Near the axis its additional lower loss is at most 8m*t/h plus
            // 64m^2/h, below 0.1m because t < 0.001h and eps <= 1e-6 h.
            if !(cx > pad
                && cy > pad
                && if self.tilt.is_some() {
                    (t - cy) * h > 8. * m * (a - cx) + pad * h
                } else {
                    t - cy > pad
                }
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

        Some(cost)
    }
}

// Tilted stacks are built entirely counterclockwise. Restore the sign
// of each hole when accumulating the signed area and reverse it at exit.
fn fit_area(
    base: &Rings,
    rings: &mut Rings,
    distance: f64,
    block: usize,
    tilted: bool,
) -> Option<f64> {
    let target = base.iter().map(|r| stable_area(&r.0)).sum::<f64>();
    let set = |out: &mut Rings, b: f64| {
        for (p, hole, _) in out {
            if p.vertex_count() == 4 {
                continue;
            }
            for j in (1..4 * block).step_by(block) {
                let a = p.at(j);
                p.set(j, a.x, a.y, if *hole && !tilted { -b } else { b });
            }
        }
    };
    let (mut lo, mut hi) = (0.3, 0.42);
    let mut err = f64::INFINITY;
    let mut b = 0.;
    for _ in 0..52 {
        let k = (lo + hi) * 0.5;
        set(rings, k);
        let diff = rings
            .iter()
            .map(|r| {
                if tilted && r.1 {
                    -stable_area(&r.0)
                } else {
                    stable_area(&r.0)
                }
            })
            .sum::<f64>()
            - target;
        if diff.abs() < err {
            err = diff.abs();
            b = k
        }
        if diff * distance.signum() < 0. {
            lo = k
        } else {
            hi = k
        }
    }
    if err > 128. * f64::EPSILON * base.iter().map(|r| stable_area(&r.0).abs()).sum::<f64>() {
        return None;
    }
    set(rings, b);

    Some(b)
}

// Exact synthetic world_frames rows from the high-coordinate failure set.
// rot packs the four possible starting vertices in two bits per loop.
#[test]
fn oblique_world_offsets() {
    let cases = [
        (198, 4, 3, 2, -1, 0, -67, -99, 2),
        (199, 4, 3, 2, -1, 1, 66, -20, 1),
        (200, 4, 3, 3, 1, 0, 30, -67, 27),
        (201, 4, 3, 3, 1, 1, 79, -64, 62),
        (202, 4, 3, 3, -1, 0, 78, 7, 51),
        (203, 4, 3, 3, -1, 1, -6, 91, 44),
        (204, 4, 3, 4, 1, 0, 9, 64, 51),
        (205, 4, 3, 4, 1, 1, -75, 59, 231),
        (206, 4, 3, 4, -1, 0, 98, 98, 61),
        (207, 4, 3, 4, -1, 1, -27, -73, 49),
        (208, 4, 3, 5, 1, 0, 83, -36, 163),
        (209, 4, 3, 5, 1, 1, 32, 84, 529),
        (210, 4, 3, 5, -1, 0, 26, 70, 855),
        (211, 4, 3, 5, -1, 1, -78, 91, 179),
        (212, 4, 3, 6, 1, 0, 3, -49, 2766),
        (213, 4, 3, 6, 1, 1, -41, 1, 2491),
        (214, 4, 3, 6, -1, 0, -74, -68, 2858),
        (215, 4, 3, 6, -1, 1, -74, -31, 1358),
        (216, 4, 3, 7, 1, 0, -62, -69, 12343),
        (217, 4, 3, 7, 1, 1, 68, -59, 4107),
        (218, 4, 3, 7, -1, 0, -55, 66, 2013),
        (219, 4, 3, 7, -1, 1, 79, 23, 6660),
        (314, 8, -15, 4, 1, 0, -23, 65, 117),
        (315, 8, -15, 4, 1, 1, -52, -73, 29),
        (318, 8, -15, 5, 1, 0, 44, 13, 301),
        (319, 8, -15, 5, 1, 1, -56, 19, 576),
        (320, 8, -15, 5, -1, 0, -92, 70, 740),
        (321, 8, -15, 5, -1, 1, -62, 3, 237),
        (322, 8, -15, 6, 1, 0, -19, 92, 3435),
        (323, 8, -15, 6, 1, 1, -67, 18, 2113),
        (324, 8, -15, 6, -1, 0, 51, -20, 4010),
        (325, 8, -15, 6, -1, 1, -59, 60, 3860),
        (326, 8, -15, 7, 1, 0, -71, -50, 480),
        (327, 8, -15, 7, 1, 1, 4, -97, 8500),
        (328, 8, -15, 7, -1, 0, -90, -28, 5876),
        (329, 8, -15, 7, -1, 1, 67, 12, 10127),
        (432, -7, 24, 6, 1, 0, -87, -94, 3388),
        (433, -7, 24, 6, 1, 1, 83, -3, 3062),
        (436, -7, 24, 7, 1, 0, -49, 18, 16237),
        (437, -7, 24, 7, 1, 1, -3, 12, 11032),
        (438, -7, 24, 7, -1, 0, 90, -8, 8199),
        (439, -7, 24, 7, -1, 1, 95, -45, 11209),
        (546, 21, 20, 7, 1, 0, 68, -47, 5578),
        (547, 21, 20, 7, 1, 1, 65, -60, 9850),
    ];
    for (id, u, v, n, sign, width, cx, cy, rot) in cases {
        let h = (u as f64).hypot(v as f64);
        let distance = h.next_down() * sign as f64;
        let mut contours = Vec::new();
        let mut expected = 0.;
        for i in 0..n {
            let r = 2 * (n - i);
            let mut pts = [(-r, -r), (r + width, -r), (r + width, r), (-r, r)];
            if i % 2 == 1 {
                pts.reverse();
            }
            pts.rotate_left(((rot >> (2 * i)) & 3) as usize);
            contours.push(pts.map(|(x, y)| {
                [
                    901_000_000 + cx + u * x - v * y,
                    901_000_000 + cy + v * x + u * y,
                    0,
                ]
            }));
            let winding = if i % 2 == 0 { 1. } else { -1. };
            let d = distance * winding;
            let (a, b) = ((2 * r + width) as f64 * h, (2 * r) as f64 * h);
            expected += winding
                * if d > 0. {
                    a * b + 2. * d * (a + b) + std::f64::consts::PI * d * d
                } else {
                    (a + 2. * d) * (b + 2. * d)
                };
        }
        let req = serde_json::json!({"operation":"offset","distance":distance,"tolerance":1e-7,"contours":contours});
        let (bytes, code) = crate::evaluate(req.to_string().as_bytes(), true);
        let out: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(code, 0, "row {id}: {out}");
        assert_eq!(
            out["contours"].as_array().unwrap().len(),
            n as usize,
            "row {id}"
        );
        assert!(
            (out["area"].as_f64().unwrap() - expected).abs() <= 1e-7,
            "row {id}"
        );
        assert!(
            out["validation"]["maxTranslationError"].as_f64().unwrap() <= 1e-7,
            "row {id}"
        );
    }
}
