using System.Diagnostics;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Text.Json;
using Microsoft.Win32.SafeHandles;

// Starting an installed EXE by filename gives us redirected stdio, but does
// not guarantee a package identity. Activate the application under its own
// identity. Never resolve a per-user execution alias or pass content on argv.
internal static class PackageActivation
{
    private const PipeOptions Options = PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly;

    internal static async Task<Reply> Forward(Request request)
    {
        var fullName = new DirectoryInfo(AppContext.BaseDirectory).Name;
        var family = new StringBuilder(256);
        int length = family.Capacity;
        if (PackageFamilyNameFromFullName(fullName, ref length, family) != 0 ||
            !family.ToString().StartsWith("OpenAdminOS.WindowsAI_", StringComparison.Ordinal))
            return new("PackageIdentityMissing");

        string id = Guid.NewGuid().ToString("N");
        using var pipe = new NamedPipeServerStream("oaos-ai-" + id, PipeDirection.InOut, 1,
            PipeTransmissionMode.Byte, Options | PipeOptions.FirstPipeInstance);
        var manager = (IApplicationActivationManager)new ApplicationActivationManager();
        try
        {
            // AO_NOERRORUI. The app supplies its own recovery messages.
            manager.ActivateApplication(family + "!WindowsAI", "--pipe " + id, 2, out uint pid);
            using var worker = Process.GetProcessById(checked((int)pid));
            var actual = new StringBuilder(256);
            length = actual.Capacity;
            if (GetPackageFullName(worker.SafeHandle, ref length, actual) != 0 ||
                !string.Equals(actual.ToString(), fullName, StringComparison.OrdinalIgnoreCase))
                return new("PackageIdentityMissing");

            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(7));
            await pipe.WaitForConnectionAsync(timeout.Token);
            if (!GetNamedPipeClientProcessId(pipe.SafePipeHandle, out uint client) ||
                client != pid || worker.HasExited) return new("PackageIdentityMissing");

            await pipe.WriteAsync(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(request, Wire.Default.Request) + "\n"));
            using var reader = new StreamReader(pipe);
            var line = await reader.ReadLineAsync();
            return line == null ? new("ActivationFailed") :
                JsonSerializer.Deserialize(line, Wire.Default.Reply) ?? new("ActivationFailed");
        }
        catch (Exception) { return new("ActivationFailed"); }
    }

    internal static async Task Serve(string id, Func<Request, Task<Reply>> run)
    {
        if (!Guid.TryParseExact(id, "N", out _)) return;
        using var pipe = new NamedPipeClientStream(".", "oaos-ai-" + id, PipeDirection.InOut,
            Options, TokenImpersonationLevel.Identification);
        await pipe.ConnectAsync(5000);
        using var reader = new StreamReader(pipe);
        var line = await reader.ReadLineAsync();
        if (line == null || JsonSerializer.Deserialize(line, Wire.Default.Request) is not { } request) return;

        // Electron kills the broker on Stop or timeout. Exit the worker too,
        // even if the native model is still blocking its calling thread.
        _ = Task.Run(async () => {
            try { await reader.ReadLineAsync(); }
            finally { Environment.Exit(0); }
        });
        var reply = await run(request);
        var output = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(reply, Wire.Default.Reply) + "\n");
        await pipe.WriteAsync(output);
        await pipe.FlushAsync();
    }

    [ComImport, Guid("45BA127D-10A8-46EA-8AB7-56EA9078943C")]
    private class ApplicationActivationManager { }

    [ComImport, Guid("2E941141-7F97-4756-BA1D-9DECDE894A3D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IApplicationActivationManager
    {
        void ActivateApplication([MarshalAs(UnmanagedType.LPWStr)] string appId,
            [MarshalAs(UnmanagedType.LPWStr)] string arguments, uint options, out uint processId);
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int PackageFamilyNameFromFullName(string name, ref int length, StringBuilder family);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int GetPackageFullName(SafeProcessHandle process, ref int length, StringBuilder name);

    [DllImport("kernel32.dll")]
    private static extern bool GetNamedPipeClientProcessId(SafePipeHandle pipe, out uint client);
}
