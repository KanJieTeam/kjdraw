//! Native booleans for disks represented by two opposing semicircles.
//! Classify the input disks independently of the proximity tolerance used to
//! stitch arbitrary arc arrangements. A narrow overlap need not be empty.
use super::*;

type Point = [f64; 2];
type Rings = Vec<(Polyline, bool, f64)>;

// A short, non-overlapping expansion ordered by increasing magnitude. Grow
// with error-free TwoSum and split each product with a fused multiply-add.
// The degree-four predicate is only evaluated for bounded input coordinates
// (see the exponent guard below). Square roots are deferred to construction.
#[derive(Clone, Default)]
pub(super) struct Expansion(Vec<f64>);

impl Expansion {
    pub(super) fn add(&mut self, mut x: f64) {
        if x == 0.0 {
            return;
        }
        let mut n = 0;
        for i in 0..self.0.len() {
            let a = self.0[i];
            let sum = a + x;
            let b = sum - a;
            let tail = a - (sum - b) + (x - b);
            if tail != 0.0 {
                self.0[n] = tail;
                n += 1;
            }
            x = sum;
        }
        self.0.truncate(n);
        if x != 0.0 {
            self.0.push(x);
        }
    }

    pub(super) fn plus(mut self, b: &Self, sign: f64) -> Self {
        for &x in &b.0 {
            self.add(sign * x);
        }
        self
    }

    pub(super) fn product(&self, b: &Self) -> Self {
        let mut p = Self::default();
        for &x in &self.0 {
            for &y in &b.0 {
                let high = x * y;
                p.add(x.mul_add(y, -high));
                p.add(high);
            }
        }
        p
    }

    pub(super) fn value(&self) -> f64 {
        self.0.iter().sum()
    }

    pub(super) fn terms(&self) -> &[f64] {
        &self.0
    }

    // One residual correction keeps a second significand through the
    // construction. Only take roots and divide after exact classification
    // establishes a positive discriminant and a nonzero centre distance.
    pub(super) fn refined_sqrt(&self) -> Self {
        let hi = self.value().sqrt();
        let square = hi * hi;
        let mut residual = self.clone();
        residual.add(-square);
        residual.add(-hi.mul_add(hi, -square));
        let mut root = Self(vec![hi]);
        root.add(residual.value() / (2.0 * hi));
        root
    }

    pub(super) fn refined_div(&self, divisor: &Self) -> Self {
        let v = divisor.value();
        let mut quotient = Self(vec![self.value() / v]);
        let residual = self.clone().plus(&quotient.product(divisor), -1.0);
        quotient.add(residual.value() / v);
        quotient
    }

    pub(super) fn norm2(v: &[Self; 2]) -> Self {
        v[0].product(&v[0]).plus(&v[1].product(&v[1]), 1.0)
    }
}

struct Disk {
    center: [Expansion; 2],
    radius2: Expansion,
}

impl Disk {
    fn new(p: &Polyline) -> Self {
        let (a, b) = (p.at(0), p.at(1));
        let half = |x: f64, y: f64| {
            let mut z = Expansion::default();
            z.add(x * 0.5);
            z.add(y * 0.5);
            z
        };
        Self {
            center: [half(a.x, b.x), half(a.y, b.y)],
            radius2: Expansion::norm2(&[half(a.x, -b.x), half(a.y, -b.y)]),
        }
    }

    fn at(&self, dir: Point, distance: f64) -> Point {
        std::array::from_fn(|i| dir[i].mul_add(distance, self.center[i].value()))
    }

    // Emit outgoing bulges. A major arc is split once at its axial extremum
    // so each piece is accepted by the native backend on the next edit.
    fn arc(
        &self,
        ring: &mut Polyline,
        start: Point,
        dir: Point,
        axial: f64,
        height: f64,
        sign: f64,
    ) -> Result<(), String> {
        let radius = self.radius2.value().sqrt();
        if axial >= 0.0 {
            let q = height / (radius + axial);
            if q < 1e-8 {
                return Err("Disk arc cannot preserve the native minimum bulge".into());
            }
            ring.add(start[0], start[1], sign * q.min(1.0));
        } else {
            let v = radius - axial;
            let q = sign * v / (v.hypot(height) + height);
            ring.add(start[0], start[1], q);
            let m = self.at(dir, radius);
            ring.add(m[0], m[1], q);
        }
        Ok(())
    }
}

pub(super) fn is_disk(p: &Polyline) -> bool {
    p.vertex_count() == 2 && p.at(0).bulge.abs() == 1.0 && p.at(1).bulge == p.at(0).bulge
}

fn supported(p: &Polyline) -> bool {
    // Coordinates are bounded above by 1e9. With exponent >= -180, half
    // coordinates are multiples of 2^-233, so all nonzero product residuals
    // through degree four stay normal (at least 2^-932).
    p.iter_vertexes()
        .flat_map(|v| [v.x, v.y])
        .all(|x| x == 0.0 || x.abs() >= 2.0_f64.powi(-180))
}

pub(super) type Front = ([Expansion; 2], Expansion);

// A shifted circle need not have any binary64 diameter with the
// requested centre and radius. Intersect its actual supports first.
// The two roots are left and right of the directed line of centres.
pub(super) fn front_chord(a: &Front, b: &Front) -> Option<Option<[Point; 2]>> {
    let disk = |(center, r): &Front| Disk {
        center: center.clone(),
        radius2: r.product(r),
    };
    let pair = Pair::from_disks(disk(a), disk(b));
    match pair.relation {
        1 => Some(None),
        3 => {
            let c = pair.refined_chord();
            Some(Some([c.p, c.m]))
        }
        _ => None,
    }
}

struct Triple {
    common: bool,
    // Signs of the third disk's power at the left and right intersections
    // of the first pair, in the same order as refined_chord.
    sides: [f64; 2],
}

// Pairwise overlap does not imply a common intersection. Minimize the
// maximum of the three powers |x-c|^2-r^2. The minimizer lies in the
// convex hull of the active centers. With just one or two active disks
// the minimum is negative by strict pairwise overlap. So an empty triple
// requires a radical center inside the triangle and positive common power.
fn classify_triple(a: &Front, b: &Front, c: &Front) -> Triple {
    let cross = |u: &[Expansion; 2], v: &[Expansion; 2]| {
        u[0].product(&v[1]).plus(&u[1].product(&v[0]), -1.)
    };
    let r2 = a.1.product(&a.1);
    let bisector = |q: &Front| {
        let u = std::array::from_fn(|i| q.0[i].clone().plus(&a.0[i], -1.));
        let h = Expansion::norm2(&u)
            .plus(&r2, 1.)
            .plus(&q.1.product(&q.1), -1.);
        (u, h)
    };
    let (u, h) = bisector(b);
    let (v, k) = bisector(c);
    let det = cross(&u, &v);
    // Solve 2 u.p = h and 2 v.p = k relative to a, without dividing.
    let p = [
        h.product(&v[1]).plus(&k.product(&u[1]), -1.),
        k.product(&u[0]).plus(&h.product(&v[0]), -1.),
    ];
    let denominator = det.clone().plus(&det, 1.);
    let x = cross(&p, &v);
    let y = cross(&u, &p);
    let interior = x.value() > 0.
        && y.value() > 0.
        && denominator
            .product(&det)
            .plus(&x, -1.)
            .plus(&y, -1.)
            .value()
            > 0.;
    let power = Expansion::norm2(&p)
        .plus(&r2.product(&denominator.product(&denominator)), -1.)
        .value();
    // With D=|u|² and delta=4Dr²-h², D times the third power at
    // either intersection is y +/- det*sqrt(delta). The product is
    // D*power. Its sign and the sum determine both signs without
    // rounding either intersection, including collinear centers.
    let sides = if power > 0. || det.value() == 0. {
        [y.value(); 2]
    } else if power < 0. {
        [-det.value(), det.value()]
    } else if y.value().is_sign_positive() == det.value().is_sign_positive() {
        [0., y.value()]
    } else {
        [y.value(), 0.]
    };
    Triple {
        common: !interior || power <= 0.,
        sides,
    }
}

