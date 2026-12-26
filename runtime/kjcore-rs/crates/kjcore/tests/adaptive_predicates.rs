//! Synthetic cases from algebraic-large-winding.predicates.mjs,
//! adaptive-predicates.spec.mjs and line-circle-precision.spec.mjs.

use kjcore::{
    intersect_circle_circle, intersect_line_circle, intersect_line_line, orient2d,
    orient2d_with_tolerance, GeometryError, Intersection2, IntersectionKind, LineDomain,
    Orientation, Point2, Tolerance,
};

const ORIGIN: Point2 = Point2::new(0.0, 0.0);
const UNIT_X: Point2 = Point2::new(1.0, 0.0);
const TIGHT: Tolerance = Tolerance {
    absolute: 1e-30,
    relative: 1e-30,
    angular: 1e-30,
};
const N: i64 = 1 << 28;
const L: i64 = 2 * N;

#[track_caller]
fn expect_line_circle(result: Result<Intersection2, GeometryError>, hits: &[(Point2, f64)]) {
    let (points, parameters_a) = hits.iter().copied().unzip();
    assert_eq!(
        result,
        Ok(Intersection2 {
            kind: if hits.is_empty() {
                IntersectionKind::None
            } else {
                IntersectionKind::Point
            },
            points,
            parameters_a,
            parameters_b: Vec::new(),
            infinite: false,
        })
    );
}

#[track_caller]
fn check_long_segment(radius: i64, y: i64, roots: &[i64], tolerance: Tolerance) {
    // Integer roots and parameters with denominator 2^30 are exact in binary64.
    let square = radius * radius - y * y;
    let count = match square {
        ..=-1 => 0,
        0 => 1,
        _ => 2,
    };
    assert_eq!(roots.len(), count);
    let hits: Vec<_> = roots
        .iter()
        .map(|&x| {
            assert_eq!(x * x, square);
            (
                Point2::new(x as f64, y as f64),
                (x + L) as f64 / (2 * L) as f64,
            )
        })
        .collect();
    expect_line_circle(
        intersect_line_circle(
            Point2::new(-L as f64, y as f64),
            Point2::new(L as f64, y as f64),
            ORIGIN,
            radius as f64,
            LineDomain::Segment,
            tolerance,
        ),
        &hits,
    );
}

#[test]
fn long_segment_r1_y0_default() {
    check_long_segment(1, 0, &[-1, 1], Tolerance::default());
}

#[test]
fn long_segment_r1_y0_tight() {
    check_long_segment(1, 0, &[-1, 1], TIGHT);
}

#[test]
fn long_segment_r1_y1_default() {
    check_long_segment(1, 1, &[0], Tolerance::default());
}

#[test]
fn long_segment_r1_y1_tight() {
    check_long_segment(1, 1, &[0], TIGHT);
}

#[test]
fn long_segment_r1_y2_default() {
    check_long_segment(1, 2, &[], Tolerance::default());
}

#[test]
fn long_segment_r1_y2_tight() {
    check_long_segment(1, 2, &[], TIGHT);
}

#[test]
fn long_segment_r17_y0_default() {
    check_long_segment(17, 0, &[-17, 17], Tolerance::default());
}

#[test]
fn long_segment_r17_y0_tight() {
    check_long_segment(17, 0, &[-17, 17], TIGHT);
}

#[test]
fn orientation_preserves_a_unit_determinant() {
    assert_eq!(N * N - (N - 1) * (N + 1), 1);
    let n = N as f64;
    let b = Point2::new(n, n - 1.0);
    let c = Point2::new(n + 1.0, n);
    // The scaled default relative tolerance exceeds the unit determinant.
    for (p, q, turn) in [
        (b, c, Orientation::CounterClockwise),
        (c, b, Orientation::Clockwise),
    ] {
        assert_eq!(orient2d(ORIGIN, p, q), Ok(turn));
        assert_eq!(orient2d_with_tolerance(ORIGIN, p, q, TIGHT), Ok(turn));
        assert_eq!(
            orient2d_with_tolerance(ORIGIN, p, q, Tolerance::default()),
            Ok(Orientation::Collinear)
        );
    }
}

