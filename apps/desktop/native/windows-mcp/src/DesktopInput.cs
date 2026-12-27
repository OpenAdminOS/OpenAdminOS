using System.Runtime.InteropServices;

namespace Oaos.WindowsMcp;

internal static class DesktopInput
{
    private const uint KeyUp = 2;
    private const uint Unicode = 4;
    private const uint Extended = 1;

    internal static void Key(nint hwnd, string key)
    {
        if (!KeyRules.Keys.TryGetValue(key, out ushort code)) throw Refusal.Invalid();
        uint flags = code is >= 0x21 and <= 0x28 or 0x2e ? Extended : 0;
        var down = Keyboard(code, 0, flags);
        var up = Keyboard(code, 0, flags | KeyUp);
        if (key == "Shift+Tab") Send(hwnd, [Keyboard(0x10, 0, 0), down, up, Keyboard(0x10, 0, KeyUp)]);
        else Send(hwnd, [down, up]);
    }

    internal static void Shortcut(nint hwnd, string action)
    {
        ushort key = action switch { "find" => 0x46, "select-all" => 0x41, _ => throw Refusal.Invalid() };
        Send(hwnd, [Keyboard(0x11, 0, 0), Keyboard(key, 0, 0), Keyboard(key, 0, KeyUp), Keyboard(0x11, 0, KeyUp)]);
    }

    internal static void CloseLiveCheckWindow(Automation automation, nint hwnd) =>
        CloseLiveCheckWindow(() =>
        {
            var pattern = Automation.Pattern<IWindowPattern>(automation.Root(hwnd), 10009);
            if (pattern is null) return false;
            pattern.Close();
            return true;
        }, () => Send(hwnd, [Keyboard(0x12, 0, 0), Keyboard(0x73, 0, 0), Keyboard(0x73, 0, KeyUp), Keyboard(0x12, 0, KeyUp)]));

    internal static void CloseLiveCheckWindow(Func<bool> closeWithPattern, Action sendCloseKey)
    {
        try
        {
            if (closeWithPattern()) return;
        }
        catch (Exception)
        {
            // A failed pattern lookup or close falls back to the close key.
        }
        sendCloseKey();
    }

    internal static void Type(nint hwnd, string text)
    {
        var input = new Win32.Input[text.Length * 2];
        for (int index = 0; index < text.Length; index++)
        {
            input[index * 2] = Keyboard(0, text[index], Unicode);
            input[index * 2 + 1] = Keyboard(0, text[index], Unicode | KeyUp);
        }
        if (input.Length != 0) Send(hwnd, input);
    }

    internal static void Click(nint hwnd, Point point) => Send(hwnd, [Move(point), Mouse(2), Mouse(4)], point);

    internal static void Wheel(nint hwnd, Point point, string direction)
    {
        bool horizontal = direction is "left" or "right";
        int delta = direction is "up" or "right" ? 120 : -120;
        Send(hwnd, [Move(point), Mouse(horizontal ? 0x1000u : 0x0800u, delta)], point);
    }

    private static Win32.Input Move(Point point)
    {
        int x = Win32.GetSystemMetrics(76), y = Win32.GetSystemMetrics(77);
        int width = Win32.GetSystemMetrics(78), height = Win32.GetSystemMetrics(79);
        if (width <= 0 || height <= 0) throw Refusal.Stale();
        int absX = (int)(((long)(point.X - x) * 65536 + width - 1) / width);
        int absY = (int)(((long)(point.Y - y) * 65536 + height - 1) / height);
        return Mouse(0xc001, x: Math.Clamp(absX, 0, 65535), y: Math.Clamp(absY, 0, 65535));
    }

    private static Win32.Input Keyboard(ushort key, ushort scan, uint flags) =>
        new() { Type = 1, Data = new() { Key = new() { Key = key, Scan = scan, Flags = flags } } };

    private static Win32.Input Mouse(uint flags, int data = 0, int x = 0, int y = 0) =>
        new() { Data = new() { Mouse = new() { Flags = flags, Data = data, X = x, Y = y } } };

    private static void Send(nint hwnd, Win32.Input[] inputs, Point? pointer = null)
    {
        // A physically held modifier could convert an allowed key into a different shortcut.
        foreach (int modifier in new[] { 0x10, 0x11, 0x12, 0x5b, 0x5c, 0x01, 0x02, 0x04, 0x05, 0x06 })
            if (Win32.GetAsyncKeyState(modifier) < 0)
                throw new Refusal("not-allowed", "Release held keyboard keys and mouse buttons before trying again.");

        if (Win32.GetForegroundWindow() != hwnd ||
            (pointer is { } point && Win32.GetAncestor(Win32.WindowFromPoint(point), 2) != hwnd))
            throw Refusal.Stale();

        uint sent = Win32.SendInput((uint)inputs.Length, inputs, Marshal.SizeOf<Win32.Input>());
        if (sent != inputs.Length)
            throw new Refusal("input-failed", "Windows did not deliver all input. Check the target window before trying again.");
    }
}

internal static class DesktopInputPolicy
{
    internal static bool IsStateful(string role) =>
        role is "radio-button" or "slider" or "combobox" or "spinner" or "spin-button" or "tab" or "tab-item";

    internal static void RequireKeyConfirmation(string key, string role, bool confirmed)
    {
        if (!confirmed && IsStateful(role) && key is ("Left" or "Right" or "Up" or "Down" or "Home" or "End" or "PageUp" or "PageDown"))
            throw new Refusal("confirmation-required", "Ask Chat to prepare a confirmation for this key, or press it yourself.");
    }

    internal static void RequireWheelAllowed(string role)
    {
        if (IsStateful(role)) throw new Refusal("not-allowed", "Scroll this control yourself, or choose a scrollable container.");
    }

    internal static void RequireCaptureSafe(bool secure, bool truncated)
    {
        if (secure) throw new Refusal("secure-capture", "The window contains a secure field. Close it before asking Chat for a capture.");
        if (truncated) throw new Refusal("capture-truncated", "The window snapshot is incomplete. Close extra panels or choose a smaller window, then try again.");
    }
}
