using System.Text;
using System.Text.Json.Nodes;

namespace Oaos.WindowsMcp;

internal static class WindowReads
{
    internal const int TextLimit = 6_000;
    internal const int RowLimit = 12;
    internal const int ColumnLimit = 8;
    internal const int CellLimit = 120;

    internal static JsonObject Text(JsonArray elements, bool truncated, string source)
    {
        int? document = null;
        if (source == "article")
        {
            document = elements.OfType<JsonObject>().FirstOrDefault(row => (string?)row["role"] == "document")?["id"]?.GetValue<int>();
            if (document is null) throw new Refusal("document-unavailable", "This window did not expose a readable accessibility document.");
        }
        var included = new HashSet<int>();
        var text = new StringBuilder();
        string? prior = null;
        foreach (var row in elements.OfType<JsonObject>())
        {
            int id = row["id"]!.GetValue<int>();
            if (document is not null && id != document &&
                (!row.TryGetPropertyValue("parentId", out var parent) || parent is null || !included.Contains(parent.GetValue<int>()))) continue;
            included.Add(id);
            if (row["secure"]?.GetValue<bool>() != false) continue;
            string? value = (string?)row["value"];
            if (row[value is null ? "nameClipped" : "valueClipped"]?.GetValue<bool>() == true) truncated = true;
            string? line = (value ?? (string?)row["name"])?.Trim();
            if (string.IsNullOrEmpty(line) || line == prior) continue;
            if (text.Length + line.Length + (text.Length > 0 ? 1 : 0) > TextLimit)
            {
                truncated = true;
                break;
            }
            if (text.Length > 0) text.Append('\n');
            text.Append(line);
            prior = line;
        }
        return TextResult(text.ToString(), source, truncated);
    }

    internal static JsonObject TextResult(string text, string source, bool truncated = false) => new()
    {
        ["source"] = source, ["text"] = Limits.Cap(text, TextLimit), ["truncated"] = truncated || text.Length > TextLimit,
    };

    internal static JsonObject Grid(int rowCount, int columnCount, Func<int, int, string?> cell)
    {
        bool truncated = rowCount > RowLimit || columnCount > ColumnLimit;
        var rows = new JsonArray();
        for (int row = 0; row < Math.Min(rowCount, RowLimit); row++)
        {
            var cells = new JsonArray();
            for (int column = 0; column < Math.Min(columnCount, ColumnLimit); column++)
            {
                string? value = cell(row, column);
                if (value is not null && value.Length > CellLimit) truncated = true;
                cells.Add((JsonNode?)JsonValue.Create(value is null ? null : Limits.Cap(value, CellLimit)));
            }
            rows.Add((JsonNode)cells);
        }
        return new JsonObject { ["rows"] = rows, ["truncated"] = truncated };
    }
}
