using System.Text.Json;
using System.Text.Json.Serialization;

const long AboveMaxSafeInteger = 9_007_199_254_740_993L;

var payload = new TelemetryPayload(
    BigId: AboveMaxSafeInteger,
    OwnDuration: 42L,
    OptLimit: 7L,
    DerivedDuration: 5L);

var json = JsonSerializer.Serialize(payload, PayloadJsonContext.Default.TelemetryPayload);
if (!json.Contains("\"9007199254740993\"", StringComparison.Ordinal))
{
    throw new InvalidOperationException($"Expected string-encoded int64, got: {json}");
}

var roundTripped = JsonSerializer.Deserialize(json, PayloadJsonContext.Default.TelemetryPayload)
    ?? throw new InvalidOperationException("Deserialization returned null.");

if (roundTripped.BigId != AboveMaxSafeInteger || roundTripped.DerivedDuration != 5L)
{
    throw new InvalidOperationException($"Round-trip mismatch: {roundTripped}");
}

Console.WriteLine($"CSHARP_OK json={json}");

internal sealed record TelemetryPayload(
    [property: JsonNumberHandling(JsonNumberHandling.WriteAsString | JsonNumberHandling.AllowReadingFromString)]
    long BigId,
    [property: JsonNumberHandling(JsonNumberHandling.WriteAsString | JsonNumberHandling.AllowReadingFromString)]
    long OwnDuration,
    [property: JsonNumberHandling(JsonNumberHandling.WriteAsString | JsonNumberHandling.AllowReadingFromString)]
    long? OptLimit,
    [property: JsonNumberHandling(JsonNumberHandling.WriteAsString | JsonNumberHandling.AllowReadingFromString)]
    long DerivedDuration);

[JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase)]
[JsonSerializable(typeof(TelemetryPayload))]
internal sealed partial class PayloadJsonContext : JsonSerializerContext;