// Each triangle boundary is a vector over the edges, one bit per
// unordered pair. Keep only independent boundaries: four disks with
// one common point have four filled triangles, but kill only three
// cycles. The largest supported family has 64 disks.
fn independent_triangle(
    basis: &mut [Option<Box<[u64; 64]>>],
    i: usize,
    j: usize,
    k: usize,
) -> bool {
    // This triangle is discovered when its last edge (i,j) is added.
    debug_assert!(k < j && j < i);
    let mut row = [0u64; 64];
    row[i] = (1 << j) | (1 << k);
    row[j] = 1 << k;
    for a in (1..=i).rev() {
        while row[a] != 0 {
            let b = row[a].trailing_zeros() as usize;
            let pivot = &mut basis[a * (a - 1) / 2 + b];
            let Some(prior) = pivot else {
                *pivot = Some(Box::new(row));
                return true;
            };
            for s in 1..=a {
                row[s] ^= prior[s];
            }
        }
    }
    false
}

pub(super) struct OffsetPlan {
    pub counts: (usize, usize),
    pub boundary: Option<Rings>,
}

// Enclose an oblique diameter's radius between two dyadic numbers. The
// initial approximation only chooses a grid point. Both ends are checked
// by exact squaring. A radius exceeds half the minimum edge length (5e-10),
// so the grid spacing is at least 2^-121 even for the smallest disk.
pub(super) fn bracket_radius(square: &Expansion) -> Option<(Expansion, f64)> {
    let high = square.value().sqrt();
    let step = f64::from_bits(high.to_bits() & (0x7ff << 52)) * 2.0_f64.powi(-90);
    let mut tail = square.refined_sqrt();
    tail.add(-high);
    let mut radius = Expansion(vec![high]);
    radius.add((tail.value() / step).round() * step);
    let residual = |delta: f64| {
        let mut bound = radius.clone();
        bound.add(delta);
        bound.product(&bound).plus(square, -1.).value()
    };
    if residual(0.) == 0. {
        return Some((radius, 0.));
    }
    (residual(-step) < 0. && residual(step) > 0.).then_some((radius, step))
}

// Disks expand as filled siblings or as holes in a shrinking
// shell. Every nonempty intersection is convex, so the union has the
// homology of its nerve. Count bounded gaps by the graph's cycle rank
// minus the rank of filled triangle boundaries. Higher intersections
// add no further relations in dimension one. Compare before rounding
// shifted radii, including when testing a triple for a common point.
pub(super) fn offset_plan(
    input: &[Polyline],
    distance: f64,
    eps: f64,
) -> Option<Result<OffsetPlan, String>> {
    if input.len() < 2 || input.len() > 64 || distance.abs() < 2.0_f64.powi(-180) {
        return None;
    }
    // Degree-six products for triples are multiples of 2^(-6*163).
    let mut triples_supported = distance.abs() >= 2.0_f64.powi(-110);
    let mut disks = Vec::new();
    let mut shell = None;
    let mut oblique = false;
    let mut errors = Vec::new();
    let mut shell_error = 0.;
    let uncertain = || Some(Err("Offset cannot certify an oblique disk contact".into()));
    for p in input {
        if !is_disk(p) || !supported(p) {
            return None;
        }
        let (a, b) = (p.at(0), p.at(1));
        triples_supported &= [a.x, a.y, b.x, b.y]
            .iter()
            .all(|&x| x == 0. || x.abs() >= 2.0_f64.powi(-110));
        let disk = Disk::new(p);
        let (mut r, error) = if a.y == b.y || a.x == b.x {
            let (x, y) = if a.y == b.y { (a.x, b.x) } else { (a.y, b.y) };
            let mut radius = Expansion::default();
            radius.add(0.5 * x.max(y));
            radius.add(-0.5 * x.min(y));
            (radius, 0.)
        } else {
            oblique = true;
            bracket_radius(&disk.radius2)?
        };
        r.add(a.bulge * distance);
        if r.value() <= 0. {
            return None;
        }
        let front = (disk.center, r);
        if a.bulge * distance > 0. {
            disks.push(front);
            errors.push(error);
        } else if distance > 0. || shell.replace(front).is_some() {
            return None;
        } else {
            shell_error = error;
        }
    }
    if disks.is_empty() || (distance < 0.) != shell.is_some() {
        return None;
    }
    let d2 = |a: &[Expansion; 2], b: &[Expansion; 2]| {
        Expansion::norm2(&std::array::from_fn(|i| a[i].clone().plus(&b[i], -1.)))
    };
    let mut links = vec![0u64; disks.len()];
    let mut components = disks.len();
    let mut groups: Vec<_> = (0..components).collect();
    let mut cycles = 0usize;
    let mut filled = 0;
    let mut basis = vec![None; disks.len() * (disks.len() - 1) / 2];
    let mut budget = 512usize;
    let mut near_contact = false;
    let mut extrema = vec![0u8; disks.len()];
    let mut separated = vec![0u8; disks.len()];
    let mut touches = Vec::new();
    for (i, (c, r)) in disks.iter().enumerate() {
        if let Some((outer, radius)) = &shell {
            let mut gap = radius.clone().plus(r, -1.);
            gap.add(-shell_error);
            gap.add(-errors[i]);
            let inside = gap.product(&gap).plus(&d2(c, outer), -1.).value();
            if gap.value() <= 0. || inside <= 0. {
                return None;
            }
            if inside <= 8. * eps * gap.value() {
                near_contact = true;
                separated[i] = 15;
            }
        }
        for (j, (q, s)) in disks[..i].iter().enumerate() {
            let reach = r.clone().plus(s, 1.);
            let margin = reach.product(&reach).plus(&d2(c, q), -1.).value();
            if errors[i] != 0. || errors[j] != 0. {
                // Test the endpoint least favourable to the candidate sign.
                let mut bound = reach.clone();
                bound.add(-margin.signum() * errors[i]);
                bound.add(-margin.signum() * errors[j]);
                let other = bound.product(&bound).plus(&d2(c, q), -1.).value();
                if margin == 0. || other.signum() != margin.signum() || other == 0. {
                    return uncertain();
                }
            }
            if margin.abs() <= 8. * eps * reach.value() {
                near_contact = true;
                // If a narrow axial gap is still open, keep the nearest
                // points explicitly. Rounding an entire shifted radius
                // first can move both of them onto the same coordinate.
                if margin <= 0. {
                    let mut axial = false;
                    for axis in 0..2 {
                        if c[1 - axis].clone().plus(&q[1 - axis], -1.).value() == 0. {
                            axial = true;
                            let side =
                                usize::from(c[axis].clone().plus(&q[axis], -1.).value() > 0.);
                            extrema[i] |= 1 << (2 * axis + side);
                            extrema[j] |= 1 << (2 * axis + 1 - side);
                            if margin == 0. {
                                touches.push((i, j));
                            } else {
                                separated[i] |= 1 << (2 * axis + side);
                                separated[j] |= 1 << (2 * axis + 1 - side);
                            }
                        }
                    }
                    if !axial && margin < 0. {
                        separated[i] = 15;
                        separated[j] = 15;
                    }
                }
            }
            if margin < 0. {
                continue;
            }
            if margin == 0. {
                if touches.last() != Some(&(i, j)) {
                    return None;
                }
                continue;
            }
            let mut shared = links[i] & links[j];
            while shared != 0 {
                let k = shared.trailing_zeros() as usize;
                shared &= shared - 1;
                if !triples_supported {
                    return None;
                }
                budget = budget.checked_sub(1)?;
                let common = classify_triple(&disks[i], &disks[j], &disks[k]).common;
                if errors[i] != 0. || errors[j] != 0. || errors[k] != 0. {
                    // Common intersection is monotone in all three radii.
                    let bound = |idx: usize| {
                        let mut front = disks[idx].clone();
                        front.1.add(if common { -errors[idx] } else { errors[idx] });
                        front
                    };
                    if classify_triple(&bound(i), &bound(j), &bound(k)).common != common {
                        return uncertain();
                    }
                }
                if common && independent_triangle(&mut basis, i, j, k) {
                    filled += 1;
                }
            }
            links[i] |= 1 << j;
            links[j] |= 1 << i;
            let (old, new) = (groups[i], groups[j]);
            if old == new {
                cycles += 1;
            } else {
                components -= 1;
                for k in &mut groups {
                    if *k == old {
                        *k = new;
                    }
                }
            }
        }
    }
    // A point contact between otherwise separate components retains
    // separate simple cycles. A pinch within one component needs a
    // separate decomposition and is outside this sweep.
    if touches.iter().any(|&(i, j)| groups[i] == groups[j]) {
        return None;
    }
    let cycles = cycles.checked_sub(filled)?;
    let counts = if shell.is_some() {
        (1 + cycles, components)
    } else {
        (components, cycles)
    };
    // Independent oblique disks can use two semicircles without a
    // rounded subdivision by the general clipping kernel.
    let boundary = if near_contact
        || (disks.len() == 2 && links[0] != 0)
        // Clipping coincident source endpoints can omit an entire
        // oblique branch. Construct the exposed arcs of a chain directly.
        || (links.iter().any(|&mask| mask != 0)
            && input.iter().enumerate().any(|(i, a)| {
                input[..i].iter().any(|b| relation(a, b) == Some(2))
            }))
        || (oblique && links.iter().all(|&mask| mask == 0))
    {
        exposed_fronts(
            &disks,
            &links,
            &extrema,
            &separated,
            &errors,
            shell.as_ref(),
        )
    } else {
        None
    };
    if let Some(rings) = &boundary {
        // Whole disks precede the stitched cycles. A merge elsewhere
        // in the same request does not relax their separation checks.
        let ids: Vec<_> = (0..links.len()).filter(|&i| links[i] == 0).collect();
        let start = usize::from(shell.is_some());
        let independent = &rings[start..start + ids.len()];
        for (k, (a, _, _)) in independent.iter().enumerate() {
            if shell.is_some() && relation(&rings[0].0, a) != Some(4) {
                return Some(Err("Offset cannot preserve strict disk containment".into()));
            }
            for (l, (b, _, _)) in independent[..k].iter().enumerate() {
                let (i, j) = (ids[k], ids[l]);
                let expected = if touches.contains(&(i, j)) { 2 } else { 1 };
                if relation(a, b) != Some(expected) {
                    return Some(Err(
                        "Offset cannot preserve disk separation or contact".into()
                    ));
                }
            }
        }
    }
    Some(Ok(OffsetPlan { counts, boundary }))
}

