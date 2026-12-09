using System.Collections.Concurrent;
using System.Runtime.InteropServices;

namespace Oaos.WindowsMcp;

internal sealed class WindowEvents : IDisposable
{
    private const uint Quit = 0x0012, OverlayMessage = 0x8001, Timer = 0x0113;
    private const uint LayeredToolWindow = 0x08080088;
    private const uint NoActivate = 0x0010, NoOwnerZOrder = 0x0200, Show = 0x0040;
    private const string ClassName = "OaosWindowsMcpOverlay";
    private readonly ConcurrentQueue<(Target? Target, TaskCompletionSource<bool>? Shown)> requests = new();
    private readonly AutoResetEvent readyUi = new(false), readyHooks = new(false);
    private readonly Thread ui, hooks;
    private readonly Action<string, string?> emit;
    private readonly Action<nint> invalidate;
    private readonly WndProc wndProc;
    private readonly HookProc keyboard, mouse;
    private readonly WinEvent winEvent;
    private readonly nint[] frame = new nint[4];
    private volatile Target? active;
    private string? pauseReason;
    private int reviewPending;
    private volatile bool locked;
    private volatile bool disconnected;
    private readonly bool standalone;
    private readonly uint parentPid;
    private readonly IReadOnlySet<uint> clientPids;
    private long foregroundChanges;
    private uint uiThreadId, hookThreadId;
    private nint pill, listener;
    private volatile bool canShow, hooksInstalled;
    private long lastRealInput = -500;
    private Point? lastRealMouse;
    private readonly BlockingCollection<(string Type, string? Value)> outgoing = new(64);
    private readonly Thread writer;

    internal delegate nint WndProc(nint hwnd, uint message, nuint wparam, nint lparam);
    private delegate nint HookProc(int code, nuint wparam, nint lparam);
    internal delegate void WinEvent(nint hook, uint type, nint hwnd, int objectId, int childId, uint thread, uint time);

    internal WindowEvents(Action<string, string?> emit, Action<nint> invalidate, int parentPid,
        bool standalone = false, IReadOnlySet<uint>? clientPids = null)
    {
        this.emit = emit;
        this.parentPid = (uint)parentPid;
        this.standalone = standalone;
        this.clientPids = clientPids ?? new HashSet<uint>();
        this.invalidate = invalidate;
        wndProc = ProcessWindowMessage;
        keyboard = KeyboardInput;
        mouse = MouseInput;
        winEvent = HandleWinEvent;
        writer = new Thread(WriteEvents) { IsBackground = true, Name = "Windows MCP events" };
        ui = new Thread(UiLoop) { IsBackground = true, Name = "Windows MCP overlay" };
        hooks = new Thread(HookLoop) { IsBackground = true, Name = "Windows MCP input hooks" };
        writer.Start();
        ui.Start();
        hooks.Start();
    }

    internal void SetOverlay(Target? target)
    {
        if (target is not null)
        {
            if (standalone) RequireInput();
            else if (Volatile.Read(ref pauseReason) is not null) throw Refusal.Unavailable();
        }
        if (!canShow || !hooksInstalled)
            throw new Refusal("overlay-unavailable", "Windows could not show the control indicator. Start a session from the interactive desktop.");
        TaskCompletionSource<bool>? shown = standalone && target is not null ? new() : null;
        requests.Enqueue((target, shown));
        if (!PostThreadMessage(uiThreadId, OverlayMessage, 0, 0) ||
            (shown is not null && (!shown.Task.Wait(1500) || !shown.Task.Result)))
        {
            shown?.TrySetResult(false);
            if (standalone && Volatile.Read(ref pauseReason) is not null) RequireInput();
            throw new Refusal("overlay-unavailable", "Windows could not show the control indicator. Start a session from the interactive desktop.");
        }
    }

    internal static void EnsureMessageQueue() => PeekMessage(out _, 0, 0, 0, 0);

