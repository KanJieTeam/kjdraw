// Standalone development oracle. CGAL is not linked into the SDK or WASM.
// Accept only finite, simple, CCW rings of lines and circular arcs.
#include <CGAL/Cartesian.h>
#include <CGAL/Exact_rational.h>
#include <CGAL/Gps_circle_segment_traits_2.h>
#include <CGAL/General_polygon_set_2.h>
#include <CGAL/iterator.h>
#include <boost/property_tree/json_parser.hpp>
#include <algorithm>
#include <chrono>
#include <map>
#include <sstream>
#include <cmath>
#include <iomanip>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>

using Scalar = CGAL::Exact_rational;
using Kernel = CGAL::Cartesian<Scalar>;
using Point = Kernel::Point_2;
using Traits = CGAL::Gps_circle_segment_traits_2<Kernel>;
using Region = CGAL::General_polygon_set_2<Traits>;
using Poly = Traits::General_polygon_2;
using Arc = Traits::X_monotone_curve_2;
using Tree = boost::property_tree::ptree;
using Clock = std::chrono::steady_clock;

static void require(bool condition) {
    if (!condition) throw std::invalid_argument("unsupported");
}

static Poly polygon(const Tree& ring) {
    std::vector<Point> pts;
    require(ring.size() >= 2);
    std::vector<Scalar> bulges;
    for (const auto& entry : ring) {
        const Tree& v = entry.second;
        require(v.size() == 3);
        auto it = v.begin();
        double x = std::stod((it++)->second.data());
        double y = std::stod((it++)->second.data());
        double bulge = std::stod(it->second.data());
        require(std::isfinite(x) && std::isfinite(y) && std::isfinite(bulge));
        bulges.emplace_back(bulge);
        pts.emplace_back(Scalar(x), Scalar(y));
    }
    Poly poly;
    for (std::size_t i = 0; i < pts.size(); ++i) {
        const auto& a = pts[i];
        const auto& b = pts[(i + 1) % pts.size()];
        require(a != b);
        const auto& k = bulges[i];
        if (k == 0) {
            poly.push_back(Arc(a, b));
            continue;
        }
        // DXF bulge = tan(signed sweep / 4). Preserve the exact rational
        // supporting circle even for a major arc or a clockwise notch.
        const auto mid = CGAL::midpoint(a, b);
        const Scalar h = (1 - k*k) / (4*k);
        const Point center(mid.x() - h*(b.y()-a.y()), mid.y() + h*(b.x()-a.x()));
        const Kernel::Circle_2 circle(center, CGAL::squared_distance(a, center),
                                      k > 0 ? CGAL::COUNTERCLOCKWISE : CGAL::CLOCKWISE);
        const Traits::Curve_2 arc(circle, Traits::Point_2(a.x(), a.y()), Traits::Point_2(b.x(), b.y()));
        Traits().make_x_monotone_2_object()(arc, CGAL::dispatch_or_drop_output<Arc>(std::back_inserter(poly)));
    }
    require(poly.orientation() == CGAL::COUNTERCLOCKWISE);
    return poly;
}

// CGAL can return several lobes in one boundary walk at a point contact.
// Split closed subwalks on exact points before any binary64 conversion.
struct PointLess {
    bool operator()(const Traits::Point_2& a, const Traits::Point_2& b) const {
        return Traits().compare_xy_2_object()(a, b) == CGAL::SMALLER;
    }
};

static void split_walk(const Poly& p, std::vector<Poly>& rings) {
    std::map<Traits::Point_2, std::size_t, PointLess> seen;
    std::vector<Arc> path;
    for (auto it = p.curves_begin(); it != p.curves_end(); ++it) {
        if (!path.empty() && !path.back().target().equals(it->source()))
            throw std::runtime_error("disconnected walk");
        seen.emplace(it->source(), path.size());
        path.push_back(*it);
        const auto end = seen.find(it->target());
        if (end == seen.end()) continue;
        const auto start = end->second;
        rings.emplace_back(path.begin() + start, path.end());
        while (path.size() > start) {
            seen.erase(path.back().source());
            path.pop_back();
        }
    }
    if (!path.empty()) throw std::runtime_error("open walk");
}

// All CGAL output edges are x-monotone. Each circular edge spans at most pi.
static double sweep(const Arc& arc) {
    if (!arc.is_circular()) return 0;
    const auto& a = arc.source();
    const auto& b = arc.target();
    const auto center = arc.supporting_circle().center();
    double u = CGAL::to_double(a.x() - center.x()), v = CGAL::to_double(a.y() - center.y());
    double w = CGAL::to_double(b.x() - center.x()), z = CGAL::to_double(b.y() - center.y());
    const double sign = arc.orientation() == CGAL::CLOCKWISE ? -1 : 1;
    return sign * std::atan2(std::abs(u*z - v*w), u*w + v*z);
}

