using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Oaos.WindowsMcp;

internal static class DesktopExtras
{
    internal static readonly string[] BatchReads = ["snapshot", "text", "dialog"];
    internal static readonly string[] Shortcuts = ["find", "select-all"];
    internal const int ClipboardLimit = 2000;

    internal static Rect? Region(JsonElement args)
    {
        string[] fields = ["x", "y", "width", "height"];
        if (fields.All(field => args.Get(field).ValueKind == JsonValueKind.Undefined)) return null;
        var values = new int[4];
        for (int i = 0; i < fields.Length; i++)
        {
            if (!args.Get(fields[i]).AsInt(out int value) || value < (i < 2 ? 0 : 1) || value > 100_000)
                throw Refusal.Invalid();
            values[i] = value;
        }
        return new Rect(values[0], values[1], values[0] + values[2], values[1] + values[3]);
    }

    internal static string[] Batch(JsonElement args)
    {
        var reads = args.Get("reads");
        if (reads.ValueKind != JsonValueKind.Array || reads.GetArrayLength() is < 1 or > 3) throw Refusal.Invalid();
        var result = reads.EnumerateArray().Select(value => value.AsString()).ToArray();
        if (result.Any(read => read is null || !BatchReads.Contains(read)) || result.Distinct().Count() != result.Length)
            throw Refusal.Invalid();
        return result.Select(read => read!).ToArray();
    }

    internal static void ValidateClipboard(JsonElement args)
    {
        string? text = args.Text("text", ClipboardLimit, true);
        if ((args.Text("action", 16) == "write") != (text is not null) || text?.Contains('\0') == true)
            throw Refusal.Invalid();
    }

    internal static JsonObject Clipboard(nint owner, string? replacement)
    {
        if (owner == 0 || !OpenClipboard(owner)) throw ClipboardUnavailable();
        try
        {
            if (replacement is null)
            {
                if (!IsClipboardFormatAvailable(13)) return new JsonObject { ["text"] = "", ["truncated"] = false };
                nint handle = GetClipboardData(13); // CF_UNICODETEXT
                if (handle == 0) throw ClipboardUnavailable();
                nint pointer = GlobalLock(handle);
                if (pointer == 0) throw ClipboardUnavailable();
                try
                {
                    int count = (int)Math.Min(GlobalSize(handle) / 2, (nuint)(ClipboardLimit + 1));
                    var text = Marshal.PtrToStringUni(pointer, count);
                    int end = text.IndexOf('\0');
                    if (end >= 0) text = text[..end];
                    bool truncated = text.Length > ClipboardLimit;
                    if (truncated)
                    {
                        int length = char.IsHighSurrogate(text[ClipboardLimit - 1]) ? ClipboardLimit - 1 : ClipboardLimit;
                        text = text[..length];
                    }
                    return new JsonObject { ["text"] = text, ["truncated"] = truncated };
                }
                finally { GlobalUnlock(handle); }
            }

            var bytes = Encoding.Unicode.GetBytes(replacement + "\0");
            nint block = GlobalAlloc(2, (nuint)bytes.Length);
            if (block == 0) throw ClipboardUnavailable();
            try
            {
                nint pointer = GlobalLock(block);
                if (pointer == 0) throw ClipboardUnavailable();
                try { Marshal.Copy(bytes, 0, pointer, bytes.Length); }
                finally { GlobalUnlock(block); }
                if (!EmptyClipboard() || SetClipboardData(13, block) == 0) throw ClipboardUnavailable();
                block = 0; // Clipboard owns the block after SetClipboardData succeeds.
                return new JsonObject { ["ok"] = true };
            }
            finally { if (block != 0) GlobalFree(block); }
        }
        finally { CloseClipboard(); }
    }

    private static Refusal ClipboardUnavailable() =>
        new("clipboard-unavailable", "Windows did not complete the clipboard request. Check the clipboard before trying again.");

    [DllImport("user32")] private static extern bool OpenClipboard(nint owner);
    [DllImport("user32")] private static extern bool CloseClipboard();
    [DllImport("user32")] private static extern bool EmptyClipboard();
    [DllImport("user32")] private static extern bool IsClipboardFormatAvailable(uint format);
    [DllImport("user32")] private static extern nint GetClipboardData(uint format);
    [DllImport("user32")] private static extern nint SetClipboardData(uint format, nint memory);
    [DllImport("kernel32")] private static extern nint GlobalAlloc(uint flags, nuint bytes);
    [DllImport("kernel32")] private static extern nint GlobalFree(nint memory);
    [DllImport("kernel32")] private static extern nint GlobalLock(nint memory);
    [DllImport("kernel32")] private static extern bool GlobalUnlock(nint memory);
    [DllImport("kernel32")] private static extern nuint GlobalSize(nint memory);
}
