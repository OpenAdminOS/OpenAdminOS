using System.Runtime.InteropServices;
using System.Runtime.InteropServices.Marshalling;
using System.Text;

namespace Oaos.WindowsMcp;

internal sealed record ExplorerItem(string Name, string? Extension, bool Folder, bool Shortcut, string Identity);

internal static class ExplorerRules
{
    // Keep these lists in sync with desktop-policy.ts. The host owns typed confirmation.
    internal static readonly HashSet<string> ScriptExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".ps1", ".psm1", ".bat", ".cmd", ".vbs", ".vbe", ".js", ".jse", ".wsf", ".wsh", ".hta", ".msc", ".reg", ".scr"
    };
    internal static readonly HashSet<string> ExecutableExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".exe", ".msi", ".msix", ".appx", ".com"
    };
    private static readonly HashSet<string> ShortcutExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".lnk", ".url", ".pif"
    };

    internal static bool IsItem(string role) => role is "list-item" or "data-item";

    internal static ExplorerItem RequireOpenable(Element element)
    {
        if (!IsItem(element.Role) || string.IsNullOrWhiteSpace(element.Name) ||
            element.ExplorerItem is not { } item || string.IsNullOrWhiteSpace(item.Name))
            throw new Refusal("not-allowed", "Windows could not identify this Explorer item. Open it yourself or take a new snapshot.");
        if (item.Shortcut || (!item.Folder && item.Extension is { } link && ShortcutExtensions.Contains(link)))
            throw new Refusal("shortcut-blocked", "Shortcuts cannot be opened by Windows MCP. Open it yourself if you trust it.");
        if (!item.Folder && item.Extension is { } extension && ScriptExtensions.Contains(extension))
            throw new Refusal("script-blocked", "Script files cannot be opened by Windows MCP. Open it yourself if you trust it.");
        return item;
    }
}

[StructLayout(LayoutKind.Sequential)]
internal readonly struct ShellIndex(int index)
{
    private readonly ushort type = 3; // VT_I4
    private readonly ushort reserved1, reserved2, reserved3;
    private readonly nint value = index;
    private readonly nint padding;
}

[GeneratedComInterface, Guid("85cb6900-4d95-11cf-960c-0080c7f4ee85")]
internal partial interface IShellWindows
{
    void UnusedGetTypeInfoCount();
    void UnusedGetTypeInfo();
    void UnusedGetIdsOfNames();
    void UnusedInvoke();
    void GetCount(out int count);
    [PreserveSig] int Item(ShellIndex index, out nint window);
}

[GeneratedComInterface, Guid("0002df05-0000-0000-c000-000000000046")]
internal partial interface IExplorerWindow
{
    void UnusedGetTypeInfoCount();
    void UnusedGetTypeInfo();
    void UnusedGetIdsOfNames();
    void UnusedInvoke();
    void UnusedGoBack();
    void UnusedGoForward();
    void UnusedGoHome();
    void UnusedGoSearch();
    void UnusedNavigate();
    void UnusedRefresh();
    void UnusedRefresh2();
    void UnusedStop();
    void UnusedGetApplication();
    void UnusedGetParent();
    void UnusedGetContainer();
    void UnusedGetDocument();
    void UnusedGetTopLevelContainer();
    void UnusedGetType();
    void UnusedGetLeft();
    void UnusedPutLeft();
    void UnusedGetTop();
    void UnusedPutTop();
    void UnusedGetWidth();
    void UnusedPutWidth();
    void UnusedGetHeight();
    void UnusedPutHeight();
    void UnusedGetLocationName();
    void UnusedGetLocationUrl();
    void UnusedGetBusy();
    void UnusedQuit();
    void UnusedClientToWindow();
    void UnusedPutProperty();
    void UnusedGetProperty();
    void UnusedGetName();
    [PreserveSig] int GetHwnd(out nint hwnd);
}

[GeneratedComInterface, Guid("6d5140c1-7436-11ce-8034-00aa006009fa")]
internal partial interface IShellServiceProvider
{
    [PreserveSig] int QueryService(in Guid service, in Guid iid, out nint result);
}

[GeneratedComInterface, Guid("000214e2-0000-0000-c000-000000000046")]
internal partial interface IShellBrowser
{
    void UnusedGetWindow();
    void UnusedContextSensitiveHelp();
    void UnusedInsertMenus();
    void UnusedSetMenu();
    void UnusedRemoveMenus();
    void UnusedSetStatusText();
    void UnusedEnableModeless();
    void UnusedTranslateAccelerator();
    void UnusedBrowseObject();
    void UnusedGetViewStateStream();
    void UnusedGetControlWindow();
    void UnusedSendControlMsg();
    [PreserveSig] int QueryActiveShellView(out nint view);
}

[GeneratedComInterface, Guid("1af3a467-214f-4298-908e-06b03e0b39f9")]
internal partial interface IShellFolderView
{
    void UnusedGetCurrentViewMode();
    void UnusedSetCurrentViewMode();
    void UnusedGetFolder();
    void UnusedItem();
    void ItemCount(uint flags, out int count);
    void UnusedItems();
    void UnusedGetSelectionMarkedItem();
    void GetFocusedItem(out int index);
    void UnusedGetItemPosition();
    void UnusedGetSpacing();
    void UnusedGetDefaultSpacing();
    void UnusedGetAutoArrange();
    void UnusedSelectItem();
    void UnusedSelectAndPositionItems();
    void UnusedSetGroupBy();
    void UnusedGetGroupBy();
    void UnusedSetViewProperty();
    void UnusedGetViewProperty();
    void UnusedSetTileViewProperties();
    void UnusedSetExtendedTileViewProperties();
    void UnusedSetText();
    void UnusedSetCurrentFolderFlags();
    void UnusedGetCurrentFolderFlags();
    void UnusedGetSortColumnCount();
    void UnusedSetSortColumns();
    void UnusedGetSortColumns();
    void GetItem(int index, in Guid iid, out nint item);
    void UnusedGetVisibleItem();
    void GetSelectedItem(int start, out int index);
}

