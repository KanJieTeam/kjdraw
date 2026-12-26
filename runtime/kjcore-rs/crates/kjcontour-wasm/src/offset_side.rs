//! A straight side touches the diameter endpoint of a two-arc contour.
//! Test every other edge separately, including the rounded corners.
use super::{disks::Expansion, stable_area, PlineSource, PlineSourceMut, PlineVertex, Polyline};

fn delta(a: f64, b: f64) -> Expansion {
    let mut d = Expansion::default();
    d.add(a);
    d.add(-b);
    d
}

fn axis(a: PlineVertex, b: PlineVertex) -> [Expansion; 2] {
    [delta(b.x, a.x), delta(b.y, a.y)]
}

fn dot(a: &[Expansion; 2], b: &[Expansion; 2]) -> Expansion {
    a[0].product(&b[0]).plus(&a[1].product(&b[1]), 1.)
}

// Do not assume the sum of the expansion is correctly rounded.
// Check both outward limits against the expansion itself.
fn enclosure(x: Expansion) -> Option<(f64, f64)> {
    let v = x.value();
    let (lo, hi) = (v.next_down(), v.next_up());
    let mut a = x.clone();
    a.add(-lo);
    let mut b = x;
    b.add(-hi);
    (a.value() >= 0. && b.value() <= 0.).then_some((lo, hi))
}

// In the diameter basis, twice the displacement from the disk center
// has coordinates scaled by |q-p|. The radius is therefore |q-p|^2.
// This avoids a rounded rotation or a rounded center at world scale.
fn clear(
    a: PlineVertex,
    b: PlineVertex,
    p: PlineVertex,
    q: PlineVertex,
    d: &[Expansion; 2],
) -> Option<bool> {
    let project = |v| {
        let x = axis(p, v);
        let y = axis(q, v);
        let t = [x[0].clone().plus(&y[0], 1.), x[1].clone().plus(&y[1], 1.)];
        let u = enclosure(dot(&t, d))?;
        let v = enclosure(t[1].product(&d[0]).plus(&t[0].product(&d[1]), -1.))?;
        Some([u, v])
    };
    let (s, t) = (project(a)?, project(b)?);
    let span = |i: usize| (s[i].1 - t[i].0).max(t[i].1 - s[i].0).next_up();
    // A minor arc stays within its sagitta of its chord.
    let pad = (((span(0) + span(1)).next_up() * a.bulge.abs()).next_up() * 0.5).next_up();
    let gap = |i: usize| {
        (s[i].0.min(t[i].0).max(-s[i].1.max(t[i].1)) - pad)
            .next_down()
            .max(0.)
    };
    let (dx, dy) = (gap(0), gap(1));
    let r = enclosure(dot(d, d))?.1;
    Some(((dx * dx).next_down() + (dy * dy).next_down()).next_down() > (r * r).next_up())
}

fn contact(ring: &Polyline, lens: &Polyline) -> Option<(PlineVertex, PlineVertex, PlineVertex)> {
    if !(4..=8).contains(&ring.vertex_count()) || lens.vertex_count() != 2 {
        return None;
    }
    let (p, q) = (lens.at(0), lens.at(1));
    let positive = p.bulge > 0.;
    if !(0.5..=1.).contains(&p.bulge.abs())
        || p.bulge != q.bulge
        || (stable_area(ring) > 0.) != positive
    {
        return None;
    }
    // Bound exponents of all terms in the quadratic expansions, including
    // possible cancellation in exact differences.
    if !ring.iter_vertexes().chain(lens.iter_vertexes()).all(|v| {
        v.bulge.abs() <= 1.
            && [v.x, v.y]
                .iter()
                .all(|x| *x == 0. || (1e-54..=1e45).contains(&x.abs()))
    }) {
        return None;
    }
    let d = axis(p, q);
    let mut found = None;
    for (a, b) in ring.iter_segments() {
        if a.bulge == 0. && dot(&axis(a, b), &d).value() == 0. {
            let mut hit = None;
            for (s, t) in [(p, q), (q, p)] {
                let between = |x: f64, y: f64, z: f64| x.min(y) < z && z < x.max(y);
                if (between(a.x, b.x, s.x) || between(a.y, b.y, s.y))
                    && super::exact_turn(a, b, s).is_eq()
                    && super::exact_turn(a, b, t)
                        == if positive {
                            std::cmp::Ordering::Less
                        } else {
                            std::cmp::Ordering::Greater
                        }
                {
                    hit = Some(s);
                }
            }
            if let Some(s) = hit {
                if found.is_some() {
                    return None;
                }
                found = Some((a, b, s));
                continue;
            }
        }
        if !clear(a, b, p, q, &d)? {
            return None;
        }
    }
    found
}

