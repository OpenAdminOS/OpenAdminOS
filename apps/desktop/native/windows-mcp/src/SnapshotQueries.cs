using System.Diagnostics;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Oaos.WindowsMcp;

internal sealed class SnapshotQuery(JsonElement args, bool find)
{
    internal int? Parent { get; } = args.Number("parentElementId", true);
    internal int? Depth { get; } = args.Number("maxDepth", true);
    internal string? Mode { get; } = find ? null : args.Text("mode", 16, true);
    internal string? BaseId { get; } = find ? null : args.Text("baseSnapshotId", 80, true);
    private readonly string? text = find ? args.Text("text", 256, true) : null;
    private readonly string? role = find ? args.Text("role", 80, true) : null;
    private readonly string? match = find ? args.Text("match", 16, true) : null;
    private readonly int? timeout = find ? args.Number("timeoutMs", true) ??
        (args.Text("match", 16, true) == "regex" ? 2_000 : (int?)null) : null;
    private readonly long started = Stopwatch.GetTimestamp();

    internal bool Incremental => Mode is "auto" or "diff";
    internal bool Scoped => Parent.HasValue || Depth.HasValue;

    internal void Validate()
    {
        if (Depth > Limits.ElementDepth || timeout > 3_000 || (match is not null && text is null) ||
            (BaseId is not null && !Incremental) || (Incremental && Scoped)) throw Refusal.Invalid();
    }

    internal void CheckTime()
    {
        if (timeout is int milliseconds && Stopwatch.GetElapsedTime(started).TotalMilliseconds >= milliseconds)
            throw TimedOut();
    }

    internal Element[] Select(Element[] nodes)
    {
        var regex = Pattern();
        var selected = new List<Element>();
        foreach (var node in nodes)
        {
            CheckTime();
            if (role is not null && !node.Role.Equals(role, StringComparison.OrdinalIgnoreCase)) continue;
            if (text is null || Matches(node.Name) || (node.Value is { } value && Matches(value))) selected.Add(node);
        }
        CheckTime();
        return selected.ToArray();

        bool Matches(string value)
        {
            try
            {
                return regex is not null ? regex.IsMatch(value)
                    : match == "exact" ? value.Equals(text, StringComparison.OrdinalIgnoreCase)
                    : value.Contains(text!, StringComparison.OrdinalIgnoreCase);
            }
            catch (RegexMatchTimeoutException) { throw TimedOut(); }
        }
    }

    private Regex? Pattern()
    {
        if (match != "regex") return null;
        try { return new Regex(text!, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(50)); }
        catch (ArgumentException) { throw new Refusal("invalid-regex", "Use a valid regular expression in desktop_find."); }
    }

    private static Refusal TimedOut() => new("find-timeout", "The accessibility search timed out. Use a smaller subtree, lower depth or a simpler search.");
}

internal sealed record SnapshotBaseline(string WindowId, string Id, JsonArray Rows)
{
    internal JsonObject? Diff(string baselineId, JsonArray current)
    {
        if (baselineId != Id || Rows.Count == 0 || current.Count == 0) return null;
        int offset = current[0]!["id"]!.GetValue<int>() - Rows[0]!["id"]!.GetValue<int>();
        var patches = new JsonArray();
        for (int i = 0; i < current.Count; i++)
        {
            if (i < Rows.Count)
            {
                var previous = Rows[i]!.DeepClone();
                previous["id"] = previous["id"]!.GetValue<int>() + offset;
                if (previous["parentId"] is JsonNode parent) previous["parentId"] = parent.GetValue<int>() + offset;
                if (JsonNode.DeepEquals(previous, current[i])) continue;
            }
            patches.Add((JsonNode)new JsonObject { ["index"] = i, ["element"] = current[i]!.DeepClone() });
        }
        return new JsonObject
        {
            ["baseSnapshotId"] = Id, ["idOffset"] = offset, ["elementCount"] = current.Count, ["patches"] = patches
        };
    }
}
