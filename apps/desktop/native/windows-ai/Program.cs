using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Windows.AI;
using Microsoft.Windows.AI.Text;
using Windows.ApplicationModel;
using Windows.Security.Authorization.AppCapabilityAccess;

// One request per process. Never put prompts, intermediate tokens or exception
// text in logs. Windows can still block a response at the end of generation.
if (args is ["--pipe", var id])
{
    try { await PackageActivation.Serve(id, request => Run(request, true)); }
    catch (Exception) { /* The broker reports a closed pipe as an activation failure. */ }
    return;
}

Reply reply;
try
{
    var request = await JsonSerializer.DeserializeAsync(Console.OpenStandardInput(), Wire.Default.Request);
    reply = request is null ? new("InvalidRequest") : await Run(request, false);
}
catch (JsonException) { reply = new("InvalidRequest"); }
catch (Exception) { reply = new("Failed"); }
await JsonSerializer.SerializeAsync(Console.OpenStandardOutput(), reply, Wire.Default.Reply);

static async Task<Reply> Run(Request request, bool activated)
{
    if (request.Command is not ("probe" or "prepare" or "complete")) return new("InvalidRequest");
    if (request.Command == "complete" && string.IsNullOrWhiteSpace(request.Prompt)) return new("InvalidRequest");
    try
    {
        if (Package.Current.Id.Name != "OpenAdminOS.WindowsAI") return new("PackageIdentityMissing");
    }
    catch (InvalidOperationException)
    {
        return activated ? new("PackageIdentityMissing") : await PackageActivation.Forward(request);
    }

    Reply result;
    try { result = await InvokeModel(request); }
    catch (UnauthorizedAccessException) { result = new("BlockedByPolicy"); }
    catch (Exception) { return new("Failed"); }
    if (request.Command != "probe") return result;

    // Diagnostics only. CheckAccess never requests permission. Only the
    // model's own GetReadyState determines availability.
    string access;
    try { access = AppCapability.Create("systemAIModels").CheckAccess().ToString(); }
    catch (Exception) { access = "CheckUnavailable"; }
    return result with { PackageFullName = Package.Current.Id.FullName, Activated = activated, Access = access };
}

static async Task<Reply> InvokeModel(Request request)
{
    var state = LanguageModel.GetReadyState();
    if (request.Command == "prepare" && state == AIFeatureReadyState.NotReady)
    {
        var result = await LanguageModel.EnsureReadyAsync();
        if (result.Status != AIFeatureReadyResultState.Success) return new("SetupFailed");
        state = LanguageModel.GetReadyState();
    }
    if (state != AIFeatureReadyState.Ready || request.Command != "complete") return new(state.ToString());

    using var model = await LanguageModel.CreateAsync();
    if (!string.IsNullOrEmpty(request.System) && model.GetUsablePromptLength(request.System) < (ulong)request.System.Length)
        return new("PromptLargerThanContext");
    using var context = string.IsNullOrEmpty(request.System) ? model.CreateContext() : model.CreateContext(request.System);
    if (model.GetUsablePromptLength(context, request.Prompt!) < (ulong)request.Prompt!.Length)
        return new("PromptLargerThanContext");

    var options = new LanguageModelOptions();
    if (request.Temperature is { } temperature) options.Temperature = Math.Clamp(temperature, 0, 1);
    var response = await model.GenerateResponseAsync(context, request.Prompt, options);
    return response.Status == LanguageModelResponseStatus.Complete
        ? new("Complete", response.Text)
        : new(response.Status.ToString());
}

internal record Request(string Command, string? Prompt, string? System, float? Temperature);
internal record Reply(string State, string? Text = null, string? PackageFullName = null,
    bool? Activated = null, string? Access = null);

[JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase)]
[JsonSerializable(typeof(Request))]
[JsonSerializable(typeof(Reply))]
internal partial class Wire : JsonSerializerContext;
