//! Bounded, JSON-based native line/arc region operations.
//!
//! No wasm-bindgen or host imports are required. Inputs are allocated by the
//! caller; results remain owned by this module until the next `run` call.

use cavalier_contours::{
    core::{math::Vector2, Control},
    polyline::{
        FindIntersectsOptions, PlineCreation, PlineIntersect, PlineSelfIntersectOptions,
        PlineSource, PlineSourceMut, PlineVertex, Polyline,
    },
    shape_algorithms::{Shape, ShapeOffsetOptions},
};
mod arrangement;
mod arrangement_events;
mod arrangement_span;
mod disk_separation;
mod disks;
mod localization;
mod offset_depth;
mod offset_guard;
mod offset_rect;
mod offset_side;
mod orthogonal;
mod writeback;

use serde::{Deserialize, Serialize};
use std::{cell::RefCell, collections::HashMap, f64::consts::PI};

const MAX_BYTES: usize = 4 * 1024 * 1024;
const MAX_INPUT_LOOPS: usize = 64;
const MAX_INPUT_VERTICES: usize = 4096;
const MAX_EXPANDED_VERTICES: usize = 8192;
const MAX_OUTPUT_LOOPS: usize = 256;
const MAX_OUTPUT_VERTICES: usize = 32768;
const MAX_COORDINATE: f64 = 1e9;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    operation: String,
    contours: Vec<Vec<[f64; 3]>>,
    distance: Option<f64>,
    tolerance: f64,
}

#[derive(Debug, Serialize)]
struct Contour {
    vertices: Vec<[f64; 3]>,
    area: f64,
    hole: bool,
}