#[test]
fn strict_orientation_retains_sign_below_the_smallest_tolerance() {
    let tiny = f64::from_bits(1);
    let tolerance = Tolerance::new(tiny, tiny, tiny).unwrap();
    let b = Point2::new(0.5, 0.0);
    // The exact determinants are 0.5, 1 and 1.5 times the smallest subnormal.
    for (y, expected) in [
        (tiny, Orientation::Collinear),
        (2.0 * tiny, Orientation::Collinear),
        (3.0 * tiny, Orientation::CounterClockwise),
    ] {
        let c = Point2::new(0.0, y);
        assert_eq!(orient2d(ORIGIN, b, c), Ok(Orientation::CounterClockwise));
        assert_eq!(orient2d(ORIGIN, c, b), Ok(Orientation::Clockwise));
        assert_eq!(
            orient2d_with_tolerance(ORIGIN, b, c, tolerance),
            Ok(expected)
        );
    }
}

#[test]
fn orientation_compares_the_relative_threshold_before_rounding_lengths() {
    let n = 2.0_f64.powi(42);
    let b = Point2::new(n, 0.0);
    let c = Point2::new(n, 1.0);
    // 1/sqrt(n^2 + 1) lies strictly between the two adjacent tolerances.
    let turn = |relative| orient2d_with_tolerance(ORIGIN, b, c, Tolerance { relative, ..TIGHT });
    assert_eq!(
        turn((1.0 / n).next_down()),
        Ok(Orientation::CounterClockwise)
    );
    assert_eq!(turn(1.0 / n), Ok(Orientation::Collinear));
}

#[test]
fn nearly_parallel_segments_cross_at_both_midpoints() {
    let n = N as f64;
    let result = intersect_line_line(
        Point2::new(-n, 1.0 - n),
        Point2::new(n, n - 1.0),
        Point2::new(-1.0 - n, -n),
        Point2::new(n + 1.0, n),
        LineDomain::Segment,
        LineDomain::Segment,
        TIGHT,
    )
    .unwrap();
    assert_eq!(result.kind, IntersectionKind::Point);
    assert!(!result.infinite);
    assert_eq!(result.points, [ORIGIN]);
    assert_eq!(result.parameters_a, [0.5]);
    assert_eq!(result.parameters_b, [0.5]);
}

#[test]
fn shallow_crossings_inside_both_spans_survive_domain_changes() {
    let h = 2.0_f64.powi(40);
    let end = Point2::new(h, 0.0);
    let modes = [LineDomain::Segment, LineDomain::Ray, LineDomain::Line];
    // The first three cases meet at a shared point, a T, and a proper crossing.
    // In the last case only the reverse projection detects the separation.
    for (c, d, t, u) in [
        (Point2::new(0.0, 1.0), end, 1.0, 1.0),
        (Point2::new(0.0, 0.25), Point2::new(h / 2.0, 0.0), 0.5, 1.0),
        (
            Point2::new(0.0, 0.25),
            Point2::new(h / 2.0, -0.25),
            0.25,
            0.5,
        ),
        (
            Point2::new(h / 4.0, 3.0 / 16.0),
            Point2::new(1.5 * h, -7.0 / 16.0),
            0.625,
            0.3,
        ),
    ] {
        for (a0, a1, b0, b1, ta, tb) in [(ORIGIN, end, c, d, t, u), (c, d, ORIGIN, end, u, t)] {
            for ma in modes {
                for mb in modes {
                    let hit =
                        intersect_line_line(a0, a1, b0, b1, ma, mb, Tolerance::default()).unwrap();
                    assert_eq!(hit.kind, IntersectionKind::Point);
                    assert_eq!(hit.points, [Point2::new(h * t, 0.0)]);
                    assert_eq!(hit.parameters_a, [ta]);
                    assert_eq!(hit.parameters_b, [tb]);
                }
            }
        }
    }
}

#[test]
fn shallow_ray_crossings_clip_before_parameter_overflow() {
    let h = 2.0_f64.powi(1023);
    let hit = |dx: f64, mode| {
        intersect_line_line(
            ORIGIN,
            Point2::new(dx, 0.0),
            Point2::new(0.0, 1.0),
            Point2::new(h, 0.0),
            mode,
            LineDomain::Segment,
            Tolerance::default(),
        )
    };
    for (dx, mode) in [(1.0, LineDomain::Ray), (-1.0, LineDomain::Line)] {
        let point = hit(dx, mode).unwrap();
        assert_eq!(point.kind, IntersectionKind::Point);
        assert_eq!(point.points, [Point2::new(h, 0.0)]);
        assert_eq!(point.parameters_a, [h / dx]);
        assert_eq!(point.parameters_b, [1.0]);
    }
    assert_eq!(hit(-0.25, LineDomain::Ray), Ok(Intersection2::none()));
    assert_eq!(
        hit(0.25, LineDomain::Ray),
        Err(GeometryError::UnrepresentableIntersection)
    );
}

