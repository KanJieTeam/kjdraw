use cavalier_contours::polyline::{
    BooleanOp, BooleanResultInfo, PlineBooleanOptions, PlineOffsetOptions, PlineSource,
    PlineSourceMut, Polyline,
};
use clipper2_src as _;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    io::{self, BufRead},
    time::Instant,
};

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Op {
    Intersection,
    Union,
    Difference,
    Offset,
}

type Ring = Vec<[f64; 3]>;

#[derive(Deserialize)]
struct Request {
    id: String,
    operation: Op,
    contours: Vec<Ring>,
    distance: Option<f64>,
    tolerance: f64,
}

fn run_cavalier(input: &Request, local: bool, emit: bool) -> Result<Value, &'static str> {
    let [ox, oy, _] = if local { input.contours[0][0] } else { [0.; 3] };
    let polyline = |ring: &Ring| {
        let mut p = Polyline::new_closed();
        for &[x, y, b] in ring {
            p.add(x - ox, y - oy, b);
        }
        p
    };
    let subject = polyline(&input.contours[0]);
    let mut contours = Vec::new();
    let (mut outer_raw, mut inner_raw, mut outer, mut inner) = (0., 0., 0., 0.);
    let (mut exteriors, mut holes) = (0usize, 0usize);
    let mut measure = |mut ring: Polyline, role: Option<bool>| {
        if !ring.is_closed() || ring.vertex_count() < 2 {
            return Err("invalid ring");
        }
        let vertices: Ring = if emit {
            ring.iter_vertexes()
                .map(|p| [p.x + ox, p.y + oy, p.bulge])
                .collect()
        } else {
            Vec::new()
        };
        let direct = ring.area().abs();
        let v = ring.at(0);
        ring.translate_mut(-v.x, -v.y);
        let centered = ring.area();
        let hole = role.unwrap_or(centered < 0.);
        if hole {
            inner_raw += direct;
            inner += centered.abs();
            holes += 1;
        } else {
            outer_raw += direct;
            outer += centered.abs();
            exteriors += 1;
        }
        if emit {
            contours.push(json!({"hole":hole,"vertices":vertices}));
        }
        Ok(())
    };
    if matches!(input.operation, Op::Offset) {
        let options = PlineOffsetOptions {
            pos_equal_eps: input.tolerance,
            offset_dist_eps: input.tolerance,
            ..Default::default()
        };
        // Cavalier offsets to the left for positive distances. A CCW
        // contour's exterior lies to its right.
        for ring in
            subject.parallel_offset_opt(-input.distance.ok_or("missing distance")?, &options)
        {
            measure(ring, None)?;
        }
    } else {
        let clip = polyline(&input.contours[1]);
        let op = match input.operation {
            Op::Intersection => BooleanOp::And,
            Op::Union => BooleanOp::Or,
            Op::Difference => BooleanOp::Not,
            Op::Offset => unreachable!(),
        };
        let options = PlineBooleanOptions {
            pos_equal_eps: input.tolerance,
            ..Default::default()
        };
        let result = subject.boolean_opt(&clip, op, &options);
        if matches!(result.result_info, BooleanResultInfo::InvalidInput) {
            return Err("invalid input");
        }
        for r in result.pos_plines {
            measure(r.pline, Some(false))?;
        }
        for r in result.neg_plines {
            measure(r.pline, Some(true))?;
        }
    }
    let area = outer - inner;
    if !area.is_finite() || area < 0. {
        return Err("invalid area");
    }
    let mut answer = json!({"area":area,"exteriors":exteriors,"holes":holes,
        "nativeArea":outer_raw-inner_raw});
    if emit {
        answer["contours"] = Value::Array(contours);
    }
    Ok(answer)
}

struct PathCollector {
    origin: [f64; 3],
    contours: Vec<Value>,
}