// Immediately after merging, the two reflex vertices of a disk union
// can be much closer to each other than the next outward displacement.
// Offsetting all four arcs independently can then stitch a spurious
// zero-area loop. Recover the two nearly complete circular supports
// only if the two halves of each agree to roundoff, and the new union
// is well separated from all other pairs and from the enclosing disk.
pub(super) fn continue_pairs(input: &[Polyline], distance: f64, eps: f64) -> Option<Rings> {
    let d = distance.abs();
    if d <= 128. * eps || !input.iter().any(|p| p.vertex_count() == 4) {
        return None;
    }
    let mut fronts = Vec::<Front>::new();
    let mut shell = None;
    let mut links = Vec::new();
    let separation = |a: &Front, b: &Front| {
        let delta = |i: usize| a.0[i].clone().plus(&b.0[i], -1.).value();
        delta(0).hypot(delta(1))
    };
    for p in input {
        if distance < 0. && is_disk(p) && p.at(0).bulge > 0. && shell.is_none() && supported(p) {
            let disk = Disk::new(p);
            let (mut radius, _) = bracket_radius(&disk.radius2)?;
            radius.add(-d);
            if radius.value() <= eps {
                return None;
            }
            shell = Some((disk.center, radius));
            continue;
        }
        if p.vertex_count() != 4
            || fronts.len() >= 64
            || p.iter_vertexes()
                .any(|v| v.bulge * distance.signum() < 0.99)
        {
            return None;
        }
        let across = |i| {
            let (a, b) = (p.at(i), p.at(i + 2));
            (a.x - b.x).hypot(a.y - b.y)
        };
        let first = usize::from(across(1) < across(0));
        let neck = across(first);
        if neck > d / 8. {
            return None;
        }
        let support = |i: usize| {
            let (a, b) = (p.at(i % 4), p.at((i + 1) % 4));
            let (x, y) = (b.x - a.x, b.y - a.y);
            let k = (1. - a.bulge * a.bulge) / (4. * a.bulge);
            let center = [(a.x + b.x) * 0.5 - y * k, (a.y + b.y) * 0.5 + x * k];
            let radius = x.hypot(y) * (1. + a.bulge * a.bulge) / (4. * a.bulge.abs());
            (center, radius)
        };
        let base = fronts.len();
        for i in [first, first + 2] {
            let ([x, y], r) = support(i);
            let ([u, v], s) = support(i + 1);
            let roundoff = 64. * f64::EPSILON * (x.abs() + y.abs() + r + d);
            if roundoff > eps / 16.
                || (x - u).hypot(y - v) + (r - s).abs() > roundoff
                || neck > r / 64.
                || d > r
            {
                return None;
            }
            let mut radius = Expansion(vec![r]);
            radius.add(d);
            let front = ([x, y].map(|t| Expansion(vec![t])), radius);
            if fronts[..base].iter().any(|prior| {
                separation(&front, prior) <= front.1.value() + prior.1.value() + 8. * eps
            }) {
                return None;
            }
            fronts.push(front);
        }
        let (a, b) = (&fronts[base], &fronts[base + 1]);
        let overlap = a.1.value() + b.1.value() - separation(a, b);
        if overlap < d || overlap > 3. * d {
            return None;
        }
        links.extend([1u64 << (base + 1), 1u64 << base]);
    }
    if (distance < 0.) != shell.is_some() {
        return None;
    }
    if let Some(outer) = &shell {
        if fronts
            .iter()
            .any(|p| separation(outer, p) + p.1.value() + 8. * eps >= outer.1.value())
        {
            return None;
        }
    }
    let result = exposed_fronts(
        &fronts,
        &links,
        &[0; 64],
        &[0; 64],
        &[0.; 64],
        shell.as_ref(),
    )?;
    let holes = result.iter().filter(|p| p.1).count();
    (result.len() == input.len() && holes == if distance < 0. { fronts.len() / 2 } else { 0 })
        .then_some(result)
}

