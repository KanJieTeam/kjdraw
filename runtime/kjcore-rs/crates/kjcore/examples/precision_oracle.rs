//! Batch adapter for tests/precision-native.mjs. No reference geometry is
//! computed here. The same binary64 inputs go through the public Rust API.
use kjcore::{
    intersect_circle_circle, intersect_line_circle, intersect_line_line, orient2d_with_tolerance,
    GeometryError, IntersectionKind, LineDomain, Point2, Tolerance,
};
use std::io::{self, BufRead};

fn domain(s: &str) -> LineDomain {
    match s {
        "line" => LineDomain::Line,
        "ray" => LineDomain::Ray,
        "segment" => LineDomain::Segment,
        _ => panic!("unknown domain {s}"),
    }
}

fn evaluate(line: &str) -> Result<String, GeometryError> {
    let mut fields = line.split_whitespace();
    let op = fields.next().unwrap();
    let a = domain(fields.next().unwrap());
    let b = domain(fields.next().unwrap());
    let mut numbers = fields.map(|x| x.parse::<f64>().unwrap());
    let mut next = || numbers.next().unwrap();
    let t = Tolerance::new(next(), next(), next())?;
    let v: Vec<_> = numbers.collect();
    let p = |i: usize| Point2::new(v[i], v[i + 1]);
    let hit = match op {
        "orientation2" => {
            return Ok((orient2d_with_tolerance(p(0), p(2), p(4), t)? as i8).to_string())
        }
        "intersectLineLine2" => intersect_line_line(p(0), p(2), p(4), p(6), a, b, t)?,
        "intersectLineCircle2" => intersect_line_circle(p(0), p(2), p(4), v[6], a, t)?,
        "intersectCircleCircle2" => intersect_circle_circle(p(0), v[2], p(3), v[5], t)?,
        _ => panic!("unknown operation {op}"),
    };
    let kind = match hit.kind {
        IntersectionKind::None => "none",
        IntersectionKind::Point => "point",
        IntersectionKind::Overlap => "overlap",
    };
    let points: Vec<_> = hit.points.iter().map(|p| [p.x, p.y]).collect();
    let infinite = if hit.infinite {
        r#","infinite":true"#
    } else {
        ""
    };
    Ok(format!(
        r#"{{"kind":"{kind}","points":{points:?},"parametersA":{:?},"parametersB":{:?}{infinite}}}"#,
        hit.parameters_a, hit.parameters_b
    ))
}

fn main() {
    for line in io::stdin().lock().lines() {
        match evaluate(&line.unwrap()) {
            Ok(result) => println!("{result}"),
            Err(error) => println!(r#"{{"error":"{error:?}"}}"#),
        }
    }
}
