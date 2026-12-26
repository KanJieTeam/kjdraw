//! Select a shared exact frame for offset or linear operands that cannot use their
//! bounding-box midpoint. Never localize interacting operands independently.
use super::{checked_translation, PlineSource, Polyline, Request};

pub(super) fn source(mid: [f64; 2], request: &Request) -> [f64; 2] {
    let eligible = match request.operation.as_str() {
        "offset" => {
            request.contours.len() > 1
                && request.distance.is_some_and(|d| d.is_finite() && d != 0.0)
        }
        "intersection" | "difference" | "union" => request.contours.len() == 2,
        _ => false,
    };
    if !eligible {
        return mid;
    }
    choose(
        mid,
        || request.contours.iter().flatten().copied(),
        request.tolerance,
        request.operation == "offset",
    )
}

// The second translation in offset_regions must meet the same contract.
// A separate group can contain just one member of a multi-contour request.
pub(super) fn group(mid: [f64; 2], members: &[Polyline], eps: f64) -> [f64; 2] {
    choose(
        mid,
        || {
            members
                .iter()
                .flat_map(|ring| ring.iter_vertexes().map(|p| [p.x, p.y, p.bulge]))
        },
        eps,
        true,
    )
}

// For a one-sided interval, pick the next power of two above the endpoint
// nearest zero. Subtractions near that anchor are exact by Sterbenz's lemma.
// Far endpoints can still fail, so every source is checked explicitly.
// Intervals spanning zero have an exact identity frame on that axis.
fn anchor(lo: f64, hi: f64) -> f64 {
    let nearest = if lo > 0.0 {
        lo
    } else if hi < 0.0 {
        hi
    } else {
        return 0.0;
    };
    let bits = nearest.to_bits();
    let exponent = (bits >> 52) & 0x7ff;
    if exponent == 0 {
        return 0.0;
    }
    f64::from_bits((bits & (1 << 63)) | ((exponent + 1) << 52))
}

