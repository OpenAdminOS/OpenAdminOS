using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Oaos.WindowsMcp;

internal sealed record Hello(string Nonce, string[] BlockedApps, int ParentPid, bool LiveCheck, bool IsStandalone = false)
{
    internal static Hello Standalone() => new("", [], 0, false, IsStandalone: true);

    internal static bool LiveCheckEnabled(string? environment, JsonElement flag) =>
        environment == "1" && flag.ValueKind == JsonValueKind.True;
}

internal interface IDesktop : IDisposable
{
    JsonNode? Call(string name, JsonElement args, string? expectedImage = null);
    void ReviewPending(bool pending);
    void Overlay(string? windowId);
}

internal sealed class Protocol(Func<string?> readLine, TextWriter output, Func<Hello, IDesktop> start, CliOptions? options = null)
{
    private const int RequestLimit = 64 * 1024;
    private static readonly Dictionary<string, int> LogLevels = new(StringComparer.Ordinal)
    {
        ["debug"] = 0, ["info"] = 1, ["notice"] = 2, ["warning"] = 3,
        ["error"] = 4, ["critical"] = 5, ["alert"] = 6, ["emergency"] = 7
    };
    private readonly object outputLock = new();
    private volatile Hello? hello;
    private readonly CliOptions config = options ?? new CliOptions();
    private readonly AuditLog? audit = options?.AuditLogPath is { } path ? new AuditLog(path) : null;
    private bool auditFailed;
    private int minLogLevel;
    private bool initialized;
    private volatile bool ready;
    private IDesktop? desktop;

    internal Protocol(TextReader input, TextWriter output, Func<Hello, IDesktop> start, CliOptions? options = null)
        : this(() => ReadLine(input), output, start, options) { }

    internal void Run()
    {
        try
        {
            while (readLine() is { } line)
            {
                JsonNode? id = null;
                try
                {
                    using var document = JsonDocument.Parse(line);
                    var root = document.RootElement;
                    if (root.Get("id") is { ValueKind: JsonValueKind.String or JsonValueKind.Number } requestId)
                        id = JsonNode.Parse(requestId.GetRawText());
                    if (Handle(root, id)) break;
                }
                catch (JsonException)
                {
                    SendError(id, -32700, "invalid-json", "Send one valid JSON object per line.");
                    if (hello is null && config.RequireHost) break;
                }
                catch (Refusal e)
                {
                    int code = e.Code == "unknown-tool" || (hello?.IsStandalone == true && e.Code == "invalid-arguments")
                        ? -32602 : -32000;
                    SendError(id, code, e.Code, e.Message);
                    if (hello is null && config.RequireHost) break;
                }
                catch (Exception e) when (e is not IOException)
                {
                    SendError(id, -32000, "not-allowed", Refusal.Unavailable().Message);
                }
            }
        }
        finally
        {
            desktop?.Dispose();
        }
    }

    internal static string? ReadLine(TextReader input)
    {
        var line = new StringBuilder();
        bool tooLong = false;
        int next;
        while ((next = input.Read()) >= 0 && next != '\n')
        {
            if (line.Length < RequestLimit) line.Append((char)next);
            else tooLong = true;
        }
        if (next < 0) return null;
        return tooLong ? "" : line.ToString();
    }