// A near-tangent pair can seal a large pocket. Do not allow a proximity
// stitch to join its two distinct intersections. Build each node once,
// sweep the covered angular intervals, then trace by shared node index.
fn exposed_fronts(
    fronts: &[Front],
    links: &[u64],
    extrema: &[u8],
    separated: &[u8],
    errors: &[f64],
    shell: Option<&Front>,
) -> Option<Rings> {
    let mut output = Vec::new();
    // At an open gap, nearest rounding of both endpoints can create a
    // spurious tangency. Round towards each disk's interior instead.
    // A true contact keeps the common nearest-representable endpoint.
    let extremum = |(center, r): &Front, bit: usize, strict: u8, error: f64| {
        let axis = bit / 2;
        let side = if bit % 2 == 0 { 1. } else { -1. };
        let mut value = center[axis].clone().plus(r, side);
        if strict & (1 << bit) != 0 {
            value.add(-side * error);
            let x = value.value();
            value.add(-x);
            if side * value.value() < 0. {
                return if side > 0. {
                    x.next_down()
                } else {
                    x.next_up()
                };
            }
            return x;
        }
        value.value()
    };
    let whole = |front: &Front, hole: bool, axis: usize, strict: u8, error: f64| {
        let mut p = Polyline::new_closed();
        for bit in [2 * axis + 1, 2 * axis] {
            let mut point = front.0.each_ref().map(Expansion::value);
            point[axis] = extremum(front, bit, strict, error);
            p.add(point[0], point[1], if hole { -1. } else { 1. });
        }
        (p, hole, 0.)
    };
    if let Some(outer) = shell {
        output.push(whole(outer, false, 0, 0, 0.));
    }
    let mut nodes = Vec::new();
    let mut visibility = Vec::new();
    let mut cuts = vec![Vec::new(); fronts.len()];
    let mut cover = vec![0i32; fronts.len()];
    let disk = |i: usize| Disk {
        center: fronts[i].0.clone(),
        radius2: fronts[i].1.product(&fronts[i].1),
    };
    for (i, &neighbors) in links.iter().enumerate() {
        if neighbors == 0 {
            // Two semicircles represent an exact disk. Introducing four
            // rounded quarter-arc bulges can turn simultaneous horizontal
            // and vertical tangencies into tiny overlaps. When all gaps
            // are strict, round both diameter ends into the disk.
            let strict = if separated[i] != 0 && separated[i] == extrema[i] {
                15
            } else {
                separated[i]
            };
            output.push(whole(
                &fronts[i],
                shell.is_some(),
                usize::from(extrema[i] & 3 == 0 && extrema[i] & 12 != 0),
                strict,
                errors[i],
            ));
            continue;
        }
        for (bit, angle) in [0., PI, PI * 0.5, -PI * 0.5].into_iter().enumerate() {
            if extrema[i] & (1 << bit) == 0 {
                continue;
            }
            let (center, _) = &fronts[i];
            let axis = bit / 2;
            let mut point = center.each_ref().map(Expansion::value);
            point[axis] = extremum(&fronts[i], bit, separated[i], errors[i]);
            cuts[i].push((angle, nodes.len(), 0));
            nodes.push(point);
        }
        for j in 0..i {
            if neighbors & (1 << j) == 0 {
                continue;
            }
            let pair = Pair::from_disks(disk(i), disk(j));
            if pair.relation != 3 {
                return None;
            }
            let chord = pair.refined_chord();
            let p = nodes.len();
            nodes.extend([chord.p, chord.m]);
            let mut exposed = [true; 2];
            let mut shared = links[i] & links[j];
            while shared != 0 {
                let k = shared.trailing_zeros() as usize;
                shared &= shared - 1;
                let triple = classify_triple(&fronts[i], &fronts[j], &fronts[k]);
                for (visible, side) in exposed.iter_mut().zip(triple.sides) {
                    if side == 0. {
                        return None;
                    }
                    *visible &= side > 0.;
                }
            }
            visibility.push((p, exposed));
            for (index, start, end) in [(i, p + 1, p), (j, p, p + 1)] {
                let [x, y] = fronts[index].0.each_ref().map(Expansion::value);
                let angle = |k: usize| (nodes[k][1] - y).atan2(nodes[k][0] - x);
                let (a, b) = (angle(start), angle(end));
                cuts[index].push((a, start, 1));
                cuts[index].push((b, end, -1));
                cover[index] += i32::from(a > b);
            }
        }
    }
    let mut edges = vec![None; nodes.len()];
    for (i, events) in cuts.iter_mut().enumerate() {
        events.sort_by(|a, b| a.0.total_cmp(&b.0));
        let [x, y] = fronts[i].0.each_ref().map(Expansion::value);
        let r = fronts[i].1.value();
        let guard = 64. * f64::EPSILON * (1. + (x.abs() + y.abs()) / r);
        let mut depth = cover[i];
        for (k, &(a, start, delta)) in events.iter().enumerate() {
            let (b, end, _) = events[(k + 1) % events.len()];
            let sweep = if k + 1 == events.len() {
                b - a + 2. * PI
            } else {
                b - a
            };
            // Do not guess the order at simultaneous events.
            if sweep <= guard {
                return None;
            }
            depth += delta;
            if depth == 0 {
                if edges[start].is_some() {
                    return None;
                }
                let mid = (sweep > PI).then(|| {
                    let t = a + sweep * 0.5;
                    [r.mul_add(t.cos(), x), r.mul_add(t.sin(), y)]
                });
                let bulge = (sweep / if mid.is_some() { 8. } else { 4. }).tan();
                edges[start] = Some((end, mid, bulge));
            }
        }
    }
    // Reject an angular ordering that omits an exposed intersection
    // or promotes one hidden inside another disk.
    for (p, expected) in visibility {
        if [edges[p].is_some(), edges[p + 1].is_some()] != expected {
            return None;
        }
    }
    for start in 0..edges.len() {
        if edges[start].is_none() {
            continue;
        }
        let mut p = Polyline::new_closed();
        let mut at = start;
        loop {
            let (end, mid, bulge) = edges[at].take()?;
            p.add(nodes[at][0], nodes[at][1], bulge);
            if let Some([x, y]) = mid {
                p.add(x, y, bulge);
            }
            at = end;
            if at == start {
                break;
            }
        }
        if shell.is_some() {
            p.invert_direction_mut();
        }
        let area = stable_area(&p);
        if !area.is_finite() || area == 0. {
            return None;
        }
        output.push((p, area < 0., 0.));
    }
    Some(output)
}

struct Pair {
    a: Disk,
    b: Disk,
    delta: [Expansion; 2],
    d2: Expansion,
    dr: Expansion,
    discriminant: Expansion,
    relation: i8,
}

struct Chord {
    p: Point,
    m: Point,
    u: Point,
    ea: f64,
    eb: f64,
    h: f64,
}

impl Pair {
    // The smallest of d, h and the smaller radius sets the local feature
    // scale. Escalate before construction if its squared ratio to the larger
    // radius falls below a conditioning floor, or if an allowance for 64
    // rounding steps at the larger scale consumes that fraction of eps.
    // This dispatch rule leaves all post-construction checks in force.
    fn requires_refinement(&self, eps: f64) -> bool {
        let r2 = self.a.radius2.value();
        let s2 = self.b.radius2.value();
        let large = r2.max(s2);
        let d2 = self.d2.value();
        let guard = large * (64.0 * f64::EPSILON * large.sqrt() / eps).max(1.0 / 65536.0);
        d2 <= guard || r2.min(s2) <= guard || self.discriminant.value() <= 4.0 * d2 * guard
    }