fn choose<I: Iterator<Item = [f64; 3]>>(
    mid: [f64; 2],
    rows: impl Fn() -> I,
    eps: f64,
    offset: bool,
) -> [f64; 2] {
    let mut lo = [f64::INFINITY; 2];
    let mut hi = [f64::NEG_INFINITY; 2];
    let mut replace = [false; 2];
    for [x, y, bulge] in rows() {
        // Retain the Boolean midpoint contract. For offsets the alternate
        // frame must preserve every endpoint exactly in both directions;
        // directed bulges are dimensionless and invariant under translation.
        if !offset && bulge != 0.0 {
            return mid;
        }
        let (_, residual) = checked_translation(x, y, -mid[0], -mid[1]);
        for (axis, value) in [x, y].into_iter().enumerate() {
            lo[axis] = lo[axis].min(value);
            hi[axis] = hi[axis].max(value);
            replace[axis] |= residual[axis] != 0.0;
        }
    }
    if replace == [false; 2] {
        return mid;
    }
    let mut origin = mid;
    for axis in 0..2 {
        if replace[axis] {
            origin[axis] = anchor(lo[axis], hi[axis]);
        }
    }
    // Require exact forward and inverse translation, even if a lossy
    // subtraction could round back to the original floating-point value.
    // Keep the same headroom as the single-offset policy on both axes.
    for [x, y, _] in rows() {
        let ([u, v], residual) = checked_translation(x, y, -origin[0], -origin[1]);
        let (back, inverse) = checked_translation(u, v, origin[0], origin[1]);
        if residual != [0.; 2]
            || inverse != [0.; 2]
            || back != [x, y]
            || u.abs().max(v.abs()) * (32.0 * f64::EPSILON) > eps
        {
            // Leave the original refusal to require_exact_source_translation.
            return mid;
        }
    }
    origin
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::run_geometry;
    type Ring = Vec<[f64; 3]>;

    fn rect(x: f64, y: f64, w: f64, top: f64) -> Ring {
        vec![[x, y, 0.], [x + w, y, 0.], [x + w, top, 0.], [x, top, 0.]]
    }

    fn request(operation: &str, contours: Vec<Ring>, distance: Option<f64>) -> Request {
        Request {
            operation: operation.to_owned(),
            contours,
            distance,
            tolerance: 1e-7,
        }
    }

    #[test]
    fn exact_axis_anchor_when_first_vertex_and_midpoint_both_lose_bits() {
        let x = 99_000_000.;
        let a = rect(x, 0.1, 8., 8.);
        let b = rect(x + 4., 1., 8., 5.);
        let mid = [x + 6., 4.05];
        assert_ne!(checked_translation(0., 8., 0., -0.1).1[1], 0.);
        assert_ne!(checked_translation(0., 0.1, 0., -mid[1]).1[1], 0.);
        for (operation, area) in [("intersection", 16.), ("union", 79.2), ("difference", 47.2)] {
            for rotation in 0..4 {
                let mut left = a.clone();
                left.rotate_left(rotation);
                let r = request(operation, vec![left, b.clone()], None);
                assert_eq!(source(mid, &r), [x + 6., 0.125]);
                let result = run_geometry(r).unwrap();
                assert_eq!(result.contours.len(), 1);
                assert!((result.area - area).abs() < 1e-10);
                assert!(result.contours[0].vertices.iter().all(|v| v[2] == 0.));
            }
        }
    }

    #[test]
    fn both_offset_frames_are_exact_for_separated_rectangles() {
        for sign in [-1., 1.] {
            let mut inputs = vec![
                rect(99_000_000., 0.1, 8., 8.),
                rect(99_000_020., 1., 8., 5.),
            ];
            for ring in &mut inputs {
                for v in ring.iter_mut() {
                    v[1] *= sign;
                }
                if sign < 0. {
                    ring.reverse();
                }
            }
            let result = run_geometry(request("offset", inputs, Some(-0.25))).unwrap();
            assert_eq!(result.contours.len(), 2);
            assert!((result.area - 7.5 * (7.4 + 3.5)).abs() < 1e-10);
        }
    }

    #[test]
    fn safe_nonzero_frame_can_fit_when_world_and_midpoint_cannot() {
        // A zero frame would violate the local-scale gate at the far edge.
        let a = 3_000_000.1;
        let b = 16_000_000.;
        let mid = [(a + b) / 2., 2.];
        let r = request(
            "intersection",
            vec![rect(a, 0., b - a, 4.), rect(5_000_000., 1., 4., 3.)],
            None,
        );
        assert!(b * 32. * f64::EPSILON > r.tolerance);
        assert_ne!(checked_translation(a, 0., -mid[0], 0.).1[0], 0.);
        assert_eq!(source(mid, &r), [4_194_304., 2.]);
        let out = run_geometry(r).unwrap();
        assert_eq!(out.area, 8.);
    }

    #[test]
    fn probes_arcs_and_unconditioned_linear_inputs_keep_the_old_refusal() {
        let a = rect(0.1, 0., 7.9, 4.);
        let b = rect(2., 1., 2., 3.);
        for contours in [vec![a.clone()], vec![a.clone(), b.clone()]] {
            let r = request("offset", contours, Some(0.));
            assert!(run_geometry(r)
                .unwrap_err()
                .contains("exact source localization"));
        }
        let disk = |x: f64| vec![[x - 1., 0., 1.], [x + 1., 0., 1.]];
        let r = request(
            "intersection",
            vec![disk(0.1), disk(2.1 - 2f64.powi(-26))],
            None,
        );
        assert!(run_geometry(r)
            .unwrap_err()
            .contains("exact source localization"));
        let r = request("union", vec![a, rect(99_000_000., 1., 8., 5.)], None);
        assert!(run_geometry(r)
            .unwrap_err()
            .contains("exact source localization"));
    }
}
