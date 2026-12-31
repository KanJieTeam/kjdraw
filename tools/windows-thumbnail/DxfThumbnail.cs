using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;

[assembly: ComVisible(false)]
namespace KJDraw.Thumbnail
{
    [ComVisible(true), Guid("B824B49D-22AC-4161-AC8A-9916E8FA3F7F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IInitializeWithStream
    {
        [PreserveSig] int Initialize([MarshalAs(UnmanagedType.Interface)] IStream stream, uint mode);
    }

    [ComVisible(true), Guid("E357FCCD-A995-4576-B01F-234630154E96"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IThumbnailProvider
    {
        [PreserveSig] int GetThumbnail(uint cx, out IntPtr bitmap, out uint alpha);
    }

    [ComVisible(true), Guid("60D76E10-703E-4083-9362-B81847CE487D"), ClassInterface(ClassInterfaceType.None)]
    public sealed class DxfThumbnail : IInitializeWithStream, IThumbnailProvider
    {
        private Drawing drawing;
        private const int Invalid = unchecked((int)0x80070057), Failed = unchecked((int)0x80004005);
        private const int MaxBytes = 16 * 1024 * 1024;

        // Consume the caller's stream only. No file paths, links, fonts or external references.
        public int Initialize(IStream stream, uint mode)
        {
            if (drawing != null) return unchecked((int)0x800704DF);
            if (stream == null) return Invalid;
            var read = Marshal.AllocCoTaskMem(4);
            try
            {
                using (var bytes = new MemoryStream())
                {
                    byte[] buffer = new byte[32768];
                    while (true)
                    {
                        stream.Read(buffer, buffer.Length, read);
                        int n = Marshal.ReadInt32(read);
                        if (n == 0) break;
                        if (n < 0 || n > buffer.Length || bytes.Length + n > MaxBytes) return Invalid;
                        bytes.Write(buffer, 0, n);
                    }
                    bytes.Position = 0;
                    using (var reader = new StreamReader(bytes, Encoding.UTF8, true))
                        drawing = Drawing.Parse(reader);
                    return 0;
                }
            }
            catch (Exception) { return Failed; }
            finally { Marshal.FreeCoTaskMem(read); }
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct BitmapInfo
        {
            public uint size;
            public int width, height;
            public ushort planes, bits;
            public uint compression, bytes;
            public int xppm, yppm;
            public uint used, important;
        }

        [DllImport("gdi32.dll")]
        private static extern IntPtr CreateDIBSection(IntPtr hdc, ref BitmapInfo info, uint usage,
                                                     out IntPtr bits, IntPtr section, uint offset);
        [DllImport("gdi32.dll")]
        private static extern bool DeleteObject(IntPtr obj);

        public int GetThumbnail(uint cx, out IntPtr bitmap, out uint alpha)
        {
            bitmap = IntPtr.Zero;
            alpha = 0;
            if (drawing == null || cx == 0) return Invalid;
            IntPtr handle = IntPtr.Zero;
            try
            {
                int size = (int)Math.Min(cx, 1024u);
                BitmapInfo info = new BitmapInfo { size = (uint)Marshal.SizeOf(typeof(BitmapInfo)),
                    width = size, height = -size, planes = 1, bits = 32 };
                IntPtr data;
                handle = CreateDIBSection(IntPtr.Zero, ref info, 0, out data, IntPtr.Zero, 0);
                if (handle == IntPtr.Zero || data == IntPtr.Zero) return Failed;
                using (var target = new Bitmap(size, size, 4 * size, PixelFormat.Format32bppRgb, data))
                using (var g = Graphics.FromImage(target)) drawing.Paint(g, size);
                alpha = 1; // WTSAT_RGB
                bitmap = handle;
                handle = IntPtr.Zero; // Caller owns the DIB.
                return 0;
            }
            catch (Exception) { return Failed; }
            finally { if (handle != IntPtr.Zero) DeleteObject(handle); }
        }
    }

    internal sealed class Drawing
    {
        private struct Point
        {
            public double X, Y;
            public Point(double x, double y) { X = x; Y = y; }
        }
        private readonly List<Point> segments = new List<Point>();
        private readonly HashSet<string> hidden = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        private double minX = double.PositiveInfinity, minY = double.PositiveInfinity;
        private double maxX = double.NegativeInfinity, maxY = double.NegativeInfinity;

        private void Segment(Point a, Point b)
        {
            if (segments.Count >= 400000) throw new InvalidDataException();
            segments.Add(a);
            segments.Add(b);
            minX = Math.Min(minX, Math.Min(a.X, b.X));
            minY = Math.Min(minY, Math.Min(a.Y, b.Y));
            maxX = Math.Max(maxX, Math.Max(a.X, b.X));
            maxY = Math.Max(maxY, Math.Max(a.Y, b.Y));
        }

        private void Arc(Point center, double radius, double start, double sweep)
        {
            if (!(radius > 0) || radius > 1e18 || Math.Abs(sweep) > 2 * Math.PI + 1e-8) return;
            int steps = Math.Max(3, (int)Math.Ceiling(Math.Abs(sweep) * 16));
            Point last = new Point();
            for (int i = 0; i <= steps; ++i)
            {
                double angle = start + sweep * i / steps;
                Point next = new Point(center.X + radius * Math.Cos(angle), center.Y + radius * Math.Sin(angle));
                if (i > 0) Segment(last, next);
                last = next;
            }
        }

        private void Edge(Point a, Point b, double bulge)
        {
            if (Math.Abs(bulge) < 1e-8) { Segment(a, b); return; }
            double dx = b.X - a.X, dy = b.Y - a.Y, h = (1 - bulge * bulge) / (4 * bulge);
            Point c = new Point((a.X + b.X) / 2 - dy * h, (a.Y + b.Y) / 2 + dx * h);
            Arc(c, Math.Sqrt(dx * dx + dy * dy) * (1 + bulge * bulge) / (4 * Math.Abs(bulge)),
                Math.Atan2(a.Y - c.Y, a.X - c.X), 4 * Math.Atan(bulge));
        }

        private static double Number(string s)
        {
            double x;
            if (!double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out x)
                || !(Math.Abs(x) <= 1e15)) throw new InvalidDataException();
            return x;
        }

        private void Entity(string section, string type, List<KeyValuePair<int,string>> groups)
        {
            if (section == "TABLES" && type == "LAYER")
            {
                string name = "";
                bool off = false;
                foreach (var g in groups)
                {
                    if (g.Key == 2) name = g.Value;
                    if (g.Key == 62 && Number(g.Value) < 0 || g.Key == 70 && ((int)Number(g.Value) & 1) != 0) off = true;
                }
                if (off) hidden.Add(name);
                return;
            }
            if (section != "ENTITIES" || !(type == "LINE" || type == "CIRCLE" || type == "ARC"
                || type == "LWPOLYLINE" || type == "POINT")) return;
            var values = new Dictionary<int,double>();
            var pts = new List<Point>();
            var bulges = new List<double>();
            foreach (var g in groups)
            {
                if (g.Key == 8 && hidden.Contains(g.Value) || (g.Key == 60 || g.Key == 67) && Number(g.Value) != 0) return;
                switch (g.Key)
                {
                    case 10: case 11: case 20: case 21: case 40: case 42: case 50: case 51: case 70:
                        values[g.Key] = Number(g.Value); break;
                    default: continue;
                }
                if (type == "LWPOLYLINE" && g.Key == 20)
                {
                    pts.Add(new Point(values[10], values[20]));
                    bulges.Add(0);
                }
                if (type == "LWPOLYLINE" && g.Key == 42 && pts.Count > 0) bulges[pts.Count - 1] = values[42];
            }
            if (!values.ContainsKey(10) || !values.ContainsKey(20)) return;
            var a = new Point(values[10], values[20]);
            switch (type)
            {
                case "LINE": Segment(a, new Point(values[11], values[21])); break;
                case "POINT": Segment(a, a); break;
                case "CIRCLE": Arc(a, values[40], 0, 2 * Math.PI); break;
                case "ARC":
                    double degrees = ((values[51] - values[50]) % 360 + 360) % 360;
                    Arc(a, values[40], values[50] * Math.PI / 180, degrees * Math.PI / 180); break;
                case "LWPOLYLINE":
                    for (int i = 1; i < pts.Count; ++i) Edge(pts[i-1], pts[i], bulges[i-1]);
                    if (pts.Count > 1 && values.ContainsKey(70) && ((int)values[70] & 1) != 0)
                        Edge(pts[pts.Count-1], pts[0], bulges[pts.Count-1]);
                    break;
            }
        }

        public static Drawing Parse(TextReader reader)
        {
            var result = new Drawing();
            string section = "", type = "", code;
            var groups = new List<KeyValuePair<int,string>>();
            while ((code = reader.ReadLine()) != null)
            {
                string raw = reader.ReadLine();
                int key;
                if (raw == null || raw.Length > 65536 || !int.TryParse(code, out key)) throw new InvalidDataException();
                string value = raw.Trim();
                if (key == 0)
                {
                    result.Entity(section, type, groups);
                    groups.Clear();
                    type = value;
                    if (type == "ENDSEC") section = "";
                    if (type == "EOF") break;
                }
                else if (type == "SECTION" && key == 2) section = value;
                else if (section == "ENTITIES" || section == "TABLES")
                {
                    if (groups.Count >= 200000) throw new InvalidDataException();
                    groups.Add(new KeyValuePair<int,string>(key, value));
                }
            }
            if (result.segments.Count == 0) throw new InvalidDataException();
            return result;
        }

        public void Paint(Graphics graphics, int size)
        {
            graphics.Clear(Color.FromArgb(248, 250, 252));
            graphics.SmoothingMode = SmoothingMode.AntiAlias;
            double width = Math.Max(maxX - minX, maxY - minY);
            double scale = width <= 0 ? 1 : (size * 0.88 / width);
            Func<Point, PointF> project = p => new PointF(
                (float)(size * .5 + (p.X - minX - (maxX - minX) / 2) * scale),
                (float)(size * .5 - (p.Y - minY - (maxY - minY) / 2) * scale));
            using (var pen = new Pen(Color.FromArgb(23, 67, 106), Math.Max(1, size / 180f)))
            {
                for (int i = 0; i < segments.Count; i += 2)
                {
                    PointF a = project(segments[i]), b = project(segments[i+1]);
                    if (a == b) graphics.FillEllipse(pen.Brush, a.X - 1, a.Y - 1, 2, 2);
                    else graphics.DrawLine(pen, a, b);
                }
            }
        }
    }
}
