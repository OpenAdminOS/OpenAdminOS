using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.Marshalling;
using System.Text;
using System.Xml;

namespace Oaos.WindowsMcp;

[StructLayout(LayoutKind.Sequential)]
internal readonly record struct PropertyKey(Guid Format, uint Id);

[GeneratedComInterface, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe")]
internal partial interface IShellItem
{
    void BindToHandler(nint bind, in Guid handler, in Guid iid, out nint result);
    void UnusedGetParent();
    [PreserveSig] int GetDisplayName(uint kind, out nint name);
    void GetAttributes(uint mask, out uint attributes);
    void UnusedCompare();
}

[GeneratedComInterface, Guid("7e9fb0d3-919f-4307-ab2e-9b1860310c93")]
internal partial interface IShellItem2 : IShellItem
{
    void UnusedGetPropertyStore();
    void UnusedGetPropertyStoreWithCreateObject();
    void UnusedGetPropertyStoreForKeys();
    void UnusedGetPropertyDescriptionList();
    void UnusedUpdate();
    void UnusedGetProperty();
    void UnusedGetClsid();
    void UnusedGetFileTime();
    void UnusedGetInt32();
    [PreserveSig] int GetString(in PropertyKey key, out nint value);
}

[GeneratedComInterface, Guid("70629033-e363-4a28-a567-0db78006e6d7")]
internal partial interface IShellItems
{
    [PreserveSig] int Next(uint count, out nint item, out uint fetched);
}

[GeneratedComInterface(StringMarshalling = StringMarshalling.Utf16), Guid("2e941141-7f97-4756-ba1d-9decde894a3d")]
internal partial interface IActivationManager
{
    void ActivateApplication(string appId, string? arguments, uint options, out uint processId);
}

internal sealed class LaunchHistory
{
    private const int Limit = 64;
    private readonly Queue<(uint Pid, long Created)> identities = new(Limit);

    internal IReadOnlyCollection<(uint Pid, long Created)> Identities => identities;

    internal void Record(uint pid, long created)
    {
        if (identities.Count == Limit) identities.Dequeue();
        identities.Enqueue((pid, created));
    }
}

internal sealed class ShellApps(BlockList blocked, LaunchHistory launchHistory)
{
    private static readonly PropertyKey AppId = new(new Guid("9f4c2855-9f79-4b39-a8d0-e1d42de1d5f3"), 5);
    private static readonly PropertyKey LinkTarget = new(new Guid("b9b4b3fc-2b51-4a42-b5d8-324146afcf25"), 2);

    private static readonly PropertyKey LinkArguments = new(new Guid("436f2667-14e2-4feb-b30a-146c53b5b674"), 100);

    internal App[] List() => Entries().GroupBy(entry => entry.App.AppId, StringComparer.OrdinalIgnoreCase)
        .Where(group => group.All(entry => entry.Available))
        .Select(group => group.FirstOrDefault(entry => entry.App.ShortcutArguments == true, group.First()).App)
        .Take(Limits.AppCount).ToArray();

    internal (uint Pid, long Created)[] Launch(string appId, Action validate, string? expectedImage, bool liveCheck)
    {
        var entries = Entries().Where(entry => entry.App.AppId.Equals(appId, StringComparison.OrdinalIgnoreCase)).ToArray();
        if (entries.Length == 0)
            throw new Refusal("not-found", "List Start-menu apps and choose an app by its returned ID.");
        RequireNoArguments(entries.Select(entry => entry.App));
        if (entries.Any(entry => !entry.Available))
            throw new Refusal("blocked-app", "Choose an available app from the Start-menu list.");
        if (expectedImage is not null && entries.Any(entry => !expectedImage.Equals(entry.App.Image, StringComparison.OrdinalIgnoreCase)))
            throw new Refusal("app-changed", "The app changed after you confirmed. List Start-menu apps and ask Chat to try again.");
        var manager = Com.Create<IActivationManager>(new Guid("45ba127d-10a8-46ea-8ab7-56ea9078943c"), typeof(IActivationManager).GUID);
        validate();
        long beforeLaunch = DateTime.UtcNow.ToFileTimeUtc();
        uint pid;
        try { manager.ActivateApplication(entries[0].App.AppId, null, 0, out pid); }
        catch (COMException)
        {
            throw new Refusal("launch-failed", "Windows could not activate that app. Open it from Start, then list windows.");
        }

        if (pid != 0 && ReadProcessIdentity(pid) is { } identity)
            launchHistory.Record(identity.Pid, identity.Created);

        if (!liveCheck || !KeyRules.IsLiveCheckImage(entries[0].App.Image)) return [];

        // Packaged Notepad can start its window in a different process after activation returns.
        var timer = Stopwatch.StartNew();
        var launches = new HashSet<(uint Pid, long Created)>();
        if (ReadProcessIdentity(pid) is { } activated)
            launches.UnionWith(SelectLiveCheckLaunches([activated], beforeLaunch));
        while (true)
        {
            launches.UnionWith(SelectLiveCheckLaunches(RunningNotepadProcesses(), beforeLaunch));
            long remaining = 3000 - timer.ElapsedMilliseconds;
            if (remaining <= 0) return launches.ToArray();
            Thread.Sleep((int)Math.Min(100, remaining));
        }
    }

    internal static IEnumerable<(uint Pid, long Created)> SelectLiveCheckLaunches(
        IEnumerable<(uint Pid, string Image, long Created)> processes, long beforeLaunch) =>
        processes.Where(process => process.Created >= beforeLaunch && KeyRules.IsLiveCheckImage(process.Image))
            .Select(process => (process.Pid, process.Created));

    private static IEnumerable<(uint Pid, string Image, long Created)> RunningNotepadProcesses()
    {
        nint snapshot = Win32.CreateToolhelp32Snapshot(2, 0);
        if (snapshot == -1) yield break;
        try
        {
            var entry = new Win32.ProcessEntry { Size = (uint)Marshal.SizeOf<Win32.ProcessEntry>() };
            if (!Win32.Process32First(snapshot, ref entry)) yield break;
            do
            {
                if (KeyRules.IsLiveCheckImage(entry.Image) && ReadProcessIdentity(entry.Pid) is { } process)
                    yield return process;
            }
            while (Win32.Process32Next(snapshot, ref entry));
        }
        finally { Win32.CloseHandle(snapshot); }
    }

    internal static (uint Pid, string Image, long Created)? ReadProcessIdentity(uint pid)
    {
        nint process = Win32.OpenProcess(0x1000, false, pid);
        if (process == 0) return null;
        try
        {
            var path = new StringBuilder(32768);
            int length = path.Capacity;
            return Win32.QueryFullProcessImageName(process, 0, path, ref length) &&
                Win32.GetProcessTimes(process, out long created, out _, out _, out _)
                ? (pid, Path.GetFileName(path.ToString()), created) : null;
        }
        finally { Win32.CloseHandle(process); }
    }

    internal static void RequireNoArguments(IEnumerable<App> entries)
    {
        if (entries.Any(app => app.ShortcutArguments == true))
            throw new Refusal("shortcut-arguments", "This Start entry passes extra options. Start it yourself.");
    }

    private IEnumerable<(App App, bool Available)> Entries()
    {
        var iid = typeof(IShellItem).GUID;
        Marshal.ThrowExceptionForHR(SHCreateItemFromParsingName("shell:AppsFolder", 0, in iid, out nint folderPtr));
        var folder = Com.Wrap<IShellItem>(folderPtr) ?? throw Refusal.Unavailable();
        var handler = new Guid("94f60519-2850-4924-aa5a-d15e84868039");
        iid = typeof(IShellItems).GUID;
        folder.BindToHandler(0, in handler, in iid, out nint enumerator);
        var items = Com.Wrap<IShellItems>(enumerator) ?? throw Refusal.Unavailable();
        for (int count = 0; count < 2048; count++)
        {
            int status = items.Next(1, out nint pointer, out uint fetched);
            Marshal.ThrowExceptionForHR(status);
            if (fetched != 1) yield break;
            if (Com.Wrap<IShellItem>(pointer) is not IShellItem2 item) continue;
            string id = GetString(item, AppId);
            if (id.Length is 0 or > 512) continue;
            if (item.GetDisplayName(0, out nint display) < 0) continue;
            string name = Limits.Cap(Com.TakeString(display));
            string target = GetString(item, LinkTarget);
            string? image = id.Contains('!') ? PackageImage(id) : AllowedImage(target);
            bool hasArguments = GetString(item, LinkArguments).Length > 0;
            yield return (new App(id, name, image, hasArguments ? true : null), image is not null);
        }
    }

    private string? AllowedImage(string path) => Path.IsPathFullyQualified(path) && !path.StartsWith(@"\\") &&
        Path.GetExtension(path).Equals(".exe", StringComparison.OrdinalIgnoreCase) && !blocked.Image(Path.GetFileName(path)) ? Path.GetFileName(path) : null;

    private string? PackageImage(string id)
    {
        int separator = id.IndexOf('!');
        string family = id[..separator];
        string application = id[(separator + 1)..];
        uint count = 0, length = 0;
        // Apply the image policy to every installed version or architecture for this app ID.
        if (GetPackagesByPackageFamily(family, ref count, 0, ref length, 0) != 122 ||
            count is 0 or > 64 || length is 0 or > 32768) return null;
        nint names = Marshal.AllocHGlobal(checked((int)count * nint.Size));
        nint buffer = Marshal.AllocHGlobal(checked((int)length * 2));
        try
        {
            if (GetPackagesByPackageFamily(family, ref count, names, ref length, buffer) != 0 || count == 0) return null;
            string? image = null;
            for (int i = 0; i < count; i++)
            {
                string? fullName = Marshal.PtrToStringUni(Marshal.ReadIntPtr(names, i * nint.Size));
                if (fullName is null || ReadPackageImage(fullName, application) is not { } current ||
                    (image is not null && !image.Equals(current, StringComparison.OrdinalIgnoreCase))) return null;
                image = current;
            }
            return image;
        }
        finally
        {
            Marshal.FreeHGlobal(buffer);
            Marshal.FreeHGlobal(names);
        }
    }

    private string? ReadPackageImage(string package, string app)
    {
        uint length = 0;
        if (GetPackagePathByFullName(package, ref length, null) != 122 || length is 0 or > 32768) return null;
        var path = new StringBuilder((int)length);
        if (GetPackagePathByFullName(package, ref length, path) != 0) return null;
        try
        {
            using var reader = XmlReader.Create(Path.Combine(path.ToString(), "AppxManifest.xml"), new XmlReaderSettings
            {
                DtdProcessing = DtdProcessing.Prohibit,
                MaxCharactersInDocument = 2 * 1024 * 1024,
                XmlResolver = null
            });
            while (reader.Read())
            {
                if (reader.NodeType != XmlNodeType.Element || reader.LocalName != "Application" ||
                    !app.Equals(reader.GetAttribute("Id"), StringComparison.OrdinalIgnoreCase)) continue;
                string file = reader.GetAttribute("Executable") ?? "";
                return file.Length > 0 && !Path.IsPathRooted(file) ? AllowedImage(Path.Combine(path.ToString(), file)) : null;
            }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or XmlException) { }
        return null;
    }

    private static string GetString(IShellItem2 item, PropertyKey key) =>
        item.GetString(in key, out nint value) >= 0 ? Com.TakeString(value) : "";

    [DllImport("shell32", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int SHCreateItemFromParsingName(string path, nint bind, in Guid iid, out nint result);

    [DllImport("kernel32", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int GetPackagesByPackageFamily(string family, ref uint count, nint fullNames, ref uint bufferLength, nint buffer);

    [DllImport("kernel32", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int GetPackagePathByFullName(string package, ref uint length, StringBuilder? path);
}
