namespace Oaos.WindowsMcp;

internal sealed record CliOptions(
    bool RequireHost = false, IReadOnlySet<string>? EnabledTools = null, string? AuditLogPath = null,
    bool ShowVersion = false, bool ShowHelp = false)
{
    internal const string Name = "oaos-windows-mcp";
    internal const string Version = "0.1.0";
    internal const string Usage =
        "Usage: oaos-windows-mcp [serve] (--host | --tools <csv> [--exclude-tools <csv>] --audit-log <path> | --version | --help)\n" +
        "Env: OAOS_MCP_TOOLS, OAOS_MCP_EXCLUDE_TOOLS, OAOS_MCP_AUDIT_LOG";

    internal static CliOptions Parse(string[] args, Func<string, string?> environment)
    {
        bool host = false, version = false, help = false;
        string? include = null, exclude = null, audit = null;
        for (int i = args.FirstOrDefault() == "serve" ? 1 : 0; i < args.Length; i++)
        {
            string flag = args[i];
            switch (flag)
            {
                case "--host": host = true; break;
                case "--version" or "-v": version = true; break;
                case "--help" or "-h": help = true; break;
                case "--tools": include = Value(); break;
                case "--exclude-tools": exclude = Value(); break;
                case "--audit-log": audit = Value(); break;
                default: throw new ArgumentException($"Unknown argument '{flag}'.");
            }

            string Value()
            {
                if (++i == args.Length || args[i].StartsWith('-') || string.IsNullOrWhiteSpace(args[i]))
                    throw new ArgumentException($"{flag} requires a value.");
                return args[i];
            }
        }

        if (host && (include is not null || exclude is not null || audit is not null))
            throw new ArgumentException("--host cannot be combined with --tools, --exclude-tools or --audit-log.");
        if (host || version || help) return new CliOptions(host, ShowVersion: version, ShowHelp: help);

        include ??= NonBlank(environment("OAOS_MCP_TOOLS"));
        exclude ??= NonBlank(environment("OAOS_MCP_EXCLUDE_TOOLS"));
        audit ??= NonBlank(environment("OAOS_MCP_AUDIT_LOG"));
        var allowed = ToolNames(include);
        var denied = ToolNames(exclude);
        var enabled = ToolCatalog.Names.Where(name => allowed.Contains(name) && !denied.Contains(name))
            .ToHashSet(StringComparer.Ordinal);
        if (enabled.Count == 0)
            throw new ArgumentException("Standalone mode requires at least one enabled tool. Set --tools or OAOS_MCP_TOOLS and check exclusions.");
        if (audit is null)
            throw new ArgumentException("Standalone mode requires a local audit log. Set --audit-log or OAOS_MCP_AUDIT_LOG to a writable file path.");
        return new CliOptions(EnabledTools: enabled, AuditLogPath: audit);
    }

    private static string? NonBlank(string? value) => string.IsNullOrWhiteSpace(value) ? null : value;

    private static HashSet<string> ToolNames(string? csv)
    {
        var names = (csv ?? "").Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);
        var unknown = names.Except(ToolCatalog.Names, StringComparer.OrdinalIgnoreCase).ToArray();
        if (unknown.Length != 0)
            throw new ArgumentException($"Unknown tool(s): {string.Join(", ", unknown)}. Valid tools: {string.Join(", ", ToolCatalog.Names)}.");
        return names;
    }
}