#[test]
fn projection_of_unequal_segments_tests_the_longer_offset_in_either_order() {
    let tol = Tolerance {
        absolute: 2.0_f64.powi(-20),
        ..TIGHT
    };
    let limit = tol.absolute / 4.0;
    for (y, kind) in [
        (limit, IntersectionKind::Overlap),
        (limit.next_up(), IntersectionKind::None),
    ] {
        let left = Point2::new(0.0, y);
        let right = Point2::new(4.0, y);
        for (a, b, c, d) in [(ORIGIN, UNIT_X, left, right), (left, right, ORIGIN, UNIT_X)] {
            let hit =
                intersect_line_line(a, b, c, d, LineDomain::Segment, LineDomain::Segment, tol)
                    .unwrap();
            assert_eq!(hit.kind, kind);
        }
    }
}

#[test]
fn unequal_parallel_offsets_use_both_lengths_in_every_domain() {
    use LineDomain::{Line, Ray, Segment};
    let tol = Tolerance {
        absolute: 2.0_f64.powi(-20),
        relative: 2.0_f64.powi(-50),
        ..Tolerance::default()
    };
    // The two offset determinants have magnitudes y and 4y. Only the
    // longer direction exceeds the area tolerance one ULP above the limit.
    let limit = tol.absolute / 4.0;
    for y in [limit, limit.next_up()] {
        let left = Point2::new(0.0, y);
        let right = Point2::new(4.0, y);
        for short in [Line, Ray, Segment] {
            for long in [Line, Ray, Segment] {
                let end = match (short, long) {
                    (Segment, _) => Some(1.0),
                    (_, Segment) => Some(4.0),
                    _ => None,
                };
                // Finite overlaps are projected onto the first operand.
                for (a, b, c, d, ma, mb) in [
                    (ORIGIN, UNIT_X, left, right, short, long),
                    (left, right, ORIGIN, UNIT_X, long, short),
                ] {
                    let mut expected = Intersection2::none();
                    if y == limit {
                        expected.kind = IntersectionKind::Overlap;
                        if let Some(x) = end {
                            expected.points = vec![a, Point2::new(x, a.y)];
                            expected.parameters_a = vec![0.0, x / b.x];
                        } else {
                            expected.infinite = true;
                        }
                    }
                    assert_eq!(
                        intersect_line_line(a, b, c, d, ma, mb, tol),
                        Ok(expected),
                        "{ma:?} {a:?}..{b:?} vs {mb:?} {c:?}..{d:?}"
                    );
                }
            }
        }
    }
}

#[test]
fn reversing_nearly_parallel_directions_cannot_create_a_remote_crossing_or_overlap() {
    let h = 2.0_f64.powi(50);
    let tol = Tolerance {
        absolute: 2.0_f64.powi(-20),
        relative: 1.0 / h,
        ..Tolerance::default()
    };
    let end = Point2::new(h, 0.0);
    let left = Point2::new(0.0, 0.5);
    let right = Point2::new(h, 0.25);
    // The supports meet at x = 2h, beyond both defining spans. Reversing
    // one span puts the origins h apart, but each nearest endpoint is
    // within one unit, so the offsets still rule out collinearity.
    let modes = [LineDomain::Line, LineDomain::Ray, LineDomain::Segment];
    for (p, q) in [(ORIGIN, end), (end, ORIGIN)] {
        for (r, s) in [(left, right), (right, left)] {
            for (a, b, c, d) in [(p, q, r, s), (r, s, p, q)] {
                for ma in modes {
                    for mb in modes {
                        assert_eq!(
                            intersect_line_line(a, b, c, d, ma, mb, tol),
                            Ok(Intersection2::none()),
                            "{ma:?} {a:?}..{b:?} vs {mb:?} {c:?}..{d:?}"
                        );
                    }
                }
            }
        }
    }
}