    internal long ForegroundChanges => Interlocked.Read(ref foregroundChanges);
    internal nint ClipboardOwner => listener;

    internal void SetReviewPending(bool pending) => Volatile.Write(ref reviewPending, pending ? 1 : 0);

    internal void RequireInput()
    {
        RequireConnected();
        bool paused = Volatile.Read(ref pauseReason) is not null;
        bool interactive = Win32.IsDefaultInputDesktop();
        if (standalone && (paused || locked || !interactive)) throw InputPaused();
        if (!canShow || !hooksInstalled || paused || Volatile.Read(ref reviewPending) != 0 || !interactive)
            throw new Refusal("not-allowed", "Desktop control is paused. Unlock Windows and start a new desktop control session.");
    }

    internal void ResumeStandalone()
    {
        if (!standalone) return;
        RequireConnected();
        string? reason = Volatile.Read(ref pauseReason);
        if (locked || !Win32.IsDefaultInputDesktop()) throw InputPaused();
        Interlocked.CompareExchange(ref pauseReason, null, reason);
        RequireInput();
    }

    private Refusal InputPaused() => new("input-paused",
        $"Desktop input is paused ({Volatile.Read(ref pauseReason) ?? "session-locked"}). " +
        "Unlock Windows if needed and confirm with the user before calling desktop_focus to resume.");

    internal static Refusal Disconnected() => new("session-disconnected",
        "The Windows session is disconnected. Reconnect to Windows before starting desktop control again.");

    internal void RequireConnected()
    {
        if (disconnected || IsDisconnected()) throw Disconnected();
    }

    internal static bool IsDisconnected()
    {
        const int connectState = 8; // WTSConnectState
        if (!WTSQuerySessionInformation(0, -1, connectState, out nint buffer, out int bytes)) return false;
        try { return buffer != 0 && bytes >= sizeof(int) && Marshal.ReadInt32(buffer) == 4; } // WTSDisconnected
        finally { if (buffer != 0) WTSFreeMemory(buffer); }
    }

    private void UiLoop()
    {
        uiThreadId = GetCurrentThreadId();
        PeekMessage(out _, 0, 0, 0, 0);
        nint instance = GetModuleHandle(null);
        nint destroy = 0, foreground = 0;
        bool registered = false;
        try
        {
            var wc = new WindowClass
            {
                Size = (uint)Marshal.SizeOf<WindowClass>(), Callback = Marshal.GetFunctionPointerForDelegate(wndProc),
                Instance = instance, Name = ClassName, Cursor = LoadCursor(0, 32512)
            };
            if (RegisterClassEx(in wc) == 0) return;
            listener = CreateWindowEx(0, ClassName, "", 0x80000000, 0, 0, 0, 0, 0, 0, instance, 0);
            if (listener == 0) return;
            registered = WTSRegisterSessionNotification(listener, 0);
            destroy = SetWinEventHook(0x8001, 0x8001, 0, winEvent, 0, 0, 2);
            foreground = SetWinEventHook(3, 3, 0, winEvent, 0, 0, 0);
            for (int i = 0; i < frame.Length; i++)
                frame[i] = CreateWindowEx(LayeredToolWindow | 0x20, ClassName, "", 0x80000000,
                    0, 0, 0, 0, 0, 0, instance, 0);
            pill = CreateWindowEx(LayeredToolWindow, ClassName, "", 0x80000000, 0, 0, 0, 0, 0, 0, instance, 0);
            var windows = frame.Append(pill).ToArray();
            canShow = registered && destroy != 0 && foreground != 0 && windows.All(hwnd => hwnd != 0 &&
                SetLayeredWindowAttributes(hwnd, 0, 255, 2)) && SetTimer(listener, 1, 50, 0) != 0;
            readyUi.Set();
            while (GetMessage(out var message, 0, 0, 0) > 0)
            {
                if (message.Id == OverlayMessage)
                {
                    if (standalone && requests.IsEmpty) Draw();
                    while (requests.TryDequeue(out var request))
                    {
                        if (request.Shown?.Task.IsCompleted == true) continue;
                        active = request.Target;
                        bool visible = Draw();
                        if (request.Shown is { } shown)
                        {
                            if (visible && active == request.Target && Volatile.Read(ref pauseReason) is null &&
                                shown.TrySetResult(true)) continue;
                            active = null;
                            Draw();
                            shown.TrySetResult(false);
                        }
                    }
                }
                else DispatchMessage(in message);
            }
        }
        finally
        {
            canShow = false;
            readyUi.Set();
            if (registered) WTSUnRegisterSessionNotification(listener);
            if (destroy != 0) UnhookWinEvent(destroy);
            if (foreground != 0) UnhookWinEvent(foreground);
            foreach (nint hwnd in frame.Append(pill).Append(listener))
                if (hwnd != 0) DestroyWindow(hwnd);
        }
    }

