using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Oaos.WindowsMcp;

internal sealed class SnapshotQuery
{
    internal int? Parent { get; }
    internal int? Depth { get; }
    internal string? Mode { get; }
    internal string? BaseId { get; }
    private readonly string? text;
    private readonly string? role;
    private readonly string? match;
    private readonly int? timeout;
    private readonly Regex? regex;
    private readonly bool wait;
    private readonly long started = Stopwatch.GetTimestamp();

    internal bool Incremental => Mode is "auto" or "diff";

    internal SnapshotQuery(JsonElement args, bool find, bool wait = false)
    {
        this.wait = wait;
        Parent = args.Number("parentElementId", true);
        Depth = args.Number("maxDepth", true);
        if (find)
        {
            text = args.Text("text", 256, true);
            role = args.Text("role", 80, true);
            match = args.Text("match", 16, true);
            timeout = args.Number("timeoutMs", true) ?? (wait || match == "regex" ? 2_000 : (int?)null);
        }
        else
        {
            Mode = args.Text("mode", 16, true);
            BaseId = args.Text("baseSnapshotId", 80, true);
        }
        if (Depth > Limits.ElementDepth || timeout > 3_000 || (wait && string.IsNullOrWhiteSpace(text) && string.IsNullOrWhiteSpace(role)) ||
            (match is not null && text is null) ||
            (BaseId is not null && !Incremental) || (Incremental && (Parent.HasValue || Depth.HasValue))) throw Refusal.Invalid();
        if (match == "regex")
        {
            try { regex = new Regex(text!, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(50)); }
            catch (ArgumentException) { throw new Refusal("invalid-regex", "Use a valid regular expression in desktop_find."); }
        }
    }

    internal void CheckTime()
    {
        if (timeout is int milliseconds && Stopwatch.GetElapsedTime(started).TotalMilliseconds >= milliseconds)
            throw TimedOut();
    }

    internal static JsonObject WaitFor(bool absent, Action checkTime, Func<JsonObject> read, Action pause)
    {
        while (true)
        {
            checkTime();
            try
            {
                var snapshot = read();
                bool found = snapshot["elements"]!.AsArray().Count > 0;
                if (absent ? !found && snapshot["truncated"]!.GetValue<bool>() == false : found) return snapshot;
            }
            catch (Refusal error) when (error.Code == "stale-element") { }
            catch (COMException error) when (error.HResult == unchecked((int)0x80040201)) { }
            pause();
        }
    }

    internal (Element[] Rows, bool TextClipped) Select(Element[] nodes)
    {
        var selected = new List<Element>();
        bool clipped = false;
        foreach (var node in nodes)
        {
            CheckTime();
            if (role is not null && !node.Role.Equals(role, StringComparison.OrdinalIgnoreCase)) continue;
            // Track clipping before filtering, including when the only match is beyond the cap.
            if (text is not null && (node.NameClipped == true || node.ValueClipped == true)) clipped = true;
            if (text is null || Matches(node.Name, node.NameClipped) ||
                (node.Value is { } value && Matches(value, node.ValueClipped))) selected.Add(node);
        }
        CheckTime();
        return (selected.ToArray(), clipped);

        bool Matches(string value, bool? shortened)
        {
            if (shortened == true && match is "exact" or "regex") return false;
            try
            {
                return regex is not null ? regex.IsMatch(value)
                    : match == "exact" ? value.Equals(text, StringComparison.OrdinalIgnoreCase)
                    : value.Contains(text!, StringComparison.OrdinalIgnoreCase);
            }
            catch (RegexMatchTimeoutException) { throw TimedOut(); }
        }
    }

    private Refusal TimedOut() => wait
        ? new("wait-timeout", "The requested element state was not confirmed in time. Check the window or take a fresh snapshot before trying again.")
        : new("find-timeout", "The accessibility search timed out. Use a smaller subtree, lower depth or a simpler search.");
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
