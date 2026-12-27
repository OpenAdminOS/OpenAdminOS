using System.Runtime.InteropServices;
using System.Diagnostics;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Oaos.WindowsMcp;

internal sealed class Desktop(Hello hello, Action<string, string?> emit) : IDesktop
{
    private readonly BlockList blocked = new(hello.BlockedApps);
    private readonly LaunchHistory launchHistory = new();
    private readonly HashSet<(uint Pid, long Created)> liveCheckLaunches = [];
    private WindowPolicy? windows;
    private WindowEvents? events;
    private Automation? automation;
    private ShellApps? apps;
    private SnapshotState? latest;
    private SnapshotBaseline? baseline;
    private string? overlayTarget;
    private int elementSequence;

    private sealed record SnapshotState(Target Window, Rect Bounds, nint Foreground, long ForegroundChanges, SnapshotNode<IElement>[] Nodes);

    private WindowPolicy Windows
    {
        get
        {
            if (windows is not null) return windows;
            var ancestors = hello.IsStandalone ? WindowPolicy.CollectStandaloneAncestors() : null;
            var policy = new WindowPolicy(blocked, hello.ParentPid, launchHistory, ancestors);
            events = new WindowEvents(emit, policy.TrackDestroyed, hello.ParentPid, hello.IsStandalone, ancestors);
            events.WaitUntilStarted();
            windows = policy;
            return policy;
        }
    }

    private Automation Uia => automation ??= new Automation();
    private ShellApps Apps => apps ??= new ShellApps(blocked, launchHistory);

    public JsonNode? Call(string name, JsonElement args, string? expectedImage = null)
    {
        try
        {
            return Dispatch(name, args, expectedImage);
        }
        catch (COMException e) when (e.HResult == unchecked((int)0x80040201))
        {
            latest = null;
            throw Refusal.Stale();
        }
        catch (Exception e) when (Automation.IsTimeout(e))
        {
            latest = null;
            throw new Refusal("accessibility-timeout", "The target did not answer Windows Accessibility. Check the window and take a fresh snapshot before trying again.");
        }
    }

