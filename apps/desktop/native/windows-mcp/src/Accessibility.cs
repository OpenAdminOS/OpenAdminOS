using System.Runtime.InteropServices;
using System.Text;

namespace Oaos.WindowsMcp;

internal interface ITreeSource<T> where T : class
{
    bool Incomplete => false;
    Element Read(T node, int id, int? parentId);
    T? Child(T node);
    T? Sibling(T node);
}

internal sealed record SnapshotNode<T>(T Node, Element Element) where T : class;

internal static class SnapshotCompactor
{
    internal static (SnapshotNode<T>[] Nodes, bool Truncated) Read<T>(
        ITreeSource<T> source, T root, Func<int> nextId, int maxCount = Limits.ElementCount,
        int maxDepth = Limits.ElementDepth, Action? checkTime = null) where T : class
    {
        var nodes = new List<SnapshotNode<T>>();
        bool truncated = false;
        int scanned = 0;
        Visit(root, 0, null);
        return (nodes.ToArray(), truncated || source.Incomplete);

        void Visit(T node, int depth, int? parent)
        {
            checkTime?.Invoke();
            if (++scanned > maxCount || depth > maxDepth)
            {
                truncated = true;
                return;
            }
            Element element = source.Read(node, nextId(), parent);
            nodes.Add(new(node, element));
            if (element.Secure) return;
            for (var child = source.Child(node); child is not null; child = source.Sibling(child))
            {
                Visit(child, depth + 1, element.Id);
                if (truncated && (scanned > maxCount || depth >= maxDepth)) break;
            }
        }
    }
}

internal sealed class Automation
{
    private readonly IAutomation2 api = Com.Create<IAutomation2>(
        new Guid("e22ad333-b25f-460c-83d0-0581107395c9"), typeof(IAutomation2).GUID);

    internal Automation()
    {
        api.SetConnectionTimeout(1_000);
        api.SetTransactionTimeout(2_000);
    }

    internal static bool IsTimeout(Exception error) => error.HResult is
        unchecked((int)0x80131505) or // UIA_E_TIMEOUT
        unchecked((int)0x8001011F) or // RPC_E_TIMEOUT
        unchecked((int)0x800705B4);   // HRESULT_FROM_WIN32(ERROR_TIMEOUT)

    internal IElement Root(nint hwnd)
    {
        api.ElementFromHandle(hwnd, out nint root);
        return Com.Wrap<IElement>(root) ?? throw Refusal.Stale();
    }

    internal ITreeWalker Walker(bool raw)
    {
        nint walker;
        if (raw) api.GetRawViewWalker(out walker);
        else api.GetControlViewWalker(out walker);
        return Com.Wrap<ITreeWalker>(walker) ?? throw Refusal.Unavailable();
    }

    internal IElement? Focused()
    {
        api.GetFocusedElement(out nint value);
        return Com.Wrap<IElement>(value);
    }

    internal IElement? At(Point point)
    {
        api.ElementFromPoint(point, out nint value);
        return Com.Wrap<IElement>(value);
    }

    internal bool Same(IElement a, IElement b)
    {
        api.CompareElements(a, b, out int same);
        return same != 0;
    }

    internal void RequireOwned(IElement element, Target target)
    {
        element.GetProcessId(out int owner);
        element.GetNativeWindowHandle(out nint hwnd);
        if (owner != target.Pid || (hwnd != 0 && Win32.GetAncestor(hwnd, 2) != target.Hwnd))
            throw Refusal.Stale();
    }

    internal bool Within(IElement element, nint hwnd)
    {
        var walker = Walker(true);
        var root = Root(hwnd);
        IElement? node = element;
        for (int depth = 0; depth <= 64 && node is not null; depth++)
        {
            node.GetNativeWindowHandle(out nint owner);
            if (owner == hwnd || Same(node, root)) return true;
            walker.GetParentElement(node, out nint parent);
            node = Com.Wrap<IElement>(parent);
        }
        return false;
    }