    fn ordinary_chord(&self) -> Chord {
        let Self {
            a,
            b,
            delta,
            d2,
            dr,
            discriminant,
            ..
        } = self;
        let d = d2.value().sqrt();
        let h = discriminant.value().sqrt() / (2.0 * d);
        let u = [delta[0].value() / d, delta[1].value() / d];
        let back = [-u[0], -u[1]];
        let ea = d2.clone().plus(dr, 1.0).value() / (2.0 * d);
        let eb = d2.clone().plus(dr, -1.0).value() / (2.0 * d);
        let foot = if dr.value() == 0.0 {
            // Equal radii make the exact mid-point independent of operand order.
            std::array::from_fn(|i| a.center[i].clone().plus(&b.center[i], 1.0).value() * 0.5)
        } else if ea.abs() <= eb.abs() {
            a.at(u, ea)
        } else {
            b.at(back, eb)
        };
        let chord = |v: f64| [(-u[1]).mul_add(v, foot[0]), u[0].mul_add(v, foot[1])];
        let (p, m) = (chord(h), chord(-h));

        Chord { p, m, u, ea, eb, h }
    }

    fn refined_chord(&self) -> Chord {
        let d = self.d2.refined_sqrt();
        let twice_distance = Expansion::default().plus(&d, 2.0);
        let h = self
            .discriminant
            .refined_sqrt()
            .refined_div(&twice_distance);
        let ea = self
            .d2
            .clone()
            .plus(&self.dr, 1.0)
            .refined_div(&twice_distance);
        let eb = self
            .d2
            .clone()
            .plus(&self.dr, -1.0)
            .refined_div(&twice_distance);
        let u = self.delta.each_ref().map(|v| v.refined_div(&d));
        let mut p = [0.0; 2];
        let mut m = [0.0; 2];
        for i in 0..2 {
            // Choose the nearer axial origin symmetrically in the operands.
            // Avoid rounding the foot or perpendicular before combining them.
            let foot = if self.dr.value() == 0.0 {
                let sum = self.a.center[i].clone().plus(&self.b.center[i], 1.0);
                Expansion::default().plus(&sum, 0.5)
            } else if self.dr.value() < 0.0 {
                self.a.center[i].clone().plus(&u[i].product(&ea), 1.0)
            } else {
                self.b.center[i].clone().plus(&u[i].product(&eb), -1.0)
            };
            let normal = u[1 - i].product(&h);
            let sign = if i == 0 { -1.0 } else { 1.0 };
            p[i] = foot.clone().plus(&normal, sign).value();
            m[i] = foot.plus(&normal, -sign).value();
        }
        Chord {
            p,
            m,
            u: u.map(|v| v.value()),
            ea: ea.value(),
            eb: eb.value(),
            h: h.value(),
        }
    }

    fn new(pa: &Polyline, pb: &Polyline) -> Self {
        Self::from_disks(Disk::new(pa), Disk::new(pb))
    }

    fn from_disks(a: Disk, b: Disk) -> Self {
        let delta: [Expansion; 2] =
            std::array::from_fn(|i| b.center[i].clone().plus(&a.center[i], -1.0));
        let d2 = Expansion::norm2(&delta);
        let dr = a.radius2.clone().plus(&b.radius2, -1.0);
        // 4*d^2*h^2 = 4*r^2*s^2 - (d^2 - r^2 - s^2)^2. The sign distinguishes
        // two intersections from contact, containment and separation exactly.
        let q = d2.clone().plus(&a.radius2, -1.0).plus(&b.radius2, -1.0);
        let rs = a.radius2.product(&b.radius2);
        let discriminant = Expansion::default()
            .plus(&rs, 4.0)
            .plus(&q.product(&q), -1.0);
        let sign = discriminant.value();

        let relation = if sign > 0.0 {
            3
        } else if q.value() > 0.0 {
            if sign == 0.0 {
                2
            } else {
                1
            }
        } else if dr.value() == 0.0 {
            0
        } else {
            let kind = if sign == 0.0 { 5 } else { 4 };
            if dr.value() > 0.0 {
                kind
            } else {
                -kind
            }
        };
        Self {
            a,
            b,
            delta,
            d2,
            dr,
            discriminant,
            relation,
        }
    }
}

// If both diameters are horizontal (vertical), their endpoints already
// delimit the exact x (y) projections. Compare directly without recomputing
// centres or radii. A false result is inconclusive, including exact contact.
pub(super) fn separated(a: &Polyline, b: &Polyline) -> bool {
    if !is_disk(a) || !is_disk(b) {
        return false;
    }
    let (p, q, u, v) = (a.at(0), a.at(1), b.at(0), b.at(1));
    (p.y == q.y && u.y == v.y && (p.x.max(q.x) < u.x.min(v.x) || u.x.max(v.x) < p.x.min(q.x)))
        || (p.x == q.x
            && u.x == v.x
            && (p.y.max(q.y) < u.y.min(v.y) || u.y.max(v.y) < p.y.min(q.y)))
}

// A normal from a contact can go directly into the opposite component.
// It is not then evidence of an exposed offset. Require two supports
// through the exact arc midpoint and classify the displaced probe by
// disk parity. This exception never applies to an ordinary arc midpoint.
pub(super) fn occluded_contact(
    input: &[Polyline],
    a: PlineVertex,
    b: PlineVertex,
    delta: [f64; 2],
    distance: f64,
) -> bool {
    if input.len() < 2
        || delta
            .iter()
            .any(|&v| !v.is_finite() || (v != 0. && v.abs() < 2.0_f64.powi(-180)))
        || a.bulge.abs() != 1.
    {
        return false;
    }
    let Some(owner) = input
        .iter()
        .find(|p| is_disk(p) && supported(p) && p.iter_segments().any(|(u, v)| u == a && v == b))
    else {
        return false;
    };
    let mid = |x: f64, y: f64, u: f64, v: f64| {
        let mut value = Expansion::default();
        for n in [x, y, a.bulge * u, -a.bulge * v] {
            value.add(0.5 * n);
        }
        value
    };
    let contact = [mid(a.x, b.x, b.y, a.y), mid(a.y, b.y, a.x, b.x)];
    let probe = std::array::from_fn(|i| {
        let mut value = Expansion::default();
        value.add([a.x, a.y][i]);
        value.add(delta[i]);
        value
    });
    let mut hits = 0;
    // The owner winding gives the parity of its ancestors. Only rings
    // incident at the contact can change sides along the normal: every
    // other crossing would put the probe closer than d to that boundary.
    let mut filled = a.bulge < 0.;
    for p in input {
        if !is_disk(p) || !supported(p) {
            continue;
        }
        let disk = Disk::new(p);
        let power = |pt: &[Expansion; 2]| {
            let v = std::array::from_fn(|i| pt[i].clone().plus(&disk.center[i], -1.));
            Expansion::norm2(&v).plus(&disk.radius2, -1.).value()
        };
        if power(&contact) != 0. {
            continue;
        }
        hits += 1;
        filled ^= relation(owner, p) == Some(-5);
        let sign = power(&probe);
        if sign == 0. {
            return false;
        }
        filled ^= sign < 0.;
    }
    hits >= 2 && filled == (distance > 0.)
}

// 0 coincident, 1 disjoint, 2 externally tangent, 3 crossing,
// 4 strict containment, 5 internally tangent. Negative means B encloses A.
pub(super) fn relation(a: &Polyline, b: &Polyline) -> Option<i8> {
    if separated(a, b) {
        return Some(1);
    }
    (is_disk(a) && is_disk(b) && supported(a) && supported(b)).then(|| Pair::new(a, b).relation)
}