    private bool Handle(JsonElement root, JsonNode? id)
    {
        string? method = root.Get("method").AsString();
        if (hello is null && !config.RequireHost)
        {
            if (root.Get("oaos").AsString() == "hello" || method != "initialize" || root.Get("jsonrpc").AsString() != "2.0" || id is null)
            {
                SendError(id, -32600, "not-initialized", "Send a JSON-RPC 2.0 initialize request first.");
                return true;
            }
            var connection = Hello.Standalone();
            desktop = start(connection);
            hello = connection;
        }
        else if (hello is null)
        {
            if (root.Get("oaos").AsString() != "hello" || root.Get("nonce").AsString() is not { } nonce ||
                !ValidNonce(nonce) || !root.Get("parentPid").AsInt(out int parentPid) || parentPid <= 0 ||
                root.Get("blockedApps") is not { ValueKind: JsonValueKind.Array } blocked || blocked.GetArrayLength() > 512 ||
                blocked.EnumerateArray().Any(item => item.AsString() is not { Length: > 0 and <= 256 }))
                throw new Refusal("hello-required", "Send the helper hello with a valid nonce, block list and parent process ID first.");
            var connection = new Hello(nonce, blocked.EnumerateArray().Select(item => item.GetString()!).ToArray(), parentPid,
                Hello.LiveCheckEnabled(Environment.GetEnvironmentVariable("OAOS_LIVE_CHECK"), root.Get("liveCheck")));
            desktop = start(connection);
            hello = connection;
            if (connection.LiveCheck)
                Log("info", "live-check", "Live check mode is on. The close-window key is allowed for applications this helper launched.");
            return false;
        }

        if (hello.IsStandalone)
        {
            HandleStandalone(root, id, method);
            return false;
        }

        if (root.Get("jsonrpc").AsString() != "2.0" || method is null)
        {
            SendError(id, -32600, "invalid-request", "Send a JSON-RPC 2.0 request or notification.");
            return false;
        }

        var args = root.Get("params");
        if (id is null)
        {
            if (method == "notifications/oaos/stop") return true;
            if (method == "notifications/initialized" && initialized) ready = true;
            if (ready && method is ("notifications/oaos/overlay" or "notifications/oaos/overlay-clear"))
            {
                try { desktop!.Overlay(method == "notifications/oaos/overlay" ? args.Text("windowId", 80) : null); }
                catch (Refusal error) { Log(error); }
            }
            return false;
        }

        JsonNode? result;
        if (method == "initialize" && !initialized)
        {
            initialized = true;
            result = new JsonObject
            {
                ["protocolVersion"] = "2025-06-18",
                ["capabilities"] = new JsonObject { ["tools"] = new JsonObject() },
                ["serverInfo"] = new JsonObject { ["name"] = "oaos-windows-mcp", ["version"] = "1" }
            };
            if (hello.LiveCheck) result["_meta"] = new JsonObject { ["oaosLiveCheck"] = true };
        }
        else
        {
            if (!ready) throw new Refusal("not-initialized", "Initialize the helper before requesting its tools.");
            switch (method)
            {
                case "tools/list":
                    result = ToolCatalog.List();
                    break;
                case "oaos/review-pending":
                    RequireNonce(args);
                    var pending = args.Get("pending").ValueKind;
                    if (pending is not (JsonValueKind.True or JsonValueKind.False)) throw Refusal.Invalid();
                    desktop!.ReviewPending(pending == JsonValueKind.True);
                    result = new JsonObject { ["ok"] = true };
                    break;
                case "tools/call":
                    RequireNonce(args);
                    string? tool = args.Get("name").AsString();
                    if (tool is null || !ToolCatalog.Names.Contains(tool))
                        throw new Refusal("unknown-tool", "Choose one of the desktop tools returned by tools/list.");
                    var toolArgs = args.Get("arguments");
                    ToolCatalog.Validate(tool, toolArgs, hello.LiveCheck);
                    var data = desktop!.Call(tool, toolArgs, args.Get("_meta").Text("expectedImage", 260, true));
                    result = ToolResult(tool, data, standalone: false);
                    break;
                default:
                    SendError(id, -32601, "unknown-method", "Use initialize, tools/list or tools/call.");
                    return false;
            }
        }
        Send(new JsonObject { ["id"] = id, ["result"] = result });
        return false;
    }

    private void HandleStandalone(JsonElement root, JsonNode? id, string? method)
    {
        if (root.Get("oaos").AsString() == "hello" || root.Get("jsonrpc").AsString() != "2.0" || method is null ||
            (id is null && root.Get("id").ValueKind != JsonValueKind.Undefined))
        {
            SendError(id, -32600, "invalid-request", "Send a JSON-RPC 2.0 request or notification.");
            return;
        }

        if (id is null)
        {
            if (method == "notifications/initialized" && initialized) ready = true;
            return;
        }

        var args = root.Get("params");
        JsonObject result;
        switch (method)
        {
            case "initialize" when !initialized:
                initialized = true;
                string? version = args.Get("protocolVersion").AsString();
                result = new JsonObject
                {
                    ["protocolVersion"] = version is "2024-11-05" or "2025-03-26" or "2025-06-18" or "2025-11-25"
                        ? version : "2025-06-18",
                    ["capabilities"] = new JsonObject { ["tools"] = new JsonObject(), ["logging"] = new JsonObject() },
                    ["serverInfo"] = new JsonObject { ["name"] = CliOptions.Name, ["version"] = CliOptions.Version },
                    ["instructions"] = "List windows, take a snapshot or find an element, then act on the target. " +
                        "Physical input, screen lock, Stop, or a closed target pauses desktop input. " +
                        "Confirm with the user before calling desktop_focus to resume."
                };
                break;
            case "initialize":
                SendError(id, -32600, "already-initialized", "The helper is already initialized.");
                return;
            case "ping":
                result = new JsonObject();
                break;
            case "logging/setLevel" when ready:
                if (args.Get("level").AsString() is not { } level || !LogLevels.TryGetValue(level, out int severity))
                    throw Refusal.Invalid();
                Volatile.Write(ref minLogLevel, severity);
                result = new JsonObject();
                break;
            case "logging/setLevel":
                throw new Refusal("not-initialized", "Initialize the helper before setting the log level.");
            case "tools/list" when ready:
                result = ToolCatalog.List(config.EnabledTools);
                break;
            case "tools/call":
                result = StandaloneCall(args);
                break;
            case "tools/list":
                throw new Refusal("not-initialized", "Initialize the helper before requesting its tools.");
            default:
                SendError(id, -32601, "unknown-method", "Use initialize, ping, logging/setLevel, tools/list or tools/call.");
                return;
        }
        Send(new JsonObject { ["id"] = id, ["result"] = result });
    }

