using System.Buffers.Binary;
using System.IO.Compression;
using System.Runtime.InteropServices;

namespace Oaos.WindowsMcp;

internal static class WindowCapture
{
    internal const int MaxEdge = 1600;
    private const int MaxSourceEdge = 8192;

    internal static (int Width, int Height) Scale(int width, int height)
    {
        if (width <= 0 || height <= 0) throw Refusal.Unavailable();
        double ratio = Math.Min(1, (double)MaxEdge / Math.Max(width, height));
        return (Math.Max(1, (int)Math.Round(width * ratio)), Math.Max(1, (int)Math.Round(height * ratio)));
    }

    internal static Rect? Outline(Rect element, Rect window, int width, int height)
    {
        int left = Math.Clamp(element.Left, window.Left, window.Right) - window.Left;
        int top = Math.Clamp(element.Top, window.Top, window.Bottom) - window.Top;
        int right = Math.Clamp(element.Right, window.Left, window.Right) - window.Left;
        int bottom = Math.Clamp(element.Bottom, window.Top, window.Bottom) - window.Top;
        if (right <= left || bottom <= top) return null;
        return new Rect((int)Math.Floor((double)left * width / window.Width),
            (int)Math.Floor((double)top * height / window.Height),
            (int)Math.Ceiling((double)right * width / window.Width),
            (int)Math.Ceiling((double)bottom * height / window.Height));
    }

    internal static Capture Read(Target target, Rect? outline, Action revalidate, Rect? region = null)
    {
        if (Win32.IsIconic(target.Hwnd) || !Win32.GetWindowRect(target.Hwnd, out var bounds) ||
            !bounds.Visible || bounds.Width > MaxSourceEdge || bounds.Height > MaxSourceEdge)
            throw Failed();
        var crop = region ?? new Rect(0, 0, bounds.Width, bounds.Height);
        if (crop.Right > bounds.Width || crop.Bottom > bounds.Height) throw Refusal.Invalid();
        var (width, height) = Scale(crop.Width, crop.Height);
        var cropBounds = new Rect(bounds.Left + crop.Left, bounds.Top + crop.Top,
            bounds.Left + crop.Right, bounds.Top + crop.Bottom);
        using var source = new Bitmap(bounds.Width, bounds.Height);
        const uint renderFullContent = 2;
        if (!PrintWindow(target.Hwnd, source.Dc, renderFullContent)) throw Failed();
        revalidate();
        if (!Win32.GetWindowRect(target.Hwnd, out var liveBounds) || liveBounds != bounds) throw Refusal.Stale();

        using var scaled = new Bitmap(width, height);
        SetStretchBltMode(scaled.Dc, 4);
        if (!StretchBlt(scaled.Dc, 0, 0, width, height, source.Dc, crop.Left, crop.Top, crop.Width, crop.Height, 0x00cc0020) ||
            !GdiFlush())
            throw Failed();
        var drawnOutline = outline is { } element ? Outline(element, cropBounds, width, height) : null;
        if (drawnOutline is { } rectangle) DrawOutline(scaled, rectangle);
        return new("image/png", Convert.ToBase64String(Encode(scaled)), width, height, drawnOutline);
    }

    private static void DrawOutline(Bitmap bitmap, Rect rectangle)
    {
        const int border = 3;
        var pixels = bitmap.Pixels;
        for (int y = rectangle.Top; y < rectangle.Bottom; y++)
        for (int x = rectangle.Left; x < rectangle.Right; x++)
        {
            if (y >= rectangle.Top + border && y < rectangle.Bottom - border &&
                x >= rectangle.Left + border && x < rectangle.Right - border) continue;
            int pixel = 4 * (y * bitmap.Width + x);
            pixels[pixel] = 0xff;
            pixels[pixel + 1] = 0x88;
            pixels[pixel + 2] = 0x22;
        }
    }