    private void HookLoop()
    {
        hookThreadId = GetCurrentThreadId();
        PeekMessage(out _, 0, 0, 0, 0);
        nint module = GetModuleHandle(null);
        nint keyHook = SetWindowsHookEx(13, keyboard, module, 0);
        nint mouseHook = SetWindowsHookEx(14, mouse, module, 0);
        try
        {
            hooksInstalled = keyHook != 0 && mouseHook != 0;
            readyHooks.Set();
            while (GetMessage(out var message, 0, 0, 0) > 0) DispatchMessage(in message);
        }
        finally
        {
            hooksInstalled = false;
            if (keyHook != 0) UnhookWindowsHookEx(keyHook);
            if (mouseHook != 0) UnhookWindowsHookEx(mouseHook);
        }
    }

    private nint KeyboardInput(int code, nuint message, nint data)
    {
        if (code >= 0 && (Marshal.ReadInt32(data, 8) & 0x10) == 0) RealInput("keyboard");
        return CallNextHookEx(0, code, message, data);
    }

    private nint MouseInput(int code, nuint message, nint data)
    {
        if (code >= 0 && (Marshal.ReadInt32(data, 12) & 1) == 0)
        {
            var point = new Point(Marshal.ReadInt32(data), Marshal.ReadInt32(data, 4));
            if (standalone && message is (0x0201 or 0x0202) && active is not null &&
                Win32.GetWindowRect(pill, out var pillBounds) && pillBounds.Contains(point) && point.X >= pillBounds.Right - 76)
                return CallNextHookEx(0, code, message, data);
            if (message != 0x0200 || lastRealMouse is not { } last ||
                (long)(point.X - last.X) * (point.X - last.X) + (long)(point.Y - last.Y) * (point.Y - last.Y) >= 9)
            {
                lastRealMouse = point;
                RealInput("mouse");
            }
        }
        return CallNextHookEx(0, code, message, data);
    }

    private void RealInput(string device)
    {
        if (Volatile.Read(ref reviewPending) != 0) return;
        Win32.GetWindowThreadProcessId(Win32.GetForegroundWindow(), out uint foregroundPid);
        // Maintainer decision: ignore input while an ancestor MCP client has focus so approval prompts do not pause control.
        if ((parentPid != 0 && foregroundPid == parentPid) ||
            (standalone && (foregroundPid == (uint)Environment.ProcessId || clientPids.Contains(foregroundPid)))) return;
        if (active is not null)
        {
            if (Interlocked.CompareExchange(ref pauseReason, "real-input", null) is null)
            {
                if (standalone)
                {
                    active = null;
                    PostThreadMessage(uiThreadId, OverlayMessage, 0, 0);
                }
                QueueEvent("real-input", device);
            }
            return;
        }
        if (standalone) return;
        long now = Environment.TickCount64;
        if (now - lastRealInput < 500) return;
        lastRealInput = now;
        QueueEvent("real-input", device);
    }