#[test]
fn collinear_rays_clip_at_their_origins() {
    let hit = |mode, start, end| {
        intersect_line_line(
            ORIGIN,
            UNIT_X,
            Point2::new(start, 0.0),
            Point2::new(end, 0.0),
            mode,
            LineDomain::Ray,
            TIGHT,
        )
        .unwrap()
    };
    assert_eq!(hit(LineDomain::Segment, 2.0, 3.0), Intersection2::none());
    let contact = hit(LineDomain::Segment, 1.0, 2.0);
    assert_eq!(contact.kind, IntersectionKind::Point);
    assert_eq!(contact.points, [UNIT_X]);
    assert_eq!(contact.parameters_a, [1.0]);
    let bounded = hit(LineDomain::Ray, 2.0, 1.0);
    assert_eq!(bounded.kind, IntersectionKind::Overlap);
    assert_eq!(bounded.points, [ORIGIN, Point2::new(2.0, 0.0)]);
    assert_eq!(bounded.parameters_a, [0.0, 2.0]);
    assert!(!bounded.infinite);
    assert!(hit(LineDomain::Ray, 2.0, 3.0).infinite);
}

#[test]
fn opposing_rays_require_both_parameters_to_merge_their_origins() {
    use LineDomain::Ray;
    let e = 2.0_f64.powi(-20);
    let tol = Tolerance {
        absolute: e,
        relative: 2.0_f64.powi(-50),
        ..Tolerance::default()
    };
    let both_orders = |x| {
        let b0 = Point2::new(x, e / 8.0);
        let b1 = Point2::new(x - 4.0, 3.0 * e / 8.0);
        [
            intersect_line_line(ORIGIN, UNIT_X, b0, b1, Ray, Ray, tol).unwrap(),
            intersect_line_line(b0, b1, ORIGIN, UNIT_X, Ray, Ray, tol).unwrap(),
        ]
    };

    // The same span is 2e in A's parameters but only e/2 in B's.
    // At x = 0 on B the height is e/8 + (e/2)(e/4).
    assert_eq!(
        both_orders(2.0 * e),
        [
            Intersection2 {
                kind: IntersectionKind::Overlap,
                points: vec![ORIGIN, Point2::new(2.0 * e, 0.0)],
                parameters_a: vec![0.0, 2.0 * e],
                ..Intersection2::none()
            },
            Intersection2 {
                kind: IntersectionKind::Overlap,
                points: vec![
                    Point2::new(2.0 * e, e / 8.0),
                    Point2::new(0.0, e / 8.0 + e * e / 8.0),
                ],
                parameters_a: vec![0.0, e / 2.0],
                ..Intersection2::none()
            },
        ]
    );
    // Moving B left by 4e turns the overlap into a gap of the same size.
    assert_eq!(
        both_orders(-2.0 * e),
        [Intersection2::none(), Intersection2::none()]
    );

    // At either inclusive boundary the first ray supplies the representative.
    let contact = |origin| Intersection2 {
        kind: IntersectionKind::Point,
        points: vec![origin],
        parameters_a: vec![0.0],
        ..Intersection2::none()
    };
    for x in [e, -e] {
        assert_eq!(
            both_orders(x),
            [contact(ORIGIN), contact(Point2::new(x, e / 8.0))],
            "B origin x = {x}"
        );
    }
}