    internal void RequireNonSecure(IElement element, Target target, bool activating = false)
    {
        var walker = Walker(true);
        var root = Root(target.Hwnd);
        IElement? node = element;
        for (int depth = 0; depth <= 64 && node is not null; depth++)
        {
            RequireOwned(node, target);
            node.GetIsPassword(out int password);
            if (password != 0) throw Refusal.Secure();
            if (Same(node, root)) return;
            if (activating)
            {
                node.GetAutomationId(out nint id);
                string identifier = Com.TakeBstr(id);
                node.GetName(out nint name);
                RequireGenericActivation(AutomationTree.ReadRole(node), identifier, Com.TakeBstr(name));
            }
            walker.GetParentElement(node, out nint parent);
            node = Com.Wrap<IElement>(parent);
        }
        throw Refusal.Stale();
    }

    internal static void RequireGenericActivation(string role, string identifier, string name)
    {
        // Caption controls can have localized names and a child icon can receive the click.
        if (role == "title-bar" ||
            identifier.ToLowerInvariant() is "close" or "closebutton" or "windowclosebutton" or "systemclosebutton" or "buttonclose" ||
            (role is "button" or "split-button" or "menu-item" or "custom" &&
             name.Trim().Replace("&", "").ToLowerInvariant() is "close" or "close window" or "close button" or "×"))
            throw new Refusal("not-allowed", "Use desktop_window for window controls. Closing a window requires separate approval.");
    }

    internal static T? Pattern<T>(IElement element, int pattern) where T : class
    {
        var iid = typeof(T).GUID;
        int status = element.GetCurrentPatternAs(pattern, in iid, out nint value);
        if (status == unchecked((int)0x80040201)) throw Refusal.Stale();
        if (status < 0 || value == 0) return null;
        return Com.Wrap<T>(value);
    }

    internal static bool? Toggle(IElement element)
    {
        var pattern = Pattern<ITogglePattern>(element, 10015);
        if (pattern is null) return null;
        pattern.GetState(out int state);
        return state == 2 ? null : state == 1;
    }

    internal static bool? Selected(IElement element)
    {
        var pattern = Pattern<ISelectionPattern>(element, 10010);
        if (pattern is null) return null;
        pattern.GetIsSelected(out int state);
        return state != 0;
    }

    internal static bool? Expanded(IElement element)
    {
        var pattern = Pattern<IExpandPattern>(element, 10005);
        if (pattern is null) return null;
        pattern.GetState(out int state);
        return state == 3 ? null : state > 0;
    }
}

internal sealed class AutomationTree(Automation automation, Target target) : ITreeSource<IElement>
{
    public bool Incomplete { get; private set; }
    private readonly ITreeWalker walker = automation.Walker(false);
    private readonly ExplorerView? explorer = ExplorerView.IsExplorer(target) ? ExplorerView.Read(target) : null;

    internal static readonly string[] Roles =
    [
        "button", "calendar", "checkbox", "combobox", "edit", "hyperlink", "image", "list-item", "list",
        "menu", "menu-bar", "menu-item", "progress-bar", "radio-button", "scroll-bar", "slider", "spinner",
        "status-bar", "tab", "tab-item", "text", "toolbar", "tooltip", "tree", "tree-item", "custom", "group",
        "thumb", "data-grid", "data-item", "document", "split-button", "window", "pane", "header", "header-item",
        "table", "title-bar", "separator", "semantic-zoom", "app-bar"
    ];

    internal static string ReadRole(IElement node)
    {
        node.GetControlType(out int type);
        return type >= 50000 && type < 50000 + Roles.Length ? Roles[type - 50000] : "custom";
    }

    internal static bool IsDefault(IElement node, string role)
    {
        if (role != "button") return false;
        if (Automation.Pattern<ILegacyAccessiblePattern>(node, 10018) is { } legacy)
        {
            legacy.GetState(out uint state);
            if ((state & 0x100) != 0) return true; // STATE_SYSTEM_DEFAULT
        }
        node.GetNativeWindowHandle(out nint hwnd);
        if (hwnd == 0) return false;
        var className = new StringBuilder(16);
        return Win32.GetClassName(hwnd, className, className.Capacity) != 0 &&
            className.ToString().Equals("Button", StringComparison.OrdinalIgnoreCase) &&
            (Win32.GetWindowLong(hwnd, -16) & 0xf) == 1; // GWL_STYLE, BS_TYPEMASK, BS_DEFPUSHBUTTON
    }

