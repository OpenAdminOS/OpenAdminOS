using System.Text.Json.Nodes;
using Oaos.WindowsMcp;

const string nonce = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
string hello = "{\"oaos\":\"hello\",\"nonce\":\"" + nonce + "\",\"blockedApps\":[],\"parentPid\":1}";
const string initialize = """{"jsonrpc":"2.0","id":1,"method":"initialize"}""";
const string initialized = """{"jsonrpc":"2.0","method":"notifications/initialized"}""";
const string list = """{"jsonrpc":"2.0","id":2,"method":"tools/list"}""";

var tests = new (string Name, Action Run)[]
{
    ("hello is required", () => Equal("hello-required", Error(Messages(initialize).Single()))),
    ("live check requires both opt-ins and the exact launch target and key", () =>
    {
        const string key = "Alt+F4";
        const string image = "notepad.exe";
        using var on = System.Text.Json.JsonDocument.Parse("true");
        using var wrongType = System.Text.Json.JsonDocument.Parse("1");
        True(KeyRules.AllowsLiveCheckClose(Hello.LiveCheckEnabled("1", on.RootElement), key, image, true));
        True(!KeyRules.AllowsLiveCheckClose(Hello.LiveCheckEnabled(null, on.RootElement), key, image, true));
        True(!KeyRules.AllowsLiveCheckClose(Hello.LiveCheckEnabled("1", default), key, image, true));
        True(!Hello.LiveCheckEnabled("1", wrongType.RootElement));
        True(!KeyRules.AllowsLiveCheckClose(true, key, "other-notepad.exe", true));
        True(!KeyRules.AllowsLiveCheckClose(true, key, image, false));
        True(!KeyRules.AllowsLiveCheckClose(true, "Control+Alt+F4", image, true));
        True(!KeyRules.Keys.ContainsKey(key));

        using var args = System.Text.Json.JsonDocument.Parse("""{"windowId":"window","key":"Alt+F4"}""");
        ExpectRefusal("invalid-arguments", () => ToolCatalog.Validate("desktop_key", args.RootElement));
        ToolCatalog.Validate("desktop_key", args.RootElement, liveCheck: true);
        using var extra = System.Text.Json.JsonDocument.Parse("""{"windowId":"window","key":"Control+Alt+F4"}""");
        ExpectRefusal("invalid-arguments", () => ToolCatalog.Validate("desktop_key", extra.RootElement, liveCheck: true));
    }),
    ("live check uses the window pattern when available", () =>
    {
        var calls = new List<string>();
        DesktopInput.CloseLiveCheckWindow(() =>
        {
            calls.Add("pattern");
            return true;
        }, () => calls.Add("key"));
        True(calls.SequenceEqual(["pattern"]));
    }),
    ("live check sends the close key when the window pattern is missing", () =>
    {
        var calls = new List<string>();
        DesktopInput.CloseLiveCheckWindow(() =>
        {
            calls.Add("pattern");
            return false;
        }, () => calls.Add("key"));
        True(calls.SequenceEqual(["pattern", "key"]));
    }),
    ("live check sends the close key when the window pattern throws", () =>
    {
        var calls = new List<string>();
        DesktopInput.CloseLiveCheckWindow(() =>
        {
            calls.Add("pattern");
            throw new InvalidOperationException();
        }, () => calls.Add("key"));
        True(calls.SequenceEqual(["pattern", "key"]));
    }),
    ("live check records both the new Notepad launcher and the new window process", () =>
    {
        var launches = ShellApps.SelectLiveCheckLaunches([(1u, "notepad.exe", 100L), (2u, "NOTEPAD.EXE", 180L)], 100);
        True(launches.SequenceEqual([(1u, 100L), (2u, 180L)]));
    }),
    ("live check excludes pre-existing Notepad and new processes with other images", () =>
    {
        var launches = ShellApps.SelectLiveCheckLaunches([(1u, "notepad.exe", 99L), (2u, "other.exe", 180L)], 100);
        True(!launches.Any());
    }),
    ("a recorded direct child of the helper is allowed", () =>
        Equal(false, BlockedByAncestry(3, _ => 100, [(3u, 100L)]))),
    ("a window under a recorded launcher is allowed", () =>
        Equal(false, BlockedByAncestry(4, pid => pid == 3 ? 100L : null, [(3u, 100L)]))),
    ("an unrecorded direct child of the helper is refused", () =>
        Equal(true, BlockedByAncestry(3, _ => 100, []))),
    ("a recorded launch below an unrecorded direct child is refused", () =>
        Equal(true, BlockedByAncestry(4, _ => 100, [(4u, 100L)]))),
    ("a reused launcher PID is refused", () =>
        Equal(true, BlockedByAncestry(4, _ => 101, [(3u, 100L)]))),
    ("a launcher with an unreadable creation time is refused", () =>
        Equal(true, BlockedByAncestry(4, _ => null, [(3u, 100L)]))),
    ("an OpenAdminOS descendant outside the helper is refused", () =>
        Equal(true, BlockedByAncestry(5, _ => 100, [(5u, 100L)]))),
    ("the helper itself is refused", () =>
        Equal(true, BlockedByAncestry(2, _ => 100, [(2u, 100L)]))),
    ("an unrelated process is allowed", () =>
        Equal(false, BlockedByAncestry(6, _ => null, []))),
    ("launch history drops the oldest entry at its limit", () =>
    {
        var history = new LaunchHistory();
        for (uint pid = 1; pid <= 65; pid++) history.Record(pid, 100);
        Equal(64, history.Identities.Count);
        True(history.Identities.SequenceEqual(Enumerable.Range(2, 64).Select(pid => ((uint)pid, 100L))));
    }),
    ("live check handshake logs and reports the mode only with both opt-ins", () =>
    {
        const string variable = "OAOS_LIVE_CHECK";
        var previous = Environment.GetEnvironmentVariable(variable);
        string optedIn = hello[..^1] + ",\"liveCheck\":true}";
        try
        {
            Environment.SetEnvironmentVariable(variable, null);
            True(Messages(optedIn, initialize).Single()["result"]?["_meta"] is null);
            Environment.SetEnvironmentVariable(variable, "1");
            True(Messages(hello, initialize).Single()["result"]?["_meta"] is null);
            var messages = Messages(optedIn, initialize);
            Equal("log", messages[0]["params"]?["type"]?.GetValue<string>());
            Equal("Live check mode is on. The close-window key is allowed for applications this helper launched.",
                messages[0]["params"]?["message"]?.GetValue<string>());
            Equal(true, messages[1]["result"]?["_meta"]?["oaosLiveCheck"]?.GetValue<bool>());
        }
        finally { Environment.SetEnvironmentVariable(variable, previous); }
    }),
    ("bad nonce", () => Equal("bad-nonce", Error(Messages(hello, initialize, initialized, Call("desktop_list_windows", "bad"))[1]))),
    ("unknown tool", () => Equal("unknown-tool", Error(Messages(hello, initialize, initialized, Call("desktop_unknown", nonce))[1]))),
    ("malformed JSON", () => Equal("invalid-json", Error(Messages("}").Single()))),
    ("handshake and EOF disposal", () =>
    {
        var desktop = new FakeDesktop();
        using var output = new StringWriter();
        new Protocol(new StringReader(string.Join('\n', hello, initialize, initialized, list, "") + "\n"),
            output, _ => desktop).Run();
        True(desktop.Disposed);
        True(output.ToString().Contains("desktop_list_windows", StringComparison.Ordinal));
    }),
    ("stop and valid call", () =>
    {
        var desktop = new FakeDesktop();
        using var output = new StringWriter();
        string stop = """{"jsonrpc":"2.0","method":"notifications/oaos/stop"}""";
        new Protocol(new StringReader(string.Join('\n', hello, initialize, initialized, Call("desktop_list_windows", nonce), stop, list, "")),
            output, _ => desktop).Run();
        True(desktop.Disposed);
        Equal(1, desktop.Calls);
        Equal(2, output.ToString().Split('\n', StringSplitOptions.RemoveEmptyEntries).Length);
    }),
    ("native review pause requires nonce and a Boolean", () =>
    {
        var desktop = new FakeDesktop();
        using var output = new StringWriter();
        string Review(string supplied, string pending) =>
            "{\"jsonrpc\":\"2.0\",\"id\":3,\"method\":\"oaos/review-pending\",\"params\":{\"pending\":" + pending +
            ",\"_meta\":{\"oaosNonce\":\"" + supplied + "\"}}}";
        new Protocol(new StringReader(string.Join('\n', hello, initialize, initialized,
            Review("bad", "true"), Review(nonce, "1"), Review(nonce, "true"), Review(nonce, "false"), "")),
            output, _ => desktop).Run();
        var replies = output.ToString().Split('\n', StringSplitOptions.RemoveEmptyEntries).Select(line => JsonNode.Parse(line)!).ToArray();
        Equal("bad-nonce", Error(replies[1]));
        Equal("invalid-arguments", Error(replies[2]));
        True(desktop.Reviews.SequenceEqual([true, false]));
    }),
    ("built-in and additive blocks", () =>
    {
        var block = new BlockList(["Custom.EXE", "mmc.exe"]);
        foreach (string image in new[] { "MmC.ExE", "pwsh.exe", "CHROME.EXE", "msedge.exe", "custom.exe", "VIVALDI.exe" })
            True(block.Image(image));
        foreach (string windowClass in new[] { "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "Progman", "WorkerW", "#32770" })
            True(block.Window("EXPLORER.exe", windowClass, null));
        True(block.Window("explorer.exe", "CabinetWClass", "::{26EE0668-A00A-44D7-9371-BEB064C98683}"));
        True(!block.Window("explorer.exe", "CabinetWClass", "file:///C:/Documents"));
        True(!block.Window("notepad.exe", "#32770", null));
        True(block.Window("renamed.exe", "ConsoleWindowClass", null));
        True(block.Window("renamed.exe", "CASCADIA_HOSTING_WINDOW_CLASS", null));
        Equal("File Explorer", WindowPolicy.DisplayName("explorer.exe", "", "CabinetWClass"));
        Equal("Windows Shell", WindowPolicy.DisplayName("explorer.exe", "", "Shell_TrayWnd"));
        True(!block.Image("notepad.exe"));
        True(new BlockList([]).Image("mmc.exe"));
    }),
    ("foreground fallback attaches only when needed and always detaches", () =>
    {
        var order = new List<string>();
        bool Attach(uint current, uint foreground, bool attach)
        {
            Equal(10u, current);
            Equal(20u, foreground);
            order.Add(attach ? "attach" : "detach");
            return true;
        }
        bool Focus(nint target)
        {
            Equal((nint)30, target);
            order.Add("focus");
            return false;
        }
        DesktopFocus.AttachAndFocus(30, 10, 10, Attach, Focus);
        DesktopFocus.AttachAndFocus(30, 10, 0, Attach, Focus);
        Equal(0, order.Count);
        DesktopFocus.AttachAndFocus(30, 10, 20, (_, _, _) => false, Focus);
        Equal(0, order.Count);
        DesktopFocus.AttachAndFocus(30, 10, 20, Attach, Focus);
        Equal("attach,focus,detach", string.Join(',', order));
    }),
    ("typing by value reports the caret at the end when TextPattern selection succeeds", () =>
    {
        var range = new FakeTextRange();
        var result = Desktop.ValueSetResult(() => range, () => { });
        Equal(10, range.Start);
        True(range.Selected);
        Equal(true, result["ok"]?.GetValue<bool>());
        Equal("end", result["caret"]?.GetValue<string>());
    }),
    ("typing by value reports an unchanged caret when TextPattern is absent", () =>
    {
        bool checkedInput = false;
        var result = Desktop.ValueSetResult(() => null, () => checkedInput = true);
        True(!checkedInput);
        Equal(true, result["ok"]?.GetValue<bool>());
        Equal("unchanged", result["caret"]?.GetValue<string>());
    }),
    ("typing by value still succeeds when TextPattern Select fails", () =>
    {
        var range = new FakeTextRange(failSelect: true);
        var result = Desktop.ValueSetResult(() => range, () => { });
        True(range.Selected);
        Equal(true, result["ok"]?.GetValue<bool>());
        Equal("unchanged", result["caret"]?.GetValue<string>());
    }),
    ("allowed keys are exact", () =>
    {
        Equal(15, KeyRules.Keys.Count);
        True(KeyRules.Keys.ContainsKey("Shift+Tab"));
        foreach (string key in new[] { "Win", "Alt+F4", "Ctrl+Alt+Del", "Ctrl+Shift+Esc", "Shift+Enter", "enter" })
            True(!KeyRules.Keys.ContainsKey(key));
    }),
    ("snapshot compaction and secure subtree", () =>
    {
        var secure = new FakeNode("secure", Secure: true, Child: new("secret"));
        var root = new FakeNode("root", Child: new("first", Sibling: secure, Child: new("deeper")));
        int id = 0;
        var (nodes, truncated) = SnapshotCompactor.Read(new FakeTree(), root, () => ++id);
        Equal("root,first,deeper,secure", string.Join(',', nodes.Select(node => node.Element.Name)));
        Equal(2, nodes[2].Element.ParentId);
        True(nodes[3].Element.Value is null);
        True(!truncated);
        var (limited, hitLimit) = SnapshotCompactor.Read(new FakeTree(), root, () => ++id, maxCount: 2);
        Equal(2, limited.Length);
        True(hitLimit);
        var (shallow, hitDepth) = SnapshotCompactor.Read(new FakeTree(), root, () => ++id, maxDepth: 1);
        Equal("root,first,secure", string.Join(',', shallow.Select(node => node.Element.Name)));
        True(hitDepth);
    }),
    ("Explorer allows folders, regular files and executable files", () =>
    {
        foreach (var item in new ExplorerItem[]
        {
            new("folder.ps1", null, true, false, "folder"),
            new("notes.txt", ".txt", false, false, "text file"),
            new("archive.zip", ".zip", false, false, "archive"),
        }.Concat(ExplorerRules.ExecutableExtensions.Select(extension =>
            new ExplorerItem("setup" + extension, extension, false, false, "installer"))))
            Equal(item, ExplorerRules.RequireOpenable(ExplorerRow(item.Name, item)));
    }),
    ("Explorer refuses scripts and shortcuts using resolved metadata", () =>
    {
        var script = new ExplorerItem("notes.txt.PS1", ".PS1", false, false, "script");
        Equal("script-blocked", ExplorerRefusal(ExplorerRow("notes.txt", script)));
        foreach (string extension in new[] { ".LNK", ".url", ".pif" })
            Equal("shortcut-blocked", ExplorerRefusal(ExplorerRow("shortcut",
                new ExplorerItem("shortcut" + extension, extension, false, false, "link"))));
        Equal("shortcut-blocked", ExplorerRefusal(ExplorerRow("shortcut",
            new ExplorerItem("shortcut", null, true, true, "shell link"))));
    }),
    ("Explorer rejects unlisted file types and allows only recognized navigation controls", () =>
    {
        foreach (string? extension in new string?[] { null, ".unknown" })
            Equal("file-type-blocked", ExplorerRefusal(ExplorerRow("file",
                new ExplorerItem("file" + extension, extension, false, false, "file"))));
        True(ExplorerRules.IsNavigation("button", "BackButton"));
        True(ExplorerRules.IsNavigation("split-button", "SortButton"));
        True(ExplorerRules.IsNavigationChild("button", "toolbar", "BreadcrumbBar"));
        True(ExplorerRules.IsNavigationChild("tree-item", "tree", "NavPaneTree"));
        True(!ExplorerRules.IsNavigation("edit", "BackButton"));
        True(!ExplorerRules.IsNavigation("button", "DeleteButton"));
        True(!ExplorerRules.IsNavigationChild("tree-item", "tree", "Unrecognized"));
    }),
    ("stateful controls need key confirmation and reject wheel fallback", () =>
    {
        foreach (string role in new[] { "radio-button", "slider", "combobox", "spinner", "tab", "tab-item" })
        {
            ExpectRefusal("confirmation-required", () => DesktopInputPolicy.RequireKeyConfirmation("Right", role, false));
            DesktopInputPolicy.RequireKeyConfirmation("Right", role, true);
            DesktopInputPolicy.RequireKeyConfirmation("Tab", role, false);
            ExpectRefusal("not-allowed", () => DesktopInputPolicy.RequireWheelAllowed(role));
        }
        DesktopInputPolicy.RequireKeyConfirmation("Right", "edit", false);
        DesktopInputPolicy.RequireWheelAllowed("list");
    }),
    ("capture refuses secure fields and incomplete snapshots", () =>
    {
        ExpectRefusal("secure-capture", () => DesktopInputPolicy.RequireCaptureSafe(true, false));
        ExpectRefusal("capture-truncated", () => DesktopInputPolicy.RequireCaptureSafe(false, true));
        DesktopInputPolicy.RequireCaptureSafe(false, false);
    }),
    ("Start entries carrying arguments are refused", () =>
    {
        ShellApps.RequireNoArguments([new App("app", "App", "app.exe")]);
        ExpectRefusal("shortcut-arguments", () => ShellApps.RequireNoArguments([new App("app", "App", "app.exe", true)]));
    }),
    ("ZIP browsing reads entry names without extracting files", () =>
    {
        string path = Path.Combine(Path.GetTempPath(), Guid.NewGuid() + ".zip");
        try
        {
            using (var stream = File.Create(path))
            using (var zip = new System.IO.Compression.ZipArchive(stream, System.IO.Compression.ZipArchiveMode.Create))
                zip.CreateEntry("hello.txt");
            var item = new ExplorerItem("archive.zip", ".zip", false, false, "archive") { FilePath = path };
            var result = ExplorerRules.BrowseArchive(item);
            Equal("hello.txt", result["archiveEntries"]![0]!.GetValue<string>());
            Equal(false, result["truncated"]!.GetValue<bool>());
        }
        finally { File.Delete(path); }
    }),
    ("Explorer refuses unresolved names and types", () =>
    {
        var file = new ExplorerItem("notes.txt", ".txt", false, false, "file");
        Equal("not-allowed", ExplorerRefusal(ExplorerRow("", file)));
        Equal("not-allowed", ExplorerRefusal(ExplorerRow("notes.txt", null)));
    }),
    ("unavailable titles are masked", () =>
    {
        Equal("Not available", WindowPolicy.Describe("opaque", "Private title", "cmd.exe", false, default, false).Title);
        Equal("Not available", WindowPolicy.Describe("opaque", "Private title", "sample.exe", true, default, false).Title);
        Equal("Visible title", WindowPolicy.Describe("opaque", "Visible title", "sample.exe", false, default, true).Title);
    }),
    ("capture size and outline", () =>
    {
        Equal((1600, 900), WindowCapture.Scale(3840, 2160));
        Equal((900, 1600), WindowCapture.Scale(900, 1600));
        Equal((1, 1600), WindowCapture.Scale(1, 2000));
        var window = new Rect(-100, 50, 100, 150);
        Equal(new Rect(0, 5, 75, 50), WindowCapture.Outline(new(-150, 60, 50, 170), window, 100, 50));
        True(WindowCapture.Outline(new(100, 50, 120, 70), window, 100, 50) is null);
    }),
};

static bool BlockedByAncestry(uint pid, Func<uint, long?> creationTime,
    IReadOnlyCollection<(uint Pid, long Created)> launches)
{
    const uint parent = 1;
    const uint helper = 2;
    var processes = new Dictionary<uint, uint> { [helper] = parent, [3] = helper, [4] = 3, [5] = parent };
    return WindowPolicy.IsBlockedByAncestry(pid, processes, creationTime, helper, parent, launches);
}

int failures = 0;
foreach (var (name, run) in tests)
{
    try
    {
        run();
        Console.WriteLine("PASS " + name);
    }
    catch (Exception error)
    {
        failures++;
        Console.Error.WriteLine("FAIL " + name + ": " + error.Message);
    }
}
Console.WriteLine($"{tests.Length - failures}/{tests.Length} tests passed.");
return failures == 0 ? 0 : 1;

static string Call(string tool, string nonce) =>
    $$$$"""{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"{{{{tool}}}}","_meta":{"oaosNonce":"{{{{nonce}}}}"}}}""";

static JsonNode[] Messages(params string[] lines)
{
    using var output = new StringWriter();
    new Protocol(new StringReader(string.Join('\n', lines) + "\n"), output, _ => new FakeDesktop()).Run();
    return output.ToString().Split('\n', StringSplitOptions.RemoveEmptyEntries).Select(line => JsonNode.Parse(line)!).ToArray();
}

static string? Error(JsonNode message) => message["error"]?["data"]?["code"]?.GetValue<string>();

static Element ExplorerRow(string name, ExplorerItem? item) =>
    SnapshotCompactor.Read(new FakeTree(), new FakeNode(name, Role: "list-item", ExplorerItem: item), () => 1)
        .Nodes.Single().Element;

static void ExpectRefusal(string expected, Action action)
{
    try { action(); }
    catch (Refusal refusal) { Equal(expected, refusal.Code); return; }
    throw new Exception($"Expected {expected}");
}

static string ExplorerRefusal(Element element)
{
    try { ExplorerRules.RequireOpenable(element); }
    catch (Refusal refusal) { return refusal.Code; }
    throw new Exception("Expected Explorer to refuse the item.");
}

static void True(bool value)
{
    if (!value) throw new Exception("Expected true.");
}

static void Equal<T>(T expected, T actual)
{
    if (!EqualityComparer<T>.Default.Equals(expected, actual))
        throw new Exception($"Expected {expected}, received {actual}.");
}

internal sealed class FakeTextRange(bool failSelect = false) : ITextRange
{
    public int Start { get; private set; }
    public bool Selected { get; private set; }

    public void MoveEndpointByRange(TextRangeEndpoint endpoint, ITextRange range, TextRangeEndpoint targetEndpoint)
    {
        if (endpoint == TextRangeEndpoint.Start && ReferenceEquals(range, this) && targetEndpoint == TextRangeEndpoint.End)
            Start = 10;
    }

    public void Select()
    {
        Selected = true;
        if (failSelect) throw new System.Runtime.InteropServices.COMException();
    }

    public void UnusedClone() => throw new NotSupportedException();
    public void UnusedCompare() => throw new NotSupportedException();
    public void UnusedCompareEndpoints() => throw new NotSupportedException();
    public void UnusedExpandToEnclosingUnit() => throw new NotSupportedException();
    public void UnusedFindAttribute() => throw new NotSupportedException();
    public void UnusedFindText() => throw new NotSupportedException();
    public void UnusedGetAttributeValue() => throw new NotSupportedException();
    public void UnusedGetBoundingRectangles() => throw new NotSupportedException();
    public void UnusedGetEnclosingElement() => throw new NotSupportedException();
    public void UnusedGetText() => throw new NotSupportedException();
    public void UnusedMove() => throw new NotSupportedException();
    public void UnusedMoveEndpointByUnit() => throw new NotSupportedException();
}

internal sealed class FakeDesktop : IDesktop
{
    internal bool Disposed { get; private set; }
    internal int Calls { get; private set; }

    public JsonNode Call(string name, System.Text.Json.JsonElement args, string? expectedImage = null)
    {
        Calls++;
        return new JsonObject { ["ok"] = true };
    }

    internal List<bool> Reviews { get; } = [];
    public void ReviewPending(bool pending) => Reviews.Add(pending);
    public void Overlay(string? windowId) { }
    public void Dispose() => Disposed = true;
}

internal sealed record FakeNode(string Name, FakeNode? Child = null, FakeNode? Sibling = null, bool Secure = false,
    string Role = "text", ExplorerItem? ExplorerItem = null);

internal sealed class FakeTree : ITreeSource<FakeNode>
{
    public Element Read(FakeNode node, int id, int? parentId) =>
        new(id, parentId, node.Role, node.Name, node.Secure ? null : "sample", new(true, false, null, null, null),
            default, node.Secure, node.ExplorerItem?.Name, node.ExplorerItem?.Extension) { ExplorerItem = node.ExplorerItem };

    public FakeNode? Child(FakeNode node) => node.Child;
    public FakeNode? Sibling(FakeNode node) => node.Sibling;
}