pub(super) fn relation(a: &Polyline, b: &Polyline) -> Option<i8> {
    contact(a, b).or_else(|| contact(b, a)).map(|_| 2)
}

pub(super) fn occluded(input: &[Polyline], a: PlineVertex, b: PlineVertex, distance: f64) -> bool {
    if input.len() < 2 || distance == 0. || a.bulge != 0. {
        return false;
    }
    input.iter().any(|ring| {
        if !(4..=8).contains(&ring.vertex_count())
            || !ring.iter_segments().any(|(u, v)| a == u && b == v)
            || (stable_area(ring) > 0.) != (distance > 0.)
        {
            return false;
        }
        input.iter().any(|lens| {
            let Some((u, v, p)) = contact(ring, lens) else {
                return false;
            };
            // Restrict the exception to a moving side whose exact midpoint
            // is covered by the adjacent expanding component.
            let mid = |x, y, z: f64| delta(x, z).plus(&delta(y, z), 1.).value() == 0.;
            a == u && b == v && mid(a.x, b.x, p.x) && mid(a.y, b.y, p.y)
        })
    })
}

// Do not turn a rounded positive gap into a contact. For the first
// dilation both opposing supports must move exactly to the same coordinate.
fn meets(input: &[Polyline], d: f64) -> bool {
    let Some(rect) = input.iter().find(|p| p.vertex_count() == 4) else {
        return false;
    };
    let Some(disk) = input.iter().find(|p| p.vertex_count() == 2) else {
        return false;
    };
    if !disk.iter_vertexes().all(|v| v.bulge == 1.)
        || !rect
            .iter_segments()
            .all(|(a, b)| a.bulge == 0. && (a.x == b.x || a.y == b.y))
        || stable_area(rect) <= 0.
    {
        return false;
    }
    let (p, q) = (disk.at(0), disk.at(1));
    rect.iter_segments().any(|(a, b)| {
        let (side, lo, hi, t, u, v) = if a.x == b.x && p.y == q.y {
            (a.x, a.y, b.y, p.y, p.x, q.x)
        } else if a.y == b.y && p.x == q.x {
            (a.y, -a.x, -b.x, -p.x, p.y, q.y)
        } else {
            return false;
        };
        if !(lo.min(hi) < t && t < lo.max(hi)) {
            return false;
        }
        let (edge, delta) = if lo < hi {
            (u.min(v), d)
        } else {
            (u.max(v), -d)
        };
        let ([s, e], err) = super::checked_translation(side, edge, delta, -delta);
        s == e && err == [0., 0.]
    })
}

type Rings = Vec<(Polyline, bool, f64)>;

// The working copy of a two-arc major lens has four minor spans.
// Only identify candidates here. Every accepted pair still requires
// a strict overlap witness after expansion and a verified union.
fn lens_candidate(p: &Polyline, retry: bool) -> bool {
    p.vertex_count() == 2
        || (retry
            && p.vertex_count() == 4
            && p.iter_vertexes().all(|v| {
                v.bulge == p.at(0).bulge
                    && (1. / (1. + std::f64::consts::SQRT_2)..=1.).contains(&v.bulge.abs())
            }))
}

// Validation has already checked for crossing inputs. A positive gap
// must stay a gap at input. Prove that after dilation the interiors
// overlap by projecting a lens endpoint strictly inside a straight side
// and bounding the perpendicular distance by one offset radius.
fn nearby(a: &Polyline, b: &Polyline, d: f64, retry: bool) -> bool {
    let (ring, lens) = if lens_candidate(a, retry) {
        (b, a)
    } else {
        (a, b)
    };
    if !lens_candidate(lens, retry)
        || !(4..=8).contains(&ring.vertex_count())
        || (lens.vertex_count() == 2
            && !lens
                .iter_vertexes()
                .all(|p| (0.5..=1.).contains(&p.bulge.abs())))
        || lens.at(0).bulge.signum() != lens.at(1).bulge.signum()
        || !ring.iter_vertexes().chain(lens.iter_vertexes()).all(|v| {
            [v.x, v.y]
                .iter()
                .all(|x| *x == 0. || (1e-54..=1e45).contains(&x.abs()))
        })
        || !(1e-54..=1e45).contains(&d)
    {
        return false;
    }
    ring.iter_segments().any(|(u, v)| {
        if u.bulge != 0. {
            return false;
        }
        let t = axis(u, v);
        lens.iter_vertexes().any(|p| {
            let w = axis(u, p);
            if dot(&w, &t).value() <= 0. || dot(&axis(v, p), &t).value() >= 0. {
                return false;
            }
            let cross = w[1].product(&t[0]).plus(&w[0].product(&t[1]), -1.);
            let Some((lo, hi)) = enclosure(cross) else {
                return false;
            };
            let bound = ((v.x - u.x).abs().max((v.y - u.y).abs()).next_down() * d).next_down();
            lo.abs().max(hi.abs()) < bound
        })
    })
}