#[test]
fn collinear_segment_gaps_require_both_parameter_tolerances() {
    use LineDomain::{Ray, Segment};
    let e = 2.0_f64.powi(-20);
    let tol = Tolerance {
        absolute: e,
        relative: 2.0_f64.powi(-50),
        ..Tolerance::default()
    };
    let at = |x| Point2::new(x, 0.0);
    let point = |x, t| Intersection2 {
        kind: IntersectionKind::Point,
        points: vec![at(x)],
        parameters_a: vec![t],
        ..Intersection2::none()
    };
    for (left, right) in [(1.0, 4.0), (4.0, 1.0)] {
        for domain in [Segment, Ray] {
            // Keep the gap itself as a coordinate: 1 + e.next_up() rounds to 1 + e.
            let both_orders = |gap| {
                let a = at(-left);
                let b = at(gap);
                let c = at(gap + right);
                [
                    intersect_line_line(a, ORIGIN, b, c, Segment, domain, tol).unwrap(),
                    intersect_line_line(b, c, a, ORIGIN, domain, Segment, tol).unwrap(),
                ]
            };
            assert_eq!(
                both_orders(e),
                [point(e, 1.0 + e / left), point(e, 0.0)],
                "Segment({left}) vs {domain:?}({right}), gap = e"
            );
            for gap in [e.next_up(), 2.0 * e] {
                assert_eq!(
                    both_orders(gap),
                    [Intersection2::none(), Intersection2::none()],
                    "Segment({left}) vs {domain:?}({right}), gap = {gap:?}"
                );
            }

            // A positive span of 2e merges only when the length-4 operand is first.
            let overlap = |start, end| Intersection2 {
                kind: IntersectionKind::Overlap,
                points: vec![at(-2.0 * e), ORIGIN],
                parameters_a: vec![start, end],
                ..Intersection2::none()
            };
            let expected = if left == 1.0 {
                [overlap(1.0 - 2.0 * e, 1.0), point(-2.0 * e, 0.0)]
            } else {
                [point(-2.0 * e, 1.0 - e / 2.0), overlap(0.0, 2.0 * e)]
            };
            assert_eq!(
                both_orders(-2.0 * e),
                expected,
                "Segment({left}) vs {domain:?}({right}), overlap = 2e"
            );
        }
    }
}

#[test]
fn nearly_parallel_segments_cross_one_ulp_above_the_overlap_limit() {
    let tolerance = Tolerance {
        absolute: 2.0_f64.powi(-20),
        ..TIGHT
    };
    let intersect = |h: f64| {
        intersect_line_line(
            ORIGIN,
            Point2::new(4.0, 0.0),
            Point2::new(1.0, -h),
            Point2::new(3.0, h),
            LineDomain::Segment,
            LineDomain::Segment,
            tolerance,
        )
    };
    // The determinant is 8h. Equality projects the second segment onto the first.
    let h = tolerance.absolute / 8.0;
    assert_eq!(
        intersect(h),
        Ok(Intersection2 {
            kind: IntersectionKind::Overlap,
            points: vec![UNIT_X, Point2::new(3.0, 0.0)],
            parameters_a: vec![0.25, 0.75],
            ..Intersection2::none()
        })
    );
    assert_eq!(
        intersect(h.next_up()),
        Ok(Intersection2 {
            kind: IntersectionKind::Point,
            points: vec![Point2::new(2.0, 0.0)],
            parameters_a: vec![0.5],
            parameters_b: vec![0.5],
            infinite: false,
        })
    );
}

#[test]
fn nearly_parallel_translated_segments_keep_asymmetric_parameters() {
    let n = 2.0_f64.powi(34);
    // (n+3)(n-3) - n^2 = -9, lost if the products are rounded separately.
    let a = |k: f64| Point2::new(7.0 + k * (n + 3.0), -11.0 + k * n);
    let b = |k: f64| Point2::new(7.0 + k * n, -11.0 + k * (n - 3.0));
    let segment = LineDomain::Segment;
    let first = [a(-1.0), a(3.0)];
    let second = [b(-3.0), b(1.0)];
    for ([p, q], [r, s], t, u) in [(first, second, 0.25, 0.75), (second, first, 0.75, 0.25)] {
        assert_eq!(
            intersect_line_line(p, q, r, s, segment, segment, TIGHT),
            Ok(Intersection2 {
                kind: IntersectionKind::Point,
                points: vec![Point2::new(7.0, -11.0)],
                parameters_a: vec![t],
                parameters_b: vec![u],
                infinite: false,
            })
        );
    }
}

#[track_caller]
fn equal_circles(diameter: i64, y: i64, margin: i64) -> Intersection2 {
    // For equal radii the squared chord length is (2r)^2 - distance^2.
    assert_eq!(diameter * diameter - L * L - y * y, margin);
    let radius = diameter as f64 / 2.0;
    let center = Point2::new(L as f64, y as f64);
    intersect_circle_circle(ORIGIN, radius, center, radius, TIGHT).unwrap()
}

#[test]
fn circles_outside_by_one_squared_unit() {
    assert_eq!(equal_circles(L, 1, -1), Intersection2::none());
}

#[test]
fn circles_tangent_at_midpoint() {
    let result = equal_circles(L, 0, 0);
    assert_eq!(result.kind, IntersectionKind::Point);
    assert!(!result.infinite);
    assert_eq!(result.points, [Point2::new(N as f64, 0.0)]);
}

