using System.Runtime.InteropServices;
using System.Text.Json.Serialization;

namespace Oaos.WindowsMcp;

[StructLayout(LayoutKind.Sequential)]
internal readonly record struct Rect(int Left, int Top, int Right, int Bottom)
{
    internal int Width => Right - Left;
    internal int Height => Bottom - Top;
    internal bool Visible => Width > 0 && Height > 0;
    internal Point Center => new(Left + Width / 2, Top + Height / 2);
    internal bool Contains(Point p) => p.X >= Left && p.Y >= Top && p.X < Right && p.Y < Bottom;
}

[StructLayout(LayoutKind.Sequential)]
internal readonly record struct Point(int X, int Y);

internal sealed record Window(string Id, string Title, string ProcessImage, bool Elevated, Rect Bounds, bool Available, string? AppName = null);
internal sealed record States(bool Enabled, bool Focused, bool? Selected, bool? Expanded, bool? Toggled, bool? Default = null, bool? ScrollHorizontal = null, bool? ScrollVertical = null);
internal sealed record Element(int Id, int? ParentId, string Role, string Name, string? Value, States States,
    Rect Bounds, bool Secure, string? FileName, string? Extension)
{
    public bool? NameClipped { get; init; }
    public bool? ValueClipped { get; init; }

    internal Element WithText(string name, string? value) => this with
    {
        Name = Secure ? "" : Limits.Cap(name),
        Value = Secure || value is null ? null : Limits.Cap(value, 512),
        NameClipped = !Secure && name.Length > 256 ? true : null,
        ValueClipped = !Secure && value?.Length > 512 ? true : null,
    };

    public string? ItemType { get; init; }
    public string? FileKind => ExplorerItem is { } item ? item.Shortcut ? "shortcut" : item.Folder ? "folder" : "file" : null;
    public string? ItemPath => ExplorerItem?.Identity;
    public bool? ExplorerNavigation { get; init; }
    internal ExplorerItem? ExplorerItem { get; init; }
}
internal sealed record Snapshot(string WindowId, Element[] Elements, bool Truncated);
internal sealed record Capture(string MimeType, string Png, int Width, int Height, Rect? Outline = null);
internal sealed record App(string AppId, string Name, string? Image, bool? ShortcutArguments = null);

[JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase,
    DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull)]
[JsonSerializable(typeof(Window[]))]
[JsonSerializable(typeof(Rect))]
[JsonSerializable(typeof(Snapshot))]
[JsonSerializable(typeof(Capture))]
[JsonSerializable(typeof(App[]))]
[JsonSerializable(typeof(System.Text.Json.Nodes.JsonNode))]
internal partial class WireJson : JsonSerializerContext;

internal sealed class Refusal(string code, string message) : Exception(message)
{
    internal string Code { get; } = code;
    internal static Refusal Stale() => new("stale-element", "The window or element changed. Bring the window forward and take a new snapshot.");
    internal static Refusal Secure() => new("secure-field", "Enter passwords and other secure input yourself in the target window.");
    internal static Refusal Unavailable() => new("not-allowed", "Windows did not allow this action. Check the target window and try again.");
    internal static Refusal Invalid() => new("invalid-arguments", "The tool arguments are invalid. Use the fields and values in tools/list.");
}

internal static class Limits
{
    internal const int WindowCount = 128;
    internal const int AppCount = 512;
    internal const int ElementCount = 160;
    internal const int ElementDepth = 12;
    internal const int TextLength = 2000;
    internal static string Cap(string? value, int max = 256) => (value ?? "")[..Math.Min(max, value?.Length ?? 0)];
}