// Bound every minor arc by its chord box expanded by its sagitta.
// This also works for an axis-aligned chord of a rotated component.
fn edge_box(a: PlineVertex, b: PlineVertex) -> Option<[[f64; 2]; 2]> {
    if a.bulge.abs() > 1. {
        return None;
    }
    // The orthogonal projection of a minor arc stays on its chord.
    // Project its sagitta onto each axis, rounding outwards.
    let span = |x: f64, y: f64, delta: f64| {
        let pad = ((delta.abs().next_up() * a.bulge.abs()).next_up() * 0.5).next_up();
        [(x.min(y) - pad).next_down(), (x.max(y) + pad).next_up()]
    };
    Some([span(a.x, b.x, a.y - b.y), span(a.y, b.y, a.x - b.x)])
}

fn bounds(p: &Polyline, d: f64) -> Option<[[f64; 2]; 2]> {
    let mut rect = [[f64::INFINITY, f64::NEG_INFINITY]; 2];
    for (a, b) in p.iter_segments() {
        let xy = edge_box(a, b)?;
        for i in 0..2 {
            rect[i][0] = rect[i][0].min((xy[i][0] - d).next_down());
            rect[i][1] = rect[i][1].max((xy[i][1] + d).next_up());
        }
    }
    Some(rect)
}

// An unrelated external component must not disable the two-front
// construction. Separate only components whose padded boxes are
// disjoint even after dilation and the allowed coordinate error.
fn isolate(
    input: &[Polyline],
    d: f64,
    eps: f64,
    level: &mut u8,
    retry: bool,
    grow: &mut impl FnMut(&[Polyline], &mut u8) -> Result<Rings, String>,
) -> Option<Result<Rings, String>> {
    if !input.iter().any(|p| lens_candidate(p, retry)) || input.iter().any(|p| stable_area(p) <= 0.)
    {
        return None;
    }
    let boxes = input
        .iter()
        .map(|p| bounds(p, (d + eps).next_up()))
        .collect::<Option<Vec<_>>>()?;
    let apart = |i: usize, j: usize| {
        (0..2).any(|k| boxes[i][k][0] > boxes[j][k][1] || boxes[j][k][0] > boxes[i][k][1])
    };
    for (i, a) in input
        .iter()
        .enumerate()
        .filter(|(_, a)| lens_candidate(a, retry))
    {
        for (j, b) in input
            .iter()
            .enumerate()
            .filter(|(_, b)| (4..=8).contains(&b.vertex_count()))
        {
            if i == j
                || apart(i, j)
                || !nearby(a, b, d, retry)
                || !(0..input.len()).all(|k| k == i || k == j || (apart(i, k) && apart(j, k)))
            {
                continue;
            }
            let other = input
                .iter()
                .enumerate()
                .filter(|(k, _)| *k != i && *k != j)
                .map(|(_, p)| p.clone())
                .collect::<Vec<_>>();
            return Some(grow(&[a.clone(), b.clone()], level).and_then(|mut pair| {
                pair.extend(grow(&other, level)?);
                Ok(pair)
            }));
        }
    }
    None
}

