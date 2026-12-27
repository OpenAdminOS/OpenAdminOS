using System.Text.Json;
using System.Text.Json.Nodes;
using System.Runtime.InteropServices;
using Oaos.WindowsMcp;

const string nonce = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
string hello = "{\"oaos\":\"hello\",\"nonce\":\"" + nonce + "\",\"blockedApps\":[],\"parentPid\":1}";
const string initialize = """{"jsonrpc":"2.0","id":1,"method":"initialize"}""";
const string initialized = """{"jsonrpc":"2.0","method":"notifications/initialized"}""";
const string list = """{"jsonrpc":"2.0","id":2,"method":"tools/list"}""";

string testAudit = Path.Combine(Path.GetTempPath(), $"oaos-mcp-{Guid.NewGuid():N}.jsonl");
CliOptions Standalone(string tools) => CliOptions.Parse(["--tools", tools, "--audit-log", testAudit], _ => null);

var tests = new (string Name, Action Run)[]
{
    ("a single clipped source field marks document text incomplete below the overall limit", () =>
    {
        var node = new Element(1, null, "document", "", null, new States(true, false, null, null, null), default, false, null, null);
        foreach (var source in new[] { "article", "accessibility" })
        {
            foreach (var (row, expected) in new[] {
                (node.WithText("", new string('x', 513)), true),
                (node.WithText(new string('x', 257), null), true),
                (node.WithText(new string('x', 257), "complete"), false),
                (node.WithText("", new string('x', 512)), false),
            })
            {
                var snapshot = JsonSerializer.SerializeToNode(new Snapshot("window", [row], false), WireJson.Default.Snapshot)!;
                var result = WindowReads.Text(snapshot["elements"]!.AsArray(), false, source);
                Equal(expected, result["truncated"]!.GetValue<bool>());
                True(result["text"]!.GetValue<string>().Length < WindowReads.TextLimit);
            }
        }
    }),
    ("article read contains only its accessible document text and omits secure rows", () =>
    {
        var elements = JsonNode.Parse("""[{"id":1,"name":"Toolbar","secure":false},{"id":2,"role":"document","name":"Article","secure":false},{"id":3,"parentId":2,"name":"Body text","secure":false},{"id":4,"parentId":2,"name":"Masked","value":"Hidden","secure":true},{"id":5,"name":"Other window chrome","secure":false}]""")!.AsArray();
        var result = WindowReads.Text(elements, true, "article");
        Equal("Article\nBody text", result["text"]!.GetValue<string>());
        True(result["truncated"]!.GetValue<bool>());
        using var invalid = JsonDocument.Parse("""{"windowId":"window","source":"ocr","parentElementId":2}""");
        try { ToolCatalog.Validate("desktop_read", invalid.RootElement); throw new Exception("Scoped OCR accepted."); }
        catch (Refusal error) { Equal("invalid-arguments", error.Code); }
    }),
    ("table output preserves masked cells and caps all dimensions", () =>
    {
        var grid = WindowReads.Grid(14, 10, (row, column) => column == 0 ? null : new string('x', 121));
        var rows = grid["rows"]!.AsArray();
        Equal(12, rows.Count);
        Equal(8, rows[0]!.AsArray().Count);
        True(rows[0]![0] is null);
        Equal(120, rows[0]![1]!.GetValue<string>().Length);
        True(grid["truncated"]!.GetValue<bool>());
    }),
    ("clipped text cannot confirm absence or match an artificial end of field", () =>
    {
        var node = new Element(1, null, "document", "", null, new States(true, false, null, null, null), default, false, null, null);
        using var args = JsonDocument.Parse("""{"windowId":"window","text":"needle","condition":"absent"}""");
        var query = new SnapshotQuery(args.RootElement, find: true, wait: true);
        foreach (var clipped in new[] { node.WithText("", new string('a', 512) + "needle"), node.WithText(new string('a', 256) + "needle", null) })
        {
            var (rows, incomplete) = query.Select([clipped]);
            Equal(0, rows.Length);
            True(incomplete);
            int retries = 0;
            ExpectRefusal("wait-timeout", () => SnapshotQuery.WaitFor(true,
                () => { if (retries > 0) throw new Refusal("wait-timeout", "test deadline"); },
                () => new JsonObject { ["elements"] = new JsonArray(), ["truncated"] = incomplete }, () => retries++));
            Equal(1, retries);
            using var regex = JsonDocument.Parse("""{"text":"a$","match":"regex"}""");
            Equal(0, new SnapshotQuery(regex.RootElement, true).Select([clipped]).Rows.Length);
        }
        True(!query.Select([node.WithText(new string('a', 256), new string('a', 512))]).TextClipped);
        using var role = JsonDocument.Parse("""{"role":"button","text":"needle"}""");
        True(!new SnapshotQuery(role.RootElement, true).Select([node.WithText("", new string('a', 513))]).TextClipped);
    }),
    ("wait tolerates stale reads and checks its deadline before retrying incomplete absence", () =>
    {
        var partial = JsonNode.Parse("""{"elements":[],"truncated":true}""")!.AsObject();
        var absent = JsonNode.Parse("""{"elements":[],"truncated":false}""")!.AsObject();
        var found = JsonNode.Parse("""{"elements":[{"id":7}],"truncated":true}""")!.AsObject();
        int reads = 0, pauses = 0;
        var result = SnapshotQuery.WaitFor(true, () => { }, () => ++reads switch
        {
            1 => throw Refusal.Stale(),
            2 => partial,
            _ => absent,
        }, () => pauses++);
        True(ReferenceEquals(absent, result));
        Equal(2, pauses);
        True(ReferenceEquals(found, SnapshotQuery.WaitFor(false, () => { }, () => found, () => throw new Exception("Unexpected retry."))));
        try
        {
            SnapshotQuery.WaitFor(true, () => { if (pauses == 3) throw new Refusal("wait-timeout", "test deadline"); },
                () => partial, () => pauses++);
            throw new Exception("Incomplete absence succeeded.");
        }
        catch (Refusal error) { Equal("wait-timeout", error.Code); }
    }),
    ("selection and whole-value replacement require positive readback", () =>
    {
        Desktop.VerifySelection(true);
        Desktop.VerifyReplacement("", "");
        foreach (var (code, verify) in new (string, Action)[]
        {
            ("selection-unverified", () => Desktop.VerifySelection(false)),
            ("replacement-unverified", () => Desktop.VerifyReplacement("app value", "App value")),
        })
        {
            try { verify(); throw new Exception("Unverified write accepted."); }
            catch (Refusal error) { Equal(code, error.Code); }
        }
    }),
    ("wait requires a filter and clearFirst accepts only JSON booleans", () =>
    {
        using var valid = JsonDocument.Parse("""{"windowId":"window","elementId":1,"text":"","clearFirst":true}""");
        ToolCatalog.Validate("desktop_type", valid.RootElement);
        using var filter = JsonDocument.Parse("""{"windowId":"window","role":"button","condition":"absent","timeoutMs":3000}""");
        ToolCatalog.Validate("desktop_wait", filter.RootElement);
        foreach (var (tool, payload) in new[]
        {
            ("desktop_wait", """{"windowId":"window","text":" "}"""),
            ("desktop_type", """{"windowId":"window","elementId":1,"text":"","clearFirst":1}"""),
            ("desktop_select", """{"windowId":"window"}"""),
        })
        {
            using var invalid = JsonDocument.Parse(payload);
            try
            {
                ToolCatalog.Validate(tool, invalid.RootElement);
                throw new Exception("Invalid tool arguments accepted.");
            }
            catch (Refusal error) { Equal("invalid-arguments", error.Code); }
        }
    }),
    ("standalone batch enforces each view permission before accessing the desktop", () =>
    {
        var config = Standalone("desktop_batch,desktop_read");
        const string denied = """{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"desktop_batch","arguments":{"windowId":"1","reads":["text","snapshot"]}}}""";
        string allowed = denied.Replace("[\"text\",\"snapshot\"]", "[\"text\"]");
        var desktop = new FakeDesktop();
        var replies = StandaloneMessages(config, desktop, initialize, initialized, denied, allowed);
        Equal("unknown-tool", Error(replies[1]));
        Equal(1, desktop.Calls);
        True(replies[2]["result"] is not null);
    }),
    ("standalone full, find and diff replies keep review metadata off both MCP encodings", () =>
    {
        var row = JsonNode.Parse("""{"id":1,"name":"report","itemPath":"private-fixture","explorerNavigation":true}""")!;
        var diff = new SnapshotBaseline("window", "base", new JsonArray(new JsonObject { ["id"] = 1 }))
            .Diff("base", new JsonArray(row))!;
        foreach (var tool in new[] { "desktop_snapshot", "desktop_find" })
        {
            var data = new JsonObject { ["elements"] = new JsonArray(row.DeepClone()) };
            if (tool == "desktop_snapshot") data["diff"] = diff;
            var batch = Protocol.ToolResult("desktop_batch", new JsonObject { ["snapshot"] = data.DeepClone() }, standalone: true);
            True(!batch.ToJsonString().Contains("private-fixture") && !batch.ToJsonString().Contains("explorerNavigation"));
            var result = Protocol.ToolResult(tool, data, standalone: true);
            var structured = result["structuredContent"]!;
            var text = result["content"]![0]!["text"]!.GetValue<string>();
            True(JsonNode.DeepEquals(structured, JsonNode.Parse(text)));
            True(text.Contains("report") && !text.Contains("private-fixture") && !text.Contains("itemPath") && !text.Contains("explorerNavigation"));
            var host = Protocol.ToolResult(tool, data, standalone: false);
            Equal("private-fixture", host["structuredContent"]!["elements"]![0]!["itemPath"]!.GetValue<string>());
        }
    }),
    ("snapshot diff rebases unchanged IDs and patches changed rows", () =>
    {
        var old = JsonNode.Parse("""[{"id":3,"name":"root"},{"id":4,"parentId":3,"name":"old"},{"id":5,"parentId":3,"name":"removed"}]""")!.AsArray();
        var current = JsonNode.Parse("""[{"id":10,"name":"root"},{"id":11,"parentId":10,"name":"new"}]""")!.AsArray();
        var baseline = new SnapshotBaseline("window", "base", old);
        True(baseline.Diff("unknown", current) is null);
        var diff = baseline.Diff("base", current)!;
        Equal(7, diff["idOffset"]!.GetValue<int>());
        Equal(2, diff["elementCount"]!.GetValue<int>());
        var patch = diff["patches"]!.AsArray().Single()!;
        Equal(1, patch["index"]!.GetValue<int>());
        True(JsonNode.DeepEquals(patch["element"], current[1]));
    }),
    ("rich find rejects invalid combinations and matches regex without changing element IDs", () =>
    {
        using var args = JsonDocument.Parse("""{"windowId":"window","text":"^Save [a-z]+$","match":"regex","timeoutMs":1000}""");
        ToolCatalog.Validate("desktop_find", args.RootElement);
        var query = new SnapshotQuery(args.RootElement, true);
        var states = new States(true, false, null, null, null);
        var button = new Element(41, null, "button", "Save changes", null, states, default, false, null, null);
        Equal(41, query.Select([button, button with { Id = 42, Name = "Save" }]).Rows.Single().Id);
        using var incompatible = JsonDocument.Parse("""{"windowId":"window","mode":"auto","maxDepth":2}""");
        try
        {
            ToolCatalog.Validate("desktop_snapshot", incompatible.RootElement);
            throw new Exception("Incompatible options accepted.");
        }
        catch (Refusal error) { Equal("invalid-arguments", error.Code); }
        using var malformed = JsonDocument.Parse("""{"windowId":"window","text":"[","match":"regex"}""");
        try
        {
            ToolCatalog.Validate("desktop_find", malformed.RootElement);
            throw new Exception("Malformed regex accepted.");
        }
        catch (Refusal error) { Equal("invalid-regex", error.Code); }
    }),
    ("snapshot and find accept omitted optional enum values", () =>
    {
        using var snapshot = JsonDocument.Parse("""{"windowId":"window"}""");
        ToolCatalog.Validate("desktop_snapshot", snapshot.RootElement);
        using var find = JsonDocument.Parse("""{"windowId":"window","role":"document"}""");
        ToolCatalog.Validate("desktop_find", find.RootElement);
        using var invalid = JsonDocument.Parse("""{"windowId":"window","mode":"bad"}""");
        ExpectRefusal("invalid-arguments", () => ToolCatalog.Validate("desktop_snapshot", invalid.RootElement));
    }),
    ("native accessibility timeout codes are distinguished from stale elements", () =>
    {
        True(Automation.IsTimeout(new TimeoutException()));
        True(Automation.IsTimeout(new COMException("UIA", unchecked((int)0x80131505))));
        True(Automation.IsTimeout(new COMException("RPC", unchecked((int)0x8001011F))));
        True(Automation.IsTimeout(new COMException("Win32", unchecked((int)0x800705B4))));
        True(!Automation.IsTimeout(new COMException("stale", unchecked((int)0x80040201))));
    }),
    ("capture, batch, clipboard and shortcut arguments remain bounded", () =>
    {
        using var valid = JsonDocument.Parse("""{"windowId":"window","x":0,"y":1,"width":20,"height":10}""");
        ToolCatalog.Validate("desktop_capture", valid.RootElement);
        Equal<Rect?>(new Rect(0, 1, 20, 11), DesktopExtras.Region(valid.RootElement));
        foreach (var (tool, json) in new[]
        {
            ("desktop_capture", """{"windowId":"window","x":0,"y":1,"width":20}"""),
            ("desktop_batch", """{"windowId":"window","reads":["text","text"]}"""),
            ("desktop_batch", """{"windowId":"window","reads":["snapshot","invoke"]}"""),
            ("desktop_clipboard", """{"windowId":"window","action":"read","text":"unexpected"}"""),
            ("desktop_shortcut", """{"windowId":"window","action":"Ctrl+W"}"""),
        })
        {
            using var invalid = JsonDocument.Parse(json);
            ExpectRefusal("invalid-arguments", () => ToolCatalog.Validate(tool, invalid.RootElement));
        }
    }),
    ("generic activation refuses localized caption controls, close IDs and fallback labels", () =>
    {
        ExpectRefusal("not-allowed", () => Automation.RequireGenericActivation("button", "Close", "Schließen"));
        ExpectRefusal("not-allowed", () => Automation.RequireGenericActivation("custom", "CloseButton", ""));
        ExpectRefusal("not-allowed", () => Automation.RequireGenericActivation("title-bar", "", "Document"));
        ExpectRefusal("not-allowed", () => Automation.RequireGenericActivation("menu-item", "", "&Close Window"));
        Automation.RequireGenericActivation("edit", "", "Close");
        Automation.RequireGenericActivation("button", "OpenButton", "Open");
    }),
    ("window bounds accept negative display coordinates and reject incomplete geometry", () =>
    {
        using var valid = JsonDocument.Parse("""{"windowId":"window","action":"set-bounds","x":-1280,"y":0,"width":1000,"height":700}""");
        ToolCatalog.Validate("desktop_window", valid.RootElement);
        Equal<Rect?>(new Rect(-1280, 0, -280, 700), WindowManagement.Bounds(valid.RootElement, "set-bounds"));
        using var invalid = JsonDocument.Parse("""{"windowId":"window","action":"close","width":1}""");
        try
        {
            ToolCatalog.Validate("desktop_window", invalid.RootElement);
            throw new Exception("Unexpected geometry accepted.");
        }
        catch (Refusal error) { Equal("invalid-arguments", error.Code); }
    }),
    ("strict host requires hello and standalone requires tool and audit settings", () =>
    {
        Equal("hello-required", Error(StandaloneMessages(new CliOptions(RequireHost: true), new FakeDesktop(),
            initialize, hello, initialize).Single()));
        foreach (var options in new[] { new CliOptions(), new CliOptions(AuditLogPath: testAudit),
            new CliOptions(EnabledTools: new HashSet<string> { "desktop_list_windows" }) })
        {
            var desktop = new FakeDesktop();
            Equal("invalid-option", Error(StandaloneMessages(options, desktop, initialize, initialized, list,
                Call("desktop_list_windows", nonce)).Single()));
            Equal(0, desktop.Calls);
        }
        var standalone = Standalone("desktop_list_windows");
        Equal("not-initialized", Error(StandaloneMessages(standalone, new FakeDesktop(), list).Single()));
        Equal("0.1.0", StandaloneMessages(standalone, new FakeDesktop(), initialize).Single()["result"]?["serverInfo"]?["version"]?.GetValue<string>());
    }),
    ("standalone refuses host hello and keeps filters and audit after initialization", () =>
    {
        string path = Path.GetTempFileName();
        try
        {
            var options = CliOptions.Parse(["--tools", "desktop_list_windows", "--audit-log", path], _ => null);
            var desktop = new FakeDesktop();
            Equal("not-initialized", Error(StandaloneMessages(options, desktop, hello, initialize, initialized,
                Call("desktop_list_apps", nonce)).Single()));
            Equal(0, desktop.Calls);
            var replies = StandaloneMessages(options, desktop, initialize, initialized, hello,
                Call("desktop_list_apps", nonce), Call("desktop_list_windows", nonce));
            Equal("invalid-request", Error(replies[1]));
            Equal("unknown-tool", Error(replies[2]));
            Equal(1, desktop.Calls);
            var entries = File.ReadAllLines(path).Select(line => JsonNode.Parse(line)!).ToArray();
            Equal(2, entries.Length);
            Equal("unknown-tool", entries[0]["code"]!.GetValue<string>());
            Equal(true, entries[1]["ok"]!.GetValue<bool>());
        }
        finally { File.Delete(path); }
    }),
    ("CLI options parse flags, validate names and prefer CLI values", () =>
    {
        var env = new Dictionary<string, string>
        {
            ["OAOS_MCP_TOOLS"] = "Desktop_List_Windows, desktop_capture",
            ["OAOS_MCP_EXCLUDE_TOOLS"] = "DESKTOP_CAPTURE",
            ["OAOS_MCP_AUDIT_LOG"] = "audit.jsonl"
        };
        string? ReadEnv(string name) => env.GetValueOrDefault(name);
        var defaults = CliOptions.Parse([], ReadEnv);
        True(defaults.EnabledTools!.SetEquals(["desktop_list_windows"]));
        Equal("audit.jsonl", defaults.AuditLogPath);
        var cli = CliOptions.Parse(["serve", "--tools", "DESKTOP_CAPTURE, Desktop_Find",
            "--exclude-tools", "desktop_find", "--audit-log", "other.jsonl"], ReadEnv);
        True(cli.EnabledTools!.SetEquals(["desktop_capture"]));
        Equal("other.jsonl", cli.AuditLogPath);
        True(CliOptions.Parse(["--host"], _ => null).RequireHost);
        True(CliOptions.Parse(["--help"], _ => null).ShowHelp);
        True(CliOptions.Parse(["--version"], _ => null).ShowVersion);
        True(CliOptions.Usage.Contains("OAOS_MCP_TOOLS"));
        True(CliOptions.Parse(["--host"], ReadEnv).RequireHost);
        True(CliOptions.Parse(["serve", "-v"], ReadEnv).ShowVersion);
        True(CliOptions.Parse(["--version"], ReadEnv).ShowVersion);
        True(CliOptions.Parse(["-h"], ReadEnv).ShowHelp);
        True(CliOptions.Parse(["--help"], ReadEnv).ShowHelp);
        foreach (var args in new string[][] { ["--bogus"], ["--tools"], ["--host", "--audit-log", "audit.jsonl"],
            ["--tools", "unknown"], ["--exclude-tools", "unknown"] })
        {
            try { CliOptions.Parse(args, ReadEnv); }
            catch (ArgumentException error)
            {
                if (args.Contains("unknown")) True(error.Message.Contains("desktop_list_windows"));
                continue;
            }
            throw new Exception("Invalid CLI options were accepted.");
        }
    }),
    ("standalone refuses missing, blank or fully excluded grants and missing audit paths", () =>
    {
        void Refused(string[] flags, string expected, string? tools = null, string? path = null)
        {
            try
            {
                CliOptions.Parse(flags, name => name switch
                {
                    "OAOS_MCP_TOOLS" => tools, "OAOS_MCP_AUDIT_LOG" => path, _ => null
                });
            }
            catch (ArgumentException error) { True(error.Message.Contains(expected)); return; }
            throw new Exception("Standalone configuration was accepted.");
        }
        Refused([], "--tools");
        Refused(["serve", "--audit-log", testAudit], "--tools");
        Refused(["--exclude-tools", "desktop_capture"], "--tools", path: testAudit);
        Refused(["--tools", " , , "], "--tools", path: testAudit);
        Refused([], "--tools", "   ", testAudit);
        Refused(["--exclude-tools", "desktop_find"], "--tools", "DESKTOP_FIND", testAudit);
        Refused(["--tools", "desktop_find"], "--audit-log");
        Refused([], "--audit-log", "desktop_find", "  ");
    }),
    ("standalone negotiates versions, accepts ping, and lists filtered tools with annotations", () =>
    {
        foreach (string version in new[] { "2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25", "unsupported" })
        {
            var options = Standalone("desktop_list_windows");
            string init = $$$"""{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"{{{version}}}"}}""";
            var replies = StandaloneMessages(options, new FakeDesktop(), init, initialized,
                """{"jsonrpc":"2.0","method":"notifications/cancelled"}""",
                """{"jsonrpc":"2.0","method":"notifications/oaos/stop"}""",
                """{"jsonrpc":"2.0","id":"ping","method":"ping"}""", list);
            Equal(3, replies.Length);
            var result = replies[0]["result"]!;
            Equal(version == "unsupported" ? "2025-06-18" : version, result["protocolVersion"]!.GetValue<string>());
            True(result["capabilities"]?["logging"] is JsonObject);
            True(!result["instructions"]!.GetValue<string>().Contains("desktop_focus"));
            Equal("ping", replies[1]["id"]!.GetValue<string>());
            Equal(0, replies[1]["result"]!.AsObject().Count);
            var tool = replies[2]["result"]!["tools"]!.AsArray().Single()!;
            Equal("desktop_list_windows", tool["name"]!.GetValue<string>());
            var hints = tool["annotations"]!.AsObject();
            Equal(4, hints.Count);
            True(hints["readOnlyHint"]!.GetValue<bool>());
            True(!hints["destructiveHint"]!.GetValue<bool>());
        }
    }),
    ("standalone validates calls, sends image content and standard safety notifications", () =>
    {
        const string capture = """{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"desktop_capture","arguments":{"windowId":"window"}}}""";
        const string type = """{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"desktop_type","arguments":{"windowId":"window","elementId":1,"text":"fixture"}}}""";
        const string invalid = """{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"desktop_capture","arguments":{}}}""";
        const string filtered = """{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"desktop_list_apps"}}""";
        const string review = """{"jsonrpc":"2.0","id":7,"method":"oaos/review-pending"}""";
        const string secondInit = """{"jsonrpc":"2.0","id":8,"method":"initialize"}""";
        const string setBadLevel = """{"jsonrpc":"2.0","id":9,"method":"logging/setLevel","params":{"level":"verbose"}}""";
        const string setErrorLevel = """{"jsonrpc":"2.0","id":10,"method":"logging/setLevel","params":{"level":"error"}}""";
        using var output = new StringWriter();
        var desktop = new FakeDesktop();
        var options = Standalone("desktop_capture,desktop_type");
        var protocol = new Protocol(new StringReader(string.Join('\n', initialize, initialized, capture, type, invalid, filtered, review, secondInit, setBadLevel) + "\n"),
            output, connection =>
            {
                True(connection.IsStandalone);
                Equal(0, connection.ParentPid);
                Equal("", connection.Nonce);
                True(!connection.LiveCheck && connection.BlockedApps.Length == 0);
                return desktop;
            }, options);
        protocol.Run();
        foreach (string kind in new[] { "real-input", "overlay-stop", "session-locked", "target-closed" }) protocol.Event(kind);
        var replies = ParseMessages(output);
        var result = replies[1]["result"]!;
        var image = result["content"]![0]!;
        Equal("image", image["type"]!.GetValue<string>());
        Equal("image/png", image["mimeType"]!.GetValue<string>());
        Equal(FakeDesktop.Png, image["data"]!.GetValue<string>());
        Equal("Captured window (1x2 PNG).", result["content"]![1]!["text"]!.GetValue<string>());
        True(result["structuredContent"]!["png"] is null);
        Equal(1, result["structuredContent"]!["width"]!.GetValue<int>());
        True(replies[2]["result"]!["isError"]!.GetValue<bool>());
        True(replies[2]["result"]!["content"]![0]!["text"]!.GetValue<string>().Contains("(secure-field)"));
        Equal("invalid-arguments", Error(replies[3]));
        Equal(-32602, replies[3]["error"]!["code"]!.GetValue<int>());
        Equal("unknown-tool", Error(replies[4]));
        Equal(-32602, replies[4]["error"]!["code"]!.GetValue<int>());
        Equal(-32601, replies[5]["error"]!["code"]!.GetValue<int>());
        Equal("already-initialized", Error(replies[6]));
        Equal(-32600, replies[6]["error"]!["code"]!.GetValue<int>());
        Equal("invalid-arguments", Error(replies[7]));
        Equal(-32602, replies[7]["error"]!["code"]!.GetValue<int>());
        Equal(2, desktop.Calls);
        Equal(12, replies.Length);
        foreach (var warning in replies.Skip(8))
        {
            Equal("notifications/message", warning["method"]!.GetValue<string>());
            Equal("warning", warning["params"]!["level"]!.GetValue<string>());
            Equal("oaos-windows-mcp", warning["params"]!["logger"]!.GetValue<string>());
        }

        using var suppressedOutput = new StringWriter();
        var suppressed = new Protocol(new StringReader(string.Join('\n', initialize, initialized, setErrorLevel) + "\n"),
            suppressedOutput, _ => new FakeDesktop(), options);
        suppressed.Run();
        suppressed.Event("real-input");
        var suppressedReplies = ParseMessages(suppressedOutput);
        Equal(2, suppressedReplies.Length);
        Equal(0, suppressedReplies[1]["result"]!.AsObject().Count);
    }),
    ("host captures remain text-only and keep structured content", () =>
    {
        const string capture = $$$$"""{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"desktop_capture","arguments":{"windowId":"window"},"_meta":{"oaosNonce":"{{{{nonce}}}}"}}}""";
        var result = Messages(hello, initialize, initialized, capture)[1]["result"]!;
        var text = result["content"]!.AsArray().Single()!;
        Equal("text", text["type"]!.GetValue<string>());
        Equal("Window captured as PNG.", text["text"]!.GetValue<string>());
        Equal(FakeDesktop.Png, result["structuredContent"]!["png"]!.GetValue<string>());
    }),
    ("audit appends at the latest end even when two helpers opened the log before dispatch", () =>
    {
        string path = Path.GetTempFileName();
        try
        {
            var audit = new AuditLog(path);
            using (var first = audit.Open())
            using (var second = audit.Open())
            {
                long started = System.Diagnostics.Stopwatch.GetTimestamp();
                AuditLog.Write(first, "desktop_invoke", started, default, null, "unknown-tool");
                AuditLog.Write(second, "desktop_find", started, default, null, "unknown-tool");
            }
            var records = File.ReadAllLines(path).Select(line => JsonNode.Parse(line)!["tool"]!.GetValue<string>());
            True(records.SequenceEqual(["desktop_invoke", "desktop_find"]));
        }
        finally { File.Delete(path); }
    }),
    ("standalone audit logs outcomes and capture hashes, and refuses calls when the log cannot open", () =>
    {
        var directory = Directory.CreateTempSubdirectory();
        try
        {
            string path = Path.Combine(directory.FullName, "nested", "audit.jsonl");
            var desktop = new FakeDesktop();
            const string type = """{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"desktop_type","arguments":{"windowId":"11111111111111111111111111111111","elementId":1,"text":"private-fixture"}}}""";
            const string capture = """{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"desktop_capture","arguments":{"windowId":"11111111111111111111111111111111"}}}""";
            const string invalid = """{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"desktop_capture","arguments":{}}}""";
            StandaloneMessages(Standalone("desktop_type,desktop_capture") with { AuditLogPath = path }, desktop, initialize, initialized, type, capture, invalid);
            string audit = File.ReadAllText(path);
            True(audit.EndsWith('\n') && !audit.Contains("private-fixture") && !audit.Contains(FakeDesktop.Png));
            var entries = File.ReadAllLines(path).Select(line => JsonNode.Parse(line)!).ToArray();
            Equal(3, entries.Length);
            Equal("desktop_type", entries[0]["tool"]!.GetValue<string>());
            Equal("standalone", entries[0]["mode"]!.GetValue<string>());
            Equal("secure-field", entries[0]["code"]!.GetValue<string>());
            True(!entries[0]["ok"]!.GetValue<bool>());
            True(entries[1]["ok"]!.GetValue<bool>());
            Equal("11111111111111111111111111111111", entries[1]["windowId"]!.GetValue<string>());
            Equal("039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81",
                entries[1]["captureSha256"]!.GetValue<string>());
            Equal("invalid-arguments", entries[2]["code"]!.GetValue<string>());

            var refused = new FakeDesktop();
            var replies = StandaloneMessages(Standalone("desktop_capture") with { AuditLogPath = directory.FullName },
                refused, initialize, initialized, capture, capture);
            Equal("audit-log-unavailable", Error(replies[1]));
            Equal("audit-log-unavailable", Error(replies[2]));
            Equal(0, refused.Calls);
        }
        finally { directory.Delete(recursive: true); }
    }),
    ("standalone ancestry blocks ancestor MCP clients, stops at Explorer, and still allows tracked launches", () =>
    {
        // explorer(100) -> client(200) -> wrapper(250) -> helper(300) -> launched(400); client child dialog(210) -> client(200); unrelated(500) -> explorer(100)
        var parents = new Dictionary<uint, uint>
        {
            [100] = 0, [200] = 100, [210] = 200, [250] = 200, [300] = 250, [400] = 300, [401] = 300, [500] = 100
        };
        var ancestors = WindowPolicy.StandaloneAncestors(300, parents, pid => pid == 100 ? "explorer.exe" : "app.exe");
        True(ancestors.SetEquals([250u, 200u]));
        True(WindowPolicy.IsBlockedByAncestry(200, parents, _ => 1, 300, 0, [], ancestors));
        True(WindowPolicy.IsBlockedByAncestry(210, parents, _ => 1, 300, 0, [], ancestors));
        True(WindowPolicy.IsBlockedByAncestry(250, parents, _ => 1, 300, 0, [], ancestors));
        True(WindowPolicy.IsBlockedByAncestry(401, parents, _ => 1, 300, 0, [], ancestors));
        True(!WindowPolicy.IsBlockedByAncestry(400, parents, _ => 1, 300, 0, [(400u, 1L)], ancestors));
        True(!WindowPolicy.IsBlockedByAncestry(100, parents, _ => 1, 300, 0, [], ancestors));
        True(!WindowPolicy.IsBlockedByAncestry(500, parents, _ => 1, 300, 0, [], ancestors));
    }),
    ("live check requires both opt-ins and the exact launch target and key", () =>
    {
        const string key = "Alt+F4";
        const string image = "notepad.exe";
        using var on = System.Text.Json.JsonDocument.Parse("true");
        using var wrongType = System.Text.Json.JsonDocument.Parse("1");
        True(KeyRules.AllowsLiveCheckClose(Hello.LiveCheckEnabled("1", on.RootElement), key, image, true));
        True(!KeyRules.AllowsLiveCheckClose(Hello.LiveCheckEnabled(null, on.RootElement), key, image, true));
        True(!KeyRules.AllowsLiveCheckClose(Hello.LiveCheckEnabled("1", default), key, image, true));
        True(!Hello.LiveCheckEnabled("1", wrongType.RootElement));
        True(!KeyRules.AllowsLiveCheckClose(true, key, "other-notepad.exe", true));
        True(!KeyRules.AllowsLiveCheckClose(true, key, image, false));
        True(!KeyRules.AllowsLiveCheckClose(true, "Control+Alt+F4", image, true));
        True(!KeyRules.Keys.ContainsKey(key));

        using var args = System.Text.Json.JsonDocument.Parse("""{"windowId":"window","key":"Alt+F4"}""");
        ExpectRefusal("invalid-arguments", () => ToolCatalog.Validate("desktop_key", args.RootElement));
        ToolCatalog.Validate("desktop_key", args.RootElement, liveCheck: true);
        using var extra = System.Text.Json.JsonDocument.Parse("""{"windowId":"window","key":"Control+Alt+F4"}""");
        ExpectRefusal("invalid-arguments", () => ToolCatalog.Validate("desktop_key", extra.RootElement, liveCheck: true));
    }),
    ("live check uses the window pattern when available", () =>
    {
        var calls = new List<string>();
        DesktopInput.CloseLiveCheckWindow(() =>
        {
            calls.Add("pattern");
            return true;
        }, () => calls.Add("key"));
        True(calls.SequenceEqual(["pattern"]));
    }),
    ("live check sends the close key when the window pattern is missing", () =>
    {
        var calls = new List<string>();
        DesktopInput.CloseLiveCheckWindow(() =>
        {
            calls.Add("pattern");
            return false;
        }, () => calls.Add("key"));
        True(calls.SequenceEqual(["pattern", "key"]));
    }),
    ("live check sends the close key when the window pattern throws", () =>
    {
        var calls = new List<string>();
        DesktopInput.CloseLiveCheckWindow(() =>
        {
            calls.Add("pattern");
            throw new InvalidOperationException();
        }, () => calls.Add("key"));
        True(calls.SequenceEqual(["pattern", "key"]));
    }),
    ("live check records both the new Notepad launcher and the new window process", () =>
    {
        var launches = ShellApps.SelectLiveCheckLaunches([(1u, "notepad.exe", 100L), (2u, "NOTEPAD.EXE", 180L)], 100);
        True(launches.SequenceEqual([(1u, 100L), (2u, 180L)]));
    }),
    ("live check excludes pre-existing Notepad and new processes with other images", () =>
    {
        var launches = ShellApps.SelectLiveCheckLaunches([(1u, "notepad.exe", 99L), (2u, "other.exe", 180L)], 100);
        True(!launches.Any());
    }),
    ("a recorded direct child of the helper is allowed", () =>
        Equal(false, BlockedByAncestry(3, _ => 100, [(3u, 100L)]))),
    ("a window under a recorded launcher is allowed", () =>
        Equal(false, BlockedByAncestry(4, pid => pid == 3 ? 100L : null, [(3u, 100L)]))),
    ("an unrecorded direct child of the helper is refused", () =>
        Equal(true, BlockedByAncestry(3, _ => 100, []))),
    ("a recorded launch below an unrecorded direct child is refused", () =>
        Equal(true, BlockedByAncestry(4, _ => 100, [(4u, 100L)]))),
    ("a reused launcher PID is refused", () =>
        Equal(true, BlockedByAncestry(4, _ => 101, [(3u, 100L)]))),
    ("a launcher with an unreadable creation time is refused", () =>
        Equal(true, BlockedByAncestry(4, _ => null, [(3u, 100L)]))),
    ("an OpenAdminOS descendant outside the helper is refused", () =>
        Equal(true, BlockedByAncestry(5, _ => 100, [(5u, 100L)]))),
    ("the helper itself is refused", () =>
        Equal(true, BlockedByAncestry(2, _ => 100, [(2u, 100L)]))),
    ("an unrelated process is allowed", () =>
        Equal(false, BlockedByAncestry(6, _ => null, []))),
    ("launch history drops the oldest entry at its limit", () =>
    {
        var history = new LaunchHistory();
        for (uint pid = 1; pid <= 65; pid++) history.Record(pid, 100);
        Equal(64, history.Identities.Count);
        True(history.Identities.SequenceEqual(Enumerable.Range(2, 64).Select(pid => ((uint)pid, 100L))));
    }),
    ("live check handshake logs and reports the mode only with both opt-ins", () =>
    {
        const string variable = "OAOS_LIVE_CHECK";
        var previous = Environment.GetEnvironmentVariable(variable);
        string optedIn = hello[..^1] + ",\"liveCheck\":true}";
        try
        {
            Environment.SetEnvironmentVariable(variable, null);
            True(Messages(optedIn, initialize).Single()["result"]?["_meta"] is null);
            Environment.SetEnvironmentVariable(variable, "1");
            True(Messages(hello, initialize).Single()["result"]?["_meta"] is null);
            var messages = Messages(optedIn, initialize);
            Equal("log", messages[0]["params"]?["type"]?.GetValue<string>());
            Equal("Live check mode is on. The close-window key is allowed for applications this helper launched.",
                messages[0]["params"]?["message"]?.GetValue<string>());
            Equal(true, messages[1]["result"]?["_meta"]?["oaosLiveCheck"]?.GetValue<bool>());
        }
        finally { Environment.SetEnvironmentVariable(variable, previous); }
    }),
    ("bad nonce", () => Equal("bad-nonce", Error(Messages(hello, initialize, initialized, Call("desktop_list_windows", "bad"))[1]))),
    ("unknown tool", () => Equal("unknown-tool", Error(Messages(hello, initialize, initialized, Call("desktop_unknown", nonce))[1]))),
    ("malformed JSON", () => Equal("invalid-json", Error(Messages("}").Single()))),
    ("handshake and EOF disposal", () =>
    {
        var desktop = new FakeDesktop();
        using var output = new StringWriter();
        new Protocol(new StringReader(string.Join('\n', hello, initialize, initialized, list, "") + "\n"),
            output, _ => desktop, new CliOptions(RequireHost: true)).Run();
        True(desktop.Disposed);
        True(output.ToString().Contains("desktop_list_windows", StringComparison.Ordinal));
    }),
    ("stop and valid call", () =>
    {
        var desktop = new FakeDesktop();
        using var output = new StringWriter();
        string stop = """{"jsonrpc":"2.0","method":"notifications/oaos/stop"}""";
        new Protocol(new StringReader(string.Join('\n', hello, initialize, initialized, Call("desktop_list_windows", nonce), stop, list, "")),
            output, _ => desktop, new CliOptions(RequireHost: true)).Run();
        True(desktop.Disposed);
        Equal(1, desktop.Calls);
        Equal(2, output.ToString().Split('\n', StringSplitOptions.RemoveEmptyEntries).Length);
    }),
    ("native review pause requires nonce and a Boolean", () =>
    {
        var desktop = new FakeDesktop();
        using var output = new StringWriter();
        string Review(string supplied, string pending) =>
            "{\"jsonrpc\":\"2.0\",\"id\":3,\"method\":\"oaos/review-pending\",\"params\":{\"pending\":" + pending +
            ",\"_meta\":{\"oaosNonce\":\"" + supplied + "\"}}}";
        new Protocol(new StringReader(string.Join('\n', hello, initialize, initialized,
            Review("bad", "true"), Review(nonce, "1"), Review(nonce, "true"), Review(nonce, "false"), "")),
            output, _ => desktop, new CliOptions(RequireHost: true)).Run();
        var replies = output.ToString().Split('\n', StringSplitOptions.RemoveEmptyEntries).Select(line => JsonNode.Parse(line)!).ToArray();
        Equal("bad-nonce", Error(replies[1]));
        Equal("invalid-arguments", Error(replies[2]));
        True(desktop.Reviews.SequenceEqual([true, false]));
    }),
    ("built-in and additive blocks", () =>
    {
        var block = new BlockList(["Custom.EXE", "mmc.exe"]);
        foreach (string image in new[] { "MmC.ExE", "pwsh.exe", "KeePass.exe", "custom.exe", "consent.exe", "OpenAdminOS.exe" })
            True(block.Image(image));
        foreach (string browser in new[] { "CHROME.EXE", "msedge.exe", "firefox.exe", "brave.exe", "opera.exe", "VIVALDI.exe", "iexplore.exe" })
        {
            True(block.Image(browser));
            True(new BlockList([browser]).Image(browser));
        }
        foreach (string windowClass in new[] { "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "Progman", "WorkerW", "#32770" })
            True(block.Window("EXPLORER.exe", windowClass, null));
        True(block.Window("explorer.exe", "CabinetWClass", "::{26EE0668-A00A-44D7-9371-BEB064C98683}"));
        True(!block.Window("explorer.exe", "CabinetWClass", "file:///C:/Documents"));
        True(!block.Window("notepad.exe", "#32770", null));
        True(block.Window("renamed.exe", "ConsoleWindowClass", null));
        True(block.Window("renamed.exe", "CASCADIA_HOSTING_WINDOW_CLASS", null));
        Equal("File Explorer", WindowPolicy.DisplayName("explorer.exe", "", "CabinetWClass"));
        Equal("Windows Shell", WindowPolicy.DisplayName("explorer.exe", "", "Shell_TrayWnd"));
        True(!block.Image("notepad.exe"));
        True(new BlockList([]).Image("mmc.exe"));
    }),
    ("foreground fallback attaches only when needed and always detaches", () =>
    {
        var order = new List<string>();
        bool Attach(uint current, uint foreground, bool attach)
        {
            Equal(10u, current);
            Equal(20u, foreground);
            order.Add(attach ? "attach" : "detach");
            return true;
        }
        bool Focus(nint target)
        {
            Equal((nint)30, target);
            order.Add("focus");
            return false;
        }
        DesktopFocus.AttachAndFocus(30, 10, 10, Attach, Focus);
        DesktopFocus.AttachAndFocus(30, 10, 0, Attach, Focus);
        Equal(0, order.Count);
        DesktopFocus.AttachAndFocus(30, 10, 20, (_, _, _) => false, Focus);
        Equal(0, order.Count);
        DesktopFocus.AttachAndFocus(30, 10, 20, Attach, Focus);
        Equal("attach,focus,detach", string.Join(',', order));
    }),
    ("typing by value reports the caret at the end when TextPattern selection succeeds", () =>
    {
        var range = new FakeTextRange();
        var result = Desktop.ValueSetResult(() => range, () => { });
        Equal(10, range.Start);
        True(range.Selected);
        Equal(true, result["ok"]?.GetValue<bool>());
        Equal("end", result["caret"]?.GetValue<string>());
    }),
    ("typing by value reports an unchanged caret when TextPattern is absent", () =>
    {
        bool checkedInput = false;
        var result = Desktop.ValueSetResult(() => null, () => checkedInput = true);
        True(!checkedInput);
        Equal(true, result["ok"]?.GetValue<bool>());
        Equal("unchanged", result["caret"]?.GetValue<string>());
    }),
    ("typing by value still succeeds when TextPattern Select fails", () =>
    {
        var range = new FakeTextRange(failSelect: true);
        var result = Desktop.ValueSetResult(() => range, () => { });
        True(range.Selected);
        Equal(true, result["ok"]?.GetValue<bool>());
        Equal("unchanged", result["caret"]?.GetValue<string>());
    }),
    ("allowed keys are exact", () =>
    {
        Equal(15, KeyRules.Keys.Count);
        True(KeyRules.Keys.ContainsKey("Shift+Tab"));
        foreach (string key in new[] { "Win", "Alt+F4", "Ctrl+Alt+Del", "Ctrl+Shift+Esc", "Shift+Enter", "enter" })
            True(!KeyRules.Keys.ContainsKey(key));
    }),
    ("snapshot compaction and secure subtree", () =>
    {
        var secure = new FakeNode("secure", Secure: true, Child: new("secret"));
        var root = new FakeNode("root", Child: new("first", Sibling: secure, Child: new("deeper")));
        int id = 0;
        var (nodes, truncated) = SnapshotCompactor.Read(new FakeTree(), root, () => ++id);
        Equal("root,first,deeper,secure", string.Join(',', nodes.Select(node => node.Element.Name)));
        Equal(2, nodes[2].Element.ParentId);
        True(nodes[3].Element.Value is null);
        True(!truncated);
        var (limited, hitLimit) = SnapshotCompactor.Read(new FakeTree(), root, () => ++id, maxCount: 2);
        Equal(2, limited.Length);
        True(hitLimit);
        var (shallow, hitDepth) = SnapshotCompactor.Read(new FakeTree(), root, () => ++id, maxDepth: 1);
        Equal("root,first,secure", string.Join(',', shallow.Select(node => node.Element.Name)));
        True(hitDepth);
        True(SnapshotCompactor.Read(new FakeTree { Incomplete = true }, root, () => ++id).Truncated);
    }),
    ("Explorer allows folders, regular files and executable files", () =>
    {
        foreach (var item in new ExplorerItem[]
        {
            new("folder.ps1", null, true, false, "folder"),
            new("notes.txt", ".txt", false, false, "text file"),
            new("archive.zip", ".zip", false, false, "archive"),
        }.Concat(ExplorerRules.ExecutableExtensions.Select(extension =>
            new ExplorerItem("setup" + extension, extension, false, false, "installer"))))
            Equal(item, ExplorerRules.RequireOpenable(ExplorerRow(item.Name, item)));
    }),
    ("Explorer refuses scripts and shortcuts using resolved metadata", () =>
    {
        var script = new ExplorerItem("notes.txt.PS1", ".PS1", false, false, "script");
        Equal("script-blocked", ExplorerRefusal(ExplorerRow("notes.txt", script)));
        foreach (string extension in new[] { ".LNK", ".url", ".pif" })
            Equal("shortcut-blocked", ExplorerRefusal(ExplorerRow("shortcut",
                new ExplorerItem("shortcut" + extension, extension, false, false, "link"))));
        Equal("shortcut-blocked", ExplorerRefusal(ExplorerRow("shortcut",
            new ExplorerItem("shortcut", null, true, true, "shell link"))));
    }),
    ("Explorer rejects unlisted file types and allows only recognized navigation controls", () =>
    {
        foreach (string? extension in new string?[] { null, ".unknown" })
            Equal("file-type-blocked", ExplorerRefusal(ExplorerRow("file",
                new ExplorerItem("file" + extension, extension, false, false, "file"))));
        True(ExplorerRules.IsNavigation("button", "BackButton"));
        True(ExplorerRules.IsNavigation("split-button", "SortButton"));
        True(ExplorerRules.IsNavigationChild("button", "toolbar", "BreadcrumbBar"));
        True(ExplorerRules.IsNavigationChild("tree-item", "tree", "NavPaneTree"));
        True(!ExplorerRules.IsNavigation("edit", "BackButton"));
        True(!ExplorerRules.IsNavigation("button", "DeleteButton"));
        True(!ExplorerRules.IsNavigationChild("tree-item", "tree", "Unrecognized"));
    }),
    ("stateful controls need key confirmation and reject wheel fallback", () =>
    {
        foreach (string role in new[] { "radio-button", "slider", "combobox", "spinner", "tab", "tab-item" })
        {
            ExpectRefusal("confirmation-required", () => DesktopInputPolicy.RequireKeyConfirmation("Right", role, false));
            DesktopInputPolicy.RequireKeyConfirmation("Right", role, true);
            DesktopInputPolicy.RequireKeyConfirmation("Tab", role, false);
            ExpectRefusal("not-allowed", () => DesktopInputPolicy.RequireWheelAllowed(role));
        }
        DesktopInputPolicy.RequireKeyConfirmation("Right", "edit", false);
        DesktopInputPolicy.RequireWheelAllowed("list");
    }),
    ("capture refuses secure fields and incomplete snapshots", () =>
    {
        ExpectRefusal("secure-capture", () => DesktopInputPolicy.RequireCaptureSafe(true, false));
        ExpectRefusal("capture-truncated", () => DesktopInputPolicy.RequireCaptureSafe(false, true));
        DesktopInputPolicy.RequireCaptureSafe(false, false);
    }),
    ("Start entries carrying arguments are refused", () =>
    {
        ShellApps.RequireNoArguments([new App("app", "App", "app.exe")]);
        ExpectRefusal("shortcut-arguments", () => ShellApps.RequireNoArguments([new App("app", "App", "app.exe", true)]));
    }),
    ("ZIP browsing reads entry names without extracting files", () =>
    {
        string path = Path.Combine(Path.GetTempPath(), Guid.NewGuid() + ".zip");
        try
        {
            using (var stream = File.Create(path))
            using (var zip = new System.IO.Compression.ZipArchive(stream, System.IO.Compression.ZipArchiveMode.Create))
                zip.CreateEntry("hello.txt");
            var item = new ExplorerItem("archive.zip", ".zip", false, false, "archive") { FilePath = path };
            var result = ExplorerRules.BrowseArchive(item);
            Equal("hello.txt", result["archiveEntries"]![0]!.GetValue<string>());
            Equal(false, result["truncated"]!.GetValue<bool>());
        }
        finally { File.Delete(path); }
    }),
    ("Explorer refuses unresolved names and types", () =>
    {
        var file = new ExplorerItem("notes.txt", ".txt", false, false, "file");
        Equal("not-allowed", ExplorerRefusal(ExplorerRow("", file)));
        Equal("not-allowed", ExplorerRefusal(ExplorerRow("notes.txt", null)));
    }),
    ("unavailable titles are masked", () =>
    {
        Equal("Not available", WindowPolicy.Describe("opaque", "Private title", "cmd.exe", false, default, false).Title);
        Equal("Not available", WindowPolicy.Describe("opaque", "Private title", "sample.exe", true, default, false).Title);
        Equal("Visible title", WindowPolicy.Describe("opaque", "Visible title", "sample.exe", false, default, true).Title);
    }),
    ("capture size and outline", () =>
    {
        Equal((1600, 900), WindowCapture.Scale(3840, 2160));
        Equal((900, 1600), WindowCapture.Scale(900, 1600));
        Equal((1, 1600), WindowCapture.Scale(1, 2000));
        var window = new Rect(-100, 50, 100, 150);
        Equal(new Rect(0, 5, 75, 50), WindowCapture.Outline(new(-150, 60, 50, 170), window, 100, 50));
        True(WindowCapture.Outline(new(100, 50, 120, 70), window, 100, 50) is null);
    }),
};

static bool BlockedByAncestry(uint pid, Func<uint, long?> creationTime,
    IReadOnlyCollection<(uint Pid, long Created)> launches)
{
    const uint parent = 1;
    const uint helper = 2;
    var processes = new Dictionary<uint, uint> { [helper] = parent, [3] = helper, [4] = 3, [5] = parent };
    return WindowPolicy.IsBlockedByAncestry(pid, processes, creationTime, helper, parent, launches);
}

int failures = 0;
foreach (var (name, run) in tests)
{
    try
    {
        run();
        Console.WriteLine("PASS " + name);
    }
    catch (Exception error)
    {
        failures++;
        Console.Error.WriteLine("FAIL " + name + ": " + error.Message);
    }
}
Console.WriteLine($"{tests.Length - failures}/{tests.Length} tests passed.");
File.Delete(testAudit);
return failures == 0 ? 0 : 1;

static string Call(string tool, string nonce) =>
    $$$$"""{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"{{{{tool}}}}","_meta":{"oaosNonce":"{{{{nonce}}}}"}}}""";

static JsonNode[] Messages(params string[] lines)
{
    using var output = new StringWriter();
    new Protocol(new StringReader(string.Join('\n', lines) + "\n"), output, _ => new FakeDesktop(), new CliOptions(RequireHost: true)).Run();
    return ParseMessages(output);
}

static JsonNode[] StandaloneMessages(CliOptions options, FakeDesktop desktop, params string[] lines)
{
    using var output = new StringWriter();
    new Protocol(new StringReader(string.Join('\n', lines) + "\n"), output, _ => desktop, options).Run();
    return ParseMessages(output);
}

static JsonNode[] ParseMessages(StringWriter output) =>
    output.ToString().Split('\n', StringSplitOptions.RemoveEmptyEntries).Select(line => JsonNode.Parse(line)!).ToArray();

static string? Error(JsonNode message) => message["error"]?["data"]?["code"]?.GetValue<string>();

static Element ExplorerRow(string name, ExplorerItem? item) =>
    SnapshotCompactor.Read(new FakeTree(), new FakeNode(name, Role: "list-item", ExplorerItem: item), () => 1)
        .Nodes.Single().Element;

static void ExpectRefusal(string expected, Action action)
{
    try { action(); }
    catch (Refusal refusal) { Equal(expected, refusal.Code); return; }
    throw new Exception($"Expected {expected}");
}

static string ExplorerRefusal(Element element)
{
    try { ExplorerRules.RequireOpenable(element); }
    catch (Refusal refusal) { return refusal.Code; }
    throw new Exception("Expected Explorer to refuse the item.");
}

static void True(bool value)
{
    if (!value) throw new Exception("Expected true.");
}

static void Equal<T>(T expected, T actual)
{
    if (!EqualityComparer<T>.Default.Equals(expected, actual))
        throw new Exception($"Expected {expected}, received {actual}.");
}

internal sealed class FakeTextRange(bool failSelect = false) : ITextRange
{
    public int Start { get; private set; }
    public bool Selected { get; private set; }

    public void MoveEndpointByRange(TextRangeEndpoint endpoint, ITextRange range, TextRangeEndpoint targetEndpoint)
    {
        if (endpoint == TextRangeEndpoint.Start && ReferenceEquals(range, this) && targetEndpoint == TextRangeEndpoint.End)
            Start = 10;
    }

    public void Select()
    {
        Selected = true;
        if (failSelect) throw new System.Runtime.InteropServices.COMException();
    }

    public void UnusedClone() => throw new NotSupportedException();
    public void UnusedCompare() => throw new NotSupportedException();
    public void UnusedCompareEndpoints() => throw new NotSupportedException();
    public void UnusedExpandToEnclosingUnit() => throw new NotSupportedException();
    public void UnusedFindAttribute() => throw new NotSupportedException();
    public void UnusedFindText() => throw new NotSupportedException();
    public void UnusedGetAttributeValue() => throw new NotSupportedException();
    public void UnusedGetBoundingRectangles() => throw new NotSupportedException();
    public void UnusedGetEnclosingElement() => throw new NotSupportedException();
    public void UnusedGetText() => throw new NotSupportedException();
    public void UnusedMove() => throw new NotSupportedException();
    public void UnusedMoveEndpointByUnit() => throw new NotSupportedException();
}

internal sealed class FakeDesktop : IDesktop
{
    internal const string Png = "AQID";
    internal bool Disposed { get; private set; }
    internal int Calls { get; private set; }

    public JsonNode Call(string name, System.Text.Json.JsonElement args, string? expectedImage = null)
    {
        Calls++;
        if (name == "desktop_type") throw Refusal.Secure();
        if (name == "desktop_capture") return new JsonObject { ["png"] = Png, ["width"] = 1, ["height"] = 2 };
        return new JsonObject { ["ok"] = true };
    }

    internal List<bool> Reviews { get; } = [];
    public void ReviewPending(bool pending) => Reviews.Add(pending);
    public void Overlay(string? windowId) { }
    public void Dispose() => Disposed = true;
}

internal sealed record FakeNode(string Name, FakeNode? Child = null, FakeNode? Sibling = null, bool Secure = false,
    string Role = "text", ExplorerItem? ExplorerItem = null);

internal sealed class FakeTree : ITreeSource<FakeNode>
{
    public bool Incomplete { get; init; }
    public Element Read(FakeNode node, int id, int? parentId) =>
        new(id, parentId, node.Role, node.Name, node.Secure ? null : "sample", new(true, false, null, null, null),
            default, node.Secure, node.ExplorerItem?.Name, node.ExplorerItem?.Extension) { ExplorerItem = node.ExplorerItem };

    public FakeNode? Child(FakeNode node) => node.Child;
    public FakeNode? Sibling(FakeNode node) => node.Sibling;
}