#[test]
fn circles_inside_by_one_squared_unit_have_a_perpendicular_unit_chord() {
    let y = 32_768;
    let result = equal_circles(L + 1, y, 1);
    assert_eq!(result.kind, IntersectionKind::Point);
    assert!(!result.infinite);
    let [a, b]: [Point2; 2] = result.points.try_into().unwrap();
    let dx = a.x - b.x;
    let dy = a.y - b.y;
    let epsilon = 2.0_f64.powi(-22);
    assert!((a.x + b.x - L as f64).abs() < epsilon, "{a:?} {b:?}");
    assert!((a.y + b.y - y as f64).abs() < epsilon, "{a:?} {b:?}");
    assert!((dx * dx + dy * dy - 1.0).abs() < epsilon, "{a:?} {b:?}");
    assert!(
        (dx + dy * (y as f64 / L as f64)).abs() < epsilon,
        "{a:?} {b:?}"
    );
}

#[track_caller]
fn expect_vertical_chord(result: Result<Intersection2, GeometryError>, x: f64, half_height: f64) {
    let result = result.unwrap();
    assert_eq!(result.kind, IntersectionKind::Point);
    assert!(!result.infinite);
    assert_eq!(result.points.len(), 2);
    for y in [-half_height, half_height] {
        assert!(result.points.contains(&Point2::new(x, y)), "{result:?}");
    }
}

#[test]
fn circle_chord_survives_overflow_and_underflow_of_squared_radii() {
    let tiny = f64::from_bits(1);
    let tolerance = Tolerance::new(tiny, tiny, tiny).unwrap();
    // The 3-4-5 triangle keeps both endpoints exactly representable at either scale.
    for scale in [2.0_f64.powi(600), tiny] {
        let a = Point2::new(-3.0 * scale, 0.0);
        let b = Point2::new(3.0 * scale, 0.0);
        let radius = 5.0 * scale;
        let result = intersect_circle_circle(a, radius, b, radius, tolerance);
        expect_vertical_chord(result, 0.0, 4.0 * scale);
    }
}

#[test]
fn extreme_radius_ratio_preserves_the_smallest_subnormal_chord_offset() {
    let big = 2.0_f64.powi(1023);
    let small = 2.0_f64.powi(-25);
    let center = Point2::new(-big, 0.0);
    // Subtracting the circle equations gives x = -small^2 / (2 big) = -2^-1074.
    // The half-height sqrt(small^2 - x^2) rounds to small.
    for (a, ra, b, rb) in [(center, big, ORIGIN, small), (ORIGIN, small, center, big)] {
        let result = intersect_circle_circle(a, ra, b, rb, Tolerance::default());
        expect_vertical_chord(result, -f64::from_bits(1), small);
    }
}

#[test]
fn circles_tangent_at_origin_even_when_center_distance_overflows() {
    let r = f64::MAX;
    let a = Point2::new(-r, 0.0);
    let b = Point2::new(r, 0.0);
    assert_eq!(
        intersect_circle_circle(a, r, b, r, TIGHT),
        Ok(Intersection2 {
            kind: IntersectionKind::Point,
            points: vec![ORIGIN],
            ..Intersection2::none()
        })
    );
}

#[test]
fn near_tangent_zero_radius_circle_returns_its_center() {
    let tol = Tolerance::default();
    check_zero_radius_contact(UNIT_X, 1.0 + 2.0_f64.powi(-31), ORIGIN, tol, true);
    check_zero_radius_contact(UNIT_X, 1.0 + 2.0_f64.powi(-29), ORIGIN, tol, false);
}

#[test]
fn zero_radius_contact_stays_finite_when_the_radical_axis_overflows() {
    let center = Point2::new(f64::MAX / 2.0, 0.0);
    let radius = 2.0_f64.powi(1023);
    let point = Point2::new(f64::MAX, 0.0);
    check_zero_radius_contact(center, radius, point, Tolerance::default(), true);
    check_zero_radius_contact(center, radius, point, TIGHT, false);
}