unsafe extern "C" fn collect_path(
    context: *mut std::ffi::c_void,
    points: *const i64,
    count: usize,
    hole: i32,
) {
    // SAFETY: the C++ adapter supplies the untouched PathCollector pointer
    // and an array of count pairs that lives until this call returns.
    let output = unsafe { &mut *context.cast::<PathCollector>() };
    let xy = unsafe { std::slice::from_raw_parts(points.cast::<[i64; 2]>(), count) };
    let vertices: Ring = xy
        .iter()
        .map(|p| {
            [
                output.origin[0] + p[0] as f64 / SCALE,
                output.origin[1] + p[1] as f64 / SCALE,
                0.,
            ]
        })
        .collect();
    output
        .contours
        .push(json!({"vertices":vertices,"hole":hole!=0}));
}

unsafe extern "C" {
    fn clip_paths(
        op: i32,
        points: *const i64,
        first: usize,
        total: usize,
        area: *mut f64,
        exteriors: *mut usize,
        holes: *mut usize,
        delta: f64,
        arc_tolerance: f64,
        context: *mut std::ffi::c_void,
        collect: unsafe extern "C" fn(*mut std::ffi::c_void, *const i64, usize, i32),
    ) -> i32;
}

const SCALE: f64 = 1e9;
const MAX_COORD: f64 = 1e15;
const MAX_POINTS: usize = 200_000;

fn append_integer(output: &mut Vec<[i64; 2]>, x: f64, y: f64) -> Result<(), &'static str> {
    let a = x * SCALE;
    let b = y * SCALE;
    if !a.is_finite() || !b.is_finite() || a.abs() > MAX_COORD || b.abs() > MAX_COORD {
        return Err("outside benchmark grid");
    }
    output.push([a.round() as i64, b.round() as i64]);
    Ok(())
}

// Only linear rings and a canonical two-semicircle disk are in the corpus.
fn flatten(
    ring: &Ring,
    origin: [f64; 3],
    tolerance: f64,
    output: &mut Vec<[i64; 2]>,
) -> Result<f64, &'static str> {
    let [ox, oy, _] = origin;
    if ring.iter().all(|v| v[2] == 0.) && ring.len() >= 3 {
        for &[x, y, _] in ring {
            append_integer(output, x - ox, y - oy)?;
        }
        return Ok(0.);
    }
    if ring.len() != 2
        || ring[0][2] != 1.
        || ring[1][2] != 1.
        || ring[0][1] != ring[1][1]
        || ring[0][0] >= ring[1][0]
    {
        return Err("unsupported");
    }
    let radius = (ring[1][0] - ring[0][0]) / 2.;
    let cx = ring[0][0] - ox + radius;
    let cy = ring[0][1] - oy;
    let pi = std::f64::consts::PI;
    // Sagitta = 2r sin²(pi/(2n)). Reserve half the tolerance for flattening.
    let angle = (tolerance / (4. * radius)).sqrt().min(1.).asin();
    let quadrants = (pi / (8. * angle)).ceil().max(1.);
    if quadrants > (MAX_POINTS / 4) as f64 {
        return Err("flattening limit");
    }
    let n = 4 * quadrants as usize;
    for i in 0..n {
        let (s, c) = (2. * pi * i as f64 / n as f64).sin_cos();
        append_integer(output, cx - radius * c, cy - radius * s)?;
    }
    Ok(2. * radius * (pi / (2. * n as f64)).sin().powi(2))
}

