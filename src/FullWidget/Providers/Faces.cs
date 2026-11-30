using System.Runtime.InteropServices;
using FullWidget.Core;
using static FullWidget.Providers.WinRt;
using static FullWidget.Providers.WinRtAsync;

namespace FullWidget.Providers;

/// Faces in a picture, found by Windows' own face detector (Windows.Media.FaceAnalysis), for
/// laying out a desk so no widget covers someone's face (Core/WallLook.cs). Nothing leaves this
/// PC. Called through the COM interfaces directly, like MediaSession, so the app needs no Windows
/// SDK package; the method numbers follow the interfaces' order in Windows.Media.winmd and
/// Windows.Graphics.winmd.
static class Faces
{
    const int Gray8 = 62;   // BitmapPixelFormat.Gray8
    const int Write = 2;    // BitmapBufferAccessMode.Write

    [StructLayout(LayoutKind.Sequential)] struct BitmapBounds { public uint X, Y, Width, Height; }
    [StructLayout(LayoutKind.Sequential)] struct PlaneDescription { public int StartIndex, Width, Height, Stride; }

    /// The faces in a grey picture (a byte a pixel, `width` to a row), as boxes in its pixels; null
    /// when Windows can't look (no face detector on this edition, or it failed).
    public static async Task<List<Rectangle>?> FindAsync(byte[] gray, int width, int height)
    {
        if (width < 16 || height < 16 || gray.Length < width * height) return null;
        IntPtr detector = IntPtr.Zero, bitmap = IntPtr.Zero;
        try
        {
            detector = await DetectorAsync();
            if (detector == IntPtr.Zero) return null;
            bitmap = Picture(gray, width, height);
            int hr = Detect(detector, bitmap, out var op);
            if (hr < 0) { Log.Warn($"Faces: the detector refused the picture (0x{hr:x8})"); return null; }
            IntPtr found = await AwaitPtr(op, 15000);
            if (found == IntPtr.Zero) return null;
            try { return Boxes(found); }
            finally { Release(found); }
        }
        catch (Exception ex) when (ex is COMException or InvalidCastException or EntryPointNotFoundException or DllNotFoundException or ArgumentException)
        {
            Log.Warn($"Faces: Windows couldn't look ({ex.Message})");
            return null;
        }
        finally
        {
            Release(bitmap);
            Release(detector);
        }
    }

    static unsafe int Detect(IntPtr detector, IntPtr bitmap, out IntPtr op)
    {
        IntPtr r = IntPtr.Zero;
        int hr = ((delegate* unmanaged<IntPtr, IntPtr, IntPtr*, int>)V(detector)[6])(detector, bitmap, &r); // DetectFacesAsync
        op = r;
        return hr;
    }

    /// The boxes of an IVector<DetectedFace>.
    static unsafe List<Rectangle> Boxes(IntPtr found)
    {
        var boxes = new List<Rectangle>();
        uint n = (uint)I32(found, 7); // get_Size
        for (uint i = 0; i < n && i < 64; i++)
        {
            IntPtr face = IntPtr.Zero;
            if (((delegate* unmanaged<IntPtr, uint, IntPtr*, int>)V(found)[6])(found, i, &face) < 0 || face == IntPtr.Zero) continue; // GetAt
            try
            {
                BitmapBounds b;
                if (((delegate* unmanaged<IntPtr, BitmapBounds*, int>)V(face)[6])(face, &b) >= 0) // IDetectedFace.get_FaceBox
                    boxes.Add(new Rectangle((int)b.X, (int)b.Y, (int)b.Width, (int)b.Height));
            }
            finally { Release(face); }
        }
        return boxes;
    }

    static IntPtr Factory(string runtimeClass, string iid)
    {
        var id = new Guid(iid);
        IntPtr cls = HString(runtimeClass);
        try
        {
            Marshal.ThrowExceptionForHR(RoGetActivationFactory(cls, ref id, out var factory));
            return factory;
        }
        finally { WindowsDeleteString(cls); }
    }

