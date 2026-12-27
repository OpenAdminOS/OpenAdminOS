using System.Runtime.InteropServices;
using System.Text;

namespace Oaos.WindowsMcp;

internal static class Win32
{
    internal delegate bool EnumWindow(nint hwnd, nint state);

    [DllImport("user32")] internal static extern bool EnumChildWindows(nint hwnd, EnumWindow callback, nint state);
    [DllImport("user32")] internal static extern bool EnumWindows(EnumWindow callback, nint state);
    [DllImport("user32")] internal static extern bool IsWindow(nint hwnd);
    [DllImport("user32")] internal static extern bool IsWindowVisible(nint hwnd);
    [DllImport("user32")] internal static extern bool IsIconic(nint hwnd);
    [DllImport("user32")] internal static extern uint GetWindowThreadProcessId(nint hwnd, out uint pid);
    [DllImport("user32", CharSet = CharSet.Unicode)] internal static extern int GetWindowText(nint hwnd, StringBuilder text, int length);
    [DllImport("user32", CharSet = CharSet.Unicode)] internal static extern int GetClassName(nint hwnd, StringBuilder text, int length);
    [DllImport("user32", CharSet = CharSet.Unicode)] internal static extern int GetWindowLong(nint hwnd, int index);
    [DllImport("user32")] internal static extern bool GetWindowRect(nint hwnd, out Rect rect);
    [DllImport("user32")] internal static extern nint GetForegroundWindow();
    [DllImport("user32")] internal static extern bool SetForegroundWindow(nint hwnd);
    [DllImport("user32")] internal static extern bool AttachThreadInput(uint thread, uint attachedThread, bool attach);
    [DllImport("kernel32")] internal static extern uint GetCurrentThreadId();
    [DllImport("user32")] internal static extern bool ShowWindowAsync(nint hwnd, int command);
    [DllImport("user32")] internal static extern nint WindowFromPoint(Point point);
    [DllImport("user32")] internal static extern nint GetAncestor(nint hwnd, uint flags);
    [DllImport("user32")] internal static extern short GetAsyncKeyState(int key);
    [DllImport("user32")] internal static extern uint SendInput(uint count, [In] Input[] inputs, int size);
    [DllImport("user32")] internal static extern int GetSystemMetrics(int index);
    [DllImport("user32")] internal static extern nint OpenInputDesktop(uint flags, bool inherit, uint access);
    [DllImport("user32")] internal static extern bool CloseDesktop(nint desktop);
    [DllImport("user32", CharSet = CharSet.Unicode)] internal static extern bool GetUserObjectInformation(nint handle, int index, StringBuilder value, uint length, out uint needed);
    [DllImport("dwmapi")] internal static extern int DwmGetWindowAttribute(nint hwnd, int attribute, out int value, int size);
    [DllImport("kernel32")] internal static extern nint OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32")] internal static extern bool CloseHandle(nint handle);
    [DllImport("kernel32")] internal static extern nint GetCurrentProcess();
    [DllImport("kernel32")] internal static extern bool GetProcessTimes(nint process, out long created, out long exited, out long kernel, out long user);
    [DllImport("dwmapi", EntryPoint = "DwmGetWindowAttribute")]
    internal static extern int GetVisibleFrame(nint hwnd, int attribute, out Rect bounds, int size);
    [DllImport("kernel32", CharSet = CharSet.Unicode)] internal static extern bool QueryFullProcessImageName(nint process, uint flags, StringBuilder name, ref int length);
    [DllImport("kernel32")] internal static extern nint CreateToolhelp32Snapshot(uint flags, uint pid);
    [DllImport("kernel32", CharSet = CharSet.Unicode)] internal static extern bool Process32First(nint snapshot, ref ProcessEntry entry);
    [DllImport("kernel32", CharSet = CharSet.Unicode)] internal static extern bool Process32Next(nint snapshot, ref ProcessEntry entry);
    [DllImport("advapi32")] internal static extern bool OpenProcessToken(nint process, uint access, out nint token);
    [DllImport("advapi32")] internal static extern bool GetTokenInformation(nint token, int type, nint data, int length, out int needed);
    [DllImport("advapi32")] internal static extern nint GetSidSubAuthorityCount(nint sid);
    [DllImport("advapi32")] internal static extern nint GetSidSubAuthority(nint sid, uint index);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    internal struct ProcessEntry
    {
        internal uint Size, Usage, Pid;
        internal nuint DefaultHeap;
        internal uint Module, Threads, ParentPid;
        internal int BasePriority;
        internal uint Flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] internal string Image;
    }

    [StructLayout(LayoutKind.Sequential)]
    internal struct Input
    {
        internal uint Type;
        internal InputData Data;
    }

    [StructLayout(LayoutKind.Explicit)]
    internal struct InputData
    {
        [FieldOffset(0)] internal KeyInput Key;
        [FieldOffset(0)] internal MouseInput Mouse;
    }

    [StructLayout(LayoutKind.Sequential)]
    internal struct KeyInput
    {
        internal ushort Key, Scan;
        internal uint Flags, Time;
        internal nuint Extra;
    }

    [StructLayout(LayoutKind.Sequential)]
    internal struct MouseInput
    {
        internal int X, Y, Data;
        internal uint Flags, Time;
        internal nuint Extra;
    }

    internal static bool IsDefaultInputDesktop()
    {
        nint desktop = OpenInputDesktop(0, false, 1);
        if (desktop == 0) return false;
        try
        {
            var name = new StringBuilder(128);
            return GetUserObjectInformation(desktop, 2, name, 256, out _) &&
                string.Equals(name.ToString(), "Default", StringComparison.OrdinalIgnoreCase);
        }
        finally { CloseDesktop(desktop); }
    }

}