    private void HandleWinEvent(nint hook, uint type, nint hwnd, int objectId, int childId, uint thread, uint time)
    {
        if (type == 3)
        {
            Interlocked.Increment(ref foregroundChanges);
            return;
        }
        if (hwnd == 0 || objectId != 0 || childId != 0) return;
        invalidate(hwnd);
        if (active is { } target && target.Hwnd == hwnd) End("target-closed", target.Id);
    }

    private void End(string type, string? value = null)
    {
        Volatile.Write(ref pauseReason, type);
        active = null;
        Draw();
        QueueEvent(type, value);
    }

    private void QueueEvent(string type, string? value)
    {
        // The native callback threads never wait on a pipe that the parent may have stopped reading.
        outgoing.TryAdd((type, value));
    }

    private void WriteEvents()
    {
        try
        {
            foreach (var (type, value) in outgoing.GetConsumingEnumerable()) emit(type, value);
        }
        catch (IOException) { }
    }

    private bool Draw()
    {
        if (standalone && Volatile.Read(ref pauseReason) is not null) active = null;
        var target = active;
        if (target is not null && (!Win32.IsWindow(target.Hwnd) ||
            Win32.GetWindowThreadProcessId(target.Hwnd, out uint pid) == 0 || pid != target.Pid))
        {
            invalidate(target.Hwnd);
            End("target-closed", target.Id);
            return false;
        }
        if (target is null || !Win32.IsWindowVisible(target.Hwnd))
        {
            foreach (nint hwnd in frame.Append(pill)) if (hwnd != 0) ShowWindow(hwnd, 0);
            return false;
        }

        bool frameReady;
        if (Win32.IsIconic(target.Hwnd) || !Win32.GetWindowRect(target.Hwnd, out var rect) || !rect.Visible)
        {
            foreach (nint hwnd in frame) if (hwnd != 0) ShowWindow(hwnd, 0);
            if (!standalone)
            {
                if (pill != 0) ShowWindow(pill, 0);
                return false;
            }
            // Keep Stop visible while desktop_focus restores a minimized target.
            frameReady = true;
        }
        else
        {
            if (Win32.GetVisibleFrame(target.Hwnd, 9, out var visible, Marshal.SizeOf<Rect>()) == 0 && visible.Visible)
                rect = visible;
            const int border = 3;
            frameReady = Position(frame[0], rect.Left - border, rect.Top - border, rect.Width + border * 2, border) &
                Position(frame[1], rect.Left - border, rect.Bottom, rect.Width + border * 2, border) &
                Position(frame[2], rect.Left - border, rect.Top, border, rect.Height) &
                Position(frame[3], rect.Right, rect.Top, border, rect.Height);
        }
        var monitor = new MonitorInfo { Size = (uint)Marshal.SizeOf<MonitorInfo>() };
        if (!GetMonitorInfo(MonitorFromWindow(target.Hwnd, 2), ref monitor)) return false;
        int width = Math.Min(400, monitor.Work.Width);
        bool stopReady = Position(pill, monitor.Work.Left + (monitor.Work.Width - width) / 2, monitor.Work.Top + 8, width, 36);
        InvalidateRect(pill, 0, false);
        return frameReady && stopReady;
    }

    private static bool Position(nint hwnd, int x, int y, int width, int height) =>
        SetWindowPos(hwnd, -1, x, y, width, height, NoActivate | NoOwnerZOrder | Show);