    private static byte[] Encode(Bitmap bitmap)
    {
        using var compressed = new MemoryStream();
        using (var zlib = new ZLibStream(compressed, CompressionLevel.Fastest, leaveOpen: true))
        {
            var pixels = bitmap.Pixels;
            byte[] row = new byte[1 + bitmap.Width * 3];
            for (int y = 0; y < bitmap.Height; y++)
            {
                for (int x = 0; x < bitmap.Width; x++)
                {
                    int source = 4 * (y * bitmap.Width + x);
                    int dest = 1 + x * 3;
                    row[dest] = pixels[source + 2];
                    row[dest + 1] = pixels[source + 1];
                    row[dest + 2] = pixels[source];
                }
                zlib.Write(row);
            }
        }

        using var png = new MemoryStream();
        png.Write(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 });
        Span<byte> header = stackalloc byte[13];
        header.Clear();
        BinaryPrimitives.WriteInt32BigEndian(header, bitmap.Width);
        BinaryPrimitives.WriteInt32BigEndian(header[4..], bitmap.Height);
        header[8] = 8;
        header[9] = 2;
        Chunk(png, "IHDR"u8, header);
        Chunk(png, "IDAT"u8, compressed.GetBuffer().AsSpan(0, checked((int)compressed.Length)));
        Chunk(png, "IEND"u8, []);
        return png.ToArray();
    }

    private static readonly uint[] CrcTable = Enumerable.Range(0, 256).Select(index =>
    {
        uint crc = (uint)index;
        for (int bit = 0; bit < 8; bit++) crc = (crc >> 1) ^ ((crc & 1) != 0 ? 0xedb88320u : 0);
        return crc;
    }).ToArray();

    private static void Chunk(Stream output, ReadOnlySpan<byte> type, ReadOnlySpan<byte> data)
    {
        Span<byte> buffer = stackalloc byte[4];
        BinaryPrimitives.WriteInt32BigEndian(buffer, data.Length);
        output.Write(buffer);
        output.Write(type);
        output.Write(data);
        uint crc = uint.MaxValue;
        foreach (byte value in type) crc = CrcTable[(crc ^ value) & 255] ^ (crc >> 8);
        foreach (byte value in data) crc = CrcTable[(crc ^ value) & 255] ^ (crc >> 8);
        BinaryPrimitives.WriteUInt32BigEndian(buffer, ~crc);
        output.Write(buffer);
    }

    private static Refusal Failed() => new("capture-failed", "Windows could not capture that window. Restore it and try again.");

    private sealed class Bitmap : IDisposable
    {
        private readonly nint dib;
        private readonly nint old;
        private readonly nint bits;
        internal nint Dc { get; }
        internal int Width { get; }
        internal int Height { get; }
        internal unsafe Span<byte> Pixels => new((void*)bits, Width * Height * 4);

        internal Bitmap(int width, int height)
        {
            Width = width;
            Height = height;
            Dc = CreateCompatibleDC(0);
            if (Dc == 0) throw Failed();
            var info = new BitmapInfo
            {
                Size = 40, Width = width, Height = -height, Planes = 1, BitCount = 32
            };
            dib = CreateDIBSection(Dc, in info, 0, out bits, 0, 0);
            if (dib != 0) old = SelectObject(Dc, dib);
            if (dib == 0 || bits == 0 || old == 0 || old == -1)
            {
                Dispose();
                throw Failed();
            }
        }

        public void Dispose()
        {
            if (old != 0 && old != -1) SelectObject(Dc, old);
            if (dib != 0) DeleteObject(dib);
            DeleteDC(Dc);
        }
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BitmapInfo
    {
        internal uint Size;
        internal int Width, Height;
        internal ushort Planes, BitCount;
        internal uint Compression, SizeImage;
        internal int XPels, YPels;
        internal uint ColorsUsed, ColorsImportant, Color;
    }

    [DllImport("user32")] private static extern bool PrintWindow(nint hwnd, nint dc, uint flags);
    [DllImport("gdi32")] private static extern bool GdiFlush();
    [DllImport("gdi32")] private static extern nint CreateCompatibleDC(nint dc);
    [DllImport("gdi32")] private static extern bool DeleteDC(nint dc);
    [DllImport("gdi32")] private static extern nint CreateDIBSection(nint dc, in BitmapInfo info, uint usage, out nint bits, nint section, uint offset);
    [DllImport("gdi32")] private static extern nint SelectObject(nint dc, nint value);
    [DllImport("gdi32")] private static extern bool DeleteObject(nint value);
    [DllImport("gdi32")] private static extern int SetStretchBltMode(nint dc, int mode);
    [DllImport("gdi32")] private static extern bool StretchBlt(nint dest, int x, int y, int width, int height,
        nint source, int sourceX, int sourceY, int sourceWidth, int sourceHeight, uint operation);
}
