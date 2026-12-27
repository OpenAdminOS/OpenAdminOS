using System.Text.Json.Nodes;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

namespace Oaos.WindowsMcp;

internal sealed class BlockList(IEnumerable<string> additions)
{
    // IT can add entries and never remove them.
    private static readonly string[] BuiltIn =
    [
        "powershell.exe", "pwsh.exe", "powershell_ise.exe", "cmd.exe", "WindowsTerminal.exe",
        "wt.exe", "OpenConsole.exe", "conhost.exe", "wscript.exe", "cscript.exe", "mshta.exe",
        "regedit.exe", "gpedit.msc", "taskschd.msc", "services.msc", "compmgmt.msc", "mmc.exe",
        "CredentialUIBroker.exe", "SecHealthUI.exe", "LogonUI.exe", "LockApp.exe", "consent.exe",
        "OpenAdminOS.exe", "oaos-windows-mcp.exe", "msedge.exe", "chrome.exe", "firefox.exe",
        "brave.exe", "opera.exe", "vivaldi.exe", "iexplore.exe",
        "mintty.exe", "wsl.exe", "bash.exe", "python.exe", "pythonw.exe",
        "py.exe", "node.exe", "Code.exe", "Taskmgr.exe", "Microsoft.AAD.BrokerPlugin.exe",
        "rundll32.exe", "regsvr32.exe", "KeePass.exe", "KeePassXC.exe", "1Password.exe",
        "1Password-BrowserSupport.exe", "Bitwarden.exe", "Dashlane.exe", "DashlanePlugin.exe", "Keeper.exe",
        "KeeperPasswordManager.exe", "LastPass.exe", "LastPassForApplications.exe", "Enpass.exe", "NordPass.exe",
        "RoboForm.exe", "RoboForm2Go.exe", "ProtonPass.exe", "Proton-Pass.exe", "Proton Pass.exe",
        "SearchHost.exe", "StartMenuExperienceHost.exe", "ShellExperienceHost.exe"
    ];

    private readonly HashSet<string> images = new(BuiltIn.Concat(additions.Select(image => Path.GetFileName(image.Trim()))),
        StringComparer.OrdinalIgnoreCase);

    internal bool Image(string image) => images.Contains(image);

    internal static bool IsExplorer(string image) => image.Equals("explorer.exe", StringComparison.OrdinalIgnoreCase);
    internal static bool IsFolderWindow(string className) => className is "CabinetWClass" or "ExploreWClass";

    internal bool Window(string image, string className, string? location) =>
        Image(image) || className is "ConsoleWindowClass" or "CASCADIA_HOSTING_WINDOW_CLASS" ||
        (IsExplorer(image) && (className is "Shell_TrayWnd" or "Shell_SecondaryTrayWnd" or "Progman" or "WorkerW" or "#32770" ||
            (className == "CabinetWClass" && IsControlPanel(location))));

    internal static bool IsControlPanel(string? location) =>
        location is not null && (location.Equals("Control Panel", StringComparison.OrdinalIgnoreCase) ||
            location.Equals("shell:ControlPanelFolder", StringComparison.OrdinalIgnoreCase) ||
            location.Contains("26EE0668-A00A-44D7-9371-BEB064C98683", StringComparison.OrdinalIgnoreCase) ||
            location.Contains("21EC2020-3AEA-1069-A2DD-08002B30309D", StringComparison.OrdinalIgnoreCase) ||
            location.Contains("82A74AEB-AEB4-465C-A014-D097EE346D63", StringComparison.OrdinalIgnoreCase));
}

internal sealed record Target(string Id, nint Hwnd, uint Pid, string Image, long ProcessCreated);