    private JsonNode? Dispatch(string name, JsonElement args, string? expectedImage)
    {
        events?.RequireConnected();
        if (events is null && WindowEvents.IsDisconnected()) throw WindowEvents.Disconnected();
        switch (name)
        {
            case "desktop_list_windows": return new JsonObject { ["windows"] = JsonSerializer.SerializeToNode(Windows.List(), WireJson.Default.WindowArray) };
            case "desktop_list_displays": return WindowManagement.Displays();
            case "desktop_list_processes": return new JsonObject { ["processes"] = Windows.ListProcesses() };
            case "desktop_list_apps": return new JsonObject { ["apps"] = JsonSerializer.SerializeToNode(Apps.List(), WireJson.Default.AppArray) };
            case "desktop_launch":
                _ = Windows;
                liveCheckLaunches.UnionWith(Apps.Launch(args.Text("appId", 512)!, events!.RequireInput, expectedImage, hello.LiveCheck));
                latest = null;
                return Done();
        }

        string id = args.Text("windowId", 80)!;
        if (name == "desktop_clipboard" && hello.IsStandalone && Environment.GetEnvironmentVariable("OAOS_MCP_ALLOW_CLIPBOARD") != "1")
            throw new Refusal("clipboard-disabled", "Enable clipboard access explicitly for this standalone client before using the tool.");
        if (name == "desktop_window" && hello.IsStandalone && args.Text("action", 32) == "close" &&
            Environment.GetEnvironmentVariable("OAOS_MCP_ALLOW_WINDOW_CLOSE") != "1")
            throw new Refusal("not-allowed", "Close the window yourself or enable OAOS_MCP_ALLOW_WINDOW_CLOSE for this standalone client.");
        var policy = Windows;
        bool attachOverlay = hello.IsStandalone && ToolCatalog.IsWindowMutation(name);
        if (attachOverlay && name != "desktop_focus") events!.RequireInput();
        bool liveCheckClose = name == "desktop_key" && args.Get("key").AsString() == KeyRules.LiveCheckClose;
        Target target;
        try { target = policy.Require(id); }
        catch (Refusal) when (liveCheckClose) { throw Refusal.Invalid(); }
        if (name is ("desktop_window" or "desktop_shortcut" or "desktop_clipboard") &&
            !hello.IsStandalone && !string.Equals(expectedImage, target.Image, StringComparison.OrdinalIgnoreCase))
            throw Refusal.Stale();
        if (liveCheckClose && !KeyRules.AllowsLiveCheckClose(hello.LiveCheck, KeyRules.LiveCheckClose, target.Image,
            liveCheckLaunches.Contains((target.Pid, target.ProcessCreated)))) throw Refusal.Invalid();
        if (attachOverlay)
        {
            if (name == "desktop_focus") events!.ResumeStandalone();
            events!.SetOverlay(target);
            overlayTarget = target.Id;
        }
        switch (name)
        {
            case "desktop_snapshot":
            case "desktop_find":
                return Snapshot(target, new SnapshotQuery(args, name == "desktop_find"));
            case "desktop_wait":
                return Wait(target, new SnapshotQuery(args, find: true, wait: true), args.Text("condition", 16, true) == "absent");
            case "desktop_read":
                return ReadText(target, args);
            case "desktop_read_table":
                try { return ReadTable(target, args.Number("elementId")!.Value); }
                finally { latest = null; }
            case "desktop_file_dialog":
            case "desktop_batch":
                return ReadViews(target, args, name == "desktop_batch");
            case "desktop_capture":
                var outline = args.Number("outline", true) is int outlineId
                    ? RequireElement(target, outlineId, false).Element.Bounds : (Rect?)null;
                CheckCapture(target);
                var capture = WindowCapture.Read(target, outline, () => CheckCapture(target), DesktopExtras.Region(args));
                return JsonSerializer.SerializeToNode(capture, WireJson.Default.Capture);
            case "desktop_focus":
                Focus(target);
                return Done();
            case "desktop_shortcut":
            case "desktop_clipboard":
                if (ExplorerView.IsExplorer(target)) throw Refusal.Unavailable();
                RequireSnapshot(target);
                if (Uia.Focused() is not { } focused) throw Refusal.Stale();
                Uia.RequireNonSecure(focused, target);
                RequireSnapshot(target);
                if (Uia.Focused() is not { } currentFocus || !Uia.Same(focused, currentFocus)) throw Refusal.Stale();
                Uia.RequireNonSecure(currentFocus, target);
                events!.RequireInput();
                latest = null;
                if (name == "desktop_clipboard")
                    return DesktopExtras.Clipboard(events!.ClipboardOwner, args.Text("text", DesktopExtras.ClipboardLimit, true));
                DesktopInput.Shortcut(target.Hwnd, args.Text("action", 16)!);
                return Done();
            case "desktop_window":
                string action = args.Text("action", 32)!;
                latest = null;
                var bounds = WindowManagement.Bounds(args, action);
                var current = Windows.Require(target.Id);
                events!.RequireInput();
                WindowManagement.Apply(current, action, bounds);
                return Done();
        }

        int? elementId = args.Number("elementId", true);
        if (name == "desktop_invoke" && ExplorerView.IsExplorer(target) && elementId is int invokeId)
        {
            // Refuse a blocked item from the snapshot before checking whether input can be posted.
            var row = RequireElement(target, invokeId, false).Element;
            if (ExplorerRules.IsItem(row.Role) && row.ExplorerItem is not null) RequireExplorerOpenable(row);
            else if (row.ExplorerNavigation != true) throw ExplorerRules.InvokeRefusal();
        }
        RequireSnapshot(target);
        var selected = elementId is int inputId ? RequireElement(target, inputId, true) : null;
        JsonObject? result = null;
        switch (name)
        {
            case "desktop_invoke":
                if (selected!.Element.ExplorerItem is { IsZip: true }) return BrowseArchive(target, selected, forKey: false);
                Invoke(target, selected);
                break;
            case "desktop_select": Select(target, selected!); break;
            case "desktop_type":
                result = Type(target, selected!, args.Text("text", Limits.TextLength)!, args.Get("clearFirst").ValueKind == JsonValueKind.True);
                break;
            case "desktop_key":
                var key = args.Text("key", 32)!;
                var archive = Key(target, key, args.Number("confirmedElementId", true), liveCheckClose);
                if (archive is not null) return archive;
                break;
            case "desktop_scroll": Scroll(target, selected, args.Text("direction", 32)!); break;
            default: throw Refusal.Invalid();
        }

        latest = null;
        return result ?? Done();
    }