    private nint ProcessWindowMessage(nint hwnd, uint message, nuint wparam, nint lparam)
    {
        switch (message)
        {
            case Timer:
                Draw();
                return 0;
            case 0x02b1 when wparam == 7: // WTS_SESSION_LOCK
                locked = true;
                End("session-locked");
                return 0;
            case 0x02b1 when wparam == 8: // WTS_SESSION_UNLOCK
                locked = false;
                return 0;
            case 0x02b1 when wparam is 2 or 4: // WTS_CONSOLE_DISCONNECT / WTS_REMOTE_DISCONNECT
                disconnected = true;
                End("session-disconnected");
                return 0;
            case 0x02b1 when wparam is 1 or 3: // WTS_CONSOLE_CONNECT / WTS_REMOTE_CONNECT
                disconnected = false;
                return 0;
            case 0x0021: // WM_MOUSEACTIVATE
                return 3;
            case 0x0084 when hwnd != pill: // WM_NCHITTEST
                return -1;
            case 0x0201 when hwnd == pill:
                if (GetClientRect(hwnd, out Rect bounds) && (short)(lparam & 0xffff) >= bounds.Right - 76)
                    End("overlay-stop");
                return 0;
            case 0x000f:
                Paint(hwnd);
                return 0;
            default:
                return DefWindowProc(hwnd, message, wparam, lparam);
        }
    }

    private void Paint(nint hwnd)
    {
        nint dc = BeginPaint(hwnd, out var paint);
        try
        {
            if (dc == 0 || !GetClientRect(hwnd, out Rect rect)) return;
            Fill(dc, rect, hwnd == pill ? 0x25221fu : 0x44abffu);
            if (hwnd != pill || active is not { } target) return;
            SetBkMode(dc, 1);
            SetTextColor(dc, 0xffffff);
            SelectObject(dc, GetStockObject(17));
            var label = new Rect(12, 0, rect.Right - 82, rect.Bottom);
            DrawText(dc, "Windows MCP is controlling " + Path.GetFileNameWithoutExtension(target.Image), -1,
                ref label, 0x8824);
            var button = new Rect(rect.Right - 76, 4, rect.Right - 5, rect.Bottom - 4);
            Fill(dc, button, 0x504539);
            DrawText(dc, "Stop", -1, ref button, 0x0825);
        }
        finally { EndPaint(hwnd, in paint); }
    }

    private static void Fill(nint dc, Rect rect, uint color)
    {
        nint brush = CreateSolidBrush(color);
        if (brush == 0) return;
        FillRect(dc, in rect, brush);
        DeleteObject(brush);
    }

    internal void WaitUntilStarted()
    {
        readyUi.WaitOne(1500);
        readyHooks.WaitOne(1500);
    }