    private JsonObject StandaloneCall(JsonElement args)
    {
        if (auditFailed) throw AuditLog.Unavailable();
        string? name = args.Get("name").AsString();
        string tool = name is not null && ToolCatalog.Names.Contains(name) ? name : "unknown";
        var toolArgs = args.Get("arguments");
        long started = Stopwatch.GetTimestamp();
        FileStream? file = null;
        try { file = audit?.Open(); }
        catch (Exception e) when (IsAuditError(e))
        {
            auditFailed = true;
            throw AuditLog.Unavailable();
        }

        JsonNode? data = null;
        string? code = null;
        bool validated = false;
        JsonObject? response = null;
        try
        {
            if (!ready) throw new Refusal("not-initialized", "Initialize the helper before requesting its tools.");
            if (tool == "unknown" || config.EnabledTools?.Contains(tool) == false)
                throw new Refusal("unknown-tool", "Choose one of the desktop tools returned by tools/list.");
            ToolCatalog.Validate(tool, toolArgs);
            if (tool == "desktop_batch" && config.EnabledTools is { } enabled)
            {
                foreach (string view in DesktopExtras.Batch(toolArgs))
                {
                    string required = view switch
                    {
                        "snapshot" => "desktop_snapshot", "text" => "desktop_read", "dialog" => "desktop_file_dialog",
                        _ => throw Refusal.Invalid(),
                    };
                    if (!enabled.Contains(required))
                        throw new Refusal("unknown-tool", "Choose batch views whose individual tools are enabled.");
                }
            }
            validated = true;
            data = desktop!.Call(tool, toolArgs);
            response = ToolResult(tool, data, standalone: true);
        }
        catch (Refusal error)
        {
            code = error.Code;
            if (!validated)
            {
                WriteAudit(file, tool, started, default, data, code, throwOnError: true);
                throw;
            }
            response = ToolError(error);
        }
        catch (Exception)
        {
            var error = Refusal.Unavailable();
            code = error.Code;
            response = ToolError(error);
        }

        if (!WriteAudit(file, tool, started, validated ? toolArgs : default, data, code, throwOnError: false))
        {
            response!["isError"] = true;
            if (response["content"] is JsonArray items)
                items.Add((JsonNode)new JsonObject
                {
                    ["type"] = "text",
                    ["text"] = "The action ran, but the audit log could not be written (audit-log-unavailable). Subsequent calls are blocked until the helper restarts."
                });
        }
        return response!;
    }

    private bool WriteAudit(FileStream? file, string tool, long started, JsonElement args, JsonNode? data, string? code, bool throwOnError)
    {
        if (file is null) return true;
        try
        {
            using (file) AuditLog.Write(file, tool, started, args, data, code);
            return true;
        }
        catch (Exception e) when (IsAuditError(e))
        {
            auditFailed = true;
            if (throwOnError) throw AuditLog.Unavailable();
            return false;
        }
    }

    private static bool IsAuditError(Exception error) =>
        error is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException;

    private static JsonObject ToolError(Refusal error) => new()
    {
        ["isError"] = true,
        ["content"] = new JsonArray(new JsonObject { ["type"] = "text", ["text"] = $"{error.Message} ({error.Code})" })
    };

    // Project the whole response before either MCP encoding, including nested diff patches.
    // The original rows are still needed by the snapshot baseline and host action review.
    private static void StripPrivateFields(JsonNode? value)
    {
        if (value is JsonObject obj)
        {
            obj.Remove("itemPath");
            obj.Remove("explorerNavigation");
            foreach (var field in obj) StripPrivateFields(field.Value);
        }
        else if (value is JsonArray items)
            foreach (var item in items) StripPrivateFields(item);
    }

