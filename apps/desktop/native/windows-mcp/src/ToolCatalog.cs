using System.Text.Json;
using System.Text.Json.Nodes;

namespace Oaos.WindowsMcp;

internal static class ToolCatalog
{
    private sealed record Field(string Name, string Type, bool Optional = false, int Max = 0, string[]? Choices = null, int Minimum = 1);
    private sealed record Tool(string Description, params Field[] Fields);

    private static readonly Field Window = new("windowId", "string", Max: 80);
    private static readonly Field Element = new("elementId", "integer");
    private static readonly Dictionary<string, Tool> Tools = new()
    {
        ["desktop_list_windows"] = new("List visible top-level windows."),
        ["desktop_list_displays"] = new("List active displays, work areas and scaling."),
        ["desktop_list_processes"] = new("List process IDs and application identifiers for available visible windows."),
        ["desktop_batch"] = new("Read up to three distinct views from one fresh window snapshot.", Window,
            new("reads", "array", Choices: DesktopExtras.BatchReads)),
        ["desktop_file_dialog"] = new("Inspect a standard file dialog using the dialog window ID from desktop_list_windows.", Window),
        ["desktop_shortcut"] = new("Send Find or Select All to the focused safe window.", Window,
            new("action", "string", Choices: DesktopExtras.Shortcuts)),
        ["desktop_clipboard"] = new("Read or replace plain clipboard text with explicit permission.", Window,
            new("action", "string", Choices: ["read", "write"]), new("text", "string", true, DesktopExtras.ClipboardLimit)),
        ["desktop_window"] = new("Request a window state or bounds change, or ask the app to close the window.", Window,
            new("action", "string", Choices: WindowManagement.Actions),
            new("x", "integer", true, Minimum: -WindowManagement.CoordinateLimit),
            new("y", "integer", true, Minimum: -WindowManagement.CoordinateLimit),
            new("width", "integer", true), new("height", "integer", true)),
        ["desktop_snapshot"] = new("Read the accessibility tree of one window, optionally using an earlier snapshot as a diff base.",
            Window, new("parentElementId", "integer", true), new("maxDepth", "integer", true),
            new("mode", "string", true, Choices: ["full", "auto", "diff"]), new("baseSnapshotId", "string", true, 80)),
        ["desktop_find"] = new("Find elements in a fresh snapshot.", Window,
            new("text", "string", true, 256), new("role", "string", true, 80),
            new("parentElementId", "integer", true), new("maxDepth", "integer", true),
            new("match", "string", true, Choices: ["contains", "exact", "regex"]), new("timeoutMs", "integer", true)),
        ["desktop_wait"] = new("Wait up to three seconds for a matching accessibility element to appear or disappear.", Window,
            new("text", "string", true, 256), new("role", "string", true, 80),
            new("condition", "string", true, Choices: ["present", "absent"]), new("timeoutMs", "integer", true)),
        ["desktop_read"] = new("Read accessible text, an accessible document, or locally recognized window text.", Window,
            new("parentElementId", "integer", true), new("source", "string", true, Choices: ["accessibility", "article", "ocr"])),
        ["desktop_read_table"] = new("Read cells from an accessible table or grid identified in the latest snapshot.", Window, Element),
        ["desktop_capture"] = new("Capture a window or a window-relative region, with an optional element outline.", Window,
            new("outline", "integer", true), new("x", "integer", true, Minimum: 0), new("y", "integer", true, Minimum: 0),
            new("width", "integer", true), new("height", "integer", true)),
        ["desktop_focus"] = new("Bring an available window forward.", Window),
        ["desktop_invoke"] = new("Activate the selected enabled element.", Window, Element),
        ["desktop_select"] = new("Select an enabled choice using its accessibility selection control.", Window, Element),
        ["desktop_type"] = new("Enter text in a non-secure field. With clearFirst, replace and verify the whole value.", Window, Element,
            new("text", "string", Max: Limits.TextLength), new("clearFirst", "boolean", true)),
        ["desktop_key"] = new("Send one allowed key to the target window.", Window,
            new("key", "string", Choices: KeyRules.Keys.Keys.ToArray()), new("confirmedElementId", "integer", true)),
        ["desktop_scroll"] = new("Scroll the target window or an element.", Window, Element with { Optional = true },
            new("direction", "string", Choices: ["up", "down", "left", "right"])),
        ["desktop_list_apps"] = new("List available Start-menu apps."),
        ["desktop_launch"] = new("Launch an available Start-menu app.", new Field("appId", "string", Max: 512)),
    };

    internal static IEnumerable<string> Names => Tools.Keys;

    internal static bool IsWindowMutation(string name) =>
        name is "desktop_focus" or "desktop_invoke" or "desktop_select" or "desktop_type" or "desktop_key" or "desktop_scroll" or "desktop_window"
            or "desktop_shortcut" or "desktop_clipboard";