    private static JsonObject Done() => new() { ["ok"] = true };

    private JsonObject Wait(Target target, SnapshotQuery query, bool absent)
    {
        latest = null;
        return SnapshotQuery.WaitFor(absent, query.CheckTime, () =>
        {
            events!.RequireConnected();
            return Snapshot(Windows.Require(target.Id), query);
        }, () =>
        {
            latest = null;
            Thread.Sleep(100);
        });
    }

    private JsonObject Snapshot(Target target, SnapshotQuery query)
    {
        var previous = latest;
        latest = null;
        IElement? parent = null;
        if (query.Parent is int parentId)
        {
            if (previous?.Window != target ||
                previous.Nodes.FirstOrDefault(node => node.Element.Id == parentId && !node.Element.Secure) is not { } entry)
                throw Refusal.Stale();
            parent = entry.Node;
        }
        if (!Win32.GetWindowRect(target.Hwnd, out var before) || Win32.IsIconic(target.Hwnd)) throw Refusal.Stale();
        long foregroundChanges = events!.ForegroundChanges;
        nint foreground = Win32.GetForegroundWindow();
        var tree = new AutomationTree(Uia, target);
        if (parent is not null) Uia.RequireNonSecure(parent, target);
        var (nodes, truncated) = SnapshotCompactor.Read(tree, parent ?? Uia.Root(target.Hwnd), () => checked(++elementSequence),
            maxDepth: query.Depth ?? Limits.ElementDepth, checkTime: query.CheckTime);
        Windows.Require(target.Id);
        if (!Win32.GetWindowRect(target.Hwnd, out var bounds) || bounds != before) throw Refusal.Stale();
        if (parent is not null) Uia.RequireNonSecure(parent, target);
        var (elements, textClipped) = query.Select(nodes.Select(node => node.Element).ToArray());
        latest = new SnapshotState(target, bounds, foreground, foregroundChanges, nodes);
        var output = JsonSerializer.SerializeToNode(new Snapshot(target.Id, elements, truncated || textClipped), WireJson.Default.Snapshot)!.AsObject();
        if (!query.Incremental) return output;

        string snapshotId = Guid.NewGuid().ToString("N");
        var rows = output["elements"]!.AsArray();
        var diff = baseline is { } prior && prior.WindowId == target.Id && query.BaseId is { } baseId
            ? prior.Diff(baseId, rows) : null;
        baseline = new SnapshotBaseline(target.Id, snapshotId, rows);
        output["snapshotId"] = snapshotId;
        if (diff is not null && (query.Mode == "diff" || diff.ToJsonString().Length < rows.ToJsonString().Length))
        {
            output["diff"] = diff;
            if (hello.IsStandalone) output.Remove("elements");
        }
        return output;
    }

    private void CheckCapture(Target target)
    {
        Windows.Require(target.Id);
        int sequence = 0;
        var (nodes, truncated) = SnapshotCompactor.Read(new AutomationTree(Uia, target), Uia.Root(target.Hwnd), () => ++sequence);
        DesktopInputPolicy.RequireCaptureSafe(nodes.Any(node => node.Element.Secure), truncated);
    }

