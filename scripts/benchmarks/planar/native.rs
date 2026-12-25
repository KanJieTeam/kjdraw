// Compiled as a child of an isolated copy of the production crate root.
// Both paths consume an owned Request and return fully materialized world rings.
use super::*;
use cavalier_contours::polyline::{
    BooleanOp, BooleanResultInfo, PlineBooleanOptions, PlineOffsetOptions,
};
use std::{hint::black_box, io::Read, time::Instant};

type Answer = Result<ResultGeometry, String>;
type Engine = fn(Request) -> Answer;

fn cavalier<const LOCAL: bool>(req: Request) -> Answer {
    let [ox, oy, _] = if LOCAL { req.contours[0][0] } else { [0.; 3] };
    let read = |ring: &Vec<[f64; 3]>| {
        Polyline::from_iter(
            ring.iter()
                .map(|&[x, y, b]| PlineVertex::new(x - ox, y - oy, b)),
            true,
        )
    };
    let subject = read(&req.contours[0]);
    let mut contours = Vec::new();
    let mut area = 0.;
    let mut collect = |mut ring: Polyline, role: Option<bool>| -> Result<(), String> {
        if !ring.is_closed() || ring.vertex_count() < 2 {
            return Err("invalid ring".into());
        }
        let vertices = ring
            .iter_vertexes()
            .map(|p| [p.x + ox, p.y + oy, p.bulge])
            .collect();
        // Match compare/main.rs. Recenter each ring to measure its signed area,
        // even when the operation itself used unshifted world coordinates.
        let first = ring.at(0);
        ring.translate_mut(-first.x, -first.y);
        let signed = ring.area();
        let hole = role.unwrap_or(signed < 0.);
        let magnitude = signed.abs();
        area += if hole { -magnitude } else { magnitude };
        contours.push(Contour {
            vertices,
            area: magnitude,
            hole,
        });
        Ok(())
    };
    if req.operation == "offset" {
        let options = PlineOffsetOptions {
            pos_equal_eps: req.tolerance,
            offset_dist_eps: req.tolerance,
            ..Default::default()
        };
        // The A/B offsets use one CCW ring. Positive distance means outward.
        for ring in subject.parallel_offset_opt(-req.distance.unwrap(), &options) {
            collect(ring, None)?;
        }
    } else {
        let op = match req.operation.as_str() {
            "union" => BooleanOp::Or,
            "intersection" => BooleanOp::And,
            "difference" => BooleanOp::Not,
            _ => panic!("unexpected benchmark operation"),
        };
        let options = PlineBooleanOptions {
            pos_equal_eps: req.tolerance,
            ..Default::default()
        };
        let result = subject.boolean_opt(&read(&req.contours[1]), op, &options);
        if matches!(result.result_info, BooleanResultInfo::InvalidInput) {
            return Err("invalid input".into());
        }
        for ring in result.pos_plines {
            collect(ring.pline, Some(false))?;
        }
        for ring in result.neg_plines {
            collect(ring.pline, Some(true))?;
        }
    }
    if !area.is_finite() || area < 0. {
        return Err("invalid area".into());
    }
    Ok(ResultGeometry {
        contours,
        area,
        validation: None,
    })
}

#[derive(Deserialize)]
struct Batch {
    warmup: usize,
    repeats: usize,
    cases: Vec<(String, Request)>,
}

#[derive(Serialize)]
struct Record<'a> {
    id: &'a str,
    engine: &'a str,
    nanos: Vec<u64>,
    answer: Answer,
}

pub(super) fn run() {
    let mut bytes = Vec::new();
    std::io::stdin().read_to_end(&mut bytes).unwrap();
    let batch: Batch = serde_json::from_slice(&bytes).unwrap();
    let engines: [(&str, Engine); 3] = [
        ("kjdraw", run_geometry),
        ("cavalier", cavalier::<false>),
        ("cavalier-local", cavalier::<true>),
    ];
    let mut records = Vec::new();
    for (index, (id, source)) in batch.cases.iter().enumerate() {
        let mut answers: [Vec<Answer>; 3] =
            std::array::from_fn(|_| Vec::with_capacity(batch.repeats));
        let mut times: [Vec<u64>; 3] = std::array::from_fn(|_| Vec::with_capacity(batch.repeats));
        for round in 0..(batch.warmup + batch.repeats) {
            for slot in 0..engines.len() {
                let k = (slot + round + index) % engines.len();
                let call = black_box(engines[k].1);
                let request = black_box(Request {
                    contours: source.contours.clone(),
                    operation: source.operation.clone(),
                    distance: source.distance,
                    tolerance: source.tolerance,
                });
                let start = Instant::now();
                let answer = black_box(call(request));
                let nanos = start.elapsed().as_nanos() as u64;
                if round >= batch.warmup {
                    answers[k].push(answer);
                    times[k].push(nanos);
                }
            }
        }
        for (k, (engine, _)) in engines.iter().enumerate() {
            let answer = answers[k].pop().unwrap();
            // Validate one representative only after proving every timed
            // response has the same wire representation, including errors.
            let expected = serde_json::to_vec(&answer).unwrap();
            for other in &answers[k] {
                assert!(
                    serde_json::to_vec(other).unwrap() == expected,
                    "unstable {engine} output for {id}"
                );
            }
            records.push(Record {
                id,
                engine,
                nanos: std::mem::take(&mut times[k]),
                answer,
            });
        }
    }
    serde_json::to_writer(std::io::stdout().lock(), &records).unwrap();
}