    internal static JsonObject ToolResult(string tool, JsonNode? data, bool standalone)
    {
        if (standalone)
        {
            data = data?.DeepClone();
            StripPrivateFields(data);
        }
        string summary;
        var content = new JsonArray();
        JsonNode? structured = data;
        if (tool == "desktop_capture")
        {
            summary = "Window captured as PNG.";
            if (standalone && data is JsonObject capture && capture["png"]?.GetValue<string>() is { } png)
            {
                content.Add((JsonNode)new JsonObject { ["type"] = "image", ["data"] = png, ["mimeType"] = "image/png" });
                summary = $"Captured window ({capture["width"]}x{capture["height"]} PNG).";
                var metadata = new JsonObject();
                foreach (var property in capture)
                    if (property.Key != "png") metadata[property.Key] = property.Value?.DeepClone();
                structured = metadata;
            }
        }
        else
        {
            summary = data?.ToJsonString(WireJson.Default.Options) ?? "null";
        }
        content.Add((JsonNode)new JsonObject { ["type"] = "text", ["text"] = summary });
        return new JsonObject { ["content"] = content, ["structuredContent"] = structured };
    }

    private void RequireNonce(JsonElement args)
    {
        string? supplied = args.Get("_meta").Get("oaosNonce").AsString();
        if (supplied is null || !CryptographicOperations.FixedTimeEquals(
            Encoding.UTF8.GetBytes(supplied), Encoding.UTF8.GetBytes(hello!.Nonce)))
            throw new Refusal("bad-nonce", "Restart the desktop control session to reconnect the helper.");
    }

    internal void Event(string type, string? value = null)
    {
        if (!config.RequireHost)
        {
            if (!ready || Volatile.Read(ref minLogLevel) > LogLevels["warning"]) return;
            string? message = type switch
            {
                "real-input" => "Physical input paused desktop control.",
                "overlay-stop" => "Stop paused desktop control.",
                "session-locked" => "Screen lock paused desktop control.",
                "session-disconnected" => "Windows session disconnect paused desktop control.",
                "target-closed" => "The target window closed and desktop control paused.",
                _ => null
            };
            if (message is not null) Send(new JsonObject
            {
                ["method"] = "notifications/message",
                ["params"] = new JsonObject
                {
                    ["level"] = "warning", ["logger"] = CliOptions.Name,
                    ["data"] = new JsonObject { ["type"] = type, ["message"] = message }
                }
            });
            return;
        }

        var data = new JsonObject { ["type"] = type };
        if (type == "real-input") data["device"] = value;
        if (type == "target-closed") data["windowId"] = value;
        Send(new JsonObject { ["method"] = "notifications/oaos/event", ["params"] = data });
    }

    private void Log(Refusal error) => Log("error", error.Code, error.Message);

    private void Log(string level, string code, string message) => Send(new JsonObject
    {
        ["method"] = "notifications/oaos/event",
        ["params"] = new JsonObject
        {
            ["type"] = "log", ["level"] = level, ["code"] = code, ["message"] = message
        }
    });

    private void SendError(JsonNode? id, int rpcCode, string code, string message) => Send(new JsonObject
    {
        ["id"] = id,
        ["error"] = new JsonObject
        {
            ["code"] = rpcCode, ["message"] = message, ["data"] = new JsonObject { ["code"] = code }
        }
    });

    private void Send(JsonObject message)
    {
        message["jsonrpc"] = "2.0";
        lock (outputLock)
        {
            output.WriteLine(message.ToJsonString(WireJson.Default.Options));
            output.Flush();
        }
    }

    internal static bool ValidNonce(string nonce) =>
        nonce.Length == 43 && nonce.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_') &&
        "AEIMQUYcgkosw048".Contains(nonce[^1]);
}

internal static class JsonArguments
{
    internal static JsonElement Get(this JsonElement value, string name) =>
        value.ValueKind == JsonValueKind.Object && value.TryGetProperty(name, out var item) ? item : default;

    internal static string? AsString(this JsonElement value) =>
        value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    internal static bool AsInt(this JsonElement value, out int number)
    {
        number = 0;
        return value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out number);
    }

    internal static string? Text(this JsonElement args, string name, int max, bool optional = false)
    {
        var item = args.Get(name);
        if (optional && item.ValueKind == JsonValueKind.Undefined) return null;
        return item.AsString() is { } value && value.Length <= max ? value : throw Refusal.Invalid();
    }

    internal static int? Number(this JsonElement args, string name, bool optional = false)
    {
        var item = args.Get(name);
        if (optional && item.ValueKind == JsonValueKind.Undefined) return null;
        return item.AsInt(out int value) && value > 0 ? value : throw Refusal.Invalid();
    }
}