    private JsonObject ReadText(Target target, JsonElement args)
    {
        string source = args.Text("source", 16, true) ?? "accessibility";
        if (source == "ocr")
        {
            CheckCapture(target);
            var capture = WindowCapture.Read(target, null, () => CheckCapture(target));
            string text;
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
            try { text = WindowOcr.Read(capture.Png, timeout.Token).GetAwaiter().GetResult(); }
            catch (Exception error) when (error is not Refusal)
            {
                throw WindowOcr.Unavailable();
            }
            events!.RequireConnected();
            Windows.Require(target.Id);
            return WindowReads.TextResult(text, source);
        }

        try
        {
            var snapshot = Snapshot(target, new SnapshotQuery(args, find: false));
            return WindowReads.Text(snapshot["elements"]!.AsArray(), snapshot["truncated"]!.GetValue<bool>(), source);
        }
        finally { latest = null; }
    }

    private JsonObject ReadViews(Target target, JsonElement args, bool batch)
    {
        var snapshot = Snapshot(target, new SnapshotQuery(args, find: false));
        var elements = snapshot["elements"]!.AsArray();
        var result = new JsonObject { ["windowId"] = target.Id };
        foreach (var view in batch ? DesktopExtras.Batch(args) : new[] { "dialog" })
        {
            switch (view)
            {
                case "text":
                    result[view] = WindowReads.Text(elements, snapshot["truncated"]!.GetValue<bool>(), "accessibility");
                    break;
                case "dialog":
                    var windowClass = new System.Text.StringBuilder(64);
                    Win32.GetClassName(target.Hwnd, windowClass, windowClass.Capacity);
                    result[view] = new JsonObject { ["truncated"] = snapshot["truncated"]!.GetValue<bool>(), ["present"] = windowClass.ToString() == "#32770" &&
                        latest!.Nodes.Any(node =>
                        {
                            if (node.Element.Secure) return false;
                            node.Node.GetAutomationId(out nint value);
                            return Com.TakeBstr(value) is "FileNameControlHost" or "1148" or "1152";
                        }) };
                    break;
                case "snapshot":
                    var published = snapshot.DeepClone();
                    if (hello.IsStandalone)
                    {
                        foreach (var row in published["elements"]!.AsArray().OfType<JsonObject>())
                        {
                            row.Remove("itemPath");
                            row.Remove("explorerNavigation");
                        }
                    }
                    result[view] = published;
                    break;
            }
        }
        Windows.Require(target.Id);
        return result;
    }

    private JsonObject ReadTable(Target target, int id)
    {
        var table = RequireTable();
        var grid = Automation.Pattern<IGridPattern>(table, 10006) ??
            throw new Refusal("table-unavailable", "Choose a table or grid that exposes its cells through Windows Accessibility.");
        grid.GetRowCount(out int rows);
        grid.GetColumnCount(out int columns);
        long start = Stopwatch.GetTimestamp();
        var result = WindowReads.Grid(rows, columns, (row, column) =>
        {
            if (Stopwatch.GetElapsedTime(start).TotalSeconds >= 3)
                throw new Refusal("table-timeout", "The table read timed out. Use an accessibility snapshot or try again.");
            grid.GetItem(row, column, out nint pointer);
            if (Com.Wrap<IElement>(pointer) is not { } cell) return null;
            try
            {
                Uia.RequireNonSecure(cell, target);
                cell.GetName(out nint name);
                string text = Com.TakeBstr(name);
                if (Automation.Pattern<IValuePattern>(cell, 10002) is { } pattern)
                {
                    Uia.RequireNonSecure(cell, target);
                    pattern.GetCurrentValue(out nint value);
                    if (value != 0) text = Com.TakeBstr(value);
                }
                Uia.RequireNonSecure(cell, target);
                return text;
            }
            catch (Refusal error) when (error.Code == "secure-field") { return null; }
        });
        RequireTable();
        return result;

        IElement RequireTable()
        {
            var selected = RequireElement(target, id, forInput: false);
            Uia.RequireNonSecure(selected.Node, target);
            selected.Node.GetName(out nint name);
            if (Limits.Cap(Com.TakeBstr(name)) != selected.Element.Name ||
                AutomationTree.ReadRole(selected.Node) != selected.Element.Role) throw Refusal.Stale();
            return selected.Node;
        }
    }