#[test]
fn zero_radius_contact_requires_both_gap_and_half_chord_within_tolerance() {
    let delta = 2.0_f64.powi(-31);
    // At unit distance the gap is delta and |h| = |r² - 1| / 2.
    // The gap sets the limit below unit radius, the half-chord above it.
    for (radius, limit) in [
        (1.0 - delta, delta),
        (1.0 + delta, delta + delta * delta / 2.0),
    ] {
        for (absolute, touches) in [(limit, true), (limit.next_down(), false)] {
            let tol = Tolerance {
                absolute,
                ..Tolerance::default()
            };
            check_zero_radius_contact(UNIT_X, radius, ORIGIN, tol, touches);
        }
    }
}

#[track_caller]
fn check_zero_radius_contact(
    center: Point2,
    radius: f64,
    point: Point2,
    tol: Tolerance,
    touches: bool,
) {
    let mut expected = Intersection2::none();
    if touches {
        expected.kind = IntersectionKind::Point;
        expected.points.push(point);
    }
    for (a, ra, b, rb) in [(center, radius, point, 0.0), (point, 0.0, center, radius)] {
        assert_eq!(
            intersect_circle_circle(a, ra, b, rb, tol),
            Ok(expected.clone()),
            "radii = ({ra:?}, {rb:?}), tolerance = {tol:?}"
        );
    }
}

#[test]
fn circles_reject_distinct_points_that_round_together() {
    // Translating the chord by 2^57 makes both y +/- 4 round to y.
    let y = 2.0_f64.powi(57);
    let a = Point2::new(-3.0, y);
    let b = Point2::new(3.0, y);
    assert_eq!(
        intersect_circle_circle(a, 5.0, b, 5.0, TIGHT),
        Err(GeometryError::UnrepresentableIntersection)
    );
}

#[test]
fn circles_reject_an_internal_tangency_beyond_finite_range() {
    // The shared rightmost point has x = 2^1024, although both centers are finite.
    let r = 2.0_f64.powi(1023);
    let a = Point2::new(r, 0.0);
    let b = Point2::new(1.5 * r, 0.0);
    assert_eq!(
        intersect_circle_circle(a, r, b, r / 2.0, TIGHT),
        Err(GeometryError::UnrepresentableIntersection)
    );
}

fn segment_circle(
    start: Point2,
    end: Point2,
    center: Point2,
    radius: f64,
) -> Result<Intersection2, GeometryError> {
    intersect_line_circle(
        start,
        end,
        center,
        radius,
        LineDomain::Segment,
        Tolerance::default(),
    )
}

#[test]
fn translated_345_diameters_preserve_order_and_exact_parameters() {
    let length = 2.0_f64.powi(26);
    for center in [
        ORIGIN,
        Point2::new(99e6, -99e6),
        Point2::new(2.0_f64.powi(50), 2.0_f64.powi(49)),
    ] {
        for (x, y) in [(3.0, 4.0), (-3.0, -4.0), (4.0, -3.0), (-4.0, 3.0)] {
            let at = |t: f64| Point2::new(center.x + x * t, center.y + y * t);
            for k in [1.0, 17.0, 255.0] {
                let offset = k / (2.0 * length);
                expect_line_circle(
                    segment_circle(at(-length), at(length), center, 5.0 * k),
                    &[(at(-k), 0.5 - offset), (at(k), 0.5 + offset)],
                );
            }
        }
    }
}

#[test]
fn single_ulp_offsets_around_tangency_change_root_count() {
    let below = 1.0 - 2.0_f64.powi(-53);
    let above = 1.0 + 2.0_f64.powi(-52);
    let hit = |y| segment_circle(Point2::new(-1.0, y), Point2::new(1.0, y), ORIGIN, 1.0);
    // sqrt(1 - below^2) rounds to 2^-26.
    let x = 2.0_f64.powi(-26);
    expect_line_circle(
        hit(below),
        &[
            (Point2::new(-x, below), 0.5 - x / 2.0),
            (Point2::new(x, below), 0.5 + x / 2.0),
        ],
    );
    expect_line_circle(hit(above), &[]);
}

#[track_caller]
fn check_rounded_roots(y: f64, center_x: f64, radius: f64, roots: [f64; 2]) {
    // Both parameters round to 0.5, but the Cartesian roots remain distinct.
    let length = 2.0_f64.powi(80);
    expect_line_circle(
        segment_circle(
            Point2::new(-length, y),
            Point2::new(length, y),
            Point2::new(center_x, 0.0),
            radius,
        ),
        &roots.map(|x| (Point2::new(x, y), 0.5)),
    );
}