#[derive(Debug, Serialize)]
struct ResultGeometry {
    #[serde(skip_serializing_if = "Option::is_none")]
    validation: Option<Validation>,
    contours: Vec<Contour>,
    area: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Validation {
    escalation_level: u8,
    max_translation_error: f64,
}

fn coordinate_valid(value: f64) -> bool {
    value.is_finite() && value.abs() <= MAX_COORDINATE
}

fn circular_segment_twice(a: PlineVertex, b: PlineVertex) -> f64 {
    let sweep = 4.0 * a.bulge.atan();
    let radius = (b.x - a.x).hypot(b.y - a.y) * (1.0 + a.bulge * a.bulge) / (4.0 * a.bulge.abs());
    let segment = if sweep.abs() < 1e-3 {
        let t2 = sweep * sweep;
        sweep * t2 * (1.0 / 6.0 - t2 / 120.0 + t2 * t2 / 5040.0 - t2 * t2 * t2 / 362880.0)
    } else {
        sweep - sweep.sin()
    };
    radius * radius * segment
}

// Translating each ring independently avoids cancellation between small parts
// located far apart. Small-angle circular segment areas use a series rather
// than subtracting two almost equal sector/triangle areas.
fn stable_area<P: PlineSource<Num = f64> + ?Sized>(pline: &P) -> f64 {
    if !pline.is_closed() || pline.vertex_count() < 2 {
        return 0.0;
    }
    let origin = pline.at(0);
    let mut sum = 0.0;
    let mut correction = 0.0;
    for (a, b) in pline.iter_segments() {
        let mut term = (a.x - origin.x) * (b.y - origin.y) - (a.y - origin.y) * (b.x - origin.x);
        if a.bulge != 0.0 {
            term += circular_segment_twice(a, b);
        }
        let adjusted = term - correction;
        let next = sum + adjusted;
        correction = (next - sum) - adjusted;
        sum = next;
    }
    sum / 2.0
}

fn checked_translation(x: f64, y: f64, dx: f64, dy: f64) -> ([f64; 2], [f64; 2]) {
    let shifted = [x + dx, y + dy];
    // Error-free TwoSum residual measures the actual rounding of each
    // translation. Unlike a blanket coordinate-scale bound, exact integer
    // world coordinates continue to work at a tighter requested tolerance.
    let residual = |a: f64, b: f64, sum: f64| {
        let rounded_b = sum - a;
        (a - (sum - rounded_b)) + (b - rounded_b)
    };
    let error = [residual(x, dx, shifted[0]), residual(y, dy, shifted[1])];
    (shifted, error)
}

// A line interpolates its endpoint residuals. For a fixed-bulge circular arc,
// every point's residual is the midpoint residual plus a rotated/scaled chord
// residual. Its coefficient has norm at most max(1, |bulge|)/2. This includes
// the center/radius change of two semicircles, not merely coordinate components.
fn translation_boundary_error(rows: &[[f64; 3]], errors: &[[f64; 2]]) -> f64 {
    rows.iter().enumerate().fold(0.0_f64, |maximum, (i, row)| {
        let a = errors[i];
        let b = errors[(i + 1) % errors.len()];
        let error = if row[2] == 0.0 {
            a[0].hypot(a[1]).max(b[0].hypot(b[1]))
        } else {
            ((a[0] + b[0]) / 2.0).hypot((a[1] + b[1]) / 2.0)
                + row[2].abs().max(1.0) / 2.0 * (a[0] - b[0]).hypot(a[1] - b[1])
        };
        maximum.max(error)
    })
}

fn add_translation_error(used: f64, next: f64, eps: f64) -> Result<f64, String> {
    let total = used + next;
    if !total.is_finite() || total > eps {
        return Err(
            "Coordinate translation cumulative error cannot preserve the requested absolute tolerance"
                .into(),
        );
    }
    Ok(total)
}

fn require_exact_source_translation(error: f64) -> Result<(), String> {
    if error != 0.0 {
        // Perturbing the inputs of near-tangent Boolean or merging offset
        // boundaries can amplify even tiny source-coordinate quantization.
        // A one-to-one tolerance deduction cannot certify that topology.
        return Err("Coordinate translation would alter source geometry before the operation; exact source localization is required".into());
    }
    Ok(())
}

fn translate(pline: &mut Polyline, x: f64, y: f64) -> f64 {
    let rows: Vec<_> = pline.iter_vertexes().map(|v| [v.x, v.y, v.bulge]).collect();
    let mut errors = Vec::with_capacity(rows.len());
    for index in 0..pline.vertex_count() {
        let vertex = pline.at(index);
        let (shifted, error) = checked_translation(vertex.x, vertex.y, x, y);
        pline.set(index, shifted[0], shifted[1], vertex.bulge);
        errors.push(error);
    }
    translation_boundary_error(&rows, &errors)
}

// For a single offset only, keep an already local axis unchanged if
// centring it would lose bits. Every chosen frame is still checked by TwoSum.
// The size filter bounds the rounding scale. Never relax multi-ring topology.
fn offset_origin(mut mid: [f64; 2], rows: impl Iterator<Item = [f64; 2]>, eps: f64) -> [f64; 2] {
    let mut exact = [true; 2];
    let mut scale = [0.0_f64; 2];
    for [x, y] in rows {
        let (_, residual) = checked_translation(x, y, -mid[0], -mid[1]);
        for axis in 0..2 {
            exact[axis] &= residual[axis] == 0.0;
            scale[axis] = scale[axis].max([x, y][axis].abs());
        }
    }
    for axis in 0..2 {
        if !exact[axis] && scale[axis] * (32.0 * f64::EPSILON) <= eps {
            mid[axis] = 0.0;
        }
    }
    mid
}

// Exact sign of six products of bounded binary64 coordinates. A significand
// has at most 53 bits. The least possible product is 2^-2148. Even the sum
// of six products below 2^64 fits in 35 limbs (2240 bits). This path runs
// only when the floating-point filter cannot certify the determinant.
fn exact_turn(a: PlineVertex, b: PlineVertex, c: PlineVertex) -> std::cmp::Ordering {
    fn parts(x: f64) -> (u128, usize) {
        let bits = x.abs().to_bits();
        let e = (bits >> 52) as usize;
        let mantissa = (bits & ((1u64 << 52) - 1)) | if e == 0 { 0 } else { 1u64 << 52 };
        (mantissa as u128, e.saturating_sub(1))
    }
    let mut sums = [[0u64; 35]; 2];
    for (x, y, minus) in [
        (a.x, b.y, false),
        (b.x, c.y, false),
        (c.x, a.y, false),
        (a.y, b.x, true),
        (b.y, c.x, true),
        (c.y, a.x, true),
    ] {
        let side = (minus ^ x.is_sign_negative() ^ y.is_sign_negative()) as usize;
        let (m, i) = parts(x);
        let (n, j) = parts(y);
        let product = m * n;
        for k in 0..2 {
            let word = (product >> (64 * k)) as u64;
            let mut carry = (word as u128) << ((i + j) % 64);
            let mut index = (i + j) / 64 + k;
            while carry != 0 {
                carry += sums[side][index] as u128;
                sums[side][index] = carry as u64;
                carry >>= 64;
                index += 1;
            }
        }
    }
    sums[0].iter().rev().cmp(sums[1].iter().rev())
}

fn turn(a: PlineVertex, b: PlineVertex, c: PlineVertex, level: &mut u8) -> std::cmp::Ordering {
    let left = (b.x - a.x) * (c.y - a.y);
    let right = (b.y - a.y) * (c.x - a.x);
    let det = left - right;
    let size = left.abs() + right.abs();
    if size >= f64::MIN_POSITIVE && det.abs() > 8.0 * f64::EPSILON * size {
        return det.partial_cmp(&0.0).unwrap();
    }
    *level = (*level).max(3);
    exact_turn(a, b, c)
}

// Only split exact repeated vertices. Close-but-distinct points can bound
// real slivers. Moving bulges would also change which arc leaves a vertex.
fn simple_walks(p: Polyline) -> Result<Vec<Polyline>, String> {
    let mut stack = Vec::<PlineVertex>::new();
    let mut positions = HashMap::new();
    let mut rings = Vec::new();
    let clockwise = stable_area(&p) < 0.0;
    let key = |v: PlineVertex| {
        (
            if v.x == 0.0 { 0 } else { v.x.to_bits() },
            if v.y == 0.0 { 0 } else { v.y.to_bits() },
        )
    };
    for v in p.iter_vertexes() {
        if let Some(&start) = positions.get(&key(v)) {
            let part = stack.split_off(start);
            for item in &part {
                positions.remove(&key(*item));
            }
            rings.push(Polyline::from_iter(part.into_iter(), true));
        }
        positions.insert(key(v), stack.len());
        stack.push(v);
    }
    rings.push(Polyline::from_iter(stack.into_iter(), true));
    if rings.len() > 1
        && rings
            .iter()
            .any(|ring| ring.vertex_count() < 2 || (stable_area(ring) < 0.0) != clockwise)
    {
        return Err("Cannot separate a pinched boundary without changing winding".into());
    }
    Ok(rings)
}

// Direct sign tests avoid comparing a determinant (length squared) with
// a drawing-unit epsilon on tiny line fragments. Sweep the x intervals and
// bound work even if every interval overlaps on an adversarial input.
fn check_straight_ring(p: &Polyline, level: &mut u8) -> Result<(), String> {
    use std::cmp::Ordering::Equal;
    let n = p.vertex_count();
    let mut edges = Vec::with_capacity(n);
    for i in 0..n {
        let a = p.at(i);
        let b = p.at((i + 1) % n);
        let c = p.at((i + 2) % n);
        if turn(a, b, c, level) == Equal
            && !(a.x.min(c.x) <= b.x
                && b.x <= a.x.max(c.x)
                && a.y.min(c.y) <= b.y
                && b.y <= a.y.max(c.y))
        {
            return Err("World writeback produced a backtracking edge".into());
        }
        edges.push((a.x.min(b.x), a.x.max(b.x), i, a, b));
    }
    edges.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
    let mut budget = 2_000_000;
    for (idx, &(_, hi, i, a, b)) in edges.iter().enumerate() {
        for &(lo, _, j, c, d) in &edges[idx + 1..] {
            if lo > hi {
                break;
            }
            if budget == 0 {
                return Err("Result exceeds straight intersection check budget".into());
            }
            budget -= 1;
            if (i + 1) % n == j
                || (j + 1) % n == i
                || a.y.max(b.y) < c.y.min(d.y)
                || c.y.max(d.y) < a.y.min(b.y)
            {
                continue;
            }
            let across = |s, t| s == Equal || t == Equal || s != t;
            if across(turn(a, b, c, level), turn(a, b, d, level))
                && across(turn(c, d, a, level), turn(c, d, b, level))
            {
                return Err("World writeback produced a line intersection".into());
            }
        }
    }
    Ok(())
}

// A positive Boolean strip may have two very short sides. Accept a short
// straight span only if a source segment contains it and each end is either
// a source vertex or an exact transverse intersection on another segment.
// This certificate uses the lossless local input, before any arc splitting.
fn anchored_span(
    a: PlineVertex,
    b: PlineVertex,
    request: &Request,
    level: &mut u8,
    budget: &mut usize,
) -> bool {
    if a.bulge != 0. || (a.x == b.x && a.y == b.y) || request.operation == "offset" {
        return false;
    }
    let mut support = false;
    let mut fixed = [false; 2];
    for ring in &request.contours {
        for (i, &[x, y, k]) in ring.iter().enumerate() {
            if *budget == 0 {
                return false;
            }
            *budget -= 1;
            let [u, v, _] = ring[(i + 1) % ring.len()];
            let l = PlineVertex::new(x, y, 0.);
            let r = PlineVertex::new(u, v, 0.);
            let mut on = [false; 2];
            for (j, p) in [a, b].into_iter().enumerate() {
                fixed[j] |= p.x == x && p.y == y;
                on[j] = k == 0.
                    && x.min(u) <= p.x
                    && p.x <= x.max(u)
                    && y.min(v) <= p.y
                    && p.y <= y.max(v)
                    && turn(l, r, p, level).is_eq();
            }
            if on[0] && on[1] {
                support = true;
            } else if on[0] && !turn(l, r, b, level).is_eq() {
                fixed[0] = true;
            } else if on[1] && !turn(l, r, a, level).is_eq() {
                fixed[1] = true;
            }
        }
    }
    support && fixed[0] && fixed[1]
}

fn check_world_ring(
    p: &Polyline,
    before: &Polyline,
    level: &mut u8,
    eps: f64,
    mut proof: Option<(&Request, &mut usize)>,
) -> Result<bool, String> {
    let mut short = false;
    let n = p.vertex_count();
    for i in 0..n {
        let j = (i + 1) % n;
        let k = (i + 2) % n;
        let (a, b, c) = (p.at(i), p.at(j), p.at(k));
        if (a.x - b.x).hypot(a.y - b.y) <= eps {
            let certified = proof.as_mut().is_some_and(|(request, budget)| {
                (a.x != b.x || a.y != b.y)
                    && anchored_span(before.at(i), before.at(j), request, level, budget)
            });
            if !certified {
                return Err("World writeback collapsed a boundary edge".into());
            }
            short = true;
        }
        if a.bulge == 0.0
            && b.bulge == 0.0
            && turn(a, b, c, level) != turn(before.at(i), before.at(j), before.at(k), level)
        {
            return Err("World writeback changed a straight boundary turn".into());
        }
    }
    Ok(short)
}

fn offset_regions(
    plines: &[Polyline],
    distance: f64,
    eps: f64,
    source_eps: f64,
    local_orientation: bool,
    keep_frame: bool,
    level: &mut u8,
) -> Result<Vec<(Polyline, bool, f64)>, String> {
    let bounds: Vec<_> = plines
        .iter()
        .map(|p| p.extents().expect("validated nonempty contour"))
        .collect();
    let mut groups: Vec<usize> = (0..plines.len()).collect();
    let padding = distance.abs() * 2.0 + eps;
    for i in 0..plines.len() {
        for j in (i + 1)..plines.len() {
            let a = bounds[i];
            let b = bounds[j];
            if a.min_x <= b.max_x + padding
                && a.max_x + padding >= b.min_x
                && a.min_y <= b.max_y + padding
                && a.max_y + padding >= b.min_y
            {
                let old = groups[j];
                let replacement = groups[i];
                for group in &mut groups {
                    if *group == old {
                        *group = replacement;
                    }
                }
            }
        }
    }
    let mut output = Vec::new();
    for group in 0..plines.len() {
        if !groups.contains(&group) {
            continue;
        }
        let mut members: Vec<_> = plines
            .iter()
            .enumerate()
            .filter(|(i, _)| groups[*i] == group)
            .map(|(_, p)| p.clone())
            .collect();
        // A distant mixed-arc component should not force independent
        // pairs of disks through proximity clipping on the next step.
        if distance > 0. && members.len() == 2 && members.len() < plines.len() {
            if let Some(plan) = disks::offset_plan(&members, distance, eps) {
                if let Some(rings) = plan?.boundary {
                    *level = (*level).max(4);
                    output.extend(rings);
                    continue;
                }
            }
        }
        let mut min = [f64::INFINITY; 2];
        let mut max = [f64::NEG_INFINITY; 2];
        for member in &members {
            for vertex in member.iter_vertexes() {
                min[0] = min[0].min(vertex.x);
                min[1] = min[1].min(vertex.y);
                max[0] = max[0].max(vertex.x);
                max[1] = max[1].max(vertex.y);
            }
        }
        let origin = [(min[0] + max[0]) / 2.0, (min[1] + max[1]) / 2.0];
        let origin = if keep_frame {
            debug_assert!(plines.len() == 1 && distance > 0.);
            [0.; 2]
        } else if plines.len() == 1 {
            let ring = &members[0];
            let trial = offset_origin(origin, ring.iter_vertexes().map(|v| [v.x, v.y]), eps);
            // The source frame is already validated. A second centring
            // of a split face can lose the low bits of an arc endpoint.
            // The retained frame must be no larger than the proposed
            // one or fit the source budget for an isolated inset. In
            // both cases cap each coordinate rounding at a quarter of
            // the clipping tolerance. Comparing overall scales alone
            // can hide a lost bit behind the span on the other axis.
            let extent = |o: [f64; 2]| {
                (0..2)
                    .map(|i| (min[i] - o[i]).abs().max((max[i] - o[i]).abs()))
                    .fold(0., f64::max)
            };
            let retained = extent([0.; 2]);
            let exact_frame = 2. * f64::EPSILON * retained <= eps
                && (retained <= extent(trial)
                    || (local_orientation && 32. * f64::EPSILON * retained <= source_eps));
            if distance < 0.
                && exact_frame
                && ring.iter_vertexes().any(|v| v.bulge < 0.)
                && ring
                    .iter_vertexes()
                    .any(|v| checked_translation(v.x, v.y, -trial[0], -trial[1]).1 != [0.; 2])
            {
                [0.; 2]
            } else {
                trial
            }
        } else {
            localization::group(origin, &members, eps)
        };
        let mut group_error = 0.0_f64;
        let input_area: f64 = members.iter().map(stable_area).sum();
        let area_tolerance = members.iter().map(|p| p.path_length()).sum::<f64>() * eps * 8.0;
        for member in &mut members {
            group_error = group_error.max(translate(member, -origin[0], -origin[1]));
            if (member.area() - stable_area(member)).abs() > eps * member.path_length() * 8.0
                || (member.area() < 0.0) != (stable_area(member) < 0.0)
            {
                return Err("Region extent cannot preserve internal offset area classification at this tolerance".into());
            }
        }
        require_exact_source_translation(group_error)?;
        if distance < 0.
            && members
                .iter()
                .any(|p| offset_guard::rounded_wall_contact(p, -distance))
        {
            return Err("Region extent cannot preserve an offset wall near tangency".into());
        }
        let isolated = local_orientation && plines.len() == 1 && distance < 0.;
        let mut local_output: Vec<_> = if isolated {
            // Shape discards a loop with negative shoelace area before
            // the caller can recheck its orientation. A single eroding
            // shell has no holes: its connected complement expands.
            // Keep each native candidate until stable_area can classify it.
            members[0]
                .parallel_offset_opt(
                    -distance,
                    &cavalier_contours::polyline::PlineOffsetOptions {
                        pos_equal_eps: eps,
                        offset_dist_eps: eps,
                        ..Default::default()
                    },
                )
                .into_iter()
                .map(|p| (p, false))
                .collect()
        } else {
            let result = Shape::from_plines(members).parallel_offset(
                -distance,
                &ShapeOffsetOptions {
                    pos_equal_eps: eps,
                    offset_dist_eps: eps,
                    slice_join_eps: eps,
                },
            );
            result
                .ccw_plines
                .into_iter()
                .map(|p| (p.polyline, false))
                .chain(result.cw_plines.into_iter().map(|p| (p.polyline, true)))
                .collect()
        };
        let result_area: f64 = local_output.iter().map(|(p, _)| stable_area(p)).sum();
        if (distance > 0.0 && result_area + area_tolerance < input_area)
            || (distance < 0.0 && result_area > input_area + area_tolerance)
        {
            return Err("Offset result violates region area monotonicity at this tolerance".into());
        }
        for (pline, hole) in &mut local_output {
            // The clipping library classifies each stitched loop by a
            // shoelace sum in the shared frame. A tiny loop far from the
            // origin can lose its sign. Reintegrate around its own vertex
            // only when the caller independently checks both loop counts.
            let signed = stable_area(pline);
            if local_orientation && !isolated && signed.is_finite() && signed != 0. {
                *hole = signed < 0.;
            } else if (signed < 0.0) != *hole {
                return Err(
                    "Offset result has unstable boundary classification at this tolerance".into(),
                );
            }
            let error = translate(pline, origin[0], origin[1]);
            let total = add_translation_error(0.0, error, eps)?;
            output.push((pline.clone(), *hole, total));
        }
    }
    Ok(output)
}

fn moving_distance(distance: &f64) -> bool {
    distance.is_finite() && *distance != 0. && distance.abs() <= MAX_COORDINATE
}

fn source_area(pline: &Polyline, moving: bool) -> f64 {
    if moving {
        offset_guard::source_area(pline)
    } else {
        stable_area(pline)
    }
}

fn read_contour(
    rows: &[[f64; 3]],
    eps: f64,
    level: &mut u8,
    keep_major: bool,
) -> Result<Polyline, String> {
    read_boundary(rows, eps, level, keep_major, None)
}

fn read_boundary(
    rows: &[[f64; 3]],
    eps: f64,
    level: &mut u8,
    keep_major: bool,
    distance: Option<f64>,
) -> Result<Polyline, String> {
    read_region_ring(rows, eps, level, keep_major, distance, false)
}

fn read_region_ring(
    rows: &[[f64; 3]],
    eps: f64,
    level: &mut u8,
    keep_major: bool,
    distance: Option<f64>,
    multiple: bool,
) -> Result<Polyline, String> {
    if rows.len() < 2 {
        return Err("Each closed contour needs at least two vertices".into());
    }
    let moving = distance.filter(moving_distance);
    // A shrinking two-edge circular segment has its own analytic
    // construction. Even a very shallow surviving arc can be fed back
    // without ever going through the clipper's straight-line threshold.
    let cap = rows.len() == 2
        && (rows[0][2] == 0.) != (rows[1][2] == 0.)
        && moving.is_some_and(|d| {
            let b = rows[0][2] + rows[1][2];
            b.abs() < 1e-8 && if multiple { b * d < 0. } else { d < 0. }
        });
    // One side of an unequal lens can become shallow well before its
    // inradius vanishes. Only contraction has an analytic two-disk
    // construction. Zero distance and source reads stay strict.
    let lens = rows.len() == 2
        && rows[0][2] * rows[1][2] > 0.
        && rows.iter().all(|v| v[2].abs() <= 1.)
        && rows.iter().any(|v| v[2].abs() < 1e-8)
        && moving.is_some_and(|d| {
            if multiple {
                rows[0][2] * d < 0.
            } else {
                d < 0.
            }
        });
    // An isolated island can come back without its neighbouring faces.
    // Admit an all-arc candidate only within the native corner solver's
    // seam budget. The chord turns and winding are checked after reading
    // the vertices. No shallow arc may reach the line-based clipper.
    let vanishing = moving.is_some_and(|d| offset_guard::vanishing_arcs(rows, d));
    let tiny_island = !vanishing
        && !multiple
        && !keep_major
        && moving.is_some_and(|d| d < 0.)
        && (3..=64).contains(&rows.len())
        && rows.iter().zip(rows.iter().cycle().skip(1)).all(|(a, b)| {
            a[2] != 0.
                && a[2].abs() < 1e-8
                && a[2].is_sign_negative() == rows[0][2].is_sign_negative()
                && (b[0] - a[0]).hypot(b[1] - a[1]) * (0.5 * a[2].abs())
                    <= eps * f64::EPSILON.sqrt()
        });
    // A shrinking pocket may be isolated by decomposition or already
    // be the last line/arc corner of an eroded frame. Neither may go
    // through the upstream clipper's fixed bulge threshold.
    let native = moving.filter(|&d| {
        let corner = d < 0. && rows.iter().filter(|v| v[2] == 0.).count() >= 2;
        cap || lens
            || tiny_island
            || vanishing
            || ((multiple || corner) && offset_guard::shallow_pocket(rows, d))
    });
    let mut pline = Polyline::new_closed();
    for (index, &[x, y, bulge]) in rows.iter().enumerate() {
        if !coordinate_valid(x) || !coordinate_valid(y) || !bulge.is_finite() || bulge.abs() > 1e6 {
            return Err("Coordinates or bulges are non-finite or exceed supported bounds".into());
        }
        // Upstream uses a fixed 1e-8 threshold to classify bulges as straight
        // lines, independently of positional tolerance. Refuse shallow arcs
        // explicitly instead of silently flattening a long, significant arc.
        if bulge != 0.0 && bulge.abs() < 1e-8 && native.is_none() {
            return Err(
                "Nonzero arc bulges smaller than 1e-8 are outside the numerical contract".into(),
            );
        }
        let [ex, ey, _] = rows[(index + 1) % rows.len()];
        let dx = ex - x;
        let dy = ey - y;
        if dx.hypot(dy) <= eps {
            return Err("Contour has a zero-length or tolerance-sized segment".into());
        }
        if bulge != 0.0 {
            let radius = dx.hypot(dy) * (1.0 + bulge * bulge) / (4.0 * bulge.abs());
            if radius * f64::EPSILON * 16.0 > eps {
                return Err(
                    "Derived arc radius cannot preserve the requested absolute tolerance".into(),
                );
            }
        }
        if bulge.abs() <= 1.0 {
            pline.add(x, y, bulge);
            continue;
        }
        // Keep a single exact support through Boolean event construction.
        // A rounded subdivision changes even coincident and tangent circles.
        if keep_major {
            if !coordinate_valid((x + ex + bulge * dy) * 0.5)
                || !coordinate_valid((y + ey - bulge * dx) * 0.5)
            {
                return Err("Arc extent exceeds supported coordinate bounds".into());
            }
            pline.add(x, y, bulge);
            continue;
        }
        // Cavalier Contours accepts arcs of at most PI radians. Split larger
        // CAD bulges into exact circular arcs rather than tessellating them.
        if moving.is_some() {
            let [px, py] = offset_guard::major_midpoint([x, y, bulge], [ex, ey, 0.]);
            if !coordinate_valid(px) || !coordinate_valid(py) {
                return Err("Arc extent exceeds supported coordinate bounds".into());
            }
            let half = offset_guard::half_bulge(bulge);
            pline.add(x, y, half);
            pline.add(px, py, half);
            continue;
        }
        let sweep = 4.0 * bulge.atan();
        let parts = (sweep.abs() / PI).ceil() as usize;
        let center_scale = (1.0 - bulge * bulge) / (4.0 * bulge);
        let cx = (x + ex) / 2.0 - dy * center_scale;
        let cy = (y + ey) / 2.0 + dx * center_scale;
        let radius = (x - cx).hypot(y - cy);
        let start = (y - cy).atan2(x - cx);
        let step = sweep / parts as f64;
        let part_bulge = (step / 4.0).tan();
        pline.add(x, y, part_bulge);
        for part in 1..parts {
            let angle = start + step * part as f64;
            let px = cx + radius * angle.cos();
            let py = cy + radius * angle.sin();
            if !coordinate_valid(px) || !coordinate_valid(py) {
                return Err("Arc extent exceeds supported coordinate bounds".into());
            }
            pline.add(px, py, part_bulge);
        }
    }
    if pline.vertex_count() > MAX_EXPANDED_VERTICES {
        return Err("Expanded contour exceeds the vertex limit".into());
    }
    let invalid = if pline.iter_vertexes().all(|v| v.bulge == 0.0) {
        match check_straight_ring(&pline, level) {
            Ok(()) => false,
            Err(error) if error.contains("budget") => return Err(error),
            Err(_) => true,
        }
    } else if native.is_some() || pline.iter_vertexes().any(|v| v.bulge.abs() > 1.) {
        arrangement::self_crossing(&pline, level)?
    } else if moving.is_some() && !keep_major {
        // A previous offset may leave a genuine gap smaller than eps.
        offset_guard::conditioned_intersects(&pline, eps)
            && arrangement::self_crossing(&pline, level)?
    } else {
        // Boundary extraction includes the source conversion error in
        // eps. Exact separation of the rounded arcs cannot override it.
        offset_guard::conditioned_intersects(&pline, eps)
    };
    if invalid {
        return Err("Self-intersecting contours are not supported".into());
    }
    let area = source_area(&pline, moving.is_some());
    if !area.is_finite() || area.abs() <= eps * eps {
        return Err("Contour is degenerate or has no area at this tolerance".into());
    }
    if tiny_island {
        let n = pline.vertex_count();
        let orientation = if area > 0. {
            std::cmp::Ordering::Greater
        } else {
            std::cmp::Ordering::Less
        };
        if (area > 0.) != (rows[0][2] < 0.)
            || !(0..n).all(|i| {
                turn(
                    pline.at(i),
                    pline.at((i + 1) % n),
                    pline.at((i + 2) % n),
                    level,
                ) == orientation
            })
        {
            return Err("Shallow offset arcs must bound a shrinking face".into());
        }
    } else if !cap && native.is_some_and(|d| (area > 0.) != (d < 0.)) {
        return Err("Shallow offset arcs must bound a shrinking face".into());
    }
    Ok(pline)
}

fn self_intersects(pline: &Polyline, eps: f64) -> bool {
    let mut self_intersection = false;
    pline.visit_self_intersects_opt(
        &mut |_: PlineIntersect<f64>| {
            self_intersection = true;
            Control::Break(())
        },
        &PlineSelfIntersectOptions {
            pos_equal_eps: eps,
            ..Default::default()
        },
    );
    self_intersection
}

// A moving offset may use isolated point contacts where support
// predicates classify both sides without sampling a touching vertex.
fn offset_relation(a: &Polyline, b: &Polyline) -> Option<i8> {
    disks::relation(a, b)
        .or_else(|| offset_rect::relation(a, b))
        .or_else(|| offset_side::relation(a, b))
}

// Two simple holes with disjoint interiors can meet at exactly one common arc endpoint.
// With no other contacts, each punctured cycle lies on a single side
// of the other cycle. Test a vertex apart from the common vertex.
fn isolated_hole_contact(a: &Polyline, b: &Polyline, level: &mut u8) -> bool {
    if [a, b].iter().any(|p| {
        !(3..=16).contains(&p.vertex_count())
            || source_area(p, true) >= 0.0
            || !p.iter_vertexes().all(|v| (-1.0..=0.0).contains(&v.bulge))
    }) {
        return false;
    }
    // Only consider a real shared tip. A close pair never qualifies.
    if !a
        .iter_vertexes()
        .any(|v| b.iter_vertexes().any(|w| v.x == w.x && v.y == w.y))
    {
        return false;
    }
    let mut contact = None;
    let mut count = 0;
    for (p, q) in a.iter_segments() {
        for (s, t) in b.iter_segments() {
            let Ok((pts, kind)) = arrangement_events::contacts(p, q, s, t) else {
                return false;
            };
            if pts.is_empty() {
                continue;
            }
            if pts.len() != 1
                || p.bulge == 0.0
                || s.bulge == 0.0
                || kind == arrangement_events::Support::Coincident
            {
                return false;
            }
            let point = pts[0];
            if ![[p.x, p.y], [q.x, q.y]].contains(&point)
                || ![[s.x, s.y], [t.x, t.y]].contains(&point)
                || contact.is_some_and(|other| other != point)
            {
                return false;
            }
            contact = Some(point);
            count += 1;
        }
    }
    // Two incident edges on each simple ring give exactly four pairs.
    if count != 4 {
        return false;
    }
    for (cycle, other) in [(a, b), (b, a)] {
        let Some(v) = cycle.iter_vertexes().find(|v| Some([v.x, v.y]) != contact) else {
            return false;
        };
        if arrangement_span::inside_with_level([v.x, v.y], other, level) != Ok(false) {
            return false;
        }
    }
    *level = 4;
    true
}

// Use the same exterior-contact evidence for validation and depth.
// The first vertex alone can be exactly the shared tip.
fn region_relation(a: &Polyline, b: &Polyline, size: usize, level: &mut u8) -> Option<i8> {
    offset_relation(a, b).or_else(|| (size == 3 && isolated_hole_contact(a, b, level)).then_some(2))
}

fn validate_region(
    plines: &[Polyline],
    eps: f64,
    level: &mut u8,
    moving: bool,
) -> Result<(), String> {
    let original_arcs: Vec<_> = plines
        .iter()
        .map(|p| offset_guard::has_shallow_arc(p) || p.iter_vertexes().any(|v| v.bulge.abs() > 1.))
        .collect();
    let mut native = vec![0u64; plines.len()];
    let mut certified = vec![0u64; plines.len()];
    let mut support_depth = vec![0usize; plines.len()];
    let mut budget = 250_000usize;
    let contact = "Offset region boundaries may not touch, overlap or intersect";
    for i in 0..plines.len() {
        for j in (i + 1)..plines.len() {
            // Zero-distance probes stay strict.
            if moving {
                if let Some(relation) = region_relation(&plines[i], &plines[j], plines.len(), level)
                {
                    *level = (*level).max(3);
                    match relation {
                        1 | 2 => (),
                        4 | 5 => support_depth[j] += 1,
                        -4 | -5 => support_depth[i] += 1,
                        _ => return Err(contact.into()),
                    }
                    certified[i] |= 1 << j;
                    certified[j] |= 1 << i;
                    continue;
                }
            }
            if !original_arcs[i] && !original_arcs[j] {
                let intersections = plines[i].find_intersects_opt(
                    &plines[j],
                    &FindIntersectsOptions {
                        pos_equal_eps: eps,
                        ..Default::default()
                    },
                );
                if intersections.basic_intersects.is_empty()
                    && intersections.overlapping_intersects.is_empty()
                {
                    continue;
                }
                if !moving {
                    return Err(contact.into());
                }
            }
            // A proximity hit can be a positive gap returned by the
            // previous step. Use original major arcs before subdivision,
            // and shallow arcs before the clipper can read them as chords.
            // Recheck both boundaries natively before accepting either.
            for (a, b) in plines[i].iter_segments() {
                for (c, d) in plines[j].iter_segments() {
                    budget = budget
                        .checked_sub(1)
                        .ok_or("Offset exceeds arc contact budget")?;
                    if !arrangement_events::events_with_level(a, b, c, d, level)?.is_empty() {
                        return Err(contact.into());
                    }
                }
            }
            native[i] |= 1 << j;
            native[j] |= 1 << i;
        }
    }
    for i in 0..plines.len() {
        let vertex = plines[i].at(0);
        let mut depth = support_depth[i];
        for (j, p) in plines.iter().enumerate() {
            if j == i || certified[i] & (1 << j) != 0 {
                continue;
            }
            let inside = if native[i] & (1 << j) != 0 {
                arrangement_span::inside_with_level([vertex.x, vertex.y], p, level)?
            } else {
                p.winding_number(Vector2::new(vertex.x, vertex.y)) != 0
            };
            depth += usize::from(inside);
        }
        let area = source_area(&plines[i], moving);
        if (area > 0.0) != (depth % 2 == 0) {
            return Err("Offset regions require CCW outer boundaries and CW holes".into());
        }
    }
    Ok(())
}

fn output_contour(pline: Polyline, hole: bool, eps: f64) -> Result<Contour, String> {
    checked_output_contour(pline, hole, eps, false)
}

fn checked_output_contour(
    mut pline: Polyline,
    hole: bool,
    eps: f64,
    certified_small: bool,
) -> Result<Contour, String> {
    if (stable_area(&pline) < 0.0) != hole {
        pline.invert_direction_mut();
    }
    let area = stable_area(&pline);
    for (a, b) in pline.iter_segments() {
        if a.bulge != 0.0 {
            let radius =
                (b.x - a.x).hypot(b.y - a.y) * (1.0 + a.bulge * a.bulge) / (4.0 * a.bulge.abs());
            if radius * f64::EPSILON * 16.0 > eps {
                return Err(
                    "Result arc radius cannot preserve the requested absolute tolerance".into(),
                );
            }
        }
    }
    let vertices: Vec<_> = pline.iter_vertexes().map(|v| [v.x, v.y, v.bulge]).collect();
    if vertices.len() < 2
        || !area.is_finite()
        || (area.abs() <= eps * eps && !certified_small)
        || vertices
            .iter()
            .any(|v| !coordinate_valid(v[0]) || !coordinate_valid(v[1]) || !v[2].is_finite())
    {
        return Err("Kernel produced a non-finite or degenerate result".into());
    }
    Ok(Contour {
        vertices,
        area,
        hole,
    })
}

fn run_geometry(request: Request) -> Result<ResultGeometry, String> {
    if !request.tolerance.is_finite() || !(1e-9..=1e-2).contains(&request.tolerance) {
        return Err("Tolerance must be finite and between 1e-9 and 1e-2".into());
    }
    if request.contours.is_empty()
        || request.contours.len() > MAX_INPUT_LOOPS
        || request.contours.iter().map(Vec::len).sum::<usize>() > MAX_INPUT_VERTICES
    {
        return Err("Input exceeds the contour or vertex limit, or is empty".into());
    }
    // Only an actual displacement may refine proximity hits. Both signs
    // of zero are strict source probes, as is an ordinary contour read.
    let moving_offset = request
        .distance
        .filter(|d| request.operation == "offset" && moving_distance(d));
    let origin = source_origin(&request, moving_offset)?;
    if moving_offset.is_some_and(|d| d < 0.) && request.contours.len() > 1 {
        if let Some(result) = offset_guard::separated_insets(&request, origin) {
            return result;
        }
    }
    local_geometry(request, moving_offset, origin, true)
}

fn source_origin(request: &Request, moving_offset: Option<f64>) -> Result<[f64; 2], String> {
    let eps = request.tolerance;
    // Work near a common origin. The upstream orientation/area formula is a
    // world-space shoelace sum; a small part translated near 1e9 would otherwise
    // lose its area to cancellation. Translation preserves native arc bulges.
    let mut bounds = [
        f64::INFINITY,
        f64::INFINITY,
        f64::NEG_INFINITY,
        f64::NEG_INFINITY,
    ];
    for vertices in &request.contours {
        for vertex in vertices {
            if !coordinate_valid(vertex[0]) || !coordinate_valid(vertex[1]) {
                return Err("Coordinates are non-finite or exceed supported bounds".into());
            }
            bounds[0] = bounds[0].min(vertex[0]);
            bounds[1] = bounds[1].min(vertex[1]);
            bounds[2] = bounds[2].max(vertex[0]);
            bounds[3] = bounds[3].max(vertex[1]);
        }
    }
    let origin = [(bounds[0] + bounds[2]) / 2.0, (bounds[1] + bounds[3]) / 2.0];
    let origin = if moving_offset.is_some() && request.contours.len() == 1 {
        offset_origin(
            origin,
            request.contours[0].iter().map(|v| [v[0], v[1]]),
            eps,
        )
    } else {
        localization::source(origin, request)
    };
    let origin = moving_offset.map_or(origin, |d| {
        offset_guard::arc_origin(origin, &request.contours, d, eps)
    });
    Ok(origin)
}

fn local_geometry(
    mut request: Request,
    moving_offset: Option<f64>,
    origin: [f64; 2],
    allow_reverse: bool,
) -> Result<ResultGeometry, String> {
    let eps = request.tolerance;
    for vertices in &mut request.contours {
        let mut errors = Vec::with_capacity(vertices.len());
        for vertex in vertices.iter_mut() {
            let (shifted, error) =
                checked_translation(vertex[0], vertex[1], -origin[0], -origin[1]);
            vertex[0] = shifted[0];
            vertex[1] = shifted[1];
            errors.push(error);
        }
        let error = translation_boundary_error(vertices, &errors);
        require_exact_source_translation(error)?;
    }
    let mut level = 2u8;
    // Splitting a major arc introduces a rounded midpoint and two rounded
    // bulges. Those new supports cannot establish whether the original
    // inputs intersect or touch. Check both the source and the working copy.
    let multiple = request.contours.len() > 1;
    if moving_offset.is_some() && request.contours.iter().flatten().any(|p| p[2].abs() > 1.) {
        let originals = request
            .contours
            .iter()
            .map(|p| read_region_ring(p, eps, &mut level, true, moving_offset, multiple))
            .collect::<Result<Vec<_>, _>>()?;
        if originals.len() > 1 {
            validate_region(&originals, eps, &mut level, true)?;
        }
    }
    let mut plines = request
        .contours
        .iter()
        .map(|p| {
            if moving_offset.is_some() {
                read_region_ring(p, eps, &mut level, false, moving_offset, multiple)
            } else {
                read_contour(p, eps, &mut level, request.operation != "offset")
            }
        })
        .collect::<Result<Vec<_>, _>>()?;
    if plines.iter().map(|p| p.vertex_count()).sum::<usize>() > MAX_EXPANDED_VERTICES {
        return Err("Expanded contours exceed the vertex limit".into());
    }
    let has_major = plines
        .iter()
        .any(|p| p.iter_vertexes().any(|v| v.bulge.abs() > 1.));
    let mut exact_chord = false;
    let output = if request.operation == "offset" {
        let distance = request.distance.ok_or("Offset requires distance")?;
        if !distance.is_finite() || distance.abs() > MAX_COORDINATE {
            return Err("Offset distance is non-finite or exceeds supported bounds".into());
        }
        // A single CAD outline has no hole ambiguity: clockwise input describes
        // the same filled region. Multiple boundaries use explicit outer/hole
        // winding and are checked against their actual nesting below.
        if allow_reverse && plines.len() == 1 {
            let area = source_area(&plines[0], moving_offset.is_some());
            if area < 0. {
                plines[0].invert_direction_mut();
            }
        }
        validate_region(&plines, eps, &mut level, moving_offset.is_some())?;
        if distance == 0.0 {
            plines
                .into_iter()
                .map(|p| {
                    let hole = stable_area(&p) < 0.0;
                    (p, hole, 0.0)
                })
                .collect::<Vec<_>>()
        } else {
            offset_guard::compute(&plines, distance, eps, &mut level, origin)?
        }
    } else {
        if plines.len() != 2 {
            return Err("Boolean operations require exactly two simple closed contours".into());
        }
        if !matches!(
            request.operation.as_str(),
            "union" | "intersection" | "difference"
        ) {
            return Err("Unsupported contour operation".into());
        }
        for pline in &mut plines {
            if stable_area(pline) < 0.0 {
                pline.invert_direction_mut();
            }
        }
        if let Some(result) = arrangement_events::chord::boolean(&request, &plines, &mut level) {
            exact_chord = true;
            result
        } else if has_major {
            arrangement::boolean(&plines, &request.operation, &mut level)?
        } else if let Some(mut result) =
            disks::boolean(&plines, &request.operation, eps, &mut level)?
        {
            if request.operation == "difference" {
                disks::round_difference(&mut result, &plines[1], origin, eps, &mut level);
            }
            result
        } else if let Some(result) =
            disk_separation::intersection(&plines, &request, origin, &mut level)?
        {
            result
        } else if let Some(result) =
            orthogonal::boolean(&plines, &request.operation, eps, &mut level)?
        {
            result
        } else {
            arrangement::boolean(&plines, &request.operation, &mut level)?
        }
    };
    let mut simple = Vec::new();
    for (p, hole, error) in output {
        for ring in simple_walks(p)? {
            simple.push((ring, hole, error));
        }
    }
    let output = simple;
    let mut max_error = 0.0_f64;
    if output.len() > MAX_OUTPUT_LOOPS
        || output
            .iter()
            .map(|(p, _, _)| p.vertex_count())
            .sum::<usize>()
            > MAX_OUTPUT_VERTICES
    {
        return Err("Result exceeds the contour or vertex limit".into());
    }
    let mut contours = Vec::with_capacity(output.len());
    let multiple = output.len() > 1;
    let mut frames = Vec::new();
    let mut costs = Vec::new();
    let mut proof_budget = 250_000;
    let directed = moving_offset.map_or(0, |d| offset_guard::rounded_gaps(&output, origin, d));
    for (index, (mut pline, hole, used_error)) in output.into_iter().enumerate() {
        if (stable_area(&pline) < 0.0) != hole {
            pline.invert_direction_mut();
        }
        let mut before = pline.clone();
        let mut error = translate(&mut pline, origin[0], origin[1]);
        if directed != 0 && directed & (1u64 << index) != 0 {
            error = offset_guard::round_inward(&before, &mut pline, origin);
            if let Some((disk, cost)) = disks::inscribed_world_disk(&before, origin, eps.min(error))
            {
                // An exact diameter rotation may expose a pre-existing
                // contact as a shared endpoint. Use the same parameter on
                // both sides of the vertex correspondence check.
                if cost == 0. {
                    let mut local = disk.clone();
                    if translate(&mut local, -origin[0], -origin[1]) == 0.
                        && disks::relation(&before, &local) == Some(0)
                    {
                        before = local;
                    }
                }
                pline = disk;
                error = cost;
            }
        }
        if exact_chord && error != 0. {
            return Err("Chord construction requires exact world coordinates".into());
        }
        if moving_offset.is_some() {
            error += offset_guard::protect(&mut pline, &mut level)?;
        }
        let cost = add_translation_error(used_error, error, eps)?;
        max_error = max_error.max(cost);
        if before
            .iter_vertexes()
            .chain(pline.iter_vertexes())
            .any(|v| !v.x.is_finite() || !v.y.is_finite() || v.x.abs() > 4e9 || v.y.abs() > 4e9)
        {
            return Err("Result outside writeback coordinate bounds".into());
        }
        // A zero total cost means all coordinates survived writeback exactly.
        let proof =
            (cost == 0. && request.operation != "offset").then_some((&request, &mut proof_budget));
        let short = check_world_ring(&pline, &before, &mut level, eps, proof)?;
        if pline.iter_vertexes().all(|v| v.bulge == 0.0) {
            check_straight_ring(&pline, &mut level)?;
        } else if !exact_chord {
            // Two distinct members of a chord family meet only at the nodes.
            // Recheck the emitted coordinates near the first vertex when that
            // change of frame is lossless. A rounded frame could hide a crossing.
            let mut local = pline.clone();
            let a = local.at(0);
            let exact = translate(&mut local, -a.x, -a.y) == 0.0;
            if (short
                || has_major
                || offset_guard::conditioned_intersects(if exact { &local } else { &pline }, eps))
                && ((request.operation == "offset" && moving_offset.is_none())
                    || arrangement::self_crossing(&pline, &mut level)?)
            {
                return Err("World writeback produced a self-intersection".into());
            }
        }
        if (stable_area(&pline) < 0.0) != hole {
            return Err(
                "Final world coordinates have invalid region area or boundary classification"
                    .into(),
            );
        }
        // A sub-tolerance intersection may still have a positive, exactly
        // representable area. Require lossless writeback and prove every
        // span, including long sides of a thin sliver, against the inputs.
        let area = stable_area(&pline);
        let certified_small = area.abs() <= eps * eps
            && cost == 0.
            && request.operation != "offset"
            && arrangement_events::exact_linear_area(&pline, area)
            && before
                .iter_segments()
                .all(|(a, b)| anchored_span(a, b, &request, &mut level, &mut proof_budget));
        if certified_small {
            level = level.max(3);
        }
        // The chord solver establishes disjoint intervals or strict convex
        // containment. Exact translation preserves both, including major arcs.
        if multiple && !exact_chord {
            costs.push(cost);
            frames.push((before, pline.clone()));
        }
        let contour = checked_output_contour(pline, hole, eps, certified_small)?;
        if !contour.area.is_finite() || (contour.area < 0.0) != contour.hole {
            return Err(
                "Final world coordinates have invalid region area or boundary classification"
                    .into(),
            );
        }
        contours.push(contour);
    }
    writeback::finish(
        &mut frames,
        &mut contours,
        &costs,
        &mut max_error,
        &mut level,
        eps,
        moving_offset.is_some(),
    )?;
    let mut area: f64 = if moving_offset.is_some() {
        let mut total = disks::Expansion::default();
        for c in &mut contours {
            let measured = offset_guard::written_area(&c.vertices);
            if !measured.is_finite() || measured.abs() <= eps * eps || (measured < 0.) != c.hole {
                return Err("World writeback changed the area or winding of an offset ring".into());
            }
            c.area = measured;
            total.add(measured);
        }
        total.value()
    } else {
        contours.iter().map(|p| p.area).sum()
    };
    if area == 0.0 {
        area = 0.0;
    }
    if !area.is_finite() || area < -eps * eps {
        return Err("Kernel produced invalid region area".into());
    }
    Ok(ResultGeometry {
        contours,
        area,
        validation: Some(Validation {
            escalation_level: level,
            max_translation_error: max_error,
        }),
    })
}

/// Parse and evaluate one bounded request. Errors use the same JSON envelope in
/// Rust tests and the wasm ABI, so invalid requests cannot be mistaken for an
/// empty (but valid) geometric result.
pub fn evaluate_json(bytes: &[u8]) -> Vec<u8> {
    evaluate(bytes, false).0
}

fn evaluate(bytes: &[u8], diagnostics: bool) -> (Vec<u8>, i32) {
    let result = if bytes.len() > MAX_BYTES {
        Err("Request exceeds the byte limit".to_owned())
    } else {
        serde_json::from_slice::<Request>(bytes)
            .map_err(|e| format!("Invalid contour request: {e}"))
            .and_then(run_geometry)
    };
    match result {
        Ok(mut value) => {
            if !diagnostics {
                value.validation = None;
            }
            (
                serde_json::to_vec(&value).expect("finite contour results are serializable"),
                0,
            )
        }
        Err(error) if !diagnostics => (
            serde_json::to_vec(&serde_json::json!({"error":error})).unwrap(),
            1,
        ),
        Err(error) => {
            let code = if error.contains("translation") || error.contains("cannot preserve") {
                "precision_exhausted"
            } else if error.contains("Result")
                || error.contains("result")
                || error.starts_with("World ")
                || error.starts_with("Final ")
                || error.contains("pinched")
            {
                "validation_failed"
            } else if error.starts_with("Unsupported") || error.contains("numerical contract") {
                "unsupported_geometry"
            } else {
                "invalid_input"
            };
            (serde_json::to_vec(
                &serde_json::json!({"error":error,"diagnostic":{"status":"refused","code":code}}),
            ).unwrap(),1)
        }
    }
}

thread_local! {
    static INPUTS: RefCell<HashMap<usize, Box<[u8]>>> = RefCell::new(HashMap::new());
    static RESULT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

#[no_mangle]
pub extern "C" fn kjcontour_abi_version() -> u32 {
    1
}

#[no_mangle]
pub extern "C" fn kjcontour_alloc(len: usize) -> usize {
    if len == 0 || len > MAX_BYTES {
        return 0;
    }
    INPUTS.with(|inputs| {
        if inputs.borrow().values().map(|b| b.len()).sum::<usize>() + len > MAX_BYTES * 4 {
            return 0;
        }
        let mut buffer = vec![0u8; len].into_boxed_slice();
        let pointer = buffer.as_mut_ptr() as usize;
        inputs.borrow_mut().insert(pointer, buffer);
        pointer
    })
}

#[no_mangle]
pub extern "C" fn kjcontour_free(pointer: usize, len: usize) {
    INPUTS.with(|inputs| {
        let mut inputs = inputs.borrow_mut();
        if inputs.get(&pointer).is_some_and(|b| b.len() == len) {
            inputs.remove(&pointer);
        }
    });
}

#[no_mangle]
pub extern "C" fn kjcontour_run(pointer: usize, len: usize) -> i32 {
    run_buffer(pointer, len, |bytes| evaluate(bytes, false))
}

// Optional extension. The v1 entry point preserves its exact JSON shape.
// Status is computed before serialization and is independent of object key order.
#[no_mangle]
pub extern "C" fn kjcontour_run_diagnostic(pointer: usize, len: usize) -> i32 {
    run_buffer(pointer, len, |bytes| evaluate(bytes, true))
}

// Optional exact support events. Results share the standard result buffer.
// This entry point never writes roots back to binary64 before serialization.
#[no_mangle]
pub extern "C" fn kjcontour_run_events(pointer: usize, len: usize) -> i32 {
    run_buffer(pointer, len, arrangement_events::wire::evaluate)
}

fn run_buffer(pointer: usize, len: usize, run: impl FnOnce(&[u8]) -> (Vec<u8>, i32)) -> i32 {
    let (result, status) = INPUTS.with(|inputs| {
        let inputs = inputs.borrow();
        match inputs.get(&pointer).filter(|b| b.len() == len) {
            Some(bytes) => run(bytes),
            None => (
                br#"{"error":"Invalid or unowned request buffer"}"#.to_vec(),
                1,
            ),
        }
    });
    RESULT.with(|buffer| *buffer.borrow_mut() = result);
    status
}

#[no_mangle]
pub extern "C" fn kjcontour_result_ptr() -> usize {
    RESULT.with(|result| result.borrow().as_ptr() as usize)
}

#[no_mangle]
pub extern "C" fn kjcontour_result_len() -> usize {
    RESULT.with(|result| result.borrow().len())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    fn evaluate(operation: &str, contours: Value, distance: f64) -> Value {
        serde_json::from_slice(&evaluate_json(&serde_json::to_vec(&json!({
            "operation": operation, "contours": contours, "distance": distance, "tolerance": 1e-7,
        })).unwrap())).unwrap()
    }

    #[test]
    fn json_decimal_coordinates_preserve_the_callers_f64_bits() {
        // JS JSON.stringify decimals that the default serde_json parser shifts
        // by one world-coordinate ULP before any geometric validation can run.
        for decimal in [
            "10000002.185602779",
            "9999997.814397221",
            "10000002.956991995",
            "9999997.043008005",
            "10000003.535533905",
            "0.21764705882352942",
            "0.9823529411764705",
        ] {
            let parsed: f64 = serde_json::from_str(decimal).unwrap();
            let expected: f64 = decimal.parse().unwrap();
            assert_eq!(parsed.to_bits(), expected.to_bits(), "{decimal}");
            let roundtrip: f64 =
                serde_json::from_slice(&serde_json::to_vec(&parsed).unwrap()).unwrap();
            assert_eq!(roundtrip.to_bits(), expected.to_bits(), "{decimal}");
        }
    }

    #[test]
    fn converted_source_proximity_is_strict_except_for_moving_offsets() {
        // Canonical ring from the boundary preview at (9e8, 9e8).
        // Rounding the arc endpoints increases the clearance from 6e-8
        // to one world ULP. The second, enlarged budget protects the
        // source geometry even though the represented curves are disjoint.
        let radius = 1. - 2_f64.powi(-23);
        let rows = [
            [-0.5, -1., 0.],
            [0.5, -radius, -1_f64.next_down()],
            [0.5, radius, 0.],
            [-0.5, 1., 0.],
        ];
        let numeric = 4.0790624985984147e-8;
        let relation = 2.1841875002803172e-7;
        let p = read_contour(&rows, numeric, &mut 2, false).unwrap();
        assert!(offset_guard::conditioned_intersects(&p, relation));
        assert!(!arrangement::self_crossing(&p, &mut 2).unwrap());
        for keep_major in [false, true] {
            assert!(matches!(read_contour(&rows, relation, &mut 2, keep_major),
                Err(message) if message.contains("Self-intersecting")));
        }
        for distance in [0., -0.] {
            let request = Request {
                operation: "offset".into(),
                distance: Some(distance),
                tolerance: relation,
                contours: vec![rows.map(|[x, y, b]| [9e8 - 0.5 + x, 9e8 + y, b]).to_vec()],
            };
            assert!(matches!(run_geometry(request),
                Err(message) if message.contains("Self-intersecting")));
        }
        for d in [-0.25, 0.25] {
            assert!(read_boundary(&rows, relation, &mut 2, false, Some(d)).is_ok());
        }
    }

    #[test]
    fn inexact_source_frames_are_refused_before_topology_calculation() {
        let x = 5e8;
        let ulp = 2.0_f64.powi(-24);
        for operation in ["offset", "union", "intersection", "difference"] {
            let result = evaluate(
                operation,
                json!([
                    [[x - 1.0, x + ulp, 1], [x + 1.0, x + ulp, 1]],
                    [[-x + ulp - 1.0, -x, 1], [-x + ulp + 1.0, -x, 1]]
                ]),
                1.00000002985,
            );
            assert!(result["error"]
                .as_str()
                .unwrap()
                .contains("exact source localization"));
        }
    }

    #[test]
    fn cumulative_output_frames_cannot_reuse_the_same_tolerance() {
        let eps = 2e-8;
        let distance = 1.000000021;
        let expected_radius: f64 = 1.0 + distance;
        let group_radius = ((1e8 + expected_radius) - (1e8 - expected_radius)) / 2.0;
        let final_radius =
            (((1e8 + expected_radius) + 1e8) - ((1e8 - expected_radius) + 1e8)) / 2.0;
        assert!((group_radius - expected_radius).abs() < eps);
        assert!((final_radius - group_radius).abs() < eps);
        assert!((final_radius - expected_radius).abs() > eps);
        let bytes = serde_json::to_vec(&json!({
            "operation":"offset", "distance":distance, "tolerance":eps,
            "contours":[[[2e8-1.0,0,1],[2e8+1.0,0,1]],[[-1,0,1],[1,0,1]]]
        }))
        .unwrap();
        let result: Value = serde_json::from_slice(&evaluate_json(&bytes)).unwrap();
        assert!(result["error"]
            .as_str()
            .unwrap()
            .contains("cumulative error"));
    }

    #[test]
    fn exactly_localized_near_tangent_circles_keep_their_native_boundary() {
        let center = 9e8;
        let separation = 2.0 - 2.0_f64.powi(-23);
        let result = evaluate(
            "intersection",
            json!([
                [[center - 1.0, 0, 1], [center + 1.0, 0, 1]],
                [
                    [center + separation - 1.0, 0, 1],
                    [center + separation + 1.0, 0, 1]
                ]
            ]),
            0.0,
        );
        assert!(result.get("error").is_none(), "{result}");
        let vertices = result["contours"][0]["vertices"].as_array().unwrap();
        let expected_half_height = ((1.0 - separation / 2.0) * (1.0 + separation / 2.0)).sqrt();
        let max_height = vertices
            .iter()
            .map(|point| point[1].as_f64().unwrap().abs())
            .fold(0.0_f64, f64::max);
        assert!(
            (max_height - expected_half_height).abs() <= 1e-7,
            "{result}"
        );
        for point in vertices {
            let x = point[0].as_f64().unwrap();
            let y = point[1].as_f64().unwrap();
            let d0 = (x - center).hypot(y);
            let d1 = (x - center - separation).hypot(y);
            assert!((d0 - 1.0).abs().min((d1 - 1.0).abs()) <= 1e-7);
            assert!(d0.max(d1) <= 1.0 + 1e-7);
        }
    }

    #[test]
    fn rotated_world_circles_preserve_offset_distance_or_refuse() {
        let center = 1e7;
        let eps = 1e-9;
        let mut accepted = 0;
        for i in 1..=24 {
            let radius = 3.0 + i as f64 / 11.0;
            let distance = 0.1 + i as f64 / 17.0;
            let q = radius / 2.0_f64.sqrt();
            let points = [[center + q, center + q], [center - q, center - q]];
            let input_radius =
                (points[0][0] - points[1][0]).hypot(points[0][1] - points[1][1]) / 2.0;
            let bytes = serde_json::to_vec(&json!({
                "operation":"offset", "distance":distance, "tolerance":eps,
                "contours":[[[points[0][0],points[0][1],1],[points[1][0],points[1][1],1]]]
            }))
            .unwrap();
            let result: Value = serde_json::from_slice(&evaluate_json(&bytes)).unwrap();
            if result.get("error").is_some() {
                continue;
            }
            accepted += 1;
            let vertices = result["contours"][0]["vertices"].as_array().unwrap();
            let a = [
                vertices[0][0].as_f64().unwrap(),
                vertices[0][1].as_f64().unwrap(),
            ];
            let b = [
                vertices[1][0].as_f64().unwrap(),
                vertices[1][1].as_f64().unwrap(),
            ];
            let output_radius = (a[0] - b[0]).hypot(a[1] - b[1]) / 2.0;
            let center_error = ((a[0] + b[0]) / 2.0 - center).hypot((a[1] + b[1]) / 2.0 - center);
            let boundary_error = center_error + (output_radius - input_radius - distance).abs();
            assert!(boundary_error <= eps, "circle {i}: {boundary_error}");
        }
        assert!(
            accepted > 0,
            "precision guard must preserve representable results"
        );
    }

    #[test]
    fn circles_keep_arcs_and_collapse() {
        let circle = json!([[[-5.0, 0.0, 1.0], [5.0, 0.0, 1.0]]]);
        let result = evaluate("offset", circle.clone(), 2.0);
        assert!((result["area"].as_f64().unwrap() - PI * 49.0).abs() < 1e-7);
        assert!(result["contours"][0]["vertices"]
            .as_array()
            .unwrap()
            .iter()
            .all(|v| v[2].as_f64().unwrap() != 0.0));
        assert_eq!(evaluate("offset", circle, -6.0)["contours"], json!([]));
    }

    #[test]
    fn difference_orients_the_hole() {
        let result = evaluate(
            "difference",
            json!([
                [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]],
                [[3, 3, 0], [7, 3, 0], [7, 7, 0], [3, 7, 0]]
            ]),
            0.0,
        );
        assert_eq!(result["area"], 84.0);
        assert_eq!(result["contours"][1]["hole"], true);
        assert_eq!(result["contours"][1]["area"], -16.0);
    }

    #[test]
    fn larger_than_semicircle_bulges_are_split_without_chords() {
        let result = evaluate("offset", json!([[[0, 0, 2], [2, 0, 0]]]), 0.0);
        let sweep = 4.0 * 2.0_f64.atan();
        let expected_area = 0.5 * 1.25_f64.powi(2) * (sweep - sweep.sin());
        assert!((result["area"].as_f64().unwrap() - expected_area).abs() < 1e-10);
        let vertices = result["contours"][0]["vertices"].as_array().unwrap();
        assert_eq!(vertices.len(), 3);
        assert_eq!(
            vertices
                .iter()
                .filter(|v| v[2].as_f64().unwrap() != 0.0)
                .count(),
            2
        );
        assert!(vertices.iter().all(|v| v[2].as_f64().unwrap().abs() <= 1.0));
    }

    #[test]
    fn rectangle_offset_area_uses_round_outer_joins_and_sharp_inner_joins() {
        let rectangle = json!([[[0, 0, 0], [100, 0, 0], [100, 50, 0], [0, 50, 0]]]);
        let outward = evaluate("offset", rectangle.clone(), 2.0);
        assert!((outward["area"].as_f64().unwrap() - (5000.0 + 600.0 + PI * 4.0)).abs() < 1e-7);
        assert_eq!(evaluate("offset", rectangle, -2.0)["area"], 4416.0);
    }

    #[test]
    fn holes_can_disappear_and_islands_can_merge() {
        let with_hole = json!([
            [[0, 0, 0], [100, 0, 0], [100, 50, 0], [0, 50, 0]],
            [[40, 20, 0], [40, 30, 0], [60, 30, 0], [60, 20, 0]]
        ]);
        let filled = evaluate("offset", with_hole, 6.0);
        assert_eq!(filled["contours"].as_array().unwrap().len(), 1);
        assert!((filled["area"].as_f64().unwrap() - (5000.0 + 1800.0 + PI * 36.0)).abs() < 1e-6);
        let merged = evaluate(
            "offset",
            json!([[[-11, 0, 1], [-1, 0, 1]], [[1, 0, 1], [11, 0, 1]]]),
            2.0,
        );
        let lens = 2.0 * 49.0 * (12.0_f64 / 14.0).acos() - 6.0 * 52.0_f64.sqrt();
        assert_eq!(merged["contours"].as_array().unwrap().len(), 1);
        assert!((merged["area"].as_f64().unwrap() - (98.0 * PI - lens)).abs() < 1e-7);
    }

    #[test]
    fn a_narrow_neck_splits_into_two_contours() {
        let result = evaluate(
            "offset",
            json!([[
                [0, 0, 0],
                [4, 0, 0],
                [4, 1.5, 0],
                [8, 1.5, 0],
                [8, 0, 0],
                [12, 0, 0],
                [12, 4, 0],
                [8, 4, 0],
                [8, 2.5, 0],
                [4, 2.5, 0],
                [4, 4, 0],
                [0, 4, 0]
            ]]),
            -1.0,
        );
        let contours = result["contours"].as_array().unwrap();
        assert_eq!(contours.len(), 2);
        assert!(contours
            .iter()
            .all(|c| c["hole"] == false && c["area"].as_f64().unwrap() > 4.0));
    }

    #[test]
    fn region_topology_rejects_wrong_winding_and_touching_boundaries() {
        assert!(evaluate(
            "offset",
            json!([
                [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]],
                [[3, 3, 0], [7, 3, 0], [7, 7, 0], [3, 7, 0]]
            ]),
            1.0
        )["error"]
            .is_string());
        assert!(evaluate(
            "offset",
            json!([
                [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]],
                [[10, 0, 0], [20, 0, 0], [20, 10, 0], [10, 10, 0]]
            ]),
            1.0
        )["error"]
            .is_string());
    }

    #[test]
    fn single_outline_reversal_and_translation_preserve_region_geometry() {
        let ccw = evaluate("offset", json!([[[-5, 0, 1], [5, 0, 1]]]), 2.0);
        let cw = evaluate("offset", json!([[[5, 0, -1], [-5, 0, -1]]]), 2.0);
        assert_eq!(ccw["area"], cw["area"]);
        let shifted = evaluate("offset", json!([[[995, 2000, 1], [1005, 2000, 1]]]), 2.0);
        assert!((shifted["area"].as_f64().unwrap() - ccw["area"].as_f64().unwrap()).abs() < 1e-7);
        let min_x = |r: &Value| {
            r["contours"][0]["vertices"]
                .as_array()
                .unwrap()
                .iter()
                .map(|v| v[0].as_f64().unwrap())
                .fold(f64::INFINITY, f64::min)
        };
        assert!((min_x(&shifted) - min_x(&ccw) - 1000.0).abs() < 1e-9);
    }

    #[test]
    fn small_parts_near_large_world_coordinates_keep_their_area() {
        let result = evaluate(
            "offset",
            json!([[
                [900000000, 900000000, 0],
                [900000010, 900000000, 0],
                [900000010, 900000010, 0],
                [900000000, 900000010, 0]
            ]]),
            -1.0,
        );
        assert_eq!(result["area"], 64.0);
        assert_eq!(result["contours"][0]["vertices"][0][0], 900000001.0);
    }

    #[test]
    fn world_coordinate_quantization_is_refused_and_receipts_measure_final_vertices() {
        let center = 9e8;
        for eps in [1e-9, 1e-7] {
            let bytes = serde_json::to_vec(&json!({
                "operation": "offset", "distance": 0.01, "tolerance": eps,
                "contours": [[[center + 0.1, center, 1], [center - 0.1, center, 1]]],
            }))
            .unwrap();
            let result: Value = serde_json::from_slice(&evaluate_json(&bytes)).unwrap();
            if eps == 1e-9 {
                assert!(result["error"]
                    .as_str()
                    .unwrap()
                    .contains("Coordinate translation"));
            } else {
                let vertices = result["contours"][0]["vertices"].as_array().unwrap();
                let diameter =
                    (vertices[0][0].as_f64().unwrap() - vertices[1][0].as_f64().unwrap()).abs();
                let final_area = PI * (diameter / 2.0).powi(2);
                assert!((result["area"].as_f64().unwrap() - final_area).abs() < 1e-15);
                assert_eq!(result["area"], result["contours"][0]["area"]);
                assert!((diameter / 2.0 - 0.11).abs() < eps);
            }
        }
    }

    #[test]
    fn far_separated_small_rings_keep_boolean_and_offset_area() {
        for shift in [1e8, 9e8] {
            let squares = json!([
                [
                    [shift, shift, 0],
                    [shift + 10.0, shift, 0],
                    [shift + 10.0, shift + 10.0, 0],
                    [shift, shift + 10.0, 0]
                ],
                [
                    [-shift, -shift, 0],
                    [-shift + 10.0, -shift, 0],
                    [-shift + 10.0, -shift + 10.0, 0],
                    [-shift, -shift + 10.0, 0]
                ]
            ]);
            assert_eq!(evaluate("union", squares.clone(), 0.0)["area"], 200.0);
            assert_eq!(evaluate("difference", squares.clone(), 0.0)["area"], 100.0);
            assert_eq!(evaluate("intersection", squares.clone(), 0.0)["area"], 0.0);
            let inward = evaluate("offset", squares.clone(), -1.0);
            assert_eq!(inward["area"], 128.0);
            assert_eq!(inward["contours"].as_array().unwrap().len(), 2);
            let outward = evaluate("offset", squares, 1.0);
            assert!((outward["area"].as_f64().unwrap() - 2.0 * (140.0 + PI)).abs() < 1e-6);
        }
    }

    #[test]
    fn far_islands_with_circle_holes_keep_offset_topology() {
        let shift = 9e8;
        let regions = json!([
            [
                [shift, shift, 0],
                [shift + 20.0, shift, 0],
                [shift + 20.0, shift + 20.0, 0],
                [shift, shift + 20.0, 0]
            ],
            [
                [shift + 8.0, shift + 10.0, -1],
                [shift + 12.0, shift + 10.0, -1]
            ],
            [
                [-shift, -shift, 0],
                [-shift + 20.0, -shift, 0],
                [-shift + 20.0, -shift + 20.0, 0],
                [-shift, -shift + 20.0, 0]
            ],
            [
                [-shift + 8.0, -shift + 10.0, -1],
                [-shift + 12.0, -shift + 10.0, -1]
            ]
        ]);
        let outward = evaluate("offset", regions.clone(), 1.0);
        assert!((outward["area"].as_f64().unwrap() - 960.0).abs() < 1e-6);
        assert_eq!(outward["contours"].as_array().unwrap().len(), 4);
        let inward = evaluate("offset", regions, -1.0);
        assert!((inward["area"].as_f64().unwrap() - (648.0 - 18.0 * PI)).abs() < 1e-6);
    }

    #[test]
    fn derived_radius_rejects_shallow_arcs_that_cannot_meet_absolute_tolerance() {
        for bulge in [1e-8, 2e-8, 1e-6] {
            let result = evaluate(
                "offset",
                json!([[
                    [-500000000, 0, bulge],
                    [500000000, 0, 0],
                    [500000000, 1000, 0],
                    [-500000000, 1000, 0]
                ]]),
                1.0,
            );
            assert!(result["error"]
                .as_str()
                .unwrap()
                .contains("Derived arc radius"));
        }
        assert!(
            evaluate("offset", json!([[[-5, 0, 1], [5, 0, 1]]]), 9e8)["error"]
                .as_str()
                .unwrap()
                .contains("Result arc radius")
        );
    }

    #[test]
    fn filtered_turn_matches_exact_integer_determinants() {
        use std::cmp::Ordering;
        let v = |x, y| PlineVertex::new(x, y, 0.0);
        let mut level = 2;
        let a = v(0.0, 0.0);
        let b = v(1.0, 1.0 - f64::EPSILON);
        let c = v(1.0 + f64::EPSILON, 1.0);
        assert_eq!(turn(a, b, c, &mut level), Ordering::Greater);
        assert_eq!(level, 3);
        assert_eq!(turn(a, c, b, &mut level), Ordering::Less);
        assert_eq!(turn(a, b, b, &mut level), Ordering::Equal);
        let t = f64::from_bits(1);
        assert_eq!(turn(a, v(t, 0.0), v(0.0, t), &mut level), Ordering::Greater);
        for i in 1..1025i128 {
            let n = 999_000_000 - i;
            let b = v(n as f64, (n - 1) as f64);
            let c = v((n + 1) as f64, n as f64);
            assert_eq!(turn(a, b, c, &mut level), (n * n).cmp(&((n + 1) * (n - 1))));
        }
    }

    #[test]
    fn inexact_center_is_optional_for_small_single_outlines_only() {
        let rows = json!([[[0.1, 0, 0], [8.0, 0, 0], [8.0, 4, 0], [0.1, 4, 0]]]);
        let probe = evaluate("offset", rows.clone(), 0.0);
        assert!(probe["error"]
            .as_str()
            .unwrap()
            .contains("exact source localization"));
        let r = evaluate("offset", rows, 1.0);
        assert!((r["area"].as_f64().unwrap() - (7.9 * 4.0 + 23.8 + PI)).abs() < 1e-7);
        let refused = evaluate(
            "offset",
            json!([[[0.1, 0, 0], [8.0, 0, 0], [8.0, 0, 0], [0.1, 4, 0]]]),
            1.0,
        );
        assert!(refused["error"].as_str().unwrap().contains("zero-length"));
    }

    #[test]
    fn tangent_exteriors_are_separate_and_keep_arc_directions() {
        let r = evaluate(
            "union",
            json!([[[-1, 0, 1], [1, 0, 1]], [[1, 0, 1], [3, 0, 1]]]),
            0.0,
        );
        let loops = r["contours"].as_array().unwrap();
        assert_eq!(loops.len(), 2);
        for ring in loops {
            assert!((ring["area"].as_f64().unwrap() - PI).abs() < 1e-12);
            assert!(ring["vertices"]
                .as_array()
                .unwrap()
                .iter()
                .all(|v| v[2].as_f64().unwrap() > 0.0));
        }
    }

    #[test]
    fn writeback_retains_tiny_simple_fragments_but_refuses_crossings() {
        let mut level = 2;
        let mut ring = Polyline::new_closed();
        for (x, y) in [(0., 1.), (1., 0.), (2., 1.), (1., 2.)] {
            ring.add(x * 1e-5, y * 1e-5, 0.);
        }
        assert!(check_straight_ring(&ring, &mut level).is_ok());
        ring.set(0, 1e-5, 0., 0.);
        ring.set(1, 0., 1e-5, 0.);
        assert!(check_straight_ring(&ring, &mut level).is_err());
        let mut flat = Polyline::new_closed();
        for (x, y) in [(0., 0.), (10., 0.), (2., 0.), (0., 10.)] {
            flat.add(x, y, 0.);
        }
        assert!(check_straight_ring(&flat, &mut level).is_err());
    }

    #[test]
    fn clipping_small_diagonal_corners_preserves_four_islands() {
        for e in [-5, -9, -13, -16] {
            let r = 2.0_f64.powi(e);
            let b = r * 1.5;
            let a = json!([
                [[-r, -r, 0], [r, -r, 0], [r, r, 0], [-r, r, 0]],
                [[-b, 0, 0], [0, -b, 0], [b, 0, 0], [0, b, 0]]
            ]);
            for (op, count, area) in [
                ("difference", 4, 0.5),
                ("union", 1, 5.0),
                ("intersection", 1, 3.5),
            ] {
                let out = evaluate(op, a.clone(), 0.0);
                assert_eq!(out["contours"].as_array().unwrap().len(), count);
                assert!((out["area"].as_f64().unwrap() / (r * r) - area).abs() < 1e-10);
            }
        }
    }

    #[test]
    fn invalid_inputs_are_errors() {
        assert!(evaluate(
            "offset",
            json!([[[0, 0, 1e-9], [1000000000, 0, 0], [0, 100, 0]]]),
            1.0
        )["error"]
            .as_str()
            .unwrap()
            .contains("bulges smaller than 1e-8"));
        assert!(evaluate(
            "union",
            json!([
                [[0, 0, 0], [2, 2, 0], [0, 2, 0], [2, 0, 0]],
                [[0, 0, 0], [2, 0, 0], [2, 2, 0], [0, 2, 0]]
            ]),
            0.0
        )["error"]
            .is_string());
        assert!(
            evaluate("offset", json!([[[0, 0, 0], [0, 0, 0], [1, 1, 0]]]), 1.0)["error"]
                .is_string()
        );
    }
}

#[cfg(test)]
mod event_buffer_tests {
    use super::*;
    #[test]
    fn events_share_only_owned_buffers_and_replace_prior_results() {
        let req = br#"{"edges":[[0,0,0,1,0]],"pairs":[[0,0]]}"#;
        let ptr = kjcontour_alloc(req.len());
        assert_ne!(ptr, 0);
        INPUTS.with(|inputs| {
            inputs
                .borrow_mut()
                .get_mut(&ptr)
                .unwrap()
                .copy_from_slice(req)
        });
        assert_eq!(kjcontour_run_events(ptr, req.len() - 1), 1);
        assert_eq!(kjcontour_run_events(ptr, req.len()), 0);
        RESULT.with(|r| assert_eq!(&r.borrow()[..], b"[null]"));
        kjcontour_free(ptr, req.len());
        assert_eq!(kjcontour_run_events(ptr, req.len()), 1);
        RESULT.with(|r| assert!(r.borrow().starts_with(br#"{"error":"#)));
    }
}