    private void Focus(Target target)
    {
        events!.RequireInput();
        if (Win32.IsIconic(target.Hwnd)) Win32.ShowWindowAsync(target.Hwnd, 9);
        if (Win32.GetForegroundWindow() != target.Hwnd)
        {
            Win32.SetForegroundWindow(target.Hwnd);
            if (overlayTarget == target.Id && Win32.GetForegroundWindow() != target.Hwnd)
            {
                Windows.Require(target.Id);
                events.RequireInput();
                WindowEvents.EnsureMessageQueue();
                DesktopFocus.AttachAndFocus(target.Hwnd, Win32.GetCurrentThreadId(),
                    Win32.GetWindowThreadProcessId(Win32.GetForegroundWindow(), out _),
                    Win32.AttachThreadInput, Win32.SetForegroundWindow);
            }
            for (int attempt = 0; attempt < 10 && Win32.GetForegroundWindow() != target.Hwnd; attempt++)
                Thread.Sleep(20);
        }
        if (Win32.GetForegroundWindow() != target.Hwnd)
            throw new Refusal("focus-failed", "Windows kept another window in front. Bring the target forward yourself, then take a snapshot.");
    }

    private void RequireSnapshot(Target target)
    {
        Windows.Require(target.Id);
        events!.RequireInput();
        if (latest is not { } expected || expected.Window != target || expected.Foreground != target.Hwnd ||
            events.ForegroundChanges != expected.ForegroundChanges ||
            Win32.GetForegroundWindow() != target.Hwnd || !Win32.GetWindowRect(target.Hwnd, out var rect) ||
            rect != expected.Bounds || Win32.IsIconic(target.Hwnd)) throw Refusal.Stale();
    }

    private SnapshotNode<IElement> RequireElement(Target target, int id, bool forInput, bool activating = false)
    {
        if (latest is not { } expected || expected.Window != target ||
            expected.Nodes.FirstOrDefault(node => node.Element.Id == id) is not { } selected)
            throw Refusal.Stale();
        IElement node = selected.Node;
        Uia.RequireOwned(node, target);
        node.GetBoundingRectangle(out Rect bounds);
        if (bounds != selected.Element.Bounds || !Win32.GetWindowRect(target.Hwnd, out Rect window) ||
            window != expected.Bounds) throw Refusal.Stale();
        if (forInput)
        {
            if (selected.Element.Secure) throw Refusal.Secure();
            Uia.RequireNonSecure(node, target, activating);
            node.GetIsEnabled(out int enabled);
            node.GetIsOffscreen(out int offscreen);
            if (enabled == 0 || offscreen != 0 || !bounds.Visible || !window.Contains(bounds.Center)) throw Refusal.Stale();
            node.GetName(out nint name);
            if (Limits.Cap(Com.TakeBstr(name)) != selected.Element.Name || AutomationTree.ReadRole(node) != selected.Element.Role)
                throw Refusal.Stale();
        }
        return selected;
    }

    private void BeforeElementInput(Target target, SnapshotNode<IElement> selected, bool activating = false)
    {
        RequireElement(target, selected.Element.Id, true, activating);
        RequireSnapshot(target);
    }