fn run_clipper(input: &Request, emit: bool) -> Result<Value, &'static str> {
    if matches!(input.operation, Op::Offset) && input.contours[0].iter().any(|v| v[2] != 0.) {
        return Err("disk offset outside Clipper2 benchmark");
    }
    let origin = input.contours[0][0];
    let mut points = Vec::new();
    let h0 = flatten(&input.contours[0], origin, input.tolerance, &mut points)?;
    let first = points.len();
    let h1 = if let Some(second) = input.contours.get(1) {
        flatten(second, origin, input.tolerance, &mut points)?
    } else {
        0.
    };
    let delta = input.distance.unwrap_or(0.) * SCALE;
    let arc_tol = input.tolerance / 2.;
    if matches!(input.operation, Op::Offset) {
        if delta.abs() > MAX_COORD {
            return Err("outside benchmark grid");
        }
        // Reject offsets that could generate excessive round join tessellation.
        if delta > 0.
            && delta / SCALE
                > arc_tol
                    / (2.
                        * (std::f64::consts::PI / (2. * MAX_POINTS as f64))
                            .sin()
                            .powi(2))
        {
            return Err("flattening limit");
        }
    }
    let mut output = PathCollector {
        origin,
        contours: Vec::new(),
    };
    let emit = emit && h0 == 0. && h1 == 0.;
    let context = if emit {
        std::ptr::from_mut(&mut output).cast()
    } else {
        std::ptr::null_mut()
    };
    let op = match input.operation {
        Op::Intersection => 0,
        Op::Union => 1,
        Op::Difference => 2,
        Op::Offset => 3,
    };
    let (mut area, mut exteriors, mut holes) = (0., 0, 0);
    // SAFETY: [i64;2] is contiguous. The C++ call copies the XY pairs, writes
    // the distinct scalars and invokes collect_path synchronously. No pointers
    // are retained and all C++ exceptions are caught.
    let status = unsafe {
        clip_paths(
            op,
            points.as_ptr().cast(),
            first,
            points.len(),
            &mut area,
            &mut exteriors,
            &mut holes,
            delta,
            arc_tol * SCALE,
            context,
            collect_path,
        )
    };
    if status != 0 || !area.is_finite() || area < 0. {
        return Err("clipper result invalid");
    }
    let mut answer = json!({"area":area/(SCALE*SCALE),"exteriors":exteriors,"holes":holes,
        "scale":SCALE,"segments":points.len(),"sagitta":h0.max(h1)});
    if matches!(input.operation, Op::Offset) {
        answer["arcTolerance"] = json!(arc_tol);
    }
    if emit {
        answer["contours"] = Value::Array(output.contours);
    }
    Ok(answer)
}
fn evaluate(engine: &str, input: &Request, emit: bool) -> Result<Value, &'static str> {
    let offset = matches!(input.operation, Op::Offset);
    if input.contours.len() != if offset { 1 } else { 2 }
        || (offset && input.distance.is_none())
        || input
            .contours
            .iter()
            .any(|ring| !(2..=4096).contains(&ring.len()))
        || !(1e-9..=1e-2).contains(&input.tolerance)
    {
        return Err("unsupported");
    }
    match engine {
        "cavalier" => run_cavalier(input, false, emit),
        "cavalier-local" => run_cavalier(input, true, emit),
        _ => run_clipper(input, emit),
    }
}

