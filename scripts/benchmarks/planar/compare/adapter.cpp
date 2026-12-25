#include <clipper2/clipper.engine.h>
#include <clipper2/clipper.offset.h>
#include <vector>
#include <cstddef>
#include <cstdint>

// Only this isolated comparison executable links Clipper2.
extern "C" int clip_paths(int op, const int64_t* points, size_t first,
                           size_t total, double* area, size_t* exteriors,
                           size_t* holes, double delta,
                           double arc_tolerance, void* context,
                           void (*collect)(void*, const int64_t*, size_t, int)) noexcept {
    using namespace Clipper2Lib;
    try {
        const auto kind = op == 0 ? ClipType::Intersection :
                          op == 1 ? ClipType::Union : ClipType::Difference;
        Path64 left, right;
        for (size_t i = 0; i < total; ++i)
            (i < first ? left : right).emplace_back(points[2*i], points[2*i+1]);
        Paths64 paths;
        if (op == 3) {
            ClipperOffset engine;
            engine.ArcTolerance(arc_tolerance);
            engine.AddPath(left, JoinType::Round, EndType::Polygon);
            engine.Execute(delta, paths);
            if (engine.ErrorCode()) return 1;
        } else {
            Clipper64 engine;
            engine.AddSubject(Paths64{left});
            engine.AddClip(Paths64{right});
            if (!engine.Execute(kind, FillRule::NonZero, paths)) return 1;
        }
        long double sum = 0;
        for (const auto& path : paths) {
            if (path.size() < 3) return 2;
            // Triangulate about a local vertex for stable signed area.
            const auto& o = path.front();
            long double twice = 0;
            for (size_t i = 2; i < path.size(); ++i) {
                const auto& a = path[i-1];
                const auto& b = path[i];
                twice += static_cast<long double>(a.x-o.x)*(b.y-o.y)
                       - static_cast<long double>(b.x-o.x)*(a.y-o.y);
            }
            if (twice == 0) return 2;
            ++(twice > 0 ? *exteriors : *holes);
            sum += twice;
            if (context) {
                std::vector<int64_t> xy;
                xy.reserve(path.size()*2);
                for (const auto& p : path) {
                    xy.push_back(p.x);
                    xy.push_back(p.y);
                }
                collect(context, xy.data(), path.size(), twice < 0);
            }
        }
        *area = static_cast<double>(sum / 2);
        return 0;
    } catch (...) {
        return 3;
    }
}