    private void Invoke(Target target, SnapshotNode<IElement> selected)
    {
        bool explorer = ExplorerView.IsExplorer(target);
        bool item = explorer && ExplorerRules.IsItem(selected.Element.Role);
        if (explorer && !item &&
            (selected.Element.ExplorerNavigation != true ||
             !AutomationTree.IsExplorerNavigation(Uia, selected.Node, target, selected.Element.Role)))
            throw ExplorerRules.InvokeRefusal();
        if (item) RequireExplorerOpenable(selected.Element);
        IElement node = selected.Node;
        var invoke = Automation.Pattern<IInvokePattern>(node, 10000);
        var toggle = Automation.Pattern<ITogglePattern>(node, 10015);
        var selection = Automation.Pattern<ISelectionPattern>(node, 10010);
        var expand = Automation.Pattern<IExpandPattern>(node, 10005);
        int expandState = 3;
        expand?.GetState(out expandState);
        if (item) RequireExplorerItem(target, selected, forKey: false);
        BeforeElementInput(target, selected, activating: true);
        if (invoke is not null) invoke.Invoke();
        else if (toggle is not null) toggle.Toggle();
        else if (selection is not null) selection.Select();
        else if (expand is not null && expandState == 0) expand.Expand();
        else if (expand is not null && expandState is 1 or 2) expand.Collapse();
        else
        {
            var point = selected.Element.Bounds.Center;
            RequirePointer(target, point, selected.Node);
            if (item) RequireExplorerItem(target, selected, forKey: false);
            BeforeElementInput(target, selected, activating: true);
            DesktopInput.Click(target.Hwnd, point);
        }
    }

    private void Select(Target target, SnapshotNode<IElement> selected)
    {
        if (ExplorerView.IsExplorer(target) ||
            Automation.Pattern<ISelectionPattern>(selected.Node, 10010) is not { } choice)
            throw new Refusal("selection-unsupported", "Choose an enabled item with an accessibility selection control outside File Explorer.");
        BeforeElementInput(target, selected);
        latest = null;
        choice.Select();
        choice.GetIsSelected(out int isSelected);
        VerifySelection(isSelected != 0);
    }

    internal static void VerifySelection(bool selected)
    {
        if (!selected) throw new Refusal("selection-unverified", "The app did not confirm the selection. Take a fresh snapshot before trying again.");
    }

    internal static void VerifyReplacement(string? actual, string expected)
    {
        if (!string.Equals(actual, expected, StringComparison.Ordinal))
            throw new Refusal("replacement-unverified", "The app did not confirm the replacement text. Check the field before trying again.");
    }

    private JsonObject Type(Target target, SnapshotNode<IElement> selected, string text, bool clearFirst)
    {
        if (ExplorerView.IsExplorer(target))
            throw new Refusal("not-allowed", "Enter paths and text yourself in File Explorer.");
        if (text.Any(char.IsControl))
            throw new Refusal("not-allowed", "Use plain text without control characters. Use desktop_key for a supported key.");
        if (clearFirst && selected.Element.Role is not ("edit" or "document" or "combobox"))
            throw new Refusal("replacement-unsupported", "Choose a field with a writable accessibility value to replace its text.");
        IElement node = selected.Node;
        var value = Automation.Pattern<IValuePattern>(node, 10002);
        int readOnly = 1;
        value?.GetIsReadOnly(out readOnly);
        if (value is not null && readOnly == 0)
        {
            nint input = Marshal.StringToCoTaskMemUni(text);
            try
            {
                BeforeElementInput(target, selected);
                if (clearFirst) latest = null;
                value.SetValue(input);
            }
            finally { Marshal.FreeCoTaskMem(input); }
            if (clearFirst)
            {
                Uia.RequireNonSecure(node, target);
                value.GetCurrentValue(out nint current);
                VerifyReplacement(Com.TakeBstr(current), text);
                return new JsonObject { ["ok"] = true, ["replaced"] = true };
            }
            return ValueSetResult(() => GetDocumentRange(node), () => BeforeElementInput(target, selected));
        }

        if (clearFirst) throw new Refusal("replacement-unsupported", "Choose a field with a writable accessibility value to replace its text.");
        node.GetIsKeyboardFocusable(out int focusable);
        if (focusable == 0 || selected.Element.Role is not ("edit" or "document" or "combobox"))
            throw new Refusal("not-allowed", "Select an enabled text field from a fresh snapshot.");
        BeforeElementInput(target, selected);
        node.SetFocus();
        if (Uia.Focused() is not { } focused || !Uia.Same(focused, node)) throw Refusal.Stale();
        Uia.RequireNonSecure(focused, target);
        BeforeElementInput(target, selected);
        DesktopInput.Type(target.Hwnd, text);
        return Done();
    }

