//! Regularized Boolean operations on axis-aligned rings. The grid consists
//! solely of ordered input coordinates. No rounded midpoints or epsilon joins.
use super::{stable_area, PlineSource, PlineSourceMut, Polyline};

const MAX_NODES: usize = 262_144;
type Output = Vec<(Polyline, bool, f64)>;

pub(super) fn boolean(
    rings: &[Polyline],
    op: &str,
    eps: f64,
    level: &mut u8,
) -> Result<Option<Output>, String> {
    if !rings.iter().all(|p| {
        p.iter_segments()
            .all(|(a, b)| a.bulge == 0. && (a.x == b.x || a.y == b.y))
    }) {
        return Ok(None);
    }
    let mut xs = Vec::new();
    let mut ys = Vec::new();
    for v in rings.iter().flat_map(|p| p.iter_vertexes()) {
        xs.push(v.x);
        ys.push(v.y);
    }
    for axis in [&mut xs, &mut ys] {
        axis.sort_unstable_by(f64::total_cmp);
        axis.dedup();
    }
    let (w, h) = (xs.len(), ys.len());
    // Ordinary small rectangles stay on the established path. Use the grid
    // when edge proximity could change topology or the input is more complex.
    let near = |axis: &[f64]| axis.windows(2).any(|s| s[1] - s[0] <= 4. * eps);
    let sensitive = near(&xs) || near(&ys);
    if !sensitive && rings.iter().all(|p| p.vertex_count() == 4) {
        return Ok(None);
    }
    if w * h > MAX_NODES {
        if sensitive {
            return Err("Orthogonal precision grid exceeds node budget".into());
        }
        return Ok(None);
    }
    *level = (*level).max(3);
    let index = |axis: &[f64], v: f64| {
        axis.binary_search_by(|q| q.partial_cmp(&v).unwrap())
            .unwrap()
    };
    let mut cells = vec![0u8; w * h];
    // Bits 0 and 1 track parity. A horizontal ray counts vertical edges in
    // the open slab from one input ordinate to the next.
    for (i, p) in rings.iter().enumerate() {
        for (a, b) in p.iter_segments().filter(|(a, b)| a.x == b.x) {
            let x = index(&xs, a.x);
            let ya = index(&ys, a.y);
            let yb = index(&ys, b.y);
            for y in ya.min(yb)..ya.max(yb) {
                cells[y * w + x] ^= 1 << i;
            }
        }
    }
    let mut edges = vec![0u8; w * h];
    let mut expected = 0.;
    for y in 0..h - 1 {
        let mut parity = 0;
        for x in 0..w {
            let k = y * w + x;
            parity ^= cells[k];
            if x == w - 1 {
                if parity != 0 {
                    return Err("Invalid orthogonal contour parity".into());
                }
                break;
            }
            let filled = match op {
                "union" => parity != 0,
                "intersection" => parity == 3,
                "difference" => parity == 1,
                _ => return Err("Unsupported contour operation".into()),
            };
            cells[k] = u8::from(filled);
            if filled {
                expected += (xs[x + 1] - xs[x]) * (ys[y + 1] - ys[y]);
            }
        }
    }
    // Directed edges have filled cells on their left. Only exposed edges
    // remain. Directions in order are east, north, west and south.
    for y in 0..h - 1 {
        for x in 0..w - 1 {
            let k = y * w + x;
            if cells[k] == 0 {
                continue;
            }
            if y == 0 || cells[k - w] == 0 {
                edges[k] |= 1;
            }
            if x == w - 2 || cells[k + 1] == 0 {
                edges[k + 1] |= 2;
            }
            if y == h - 2 || cells[k + w] == 0 {
                edges[k + w + 1] |= 4;
            }
            if x == 0 || cells[k - 1] == 0 {
                edges[k + w] |= 8;
            }
        }
    }
    let mut output = Vec::new();
    let mut vertices = 0;
    let mut measured = 0.;
    for start in 0..edges.len() {
        while edges[start] != 0 {
            let mut p = Polyline::new_closed();
            let mut at = start;
            let first = edges[start].trailing_zeros() as u8;
            let mut d = first;
            loop {
                edges[at] &= !(1 << d);
                at = match d {
                    0 => at + 1,
                    1 => at + w,
                    2 => at - 1,
                    _ => at - w,
                };
                // A left turn separates point-touching components.
                let mask = edges[at] | if at == start { 1 << first } else { 0 };
                let next = [(d + 1) % 4, d, (d + 3) % 4]
                    .into_iter()
                    .find(|v| mask & (1 << v) != 0)
                    .ok_or("Open orthogonal boundary")?;
                if next != d {
                    p.add(xs[at % w], ys[at / w], 0.);
                    vertices += 1;
                    if vertices > super::MAX_OUTPUT_VERTICES {
                        return Err("Result exceeds the vertex limit".into());
                    }
                }
                if at == start && next == first {
                    break;
                }
                d = next;
            }
            let area = stable_area(&p);
            measured += area;
            output.push((p, area < 0., 0.));
            if output.len() > super::MAX_OUTPUT_LOOPS {
                return Err("Result exceeds the contour limit".into());
            }
        }
    }
    if !measured.is_finite() || (measured - expected).abs() > eps * eps + expected * 1e-9 {
        return Err("Orthogonal boundary failed cell area check".into());
    }
    Ok(Some(output))
}

#[cfg(test)]
mod tests {
    use super::super::{run_geometry, Request};
    fn rect(x: f64, y: f64, u: f64, v: f64) -> Vec<[f64; 3]> {
        vec![[x, y, 0.], [u, y, 0.], [u, v, 0.], [x, v, 0.]]
    }
    #[test]
    fn tiny_clearances_are_never_treated_as_point_contacts() {
        for o in [0., 99_000_000.] {
            let gap = 2.0f64.powi(-25);
            let run = |op: &str, d: f64| {
                run_geometry(Request {
                    operation: op.into(),
                    tolerance: 1e-7,
                    distance: None,
                    contours: vec![rect(o, 0., o + 1., 1.), rect(o + 1. + d, 0., o + 2., 1.)],
                })
            };
            assert_eq!(run("union", gap).unwrap().contours.len(), 2);
            assert_eq!(run("difference", gap).unwrap().area, 1.);
            assert_eq!(run("union", -gap).unwrap().area, 2.);
            assert_eq!(run("intersection", gap).unwrap().area, 0.);
            // The strip is narrower than eps, but both boundaries are exact.
            let strip = run("intersection", -gap).unwrap();
            assert_eq!(strip.area, gap);
            assert_eq!(strip.contours[0].vertices.len(), 4);
        }
    }

    #[test]
    fn concave_lines_can_split_or_form_a_hole() {
        let a = vec![
            [0., 0., 0.],
            [6., 0., 0.],
            [6., 6., 0.],
            [4., 6., 0.],
            [4., 2., 0.],
            [2., 2., 0.],
            [2., 6., 0.],
            [0., 6., 0.],
        ];
        let run = |op: &str| {
            run_geometry(Request {
                operation: op.into(),
                tolerance: 1e-7,
                distance: None,
                contours: vec![a.clone(), rect(-1., 4., 7., 5.)],
            })
            .unwrap()
        };
        let u = run("union");
        assert_eq!(u.area, 32.);
        assert_eq!(u.contours.iter().filter(|c| c.hole).count(), 1);
        let i = run("intersection");
        assert_eq!(i.area, 4.);
        assert_eq!(i.contours.len(), 2);
        let d = run("difference");
        assert_eq!(d.area, 24.);
        assert_eq!(d.contours.len(), 3);
    }
}
