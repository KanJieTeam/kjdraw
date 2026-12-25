// Direct CavalierContours 0.9.0 probe. The two CCW squares share a vertical edge.
// Build only the library dependency from compare/Cargo.lock. No adapter linkage.
use cavalier_contours::polyline::{
    BooleanOp, PlineBooleanOptions, PlineSource, PlineSourceMut, Polyline,
};

fn main() {
    let mut args = std::env::args().skip(1);
    let op = match args.next().as_deref() {
        Some("union") => BooleanOp::Or,
        Some("intersection") => BooleanOp::And,
        _ => panic!("expected union or intersection"),
    };
    let mut number = || args.next().unwrap().parse::<f64>().unwrap();
    let (x, y, side, tolerance) = (number(), number(), number(), number());
    let square = |x| {
        let mut p = Polyline::new_closed();
        for (u, v) in [(x, y), (x + side, y), (x + side, y + side), (x, y + side)] {
            p.add(u, v, 0.);
        }
        p
    };
    let (a, b) = (square(x), square(x + side));
    let mut options = PlineBooleanOptions {
        pos_equal_eps: tolerance,
        ..Default::default()
    };
    assert_eq!(options.collapsed_area_eps, None);
    for cutoff in [None, Some(1e-14)] {
        options.collapsed_area_eps = cutoff;
        let result = a.boolean_opt(&b, op, &options);
        assert!(result.neg_plines.is_empty());
        // Print native signed area and vertices before any origin shift.
        let mut rings = Vec::new();
        for item in result.pos_plines {
            let p = item.pline;
            assert!(p.is_closed());
            let vertices: Vec<_> = p.iter_vertexes().map(|v| [v.x, v.y, v.bulge]).collect();
            let overlap: Vec<_> = item.subslices.iter().map(|s| s.overlapping).collect();
            rings.push(format!(
                r#"{{"area":{:?},"vertices":{:?},"overlap":{:?}}}"#,
                p.area(),
                vertices,
                overlap
            ));
        }
        println!("[{}]", rings.join(","));
    }
}