pub(super) fn boolean(
    plines: &[Polyline],
    operation: &str,
    eps: f64,
    level: &mut u8,
) -> Result<Option<Rings>, String> {
    let [pa, pb] = plines else { return Ok(None) };
    if !is_disk(pa) || !is_disk(pb) {
        return Ok(None);
    }
    if !supported(pa) || !supported(pb) {
        return Err("Disk predicate cannot preserve the input exponent range".into());
    }
    *level = (*level).max(3);
    let pair = Pair::new(pa, pb);
    let Pair {
        a, b, dr, relation, ..
    } = &pair;
    let relation = *relation;
    let outer = |p: &Polyline| (p.clone(), false, 0.0);
    if relation != 3 {
        if matches!(relation, 1 | 2) {
            return Ok(Some(match operation {
                "union" => vec![outer(pa), outer(pb)],
                "intersection" => vec![],
                "difference" => vec![outer(pa)],
                _ => return Ok(None),
            }));
        }
        let (large, small) = if dr.value() >= 0.0 {
            (pa, pb)
        } else {
            (pb, pa)
        };
        return Ok(Some(match operation {
            "union" => vec![outer(large)],
            "intersection" => vec![outer(small)],
            "difference" if dr.value() > 0.0 => {
                if stable_area(pa) - stable_area(pb) <= eps * eps {
                    return Err("Disk difference cannot preserve positive annular area".into());
                }
                let mut hole = pb.clone();
                hole.invert_direction_mut();
                vec![outer(pa), (hole, true, 0.0)]
            }
            "difference" => vec![],
            _ => return Ok(None),
        }));
    }
    let Chord { p, m, u, ea, eb, h } = if pair.requires_refinement(eps) {
        *level = (*level).max(4);
        pair.refined_chord()
    } else {
        pair.ordinary_chord()
    };
    let back = [-u[0], -u[1]];
    if (p[0] - m[0]).hypot(p[1] - m[1]) <= eps {
        return Err(
            "Disk intersection cannot preserve two distinct endpoints at this tolerance".into(),
        );
    }
    let mut ring = Polyline::new_closed();
    match operation {
        "intersection" => {
            a.arc(&mut ring, m, u, ea, h, 1.0)?;
            b.arc(&mut ring, p, back, eb, h, 1.0)?;
        }
        "union" => {
            a.arc(&mut ring, p, back, -ea, h, 1.0)?;
            b.arc(&mut ring, m, u, -eb, h, 1.0)?;
        }
        "difference" => {
            a.arc(&mut ring, p, back, -ea, h, 1.0)?;
            b.arc(&mut ring, m, back, eb, h, -1.0)?;
        }
        _ => return Ok(None),
    }
    if stable_area(&ring) <= eps * eps {
        return Err("Disk result cannot preserve positive overlap area at this tolerance".into());
    }
    Ok(Some(vec![(ring, false, 0.0)]))
}

// A full disk has no distinguished diameter. A small off-axis component
// lets the two endpoints encode radii much more accurately than a single
// world-coordinate spacing. Accept the alternative parameterization only
// after checking exact inverse translation and containment in the local
// result. The maximum support displacement of a contained disk is at most
// twice the radius loss, bounded here via the difference of squared radii.
pub(super) fn inscribed_world_disk(
    local: &Polyline,
    origin: [f64; 2],
    limit: f64,
) -> Option<(Polyline, f64)> {
    if !is_disk(local) || !supported(local) || limit <= 0. {
        return None;
    }
    let disk = Disk::new(local);
    let r = disk.radius2.value().sqrt();
    let [x, y] = std::array::from_fn(|i| {
        let mut c = disk.center[i].clone();
        c.add(origin[i]);
        c.value()
    });
    // The other diameter may be lossless. In particular a disk that
    // touches a third disk cannot tolerate even a tiny radius reduction.
    let mut rotated = Polyline::new_closed();
    let horizontal = local.at(0).y == local.at(1).y;
    for side in [-1., 1.] {
        let (a, b) = if horizontal {
            (x, y + side * r)
        } else {
            (x + side * r, y)
        };
        rotated.add(a, b, local.at(0).bulge);
    }
    let mut back = rotated.clone();
    if translate(&mut back, -origin[0], -origin[1]) == 0. && relation(local, &back) == Some(0) {
        return Some((rotated, 0.));
    }
    let extent = x.abs().max(y.abs()) + r;
    let step = f64::from_bits(extent.to_bits() & (0x7ff << 52)) * f64::EPSILON;
    if !step.is_finite() || step * 32. >= r {
        return None;
    }
    let [ex, ey] = std::array::from_fn(|i| {
        let mut e = disk.center[i].clone();
        e.add(origin[i]);
        e.add(-[x, y][i]);
        e.value()
    });
    let target = (r - ex.hypot(ey)).next_down();
    let mut best = None;
    let mut budget = limit;
    for k in 1..=4 {
        let u = ((target / step).floor() - k as f64) * step;
        if u <= 0. {
            break;
        }
        let v = (((target - u) * (target + u)).sqrt() / step).floor() * step;
        let mut world = Polyline::new_closed();
        for side in [-1., 1.] {
            world.add(x + side * u, y + side * v, local.at(0).bulge);
        }
        let mut shifted = world.clone();
        if translate(&mut shifted, -origin[0], -origin[1]) != 0.
            || !matches!(relation(local, &shifted), Some(0 | 4 | 5))
        {
            continue;
        }
        let loss = disk
            .radius2
            .clone()
            .plus(&Disk::new(&shifted).radius2, -1.)
            .value();
        let bound = 4. * loss / r;
        if bound >= 0. && bound < budget {
            budget = bound;
            best = Some((world, bound));
        }
    }
    best
}