fn main() -> io::Result<()> {
    let mut args = std::env::args().skip(1);
    let engine = args.next().unwrap_or_default();
    let mode = args.next();
    let emit = mode.is_none();
    if (!emit && mode.as_deref() != Some("--summary"))
        || args.next().is_some()
        || !matches!(engine.as_str(), "cavalier" | "cavalier-local" | "clipper2")
    {
        eprintln!(
            "usage: planar-compare cavalier|cavalier-local|clipper2 [--summary] <cases.jsonl"
        );
        std::process::exit(2);
    }
    for line in io::stdin().lock().lines() {
        let input: Request = serde_json::from_str(&line?)?;
        let start = Instant::now();
        let mut result = match std::panic::catch_unwind(|| evaluate(&engine, &input, emit)) {
            Ok(Ok(mut answer)) => {
                answer["ok"] = json!(true);
                answer
            }
            Ok(Err(reason)) => json!({"ok":false,"reason":reason}),
            Err(_) => json!({"ok":false,"reason":"panic"}),
        };
        result["micros"] = json!(start.elapsed().as_secs_f64() * 1e6);
        result["id"] = json!(input.id);
        println!("{result}");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn check(input: Request, area: f64, exteriors: usize, holes: usize, eps: f64) {
        for name in ["cavalier", "cavalier-local", "clipper2"] {
            let result = evaluate(name, &input, true).unwrap();
            assert_eq!(result["exteriors"], exteriors, "{name}");
            assert_eq!(result["holes"], holes, "{name}");
            if name == "clipper2" && input.contours.iter().flatten().any(|p| p[2] != 0.) {
                assert!(result.get("contours").is_none());
            } else {
                assert_eq!(
                    result["contours"].as_array().unwrap().len(),
                    exteriors + holes
                );
            }
            let error = (result["area"].as_f64().unwrap() - area).abs();
            assert!(error <= eps, "{name} error {error}");
            if name == "clipper2" {
                assert!(result["sagitta"].as_f64().unwrap() <= input.tolerance / 2.);
            }
        }
    }

    fn square(x: f64, w: f64) -> Ring {
        vec![
            [x, x, 0.],
            [x + w, x, 0.],
            [x + w, x + w, 0.],
            [x, x + w, 0.],
        ]
    }

    fn request(operation: Op, a: Ring, b: Ring) -> Request {
        Request {
            id: "test".into(),
            operation,
            contours: vec![a, b],
            distance: None,
            tolerance: 1e-7,
        }
    }

    fn offset(ring: Ring, distance: f64) -> Request {
        Request {
            id: "offset".into(),
            operation: Op::Offset,
            contours: vec![ring],
            distance: Some(distance),
            tolerance: 1e-7,
        }
    }

    #[test]
    fn square_offsets() {
        let x = 99_999_900.;
        check(
            offset(square(x, 4.), 1.),
            32. + std::f64::consts::PI,
            1,
            0,
            4e-7,
        );
        check(offset(square(x, 4.), -1.), 4., 1, 0, 1e-12);
        check(offset(square(x, 4.), -2.), 0., 0, 0, 0.);
        check(offset(square(x, 4.), -3.), 0., 0, 0, 0.);
    }

    #[test]
    fn disk_offsets() {
        for (distance, radius) in [(1., 3.), (-1., 1.), (-2., 0.), (-3., 0.)] {
            let input = offset(vec![[-2., 0., 1.], [2., 0., 1.]], distance);
            for engine in ["cavalier", "cavalier-local"] {
                let result = evaluate(engine, &input, true).unwrap();
                let count = usize::from(radius > 0.);
                assert_eq!(result["exteriors"], count);
                assert_eq!(result["holes"], 0);
                assert_eq!(result["contours"].as_array().unwrap().len(), count);
                assert!(
                    (result["area"].as_f64().unwrap() - std::f64::consts::PI * radius * radius)
                        .abs()
                        < 1e-12
                );
                if count > 0 {
                    let vertices = result["contours"][0]["vertices"].as_array().unwrap();
                    assert_eq!(vertices.len(), 2);
                    for vertex in vertices {
                        // tan(pi/4) may round one ULP away from the exact bulge.
                        assert!((vertex[2].as_f64().unwrap() - 1.).abs() <= f64::EPSILON);
                    }
                }
            }
            assert!(evaluate("clipper2", &input, true).is_err());
        }
    }

    #[test]
    fn contours_in_world_coordinates() {
        let x = 99_999_900.;
        let input = request(Op::Difference, square(x, 4.), square(x + 1., 2.));
        for engine in ["cavalier", "cavalier-local", "clipper2"] {
            let result = evaluate(engine, &input, true).unwrap();
            let rings = result["contours"].as_array().unwrap();
            assert_eq!(rings.len(), 2);
            for hole in [true, false] {
                let ring = rings.iter().find(|r| r["hole"] == hole).unwrap();
                let vertices = ring["vertices"].as_array().unwrap();
                assert_eq!(vertices.len(), 4);
                let a = if hole { x + 1. } else { x };
                let b = if hole { x + 3. } else { x + 4. };
                for v in vertices {
                    assert!(v[0] == a || v[0] == b);
                    assert!(v[1] == a || v[1] == b);
                    assert_eq!(v[2], 0.);
                }
            }
            assert!(
                evaluate(engine, &input, false)
                    .unwrap()
                    .get("contours")
                    .is_none()
            );
        }
    }

    #[test]
    fn translated_intersection() {
        let x = 99_999_900.;
        check(
            request(Op::Intersection, square(x, 4.), square(x + 1., 4.)),
            9.,
            1,
            0,
            1e-12,
        );
    }

    #[test]
    fn nested_subtraction() {
        check(
            request(Op::Difference, square(0., 4.), square(1., 2.)),
            12.,
            1,
            1,
            1e-12,
        );
    }

    #[test]
    fn disjoint_disk_and_square() {
        let disk = vec![[-1., 0., 1.], [1., 0., 1.]];
        check(
            request(Op::Union, disk, square(2., 1.)),
            std::f64::consts::PI + 1.,
            2,
            0,
            4e-7,
        );
    }
}
