using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
#if !REGISTERED
using KJDraw.Thumbnail;
#endif

// The default build uses isolated objects. Only setup's explicit activation
// check builds with REGISTERED and exercises CLSID resolution.
internal static class SelfTest
{
    [DllImport("shlwapi.dll")]
    private static extern IntPtr SHCreateMemStream(byte[] data, uint count);
    [DllImport("gdi32.dll")]
    private static extern int GetObjectW(IntPtr image, int count, IntPtr buffer);
    [DllImport("gdi32.dll")]
    private static extern bool DeleteObject(IntPtr image);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    private delegate int Initialize(IntPtr self, IntPtr stream, uint mode);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    private delegate int GetThumbnail(IntPtr self, uint size, out IntPtr image, out uint alpha);

    private static Delegate Method(IntPtr ptr, Type t)
    {
        return Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(Marshal.ReadIntPtr(ptr), 3 * IntPtr.Size), t);
    }

    private static void Check(bool condition, string name)
    {
        if (!condition) throw new InvalidOperationException(name);
    }

    private static void Run(string text, bool valid)
    {
#if REGISTERED
        var provider = Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("60D76E10-703E-4083-9362-B81847CE487D"), true));
        IntPtr unk = Marshal.GetIUnknownForObject(provider);
        IntPtr init, thumb;
        try
        {
            Guid initId = new Guid("B824B49D-22AC-4161-AC8A-9916E8FA3F7F");
            Guid thumbId = new Guid("E357FCCD-A995-4576-B01F-234630154E96");
            Marshal.ThrowExceptionForHR(Marshal.QueryInterface(unk, ref initId, out init));
            Marshal.ThrowExceptionForHR(Marshal.QueryInterface(unk, ref thumbId, out thumb));
        }
        finally { Marshal.Release(unk); }
#else
        var provider = new DxfThumbnail();
        IntPtr init = Marshal.GetComInterfaceForObject(provider, typeof(IInitializeWithStream));
        IntPtr thumb = Marshal.GetComInterfaceForObject(provider, typeof(IThumbnailProvider));
#endif
        var data = Encoding.ASCII.GetBytes(text);
        IntPtr stream = SHCreateMemStream(data, (uint)data.Length);
        try
        {
            var open = (Initialize)Method(init, typeof(Initialize));
            var render = (GetThumbnail)Method(thumb, typeof(GetThumbnail));
            uint alpha;
            IntPtr image;
            Check(render(thumb, 64, out image, out alpha) < 0 && image == IntPtr.Zero, "premature access");
            Check((open(init, stream, 0) == 0) == valid, "DXF initialization");
            if (!valid) return;
            Check(open(init, stream, 0) == unchecked((int)0x800704df), "reinitialization");
            Check(render(thumb, 0, out image, out alpha) < 0 && image == IntPtr.Zero, "zero size");
            foreach (uint size in new uint[]{ 64, 256, 2048 })
            {
                Check(render(thumb, size, out image, out alpha) == 0, "render");
                IntPtr info = Marshal.AllocHGlobal(128);
                try
                {
                    Check(alpha == 1 && image != IntPtr.Zero, "WTSAT_RGB");
                    Check(GetObjectW(image, 128, info) >= 84 && Marshal.ReadInt16(info, 18) == 32, "32-bit DIB");
                    using (var bitmap = Image.FromHbitmap(image))
                    {
                        Check(bitmap.Width == Math.Min(1024, size) && bitmap.Width == bitmap.Height, "dimensions");
                        bool ink = false;
                        for (int y = 0; y < bitmap.Height && !ink; y++)
                            for (int x = 0; x < bitmap.Width && !ink; x++)
                                ink = bitmap.GetPixel(x, y).R < 200;
                        Check(ink, "geometry pixels");
                    }
                }
                finally { Marshal.FreeHGlobal(info); DeleteObject(image); }
            }
        }
        finally { Marshal.Release(thumb); Marshal.Release(init); Marshal.Release(stream); }
    }
    private static string Dxf(string record)
    {
        return ("0 SECTION 2 ENTITIES 0 " + record + " 0 ENDSEC 0 EOF").Replace(" ", "\r\n");
    }
    private static void TestAll()
    {
        Run(Dxf("LINE 10 38000000 20 4000000 11 38000004 21 4000002"), true);
        Run(Dxf("CIRCLE 10 2 20 1 40 2"), true);
        Run(Dxf("ARC 10 0 20 0 40 2 50 330 51 30"), true);
        Run(Dxf("POINT 10 2 20 0"), true);
        Run(Dxf("LWPOLYLINE 70 1 10 0 20 0 42 1 10 8 20 2 10 10 20 3"), true);
        Run("not a DXF", false);
        Run(Dxf("CIRCLE 10 0 20 0 40 NaN"), false);
        Run(Dxf("LINE 67 1 10 0 20 0 11 8 21 2"), false);
        Run(Dxf("LINE 60 1 10 0 20 0 11 8 21 2"), false);
        Run(("0 SECTION 2 TABLES 0 LAYER 2 OFF 62 -3 0 ENDSEC ").Replace(" ", "\r\n") +
            Dxf("LINE 8 OFF 10 0 20 0 11 8 21 2"), false);
        Console.WriteLine("PASS: COM stream and thumbnail vtables, 15 rendered DIBs, 5 rejected streams.");
    }

    public static int Main()
    {
        try { TestAll(); return 0; }
        catch (Exception error) { Console.Error.WriteLine(error.Message); return 1; }
    }
}