    public void Dispose()
    {
        if (uiThreadId != 0) PostThreadMessage(uiThreadId, Quit, 0, 0);
        if (hookThreadId != 0) PostThreadMessage(hookThreadId, Quit, 0, 0);
        ui.Join(500);
        hooks.Join(500);
        outgoing.CompleteAdding();
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct WindowClass
    {
        internal uint Size, Style;
        internal nint Callback;
        internal int ClsExtra, WndExtra;
        internal nint Instance, Icon, Cursor, Background;
        internal string? Menu, Name;
        internal nint SmallIcon;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Message
    {
        internal nint Hwnd;
        internal uint Id;
        internal nuint WParam;
        internal nint LParam;
        internal uint Time;
        internal Point Point;
        internal uint Private;
    }

    [StructLayout(LayoutKind.Sequential)]
    private unsafe struct PaintData
    {
        internal nint Dc;
        internal int Erase;
        internal Rect Rect;
        internal int Restore, IncUpdate;
        internal fixed byte Reserved[32];
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MonitorInfo
    {
        internal uint Size;
        internal Rect Monitor, Work;
        internal uint Flags;
    }

    [DllImport("kernel32")] private static extern uint GetCurrentThreadId();
    [DllImport("kernel32", CharSet = CharSet.Unicode)] private static extern nint GetModuleHandle(string? name);
    [DllImport("user32", CharSet = CharSet.Unicode)] private static extern ushort RegisterClassEx(in WindowClass cls);
    [DllImport("user32", CharSet = CharSet.Unicode)] private static extern nint CreateWindowEx(uint ex, string cls, string name, uint style, int x, int y, int width, int height, nint parent, nint menu, nint instance, nint param);
    [DllImport("user32")] private static extern bool DestroyWindow(nint hwnd);
    [DllImport("user32", CharSet = CharSet.Unicode)] private static extern nint DefWindowProc(nint hwnd, uint message, nuint wparam, nint lparam);
    [DllImport("user32", CharSet = CharSet.Unicode)] private static extern bool PeekMessage(out Message message, nint hwnd, uint min, uint max, uint flags);
    [DllImport("user32", CharSet = CharSet.Unicode)] private static extern int GetMessage(out Message message, nint hwnd, uint min, uint max);
    [DllImport("user32", CharSet = CharSet.Unicode)] private static extern nint DispatchMessage(in Message message);
    [DllImport("user32", CharSet = CharSet.Unicode)] private static extern bool PostThreadMessage(uint thread, uint message, nuint wparam, nint lparam);
    [DllImport("user32", CharSet = CharSet.Unicode)] private static extern nint SetWindowsHookEx(int type, HookProc callback, nint module, uint thread);
    [DllImport("user32")] private static extern bool UnhookWindowsHookEx(nint hook);
    [DllImport("user32")] private static extern nint CallNextHookEx(nint hook, int code, nuint wparam, nint lparam);
    [DllImport("user32")] internal static extern nint SetWinEventHook(uint min, uint max, nint module, WinEvent callback, uint process, uint thread, uint flags);
    [DllImport("user32")] internal static extern bool UnhookWinEvent(nint hook);
    [DllImport("wtsapi32")] private static extern bool WTSRegisterSessionNotification(nint hwnd, uint flags);
    [DllImport("wtsapi32")] private static extern bool WTSUnRegisterSessionNotification(nint hwnd);
    [DllImport("wtsapi32", EntryPoint = "WTSQuerySessionInformationW")]
    private static extern bool WTSQuerySessionInformation(nint server, int session, int information, out nint buffer, out int bytes);
    [DllImport("wtsapi32")] private static extern void WTSFreeMemory(nint memory);
    [DllImport("user32")] private static extern nuint SetTimer(nint hwnd, nuint id, uint milliseconds, nint callback);
    [DllImport("user32")] private static extern bool SetLayeredWindowAttributes(nint hwnd, uint key, byte alpha, uint flags);
    [DllImport("user32")] private static extern bool ShowWindow(nint hwnd, int command);
    [DllImport("user32")] private static extern bool SetWindowPos(nint hwnd, nint after, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32")] private static extern nint MonitorFromWindow(nint hwnd, uint flags);
    [DllImport("user32", CharSet = CharSet.Unicode)] private static extern bool GetMonitorInfo(nint monitor, ref MonitorInfo info);
    [DllImport("user32", CharSet = CharSet.Unicode)] private static extern nint LoadCursor(nint instance, nint cursor);
    [DllImport("user32")] private static extern bool GetClientRect(nint hwnd, out Rect rect);
    [DllImport("user32")] private static extern bool InvalidateRect(nint hwnd, nint rect, bool erase);
    [DllImport("user32")] private static extern nint BeginPaint(nint hwnd, out PaintData paint);
    [DllImport("user32")] private static extern bool EndPaint(nint hwnd, in PaintData paint);
    [DllImport("user32")] private static extern int FillRect(nint dc, in Rect rect, nint brush);
    [DllImport("user32", CharSet = CharSet.Unicode)] private static extern int DrawText(nint dc, string text, int length, ref Rect rect, uint flags);
    [DllImport("gdi32")] private static extern nint CreateSolidBrush(uint color);
    [DllImport("gdi32")] private static extern bool DeleteObject(nint handle);
    [DllImport("gdi32")] private static extern nint GetStockObject(int type);
    [DllImport("gdi32")] private static extern nint SelectObject(nint dc, nint handle);
    [DllImport("gdi32")] private static extern int SetBkMode(nint dc, int mode);
    [DllImport("gdi32")] private static extern uint SetTextColor(nint dc, uint color);
}