// Positive offsets distribute over union. Construct each external
// component in isolation before clipping their newly overlapping fronts.
pub(super) fn expand(
    input: &[Polyline],
    distance: f64,
    eps: f64,
    level: &mut u8,
    retry: bool,
    mut grow: impl FnMut(&[Polyline], &mut u8) -> Result<Rings, String>,
) -> Option<Result<Rings, String>> {
    if distance > 0. && input.len() > 2 {
        return isolate(input, distance, eps, level, retry, &mut grow);
    }
    if distance <= 0. || input.len() != 2 || input.iter().any(|p| stable_area(p) <= 0.) {
        return None;
    }
    let touching = relation(&input[0], &input[1]) == Some(2);
    // Before contact the two fronts are independent. Preserve a true
    // semicircle on the first tangent step instead of introducing a
    // nearly semicircular arc through the generic clipping pass.
    let joining = touching || nearby(&input[0], &input[1], distance, retry);
    if !joining && !meets(input, distance) {
        return None;
    }
    let mut build = |pair: &[Polyline], level: &mut u8| {
        let mut fronts = Vec::with_capacity(2);
        for p in pair {
            let mut rings = grow(std::slice::from_ref(p), level).ok()?;
            if rings.len() != 1 || rings[0].1 || rings[0].2 != 0. {
                return None;
            }
            fronts.push(rings.pop()?.0);
        }
        Some(fronts)
    };
    let (fronts, frame) = if let Some(fronts) = build(input, level) {
        (fronts, None)
    } else if joining {
        // Reuse each component's conditioning center as a common frame.
        // Neither source nor grown fronts may lose bits before clipping.
        let center = |p: &Polyline| {
            let (x, y, xmax, ymax) = p.iter_vertexes().fold(
                (
                    f64::INFINITY,
                    f64::INFINITY,
                    f64::NEG_INFINITY,
                    f64::NEG_INFINITY,
                ),
                |(x, y, u, v), q| (x.min(q.x), y.min(q.y), u.max(q.x), v.max(q.y)),
            );
            ((x + xmax) * 0.5, (y + ymax) * 0.5)
        };
        let lens = input.iter().find(|p| lens_candidate(p, retry))?;
        let ring = input.iter().find(|p| !lens_candidate(p, retry))?;
        let (x, y) = center(lens);
        let (u, v) = center(ring);
        [(x, y), (u, v), (x, v), (u, y)]
            .into_iter()
            .find_map(|(x, y)| {
                if x == 0. && y == 0. {
                    return None;
                }
                let mut local = input.to_vec();
                for p in &mut local {
                    if super::translate(p, -x, -y) != 0. {
                        return None;
                    }
                }
                Some((build(&local, level)?, Some((x, y))))
            })?
    } else {
        return None;
    };
    if !joining {
        if !fronts
            .iter()
            .any(|p| super::disks::is_disk(p) && p.at(0).bulge == 1.)
            || relation(&fronts[0], &fronts[1]) != Some(2)
        {
            return None;
        }
        *level = (*level).max(3);
        return Some(Ok(fronts.into_iter().map(|p| (p, false, 0.)).collect()));
    }
    Some(
        super::arrangement::boolean(&fronts, "union", level).and_then(|mut rings| {
            if rings.iter().filter(|(_, hole, _)| !*hole).count() != 1 {
                Err("Offset cannot preserve the joined side contact".into())
            } else {
                // Translate only after forming the union. A single disk-like
                // output has no relative holes to reclassify in this frame.
                if let Some((x, y)) = frame {
                    if rings.len() != 1 {
                        return Err("Cannot certify a side-contact hole after translation".into());
                    }
                    let (p, _, used) = &mut rings[0];
                    let error = super::translate(p, x, y);
                    *used = super::add_translation_error(*used, error, eps)?;
                    if stable_area(p) <= 0. || super::arrangement::self_crossing(p, level)? {
                        return Err("Side-contact translation changed the boundary".into());
                    }
                }
                Ok(rings)
            }
        }),
    )
}

// Erosion of the exterior shell minus the dilation of the two holes.
// Use this factorization only if the resulting fronts are strictly
// separated. Keep the general clipper for a contact with the shell.
pub(super) fn erode(
    input: &[Polyline],
    distance: f64,
    level: &mut u8,
    retry: bool,
    mut offset: impl FnMut(&[Polyline], f64, &mut u8) -> Result<Rings, String>,
) -> Option<Rings> {
    if distance >= 0. || input.len() != 3 {
        return None;
    }
    let outer = input.iter().find(|p| stable_area(*p) > 0.)?;
    let mut holes: Vec<_> = input
        .iter()
        .filter(|p| stable_area(*p) < 0.)
        .cloned()
        .collect();
    if holes.len() != 2
        || (relation(&holes[0], &holes[1]) != Some(2)
            && !nearby(&holes[0], &holes[1], -distance, retry))
        || !(3..=64).contains(&outer.vertex_count())
        || !outer.iter_vertexes().all(|v| v.bulge == 0.)
    {
        return None;
    }
    let mut result = offset(std::slice::from_ref(outer), distance, level).ok()?;
    if result.len() != 1 || result[0].1 {
        return None;
    }
    let boundary = &result[0].0;
    if !(3..=64).contains(&boundary.vertex_count())
        || !boundary.iter_segments().all(|(a, b)| {
            a.bulge == 0.
                && boundary
                    .iter_vertexes()
                    .all(|v| !super::turn(a, b, v, level).is_lt())
        })
    {
        return None;
    }
    for p in &mut holes {
        p.invert_direction_mut();
    }
    let mut inside = offset(&holes, -distance, level).ok()?;
    if inside.len() != 1 || inside[0].1 {
        return None;
    }
    let (p, hole, _) = &mut inside[0];
    // Each minor arc is inside its chord box inflated by the sagitta.
    // A convex polygon contains that box if all four corners lie
    // strictly inside every supporting half-plane.
    for (a, b) in p.iter_segments() {
        let [xs, ys] = edge_box(a, b)?;
        for x in xs {
            for y in ys {
                let v = PlineVertex::new(x, y, 0.);
                if !boundary
                    .iter_segments()
                    .all(|(u, w)| super::turn(u, w, v, level).is_gt())
                {
                    return None;
                }
            }
        }
    }
    p.invert_direction_mut();
    *hole = true;
    result.extend(inside);
    Some(result)
}