    private static ITextRange? GetDocumentRange(IElement node)
    {
        var pattern = Automation.Pattern<ITextPattern>(node, 10014);
        if (pattern is null) return null;
        pattern.GetDocumentRange(out nint documentRange);
        return Com.Wrap<ITextRange>(documentRange);
    }

    internal static JsonObject ValueSetResult(Func<ITextRange?> getRange, Action beforeSelect)
    {
        var result = Done();
        result["caret"] = "unchanged";
        try
        {
            if (getRange() is not { } range) return result;
            range.MoveEndpointByRange(TextRangeEndpoint.Start, range, TextRangeEndpoint.End);
            beforeSelect();
            range.Select();
            result["caret"] = "end";
        }
        catch (Exception)
        {
            // The value was already set. Report the caret outcome without failing the tool.
        }
        return result;
    }

    private JsonObject? Key(Target target, string key, int? confirmedElementId, bool liveCheckClose)
    {
        bool explorer = ExplorerView.IsExplorer(target);
        if (explorer && key is ("Delete" or "Backspace"))
            throw new Refusal("not-allowed", "Use Delete and Backspace yourself in File Explorer.");
        if (Uia.Focused() is not { } focused) throw Refusal.Stale();
        Uia.RequireNonSecure(focused, target);
        var selected = latest!.Nodes.FirstOrDefault(node => Uia.Same(node.Node, focused));
        if (selected is null || ((key is "Enter" or "Space") && !selected.Element.States.Focused)) throw Refusal.Stale();
        DesktopInputPolicy.RequireKeyConfirmation(key, selected.Element.Role, confirmedElementId == selected.Element.Id);
        if (key == "Enter")
        {
            foreach (var button in latest!.Nodes.Where(node => node.Element.Role == "button"))
            {
                bool wasDefault = button.Element.States.Default == true;
                if (AutomationTree.IsDefault(button.Node, button.Element.Role) != wasDefault) throw Refusal.Stale();
                if (wasDefault)
                {
                    RequireElement(target, button.Element.Id, false);
                    Uia.RequireNonSecure(button.Node, target, activating: true);
                    button.Node.GetName(out nint name);
                    if (Limits.Cap(Com.TakeBstr(name)) != button.Element.Name) throw Refusal.Stale();
                }
            }
        }
        if (explorer && key is ("Enter" or "Space"))
        {
            RequireExplorerOpenable(selected.Element);
            RequireExplorerItem(target, selected, forKey: true);
        }
        if (Uia.Focused() is not { } current || !Uia.Same(current, focused)) throw Refusal.Stale();
        BeforeElementInput(target, selected, activating: key is "Enter" or "Space");
        if (explorer && key is ("Enter" or "Space") && selected.Element.ExplorerItem is { IsZip: true })
            return BrowseArchive(target, selected, forKey: true);
        if (liveCheckClose) DesktopInput.CloseLiveCheckWindow(Uia, target.Hwnd);
        else DesktopInput.Key(target.Hwnd, key);
        return null;
    }

    private JsonObject BrowseArchive(Target target, SnapshotNode<IElement> selected, bool forKey)
    {
        var item = RequireExplorerOpenable(selected.Element);
        RequireExplorerItem(target, selected, forKey);
        BeforeElementInput(target, selected);
        latest = null;
        return ExplorerRules.BrowseArchive(item);
    }