#[test]
fn radical_coordinates_round_independently_of_parameters() {
    // Rounding sqrt(2) before subtracting one changes the positive root.
    check_rounded_roots(0.5, -1.0, 1.5, [-2.414213562373095, 0.41421356237309503]);
}

#[test]
fn radical_cancellation_preserves_a_tiny_negative_root() {
    // -1 + sqrt(1 - y^2) = -y^2 / (1 + sqrt(1 - y^2)).
    check_rounded_roots(2.0_f64.powi(-500), -1.0, 1.0, [-2.0, -2.0_f64.powi(-1001)]);
}

#[test]
fn smallest_subnormal_radius_preserves_both_roots() {
    let tiny = f64::from_bits(1);
    check_rounded_roots(0.0, 0.0, tiny, [-tiny, tiny]);
}

#[test]
fn line_ray_and_segment_filter_the_same_roots() {
    let hit =
        |domain| intersect_line_circle(ORIGIN, UNIT_X, UNIT_X, 2.0, domain, Tolerance::default());
    let left = (Point2::new(-1.0, 0.0), -1.0);
    let right = (Point2::new(3.0, 0.0), 3.0);
    expect_line_circle(hit(LineDomain::Line), &[left, right]);
    expect_line_circle(hit(LineDomain::Ray), &[right]);
    expect_line_circle(hit(LineDomain::Segment), &[]);
}

#[test]
fn segment_tolerance_is_applied_before_rounding_the_root() {
    // 1 + 2^-80 rounds to 1 but lies outside the tight domain.
    expect_line_circle(
        intersect_line_circle(
            ORIGIN,
            UNIT_X,
            UNIT_X,
            2.0_f64.powi(-80),
            LineDomain::Segment,
            TIGHT,
        ),
        &[(UNIT_X, 1.0)],
    );
    let x = 1.0 + 2.0_f64.powi(-32);
    let center = Point2::new(x, 0.0);
    expect_line_circle(segment_circle(ORIGIN, UNIT_X, center, 0.0), &[(center, x)]);
    expect_line_circle(
        intersect_line_circle(ORIGIN, UNIT_X, center, 0.0, LineDomain::Segment, TIGHT),
        &[],
    );
}

#[test]
fn distinct_roots_rounding_to_the_same_point_are_rejected() {
    let result = segment_circle(ORIGIN, Point2::new(2.0, 0.0), UNIT_X, 2.0_f64.powi(-80));
    assert_eq!(result, Err(GeometryError::UnrepresentableIntersection));
}

#[test]
fn invalid_radius_and_degenerate_directions_are_rejected() {
    assert_eq!(
        segment_circle(ORIGIN, UNIT_X, ORIGIN, -1.0),
        Err(GeometryError::InvalidRadius)
    );
    let point = Point2::new(1.0, 1.0);
    assert_eq!(
        segment_circle(point, point, ORIGIN, 1.0),
        Err(GeometryError::DegenerateDirection)
    );
    assert_eq!(
        segment_circle(ORIGIN, Point2::new(1e-6, 0.0), ORIGIN, 1.0),
        Err(GeometryError::DegenerateDirection)
    );
}

#[test]
fn invalid_predicate_inputs_return_specific_errors() {
    let bad = Point2::new(0.0, f64::NAN);
    assert_eq!(
        orient2d(ORIGIN, UNIT_X, bad),
        Err(GeometryError::NonFiniteCoordinate)
    );
    assert_eq!(
        orient2d_with_tolerance(ORIGIN, UNIT_X, bad, TIGHT),
        Err(GeometryError::NonFiniteCoordinate)
    );
    assert_eq!(
        Tolerance::new(0.0, TIGHT.relative, TIGHT.angular),
        Err(GeometryError::InvalidTolerance)
    );
    let segment = LineDomain::Segment;
    assert_eq!(
        intersect_line_line(ORIGIN, UNIT_X, UNIT_X, UNIT_X, segment, segment, TIGHT),
        Err(GeometryError::DegenerateDirection)
    );
    for (ra, rb) in [(-1.0, 1.0), (1.0, f64::INFINITY), (f64::NAN, 1.0)] {
        assert_eq!(
            intersect_circle_circle(ORIGIN, ra, UNIT_X, rb, TIGHT),
            Err(GeometryError::InvalidRadius)
        );
    }
}
