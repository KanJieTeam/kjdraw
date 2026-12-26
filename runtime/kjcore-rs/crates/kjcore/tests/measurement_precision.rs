use kjcore::{
    point_segment_distance, polyline_length, polyline_signed_area, GeometryError, Point2,
};

fn p(x: f64, y: f64) -> Point2 {
    Point2::new(x, y)
}

#[test]
fn area_is_translation_invariant_and_preserves_winding() {
    for t in [0., 134_217_728., 2f64.powi(52), -2f64.powi(52)] {
        let mut ring = [p(t, t), p(t + 1., t), p(t + 1., t + 1.), p(t, t + 1.)];
        assert_eq!(polyline_signed_area(&ring), Ok(1.));
        ring.reverse();
        assert_eq!(polyline_signed_area(&ring), Ok(-1.));
    }
}

#[test]
fn area_cancels_products_above_the_binary64_range() {
    let m = f64::MAX;
    let tiny = f64::from_bits(1);
    // Two opposite triangles with twice-area m^2 cancel. The remaining
    // wedge spans m*tiny/2, exactly representable on the binary lattice.
    let o = p(0., 0.);
    let path = [
        o,
        p(m, 0.),
        p(m, m),
        o,
        p(m, m),
        p(m, 0.),
        o,
        p(m, 0.),
        p(m, tiny),
    ];
    assert_eq!(polyline_signed_area(&path), Ok(m * tiny / 2.));
    assert_eq!(
        polyline_signed_area(&path[..3]),
        Err(GeometryError::NonFiniteCoordinate)
    );
}

#[test]
fn area_rounds_subnormal_halves_to_even() {
    let tiny = f64::from_bits(1);
    for (width, units) in [(1., 0), (3., 2), (5., 2), (7., 4)] {
        let triangle = [p(0., 0.), p(width, 0.), p(0., tiny)];
        assert_eq!(polyline_signed_area(&triangle).unwrap().to_bits(), units);
    }
}

#[test]
fn area_widens_after_overflow_of_the_short_accumulator() {
    let h = 2f64.powi(60);
    let mut path = Vec::new();
    for _ in 0..128 {
        path.extend([p(-h, -h), p(h, -h), p(h, h), p(-h, h)]);
    }
    // Force a one-unit grid while adding a retraced spike of zero area.
    path.extend([p(-h, -h), p(1., 0.), p(-h, -h)]);
    assert_eq!(polyline_signed_area(&path), Ok(512. * h * h));
}

#[test]
fn distance_and_length_keep_both_tiny_and_large_norms() {
    let o = p(0., 0.);
    for s in [f64::from_bits(1), 2f64.powi(-900), 1., 2f64.powi(1018)] {
        let q = p(3. * s, 4. * s);
        assert_eq!(q.distance(o), 5. * s);
        assert_eq!(polyline_length(&[o, q], true), Ok(10. * s));
    }
    assert_eq!(p(f64::MAX, 0.).distance(p(-f64::MAX, 0.)), f64::INFINITY);
}

#[test]
fn projection_survives_unrepresentable_direction_and_length() {
    let m = f64::MAX;
    let x = 2f64.powi(600);
    assert_eq!(point_segment_distance(p(1., 1.), p(0., 0.), p(x, 0.)), 1.);
    assert_eq!(point_segment_distance(p(1., 1.), p(-m, 0.), p(m, 0.)), 1.);
    // Exact distance to 4*x - 3*y = 0 is 5 at (4,-3).
    let s = 2f64.powi(1021);
    let a = p(-3. * s, -4. * s);
    let b = p(3. * s, 4. * s);
    assert_eq!(point_segment_distance(p(4., -3.), a, b), 5.);
    assert_eq!(point_segment_distance(p(4., -3.), b, a), 5.);
}

#[test]
fn projection_does_not_round_the_foot_before_measuring() {
    let t = 2f64.powi(52);
    // The exact foot has offsets (9/25,12/25) from the first endpoint.
    assert_eq!(
        point_segment_distance(p(t + 1., t), p(t, t), p(t + 3., t + 4.)),
        0.8
    );
    assert_eq!(point_segment_distance(p(5., 7.), p(0., 0.), p(2., 3.)), 5.);
}

#[test]
fn finite_tiny_segments_keep_the_start_convention() {
    let a = p(0., 0.);
    let tiny = p(2f64.powi(-50), 0.);
    let above = p(2f64.powi(-49), 0.);
    assert_eq!(point_segment_distance(tiny, a, a), tiny.x);
    assert_eq!(point_segment_distance(tiny, a, tiny), tiny.x);
    assert_eq!(point_segment_distance(above, a, above), 0.);
    assert!(point_segment_distance(p(f64::NAN, 0.), a, above).is_nan());
}
