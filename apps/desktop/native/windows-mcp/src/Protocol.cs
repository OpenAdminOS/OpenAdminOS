using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Oaos.WindowsMcp;

internal sealed record Hello(string Nonce, string[] BlockedApps, int ParentPid, bool LiveCheck)
{
    internal static bool LiveCheckEnabled(string? environment, JsonElement flag) =>
        environment == "1" && flag.ValueKind == JsonValueKind.True;
}

internal interface IDesktop : IDisposable
{
    JsonNode? Call(string name, JsonElement args, string? expectedImage = null);
    void ReviewPending(bool pending);
    void Overlay(string? windowId);
}

internal sealed class Protocol(Func<string?> readLine, TextWriter output, Func<Hello, IDesktop> start)
{
    private const int RequestLimit = 64 * 1024;
    private readonly object outputLock = new();
    private Hello? hello;
    private bool initialized;
    private bool ready;
    private IDesktop? desktop;

    internal Protocol(TextReader input, TextWriter output, Func<Hello, IDesktop> start)
        : this(() => ReadLine(input), output, start) { }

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
                }
                catch (Refusal e)
                {
                    SendError(id, e.Code == "unknown-tool" ? -32602 : -32000, e.Code, e.Message);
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
        if (hello is null)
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

        string? method = root.Get("method").AsString();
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
                    result = new JsonObject
                    {
                        ["content"] = new JsonArray(new JsonObject
                        {
                            ["type"] = "text",
                            ["text"] = tool == "desktop_capture" ? "Window captured as PNG." :
                                data?.ToJsonString(WireJson.Default.Options) ?? "null"
                        }),
                        ["structuredContent"] = data
                    };
                    break;
                default:
                    SendError(id, -32601, "unknown-method", "Use initialize, tools/list or tools/call.");
                    return false;
            }
        }
        Send(new JsonObject { ["id"] = id, ["result"] = result });
        return false;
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