internal sealed class WindowPolicy(BlockList blocked, int parentPid, LaunchHistory launchHistory,
    IReadOnlySet<uint>? blockedAncestors = null)
{
    private readonly IReadOnlySet<uint> ancestors = blockedAncestors ?? new HashSet<uint>();
    private readonly Dictionary<string, Target> targets = new(StringComparer.Ordinal);
    private readonly Dictionary<nint, Target> byHandle = new();
    private const int TargetLimit = 1024;
    private readonly int? integrity = ReadToken(Win32.GetCurrentProcess())?.Integrity;
    private readonly System.Collections.Concurrent.ConcurrentDictionary<nint, byte> watched = new();
    private readonly System.Collections.Concurrent.ConcurrentDictionary<nint, byte> destroyed = new();

    internal void TrackDestroyed(nint hwnd)
    {
        if (watched.ContainsKey(hwnd)) destroyed.TryAdd(hwnd, 0);
    }

    private void DrainDestroyed()
    {
        foreach (nint hwnd in destroyed.Keys)
        {
            destroyed.TryRemove(hwnd, out _);
            watched.TryRemove(hwnd, out _);
            if (byHandle.Remove(hwnd, out var old)) targets.Remove(old.Id);
        }
    }

    internal Window[] List()
    {
        // A callback invalidates IDs when Windows recycles a handle, even in the same process.
        DrainDestroyed();
        var result = new List<Window>();
        var processes = ParentMap();
        Win32.EnumWindows((hwnd, _) =>
        {
            if (Visible(hwnd) && Win32.GetWindowRect(hwnd, out var bounds))
            {
                var inspected = Inspect(hwnd, bounds, processes, includeAppName: true);
                result.Add(inspected.Window);
            }
            return result.Count < Limits.WindowCount;
        }, 0);
        return result.ToArray();
    }

    internal JsonArray ListProcesses()
    {
        var result = new JsonArray();
        foreach (var group in List().Where(window => window.Available && targets.ContainsKey(window.Id)).GroupBy(window => targets[window.Id].Pid))
        {
            var first = group.First();
            result.Add((JsonNode)new JsonObject
            {
                ["pid"] = group.Key, ["image"] = Path.GetFileName(first.ProcessImage), ["windowCount"] = group.Count(),
            });
        }
        return result;
    }

    internal Target Require(string id)
    {
        DrainDestroyed();
        if (!targets.TryGetValue(id, out var target) || !Visible(target.Hwnd) ||
            !Win32.GetWindowRect(target.Hwnd, out var bounds))
            throw new Refusal("not-found", "The window is gone. List windows and choose an available target.");
        var live = Inspect(target.Hwnd, bounds, ParentMap());
        if (live.Target.Id != target.Id) throw Refusal.Stale();
        if (live.Window.Elevated)
            throw new Refusal("elevated-window", "Choose a window that runs without administrator privileges.");
        if (!live.Window.Available)
            throw new Refusal("blocked-app", "Choose an available app from the window list.");
        return live.Target;
    }

    private (Window Window, Target Target) Inspect(nint hwnd, Rect bounds, Dictionary<uint, uint> processes, bool includeAppName = false)
    {
        Win32.GetWindowThreadProcessId(hwnd, out uint pid);
        var (image, elevated, created, path) = Process(pid);
        var title = new StringBuilder(257);
        Win32.GetWindowText(hwnd, title, title.Capacity);
        var className = new StringBuilder(128);
        Win32.GetClassName(hwnd, className, className.Capacity);
        string windowClass = className.ToString();
        bool explorer = BlockList.IsExplorer(image);
        string? location = explorer && windowClass == "CabinetWClass" ? ExplorerView.ReadLocation(hwnd) : null;
        bool available = !elevated && image.Length > 0 && !blocked.Window(image, windowClass, location) &&
            !IsBlockedByAncestry(pid, processes, static pid => ShellApps.ReadProcessIdentity(pid)?.Created,
                (uint)Environment.ProcessId, (uint)parentPid, launchHistory.Identities, ancestors);

        if (!byHandle.TryGetValue(hwnd, out var target) || target.Pid != pid || target.Image != image || target.ProcessCreated != created)
        {
            if (target is not null) targets.Remove(target.Id);
            if (targets.Count >= TargetLimit)
            {
                var oldest = targets.Values.First();
                targets.Remove(oldest.Id);
                byHandle.Remove(oldest.Hwnd);
                watched.TryRemove(oldest.Hwnd, out _);
            }
            target = new Target(Guid.NewGuid().ToString("N"), hwnd, pid, image, created);
            targets[target.Id] = target;
            byHandle[hwnd] = target;
            watched.TryAdd(hwnd, 0);
        }
        return (Describe(target.Id, title.ToString(), image, elevated, bounds, available) with
        { AppName = available && includeAppName ? DisplayName(image, path, windowClass) : null }, target);
    }

    internal static Window Describe(string id, string title, string image, bool elevated, Rect bounds, bool available) =>
        new(id, available ? Limits.Cap(title) : "Not available", image, elevated, bounds, available);

    internal static bool Visible(nint hwnd) => Win32.IsWindowVisible(hwnd) &&
        (Win32.DwmGetWindowAttribute(hwnd, 14, out int cloaked, sizeof(int)) != 0 || cloaked == 0);

    internal static string? DisplayName(string image, string path, string className)
    {
        if (BlockList.IsExplorer(image)) return BlockList.IsFolderWindow(className) ? "File Explorer" : "Windows Shell";
        if (path.Length == 0 || path.StartsWith(@"\\")) return null;
        try
        {
            var version = FileVersionInfo.GetVersionInfo(path);
            string? name = version.FileDescription;
            return string.IsNullOrWhiteSpace(name) ? null : Limits.Cap(name.Trim());
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or System.ComponentModel.Win32Exception)
        {
            return null;
        }
    }

    private (string Image, bool Elevated, long Created, string Path) Process(uint pid)
    {
        nint process = Win32.OpenProcess(0x1000, false, pid);
        if (process == 0) return ("", true, 0, "");
        try
        {
            var path = new StringBuilder(32768);
            int length = path.Capacity;
            string file = Win32.QueryFullProcessImageName(process, 0, path, ref length) ? path.ToString() : "";
            var token = ReadToken(process);
            bool haveIdentity = Win32.GetProcessTimes(process, out long created, out _, out _, out _);
            return (Path.GetFileName(file), !haveIdentity || integrity is null || token is null ||
                token.Value.Elevated || token.Value.Integrity > integrity, created, file);
        }
        finally { Win32.CloseHandle(process); }
    }

    private static unsafe (bool Elevated, int Integrity)? ReadToken(nint process)
    {
        if (!Win32.OpenProcessToken(process, 0x0008, out nint token)) return null;
        try
        {
            int elevated;
            if (!Win32.GetTokenInformation(token, 20, (nint)(&elevated), sizeof(int), out _)) return null;
            byte* label = stackalloc byte[256];
            if (!Win32.GetTokenInformation(token, 25, (nint)label, 256, out _)) return null;
            nint sid = *(nint*)label;
            if (sid == 0) return null;
            byte count = *(byte*)Win32.GetSidSubAuthorityCount(sid);
            if (count == 0) return null;
            return (elevated != 0, *(int*)Win32.GetSidSubAuthority(sid, (uint)count - 1));
        }
        finally { Win32.CloseHandle(token); }
    }

    internal static bool IsBlockedByAncestry(uint pid, IReadOnlyDictionary<uint, uint> processes,
        Func<uint, long?> creationTime, uint helperPid, uint parentPid,
        IReadOnlyCollection<(uint Pid, long Created)> launches,
        IReadOnlySet<uint>? blockedAncestors = null)
    {
        uint previous = 0;
        for (int step = 0; pid != 0 && step < 128; step++)
        {
            if (pid == helperPid)
                return previous == 0 || creationTime(previous) is not long created || !launches.Contains((previous, created));
            if ((parentPid != 0 && pid == parentPid) || blockedAncestors?.Contains(pid) == true) return true;
            previous = pid;
            if (!processes.TryGetValue(pid, out pid)) return false;
        }
        return pid != 0;
    }

    internal static HashSet<uint> StandaloneAncestors(uint startPid, IReadOnlyDictionary<uint, uint> processes,
        Func<uint, string>? readImage = null)
    {
        var result = new HashSet<uint>();
        uint current = startPid;
        for (int step = 0; step < 128 && processes.TryGetValue(current, out uint parent) && parent != 0; step++)
        {
            if (result.Contains(parent) || parent == startPid) break;
            string? image = readImage?.Invoke(parent);
            if (image is not null && BlockList.IsExplorer(image)) break;
            result.Add(parent);
            current = parent;
        }
        return result;
    }

    internal static HashSet<uint> CollectStandaloneAncestors()
    {
        try
        {
            return StandaloneAncestors((uint)Environment.ProcessId, ParentMap(), ReadImageName);
        }
        catch (Refusal)
        {
            return [];
        }
    }

    private static string ReadImageName(uint pid)
    {
        nint process = Win32.OpenProcess(0x1000, false, pid);
        if (process == 0) return "";
        try
        {
            var path = new StringBuilder(32768);
            int length = path.Capacity;
            return Win32.QueryFullProcessImageName(process, 0, path, ref length)
                ? Path.GetFileName(path.ToString()) : "";
        }
        finally { Win32.CloseHandle(process); }
    }

    private static Dictionary<uint, uint> ParentMap()
    {
        var result = new Dictionary<uint, uint>();
        nint snapshot = Win32.CreateToolhelp32Snapshot(2, 0);
        if (snapshot == -1) throw Refusal.Unavailable();
        try
        {
            var entry = new Win32.ProcessEntry { Size = (uint)Marshal.SizeOf<Win32.ProcessEntry>() };
            if (!Win32.Process32First(snapshot, ref entry)) throw Refusal.Unavailable();
            do { result[entry.Pid] = entry.ParentPid; }
            while (Win32.Process32Next(snapshot, ref entry));
        }
        finally { Win32.CloseHandle(snapshot); }
        return result;
    }

}
