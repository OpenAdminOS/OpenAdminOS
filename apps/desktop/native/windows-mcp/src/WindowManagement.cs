using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Oaos.WindowsMcp;

internal static class WindowManagement
{
    internal static readonly string[] Actions = ["minimize", "maximize", "restore", "set-bounds", "close"];
    internal const int CoordinateLimit = 100_000;

    internal static JsonObject Displays()
    {
        var displays = new JsonArray();
        bool enumerated = EnumDisplayMonitors(0, 0, (monitor, _, _, _) =>
        {
            var info = new MonitorInfo { Size = Marshal.SizeOf<MonitorInfo>() };
            if (!GetMonitorInfo(monitor, ref info)) return true;
            uint dpi = GetDpiForMonitor(monitor, 0, out uint x, out _) == 0 && x > 0 ? x : 96;
            displays.Add((JsonNode)new JsonObject
            {
                ["id"] = monitor.ToString(),
                ["primary"] = (info.Flags & 1) != 0,
                ["bounds"] = JsonSerializer.SerializeToNode(info.Bounds, WireJson.Default.Rect),
                ["workArea"] = JsonSerializer.SerializeToNode(info.Work, WireJson.Default.Rect),
                ["effectiveDpi"] = dpi,
                ["scale"] = Math.Round(dpi / 96.0, 2),
                ["orientation"] = info.Bounds.Height > info.Bounds.Width ? "portrait" : "landscape",
            });
            return true;
        }, 0);
        if (!enumerated || displays.Count == 0)
            throw new Refusal("displays-unavailable", "Windows could not enumerate the active displays. Check your display connection and try again.");
        return new JsonObject { ["coordinateSpace"] = "pixels", ["displays"] = displays };
    }

    internal static Rect? Bounds(JsonElement args, string action)
    {
        string[] fields = ["x", "y", "width", "height"];
        if (action != "set-bounds")
        {
            if (fields.Any(field => args.Get(field).ValueKind != JsonValueKind.Undefined)) throw Refusal.Invalid();
            return null;
        }
        var values = new int[4];
        for (int i = 0; i < fields.Length; i++)
        {
            var field = args.Get(fields[i]);
            if (field.ValueKind != JsonValueKind.Number || !field.TryGetInt32(out int value) ||
                value < (i < 2 ? -CoordinateLimit : 1) || value > CoordinateLimit)
                throw Refusal.Invalid();
            values[i] = value;
        }
        return new Rect(values[0], values[1], values[0] + values[2], values[1] + values[3]);
    }

    internal static void Apply(Target target, string action, Rect? bounds)
    {
        nint hwnd = target.Hwnd;
        bool accepted = action switch
        {
            "minimize" => Win32.IsIconic(hwnd) || Win32.ShowWindowAsync(hwnd, 6), // SW_MINIMIZE
            "maximize" => IsZoomed(hwnd) || Win32.ShowWindowAsync(hwnd, 3), // SW_MAXIMIZE
            "restore" => (!Win32.IsIconic(hwnd) && !IsZoomed(hwnd)) || Win32.ShowWindowAsync(hwnd, 9), // SW_RESTORE
            "set-bounds" when bounds is { } rect && !Win32.IsIconic(hwnd) && !IsZoomed(hwnd) &&
                MonitorFromRect(in rect, 0) != 0 =>
                SetWindowPos(hwnd, 0, rect.Left, rect.Top, rect.Width, rect.Height, 0x4014), // ASYNCWINDOWPOS | NOACTIVATE | NOZORDER
            "close" => PostMessage(hwnd, 0x0010, 0, 0), // WM_CLOSE, which preserves the application's save prompt
            _ => false,
        };
        if (!accepted)
            throw new Refusal("window-operation-failed", "Windows did not accept the requested window operation. Check the window and display, then try again.");
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MonitorInfo
    {
        internal int Size;
        internal Rect Bounds;
        internal Rect Work;
        internal uint Flags;
    }

    private delegate bool MonitorCallback(nint monitor, nint dc, nint rect, nint data);

    [DllImport("user32")] private static extern bool EnumDisplayMonitors(nint dc, nint clip, MonitorCallback callback, nint data);
    [DllImport("user32", EntryPoint = "GetMonitorInfoW")] private static extern bool GetMonitorInfo(nint monitor, ref MonitorInfo info);
    [DllImport("shcore")] private static extern int GetDpiForMonitor(nint monitor, int type, out uint dpiX, out uint dpiY);
    [DllImport("user32")] private static extern nint MonitorFromRect(in Rect bounds, uint flags);
    [DllImport("user32")] private static extern bool IsZoomed(nint hwnd);
    [DllImport("user32")] private static extern bool SetWindowPos(nint hwnd, nint after, int x, int y, int width, int height, uint flags);
    [DllImport("user32", EntryPoint = "PostMessageW")] private static extern bool PostMessage(nint hwnd, uint message, nuint wparam, nint lparam);
}