// Prefer a representable disk difference that remains outside its cutter.
// Allow a small bounded local construction adjustment as well as directed translation.
// The original, exactly localized cutter stays fixed throughout this check.
pub(super) fn round_difference(
    output: &mut Rings,
    cutter: &Polyline,
    origin: [f64; 2],
    eps: f64,
    level: &mut u8,
) {
    let [(ring, false, used)] = output.as_mut_slice() else {
        return;
    };
    if ring.vertex_count() != 3
        || ring.at(2).bulge >= 0.
        || ring.iter_vertexes().any(|v| v.bulge.abs() > 1.)
    {
        return;
    }
    let mut nearest = ring.clone();
    let exact_frame = super::translate(&mut nearest, origin[0], origin[1]) == 0.;
    if super::translate(&mut nearest, -origin[0], -origin[1]) != 0.
        || super::disk_separation::certified(cutter, &nearest)
        || super::arrangement::separated(cutter, &nearest, level)
    {
        return;
    }
    let mut candidate = ring.clone();
    let mut worst = 0.0_f64;
    for i in [0, 2] {
        let v = ring.at(i);
        let (w, err) = super::checked_translation(v.x, v.y, origin[0], origin[1]);
        let mut xy = w;
        let p = cutter.at(0);
        let q = cutter.at(1);
        for axis in 0..2 {
            let outward = if axis == 0 {
                (v.x - p.x) + (v.x - q.x)
            } else {
                (v.y - p.y) + (v.y - q.y)
            };
            if exact_frame {
                // Even an exact frame can carry an inward-rounded chord
                // from the construction. Move only its transverse axis.
                // The displacement is charged to the same boundary budget
                // and must result in certified separation before use.
                let transverse = if axis == 0 {
                    v.x != ring.at(2 - i).x
                } else {
                    v.y != ring.at(2 - i).y
                };
                if transverse && outward != 0. {
                    {
                        xy[axis] = if outward > 0. {
                            xy[axis].next_up()
                        } else {
                            xy[axis].next_down()
                        };
                    }
                }
                continue;
            }
            if err[axis] > 0. && outward > 0. {
                xy[axis] = w[axis].next_up();
            }
            if err[axis] < 0. && outward < 0. {
                xy[axis] = w[axis].next_down();
            }
        }
        let (local, residual) = super::checked_translation(xy[0], xy[1], -origin[0], -origin[1]);
        if residual != [0., 0.] {
            return;
        }
        worst = worst
            .max((local[0] - v.x).abs())
            .max((local[1] - v.y).abs());
        candidate.set(i, local[0], local[1], v.bulge);
    }
    // For bulges up to one, twice the largest Euclidean vertex change
    // bounds the whole arc change. Leave headroom for the third vertex.
    let charge = 3. * worst;
    if charge == 0. || charge > eps / 2. || *used != 0. {
        return;
    }
    let mut emitted = candidate.clone();
    if super::translate(&mut emitted, origin[0], origin[1]) > eps - charge
        || super::translate(&mut emitted, -origin[0], -origin[1]) != 0.
        || !(super::disk_separation::certified(cutter, &emitted)
            || super::arrangement::separated(cutter, &emitted, level))
    {
        return;
    }
    *used = charge;
    *ring = candidate;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn disk(x: f64, y: f64, r: f64) -> Polyline {
        let mut ring = Polyline::new_closed();
        ring.add(x - r, y, 1.0);
        ring.add(x + r, y, 1.0);
        ring
    }

    #[test]
    fn oblique_radii_are_bracketed_before_comparing_contacts() {
        let u = 4. * std::f64::consts::FRAC_1_SQRT_2;
        let pair = [-8., 8.].map(|y| {
            let mut p = Polyline::new_closed();
            p.add(-u, y - u, 1.);
            p.add(u, y + u, 1.);
            p
        });
        // The represented radius falls just short of four. Its nearest
        // binary64 rounds to four but the actual gap is strictly positive.
        let (r, err) = bracket_radius(&Disk::new(&pair[0]).radius2).unwrap();
        assert_eq!(r.value(), 4.);
        let mut gap = r;
        gap.add(-4.);
        assert!(gap.value() < -err && err > 0.);
        for (d, count) in [(4_f64.next_down(), 2), (4., 2), (4_f64.next_up(), 1)] {
            let plan = offset_plan(&pair, d, 1e-7).unwrap().unwrap();
            assert_eq!(plan.counts, (count, 0));
            assert_eq!(plan.boundary.unwrap().len(), count);
        }
    }

    #[test]
    fn cycles_distinguish_pairwise_overlap_from_a_filled_triangle() {
        let offset_cycles =
            |input: &[Polyline], d| offset_plan(input, d, 1e-7).map(|p| p.unwrap().counts);
        let triangle = [disk(-8., -6., 4.), disk(8., -6., 4.), disk(0., 10., 4.)];
        assert_eq!(offset_cycles(&triangle, 6.0_f64.next_down()), Some((1, 1)));
        assert_eq!(offset_cycles(&triangle, 6.), Some((1, 0)));
        assert_eq!(offset_cycles(&triangle, 6.0_f64.next_up()), Some((1, 0)));
        let obtuse = [disk(-8., 0., 1.), disk(8., 0., 1.), disk(0., 1., 1.)];
        assert_eq!(offset_cycles(&obtuse, 8.), Some((1, 0)));
        let square = [
            disk(-6., -8., 4.),
            disk(6., -8., 4.),
            disk(-6., 8., 4.),
            disk(6., 8., 4.),
        ];
        assert_eq!(offset_cycles(&square, 5.), Some((1, 1)));
        assert_eq!(offset_cycles(&square, 6.), None);
        assert_eq!(offset_cycles(&square, 7.), Some((1, 0)));
        let mut mixed = square.to_vec();
        mixed.extend([
            disk(30., -9., 4.),
            disk(46., -9., 4.),
            disk(30., 9., 4.),
            disk(46., 9., 4.),
        ]);
        // The first four disks share a common point, the second four
        // surround a gap. Interleave the cliques to exercise pivot order.
        for _ in 0..mixed.len() {
            assert_eq!(offset_cycles(&mixed, 7.), Some((2, 1)));
            mixed.rotate_left(1);
        }
    }

    fn compute(pa: &Polyline, pb: &Polyline, operation: &str) -> Result<ResultGeometry, String> {
        run_geometry(Request {
            operation: operation.into(),
            tolerance: 1e-7,
            distance: None,
            contours: [pa, pb]
                .iter()
                .map(|p| p.iter_vertexes().map(|v| [v.x, v.y, v.bulge]).collect())
                .collect(),
        })
    }

    #[test]
    fn precision_dispatch_only_upgrades_crossings_that_need_it() {
        let a = disk(0., 0., 1.);
        let report = |b: Polyline| {
            compute(&a, &b, "intersection")
                .unwrap()
                .validation
                .unwrap()
                .escalation_level
        };
        assert_eq!(report(disk(1., 0., 1.)), 3);
        assert_eq!(report(disk(2., 0., 1.)), 3); // contact has no chord
        assert_eq!(report(disk(0., 0., 1.)), 3);
        assert_eq!(report(disk(0., 0., 0.0005)), 3);
        assert_eq!(report(disk(0., 2.0_f64.powi(-10), 1.)), 4);
        assert_eq!(report(disk(1., 0., 2.0_f64.powi(-12))), 4);
        let pair = Pair::new(&disk(0., 0., 150_000.), &disk(150_000., 0., 150_000.));
        assert!(!pair.requires_refinement(1e-7));
        assert!(pair.requires_refinement(1e-9));
    }

    #[test]
    fn twofold_chords_match_rational_line_projections() {
        // The disks share a vertex at the local origin. Before translation,
        // the other point is twice the projection of A perpendicular to AB.
        // These bounded integers are exactly representable until division.
        for shift in [[0_i64, 0], [-130, 17]] {
            let shifted_disk = |[x, y]: [i64; 2]| {
                let mut p = Polyline::new_closed();
                p.add(shift[0] as f64, shift[1] as f64, 1.);
                p.add((shift[0] + 2 * x) as f64, (shift[1] + 2 * y) as f64, 1.);
                p
            };
            let mut ordinary_peak = 0.0_f64;
            let mut refined_peak = 0.0_f64;
            let mut improved = 0;
            for j in 0..256 {
                let [x, y] = [240 + j, 351 + 2 * j];
                let a = shifted_disk([x, y]);
                for [s, t] in [[-x, -y + 1], [2 * x, 2 * y + 1], [x + 1, y + 1], [1, 0]] {
                    let b = shifted_disk([s, t]);
                    let pair = Pair::new(&a, &b);
                    assert_eq!(pair.relation, 3);
                    assert!(pair.requires_refinement(1e-7));
                    let normal = [y - t, s - x];
                    let twice_dot = 2 * (x * normal[0] + y * normal[1]);
                    let norm2 = (s - x) * (s - x) + (t - y) * (t - y);
                    let second: Point = std::array::from_fn(|i| {
                        (normal[i] * twice_dot + shift[i] * norm2) as f64 / norm2 as f64
                    });
                    let error = |chord: Chord| {
                        let (first, other) = if twice_dot > 0 {
                            (chord.m, chord.p)
                        } else {
                            (chord.p, chord.m)
                        };
                        (first[0] - shift[0] as f64)
                            .hypot(first[1] - shift[1] as f64)
                            .max((other[0] - second[0]).hypot(other[1] - second[1]))
                    };
                    let baseline = error(pair.ordinary_chord());
                    let refined = error(pair.refined_chord());
                    ordinary_peak = ordinary_peak.max(baseline);
                    refined_peak = refined_peak.max(refined);
                    if refined < baseline {
                        improved += 1;
                    }
                }
            }
            eprintln!("1024 chord pairs translated by {shift:?}: baseline={ordinary_peak:e}, refined={refined_peak:e}, improved={improved}");
            assert!(refined_peak < 1e-24);
            assert!(refined_peak < ordinary_peak);
        }
    }

    #[test]
    fn narrow_overlap_is_not_an_empty_intersection() {
        let gap = 2.0_f64.powi(-26);
        let a = disk(0., 0., 1.);
        let b = disk(2. - gap, 0., 1.);
        let lens = compute(&a, &b, "intersection").unwrap();
        assert_eq!(lens.validation.unwrap().escalation_level, 4);
        assert_eq!(lens.contours.len(), 1);
        // Equal radii, unit scale. The leading small-overlap term has
        // relative error O(gap). Also check the actual chord height.
        let leading = 4. / 3. * gap * gap.sqrt();
        assert!((lens.area - leading).abs() < leading * gap);
        let h = (gap * (1. - gap * 0.25)).sqrt();
        for [x, y, k] in &lens.contours[0].vertices {
            assert_eq!(*x, 1. - gap / 2.);
            assert!((y.abs() - h).abs() < 1e-15);
            assert!(*k > 0. && *k < 1.);
        }
        let separated = disk(2. + gap, 0., 1.);
        assert!(compute(&a, &separated, "intersection")
            .unwrap()
            .contours
            .is_empty());
        assert_eq!(compute(&a, &separated, "union").unwrap().contours.len(), 2);
        assert_eq!(compute(&a, &b, "union").unwrap().contours.len(), 1);
    }

    #[test]
    fn near_concentric_disks_keep_the_lens_and_both_crescents() {
        let shift = 2.0_f64.powi(-14);
        let a = disk(0., 0., 5.);
        let mut b = disk(0., shift, 5.);
        b.invert_direction_mut();
        let half = shift / 2.;
        let true_area = 50. * (half / 5.).acos() - shift * (25. - half * half).sqrt();
        let common = compute(&a, &b, "intersection").unwrap().area;
        assert!((common - true_area).abs() < 1e-12);
        for (left, right) in [(&a, &b), (&b, &a)] {
            let crescent = compute(left, right, "difference").unwrap();
            assert_eq!(crescent.contours.len(), 1);
            assert!((crescent.area + common - 25. * PI).abs() < 1e-12);
            assert!(crescent.contours[0].vertices.iter().any(|v| v[2] < 0.));
        }
    }

    #[test]
    fn touching_hole_and_open_cut_have_different_boundary_counts() {
        let a = disk(0., 0., 4.);
        let gap = 2.0_f64.powi(-26);
        for (x, code) in [(3. - gap, 4), (3., 5), (3. + gap, 3)] {
            let b = disk(x, 0., 1.);
            assert_eq!(relation(&a, &b), Some(code));
            let diff = compute(&a, &b, "difference").unwrap();
            assert_eq!(diff.contours.len(), if code == 3 { 1 } else { 2 });
            assert!((diff.area - 15. * PI).abs() < 1e-10);
            if code != 3 {
                assert!(diff.contours[1].hole);
                assert!(compute(&b, &a, "difference").unwrap().contours.is_empty());
            }
        }
    }

    #[test]
    fn oblique_diameters_and_exact_integer_boundary_relations() {
        let mut a = Polyline::new_closed();
        a.add(-3., -4., 1.);
        a.add(3., 4., 1.);
        let mut b = disk(0., 0., 5.);
        b.invert_direction_mut();
        assert_eq!(relation(&a, &b), Some(0));
        assert!(compute(&a, &b, "difference").unwrap().contours.is_empty());
        assert_eq!(relation(&a, &disk(3., 4., 10.)), Some(-5));
        assert_eq!(relation(&a, &disk(6., 8., 5.)), Some(2));
        // A displacement too small for a rounded squared distance to see
        // still changes exact contact into separation.
        assert_eq!(relation(&a, &disk(10., 2.0_f64.powi(-120), 5.)), Some(1));
        let mut ordinary = a.clone();
        ordinary.set(0, -3., -4., 0.25);
        assert_eq!(relation(&a, &ordinary), None);
        let unsupported = disk(10., 2.0_f64.powi(-200), 5.);
        assert!(boolean(&[a, unsupported], "intersection", 1e-7, &mut 2).is_err());
    }

    #[test]
    fn integer_distance_oracle_in_both_operand_orders() {
        for (r, s) in [(1i64, 1i64), (7, 3), (19, 23)] {
            for dx in 0..=43 {
                for dy in [0, 3, 5, 7] {
                    let t = dx * dx + dy * dy;
                    let near = (r - s) * (r - s);
                    let far = (r + s) * (r + s);
                    let expected = if t == 0 && r == s {
                        0
                    } else if t > far {
                        1
                    } else if t == far {
                        2
                    } else if t > near {
                        3
                    } else if t == near {
                        5 * (r - s).signum()
                    } else {
                        4 * (r - s).signum()
                    };
                    let a = disk(1e8, -1e8, r as f64);
                    let b = disk(1e8 + dx as f64, -1e8 + dy as f64, s as f64);
                    assert_eq!(relation(&a, &b), Some(expected as i8));
                    let reverse = if expected.abs() >= 4 {
                        -expected
                    } else {
                        expected
                    };
                    assert_eq!(relation(&b, &a), Some(reverse as i8));
                }
            }
        }
    }

    #[test]
    fn projection_filter_skips_only_definitely_separated_disks() {
        let x = 99_000_000.0;
        let ulp = 2.0_f64.powi(-26);
        let a = disk(x, 0., 7.);
        for (gap, expected) in [(ulp, true), (0.0, false), (-ulp, false)] {
            let mut b = disk(x + 14. + gap, 0., 7.);
            b.invert_direction_mut();
            assert_eq!(separated(&a, &b), expected);
            assert_eq!(separated(&b, &a), expected);
            assert_eq!(relation(&a, &b), Some(Pair::new(&a, &b).relation));
        }
        let vertical = |y: f64| {
            let mut p = Polyline::new_closed();
            p.add(x, y + 7., 1.);
            p.add(x, y - 7., 1.);
            p
        };
        assert!(separated(&vertical(x), &vertical(x + 14. + ulp)));
        assert!(!separated(&vertical(x), &vertical(x + 14.)));
        assert!(!separated(&a, &vertical(0.)));
        let mut oblique = Polyline::new_closed();
        oblique.add(x + 8., -4., 1.);
        oblique.add(x + 10., 4., 1.);
        assert!(!separated(&a, &oblique));
        assert_eq!(relation(&a, &oblique), Some(3));
        let mut other = disk(x + 20., 0., 7.);
        other.set(0, x + 13., 0., 0.5);
        assert!(!separated(&a, &other));
        assert_eq!(relation(&a, &other), None);
    }

    #[test]
    fn unresolved_nonempty_lens_is_refused() {
        let b = disk(2. - 2.0_f64.powi(-36), 0., 1.);
        let err = compute(&disk(0., 0., 1.), &b, "intersection").unwrap_err();
        assert!(err.contains("cannot preserve"));
    }
}
