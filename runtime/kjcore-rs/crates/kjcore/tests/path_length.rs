use kjcore::{polyline_length, GeometryError, Point2};

fn p(x: f64, y: f64) -> Point2 {
    Point2::new(x, y)
}

#[test]
fn exact_short_edges_and_ties_do_not_depend_on_direction() {
    let n = 2f64.powi(53);
    let tiny = f64::from_bits(1);
    for (a, b, c, expect) in [
        (p(0., 0.), p(n, 0.), p(n, 1.), n),
        (p(0., tiny), p(n, 0.), p(n, 1.), n + 2.),
        (p(n, 1.), p(-1., 1.), p(-1., 2.), n + 2.),
        (p(0., 0.), p(tiny, tiny), p(0., 0.), 3. * tiny),
    ] {
        assert_eq!(polyline_length(&[a, b, c], false), Ok(expect));
        assert_eq!(polyline_length(&[c, b, a], false), Ok(expect));
    }
    let chain = [p(0., 0.), p(n, 0.), p(n, 1.), p(n, 2.)];
    assert_eq!(polyline_length(&chain, false), Ok(n + 2.));
}

#[test]
fn closing_chords_round_only_once_across_the_binary64_range() {
    let o = p(0., 0.);
    let tiny = f64::from_bits(1);
    assert_eq!(polyline_length(&[o, p(tiny, tiny)], true), Ok(3. * tiny));
    let huge = 2f64.powi(900);
    assert_eq!(
        polyline_length(&[o, p(3. * huge, 4. * huge)], true),
        Ok(10. * huge)
    );
    assert_eq!(
        polyline_length(&[o, p(f64::NAN, 0.)], false),
        Err(GeometryError::NonFiniteCoordinate)
    );
}
