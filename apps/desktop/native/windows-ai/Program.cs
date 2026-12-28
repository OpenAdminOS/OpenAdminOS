using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Windows.AI;
using Microsoft.Windows.AI.Text;
using Windows.ApplicationModel;

// One request per process. Never put prompts, intermediate tokens or exception
// text in logs. Windows can still block a response at the end of generation.
Console.InputEncoding = new UTF8Encoding(false);
Console.OutputEncoding = new UTF8Encoding(false);
Reply reply;
try
{
    var request = await JsonSerializer.DeserializeAsync(Console.OpenStandardInput(), Wire.Default.Request);
    reply = request is null ? new("InvalidRequest") : await Run(request);
}
catch (JsonException) { reply = new("InvalidRequest"); }
catch (UnauthorizedAccessException) { reply = new("BlockedByPolicy"); }
catch (Exception) { reply = new("Failed"); }
Console.WriteLine(JsonSerializer.Serialize(reply, Wire.Default.Reply));

static async Task<Reply> Run(Request request)
{
    if (request.Command is not ("probe" or "prepare" or "complete")) return new("InvalidRequest");
    if (request.Command == "complete" && string.IsNullOrWhiteSpace(request.Prompt)) return new("InvalidRequest");
    // A loose executable does not have the systemAIModels capability.
    try
    {
        if (Package.Current.Id.Name != "OpenAdminOS.WindowsAI") return new("CapabilityMissing");
    }
    catch (InvalidOperationException) { return new("CapabilityMissing"); }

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
internal record Reply(string State, string? Text = null);

[JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase)]
[JsonSerializable(typeof(Request))]
[JsonSerializable(typeof(Reply))]
internal partial class Wire : JsonSerializerContext;
