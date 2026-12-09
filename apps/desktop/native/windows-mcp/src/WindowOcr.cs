using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage.Streams;

namespace Oaos.WindowsMcp;

internal static class WindowOcr
{
    internal static async Task<string> Read(string png, CancellationToken cancellation)
    {
        byte[] image = Convert.FromBase64String(png);
        uint length = 0;
        const int errorInsufficientBuffer = 122;
        if (GetCurrentPackageFullName(ref length, 0) == errorInsufficientBuffer)
        {
            try { return await ReadWinRt(image, cancellation); }
            catch (Exception error) when (error is Refusal or COMException) { }
        }
        return await ReadTesseract(image, cancellation);
    }

    private static async Task<string> ReadWinRt(byte[] image, CancellationToken cancellation)
    {
        var engine = OcrEngine.TryCreateFromUserProfileLanguages() ??
            throw new Refusal("ocr-unavailable", "Install a Windows OCR language pack and try again.");
        using var stream = new InMemoryRandomAccessStream();
        using var writer = new DataWriter(stream);
        writer.WriteBytes(image);
        await writer.StoreAsync().AsTask(cancellation);
        writer.DetachStream();
        stream.Seek(0);
        var decoder = await BitmapDecoder.CreateAsync(stream).AsTask(cancellation);
        using var bitmap = await decoder.GetSoftwareBitmapAsync(BitmapPixelFormat.Bgra8, BitmapAlphaMode.Ignore).AsTask(cancellation);
        return (await engine.RecognizeAsync(bitmap).AsTask(cancellation)).Text;
    }

    private static async Task<string> ReadTesseract(byte[] image, CancellationToken cancellation)
    {
        string programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        if (programFiles.Length == 0) throw Unavailable();
        string directory = Path.Combine(programFiles, "Tesseract-OCR");
        string executable = Path.Combine(directory, "tesseract.exe");
        if (!File.Exists(executable)) throw Unavailable();
        var start = new ProcessStartInfo(executable)
        {
            UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = directory,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8,
        };
        start.ArgumentList.Add("stdin");
        start.ArgumentList.Add("stdout");
        using var process = Process.Start(start) ?? throw Unavailable();
        try
        {
            var input = WriteInput();
            var output = ReadOutput();
            var diagnostics = process.StandardError.BaseStream.CopyToAsync(Stream.Null, cancellation);
            await Task.WhenAll(input, output, diagnostics, process.WaitForExitAsync(cancellation));
            if (process.ExitCode != 0) throw Unavailable();
            return await output;
        }
        finally
        {
            if (!process.HasExited) process.Kill();
        }

        async Task WriteInput()
        {
            using var input = process.StandardInput.BaseStream;
            await input.WriteAsync(image, cancellation);
        }

        async Task<string> ReadOutput()
        {
            // Keep one extra character so the public result can mark truncation.
            int limit = WindowReads.TextLimit + 1;
            var text = new StringBuilder(limit);
            char[] buffer = new char[1024];
            int count;
            while ((count = await process.StandardOutput.ReadAsync(buffer.AsMemory(), cancellation)) > 0)
                text.Append(buffer, 0, Math.Min(count, limit - text.Length));
            return text.ToString();
        }
    }

    internal static Refusal Unavailable() => new("ocr-unavailable",
        "Install Tesseract OCR in its default Program Files folder, or install a Windows OCR language pack for a packaged helper.");

    [DllImport("kernel32")]
    private static extern int GetCurrentPackageFullName(ref uint length, nint packageFullName);
}
