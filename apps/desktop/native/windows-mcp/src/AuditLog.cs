using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Oaos.WindowsMcp;

internal sealed class AuditLog(string path)
{
    internal static Refusal Unavailable() =>
        new("audit-log-unavailable", "The desktop audit log could not be written. Check the target and the log path and permissions, then restart the helper.");

    internal FileStream Open()
    {
        var fullPath = Path.GetFullPath(path);
        Directory.CreateDirectory(Path.GetDirectoryName(fullPath)!);
        FileStream file;
        try { file = new FileStream(fullPath, FileMode.Append, FileAccess.Write, FileShare.ReadWrite, bufferSize: 1); }
        catch (IOException)
        {
            Thread.Sleep(15);
            file = new FileStream(fullPath, FileMode.Append, FileAccess.Write, FileShare.ReadWrite, bufferSize: 1);
        }
        // Reject non-file targets such as the Windows NUL device.
        if (file.CanSeek) return file;
        file.Dispose();
        throw Unavailable();
    }

    internal static void Write(FileStream file, string tool, long started, JsonElement args, JsonNode? data, string? code)
    {
        var entry = new JsonObject
        {
            ["ts"] = DateTimeOffset.UtcNow.ToString("O"),
            ["mode"] = "standalone",
            ["tool"] = tool,
            ["ok"] = code is null,
            ["durationMs"] = (long)Stopwatch.GetElapsedTime(started).TotalMilliseconds
        };
        if (code is not null) entry["code"] = code;
        if (args.Get("windowId").AsString() is { } windowId && Guid.TryParseExact(windowId, "N", out _))
            entry["windowId"] = windowId;
        if (code is null && args.Get("appId").AsString() is { } appId) entry["appId"] = appId;
        if (tool == "desktop_window" && args.Get("action").AsString() is { } action && WindowManagement.Actions.Contains(action))
            entry["windowAction"] = action;
        if (tool == "desktop_capture" && data?["png"]?.GetValue<string>() is { } png)
        {
            try { entry["captureSha256"] = Convert.ToHexStringLower(SHA256.HashData(Convert.FromBase64String(png))); }
            catch (FormatException) { }
        }
        byte[] line = Encoding.UTF8.GetBytes(entry.ToJsonString(WireJson.Default.Options) + "\n");
        // Each helper opened its own handle before dispatch. Another process
        // may have appended since then. Serialize only the final seek and write.
        long waiting = Stopwatch.GetTimestamp();
        while (true)
        {
            try { file.Lock(0, 1); break; }
            catch (IOException) when (Stopwatch.GetElapsedTime(waiting) < TimeSpan.FromSeconds(2))
            {
                Thread.Sleep(5);
            }
        }
        try
        {
            file.Seek(0, SeekOrigin.End);
            file.Write(line);
            file.Flush();
        }
        finally { file.Unlock(0, 1); }
    }
}