    internal static bool IsExplorerNavigation(Automation automation, IElement node, Target target, string role)
    {
        node.GetAutomationId(out nint id);
        if (ExplorerRules.IsNavigation(role, Com.TakeBstr(id))) return true;
        if (role is not ("tree-item" or "button" or "split-button")) return false;
        var root = automation.Root(target.Hwnd);
        var walker = automation.Walker(false);
        for (int depth = 0; depth < Limits.ElementDepth && !automation.Same(node, root); depth++)
        {
            walker.GetParentElement(node, out nint parent);
            if (Com.Wrap<IElement>(parent) is not { } ancestor) return false;
            automation.RequireOwned(ancestor, target);
            ancestor.GetAutomationId(out id);
            if (ExplorerRules.IsNavigationChild(role, ReadRole(ancestor), Com.TakeBstr(id))) return true;
            node = ancestor;
        }
        return false;
    }

    public Element Read(IElement node, int id, int? parentId)
    {
        automation.RequireOwned(node, target);
        node.GetIsPassword(out int password);
        node.GetBoundingRectangle(out Rect bounds);
        node.GetIsEnabled(out int enabled);
        node.GetHasKeyboardFocus(out int focused);
        string role = ReadRole(node);
        string name = "";
        string? value = null;
        string? explorerName = null;
        if (password == 0)
        {
            node.GetName(out nint nameBstr);
            string rawName = Com.TakeBstr(nameBstr);
            name = Limits.Cap(rawName);
            if (name == rawName) explorerName = rawName;
            var pattern = Automation.Pattern<IValuePattern>(node, 10002);
            if (pattern is not null)
            {
                node.GetIsPassword(out password);
                if (password == 0)
                {
                    pattern.GetCurrentValue(out nint valueBstr);
                    value = Limits.Cap(Com.TakeBstr(valueBstr), 512);
                }
            }
        }
        bool secure = password != 0;
        ExplorerItem? item = null;
        string? itemType = null;
        if (!secure && ExplorerView.IsExplorer(target) && ExplorerRules.IsItem(role))
        {
            node.GetItemType(out nint typeName);
            string label = Limits.Cap(Com.TakeBstr(typeName));
            if (label.Length > 0) itemType = label;
            if (explorerName is not null && explorer is not null && automation.Within(node, explorer.Hwnd))
                item = explorer.Resolve(explorerName);
            itemType ??= item is null ? null : item.Folder ? "folder" : item.Extension ?? "file";
        }
        var scroll = secure ? null : Automation.Pattern<IScrollPattern>(node, 10004);
        int horizontal = 0, vertical = 0;
        scroll?.GetHorizontallyScrollable(out horizontal);
        scroll?.GetVerticallyScrollable(out vertical);
        return new(id, parentId, role, secure ? "" : name, secure ? null : value,
            new States(enabled != 0, focused != 0, secure ? null : Automation.Selected(node),
                secure ? null : Automation.Expanded(node), secure ? null : Automation.Toggle(node),
                !secure && IsDefault(node, role) ? true : null, horizontal != 0 ? true : null, vertical != 0 ? true : null),
            bounds, secure, item?.Name, item?.Extension) {
                ExplorerItem = item, ItemType = itemType,
                ExplorerNavigation = !secure && explorer is not null && item is null &&
                    IsExplorerNavigation(automation, node, target, role) ? true : null,
            };
    }

    public IElement? Child(IElement node)
    {
        walker.GetFirstChildElement(node, out nint child);
        return OwnedSibling(child);
    }

    public IElement? Sibling(IElement node)
    {
        walker.GetNextSiblingElement(node, out nint sibling);
        return OwnedSibling(sibling);
    }

    private IElement? OwnedSibling(nint pointer)
    {
        for (int skipped = 0; skipped < 32; skipped++)
        {
            if (Com.Wrap<IElement>(pointer) is not { } node) return null;
            node.GetProcessId(out int owner);
            if (owner == target.Pid) return node;
            walker.GetNextSiblingElement(node, out pointer);
        }
        if (pointer != 0)
        {
            Incomplete = true;
            Marshal.Release(pointer);
        }
        return null;
    }
}
