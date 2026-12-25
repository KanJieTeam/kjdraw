#![allow(dead_code)]
#[derive(Clone, Copy, Debug)]
struct PlineVertex {
    x: f64,
    y: f64,
    bulge: f64,
}
#[path = "../../../runtime/kjcore-rs/crates/kjcontour-wasm/src/arrangement_events.rs"]
mod arrangement_events;
use std::io::BufRead;
fn main() {
    for line in std::io::stdin().lock().lines() {
        let row: Vec<f64> = line
            .unwrap()
            .split_whitespace()
            .map(|v| v.parse().unwrap())
            .collect();
        let [a, b, c, d] = [0, 3, 6, 9].map(|i| PlineVertex {
            x: row[i],
            y: row[i + 1],
            bulge: row[i + 2],
        });
        match arrangement_events::events_with_level(a, b, c, d, &mut 2) {
            Ok(points) => println!("{points:?}"),
            Err(_) => println!("null"),
        }
    }
}