    internal static JsonObject List(IReadOnlySet<string>? enabled = null)
    {
        var tools = new JsonArray();
        foreach (var (name, tool) in Tools)
        {
            if (enabled is not null && !enabled.Contains(name)) continue;
            bool readOnly = !IsWindowMutation(name) && name != "desktop_launch";
            var properties = new JsonObject();
            var required = new JsonArray();
            foreach (var field in tool.Fields)
            {
                var property = new JsonObject { ["type"] = field.Type };
                if (field.Max > 0) property["maxLength"] = field.Max;
                if (field.Type == "integer")
                {
                    property["minimum"] = field.Minimum;
                    if (name == "desktop_window") property["maximum"] = WindowManagement.CoordinateLimit;
                    if (field.Name == "maxDepth") property["maximum"] = Limits.ElementDepth;
                    if (field.Name == "timeoutMs") property["maximum"] = 3_000;
                }
                if (field.Choices is { } choices)
                {
                    var values = new JsonArray(choices.Select(choice => (JsonNode?)JsonValue.Create(choice)).ToArray());
                    if (field.Type == "array")
                    {
                        property["items"] = new JsonObject { ["type"] = "string", ["enum"] = values };
                        property["minItems"] = 1;
                        property["maxItems"] = 3;
                        property["uniqueItems"] = true;
                    }
                    else property["enum"] = values;
                }
                properties[field.Name] = property;
                if (!field.Optional) required.Add((JsonNode?)JsonValue.Create(field.Name));
            }
            tools.Add((JsonNode)new JsonObject
            {
                ["name"] = name,
                ["description"] = tool.Description,
                ["annotations"] = new JsonObject
                {
                    ["readOnlyHint"] = readOnly,
                    ["destructiveHint"] = !readOnly && name is not ("desktop_focus" or "desktop_scroll" or "desktop_launch"),
                    ["idempotentHint"] = readOnly || name == "desktop_focus",
                    ["openWorldHint"] = true
                },
                ["inputSchema"] = new JsonObject
                {
                    ["type"] = "object", ["properties"] = properties,
                    ["required"] = required, ["additionalProperties"] = false
                }
            });
        }
        return new JsonObject { ["tools"] = tools };
    }

    internal static void Validate(string name, JsonElement args, bool liveCheck = false)
    {
        var fields = Tools[name].Fields;
        if (fields.Length == 0 && args.ValueKind == JsonValueKind.Undefined) return;
        if (args.ValueKind != JsonValueKind.Object) throw Refusal.Invalid();
        var seen = new HashSet<string>();
        foreach (var property in args.EnumerateObject())
            if (!seen.Add(property.Name) || !fields.Any(field => field.Name == property.Name)) throw Refusal.Invalid();
        foreach (var field in fields)
        {
            if (field.Type == "array") continue; // The batch parser validates its complete read list.
            if (field.Type == "integer" && name != "desktop_window" && (name != "desktop_capture" || field.Name == "outline"))
                args.Number(field.Name, field.Optional);
            else if (field.Type == "integer") continue; // WindowManagement validates all four bounds together.
            else if (field.Type == "boolean")
            {
                var kind = args.Get(field.Name).ValueKind;
                if (kind is not (JsonValueKind.True or JsonValueKind.False) &&
                    !(field.Optional && kind == JsonValueKind.Undefined)) throw Refusal.Invalid();
            }
            else
            {
                string? value = args.Text(field.Name, field.Max > 0 ? field.Max : 32, field.Optional);
                if (value is not null && field.Choices is { } choices && !choices.Contains(value) &&
                    !(liveCheck && name == "desktop_key" && field.Name == "key" && value == KeyRules.LiveCheckClose))
                    throw Refusal.Invalid();
            }
        }
        if (name == "desktop_window") WindowManagement.Bounds(args, args.Text("action", 32)!);
        if (name == "desktop_capture") DesktopExtras.Region(args);
        if (name == "desktop_batch") DesktopExtras.Batch(args);
        if (name == "desktop_clipboard") DesktopExtras.ValidateClipboard(args);
        if (name == "desktop_read" && args.Text("source", 16, true) == "ocr" && args.Number("parentElementId", true) is not null)
            throw Refusal.Invalid();
        if (name is "desktop_find" or "desktop_snapshot" or "desktop_wait")
            _ = new SnapshotQuery(args, find: name != "desktop_snapshot", wait: name == "desktop_wait");
    }
}

internal static class KeyRules
{
    internal const string LiveCheckClose = "Alt+F4";

    internal static bool AllowsLiveCheckClose(bool liveCheck, string key, string image, bool launchedHere) =>
        liveCheck && key == LiveCheckClose && IsLiveCheckImage(image) && launchedHere;

    internal static bool IsLiveCheckImage(string? image) =>
        string.Equals(image, "notepad.exe", StringComparison.OrdinalIgnoreCase);

    internal static readonly IReadOnlyDictionary<string, ushort> Keys = new Dictionary<string, ushort>(StringComparer.Ordinal)
    {
        ["Enter"] = 0x0d, ["Tab"] = 0x09, ["Shift+Tab"] = 0x09, ["Escape"] = 0x1b,
        ["Left"] = 0x25, ["Up"] = 0x26, ["Right"] = 0x27, ["Down"] = 0x28,
        ["Home"] = 0x24, ["End"] = 0x23, ["PageUp"] = 0x21, ["PageDown"] = 0x22,
        ["Space"] = 0x20, ["Delete"] = 0x2e, ["Backspace"] = 0x08,
    };
}