    /// FaceDetector.CreateAsync(), or zero when this Windows has none.
    static async Task<IntPtr> DetectorAsync()
    {
        IntPtr statics = Factory("Windows.Media.FaceAnalysis.FaceDetector", "bc042d67-9047-33f6-881b-6746c1b218b8"); // IFaceDetectorStatics
        IntPtr op;
        try
        {
            if (!Bool(statics, 9)) { Log.Info("Faces: this Windows has no face detector"); return IntPtr.Zero; } // get_IsSupported
            Marshal.ThrowExceptionForHR(Call(statics, 6, out op)); // CreateAsync
        }
        finally { Release(statics); }
        return await AwaitPtr(op, 10000);
    }

    /// A SoftwareBitmap of the grey pixels: made empty, then written through its locked buffer.
    static unsafe IntPtr Picture(byte[] gray, int width, int height)
    {
        IntPtr factory = Factory("Windows.Graphics.Imaging.SoftwareBitmap", "c99feb69-2d62-4d47-a6b3-4fdb6a07fdf8"); // ISoftwareBitmapFactory
        IntPtr bmp = IntPtr.Zero;
        try { Marshal.ThrowExceptionForHR(((delegate* unmanaged<IntPtr, int, int, int, IntPtr*, int>)V(factory)[6])(factory, Gray8, width, height, &bmp)); } // Create
        finally { Release(factory); }

        IntPtr buffer = IntPtr.Zero, memory = IntPtr.Zero, reference = IntPtr.Zero, access = IntPtr.Zero;
        try
        {
            Marshal.ThrowExceptionForHR(((delegate* unmanaged<IntPtr, int, IntPtr*, int>)V(bmp)[15])(bmp, Write, &buffer)); // LockBuffer
            PlaneDescription plane;
            Marshal.ThrowExceptionForHR(((delegate* unmanaged<IntPtr, int, PlaneDescription*, int>)V(buffer)[7])(buffer, 0, &plane)); // IBitmapBuffer.GetPlaneDescription
            var iMemory = new Guid("fbc4dd2a-245b-11e4-af98-689423260cf8"); // IMemoryBuffer
            Marshal.ThrowExceptionForHR(Marshal.QueryInterface(buffer, in iMemory, out memory));
            Marshal.ThrowExceptionForHR(Call(memory, 6, out reference)); // CreateReference
            var iBytes = new Guid("5b0d3235-4dba-4d44-865e-8f1d0e4fd04d"); // IMemoryBufferByteAccess
            Marshal.ThrowExceptionForHR(Marshal.QueryInterface(reference, in iBytes, out access));
            byte* p = null;
            uint capacity = 0;
            Marshal.ThrowExceptionForHR(((delegate* unmanaged<IntPtr, byte**, uint*, int>)V(access)[3])(access, &p, &capacity)); // GetBuffer
            if (p == null || plane.StartIndex + (long)plane.Stride * (height - 1) + width > capacity) throw new COMException("the bitmap's buffer is smaller than the picture");
            fixed (byte* src = gray)
                for (int y = 0; y < height; y++)
                    Buffer.MemoryCopy(src + (long)y * width, p + plane.StartIndex + (long)y * plane.Stride, width, width);
        }
        catch
        {
            Release(bmp);
            throw;
        }
        finally
        {
            // the buffer has to be closed before the detector can read the bitmap
            Release(access);
            Close(reference);
            Release(reference);
            Release(memory);
            Close(buffer);
            Release(buffer);
        }
        return bmp;
    }

    static unsafe void Close(IntPtr o)
    {
        if (o == IntPtr.Zero) return;
        var iClosable = new Guid("30d5a829-7fa4-4026-83bb-d75bae4ea99e");
        if (Marshal.QueryInterface(o, in iClosable, out var c) < 0) return;
        try { ((delegate* unmanaged<IntPtr, int>)V(c)[6])(c); } // Close
        finally { Release(c); }
    }
}