    private void Scroll(Target target, SnapshotNode<IElement>? selected, string direction)
    {
        IElement node = selected?.Node ?? Uia.Root(target.Hwnd);
        Uia.RequireNonSecure(node, target);
        var scroll = Automation.Pattern<IScrollPattern>(node, 10004);
        bool horizontal = direction is "left" or "right";
        int supported = 0;
        if (scroll is not null)
        {
            if (horizontal) scroll.GetHorizontallyScrollable(out supported);
            else scroll.GetVerticallyScrollable(out supported);
        }
        if (selected is not null) BeforeElementInput(target, selected);
        else RequireSnapshot(target);
        if (scroll is not null && supported != 0)
        {
            int amount = direction is "up" or "left" ? 1 : 4;
            scroll.Scroll(horizontal ? amount : 2, horizontal ? 2 : amount);
        }
        else
        {
            Point point = selected?.Element.Bounds.Center ?? latest!.Bounds.Center;
            var hit = RequirePointer(target, point, selected?.Node);
            var root = Uia.Root(target.Hwnd);
            var walker = Uia.Walker(true);
            for (int depth = 0; depth <= Limits.ElementDepth; depth++)
            {
                DesktopInputPolicy.RequireWheelAllowed(AutomationTree.ReadRole(hit));
                if (Uia.Same(hit, root)) break;
                walker.GetParentElement(hit, out nint parent);
                if (depth == Limits.ElementDepth || Com.Wrap<IElement>(parent) is not { } ancestor) throw Refusal.Stale();
                Uia.RequireOwned(ancestor, target);
                hit = ancestor;
            }
            if (selected is not null) BeforeElementInput(target, selected);
            else RequireSnapshot(target);
            DesktopInput.Wheel(target.Hwnd, point, direction);
        }
    }

    private IElement RequirePointer(Target target, Point point, IElement? expected)
    {
        if (Win32.GetAncestor(Win32.WindowFromPoint(point), 2) != target.Hwnd ||
            Uia.At(point) is not { } hit) throw Refusal.Stale();
        Uia.RequireNonSecure(hit, target);
        if (expected is not null && !Uia.Same(hit, expected)) throw Refusal.Stale();
        return hit;
    }

    private ExplorerItem RequireExplorerOpenable(Element element)
    {
        var item = ExplorerRules.RequireOpenable(element);
        if (hello.IsStandalone && !item.Folder && item.Extension is { } extension &&
            ExplorerRules.ExecutableExtensions.Contains(extension))
            throw new Refusal("confirmation-required", "Open executable files and installers yourself in File Explorer.");
        return item;
    }

    private void RequireExplorerItem(Target target, SnapshotNode<IElement> selected, bool forKey)
    {
        var element = selected.Element;
        selected.Node.GetName(out nint name);
        if (Com.TakeBstr(name) != element.Name || ExplorerView.Read(target) is not { } view ||
            !Uia.Within(selected.Node, view.Hwnd) || view.Resolve(element.Name) != element.ExplorerItem)
            throw Refusal.Stale();
        if (forKey && !view.IsSoleKeyTarget(element.Name))
            throw new Refusal("not-allowed", "Select and focus one Explorer item, then take a new snapshot.");
    }

    public void Overlay(string? windowId)
    {
        if (windowId is null) events?.SetOverlay(null);
        else
        {
            var target = Windows.Require(windowId);
            events!.SetOverlay(target);
        }
        overlayTarget = windowId;
    }

    public void ReviewPending(bool pending)
    {
        _ = Windows;
        events!.SetReviewPending(pending);
    }

    public void Dispose() => events?.Dispose();
}

internal static class DesktopFocus
{
    internal static void AttachAndFocus(nint target, uint current, uint foreground,
        Func<uint, uint, bool, bool> attach, Func<nint, bool> focus)
    {
        if (foreground == 0 || current == foreground || !attach(current, foreground, true)) return;
        try { focus(target); }
        finally { attach(current, foreground, false); }
    }
}