// Rational shoelace sum for straight output. For circular output the arrangement
// remains exact but area is a floating estimate. Subtract a rational origin
// before converting algebraic endpoints to avoid cancellation at large offsets.
static double signed_area(const Poly& p) {
    const auto start = p.curves_begin();
    if (start == p.curves_end()) return 0;
    Scalar twice_area(0);
    double curved = 0;
    const auto x0 = start->source().x().a0();
    const auto y0 = start->source().y().a0();
    for (auto it = start; it != p.curves_end(); ++it) {
        const auto& a = it->source();
        const auto& b = it->target();
        if (!it->is_circular() && !a.x().is_extended() && !a.y().is_extended() &&
            !b.x().is_extended() && !b.y().is_extended()) {
            twice_area += (a.x().a0() - x0) * (b.y().a0() - y0)
                        - (a.y().a0() - y0) * (b.x().a0() - x0);
            continue;
        }
        double ax = CGAL::to_double(a.x() - x0), ay = CGAL::to_double(a.y() - y0);
        double bx = CGAL::to_double(b.x() - x0), by = CGAL::to_double(b.y() - y0);
        curved += ax * by - ay * bx;
        if (it->is_circular()) {
            const auto& c = it->supporting_circle();
            const double angle = sweep(*it);
            // x-monotone arcs have |angle| <= pi. Avoid cancellation on tiny caps.
            const double a2 = angle * angle;
            const double sector = (std::abs(angle) < 0.01)
                ? angle * a2 * (1./6 - a2 * (1./120 - a2/5040))
                : angle - std::sin(angle);
            curved += CGAL::to_double(c.squared_radius()) * sector;
        }
    }
    return 0.5 * (CGAL::to_double(twice_area) + curved);
}

static void write_ring(std::ostream& os, const Poly& p, bool hole) {
    os << "{\"hole\":" << (hole ? "true" : "false") << ",\"vertices\":[";
    for (auto it = p.curves_begin(); it != p.curves_end(); ++it) {
        const auto& a = it->source();
        const double x = CGAL::to_double(a.x()), y = CGAL::to_double(a.y());
        const double angle = sweep(*it);
        const double bulge = std::abs(angle) == std::acos(-1.0)
            ? std::copysign(1.0, angle) : std::tan(angle * 0.25);
        if (!std::isfinite(x) || !std::isfinite(y) || !std::isfinite(bulge))
            throw std::runtime_error("coordinate");
        if (it != p.curves_begin()) os << ',';
        os << '[' << x << ',' << y << ',' << bulge << ']';
    }
    os << "]}";
}

int main() {
    std::cout << std::setprecision(17);
    std::string line;
    while (std::getline(std::cin, line)) {
        std::string id;
        try {
            std::istringstream input(line);
            Tree t;
            boost::property_tree::read_json(input, t);
            auto label = t.get<std::string>("id");
            require(!label.empty() && std::all_of(label.begin(), label.end(),
                    [](unsigned char c){return c >= 32;}));
            id = label;
            auto op = t.get<std::string>("operation");
            auto& rings = t.get_child("contours");
            require(rings.size() == 2);
            const auto begin = Clock::now();
            Region result;
            result.insert(polygon(rings.front().second));
            auto rhs = polygon(rings.back().second);
            if (op == "intersection") result.intersection(rhs);
            else if (op == "union") result.join(rhs);
            else if (op == "difference") result.difference(rhs);
            else require(false);
            std::vector<Traits::General_polygon_with_holes_2> pieces;
            result.polygons_with_holes(std::back_inserter(pieces));
            std::vector<Poly> rings_out;
            for (auto& part : pieces) {
                split_walk(part.outer_boundary(), rings_out);
                for (auto h = part.holes_begin(); h != part.holes_end(); ++h) split_walk(*h, rings_out);
            }
            double area = 0;
            std::size_t holes = 0;
            std::vector<bool> is_hole;
            for (const auto& ring : rings_out) {
                const bool hole = ring.orientation() == CGAL::CLOCKWISE;
                is_hole.push_back(hole);
                holes += hole;
                area += (hole ? -1 : 1) * std::abs(signed_area(ring));
            }
            const auto micros = std::chrono::duration<double, std::micro>(Clock::now()-begin).count();
            if (!(area >= 0 && std::isfinite(area))) throw std::runtime_error("area");
            std::ostringstream contours;
            contours << std::setprecision(17);
            for (std::size_t i = 0; i < rings_out.size(); ++i) {
                if (i) contours << ',';
                write_ring(contours, rings_out[i], is_hole[i]);
            }
            std::cout << "{\"id\":" << std::quoted(id) << ",\"ok\":true,\"area\":" << area
                      << ",\"exteriors\":" << rings_out.size()-holes << ",\"holes\":" << holes
                      << ",\"cgalComponents\":" << pieces.size() << ",\"micros\":" << micros
                      << ",\"contours\":[" << contours.str() << "]}\n";
        } catch (const std::invalid_argument&) {
            std::cout << "{\"id\":" << std::quoted(id) << ",\"ok\":false,\"reason\":\"unsupported\"}\n";
        } catch (const std::exception&) {
            std::cout << "{\"id\":" << std::quoted(id) << ",\"ok\":false,\"reason\":\"oracle-error\"}\n";
        }
    }
}