internal sealed class ExplorerView(nint hwnd, IShellFolderView view)
{
    private const uint LocalServer = 4;
    private const uint Selection = 1;
    private const uint AllView = 2;
    private const uint Folder = 0x20000000;
    private const uint Link = 0x00010000;
    private const uint DesktopAbsoluteParsing = 0x80028000;
    private const uint FileSystemPath = 0x80058000;
    private static readonly Guid TopLevelBrowser = new("4c96be40-915c-11cf-99d3-00aa004ae837");
    private readonly Dictionary<string, (ExplorerItem Item, int Index)?> items = new(StringComparer.Ordinal);

    internal nint Hwnd { get; } = hwnd;

    internal static bool IsExplorer(Target target) => target.Image.Equals("explorer.exe", StringComparison.OrdinalIgnoreCase);

    internal static ExplorerView? Read(Target target)
    {
        try
        {
            var windows = Com.Create<IShellWindows>(new Guid("9ba05972-f6a8-11cf-a442-00a0c90a8f39"), typeof(IShellWindows).GUID, LocalServer);
            windows.GetCount(out int count);
            if (count > 128) return null;
            var browserId = typeof(IShellBrowser).GUID;
            nint hwnd = FindVisibleView(target);
            if (hwnd == 0) return null;
            IShellFolderView? match = null;
            for (int i = 0; i < count; i++)
            {
                if (windows.Item(new(i), out nint window) != 0 ||
                    Com.Wrap<object>(window) is not IExplorerWindow entry ||
                    entry.GetHwnd(out nint top) < 0 || top != target.Hwnd)
                    continue;
                if (match is not null) return null;
                if (entry is not IShellServiceProvider service ||
                    service.QueryService(in TopLevelBrowser, in browserId, out nint browser) < 0 ||
                    Com.Wrap<object>(browser) is not IShellBrowser shell ||
                    shell.QueryActiveShellView(out nint pointer) < 0 ||
                    Com.Wrap<object>(pointer) is not IShellFolderView folder)
                    return null;
                match = folder;
            }
            if (match is null || FindVisibleView(target) != hwnd) return null;
            var explorer = new ExplorerView(hwnd, match);
            return explorer.ReadItems() && FindVisibleView(target) == hwnd ? explorer : null;
        }
        catch (COMException) { return null; }
    }

    private static nint FindVisibleView(Target target)
    {
        nint match = 0;
        var className = new StringBuilder(64);
        Win32.EnumChildWindows(target.Hwnd, (child, _) =>
        {
            if (!Win32.IsWindowVisible(child) || Win32.GetClassName(child, className, className.Capacity) == 0 ||
                !className.ToString().Equals("SHELLDLL_DefView", StringComparison.Ordinal)) return true;
            if (match != 0)
            {
                match = 0;
                return false;
            }
            match = child;
            return true;
        }, 0);
        return match;
    }

    private bool ReadItems()
    {
        view.ItemCount(AllView, out int count);
        if (count < 0 || count > 2048) return false;
        var itemId = typeof(IShellItem).GUID;
        for (int i = 0; i < count; i++)
        {
            view.GetItem(i, in itemId, out nint pointer);
            if (Com.Wrap<IShellItem>(pointer) is not { } item) return false;
            item.GetDisplayName(0, out nint displayPointer);
            string display = Com.TakeString(displayPointer);
            if (string.IsNullOrWhiteSpace(display)) continue;
            // Keep unresolved rows in the map so they still make duplicate display names ambiguous.
            var resolved = ReadItem(item, display);
            if (!items.TryAdd(display, resolved is null ? null : (resolved, i))) items[display] = null;
        }
        return true;
    }

    private static ExplorerItem? ReadItem(IShellItem item, string display)
    {
        try
        {
            item.GetAttributes(Folder | Link, out uint attributes);
            bool folder = (attributes & Folder) != 0;
            bool shortcut = (attributes & Link) != 0;
            item.GetDisplayName(folder ? DesktopAbsoluteParsing : FileSystemPath, out nint path);
            string identity = Com.TakeString(path);
            string name = folder ? display : Path.GetFileName(identity);
            if (string.IsNullOrWhiteSpace(identity) || string.IsNullOrWhiteSpace(name)) return null;
            string extension = folder ? "" : Path.GetExtension(name);
            return new(name, extension.Length == 0 ? null : extension, folder, shortcut, identity);
        }
        catch (COMException) { return null; }
    }

    internal ExplorerItem? Resolve(string display) => items.GetValueOrDefault(display)?.Item;

    internal bool IsSoleKeyTarget(string display)
    {
        if (items.GetValueOrDefault(display) is not { } match) return false;
        try
        {
            view.GetFocusedItem(out int focused);
            view.ItemCount(Selection, out int selected);
            if (focused != match.Index || selected < 0 || selected > 1) return false;
            if (selected == 0) return true;
            view.GetSelectedItem(-1, out int index);
            return index == focused;
        }
        catch (COMException) { return false; }
    }
}
